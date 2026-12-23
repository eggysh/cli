/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  chmodSync,
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  writeFileSync
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CliError, resolveGitHubToken } from '../auth.js'
import {
  defaultExecRunner,
  listRepositoryBranches,
  reinforceLocalBranchLocksAndTrustedHooks,
  validateGitRemoteUrl,
  validateLocalDirectoryTarget,
  type ExecRunner
} from '../git.js'
import { createGitHubClient, listOpenRepositoryIssues } from '../github.js'
import {
  bootstrapLocalEnvFileWithSecret,
  extractVersionedBranchStemInput,
  validateBranchNameInput
} from './create.js'
import { deriveCommitTitleFromBranch } from './push.js'
import { extractEggyTaskBaseMarker } from './task.js'

function stripControlChars(raw: string): string {
  return raw.replace(/[\x00-\x1f\x7f]/g, '')
}

function buildLocalGitSubprocessEnv(baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = { ...baseEnv, GIT_TERMINAL_PROMPT: '0' }
  for (const key of [
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'EGGY_TOKEN',
    'NPM_TOKEN',
    'VERCEL_TOKEN',
    'COOLIFY_API_TOKEN',
    'DIGITALOCEAN_ACCESS_TOKEN',
    'HCLOUD_TOKEN',
    'CLOUDFLARE_API_TOKEN'
  ]) {
    delete clean[key]
  }
  return clean
}

export interface ParsedCloneTarget {
  owner: string
  repo: string
  hostname: string
  remoteUrl: string
  isLocalPath: boolean
}

const OWNER_SEGMENT_RE = /^[A-Za-z0-9](?:[A-Za-z0-9_.-]{0,38})$/
const REPO_SEGMENT_RE = /^[A-Za-z0-9_.-]{1,100}$/
const HOSTNAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?(?::\d{1,5})?$/

function sanitizeRepoSlug(rawRepo: string): string {
  const stripped = rawRepo.trim().replace(/\.git$/i, '')
  if (
    !stripped ||
    stripped === '.' ||
    stripped === '..' ||
    stripped.startsWith('-') ||
    !REPO_SEGMENT_RE.test(stripped)
  ) {
    throw new CliError(
      `Invalid repository name '${stripControlChars(rawRepo)}'. Expected '<owner>/<repo>' or a valid GitHub repository URL.`
    )
  }
  return stripped
}

