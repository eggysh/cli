/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { resolve } from 'node:path'
import { CliError } from '../auth.js'
import {
  dropStashVerifiedByOid,
  inspectRepositoryStashes,
  pruneRedundantStashes,
  restoreManagedEggyStash,
  summarizeRepositoryStashes,
  type InspectedStashEntry,
  type RepositoryStashSummary
} from '../branch-hygiene.js'
import { defaultExecRunner, type ExecRunner } from '../git.js'
import type { Prompter } from '../prompts.js'
import { loadRepoEggyPushConfig } from './push.js'
import { runTaskWorkflow, type TaskWorkflowResult } from './task.js'

export type StashSubcommand = 'list' | 'show' | 'clean' | 'apply' | 'pop' | 'drop' | 'branch'

export interface StashWorkflowOptions {
  cwd?: string
  action?: StashSubcommand
  selector?: string
  eggyOnly?: boolean
  includeManual?: boolean
  dryRun?: boolean
  force?: boolean
  taskType?: string
  taskTitle?: string
  scope?: string
  breaking?: boolean
  repo?: string
  devBranch?: string
  prompter?: Prompter
  isInteractiveTty?: boolean
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  readGhCliToken?: (hostname: string) => string | null
  log?: (line: string) => void
}

export interface StashWorkflowResult {
  action: StashSubcommand
  repositoryRoot: string
  currentBranch: string
  summary: RepositoryStashSummary
  stashes: InspectedStashEntry[]
  selected?: InspectedStashEntry
  pruned?: InspectedStashEntry[]
  diffOutput?: string
  untrackedFiles?: string[]
  dropped?: boolean
  applied?: boolean
  taskResult?: TaskWorkflowResult
  warnings: string[]
}

function buildLocalGitSubprocessEnv(baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {
    ...baseEnv,
    GIT_TERMINAL_PROMPT: '0',
    EGGY_INTERNAL_GIT_OP: '1'
  }
  for (const key of [
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'EGGY_TOKEN',
    'NPM_TOKEN',
    'VERCEL_TOKEN',
    'COOLIFY_API_TOKEN',
    'SUPABASE_ACCESS_TOKEN',
    'NEON_API_KEY',
    'RESEND_API_KEY',
    'CLOUDFLARE_API_TOKEN',
    'DIGITALOCEAN_ACCESS_TOKEN',
    'HCLOUD_TOKEN'
  ]) {
    delete clean[key]
  }
  return clean
}

export function normalizeStashSelectorInput(raw?: string): string {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) return 'stash@{0}'
  if (/^\d+$/.test(trimmed)) return `stash@{${Number.parseInt(trimmed, 10)}}`
  if (/^stash@\{\d+\}$/.test(trimmed)) return trimmed
  throw new CliError(
    `Invalid stash selector '${trimmed}'. Pass a stash index (e.g. '0') or 'stash@{0}'.`
  )
}

