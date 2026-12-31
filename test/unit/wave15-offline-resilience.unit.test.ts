/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  CliError,
  createGitHubClient,
  isRepositoryTrustedLocally,
  parsePositiveIntFlag,
  runCli
} from '../../src/index.js'
import { getTopicHelp, ROOT_HELP } from '../../src/cli-help-catalog.js'
import { defaultExecRunner } from '../../src/git.js'
import { runStashWorkflow } from '../../src/commands/stash.js'

const TOKEN = 'gho_0123456789abcdefghijABCDEFGHIJ'

function initGovernedBareAndLocalRepo(prefix: string): {
  root: string
  bare: string
  local: string
  gitEnv: NodeJS.ProcessEnv
} {
  const root = mkdtempSync(join(tmpdir(), prefix))
  const bare = join(root, 'bare.git')
  const local = join(root, 'work')
  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Test Dev',
    GIT_AUTHOR_EMAIL: 'dev@eggy.example',
    GIT_COMMITTER_NAME: 'Test Dev',
    GIT_COMMITTER_EMAIL: 'dev@eggy.example',
    GIT_TERMINAL_PROMPT: '0'
  }
  execFileSync('git', ['init', '--bare', '--initial-branch=main', bare], { env: gitEnv })
  execFileSync('git', ['clone', bare, local], { env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['config', 'user.name', 'Test Dev'], { cwd: local, env: gitEnv })
  execFileSync('git', ['config', 'user.email', 'dev@eggy.example'], { cwd: local, env: gitEnv })
  execFileSync('git', ['checkout', '-B', 'main'], { cwd: local, env: gitEnv, stdio: 'ignore' })
  mkdirSync(join(local, '.github'), { recursive: true })
  writeFileSync(
    join(local, '.github/eggy.json'),
    JSON.stringify(
      {
        mainBranch: 'main',
        devBranch: 'dev',
        dependabotMode: 'branch-pool',
        dependabotPoolBranch: 'chore/dependabot',
        reviewer: { provider: 'coderabbit', providers: ['coderabbit'] }
      },
      null,
      2
    ),
    'utf8'
  )
  writeFileSync(join(local, 'shared.txt'), 'line-base\n', 'utf8')
  execFileSync('git', ['add', '-A'], { cwd: local, env: gitEnv })
  execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-m', 'chore: init commit'], {
    cwd: local,
    env: gitEnv
  })
  execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: local, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'dev'], { cwd: local, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['push', '-u', 'origin', 'dev'], { cwd: local, env: gitEnv, stdio: 'ignore' })
  return { root, bare, local, gitEnv }
}