export function parseCloneRepoInput(
  rawTarget: string,
  options?: { ssh?: boolean; host?: string; cwd?: string }
): ParsedCloneTarget {
  const trimmed = String(rawTarget ?? '').trim()
  if (!trimmed) {
    throw new CliError(
      "Missing repository to clone. Usage: eggy clone <owner/repo | https://github.com/owner/repo> [directory]"
    )
  }
  if (trimmed.startsWith('-') || /[\x00-\x1f\x7f\s]/.test(trimmed)) {
    throw new CliError(`Invalid repository target '${stripControlChars(trimmed)}'.`)
  }

function trimEdgeSlashes(val: string): string {
  let s = 0
  let e = val.length
  while (s < e && val.charCodeAt(s) === 47) s += 1
  while (e > s && val.charCodeAt(e - 1) === 47) e -= 1
  return val.slice(s, e)
}

  const hostWithoutProto = (options?.host ?? 'github.com').trim().replace(/^https?:\/\//i, '')
  let hEnd = hostWithoutProto.length
  while (hEnd > 0 && hostWithoutProto.charCodeAt(hEnd - 1) === 47) hEnd -= 1
  const rawHost = hostWithoutProto.slice(0, hEnd)
  if (!HOSTNAME_RE.test(rawHost)) {
    throw new CliError(`Invalid GitHub hostname '${stripControlChars(rawHost)}'.`)
  }

  // 1. Local `file://` URL (used in offline/air-gapped workflows & test suites)
  if (/^file:\/\//i.test(trimmed)) {
    const safeUrl = validateGitRemoteUrl(trimmed)
    const fsPath = fileURLToPath(new URL(safeUrl))
    const repo = sanitizeRepoSlug(basename(fsPath))
    return {
      owner: '',
      repo,
      hostname: '',
      remoteUrl: safeUrl,
      isLocalPath: true
    }
  }

  // 2. Existing local filesystem bare/working repository path (only when it actually exists on disk)
  const candidateLocal = resolve(options?.cwd ?? process.cwd(), trimmed)
  if (
    (trimmed.startsWith('./') ||
      trimmed.startsWith('../') ||
      trimmed.startsWith('/') ||
      /^[A-Za-z]:[\\/]/.test(trimmed)) &&
    existsSync(candidateLocal)
  ) {
    const safePath = validateGitRemoteUrl(candidateLocal)
    const repo = sanitizeRepoSlug(basename(candidateLocal))
    return {
      owner: '',
      repo,
      hostname: '',
      remoteUrl: safePath,
      isLocalPath: true
    }
  }

  // 3. Shorthand `<owner>/<repo>` (e.g. `npx @eggysh/cli clone mnrendra/my-app`)
  if (!trimmed.includes('://') && !trimmed.includes('@') && !trimmed.includes(':')) {
    const parts = trimEdgeSlashes(trimmed).split('/')
    if (parts.length !== 2) {
      throw new CliError(
        `Invalid repository shorthand '${stripControlChars(trimmed)}'. Expected '<owner>/<repo>' (e.g. 'mnrendra/my-app').`
      )
    }
    const owner = parts[0]!.trim()
    if (!OWNER_SEGMENT_RE.test(owner) || owner === '.' || owner === '..') {
      throw new CliError(`Invalid GitHub owner '${stripControlChars(owner)}'.`)
    }
    const repo = sanitizeRepoSlug(parts[1]!)
    const remoteUrl = options?.ssh
      ? `git@${rawHost.split(':')[0]}:${owner}/${repo}.git`
      : `https://${rawHost}/${owner}/${repo}.git`
    return {
      owner,
      repo,
      hostname: rawHost.split(':')[0]!,
      remoteUrl: validateGitRemoteUrl(remoteUrl),
      isLocalPath: false
    }
  }

  // 4. Full HTTPS / HTTP(loopback) / SSH / SCP URL
  const safeRemoteUrl = validateGitRemoteUrl(trimmed)
  if (/^https?:\/\//i.test(safeRemoteUrl) || /^ssh:\/\//i.test(safeRemoteUrl)) {
    const parsed = new URL(safeRemoteUrl)
    const segments = trimEdgeSlashes(parsed.pathname).split('/').filter(Boolean)
    if (segments.length < 2) {
      throw new CliError(
        `Git remote URL '${stripControlChars(trimmed)}' must include '<owner>/<repo>'.`
      )
    }
    const owner = segments[segments.length - 2]!
    const repo = sanitizeRepoSlug(segments[segments.length - 1]!)
    if (!OWNER_SEGMENT_RE.test(owner)) {
      throw new CliError(`Invalid repository owner '${stripControlChars(owner)}' in URL.`)
    }
    const normalizedUrl =
      /^https?:\/\//i.test(safeRemoteUrl) && !parsed.pathname.endsWith('.git')
        ? `${parsed.origin}/${owner}/${repo}.git`
        : safeRemoteUrl
    return {
      owner,
      repo,
      hostname: parsed.hostname,
      remoteUrl: normalizedUrl,
      isLocalPath: false
    }
  }

  // SCP-style `git@github.com:owner/repo(.git)`
  const scpMatch = safeRemoteUrl.match(/^([A-Za-z0-9._-]+@)?([A-Za-z0-9.-]+):([A-Za-z0-9._/~-]+)$/)
  if (scpMatch) {
    const host = scpMatch[2]!
    const pathSegments = trimEdgeSlashes(scpMatch[3]!).split('/').filter(Boolean)
    if (pathSegments.length < 2) {
      throw new CliError(
        `SSH remote '${stripControlChars(trimmed)}' must include '<owner>/<repo>'.`
      )
    }
    const owner = pathSegments[pathSegments.length - 2]!
    const repo = sanitizeRepoSlug(pathSegments[pathSegments.length - 1]!)
    if (!OWNER_SEGMENT_RE.test(owner)) {
      throw new CliError(`Invalid repository owner '${stripControlChars(owner)}' in SSH URL.`)
    }
    return {
      owner,
      repo,
      hostname: host,
      remoteUrl: safeRemoteUrl.endsWith('.git') ? safeRemoteUrl : `${safeRemoteUrl}.git`,
      isLocalPath: false
    }
  }

  throw new CliError(
    `Unsupported repository target '${stripControlChars(trimmed)}'. Use '<owner>/<repo>' or 'https://github.com/<owner>/<repo>'.`
  )
}

export interface CloneWorkflowOptions {
  target: string
  dir?: string
  branch?: string
  mainBranch?: string
  devBranch?: string
  ssh?: boolean
  host?: string
  skipInstall?: boolean
  trustHooks?: boolean
  dryRun?: boolean
  timeoutMs?: string | number
  cwd?: string
  homeDirectory?: string
  allowNestedGit?: boolean
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  readGhCliToken?: (hostname: string) => string | null
  log?: (line: string) => void
}

export interface CloneWorkflowResult {
  dryRun?: boolean
  repository: string
  remoteUrl: string
  localPath: string
  mainBranch: string
  devBranch: string
  checkedOutBranch: string
  trackedRemoteBranch: string | null
  linkedIssueNumber: number | null
  hooksActivated: boolean
  envBootstrapped: boolean
  dependenciesInstalled: boolean
  branches: {
    current: string
    local: string[]
    remote: string[]
  }
  warnings: string[]
}

function ensureLocalGitExcludeEntries(
  localPath: string,
  exec: ExecRunner = defaultExecRunner,
  env?: NodeJS.ProcessEnv
): void {
  try {
    let excludeFile = join(localPath, '.git', 'info', 'exclude')
    try {
      const gitPathOut = exec('git', ['rev-parse', '--git-path', 'info/exclude'], {
        cwd: localPath,
        env
      }).trim()
      if (gitPathOut) {
        excludeFile = resolve(localPath, gitPathOut)
      }
    } catch {
      excludeFile = join(localPath, '.git', 'info', 'exclude')
    }
    const excludeDir = dirname(excludeFile)
    if (!existsSync(excludeDir) || lstatSync(excludeDir).isSymbolicLink()) return
    if (existsSync(excludeFile) && lstatSync(excludeFile).isSymbolicLink()) return
    const existing = existsSync(excludeFile) ? readFileSync(excludeFile, 'utf8') : ''
    const needed = ['.env', '.env.local', '.eggy-local-session.enc'].filter(
      (entry) => !existing.split(/\r?\n/).some((line) => line.trim() === entry)
    )
    if (needed.length > 0) {
      const prefix = existing && !existing.endsWith('\n') ? '\n' : ''
      writeFileSync(excludeFile, `${existing}${prefix}${needed.join('\n')}\n`, 'utf8')
    }
  } catch {
    // Non-fatal on read-only `.git/info`
  }
}

function readPostCloneEggyBranchConfig(
  localPath: string,
  exec: ExecRunner,
  gitLocalEnv: NodeJS.ProcessEnv,
  remoteBranches: ReadonlySet<string>
): {
  mainBranch: string | null
  devBranch: string | null
  hotfixBranch: string | null
} {
  let rawJson = ''
  const diskCfgPath = join(localPath, '.github', 'eggy.json')
  try {
    if (existsSync(diskCfgPath)) {
      const lst = lstatSync(diskCfgPath)
      if (lst.isFile() && !lst.isSymbolicLink() && lst.size <= 256 * 1024) {
        rawJson = readFileSync(diskCfgPath, 'utf8')
      }
    }
  } catch {
    rawJson = ''
  }

  if (!rawJson) {
    const candidateRefs = ['HEAD', 'origin/dev', 'origin/development', 'origin/main', 'origin/master']
    for (const ref of candidateRefs) {
      if (ref.startsWith('origin/') && !remoteBranches.has(ref)) continue
      try {
        const out = exec('git', ['show', `${ref}:.github/eggy.json`], {
          cwd: localPath,
          env: gitLocalEnv
        }).trim()
        if (out) {
          rawJson = out
          break
        }
      } catch {
        // Ref doesn't contain .github/eggy.json
      }
    }
  }

  if (!rawJson) {
    return { mainBranch: null, devBranch: null, hotfixBranch: null }
  }

  try {
    const parsed = JSON.parse(rawJson) as {
      mainBranch?: unknown
      devBranch?: unknown
      hotfixBranch?: unknown
      branches?: { main?: unknown; dev?: unknown; hotfix?: unknown }
    }
    const rawMain =
      typeof parsed?.mainBranch === 'string'
        ? parsed.mainBranch
        : typeof parsed?.branches?.main === 'string'
          ? parsed.branches.main
          : ''
    const rawDev =
      typeof parsed?.devBranch === 'string'
        ? parsed.devBranch
        : typeof parsed?.branches?.dev === 'string'
          ? parsed.branches.dev
          : ''
    const rawHotfix =
      parsed?.hotfixBranch === null
        ? 'none'
        : typeof parsed?.hotfixBranch === 'string'
          ? parsed.hotfixBranch
          : typeof parsed?.branches?.hotfix === 'string'
            ? parsed.branches.hotfix
            : ''

    let mainBranch: string | null = null
    let devBranch: string | null = null
    let hotfixBranch: string | null = null
    if (rawMain.trim()) {
      try {
        mainBranch = validateBranchNameInput(rawMain, 'mainBranch')
      } catch {
        mainBranch = null
      }
    }
    if (rawDev.trim()) {
      try {
        devBranch = validateBranchNameInput(rawDev, 'devBranch')
      } catch {
        devBranch = null
      }
    }
    if (rawHotfix.trim()) {
      if (rawHotfix.trim().toLowerCase() === 'none') {
        hotfixBranch = null
      } else {
        try {
          hotfixBranch = extractVersionedBranchStemInput(rawHotfix, 'hotfixBranch')
        } catch {
          hotfixBranch = null
        }
      }
    }
    return { mainBranch, devBranch, hotfixBranch }
  } catch {
    return { mainBranch: null, devBranch: null, hotfixBranch: null }
  }
}

function makeGitHooksExecutable(localPath: string): void {
  const hooksDir = join(localPath, '.githooks')
  if (!existsSync(hooksDir)) return
  try {
    if (lstatSync(hooksDir).isSymbolicLink()) return
    for (const entry of readdirSync(hooksDir)) {
      const hookFile = join(hooksDir, entry)
      const lst = lstatSync(hookFile)
      if (!lst.isSymbolicLink() && lst.isFile() && (lst.mode & 0o111) === 0) {
        chmodSync(hookFile, 0o755)
      }
    }
  } catch {
    // Non-fatal on filesystems without POSIX mode bits
  }
}

export async function runCloneWorkflow(
  options: CloneWorkflowOptions
): Promise<CloneWorkflowResult> {
  const env = options.env ?? process.env
  const gitLocalEnv = buildLocalGitSubprocessEnv(env)
  const baseCwd = resolve(options.cwd ?? process.cwd())
  const exec = options.exec ?? defaultExecRunner
  const log = options.log ?? (() => {})
  const warnings: string[] = []

  const parsedTarget = parseCloneRepoInput(options.target, {
    ssh: options.ssh,
    host: options.host ?? env.GH_HOST,
    cwd: baseCwd
  })

  const rawDir = options.dir?.trim() || parsedTarget.repo
  const { localPath } = validateLocalDirectoryTarget(rawDir, baseCwd, {
    homeDirectory: options.homeDirectory,
    allowNestedGit: options.allowNestedGit
  })

  const requestedBranch = options.branch
    ? validateBranchNameInput(options.branch, 'branch')
    : 'feat/init-feat'
  const fallbackMain = options.mainBranch
    ? validateBranchNameInput(options.mainBranch, 'main-branch')
    : 'main'
  const fallbackDev = options.devBranch
    ? validateBranchNameInput(options.devBranch, 'dev-branch')
    : 'dev'
  const repositoryLabel = parsedTarget.owner
    ? `${parsedTarget.owner}/${parsedTarget.repo}`
    : parsedTarget.repo

  if (options.dryRun) {
    return {
      dryRun: true,
      repository: repositoryLabel,
      remoteUrl: parsedTarget.remoteUrl,
      localPath,
      mainBranch: fallbackMain,
      devBranch: fallbackDev,
      checkedOutBranch: requestedBranch,
      trackedRemoteBranch: `origin/${requestedBranch}`,
      linkedIssueNumber: null,
      hooksActivated: false,
      envBootstrapped: false,
      dependenciesInstalled: false,
      branches: {
        current: requestedBranch,
        local: [fallbackMain, fallbackDev, requestedBranch],
        remote: [`origin/${fallbackMain}`, `origin/${fallbackDev}`, `origin/${requestedBranch}`]
      },
      warnings
    }
  }

  // Verify `git` binary exists before touching disk
  try {
    exec('git', ['--version'], { env: gitLocalEnv })
  } catch {
    throw new CliError(
      "Required command 'git' is not installed or not found in PATH. Install Git from https://git-scm.com/downloads and try again."
    )
  }

  // Best-effort GitHub token lookup for private HTTPS repositories & issue auto-binding
  let resolvedToken = ''
  let actorLogin = ''
  const isHttpRemote = !parsedTarget.isLocalPath && /^https?:\/\//i.test(parsedTarget.remoteUrl)
  if (!parsedTarget.isLocalPath) {
    try {
      const auth = resolveGitHubToken({
        env: { ...env, GH_HOST: parsedTarget.hostname || 'github.com' },
        readGhCliToken: options.readGhCliToken
      })
      resolvedToken = auth.token
    } catch {
      resolvedToken = ''
    }
  }

  const credArgs =
    isHttpRemote && resolvedToken
      ? ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential']
      : []
  const gitNetEnv: NodeJS.ProcessEnv = resolvedToken
    ? {
        ...gitLocalEnv,
        GH_TOKEN: resolvedToken,
        GH_HOST: parsedTarget.hostname || 'github.com',
        GIT_TERMINAL_PROMPT: '0'
      }
    : gitLocalEnv

  const safetyCloneConfig = [
    '-c',
    'core.symlinks=false',
    ...(parsedTarget.isLocalPath ? [] : ['-c', 'protocol.file.allow=never'])
  ]

  log(`Cloning '${repositoryLabel}' into '${localPath}'...`)
  try {
    exec(
      'git',
      [...credArgs, ...safetyCloneConfig, 'clone', '--', parsedTarget.remoteUrl, localPath],
      {
        cwd: baseCwd,
        env: gitNetEnv,
        timeoutMs: 120_000
      }
    )
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    throw new CliError(
      `Failed to clone '${repositoryLabel}' (${stripControlChars(detail).slice(0, 260)}).`
    )
  }

  exec('git', [...credArgs, 'fetch', '--all', '--prune'], {
    cwd: localPath,
    env: gitNetEnv,
    timeoutMs: 60_000
  })

  const initialRefs = listRepositoryBranches({ localPath, exec, env: gitLocalEnv })
  const remoteSet = new Set(initialRefs.remoteBranches)
  const postCloneCfg = readPostCloneEggyBranchConfig(localPath, exec, gitLocalEnv, remoteSet)

  const effectiveMainCandidate = options.mainBranch
    ? fallbackMain
    : postCloneCfg.mainBranch || fallbackMain
  const effectiveDevCandidate = options.devBranch
    ? fallbackDev
    : postCloneCfg.devBranch || fallbackDev

  const resolvedMainBranch = remoteSet.has(`origin/${effectiveMainCandidate}`)
    ? effectiveMainCandidate
    : remoteSet.has('origin/master')
      ? 'master'
      : initialRefs.currentBranch || effectiveMainCandidate

  const resolvedDevBranch = remoteSet.has(`origin/${effectiveDevCandidate}`)
    ? effectiveDevCandidate
    : remoteSet.has('origin/development')
      ? 'development'
      : effectiveDevCandidate

  if (remoteSet.has(`origin/${resolvedMainBranch}`)) {
    try {
      exec(
        'git',
        ['checkout', '-B', resolvedMainBranch, '--track', `origin/${resolvedMainBranch}`],
        { cwd: localPath, env: gitLocalEnv }
      )
    } catch {
      // Non-fatal
    }
  }

  if (remoteSet.has(`origin/${resolvedDevBranch}`)) {
    log(`Syncing local '${resolvedDevBranch}' tracking 'origin/${resolvedDevBranch}'...`)
    exec(
      'git',
      ['checkout', '-B', resolvedDevBranch, '--track', `origin/${resolvedDevBranch}`],
      { cwd: localPath, env: gitLocalEnv }
    )
  }

  let checkedOutBranch = resolvedMainBranch
  let trackedRemoteBranch: string | null = remoteSet.has(`origin/${resolvedMainBranch}`)
    ? `origin/${resolvedMainBranch}`
    : null

  if (remoteSet.has(`origin/${requestedBranch}`)) {
    log(`Checking out active feature branch '${requestedBranch}'...`)
    exec(
      'git',
      ['checkout', '-B', requestedBranch, '--track', `origin/${requestedBranch}`],
      { cwd: localPath, env: gitLocalEnv }
    )
    checkedOutBranch = requestedBranch
    trackedRemoteBranch = `origin/${requestedBranch}`
  } else if (options.branch) {
    throw new CliError(
      `Remote branch 'origin/${requestedBranch}' does not exist in '${repositoryLabel}'.`
    )
  } else if (remoteSet.has('origin/feat/init-scaff')) {
    // Cloud scaffolding PR is still merging into dev; branch feat/init-feat from feat/init-scaff so all scaffolded files are immediately present!
    log(
      "Creating local 'feat/init-feat' from 'origin/feat/init-scaff' while initial scaffolding PR finishes merging..."
    )
    exec('git', ['checkout', '-B', 'feat/init-feat', 'origin/feat/init-scaff'], {
      cwd: localPath,
      env: gitLocalEnv
    })
    checkedOutBranch = 'feat/init-feat'
    trackedRemoteBranch = null
  } else if (remoteSet.has(`origin/${resolvedDevBranch}`)) {
    log(`Checking out '${resolvedDevBranch}' (run 'eggy task feat "<title>"' to open a new task branch)...`)
    checkedOutBranch = resolvedDevBranch
    trackedRemoteBranch = `origin/${resolvedDevBranch}`
  }

  ensureLocalGitExcludeEntries(localPath, exec, gitLocalEnv)

  const checkedOutCfg = readPostCloneEggyBranchConfig(localPath, exec, gitLocalEnv, remoteSet)
  const resolvedHotfixBranch =
    checkedOutCfg.hotfixBranch !== null
      ? checkedOutCfg.hotfixBranch
      : postCloneCfg.hotfixBranch !== null
        ? postCloneCfg.hotfixBranch
        : 'hotfix'

  const isWorkBranch =
    checkedOutBranch !== resolvedMainBranch &&
    checkedOutBranch !== resolvedDevBranch &&
    checkedOutBranch !== resolvedHotfixBranch &&
    !checkedOutBranch.startsWith(`${resolvedHotfixBranch}/`) &&
    !checkedOutBranch.startsWith('release/')
  let derivedWorkTitle = ''
  if (isWorkBranch) {
    if (checkedOutBranch === 'feat/init-feat') {
      derivedWorkTitle = 'feat: init feat'
    } else {
      try {
        derivedWorkTitle = deriveCommitTitleFromBranch(checkedOutBranch)
      } catch {
        derivedWorkTitle = ''
      }
    }
  }

  // Best-effort GitHub actor, open PR base, & paginated open Issue lookup so `eggy push` auto-detects the linked issue number and target base branch
  let linkedIssueNumber: number | null = null
  let matchedIssueTitle = derivedWorkTitle
  let recoveredEggyBase = resolvedDevBranch
  if (resolvedToken && parsedTarget.owner) {
    const rawTimeout = Number(options.timeoutMs ?? 10_000)
    const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : 10_000
    const apiBaseUrl =
      env.GITHUB_API_URL ||
      (parsedTarget.hostname && parsedTarget.hostname !== 'github.com'
        ? `https://${parsedTarget.hostname}/api/v3`
        : 'https://api.github.com')
    try {
      const client = createGitHubClient({
        token: resolvedToken,
        apiUrl: apiBaseUrl,
        timeoutMs
      })
      const me = await client.getAuthenticatedUser()
      actorLogin = me.login
      if (isWorkBranch) {
        const repoPath = `/repos/${encodeURIComponent(parsedTarget.owner)}/${encodeURIComponent(parsedTarget.repo)}`
        let foundBaseFromOpenPr = false
        try {
          const openPrsRes = await client.request<
            Array<{
              base?: { ref?: unknown } | null
              head?: { ref?: unknown; repo?: { full_name?: unknown; fork?: unknown } | null } | null
            }>
          >(
            `${repoPath}/pulls?state=open&head=${encodeURIComponent(`${parsedTarget.owner}:${checkedOutBranch}`)}&per_page=5`
          )
          if (openPrsRes.ok && Array.isArray(openPrsRes.data)) {
            const fullSlugLower = `${parsedTarget.owner}/${parsedTarget.repo}`.toLowerCase()
            const matchingOpenPr = openPrsRes.data.find(
              (pr) =>
                pr?.head?.ref === checkedOutBranch &&
                !pr?.head?.repo?.fork &&
                (!pr?.head?.repo?.full_name ||
                  String(pr.head.repo.full_name).toLowerCase() === fullSlugLower) &&
                typeof pr?.base?.ref === 'string' &&
                pr.base.ref.trim().length > 0
            )
            if (matchingOpenPr && typeof matchingOpenPr.base?.ref === 'string') {
              const candidateBase = validateBranchNameInput(
                matchingOpenPr.base.ref.trim(),
                'recovered PR base'
              )
              const isStagingOrHotfixCandidate =
                candidateBase.startsWith('release/') ||
                candidateBase.startsWith('hotfix/') ||
                candidateBase.startsWith(`${resolvedHotfixBranch}/`)
              if (!isStagingOrHotfixCandidate || checkedOutBranch.startsWith('fix/')) {
                recoveredEggyBase = candidateBase
                foundBaseFromOpenPr = true
              }
            }
          }
        } catch {
          // Best-effort open PR lookup
        }

        if (derivedWorkTitle) {
          const issuesRes = await listOpenRepositoryIssues(client, repoPath)
          if (issuesRes.ok) {
            const match = issuesRes.items.find(
              (it) =>
                typeof it.number === 'number' &&
                typeof it.title === 'string' &&
                it.title.trim().toLowerCase() === derivedWorkTitle.toLowerCase()
            )
            if (match && typeof match.number === 'number') {
              linkedIssueNumber = match.number
              if (typeof match.title === 'string' && match.title.trim()) {
                matchedIssueTitle = match.title.trim()
              }
              if (!foundBaseFromOpenPr && typeof match.body === 'string') {
                const markerBase = extractEggyTaskBaseMarker(match.body)
                if (markerBase) {
                  try {
                    const validatedMarkerBase = validateBranchNameInput(
                      markerBase,
                      'recovered Issue eggy-task-base'
                    )
                    const isStagingOrHotfixMarker =
                      validatedMarkerBase.startsWith('release/') ||
                      validatedMarkerBase.startsWith('hotfix/') ||
                      validatedMarkerBase.startsWith(`${resolvedHotfixBranch}/`)
                    if (!isStagingOrHotfixMarker || checkedOutBranch.startsWith('fix/')) {
                      recoveredEggyBase = validatedMarkerBase
                    }
                  } catch {
                    // Ignore malformed marker
                  }
                }
              }
            }
          }
        }
      }
    } catch {
      // Offline or unauthenticated public clone — continue cleanly
    }
  }

  if (isWorkBranch) {
    try {
      exec('git', ['config', `branch.${checkedOutBranch}.eggyBase`, recoveredEggyBase], {
        cwd: localPath,
        env: gitLocalEnv
      })
      if (matchedIssueTitle) {
        exec('git', ['config', `branch.${checkedOutBranch}.eggyTitle`, matchedIssueTitle], {
          cwd: localPath,
          env: gitLocalEnv
        })
      }
      if (linkedIssueNumber !== null) {
        exec(
          'git',
          ['config', `branch.${checkedOutBranch}.eggyIssue`, String(linkedIssueNumber)],
          { cwd: localPath, env: gitLocalEnv }
        )
        exec(
          'git',
          ['config', `branch.${checkedOutBranch}.eggyIssueNumber`, String(linkedIssueNumber)],
          { cwd: localPath, env: gitLocalEnv }
        )
      }
    } catch {
      // Non-fatal
    }
  }

  if (options.trustHooks) {
    try {
      exec('git', ['config', 'eggy.hooksTrusted', 'true'], { cwd: localPath, env: gitLocalEnv })
    } catch {
      // Non-fatal
    }
  }

  const effectiveActor =
    options.trustHooks || parsedTarget.isLocalPath
      ? parsedTarget.owner || 'local'
      : actorLogin
  const hookState = reinforceLocalBranchLocksAndTrustedHooks({
    repoRoot: localPath,
    repoOwner: parsedTarget.owner || 'local',
    actorLogin: effectiveActor,
    explicitTrust: Boolean(options.trustHooks || parsedTarget.isLocalPath),
    devBranch: resolvedDevBranch,
    hotfixBranch: resolvedHotfixBranch,
    exec,
    env: gitLocalEnv
  })
  if (hookState.hooksActivated) {
    makeGitHooksExecutable(localPath)
  }
  if (hookState.untrustedHooksWarning) {
    warnings.push(hookState.untrustedHooksWarning)
  }

  const envBootstrapped = bootstrapLocalEnvFileWithSecret(localPath)

  let dependenciesInstalled = false
  const isTrustedForScripts =
    Boolean(options.trustHooks) ||
    parsedTarget.isLocalPath ||
    (Boolean(actorLogin) &&
      actorLogin.trim().toLowerCase() === parsedTarget.owner.trim().toLowerCase())

  if (
    !options.skipInstall &&
    !options.exec &&
    existsSync(join(localPath, 'package.json'))
  ) {
    try {
      const installArgs = isTrustedForScripts
        ? ['install', '--prefer-offline']
        : ['install', '--prefer-offline', '--ignore-scripts']
      log(
        isTrustedForScripts
          ? 'Installing workspace dependencies with pnpm...'
          : 'Installing workspace dependencies with pnpm (--ignore-scripts for third-party repo safety)...'
      )
      exec('pnpm', installArgs, {
        cwd: localPath,
        env: gitLocalEnv,
        timeoutMs: 120_000
      })
      dependenciesInstalled = true
    } catch {
      warnings.push(
        "Skipped automatic 'pnpm install'; run 'pnpm install' inside the cloned directory before starting the dev server."
      )
    }
  }

  const finalRefs = listRepositoryBranches({ localPath, exec, env: gitLocalEnv })
  const cleanLocalBranches = finalRefs.localBranches.map((b) => b.replace(/^[*+]\s*/, '').trim())

  return {
    repository: repositoryLabel,
    remoteUrl: parsedTarget.remoteUrl,
    localPath,
    mainBranch: resolvedMainBranch,
    devBranch: resolvedDevBranch,
    checkedOutBranch: finalRefs.currentBranch || checkedOutBranch,
    trackedRemoteBranch,
    linkedIssueNumber,
    hooksActivated: hookState.hooksActivated,
    envBootstrapped,
    dependenciesInstalled,
    branches: {
      current: finalRefs.currentBranch || checkedOutBranch,
      local: cleanLocalBranches,
      remote: finalRefs.remoteBranches
    },
    warnings
  }
}