export async function runStashWorkflow(
  options: StashWorkflowOptions = {}
): Promise<StashWorkflowResult> {
  const action: StashSubcommand = options.action ?? 'list'
  const env = options.env ?? process.env
  const localGitEnv = buildLocalGitSubprocessEnv(env)
  const baseCwd = resolve(options.cwd ?? process.cwd())
  const exec = options.exec ?? defaultExecRunner
  const log = options.log ?? (() => {})
  const warnings: string[] = []

  let repoRoot: string
  try {
    repoRoot = resolve(
      exec('git', ['rev-parse', '--show-toplevel'], { cwd: baseCwd, env: localGitEnv }).trim()
    )
  } catch {
    throw new CliError(`Current directory '${baseCwd}' is not inside a Git repository.`)
  }

  const cfg = loadRepoEggyPushConfig(repoRoot, options.devBranch)
  let currentBranch = 'HEAD'
  try {
    currentBranch =
      exec('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], {
        cwd: repoRoot,
        env: localGitEnv
      }).trim() || 'HEAD'
  } catch {
    currentBranch = 'HEAD'
  }

  const inspectNow = (): InspectedStashEntry[] =>
    inspectRepositoryStashes({
      repoRoot,
      mainBranch: cfg.mainBranch,
      devBranch: cfg.devBranch,
      exec,
      env: localGitEnv
    })

  if (action === 'list') {
    const stashes = inspectNow()
    return {
      action,
      repositoryRoot: repoRoot,
      currentBranch,
      summary: summarizeRepositoryStashes(stashes),
      stashes,
      warnings
    }
  }

  if (action === 'clean') {
    const includeManual =
      options.eggyOnly === true
        ? false
        : options.includeManual !== undefined
          ? Boolean(options.includeManual)
          : true
    const res = pruneRedundantStashes({
      repoRoot,
      mainBranch: cfg.mainBranch,
      devBranch: cfg.devBranch,
      includeManual,
      dryRun: Boolean(options.dryRun),
      exec,
      env: localGitEnv,
      log
    })
    return {
      action,
      repositoryRoot: repoRoot,
      currentBranch,
      summary: summarizeRepositoryStashes(res.remaining),
      stashes: res.remaining,
      pruned: res.pruned,
      warnings
    }
  }

  const stashes = inspectNow()
  const selector = normalizeStashSelectorInput(options.selector)
  const target = stashes.find((s) => s.selector === selector)
  if (!target) {
    throw new CliError(
      stashes.length === 0
        ? "No stashes found in 'git stash list'."
        : `Stash '${selector}' not found (available: 0..${stashes.length - 1}). Run 'eggy stash list'.`
    )
  }

  if (action === 'show') {
    let diffOutput = ''
    try {
      diffOutput = exec('git', ['stash', 'show', '--stat', '-p', target.selector], {
        cwd: repoRoot,
        env: localGitEnv
      })
    } catch {
      diffOutput = ''
    }
    const untrackedFiles: string[] = []
    if (target.untrackedOid) {
      try {
        const raw = exec(
          'git',
          ['ls-tree', '-r', '--name-only', '-z', target.untrackedOid],
          { cwd: repoRoot, env: localGitEnv }
        )
        for (const p of raw.split('\0')) {
          if (p) untrackedFiles.push(p)
        }
      } catch {
        // Non-fatal
      }
    }
    return {
      action,
      repositoryRoot: repoRoot,
      currentBranch,
      summary: summarizeRepositoryStashes(stashes),
      stashes,
      selected: target,
      diffOutput,
      untrackedFiles,
      warnings
    }
  }

  if (action === 'apply' || action === 'pop') {
    if (currentBranch === cfg.mainBranch) {
      throw new CliError(
        `Refusing to ${action} stash directly onto protected branch '${cfg.mainBranch}'. Promote it into a governed work branch instead:\n  eggy stash branch feat "<short-task-title>" --stash ${target.index}`
      )
    }
    const liveOid = exec('git', ['rev-parse', '--verify', '--quiet', target.selector], {
      cwd: repoRoot,
      env: localGitEnv
    }).trim()
    if (!liveOid || liveOid.toLowerCase() !== target.oid.toLowerCase()) {
      throw new CliError(
        `Stash '${target.selector}' changed concurrently while preparing to ${action}. Re-run 'eggy stash list' and try again.`
      )
    }
    if (options.dryRun) {
      return {
        action, repositoryRoot: repoRoot, currentBranch,
        summary: summarizeRepositoryStashes(stashes), stashes, selected: target,
        applied: false, dropped: false, warnings
      }
    }
    try {
      try {
        exec('git', ['stash', 'apply', '--index', target.selector], {
          cwd: repoRoot,
          env: localGitEnv
        })
      } catch {
        exec('git', ['stash', 'apply', target.selector], {
          cwd: repoRoot,
          env: localGitEnv
        })
      }
    } catch (err) {
      throw new CliError(
        `Failed to ${action} '${target.selector}' cleanly (${err instanceof Error ? err.message : String(err)}). Your stash remains safe in 'git stash list'.`
      )
    }
    let dropped = false
    if (action === 'pop') {
      dropped = dropStashVerifiedByOid({
        repoRoot,
        selector: target.selector,
        expectedOid: target.oid,
        exec,
        env: localGitEnv
      })
    }
    const after = inspectNow()
    return {
      action,
      repositoryRoot: repoRoot,
      currentBranch,
      summary: summarizeRepositoryStashes(after),
      stashes: after,
      selected: target,
      applied: true,
      dropped,
      warnings
    }
  }

  if (action === 'drop') {
    if (!target.redundant && target.originKind === 'manual' && !options.force) {
      if (options.isInteractiveTty && options.prompter) {
        const confirm = await options.prompter.askChoice({
          label: `Drop manual unmerged stash '${target.selector}' ('${target.subject}', ${target.changedFiles.length} file(s))?`,
          choices: ['no', 'yes'] as const,
          defaultValue: 'no'
        })
        if (confirm !== 'yes') {
          throw new CliError(`Cancelled dropping '${target.selector}'.`)
        }
      } else {
        throw new CliError(
          `Refusing to drop non-redundant manual stash '${target.selector}' ('${target.subject}') without '--force' in non-interactive mode.`
        )
      }
    }
    if (options.dryRun) {
      return {
        action, repositoryRoot: repoRoot, currentBranch,
        summary: summarizeRepositoryStashes(stashes), stashes, selected: target,
        dropped: false, warnings
      }
    }
    const dropped = dropStashVerifiedByOid({
      repoRoot,
      selector: target.selector,
      expectedOid: target.oid,
      exec,
      env: localGitEnv
    })
    if (!dropped) {
      throw new CliError(
        `Stash '${target.selector}' changed concurrently (OID mismatch); aborted drop safely.`
      )
    }
    const after = inspectNow()
    return {
      action,
      repositoryRoot: repoRoot,
      currentBranch,
      summary: summarizeRepositoryStashes(after),
      stashes: after,
      selected: target,
      dropped: true,
      warnings
    }
  }

  // action === 'branch': create governed 1:1 Issue + remote branch via `eggy task`, then restore exact stash OID onto it
  if (!options.taskType || !options.taskTitle) {
    throw new CliError(
      `Usage: eggy stash branch <type> "<title>" [--stash <index|stash@{i}>] [--scope <scope>] [--breaking]`
    )
  }
  const taskResult = await runTaskWorkflow({
    cwd: repoRoot,
    repo: options.repo,
    taskType: options.taskType,
    taskTitle: options.taskTitle,
    scope: options.scope,
    breaking: Boolean(options.breaking),
    carryChanges: false,
    dryRun: Boolean(options.dryRun),
    env,
    exec,
    readGhCliToken: options.readGhCliToken,
    log
  })
  if (options.dryRun) {
    return {
      action, repositoryRoot: repoRoot, currentBranch: taskResult.branchName,
      summary: summarizeRepositoryStashes(stashes), stashes, selected: target,
      applied: false, dropped: false, taskResult, warnings
    }
  }
  const restoreRes = await restoreManagedEggyStash({
    repoRoot,
    oid: target.oid,
    message: target.subject,
    mainBranch: cfg.mainBranch,
    devBranch: cfg.devBranch,
    targetBranch: taskResult.branchName,
    prompter: options.prompter,
    isInteractiveTty: options.isInteractiveTty,
    exec,
    env: localGitEnv,
    log
  })
  if (restoreRes.outcome === 'parked-conflict') {
    warnings.push(
      `Created branch '${taskResult.branchName}', but '${target.selector}' conflicted when applying; stash remains preserved as '${restoreRes.selector ?? target.selector}'.`
    )
  }
  const after = inspectNow()
  return {
    action,
    repositoryRoot: repoRoot,
    currentBranch: taskResult.branchName,
    summary: summarizeRepositoryStashes(after),
    stashes: after,
    selected: target,
    applied: restoreRes.outcome === 'applied' || restoreRes.outcome === 'dropped-redundant',
    dropped:
      restoreRes.outcome === 'applied' ||
      restoreRes.outcome === 'dropped-redundant' ||
      restoreRes.outcome === 'discarded-by-user',
    taskResult,
    warnings
  }
}
