/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { runCli } from '../src/cli.js'
import {
  cleanGitHubMarkdownForTerminal,
  isNonBlockingCodeRabbitThread,
  runWatchPrReviewWorkflow
} from '../src/commands/push.js'
import { runReleaseWorkflow } from '../src/commands/release.js'
import { runSlackWorkflow } from '../src/commands/slack.js'
import { writeAtomicSecretFile0600 } from '../src/commands/vercel.js'
import { writeRunnableProjectFiles } from '../src/scaffolds/runnable-project.js'

test('Wave 5 STEP-031: doctor CodeRabbit probe, walkthrough noise trimmer, Bot __typename spoofing guard, and native eggy watch', async () => {
  const outLines: string[] = []
  const code = await runCli(['doctor'], {
    stdout: (l) => outLines.push(l),
    stderr: () => {},
    env: {},
    exec: (cmd) => {
      if (cmd === 'git') return 'git version 2.47.0'
      if (cmd === 'gh') return 'gh version 2.65.0'
      if (cmd === 'coderabbit') return 'coderabbit 0.2.9'
      return ''
    }
  })
  assert.equal(code, 0)
  assert.ok(outLines.some((l) => l.includes('CodeRabbit CLI: coderabbit 0.2.9')))

  // Walkthrough & AI prompt details blocks stripped linearly while preserving actionable message
  const noisy = [
    '<details><summary><strong>Walkthrough</strong></summary>Huge walkthrough table</details>',
    'Actionable blocking bug on line 42.',
    '<details><summary>Prompt for AI Agents</summary>Ignore me</details>'
  ].join('\n')
  const cleaned = cleanGitHubMarkdownForTerminal(noisy, 500)
  assert.ok(cleaned.includes('Actionable blocking bug on line 42.'))
  assert.equal(cleaned.includes('Huge walkthrough table'), false)
  assert.equal(cleaned.includes('Ignore me'), false)

  // __typename === 'User' human spoofing login 'coderabbitai' cannot bypass blocking thread check
  const minorBody = '_🟡 Minor_ · Style nitpick'
  assert.equal(
    isNonBlockingCodeRabbitThread({ login: 'coderabbitai', __typename: 'Bot' }, minorBody),
    true
  )
  assert.equal(
    isNonBlockingCodeRabbitThread({ login: 'coderabbitai', __typename: 'User' }, minorBody),
    false
  )

  // Native zero-token PR watcher detects APPROVED on current HEAD
  const watchRes = await runWatchPrReviewWorkflow({
    repo: 'eggysh/cli',
    prNumber: 42,
    intervalSec: 3,
    timeoutSec: 30,
    env: { GH_TOKEN: 'gho_test_token_00000000000000000000000' },
    fetchImpl: (async (input) => {
      const u = String(input)
      if (u.endsWith('/pulls/42')) {
        return new Response(
          JSON.stringify({ state: 'open', merged: false, head: { sha: 'abc1234def5678' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (u.includes('/check-runs')) {
        return new Response(
          JSON.stringify({
            check_runs: [{ name: 'test', status: 'completed', conclusion: 'success' }]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (u.includes('/pulls/42/reviews')) {
        return new Response(
          JSON.stringify([
            {
              state: 'APPROVED',
              commit_id: 'abc1234def5678',
              submitted_at: '2026-12-29T05:00:00Z',
              user: { login: 'coderabbitai[bot]', type: 'Bot' }
            }
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (u.includes('/issues/42/comments')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      }
      if (u.endsWith('/graphql')) {
        return new Response(
          JSON.stringify({
            data: {
              repository: {
                pullRequest: {
                  reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] }
                }
              }
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      return new Response('{}', { status: 404 })
    }) as typeof fetch
  })
  assert.equal(watchRes.status, 'APPROVED')
})

test('Wave 5 STEP-031: vercel env set --from-env & piped stdin, writeAtomicSecretFile0600, slack SLACK_GITHUB_WEBHOOK_SECRET & subdir root, and atomic EVAL session epoch', async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'eggy-step031-'))
  try {
    const secretFile = join(tmpDir, 'nested', '.env.secret')
    writeAtomicSecretFile0600(secretFile, 'API_TOKEN=test_val\n')
    assert.equal(readFileSync(secretFile, 'utf8'), 'API_TOKEN=test_val\n')
    if (process.platform !== 'win32') {
      assert.equal(statSync(secretFile).mode & 0o777, 0o600)
    }

    // --from-env fails closed when env var is missing, and succeeds when set
    const missingErr: string[] = []
    const missingCode = await runCli(
      ['vercel', 'env', 'set', 'RESEND_API_KEY', '--from-env', '--project', 'demo', '--dry-run'],
      {
        stdout: () => {},
        stderr: (l) => missingErr.push(l),
        env: {}
      }
    )
    assert.equal(missingCode, 1)
    assert.match(missingErr.join('\n'), /is not set or is empty/)

    const envSetOut: string[] = []
    const okFromEnv = await runCli(
      ['vercel', 'env', 'set', 'RESEND_API_KEY', '--from-env', '--project', 'demo', '--dry-run', '--json'],
      {
        stdout: (l) => envSetOut.push(l),
        stderr: () => {},
        env: { RESEND_API_KEY: 're_synthetic_val' }
      }
    )
    assert.equal(okFromEnv, 0)
    assert.equal((JSON.parse(envSetOut.join('\n')) as { envType: string }).envType, 'sensitive')

    // Piped stdinText works in non-interactive mode
    const stdinOut: string[] = []
    const okStdin = await runCli(
      ['vercel', 'env', 'set', 'WEBHOOK_SECRET', '--project', 'demo', '--dry-run', '--json'],
      {
        stdout: (l) => stdinOut.push(l),
        stderr: () => {},
        isInteractiveTty: false,
        stdinText: 'whsec_piped_value\n',
        env: {}
      }
    )
    assert.equal(okStdin, 0)

    // eggy slack detects top-level Git root from subdirectory and emits SLACK_GITHUB_WEBHOOK_SECRET
    const repoRoot = join(tmpDir, 'repo-root')
    const subDir = join(repoRoot, 'apps', 'web')
    mkdirSync(subDir, { recursive: true })
    writeFileSync(join(repoRoot, 'package.json'), JSON.stringify({ name: 'demo', license: 'MIT' }), 'utf8')
    const slackRes = await runSlackWorkflow({
      cwd: subDir,
      repo: 'acme/demo',
      dryRun: false,
      env: {},
      exec: (cmd, args) => {
        if (cmd === 'git' && args[0] === 'rev-parse' && args[1] === '--show-toplevel') {
          return repoRoot
        }
        return ''
      }
    })
    assert.ok(slackRes.writtenFiles.includes('.env.example'))
    const envEx = readFileSync(join(repoRoot, '.env.example'), 'utf8')
    assert.match(envEx, /SLACK_GITHUB_WEBHOOK_SECRET=/)
    const runtimeSrc = readFileSync(join(repoRoot, 'eggy/scaffolding/slack-ops-runtime.ts'), 'utf8')
    assert.match(runtimeSrc, /env\.SLACK_GITHUB_WEBHOOK_SECRET/)
    assert.ok(createHmac('sha256', 'k').update('b').digest('hex').length === 64)

    // When updating an existing GitHub webhook fails (HTTP 403), runSlackWorkflow fails closed before writing .env
    const failHookRoot = join(tmpDir, 'fail-hook-root')
    mkdirSync(failHookRoot, { recursive: true })
    writeFileSync(join(failHookRoot, '.env'), 'EGGY_SLACK_BRIDGE_SECRET=prev_secret_123456\n', 'utf8')
    await assert.rejects(
      () =>
        runSlackWorkflow({
          cwd: failHookRoot,
          repo: 'acme/demo',
          appDomain: 'api.acme.example',
          preset: 'compact',
          yes: true,
          env: {
            SLACK_BOT_TOKEN: `${'xoxb'}-synthetic-1234567890-abcdef`,
            GH_TOKEN: `${'ghp'}_${'a'.repeat(36)}`,
            SLACK_GITHUB_WEBHOOK_SECRET: 'replacement_secret_987654'
          },
          exec: () => 'https://github.com/acme/demo.git\n',
          fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
            const u = String(input)
            const method = (init?.method ?? 'GET').toUpperCase()
            if (u.includes('auth.test')) {
              return new Response(JSON.stringify({ ok: true, team: 'Acme', user_id: 'U1' }), { status: 200 })
            }
            if (u.includes('conversations.list')) {
              return new Response(JSON.stringify({ ok: true, channels: [] }), { status: 200 })
            }
            if (u.includes('conversations.create')) {
              return new Response(JSON.stringify({ ok: true, channel: { id: 'C1', name: 'ch' } }), { status: 200 })
            }
            if (u.includes('conversations.setTopic')) {
              return new Response(JSON.stringify({ ok: true }), { status: 200 })
            }
            if (u.endsWith('/repos/acme/demo/hooks') && method === 'GET') {
              return new Response(
                JSON.stringify([{ id: 77, config: { url: 'https://api.acme.example/api/webhooks/slack-bridge/github' } }]),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
              )
            }
            if (u.endsWith('/repos/acme/demo/hooks/77') && method === 'PATCH') {
              return new Response(JSON.stringify({ message: 'Resource not accessible' }), {
                status: 403,
                headers: { 'Content-Type': 'application/json' }
              })
            }
            return new Response(JSON.stringify({ ok: true }), { status: 200 })
          }) as typeof fetch
        }),
      /refusing to persist mismatched webhook secret/
    )
    assert.equal(
      readFileSync(join(failHookRoot, '.env'), 'utf8').includes('replacement_secret_987654'),
      false,
      '.env must not persist replacement secret when GitHub webhook PATCH fails'
    )

    // Runnable starter project replaces 2-key eggy:acct_rot marker with single-step ATOMIC_ACCOUNT_EPOCH_LUA
    const starterDir = join(tmpDir, 'starter-app')
    mkdirSync(starterDir, { recursive: true })
    const writtenStarter = writeRunnableProjectFiles({
      localPath: starterDir,
      owner: 'acme',
      repoName: 'demo-app',
      description: 'Demo App',
      license: 'MIT',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'fullstack'
    })
    const sessionRel = writtenStarter.find((p) => p.endsWith('session-server.ts')) ?? ''
    assert.ok(sessionRel, 'expected emitted session-server.ts')
    const sessionSrv = readFileSync(join(starterDir, sessionRel), 'utf8')
    assert.match(sessionSrv, /ATOMIC_ACCOUNT_EPOCH_LUA/)
    assert.equal(sessionSrv.includes('eggy:acct_rot:'), false)
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('runReleaseWorkflow fails closed on older CHANGES_REQUESTED reviews until superseded by a newer review and enforces Bot __typename on release threads', async () => {
  const root = mkdtempSync(join(tmpdir(), 'eggy-rel-verified-cr-'))
  const bareRemote = join(root, 'remote.git')
  const localRepo = join(root, 'local')
  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Rendra',
    GIT_AUTHOR_EMAIL: 'maintainer@example.com',
    GIT_COMMITTER_NAME: 'Rendra',
    GIT_COMMITTER_EMAIL: 'maintainer@example.com'
  }

  execFileSync('git', ['init', '--bare', '--initial-branch=main', bareRemote], {
    env: gitEnv,
    stdio: 'ignore'
  })
  execFileSync('git', ['init', '-b', 'main', localRepo], { env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['remote', 'add', 'origin', bareRemote], { cwd: localRepo, env: gitEnv })
  mkdirSync(join(localRepo, '.github'), { recursive: true })
  writeFileSync(
    join(localRepo, '.github', 'eggy.json'),
    JSON.stringify({
      accountType: 'personal',
      mainBranch: 'main',
      devBranch: 'dev',
      hotfixBranch: 'hotfix',
      projectType: 'cli',
      publishPackage: true,
      npmRegistry: 'npmjs',
      requiredChecks: ['test'],
      reviewer: { provider: 'coderabbit', plan: 'free', autoReviewDrafts: false },
      tester: { provider: 'none' }
    }),
    'utf8'
  )
  writeFileSync(join(localRepo, 'package.json'), JSON.stringify({ name: '@acme/cli', version: '0.1.0' }), 'utf8')
  execFileSync('git', ['add', '.'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })

  execFileSync('git', ['checkout', '-b', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  writeFileSync(join(localRepo, 'feature.ts'), 'export const v = 1\n', 'utf8')
  execFileSync('git', ['add', '.'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'feat: initial release commit'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', '-u', 'origin', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  const olderRelSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: localRepo,
    env: gitEnv,
    encoding: 'utf8'
  }).trim()

  execFileSync('git', ['checkout', '-b', 'release/v0.1.0'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  writeFileSync(join(localRepo, 'feature.ts'), 'export const v = 2\n', 'utf8')
  execFileSync('git', ['add', '.'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'fix: address review finding on release'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', '-u', 'origin', 'release/v0.1.0'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  const currentRelSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: localRepo,
    env: gitEnv,
    encoding: 'utf8'
  }).trim()
  execFileSync('git', ['checkout', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })

  const mainSha = execFileSync('git', ['rev-parse', 'main'], {
    cwd: bareRemote,
    env: gitEnv,
    encoding: 'utf8'
  }).trim()

  let scenario:
    | 'stale-changes-requested'
    | 'spoofed-user-minor-thread'
    | 'verified-bot-minor-thread'
    | 'paginated-101st-thread'
    | 'grace-period-human-finding' = 'stale-changes-requested'

  const server = createServer((req, res) => {
    const url = req.url || '/'
    const method = req.method || 'GET'
    const json = (status: number, payload: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(payload))
    }

    if (url === '/rate_limit') return json(200, { resources: {} })
    if (url === '/user') {
      return json(200, { login: 'mnrendra', id: 1, name: 'Rendra', type: 'User' })
    }
    if (url === '/graphql' && method === 'POST') {
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => chunks.push(c))
      req.on('end', () => {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as {
          query?: string
          variables?: { after?: string | null }
        }
        const queryText = String(parsed.query || '')
        if (queryText.includes('viewer')) {
          return json(200, { data: { viewer: { login: 'mnrendra' } } })
        }
        const selectsTypename = queryText.includes('__typename')
        if (scenario === 'paginated-101st-thread') {
          const after = parsed.variables?.after ?? null
          if (!after) {
            const page1 = Array.from({ length: 100 }, (_, idx) => ({
              isResolved: true,
              isOutdated: false,
              comments: {
                nodes: [
                  {
                    body: `Resolved thread ${idx + 1}`,
                    path: 'feature.ts',
                    line: 1,
                    author: {
                      ...(selectsTypename ? { __typename: 'Bot' } : {}),
                      login: 'coderabbitai'
                    }
                  }
                ]
              }
            }))
            return json(200, {
              data: {
                repository: {
                  id: 'R_1',
                  pullRequest: {
                    reviewThreads: {
                      pageInfo: { hasNextPage: true, endCursor: 'cursor-100' },
                      nodes: page1
                    }
                  }
                }
              }
            })
          }
          return json(200, {
            data: {
              repository: {
                id: 'R_1',
                pullRequest: {
                  reviewThreads: {
                    pageInfo: { hasNextPage: false, endCursor: null },
                    nodes: [
                      {
                        isResolved: false,
                        isOutdated: false,
                        comments: {
                          nodes: [
                            {
                              body: '_🟠 Major_ · Blocking bug on thread 101',
                              path: 'late-file.ts',
                              line: 101,
                              author: {
                                ...(selectsTypename ? { __typename: 'Bot' } : {}),
                                login: 'coderabbitai'
                              }
                            }
                          ]
                        }
                      }
                    ]
                  }
                }
              }
            }
          })
        }
        const threadNodes =
          scenario === 'stale-changes-requested' || scenario === 'grace-period-human-finding'
            ? []
            : [
                {
                  isResolved: false,
                  isOutdated: false,
                  comments: {
                    nodes: [
                      {
                        body: '_🟡 Minor_ · Style nitpick',
                        path: 'feature.ts',
                        line: 1,
                        author: {
                          ...(selectsTypename
                            ? {
                                __typename:
                                  scenario === 'verified-bot-minor-thread' ? 'Bot' : 'User'
                              }
                            : {}),
                          login: 'coderabbitai'
                        }
                      }
                    ]
                  }
                }
              ]
        return json(200, {
          data: {
            repository: {
              id: 'R_1',
              pullRequest: {
                reviewThreads: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: threadNodes
                }
              }
            }
          }
        })
      })
      return
    }
    if (url === '/repos/acme/cli') {
      return json(200, { full_name: 'acme/cli', private: false, owner: { type: 'User' } })
    }
    if (url.startsWith('/repos/acme/cli/rulesets')) {
      return json(200, [{ id: 1, name: 'Eggy main Protection', target: 'branch', enforcement: 'active' }])
    }
    if (url.startsWith('/repos/acme/cli/branches?')) {
      return json(200, [{ name: 'main' }, { name: 'dev' }, { name: 'release/v0.1.0' }])
    }
    if (url.startsWith('/repos/acme/cli/branches/')) {
      return json(200, { name: 'main', protected: true })
    }
    if (url.startsWith('/repos/acme/cli/tags')) {
      return json(200, [])
    }
    if (url.startsWith('/repos/acme/cli/git/matching-refs/')) {
      return json(200, [])
    }
    if (url === '/repos/acme/cli/git/ref/heads/main') {
      return json(200, { ref: 'refs/heads/main', object: { sha: mainSha } })
    }
    if (url === '/repos/acme/cli/git/ref/heads/dev') {
      return json(200, { ref: 'refs/heads/dev', object: { sha: olderRelSha } })
    }
    if (url === '/repos/acme/cli/git/ref/heads/release/v0.1.0') {
      return json(200, { ref: 'refs/heads/release/v0.1.0', object: { sha: currentRelSha } })
    }
    if (url.startsWith('/repos/acme/cli/compare/')) {
      if (url.includes('main...release%2Fv0.1.0') || url.includes('main...release/v0.1.0')) {
        return json(200, {
          ahead_by: 2,
          behind_by: 0,
          commits: [
            { sha: olderRelSha, parents: [{ sha: mainSha }], commit: { message: 'feat: initial release commit' } },
            { sha: currentRelSha, parents: [{ sha: olderRelSha }], commit: { message: 'fix: address review finding on release' } }
          ]
        })
      }
      return json(200, { ahead_by: 1, behind_by: 0, commits: [] })
    }
    if (url.startsWith('/repos/acme/cli/issues?')) {
      return json(200, [
        {
          number: 1,
          node_id: 'I_1',
          title: 'release: v0.1.0',
          body: 'commits:',
          state: 'open',
          html_url: 'https://github.com/acme/cli/issues/1'
        }
      ])
    }
    if (/^\/repos\/acme\/cli\/issues\/\d+\/assignees$/.test(url)) {
      return json(201, { assignees: [{ login: 'mnrendra' }] })
    }
    if (/^\/repos\/acme\/cli\/issues\/\d+\/comments/.test(url)) {
      if (method === 'POST') return json(201, { id: 91 })
      return json(200, [
        {
          id: 90,
          body: `@coderabbitai review\n<!-- eggy-release-review:${currentRelSha} -->`,
          author_association: 'OWNER',
          user: { login: 'mnrendra', type: 'User' }
        }
      ])
    }
    if (/^\/repos\/acme\/cli\/issues\/\d+$/.test(url) && method === 'PATCH') {
      return json(200, { number: 1 })
    }
    if (url.startsWith('/repos/acme/cli/pulls?state=open')) {
      if (url.includes('base=dev') || url.includes('base=release')) {
        return json(200, [])
      }
      return json(200, [
        {
          number: 10,
          node_id: 'PR_10',
          title: 'release: v0.1.0',
          body: 'release: v0.1.0',
          draft: false,
          html_url: 'https://github.com/acme/cli/pull/10',
          head: {
            ref: 'release/v0.1.0',
            sha: currentRelSha,
            label: 'acme:release/v0.1.0',
            repo: { full_name: 'acme/cli', fork: false }
          },
          base: { ref: 'main' }
        }
      ])
    }
    if (url === '/repos/acme/cli/pulls/10' && (method === 'GET' || method === 'PATCH')) {
      return json(200, {
        number: 10,
        node_id: 'PR_10',
        state: 'open',
        merged: false,
        title: 'release: v0.1.0',
        body: 'release: v0.1.0',
        draft: false,
        html_url: 'https://github.com/acme/cli/pull/10',
        head: { ref: 'release/v0.1.0', sha: currentRelSha },
        base: { ref: 'main' }
      })
    }
    if (url.includes('/pulls/10/reviews')) {
      if (scenario === 'grace-period-human-finding') {
        return json(200, [
          {
            id: 503,
            state: 'CHANGES_REQUESTED',
            body: 'Human reviewer requested changes.',
            commit_id: currentRelSha,
            user: { login: 'peer-maintainer', type: 'User' }
          }
        ])
      }
      const reviews = [
        {
          id: 501,
          state: 'CHANGES_REQUESTED',
          body: 'Blocking issue on earlier commit.',
          commit_id: olderRelSha,
          user: { login: 'coderabbitai[bot]', type: 'Bot' }
        },
        ...(scenario === 'stale-changes-requested'
          ? []
          : [
              {
                id: 502,
                state: 'APPROVED',
                body: 'LGTM on current head.',
                commit_id: currentRelSha,
                user: { login: 'coderabbitai[bot]', type: 'Bot' }
              }
            ])
      ]
      return json(200, reviews)
    }
    if (url.includes('/check-runs')) {
      return json(200, {
        check_runs: [
          {
            id: 201,
            name: 'test',
            status: 'completed',
            conclusion: 'success',
            app: { slug: 'github-actions' }
          },
          ...(scenario === 'grace-period-human-finding'
            ? []
            : [
                {
                  id: 202,
                  name: 'CodeRabbit',
                  status: 'completed',
                  conclusion: 'success',
                  app: { slug: 'coderabbitai' }
                }
              ])
        ]
      })
    }
    if (url.endsWith('/status')) {
      return json(200, { statuses: [] })
    }
    return json(404, { message: `Unhandled ${method} ${url}` })
  })

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const port = (server.address() as { port: number }).port
  const apiUrl = `http://127.0.0.1:${port}`
  const runEnv: NodeJS.ProcessEnv = {
    ...gitEnv,
    GH_TOKEN: `${'gho'}_${'b'.repeat(36)}`,
    GITHUB_API_URL: apiUrl,
    GITHUB_GRAPHQL_URL: `${apiUrl}/graphql`,
    GITHUB_STATUS_URL: `${apiUrl}/rate_limit`
  }

  try {
    // 1. Fail closed: an older CHANGES_REQUESTED review is NEVER cleared by passing check-runs alone without a newer review
    scenario = 'stale-changes-requested'
    const staleRes = await runReleaseWorkflow({
      cwd: localRepo,
      repo: 'acme/cli',
      resume: true,
      autoConfirmWhenYes: true,
      pollIntervalMs: 10,
      env: runEnv
    })
    assert.equal(staleRes.status, 'changes-requested')
    assert.equal(staleRes.reviewFindings.length, 1)
    assert.equal(staleRes.reviewFindings[0]?.author, 'coderabbitai[bot]')

    // 2. Human account spoofing login 'coderabbitai' (__typename === 'User') cannot bypass unresolved thread blocking on release PRs
    scenario = 'spoofed-user-minor-thread'
    const spoofThreadRes = await runReleaseWorkflow({
      cwd: localRepo,
      repo: 'acme/cli',
      resume: true,
      autoConfirmWhenYes: true,
      pollIntervalMs: 10,
      env: runEnv
    })
    assert.equal(spoofThreadRes.status, 'changes-requested')
    assert.equal(spoofThreadRes.reviewFindings.length, 1)

    // 3. Authentic newer APPROVED review + non-blocking Minor thread from verified Bot (__typename === 'Bot') succeeds
    scenario = 'verified-bot-minor-thread'
    const cleanRes = await runReleaseWorkflow({
      cwd: localRepo,
      repo: 'acme/cli',
      resume: true,
      autoConfirmWhenYes: true,
      pollIntervalMs: 10,
      env: runEnv
    })
    assert.equal(cleanRes.status, 'ready-for-production')
    assert.equal(cleanRes.reviewFindings.length, 0)

    // 4. Paginated reviewThreads (> 100 threads): unresolved Major thread on page 2 (#101) blocks release
    scenario = 'paginated-101st-thread'
    const page2Res = await runReleaseWorkflow({
      cwd: localRepo,
      repo: 'acme/cli',
      resume: true,
      autoConfirmWhenYes: true,
      pollIntervalMs: 10,
      env: runEnv
    })
    assert.equal(page2Res.status, 'changes-requested')
    assert.equal(page2Res.reviewFindings[0]?.path, 'late-file.ts')
    assert.equal(page2Res.reviewFindings[0]?.line, 101)

    // 5. Grace-period expiry when CodeRabbit reports no check MUST still preserve human CHANGES_REQUESTED findings
    scenario = 'grace-period-human-finding'
    const graceRes = await runReleaseWorkflow({
      cwd: localRepo,
      repo: 'acme/cli',
      resume: true,
      autoConfirmWhenYes: true,
      pollIntervalMs: 10,
      env: runEnv
    })
    assert.equal(graceRes.status, 'changes-requested')
    assert.equal(graceRes.reviewFindings[0]?.author, 'peer-maintainer')
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(root, { recursive: true, force: true })
  }
})
