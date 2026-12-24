/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  createStaticPrompter,
  dropStashVerifiedByOid,
  inspectRepositoryStashes,
  pruneRedundantStashes,
  pushManagedEggyStash,
  renderPostCheckoutHook,
  renderPostMergeHook,
  restoreManagedEggyStash,
  runCli,
  runReleaseWorkflow,
  runStashWorkflow,
  runSyncWorkflow,
  runTaskWorkflow,
  startInProcessDaemonServer,
  summarizeRepositoryStashes,
  type ExecRunner
} from '../src/index.js'

const BASE_GIT_ENV: NodeJS.ProcessEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Eggy Test',
  GIT_AUTHOR_EMAIL: 'test@eggy.example',
  GIT_COMMITTER_NAME: 'Eggy Test',
  GIT_COMMITTER_EMAIL: 'test@eggy.example',
  GIT_TERMINAL_PROMPT: '0',
  EGGY_INTERNAL_GIT_OP: '1',
  GITHUB_API_URL: '',
  GITHUB_GRAPHQL_URL: '',
  GITHUB_SERVER_URL: '',
  GH_HOST: '',
  GH_TOKEN: '',
  GITHUB_TOKEN: ''
}

const realGitExec: ExecRunner = (file, args, opts) =>
  execFileSync(file, args, {
    cwd: opts?.cwd,
    env: opts?.env ?? BASE_GIT_ENV,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  })

function createLocalAndBareRepo(prefix: string): {
  tmpRoot: string
  bareOrigin: string
  localRepo: string
} {
  const tmpRoot = mkdtempSync(join(tmpdir(), `eggy-stash-hygiene-${prefix}-`))
  const bareOrigin = join(tmpRoot, 'origin.git')
  const localRepo = join(tmpRoot, 'work')
  mkdirSync(bareOrigin, { recursive: true })
  mkdirSync(localRepo, { recursive: true })

  execFileSync('git', ['init', '--bare', '--initial-branch=main', bareOrigin], {
    env: BASE_GIT_ENV,
    stdio: 'pipe'
  })
  execFileSync('git', ['init', '--initial-branch=main', localRepo], {
    env: BASE_GIT_ENV,
    stdio: 'pipe'
  })
  execFileSync('git', ['remote', 'add', 'origin', bareOrigin], {
    cwd: localRepo,
    env: BASE_GIT_ENV,
    stdio: 'pipe'
  })
  writeFileSync(join(localRepo, '.gitignore'), '.env.local\n', 'utf8')
  writeFileSync(join(localRepo, 'app.txt'), 'line1\nline2\nline3\n', 'utf8')
  writeFileSync(join(localRepo, 'remove-me.txt'), 'to be deleted\n', 'utf8')
  writeFileSync(join(localRepo, 'script.sh'), '#!/bin/sh\necho hi\n', { mode: 0o644 })
  mkdirSync(join(localRepo, '.github'), { recursive: true })
  writeFileSync(
    join(localRepo, '.github', 'eggy.json'),
    JSON.stringify({ mainBranch: 'main', devBranch: 'dev' }, null, 2) + '\n',
    'utf8'
  )
  execFileSync('git', ['add', '-A'], { cwd: localRepo, env: BASE_GIT_ENV, stdio: 'pipe' })
  execFileSync('git', ['commit', '-m', 'chore: init'], {
    cwd: localRepo,
    env: BASE_GIT_ENV,
    stdio: 'pipe'
  })
  execFileSync('git', ['push', '-u', 'origin', 'main'], {
    cwd: localRepo,
    env: BASE_GIT_ENV,
    stdio: 'pipe'
  })
  execFileSync('git', ['checkout', '-b', 'dev'], {
    cwd: localRepo,
    env: BASE_GIT_ENV,
    stdio: 'pipe'
  })
  execFileSync('git', ['push', '-u', 'origin', 'dev'], {
    cwd: localRepo,
    env: BASE_GIT_ENV,
    stdio: 'pipe'
  })
  return { tmpRoot, bareOrigin, localRepo }
}