test('[D-02] watch help registration, global trailing -C/--cwd hoisting, non-TTY create fast-fail, and same-owner repo trust', async () => {
  const { root, local, gitEnv } = initGovernedBareAndLocalRepo('eggy-w15-s5-help-')
  try {
    assert.match(ROOT_HELP, /watch <pr> \[options\]/)
    assert.match(getTopicHelp('watch'), /Usage: eggy watch <pr-number>/)
    assert.match(getTopicHelp('watch-pr'), /Universal Multi-Reviewer/)

    const watchHelpOut: string[] = []
    assert.equal(await runCli(['watch', '--help'], { stdout: (l) => watchHelpOut.push(l), stderr: () => {} }), 0)
    assert.match(watchHelpOut.join('\n'), /eggy watch <pr-number>/)

    const watchErr: string[] = []
    assert.equal(await runCli(['watch'], { stdout: () => {}, stderr: (l) => watchErr.push(l) }), 1)
    assert.match(watchErr.join('\n'), /Missing or invalid PR number/)

    // Trailing `-C <dir>` and `--cwd=<dir>` hoisting on subcommands without stealing `-m` values
    const docOut: string[] = []
    const docCode = await runCli(['doctor', '--json', '-C', local], {
      env: gitEnv,
      stdout: (l) => docOut.push(l),
      stderr: () => {}
    })
    assert.equal(docCode, 0)
    assert.equal((JSON.parse(docOut.join('\n')) as { workspace: { governed: boolean } }).workspace.governed, true)

    const statusOut: string[] = []
    const statusCode = await runCli(['status', '--offline', '--json', `--cwd=${local}`], {
      env: gitEnv,
      stdout: (l) => statusOut.push(l),
      stderr: () => {}
    })
    assert.equal(statusCode, 0)
    assert.equal((JSON.parse(statusOut.join('\n')) as { currentBranch: string }).currentBranch, 'dev')

    // Non-TTY `eggy create` without target or `--yes` fast-fails cleanly before readline/network
    const createErr: string[] = []
    const createCode = await runCli(['create'], {
      isInteractiveTty: false,
      stdout: () => {},
      stderr: (l) => createErr.push(l)
    })
    assert.equal(createCode, 1)
    assert.match(createErr.join('\n'), /Interactive 'eggy create' requires a TTY terminal/)

    // `isRepositoryTrustedLocally` fails closed against origin-spoofing RCE unless explicitTrust or eggy.hooksTrusted
    assert.equal(
      isRepositoryTrustedLocally({ repoRoot: local, repoOwner: 'Acme', actorLogin: 'acme', env: gitEnv }),
      false
    )
    assert.equal(
      isRepositoryTrustedLocally({ repoRoot: local, explicitTrust: true, env: gitEnv }),
      true
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('[D-02] eggy task --offline creates governed branch with 0 network calls and supports --no-carry & default carry', async () => {
  const { root, local, gitEnv } = initGovernedBareAndLocalRepo('eggy-w15-s5-offline-')
  try {
    execFileSync('git', ['remote', 'set-url', 'origin', 'https://github.com/acme/offline-demo.git'], {
      cwd: local,
      env: gitEnv
    })
    writeFileSync(join(local, 'untracked-wip.txt'), 'leave stashed when --no-carry\n', 'utf8')

    // Offline task creation with dead GITHUB_API_URL succeeds with 0 network requests & honors `--no-carry`
    const offOut: string[] = []
    const offErr: string[] = []
    const offCode = await runCli(
      ['task', 'feat', 'build offline cache', '--scope', 'core', '--no-carry', '--offline', '--json', '-C', local],
      {
        env: { ...gitEnv, GITHUB_API_URL: 'http://127.0.0.1:1', GITHUB_STATUS_URL: 'http://127.0.0.1:1' },
        stdout: (l) => offOut.push(l),
        stderr: (l) => offErr.push(l)
      }
    )
    assert.equal(offCode, 0, offErr.join('\n'))
    const offRes = JSON.parse(offOut.join('\n')) as {
      offline: boolean
      branchName: string
      issueTitle: string
      stashed: boolean
      stashCarried: boolean
    }
    assert.equal(offRes.offline, true)
    assert.equal(offRes.branchName, 'feat/core/build-offline-cache')
    assert.equal(offRes.issueTitle, 'feat(core): build offline cache')
    assert.equal(offRes.stashed, true)
    assert.equal(offRes.stashCarried, false)
    assert.equal(existsSync(join(local, 'untracked-wip.txt')), false)
    assert.equal(
      execFileSync('git', ['config', '--get', 'branch.feat/core/build-offline-cache.eggyPendingIssue'], {
        cwd: local,
        env: gitEnv,
        encoding: 'utf8'
      }).trim(),
      'true'
    )

    // Default `--offline` (and explicit `--carry`) carries dirty changes onto the new branch
    writeFileSync(join(local, 'carry-me.txt'), 'carried offline\n', 'utf8')
    const carryHumanOut: string[] = []
    const carryCode = await runCli(
      ['task', 'fix', 'repair offline sync', '--offline'],
      {
        cwd: local,
        env: { ...gitEnv, GITHUB_API_URL: 'http://127.0.0.1:1' },
        stdout: (l) => carryHumanOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(carryCode, 0)
    assert.equal(existsSync(join(local, 'carry-me.txt')), true)
    assert.match(carryHumanOut.join('\n'), /offline — auto-created on first online 'eggy push'/)

    // Rejects `--cherry-pick` when `--offline` is active
    const cpErr: string[] = []
    const cpCode = await runCli(
      ['task', 'fix', 'bad offline pick', '--release', 'v0.1.0', '--cherry-pick', 'abcdef1', '--offline'],
      { cwd: local, env: gitEnv, stdout: () => {}, stderr: (l) => cpErr.push(l) }
    )
    assert.equal(cpCode, 1)
    assert.match(cpErr.join('\n'), /requires online base verification/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('[D-02, D-03.1] stash --dry-run (apply, pop, drop, branch) mutates 0 refs and sync --resolve theirs resolves Tier-3 cherry-pick conflicts', async () => {
  const { root, bare, local, gitEnv } = initGovernedBareAndLocalRepo('eggy-w15-s5-stash-sync-')
  try {
    execFileSync('git', ['remote', 'set-url', 'origin', 'https://github.com/acme/stash-demo.git'], {
      cwd: local,
      env: gitEnv
    })
    execFileSync('git', ['checkout', '-b', 'feat/stash-work'], { cwd: local, env: gitEnv, stdio: 'ignore' })
    writeFileSync(join(local, 'draft.txt'), 'stash payload\n', 'utf8')
    execFileSync('git', ['stash', 'push', '-u', '-m', 'manual draft work'], { cwd: local, env: gitEnv })

    for (const action of ['apply', 'pop', 'drop', 'branch'] as const) {
      const res = await runStashWorkflow({
        cwd: local,
        action,
        dryRun: true,
        force: true,
        ...(action === 'branch' ? { taskType: 'feat', taskTitle: 'dry stash promote' } : {}),
        env: gitEnv
      })
      assert.equal(res.dropped ?? false, false)
      assert.equal(res.applied ?? false, false)
      assert.equal(existsSync(join(local, 'draft.txt')), false)
    }
    const stashList = execFileSync('git', ['stash', 'list'], { cwd: local, env: gitEnv, encoding: 'utf8' })
    assert.match(stashList, /manual draft work/)
    execFileSync('git', ['stash', 'clear'], { cwd: local, env: gitEnv })

    // Set up conflicting `origin/main` (+ `origin/chore/sync-main-1`) vs `origin/dev` for `eggy sync --resolve theirs`
    execFileSync('git', ['remote', 'set-url', 'origin', bare], { cwd: local, env: gitEnv })
    execFileSync('git', ['checkout', 'main'], { cwd: local, env: gitEnv, stdio: 'ignore' })
    writeFileSync(join(local, 'shared.txt'), 'line-from-main\n', 'utf8')
    execFileSync('git', ['add', 'shared.txt'], { cwd: local, env: gitEnv })
    execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-m', 'fix: hotfix on main'], {
      cwd: local,
      env: gitEnv
    })
    execFileSync('git', ['push', 'origin', 'main'], { cwd: local, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', 'origin', 'main:refs/heads/chore/sync-main-1'], {
      cwd: local,
      env: gitEnv,
      stdio: 'ignore'
    })

    execFileSync('git', ['checkout', 'dev'], { cwd: local, env: gitEnv, stdio: 'ignore' })
    writeFileSync(join(local, 'shared.txt'), 'line-from-dev\n', 'utf8')
    execFileSync('git', ['add', 'shared.txt'], { cwd: local, env: gitEnv })
    execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-m', 'feat: update on dev'], {
      cwd: local,
      env: gitEnv
    })
    execFileSync('git', ['push', 'origin', 'dev'], { cwd: local, env: gitEnv, stdio: 'ignore' })

    const badResolveErr: string[] = []
    assert.equal(
      await runCli(['sync', '--resolve', 'bogus'], {
        cwd: local,
        env: gitEnv,
        stdout: () => {},
        stderr: (l) => badResolveErr.push(l)
      }),
      1
    )
    assert.match(badResolveErr.join('\n'), /Invalid --resolve mode/)

    const syncOut: string[] = []
    const syncErr: string[] = []
    const syncCode = await runCli(['sync', '--resolve', 'theirs', '--no-prune-remote', '--json'], {
      cwd: local,
      env: gitEnv,
      stdout: (l) => syncOut.push(l),
      stderr: (l) => syncErr.push(l)
    })
    assert.equal(syncCode, 0, syncErr.join('\n'))
    const syncRes = JSON.parse(syncOut.join('\n')) as {
      resolvedSyncBranch: string
      replayedCommits: string[]
    }
    assert.equal(syncRes.resolvedSyncBranch, 'chore/sync-main-1')
    assert.equal(syncRes.replayedCommits.length, 1)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('[D-02] parsePositiveIntFlag, createGitHubClient idempotent 3x retry, and deps promote --all -y branch-pool routing', async () => {
  assert.equal(parsePositiveIntFlag('600000', 30_000, { min: 1_000, max: 7_200_000 }), 600_000)
  assert.throws(() => parsePositiveIntFlag('not-a-num', 30_000), CliError)

  // 1) Idempotent GET & GraphQL query retry on 503/ECONNRESET, while POST & GraphQL mutation NEVER retry
  let getCalls = 0
  let postCalls = 0
  let gqlQueryCalls = 0
  let gqlMutationCalls = 0
  const client = createGitHubClient({
    token: TOKEN,
    apiUrl: 'http://127.0.0.1:43210',
    retryCount: 2,
    retryBaseDelayMs: 5,
    fetch: (async (input, init) => {
      const url = String(input)
      if (url.endsWith('/graphql')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { query?: string }
        if (body.query?.trim().startsWith('mutation')) {
          gqlMutationCalls += 1
          return new Response(JSON.stringify({ message: 'Bad Gateway' }), { status: 502 })
        }
        gqlQueryCalls += 1
        if (gqlQueryCalls === 1) {
          return new Response(JSON.stringify({ message: 'Gateway Timeout' }), {
            status: 504,
            headers: { 'retry-after': '0.005' }
          })
        }
        return new Response(JSON.stringify({ data: { viewer: { login: 'acme' } } }), { status: 200 })
      }
      if ((init?.method ?? 'GET') === 'POST') {
        postCalls += 1
        return new Response(JSON.stringify({ message: 'Service Unavailable' }), { status: 503 })
      }
      getCalls += 1
      if (getCalls === 1) {
        const err = new Error('fetch failed') as Error & { cause?: { code: string } }
        err.cause = { code: 'ECONNRESET' }
        throw err
      }
      if (getCalls === 2) {
        return new Response(JSON.stringify({ message: 'Rate limited' }), {
          status: 429,
          headers: { 'retry-after': '0.005' }
        })
      }
      return new Response(JSON.stringify({ login: 'acme' }), { status: 200 })
    }) as typeof fetch
  })

  const user = await client.getAuthenticatedUser()
  assert.equal(user.login, 'acme')
  assert.equal(getCalls, 3)

  const postRes = await client.request('/repos/acme/demo/issues', { method: 'POST', body: { title: 'x' } })
  assert.equal(postRes.status, 503)
  assert.equal(postCalls, 1)

  const gqlQ = await client.graphql!('query { viewer { login } }')
  assert.equal(gqlQ.ok, true)
  assert.equal(gqlQueryCalls, 2)

  const gqlM = await client.graphql!('mutation { markPullRequestReadyForReview(input: {}) { clientMutationId } }')
  assert.equal(gqlM.ok, false)
  assert.equal(gqlMutationCalls, 1)

  // 2) `eggy deps promote --all -y --dry-run --timeout-ms 600000` routes to `chore/dependabot -> dev` pool promotion
  const { root, local, gitEnv } = initGovernedBareAndLocalRepo('eggy-w15-s5-deps-')
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    res.setHeader('Content-Type', 'application/json')
    if (url.pathname.endsWith('/git/ref/heads/chore/dependabot')) {
      res.end(JSON.stringify({ object: { sha: 'b'.repeat(40) } }))
      return
    }
    if (url.pathname.includes('/compare/dev...chore%2Fdependabot') || url.pathname.includes('/compare/dev...chore/dependabot')) {
      res.end(JSON.stringify({ ahead_by: 2, behind_by: 0 }))
      return
    }
    if (url.pathname.endsWith('/issues')) {
      res.end(JSON.stringify([{ number: 7, title: 'chore: dependabot', state: 'open' }]))
      return
    }
    const mockPoolPr = {
      number: 42,
      node_id: 'PR_42',
      title: 'chore(deps): bump foo',
      state: 'open',
      draft: false,
      mergeable: true,
      mergeable_state: 'clean',
      html_url: 'https://github.com/acme/demo/pull/42',
      user: { login: 'dependabot[bot]', type: 'Bot' },
      base: { ref: 'chore/dependabot', repo: { full_name: 'acme/demo' } },
      head: { ref: 'dependabot/npm/foo', sha: 'c'.repeat(40), repo: { full_name: 'acme/demo', fork: false } },
      labels: []
    }
    if (url.pathname.endsWith('/pulls/42')) {
      res.end(JSON.stringify(mockPoolPr))
      return
    }
    if (url.pathname.endsWith('/pulls')) {
      const baseParam = url.searchParams.get('base')
      res.end(JSON.stringify(!baseParam || baseParam === 'chore/dependabot' ? [mockPoolPr] : []))
      return
    }
    if (url.pathname.includes('/check-runs')) {
      res.end(JSON.stringify({ check_runs: [{ id: 1, name: 'test', status: 'completed', conclusion: 'success' }] }))
      return
    }
    res.end(JSON.stringify({}))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const port = (server.address() as { port: number }).port
  try {
    const depsOut: string[] = []
    const depsErr: string[] = []
    const depsCode = await runCli(
      [
        'deps',
        'promote',
        '--all',
        '-y',
        '--dry-run',
        '--repo',
        'acme/demo',
        '--timeout-ms',
        '600000',
        '--json',
        '-C',
        local
      ],
      {
        env: {
          ...gitEnv,
          GH_TOKEN: TOKEN,
          GITHUB_API_URL: `http://127.0.0.1:${port}`,
          GITHUB_GRAPHQL_URL: `http://127.0.0.1:${port}/graphql`
        },
        stdout: (l) => depsOut.push(l),
        stderr: (l) => depsErr.push(l)
      }
    )
    assert.equal(depsCode, 0, depsErr.join('\n'))
    const depsRes = JSON.parse(depsOut.join('\n')) as {
      processed: Array<{ title: string; fromBase?: string; toBase?: string }>
    }
    assert.equal(depsRes.processed.length, 1)
    assert.equal(depsRes.processed[0]?.title, 'chore: dependabot')
    assert.equal(depsRes.processed[0]?.fromBase, 'chore/dependabot')
    assert.equal(depsRes.processed[0]?.toBase, 'dev')
  } finally {
    server.close()
    rmSync(root, { recursive: true, force: true })
  }
})

test('[D-02] commit --dry-run --ai uses DEFAULT_COMMIT_AI_MODELS with Gemini fallback, deduplicates identical test scripts, and honors 5-min FETCH_HEAD TTL', async () => {
  const { root, local, gitEnv } = initGovernedBareAndLocalRepo('eggy-w15-s5-commit-')
  try {
    execFileSync('git', ['remote', 'set-url', 'origin', 'https://github.com/acme/commit-ttl.git'], {
      cwd: local,
      env: gitEnv
    })
    execFileSync('git', ['checkout', '-b', 'feat/wire-offline-cache'], { cwd: local, env: gitEnv, stdio: 'ignore' })
    const dupCmd = 'node -e "require(\'node:fs\').appendFileSync(\'.test-runs\', \'x\')"'
    writeFileSync(
      join(local, 'package.json'),
      JSON.stringify(
        {
          name: 'ttl-demo',
          version: '0.1.0',
          scripts: {
            'test:unit': dupCmd,
            'test:integration': dupCmd,
            'test:e2e': dupCmd
          }
        },
        null,
        2
      ),
      'utf8'
    )
    writeFileSync(join(local, '.gitignore'), '.test-runs\n', 'utf8')
    writeFileSync(join(local, 'cache.test.ts'), 'export const ok = true\n', 'utf8')

    // 1) `--dry-run --ai` tries `gemini-3.5-flash-lite` (404) -> falls back to `gemini-4-hydrogen` (200)
    const calledModels: string[] = []
    const dryAiOut: string[] = []
    const dryAiCode = await runCli(['commit', '--dry-run', '--ai', '--json'], {
      cwd: local,
      env: { ...gitEnv, GEMINI_API_KEY: 'AIzaSyFakeTestKeyForUnitMock000000000' },
      fetchImpl: (async (input) => {
        const u = String(input)
        calledModels.push(u)
        if (u.includes('gemini-3.5-flash-lite')) {
          return new Response('Not Found', { status: 404 })
        }
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        summary: 'wire offline cache layer',
                        description: '- Add offline cache layer and deduplicated test runner'
                      })
                    }
                  ]
                }
              }
            ]
          }),
          { status: 200 }
        )
      }) as typeof fetch,
      stdout: (l) => dryAiOut.push(l),
      stderr: () => {}
    })
    assert.equal(dryAiCode, 0)
    assert.equal(calledModels.length, 2)
    assert.match(calledModels[0]!, /gemini-3\.5-flash-lite/)
    assert.match(calledModels[1]!, /gemini-4-hydrogen/)
    assert.equal(
      (JSON.parse(dryAiOut.join('\n')) as { commitTitle: string }).commitTitle,
      'feat: wire offline cache layer'
    )

    // 2) Fresh `.git/FETCH_HEAD` (< 5 min) skips `git fetch` on non-loopback network origin AND `--check` runs identical test scripts only 1x!
    const fetchHeadPath = join(local, '.git/FETCH_HEAD')
    writeFileSync(fetchHeadPath, 'fresh\n', 'utf8')
    const now = new Date()
    utimesSync(fetchHeadPath, now, now)
    execFileSync('git', ['config', '--local', 'eggy.hooksTrusted', 'true'], { cwd: local, env: gitEnv })

    let fetchCalls = 0
    const commitLogs: string[] = []
    const commitOut: string[] = []
    const commitCode = await runCli(['commit', '--check', '--json'], {
      cwd: local,
      env: gitEnv,
      exec: (file, args, opts) => {
        if (file === 'git' && args.includes('fetch')) {
          fetchCalls += 1
        }
        return defaultExecRunner(file, args, opts)
      },
      stdout: (l) => commitOut.push(l),
      stderr: (l) => commitLogs.push(l)
    })
    assert.equal(commitCode, 0, commitLogs.join('\n'))
    assert.equal(fetchCalls, 0)
    const runMarker = execFileSync('node', ['-e', 'process.stdout.write(require("node:fs").readFileSync(".test-runs","utf8"))'], {
      cwd: local,
      encoding: 'utf8'
    })
    assert.equal(runMarker, 'x')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