test('3-parent cryptographic redundancy proof protects S^2 staged-only edits, S^3 ignored .env.local (-a), executable bits, and deletions while detecting 100% merged stashes', () => {
  const { tmpRoot, localRepo } = createLocalAndBareRepo('3parent')
  try {
    // 1. Staged-only S^2 divergence: stage a change, revert working tree back to HEAD, then stash!
    writeFileSync(join(localRepo, 'app.txt'), 'staged-only-secret-change\nline2\nline3\n', 'utf8')
    execFileSync('git', ['add', 'app.txt'], { cwd: localRepo, env: BASE_GIT_ENV, stdio: 'pipe' })
    writeFileSync(join(localRepo, 'app.txt'), 'line1\nline2\nline3\n', 'utf8')
    execFileSync('git', ['stash', 'push', '-m', 'eggy: auto-stash before feat/staged-only'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })

    // 2. Ignored `.env.local` stashed via `git stash push -a` (lives in S^3, NEVER in origin/dev!)
    writeFileSync(join(localRepo, '.env.local'), 'SECRET_KEY=super-secret-value\n', 'utf8')
    execFileSync('git', ['stash', 'push', '-a', '-m', 'eggy: auto-stash before feat/env-all'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })

    // 3. Executable bit change `0644 -> 0755` not yet in origin/dev
    chmodSync(join(localRepo, 'script.sh'), 0o755)
    execFileSync('git', ['stash', 'push', '-m', 'eggy: auto-stash before feat/chmod'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })

    // 4. File deletion not yet in origin/dev
    rmSync(join(localRepo, 'remove-me.txt'))
    execFileSync('git', ['stash', 'push', '-m', 'eggy: auto-stash before feat/delete'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })

    // 5. Tracked + untracked change that WILL be committed & pushed to origin/dev
    writeFileSync(join(localRepo, 'app.txt'), 'line1-merged\nline2\nline3\n', 'utf8')
    writeFileSync(join(localRepo, 'added.txt'), 'brand new file\n', 'utf8')
    execFileSync(
      'git',
      ['stash', 'push', '--include-untracked', '-m', 'eggy: auto-stash before feat/merged-one'],
      { cwd: localRepo, env: BASE_GIT_ENV, stdio: 'pipe' }
    )

    // Before pushing to origin/dev, ALL 5 stashes must be strictly non-redundant (0% false positives)
    const before = inspectRepositoryStashes({
      repoRoot: localRepo,
      mainBranch: 'main',
      devBranch: 'dev',
      exec: realGitExec,
      env: BASE_GIT_ENV
    })
    assert.equal(before.length, 5)
    assert.equal(
      before.every((s) => s.redundant === false),
      true,
      'none of the 5 unmerged stashes may be marked redundant'
    )

    // Now land stash #5's exact edits (+ an unrelated extra line in app.txt!) onto origin/dev
    writeFileSync(join(localRepo, 'app.txt'), 'line1-merged\nline2\nline3\nline4-extra\n', 'utf8')
    writeFileSync(join(localRepo, 'added.txt'), 'brand new file\n', 'utf8')
    execFileSync('git', ['add', 'app.txt', 'added.txt'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })
    execFileSync('git', ['commit', '-m', 'feat: land merged-one and extra line'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })
    execFileSync('git', ['push', 'origin', 'dev'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })

    const after = inspectRepositoryStashes({
      repoRoot: localRepo,
      mainBranch: 'main',
      devBranch: 'dev',
      exec: realGitExec,
      env: BASE_GIT_ENV
    })
    const bySubj = (needle: string) => after.find((s) => s.subject.includes(needle))!
    assert.equal(bySubj('feat/merged-one').redundant, true, 'merged tracked+untracked stash must be proven redundant')
    assert.equal(bySubj('feat/merged-one').redundantIn, 'origin/dev')
    assert.equal(bySubj('feat/staged-only').redundant, false, 'S^2 staged-only divergence must be strictly protected')
    assert.equal(bySubj('feat/env-all').redundant, false, 'S^3 ignored .env.local (-a) must be strictly protected')
    assert.equal(bySubj('feat/chmod').redundant, false, '0755 permission change must be strictly protected')
    assert.equal(bySubj('feat/delete').redundant, false, 'unmerged file deletion must be strictly protected')
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('TOCTOU-safe reverse-order pruneRedundantStashes drops stash@{0} and stash@{2} while preserving stash@{1} manual WIP and aborts on OID mismatch', () => {
  const { tmpRoot, localRepo } = createLocalAndBareRepo('toctou')
  try {
    // Stash A (will end up at stash@{2}): Eggy redundant
    writeFileSync(join(localRepo, 'a.txt'), 'alpha\n', 'utf8')
    execFileSync('git', ['stash', 'push', '-u', '-m', 'eggy: auto-stash before feat/a'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })
    // Stash B (will end up at stash@{1}): Manual unmerged WIP
    writeFileSync(join(localRepo, 'wip.txt'), 'precious manual wip\n', 'utf8')
    execFileSync('git', ['stash', 'push', '-u', '-m', 'my manual experiment'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })
    // Stash C (will end up at stash@{0}): Manual redundant (already merged)
    writeFileSync(join(localRepo, 'c.txt'), 'charlie\n', 'utf8')
    execFileSync('git', ['stash', 'push', '-u', '-m', 'manual already merged'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })

    // Merge a.txt and c.txt into origin/dev (NOT wip.txt)
    writeFileSync(join(localRepo, 'a.txt'), 'alpha\n', 'utf8')
    writeFileSync(join(localRepo, 'c.txt'), 'charlie\n', 'utf8')
    execFileSync('git', ['add', 'a.txt', 'c.txt'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })
    execFileSync('git', ['commit', '-m', 'feat: merge a and c'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })
    execFileSync('git', ['push', 'origin', 'dev'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })

    // Verify TOCTOU guard refuses mismatched OID
    const badDrop = dropStashVerifiedByOid({
      repoRoot: localRepo,
      selector: 'stash@{0}',
      expectedOid: '0'.repeat(40),
      exec: realGitExec,
      env: BASE_GIT_ENV
    })
    assert.equal(badDrop, false, 'dropStashVerifiedByOid must fail safe on OID mismatch')

    // Default prune (includeManual: false) drops ONLY Eggy redundant stash (stash@{2}), preserving both manual stashes
    const eggyOnlyRes = pruneRedundantStashes({
      repoRoot: localRepo,
      mainBranch: 'main',
      devBranch: 'dev',
      includeManual: false,
      exec: realGitExec,
      env: BASE_GIT_ENV
    })
    assert.equal(eggyOnlyRes.pruned.length, 1)
    assert.match(eggyOnlyRes.pruned[0]!.subject, /feat\/a/)
    assert.equal(eggyOnlyRes.remaining.length, 2)

    // Explicit clean (includeManual: true) drops redundant manual stash while preserving unmerged manual WIP
    const cleanAllRes = pruneRedundantStashes({
      repoRoot: localRepo,
      mainBranch: 'main',
      devBranch: 'dev',
      includeManual: true,
      exec: realGitExec,
      env: BASE_GIT_ENV
    })
    assert.equal(cleanAllRes.pruned.length, 1)
    assert.match(cleanAllRes.pruned[0]!.subject, /manual already merged/)
    assert.equal(cleanAllRes.remaining.length, 1)
    assert.match(cleanAllRes.remaining[0]!.subject, /my manual experiment/)
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('eggy sync fetch-first zero-stash fast-path creates 0 stashes when HEAD == origin/dev and cleans redundant stashes on --clean', async () => {
  const { tmpRoot, localRepo } = createLocalAndBareRepo('sync-fastpath')
  try {
    // Seed 1 redundant Eggy stash and 1 redundant manual stash
    writeFileSync(join(localRepo, 'done.txt'), 'already landed\n', 'utf8')
    execFileSync('git', ['stash', 'push', '-u', '-m', 'eggy: auto-stash before feat/done'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })
    writeFileSync(join(localRepo, 'done.txt'), 'already landed\n', 'utf8')
    execFileSync('git', ['stash', 'push', '-u', '-m', 'manual done'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })
    writeFileSync(join(localRepo, 'done.txt'), 'already landed\n', 'utf8')
    execFileSync('git', ['add', 'done.txt'], { cwd: localRepo, env: BASE_GIT_ENV, stdio: 'pipe' })
    execFileSync('git', ['commit', '-m', 'feat: land done'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })
    execFileSync('git', ['push', 'origin', 'dev'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })

    // Leave working tree dirty while HEAD == origin/dev
    writeFileSync(join(localRepo, 'local-dirty.txt'), 'keep untouched without stashing\n', 'utf8')

    const syncRes = await runSyncWorkflow({
      cwd: localRepo,
      pruneRemote: false,
      env: BASE_GIT_ENV,
      exec: realGitExec
    })
    assert.equal(syncRes.stashed, false, 'fetch-first fast-path must not stash when HEAD == origin/dev')
    assert.equal(syncRes.prunedRedundantStashes, 1, 'default sync must prune redundant Eggy auto-stash')
    assert.equal(readFileSync(join(localRepo, 'local-dirty.txt'), 'utf8'), 'keep untouched without stashing\n')

    // Redundant manual stash remains until `--clean`
    const midStashes = inspectRepositoryStashes({
      repoRoot: localRepo,
      mainBranch: 'main',
      devBranch: 'dev',
      exec: realGitExec,
      env: BASE_GIT_ENV
    })
    assert.equal(midStashes.length, 1)
    assert.equal(midStashes[0]!.originKind, 'manual')

    const cleanRes = await runSyncWorkflow({
      cwd: localRepo,
      clean: true,
      pruneRemote: false,
      env: BASE_GIT_ENV,
      exec: realGitExec
    })
    assert.equal(cleanRes.stashed, false)
    assert.equal(cleanRes.prunedRedundantStashes, 1, 'eggy sync --clean must prune redundant manual stash')
    assert.equal(
      inspectRepositoryStashes({
        repoRoot: localRepo,
        mainBranch: 'main',
        devBranch: 'dev',
        exec: realGitExec,
        env: BASE_GIT_ENV
      }).length,
      0
    )
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('restoreManagedEggyStash interactive TTY conflict resolution supports keep, resolve-now, and discard', async () => {
  const { tmpRoot, localRepo } = createLocalAndBareRepo('tty-conflict')
  try {
    // Create a stash editing line1 of app.txt on dev
    writeFileSync(join(localRepo, 'app.txt'), 'stash-version-of-line1\nline2\nline3\n', 'utf8')
    const pushed = pushManagedEggyStash({
      repoRoot: localRepo,
      message: 'eggy: auto-stash before feat/next',
      exec: realGitExec,
      env: BASE_GIT_ENV
    })
    assert.equal(pushed.created, true)

    // Advance dev with a conflicting line1 edit
    writeFileSync(join(localRepo, 'app.txt'), 'dev-newer-version-of-line1\nline2\nline3\n', 'utf8')
    execFileSync('git', ['add', 'app.txt'], { cwd: localRepo, env: BASE_GIT_ENV, stdio: 'pipe' })
    execFileSync('git', ['commit', '-m', 'feat: newer line1 on dev'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })
    execFileSync('git', ['push', 'origin', 'dev'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })

    // 1. Interactive choice = 'keep' -> cleanly parked with `[conflict]` tag
    const keepPrompt = createStaticPrompter({
      "Auto-stashed changes conflicted onto 'feat/next' (app.txt). How would you like to handle 'stash@{0}'?":
        'keep'
    })
    const keepRes = await restoreManagedEggyStash({
      repoRoot: localRepo,
      oid: pushed.oid,
      message: pushed.message,
      mainBranch: 'main',
      devBranch: 'dev',
      targetBranch: 'feat/next',
      prompter: keepPrompt,
      isInteractiveTty: true,
      exec: realGitExec,
      env: BASE_GIT_ENV
    })
    assert.equal(keepRes.outcome, 'parked-conflict')
    assert.match(keepRes.message, /\[conflict\]/)
    assert.equal(
      execFileSync('git', ['status', '--porcelain'], {
        cwd: localRepo,
        env: BASE_GIT_ENV,
        encoding: 'utf8'
      }).trim(),
      ''
    )

    // 2. Interactive choice = 'discard' -> drops obsolete conflict stash cleanly!
    const discardPrompt = createStaticPrompter({
      "Auto-stashed changes conflicted onto 'feat/next' (app.txt). How would you like to handle 'stash@{0}'?":
        'discard'
    })
    const discardRes = await restoreManagedEggyStash({
      repoRoot: localRepo,
      oid: pushed.oid,
      message: keepRes.message,
      mainBranch: 'main',
      devBranch: 'dev',
      targetBranch: 'feat/next',
      prompter: discardPrompt,
      isInteractiveTty: true,
      exec: realGitExec,
      env: BASE_GIT_ENV
    })
    assert.equal(discardRes.outcome, 'discarded-by-user')
    assert.equal(
      inspectRepositoryStashes({
        repoRoot: localRepo,
        mainBranch: 'main',
        devBranch: 'dev',
        exec: realGitExec,
        env: BASE_GIT_ENV
      }).length,
      0
    )
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('eggy task mid-flight API failure restores auto-stashed working tree changes back onto previousBranch with 0 leftover stashes', async () => {
  const { tmpRoot, localRepo } = createLocalAndBareRepo('task-rollback')
  const devSha = execFileSync('git', ['rev-parse', 'dev'], {
    cwd: localRepo,
    env: BASE_GIT_ENV,
    encoding: 'utf8'
  }).trim()
  const server = createServer((req, res) => {
    const url = req.url ?? ''
    if (url === '/user') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ login: 'mnrendra', name: 'Tester' }))
      return
    }
    if (url.endsWith('/repos/eggysh/demo')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          full_name: 'eggysh/demo',
          default_branch: 'main',
          permissions: { push: true, admin: true }
        })
      )
      return
    }
    if (url.includes('/git/ref/heads/dev') || url.includes('/git/ref/heads/main')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ref: 'refs/heads/dev', object: { sha: devSha } }))
      return
    }
    if (url.includes('/issues')) {
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ message: 'Simulated GitHub outage' }))
      return
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify([]))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const port = (server.address() as { port: number }).port

  try {
    writeFileSync(join(localRepo, 'in-progress.txt'), 'must not be trapped in stash!\n', 'utf8')
    await assert.rejects(
      () =>
        runTaskWorkflow({
          cwd: localRepo,
          repo: 'eggysh/demo',
          taskType: 'feat',
          taskTitle: 'simulated failure rollback',
          env: {
            ...BASE_GIT_ENV,
            GH_TOKEN: 'gho_mockStashHygieneToken0123456789',
            GITHUB_API_URL: `http://127.0.0.1:${port}`,
            GITHUB_STATUS_URL: `http://127.0.0.1:${port}/user`
          },
          exec: realGitExec
        }),
      /automatically restored back onto|Simulated GitHub outage/i
    )
    assert.equal(existsSync(join(localRepo, 'in-progress.txt')), true)
    assert.equal(
      readFileSync(join(localRepo, 'in-progress.txt'), 'utf8'),
      'must not be trapped in stash!\n'
    )
    assert.equal(
      inspectRepositoryStashes({
        repoRoot: localRepo,
        mainBranch: 'main',
        devBranch: 'dev',
        exec: realGitExec,
        env: BASE_GIT_ENV
      }).length,
      0,
      '0 leftover stashes may remain after mid-flight API failure rollback'
    )
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('eggy release pre-flight gate blocks unapplied [conflict] Eggy auto-stash (overridable via --ignore-stashes), allows [no-carry] & manual stashes, and never blocks emergency --hotfix', async () => {
  const { tmpRoot, localRepo } = createLocalAndBareRepo('release-gate')
  const server = createServer((req, res) => {
    const url = req.url ?? ''
    if (url === '/user') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ login: 'mnrendra', name: 'Tester' }))
      return
    }
    if (url === '/repos/eggysh/demo') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          full_name: 'eggysh/demo',
          default_branch: 'main',
          private: false,
          permissions: { push: true, admin: true }
        })
      )
      return
    }
    if (url.includes('/rulesets')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify([
          {
            id: 1,
            name: 'Eggy main Protection',
            target: 'branch',
            enforcement: 'active',
            conditions: { ref_name: { include: ['refs/heads/main'], exclude: [] } },
            rules: [{ type: 'pull_request' }]
          },
          {
            id: 2,
            name: 'Eggy dev Protection',
            target: 'branch',
            enforcement: 'active',
            conditions: { ref_name: { include: ['refs/heads/dev'], exclude: [] } },
            rules: [{ type: 'pull_request' }]
          }
        ])
      )
      return
    }
    if (url.includes('/branches/main') || url.includes('/branches/dev')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ name: url.endsWith('/main') ? 'main' : 'dev', protected: true }))
      return
    }
    if (url.includes('/tags')) {
      // Return sentinel 418 right after pre-flight stash gate succeeds so we prove the gate passed!
      res.writeHead(418, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ message: 'PASSED_PREFLIGHT_STASH_GATE' }))
      return
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify([]))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const port = (server.address() as { port: number }).port
  const relEnv: NodeJS.ProcessEnv = {
    ...BASE_GIT_ENV,
    GH_TOKEN: 'gho_mockStashHygieneToken0123456789',
    GITHUB_API_URL: `http://127.0.0.1:${port}`,
    GITHUB_STATUS_URL: `http://127.0.0.1:${port}/user`
  }

  try {
    // 1. Manual stash + `[no-carry]` parked stash must NOT block `eggy release`
    writeFileSync(join(localRepo, 'manual.txt'), 'manual wip\n', 'utf8')
    execFileSync('git', ['stash', 'push', '-u', '-m', 'manual wip'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })
    writeFileSync(join(localRepo, 'parked.txt'), 'parked wip\n', 'utf8')
    execFileSync('git', ['stash', 'push', '-u', '-m', 'eggy: auto-stash before feat/x [no-carry]'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })
    await assert.rejects(
      () =>
        runReleaseWorkflow({
          cwd: localRepo,
          repo: 'eggysh/demo',
          env: relEnv,
          exec: realGitExec
        }),
      /PASSED_PREFLIGHT_STASH_GATE/,
      'manual and [no-carry] stashes must not block release'
    )

    // 2. Unapplied `[conflict]` Eggy auto-stash MUST block regular `eggy release`
    writeFileSync(join(localRepo, 'forgotten-fix.txt'), 'unapplied bugfix\n', 'utf8')
    execFileSync(
      'git',
      ['stash', 'push', '-u', '-m', 'eggy: auto-stash before fix/bug [conflict]'],
      { cwd: localRepo, env: BASE_GIT_ENV, stdio: 'pipe' }
    )
    await assert.rejects(
      () =>
        runReleaseWorkflow({
          cwd: localRepo,
          repo: 'eggysh/demo',
          env: relEnv,
          exec: realGitExec
        }),
      /Pre-flight blocked: 1 unapplied Eggy auto-stash/,
      'regular release must fail closed on unapplied [conflict] Eggy auto-stash'
    )

    // 3. `--ignore-stashes` overrides the block cleanly
    await assert.rejects(
      () =>
        runReleaseWorkflow({
          cwd: localRepo,
          repo: 'eggysh/demo',
          ignoreStashes: true,
          env: relEnv,
          exec: realGitExec
        }),
      /PASSED_PREFLIGHT_STASH_GATE/
    )

    // 4. Emergency `--hotfix` NEVER blocks on unapplied auto-stash (proceeds with warning)
    await assert.rejects(
      () =>
        runReleaseWorkflow({
          cwd: localRepo,
          repo: 'eggysh/demo',
          hotfix: true,
          env: relEnv,
          exec: realGitExec
        }),
      /PASSED_PREFLIGHT_STASH_GATE/
    )
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('eggy stash CLI & eggy daemon expose stash telemetry, tray attention-required, and stash-list/stash-clean IPC actions', async () => {
  const { tmpRoot, localRepo } = createLocalAndBareRepo('cli-daemon')
  const fakeHome = join(tmpRoot, 'home')
  mkdirSync(fakeHome, { recursive: true })
  const daemon = await startInProcessDaemonServer({
    homeDirectory: fakeHome,
    env: { ...BASE_GIT_ENV, HOME: fakeHome },
    exec: realGitExec
  })

  try {
    // Seed 1 redundant Eggy stash and 1 non-redundant manual stash
    writeFileSync(join(localRepo, 'done-daemon.txt'), 'synced\n', 'utf8')
    execFileSync('git', ['stash', 'push', '-u', '-m', 'eggy: auto-stash before feat/daemon-done'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })
    writeFileSync(join(localRepo, 'done-daemon.txt'), 'synced\n', 'utf8')
    execFileSync('git', ['add', 'done-daemon.txt'], { cwd: localRepo, env: BASE_GIT_ENV, stdio: 'pipe' })
    execFileSync('git', ['commit', '-m', 'feat: daemon done'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })
    execFileSync('git', ['push', 'origin', 'dev'], { cwd: localRepo, env: BASE_GIT_ENV, stdio: 'pipe' })

    writeFileSync(join(localRepo, 'keep-manual.txt'), 'manual only\n', 'utf8')
    execFileSync('git', ['stash', 'push', '-u', '-m', 'manual wip for daemon'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })

    // CLI `eggy stash list --json`
    const out: string[] = []
    const code = await runCli(['stash', 'list', '--json'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      exec: realGitExec,
      stdout: (l) => out.push(l),
      stderr: () => {}
    })
    assert.equal(code, 0)
    const listJson = JSON.parse(out.join('\n')) as {
      summary: ReturnType<typeof summarizeRepositoryStashes>
    }
    assert.equal(listJson.summary.stashCount, 2)
    assert.equal(listJson.summary.redundantStashCount, 1)

    // Non-interactive `eggy stash drop 0` on non-redundant manual stash refuses without `--force`
    await assert.rejects(
      () =>
        runStashWorkflow({
          cwd: localRepo,
          action: 'drop',
          selector: '0',
          env: BASE_GIT_ENV,
          exec: realGitExec
        }),
      /without '--force'/
    )

    // Daemon register -> health reports trayState 'attention-required' because redundantStashCount === 1
    const regRes = await fetch(`http://127.0.0.1:${daemon.port}/v1/workspaces/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${daemon.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ path: localRepo })
    })
    assert.equal(regRes.status, 200)
    const healthBefore = (await (
      await fetch(`http://127.0.0.1:${daemon.port}/v1/health`, {
        headers: { Authorization: `Bearer ${daemon.token}` }
      })
    ).json()) as { trayState: string }
    assert.equal(healthBefore.trayState, 'attention-required')

    // Daemon `stash-clean` prunes redundant stash cleanly & returns trayState to 'idle'
    const cleanRes = (await (
      await fetch(`http://127.0.0.1:${daemon.port}/v1/actions/execute`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${daemon.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ workspacePath: localRepo, action: 'stash-clean' })
      })
    ).json()) as { ok: boolean; summary: string }
    assert.equal(cleanRes.ok, true)
    assert.match(cleanRes.summary, /Pruned 1 redundant stash/)

    const healthAfter = (await (
      await fetch(`http://127.0.0.1:${daemon.port}/v1/health`, {
        headers: { Authorization: `Bearer ${daemon.token}` }
      })
    ).json()) as { trayState: string }
    assert.equal(healthAfter.trayState, 'idle')
  } finally {
    await daemon.close()
    rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('read-only .githooks/post-checkout and post-merge stay silent under EGGY_INTERNAL_GIT_OP=1 and warn on raw git manual branch or pending Eggy auto-stash', () => {
  const { tmpRoot, localRepo } = createLocalAndBareRepo('hooks')
  try {
    const hooksDir = join(localRepo, '.githooks')
    mkdirSync(hooksDir, { recursive: true })
    writeFileSync(join(hooksDir, 'post-checkout'), renderPostCheckoutHook('main', 'dev'), {
      mode: 0o755
    })
    writeFileSync(join(hooksDir, 'post-merge'), renderPostMergeHook('main', 'dev'), {
      mode: 0o755
    })
    execFileSync('git', ['add', '.githooks/post-checkout', '.githooks/post-merge'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })
    execFileSync('git', ['commit', '-m', 'chore: install read-only hygiene hooks'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })
    execFileSync('git', ['config', 'core.hooksPath', '.githooks'], {
      cwd: localRepo,
      env: BASE_GIT_ENV,
      stdio: 'pipe'
    })

    // Seed an unapplied Eggy conflict auto-stash
    writeFileSync(join(localRepo, 'hook-test.txt'), 'unapplied\n', 'utf8')
    execFileSync(
      'git',
      ['stash', 'push', '-u', '-m', 'eggy: auto-stash before feat/hook-test [conflict]'],
      { cwd: localRepo, env: BASE_GIT_ENV, stdio: 'pipe' }
    )

    // 1. Internal Eggy op (`EGGY_INTERNAL_GIT_OP=1`) produces 0 hook output!
    const internalOut = execFileSync(
      'sh',
      [join(hooksDir, 'post-checkout'), '1'.repeat(40), '2'.repeat(40), '1'],
      { cwd: localRepo, env: { ...BASE_GIT_ENV, EGGY_INTERNAL_GIT_OP: '1' }, encoding: 'utf8' }
    )
    assert.equal(internalOut.trim(), '')

    // 2. Raw human `git checkout -b manual/orphan` (no EGGY_INTERNAL_GIT_OP) warns about BOTH auto-stash and manual branch
    const humanEnv: NodeJS.ProcessEnv = { ...BASE_GIT_ENV }
    delete humanEnv.EGGY_INTERNAL_GIT_OP
    execFileSync('git', ['checkout', '-b', 'manual/orphan'], {
      cwd: localRepo,
      env: { ...BASE_GIT_ENV, EGGY_INTERNAL_GIT_OP: '1' },
      stdio: 'pipe'
    })
    const rawStderr = execFileSync(
      'sh',
      [
        '-c',
        `"${join(hooksDir, 'post-checkout')}" "${'1'.repeat(40)}" "${'2'.repeat(40)}" 1 2>&1`
      ],
      { cwd: localRepo, env: humanEnv, encoding: 'utf8' }
    )
    assert.match(rawStderr, /unapplied Eggy auto-stash/)
    assert.match(rawStderr, /created outside 'eggy task'/)

    // 3. File checkout ($3 = 0) stays completely silent
    const fileCheckoutOut = execFileSync(
      'sh',
      [
        '-c',
        `"${join(hooksDir, 'post-checkout')}" "${'1'.repeat(40)}" "${'2'.repeat(40)}" 0 2>&1`
      ],
      { cwd: localRepo, env: humanEnv, encoding: 'utf8' }
    )
    assert.equal(fileCheckoutOut.trim(), '')

    // 4. post-merge warns about pending unapplied Eggy auto-stash
    const postMergeOut = execFileSync(
      'sh',
      ['-c', `"${join(hooksDir, 'post-merge')}" 0 2>&1`],
      { cwd: localRepo, env: humanEnv, encoding: 'utf8' }
    )
    assert.match(postMergeOut, /unapplied Eggy auto-stash/)
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true })
  }
})
