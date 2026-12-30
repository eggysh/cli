/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { runCli } from '../src/cli.js'
import { runCommitWorkflow } from '../src/commands/commit.js'
import {
  buildCoolifyScaffoldingBundle,
  buildCoolifyServerBootstrapScript
} from '../src/commands/coolify.js'
import { probeLocalCodeRabbitCli } from '../src/commands/create.js'
import { runInitWorkflow } from '../src/commands/ops.js'
import { EXCLUDED_TRIGGER_BOT_LOGINS, runPushWorkflow } from '../src/commands/push.js'
import { runReleaseWorkflow } from '../src/commands/release.js'
import { isMatchingVercelProjectRepoLink, runSlackWorkflow } from '../src/commands/slack.js'
import { runVercelWorkflow } from '../src/commands/vercel.js'
import { writeRunnableProjectFiles } from '../src/scaffolds/runnable-project.js'
import { renderPreCommitHook } from '../src/templates.js'

test('probeLocalCodeRabbitCli enforces CR_CLI_SKIP_LOGIN=1, PII redaction, --no-coderabbit-cli skip, and graceful missing-binary handling', () => {
  // 1. Explicit --no-coderabbit-cli makes 0 subprocess calls
  let calls = 0
  const disabled = probeLocalCodeRabbitCli({
    coderabbitCli: false,
    cwd: process.cwd(),
    exec: () => {
      calls += 1
      return ''
    }
  })
  assert.equal(disabled.enabled, false)
  assert.equal(disabled.installed, false)
  assert.equal(calls, 0)

  // 2. Implicit undefined inside CI / test runtime skips cleanly
  const ciSkipped = probeLocalCodeRabbitCli({
    coderabbitCli: undefined,
    cwd: process.cwd(),
    env: { CI: 'true' },
    exec: () => {
      calls += 1
      return ''
    }
  })
  assert.equal(ciSkipped.enabled, false)
  assert.equal(calls, 0)

  // 3. Explicit coderabbitCli: true sets CR_CLI_SKIP_LOGIN=1, strips GH_TOKEN, and redacts email/token PII
  let seenArgs: string[] = []
  let seenEnv: NodeJS.ProcessEnv = {}
  const logs: string[] = []
  const fakePat = ['ghp', 'A'.repeat(38)].join('_')
  const authReady = probeLocalCodeRabbitCli({
    coderabbitCli: true,
    cwd: process.cwd(),
    env: { GH_TOKEN: fakePat },
    exec: (cmd, args, opts) => {
      assert.equal(cmd, 'coderabbit')
      seenArgs = args
      seenEnv = opts?.env ?? {}
      return `Logged in as alice.dev@example.org (token ${fakePat})`
    },
    log: (m) => logs.push(m)
  })
  assert.deepEqual(seenArgs, ['auth', 'status', '--agent'])
  assert.equal(seenEnv.CR_CLI_SKIP_LOGIN, '1')
  assert.equal(seenEnv.GH_TOKEN, undefined)
  assert.equal(authReady.enabled, true)
  assert.equal(authReady.installed, true)
  assert.equal(authReady.authenticated, true)
  assert.match(authReady.summary, /<redacted-email>/)
  assert.match(authReady.summary, /<redacted-token>/)
  assert.doesNotMatch(authReady.summary, /alice\.dev@example\.org/)
  assert.equal(logs.length, 1)

  // 4. Unauthenticated output is detected cleanly
  const unauthed = probeLocalCodeRabbitCli({
    coderabbitCli: true,
    cwd: process.cwd(),
    exec: () => 'Not logged in. Run coderabbit auth login.'
  })
  assert.equal(unauthed.installed, true)
  assert.equal(unauthed.authenticated, false)

  // 5. Missing binary is non-blocking
  const missingLogs: string[] = []
  const missing = probeLocalCodeRabbitCli({
    coderabbitCli: true,
    cwd: process.cwd(),
    exec: () => {
      throw new Error('ENOENT: coderabbit not found')
    },
    log: (m) => missingLogs.push(m)
  })
  assert.equal(missing.enabled, true)
  assert.equal(missing.installed, false)
  assert.equal(missing.authenticated, false)
  assert.equal(missingLogs.length, 1)
})

test('eggy init wires --coderabbit-cli and --no-coderabbit-cli through runCli and runInitWorkflow', async () => {
  const repoDir = mkdtempSync(join(tmpdir(), 'eggy-w10-init-cr-'))
  try {
    execFileSync('git', ['init', '-b', 'main', repoDir], { stdio: 'ignore' })
    execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/acme/demo.git'], {
      cwd: repoDir,
      stdio: 'ignore'
    })
    writeFileSync(join(repoDir, 'package.json'), '{"name":"demo","version":"0.1.0"}\n', 'utf8')

    const dryNoCr = await runInitWorkflow({
      cwd: repoDir,
      coderabbitCli: false,
      dryRun: true
    })
    assert.equal(dryNoCr.coderabbitCli?.enabled, false)
    assert.match(dryNoCr.coderabbitCli?.summary ?? '', /--no-coderabbit-cli/)

    const outLines: string[] = []
    const code = await runCli(['init', '--dry-run', '--no-coderabbit-cli', '--json'], {
      cwd: repoDir,
      env: { ...process.env, GITHUB_API_URL: 'https://api.github.com' },
      stdout: (l: string) => outLines.push(l),
      stderr: () => {}
    })
    assert.equal(code, 0)
    const parsed = JSON.parse(outLines.join('\n')) as {
      coderabbitCli?: { enabled: boolean; summary: string }
    }
    assert.equal(parsed.coderabbitCli?.enabled, false)

    const outEnabled: string[] = []
    const codeEnabled = await runCli(['init', '--dry-run', '--coderabbit-cli', '--json'], {
      cwd: repoDir,
      env: { ...process.env, GITHUB_API_URL: 'https://api.github.com' },
      stdout: (l: string) => outEnabled.push(l),
      stderr: () => {}
    })
    assert.equal(codeEnabled, 0)
    const parsedEnabled = JSON.parse(outEnabled.join('\n')) as {
      coderabbitCli?: { enabled: boolean; summary: string }
    }
    assert.equal(parsedEnabled.coderabbitCli?.enabled, true)
  } finally {
    rmSync(repoDir, { recursive: true, force: true })
  }
})

test('EXCLUDED_TRIGGER_BOT_LOGINS & release Draft->Ready server updatedAt + orphan queued CodeRabbit check handling', async () => {
  assert.equal(EXCLUDED_TRIGGER_BOT_LOGINS.has('coderabbitai'), true)
  assert.equal(EXCLUDED_TRIGGER_BOT_LOGINS.has('coderabbitai[bot]'), true)

  const repoDir = mkdtempSync(join(tmpdir(), 'eggy-w10-rel-cr-'))
  let promotedToReady = false
  let releaseRefCreated = false
  const releaseSha = 'b'.repeat(40)
  const mainSha = 'a'.repeat(40)
  const server = createServer((req, res) => {
    const url = req.url || '/'
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const bodyStr = Buffer.concat(chunks).toString('utf8')
      res.setHeader('content-type', 'application/json')
      if (url === '/rate_limit') {
        res.end(JSON.stringify({ rate: { remaining: 5000 } }))
        return
      }
      if (url === '/graphql') {
        if (bodyStr.includes('createLinkedBranch')) {
          releaseRefCreated = true
          res.end(
            JSON.stringify({
              data: {
                createLinkedBranch: {
                  linkedBranch: { id: 'LB_1', ref: { name: 'release/v0.1.1' } }
                }
              }
            })
          )
          return
        }
        if (bodyStr.includes('markPullRequestReadyForReview')) {
          promotedToReady = true
          res.end(
            JSON.stringify({
              data: {
                markPullRequestReadyForReview: {
                  pullRequest: { isDraft: false, updatedAt: '2026-12-30T10:00:10Z' }
                }
              }
            })
          )
          return
        }
        if (bodyStr.includes('reviewThreads')) {
          res.end(
            JSON.stringify({
              data: {
                repository: {
                  pullRequest: {
                    reviewThreads: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] }
                  }
                }
              }
            })
          )
          return
        }
        res.end(JSON.stringify({ data: {} }))
        return
      }
      if (url === '/user') {
        res.end(JSON.stringify({ login: 'devowner', id: 1, node_id: 'U_1', type: 'User' }))
        return
      }
      if (url === '/repos/devowner/demo') {
        res.end(
          JSON.stringify({
            id: 10,
            full_name: 'devowner/demo',
            private: false,
            owner: { login: 'devowner', type: 'User' }
          })
        )
        return
      }
      if (url.includes('/rulesets')) {
        res.end(JSON.stringify([{ id: 1, name: 'Eggy main Protection', enforcement: 'active' }]))
        return
      }
      if (url.includes('/branches?')) {
        res.end(JSON.stringify([{ name: 'main' }, { name: 'dev' }]))
        return
      }
      if (url.includes('/tags')) {
        res.end(JSON.stringify([{ name: 'v0.1.0', commit: { sha: mainSha } }]))
        return
      }
      if (url.includes('/git/ref/heads/main')) {
        res.end(JSON.stringify({ object: { sha: mainSha } }))
        return
      }
      if (url.includes('/git/ref/heads/dev')) {
        res.end(JSON.stringify({ object: { sha: releaseSha } }))
        return
      }
      if (url.includes('/git/ref/heads/release')) {
        if (!releaseRefCreated) {
          res.statusCode = 404
          res.end(JSON.stringify({ message: 'Not Found' }))
          return
        }
        res.end(JSON.stringify({ object: { sha: releaseSha } }))
        return
      }
      if (url.includes('/git/refs') && req.method === 'POST') {
        releaseRefCreated = true
        res.statusCode = 201
        res.end(JSON.stringify({ ref: 'refs/heads/release/v0.1.1', object: { sha: releaseSha } }))
        return
      }
      if (url.includes('/compare/')) {
        if (url.includes('main...dev') || url.includes('main...release')) {
          res.end(
            JSON.stringify({
              ahead_by: 1,
              behind_by: 0,
              commits: [{ sha: releaseSha, commit: { message: 'fix: patch release gate' }, parents: [{}] }]
            })
          )
          return
        }
        res.end(JSON.stringify({ ahead_by: 0, behind_by: 0, commits: [] }))
        return
      }
      if (url.includes('/issues?')) {
        res.end(JSON.stringify([]))
        return
      }
      if (url.endsWith('/issues') && req.method === 'POST') {
        res.statusCode = 201
        res.end(
          JSON.stringify({
            number: 11,
            node_id: 'I_11',
            title: 'release: v0.1.1',
            html_url: 'https://github.com/devowner/demo/issues/11'
          })
        )
        return
      }
      if (url.includes('/assignees')) {
        res.end(JSON.stringify({}))
        return
      }
      if (url.includes('/pulls?')) {
        res.end(JSON.stringify([]))
        return
      }
      if (url.endsWith('/pulls') && req.method === 'POST') {
        res.statusCode = 201
        res.end(
          JSON.stringify({
            number: 12,
            node_id: 'PR_12',
            draft: true,
            title: 'release: v0.1.1',
            html_url: 'https://github.com/devowner/demo/pull/12',
            head: { sha: releaseSha, ref: 'release/v0.1.1' }
          })
        )
        return
      }
      if (url.includes('/check-runs')) {
        const runs = !promotedToReady
          ? [
              { id: 101, name: 'test', status: 'completed', conclusion: 'success', completed_at: '2026-12-30T10:00:02Z' },
              {
                id: 102,
                name: 'CodeRabbit',
                status: 'completed',
                conclusion: 'success',
                completed_at: '2026-12-30T10:00:03Z',
                app: { slug: 'coderabbitai' },
                output: { title: 'Review skipped (Draft)' }
              }
            ]
          : [
              { id: 101, name: 'test', status: 'completed', conclusion: 'success', completed_at: '2026-12-30T10:00:02Z' },
              // Orphan duplicate queued CodeRabbit check-run alongside formal APPROVED review on releaseSha
              {
                id: 202,
                name: 'CodeRabbit',
                status: 'queued',
                conclusion: null,
                app: { slug: 'coderabbitai' }
              }
            ]
        res.end(JSON.stringify({ check_runs: runs }))
        return
      }
      if (url.includes('/status')) {
        res.end(
          JSON.stringify({
            statuses: [
              {
                context: 'coderabbitai',
                state: 'success',
                description: 'Draft skipped',
                updated_at: '2026-12-30T10:00:03Z'
              }
            ]
          })
        )
        return
      }
      if (url.includes('/pulls/12/reviews')) {
        res.end(
          JSON.stringify(
            promotedToReady
              ? [
                  {
                    state: 'APPROVED',
                    body: 'LGTM',
                    commit_id: releaseSha,
                    user: { login: 'coderabbitai[bot]', type: 'Bot' }
                  }
                ]
              : []
          )
        )
        return
      }
      if (url.includes('/issues/12/comments')) {
        if (req.method === 'POST') {
          res.statusCode = 201
          res.end(JSON.stringify({ id: 901 }))
          return
        }
        // CodeRabbit bot comment echoing marker must NOT be treated as trusted trigger author
        res.end(
          JSON.stringify([
            {
              body: `Echo <!-- eggy-release-review:${releaseSha} -->`,
              user: { login: 'coderabbitai[bot]', type: 'Bot' }
            }
          ])
        )
        return
      }
      res.end(JSON.stringify({}))
    })
  })

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const addr = server.address() as { port: number }
  const apiBase = `http://127.0.0.1:${addr.port}`

  try {
    execFileSync('git', ['init', '-b', 'dev', repoDir], { stdio: 'ignore' })
    execFileSync('git', ['config', 'user.email', 'dev@eggy.example'], { cwd: repoDir })
    execFileSync('git', ['config', 'user.name', 'Dev Owner'], { cwd: repoDir })
    execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/devowner/demo.git'], {
      cwd: repoDir
    })
    writeFileSync(
      join(repoDir, '.github-eggy-tmp'),
      '',
      'utf8'
    )
    execFileSync('mkdir', ['-p', join(repoDir, '.github')])
    writeFileSync(
      join(repoDir, '.github', 'eggy.json'),
      JSON.stringify({
        mainBranch: 'main',
        devBranch: 'dev',
        reviewer: { provider: 'coderabbit' },
        tester: { provider: 'none' },
        requiredChecks: ['test']
      }),
      'utf8'
    )
    rmSync(join(repoDir, '.github-eggy-tmp'), { force: true })
    execFileSync('git', ['add', '.'], { cwd: repoDir })
    execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: repoDir, stdio: 'ignore' })

    const fakeToken = ['ghp', 'B'.repeat(38)].join('_')
    const relRes = await runReleaseWorkflow({
      cwd: repoDir,
      autoConfirmWhenYes: true,
      pollIntervalMs: 1_000,
      waitTimeoutMs: 60_000,
      sleep: async () => {},
      env: {
        ...process.env,
        GH_TOKEN: fakeToken,
        GITHUB_API_URL: apiBase,
        GITHUB_GRAPHQL_URL: `${apiBase}/graphql`
      }
    })
    assert.equal(relRes.status, 'ready-for-production')
    assert.equal(promotedToReady, true)
  } finally {
    server.close()
    rmSync(repoDir, { recursive: true, force: true })
  }
})

test('runPushWorkflow handles Draft->Ready active-PR queue note, ready_for_review auto-check probe, and orphan queued CodeRabbit check', async () => {
  const tmpBase = mkdtempSync(join(tmpdir(), 'eggy-w10-push-cr-'))
  const bareOrigin = join(tmpBase, 'origin.git')
  const repoDir = join(tmpBase, 'work')
  let promotedToReady = false
  let triggerCommentPosts = 0
  let headSha = ''
  const logs: string[] = []

  const server = createServer((req, res) => {
    const url = req.url || '/'
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const bodyStr = Buffer.concat(chunks).toString('utf8')
      res.setHeader('content-type', 'application/json')
      if (url === '/rate_limit') {
        res.end(JSON.stringify({ rate: { remaining: 5000 } }))
        return
      }
      if (url === '/graphql') {
        if (bodyStr.includes('markPullRequestReadyForReview')) {
          promotedToReady = true
          res.end(
            JSON.stringify({
              data: {
                markPullRequestReadyForReview: {
                  pullRequest: { isDraft: false, updatedAt: '2026-12-30T10:05:10Z' }
                }
              }
            })
          )
          return
        }
        if (bodyStr.includes('reviewThreads')) {
          res.end(
            JSON.stringify({
              data: {
                repository: {
                  pullRequest: {
                    reviewDecision: 'APPROVED',
                    reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] }
                  }
                }
              }
            })
          )
          return
        }
        res.end(JSON.stringify({ data: {} }))
        return
      }
      if (url === '/user') {
        res.end(JSON.stringify({ login: 'devowner', id: 1, node_id: 'U_1', type: 'User' }))
        return
      }
      if (url === '/repos/devowner/demo') {
        res.end(
          JSON.stringify({
            id: 10,
            full_name: 'devowner/demo',
            private: false,
            owner: { login: 'devowner', type: 'User' }
          })
        )
        return
      }
      if (url.includes('/rulesets')) {
        res.end(JSON.stringify([{ id: 1, name: 'Eggy dev Protection', enforcement: 'active' }]))
        return
      }
      if (url.includes('/issues?')) {
        res.end(
          JSON.stringify([
            {
              number: 5,
              node_id: 'I_5',
              title: 'fix: handle ready check',
              html_url: 'https://github.com/devowner/demo/issues/5'
            }
          ])
        )
        return
      }
      if (url.includes('/pulls?state=open&per_page=20')) {
        res.end(
          JSON.stringify([
            { number: 6, draft: false },
            { number: 99, draft: false }
          ])
        )
        return
      }
      if (url.includes('/pulls?')) {
        res.end(JSON.stringify([]))
        return
      }
      if (url.endsWith('/pulls') && req.method === 'POST') {
        res.statusCode = 201
        res.end(
          JSON.stringify({
            number: 6,
            node_id: 'PR_6',
            draft: true,
            state: 'open',
            merged: false,
            title: 'fix: handle ready check',
            html_url: 'https://github.com/devowner/demo/pull/6',
            head: { sha: headSha, ref: 'fix/handle-ready-check' }
          })
        )
        return
      }
      if (url.endsWith('/pulls/6') && req.method === 'GET') {
        res.end(
          JSON.stringify({
            number: 6,
            node_id: 'PR_6',
            state: 'open',
            merged: false,
            draft: !promotedToReady,
            head: { sha: headSha, ref: 'fix/handle-ready-check' }
          })
        )
        return
      }
      if (url.includes('/check-runs')) {
        const runs = !promotedToReady
          ? [
              { id: 101, name: 'test', status: 'completed', conclusion: 'success', completed_at: '2026-12-30T10:05:02Z' },
              {
                id: 102,
                name: 'CodeRabbit',
                status: 'completed',
                conclusion: 'skipped',
                completed_at: '2026-12-30T10:05:03Z',
                app: { slug: 'coderabbitai' },
                output: { title: 'Review skipped (Draft)' }
              }
            ]
          : [
              { id: 101, name: 'test', status: 'completed', conclusion: 'success', completed_at: '2026-12-30T10:05:02Z' },
              {
                id: 303,
                name: 'CodeRabbit',
                status: 'queued',
                conclusion: null,
                app: { slug: 'coderabbitai' }
              }
            ]
        res.end(JSON.stringify({ check_runs: runs }))
        return
      }
      if (url.includes('/status')) {
        res.end(
          JSON.stringify({
            statuses: [
              {
                context: 'coderabbitai',
                state: 'success',
                description: 'Draft skipped',
                updated_at: '2026-12-30T10:05:03Z'
              }
            ]
          })
        )
        return
      }
      if (url.includes('/pulls/6/reviews')) {
        res.end(
          JSON.stringify(
            promotedToReady
              ? [
                  {
                    state: 'APPROVED',
                    body: 'Approved cleanly.',
                    commit_id: headSha,
                    user: { login: 'coderabbitai[bot]', type: 'Bot' }
                  }
                ]
              : []
          )
        )
        return
      }
      if (url.includes('/issues/6/comments')) {
        if (req.method === 'POST') {
          triggerCommentPosts += 1
          res.statusCode = 201
          res.end(JSON.stringify({ id: 700 }))
          return
        }
        res.end(
          JSON.stringify([
            {
              body: `Bot quote <!-- eggy-push-review:${headSha} -->`,
              user: { login: 'coderabbitai[bot]', type: 'Bot' }
            }
          ])
        )
        return
      }
      res.end(JSON.stringify({}))
    })
  })

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const addr = server.address() as { port: number }
  const apiBase = `http://127.0.0.1:${addr.port}`

  try {
    execFileSync('git', ['init', '--bare', bareOrigin], { stdio: 'ignore' })
    execFileSync('git', ['init', '-b', 'main', repoDir], { stdio: 'ignore' })
    execFileSync('git', ['config', 'user.email', 'dev@eggy.example'], { cwd: repoDir })
    execFileSync('git', ['config', 'user.name', 'Dev Owner'], { cwd: repoDir })
    execFileSync('git', ['config', 'commit.gpgsign', 'false'], { cwd: repoDir })
    execFileSync('git', ['remote', 'add', 'origin', bareOrigin], { cwd: repoDir })
    execFileSync('mkdir', ['-p', join(repoDir, '.github')])
    writeFileSync(
      join(repoDir, '.github', 'eggy.json'),
      JSON.stringify({
        mainBranch: 'main',
        devBranch: 'dev',
        reviewer: { provider: 'coderabbit' },
        tester: { provider: 'none' },
        requiredChecks: ['test']
      }),
      'utf8'
    )
    execFileSync('git', ['add', '.'], { cwd: repoDir })
    execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: repoDir, stdio: 'ignore' })
    execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: repoDir, stdio: 'ignore' })
    execFileSync('git', ['checkout', '-b', 'dev'], { cwd: repoDir, stdio: 'ignore' })
    execFileSync('git', ['push', '-u', 'origin', 'dev'], { cwd: repoDir, stdio: 'ignore' })
    execFileSync('git', ['checkout', '-b', 'fix/handle-ready-check'], {
      cwd: repoDir,
      stdio: 'ignore'
    })
    writeFileSync(join(repoDir, 'patch.txt'), 'ready\n', 'utf8')
    execFileSync('git', ['add', 'patch.txt'], { cwd: repoDir })
    execFileSync('git', ['commit', '-m', 'fix: handle ready check'], {
      cwd: repoDir,
      stdio: 'ignore'
    })
    headSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoDir, encoding: 'utf8' }).trim()
    execFileSync('git', ['remote', 'set-url', 'origin', 'https://github.com/devowner/demo.git'], {
      cwd: repoDir
    })

    const realExec = (cmd: string, args: string[], opts?: { cwd?: string; env?: NodeJS.ProcessEnv }) => {
      if (cmd === 'git' && args.includes('push')) {
        return ''
      }
      if (cmd === 'git' && args.includes('fetch')) {
        return ''
      }
      return execFileSync(cmd, args, {
        cwd: opts?.cwd ?? repoDir,
        env: opts?.env ?? process.env,
        encoding: 'utf8'
      })
    }

    const fakeToken = ['ghp', 'C'.repeat(38)].join('_')
    const pushRes = await runPushWorkflow({
      cwd: repoDir,
      readyOnly: true,
      skipVerify: true,
      yes: true,
      pollIntervalMs: 1_000,
      waitTimeoutMs: 60_000,
      sleep: async () => {},
      exec: realExec,
      log: (m) => logs.push(m),
      env: {
        ...process.env,
        GH_TOKEN: fakeToken,
        GITHUB_API_URL: apiBase,
        GITHUB_GRAPHQL_URL: `${apiBase}/graphql`
      }
    })
    assert.equal(pushRes.status, 'ready-for-review')
    assert.equal(promotedToReady, true)
    // Auto-detected ready_for_review CodeRabbit check-run -> skipped posting duplicate @coderabbitai review!
    assert.equal(triggerCommentPosts, 0)
    assert.ok(logs.some((l) => /other open Ready Pull Request/i.test(l)))
  } finally {
    server.close()
    rmSync(tmpBase, { recursive: true, force: true })
  }
})

test('STEP-W10.3 security hardening: commit & coolify BACKOFFICE_STAFF_STORE_PATH guard, GPG Tailscale apt, Vercel --isolate-production-secrets, and Slack link/receiver checks', async () => {
  const { readFileSync: readFs } = await import('node:fs')

  // 1. templates.ts renderPreCommitHook delegates to hardened buildPreCommitHookContent (strip_edge_quotes + BACKOFFICE_STAFF_STORE_PATH)
  const hookContent = renderPreCommitHook(['main', 'dev'])
  assert.match(hookContent, /strip_edge_quotes/)
  assert.match(hookContent, /BACKOFFICE_STAFF_STORE_PATH/)

  // 2. coolify.ts replaces curl | sh with GPG-signed pkgs.tailscale.com apt repo, guards COPY packages, and excludes custom staff store
  const bootstrapSh = buildCoolifyServerBootstrapScript({
    networkSecurity: 'tailscale',
    ingress: 'traefik',
    sshPort: 22
  })
  assert.match(bootstrapSh, /pkgs\.tailscale\.com\/stable/)
  assert.match(bootstrapSh, /tailscale-archive-keyring\.gpg/)
  assert.match(bootstrapSh, /command -v dnf/)
  assert.match(bootstrapSh, /command -v zypper/)
  assert.match(bootstrapSh, /command -v pacman/)
  assert.match(bootstrapSh, /command -v apk/)
  assert.match(bootstrapSh, /TS_VER_RAW="\$\{VERSION_ID:-\}"/)
  assert.doesNotMatch(bootstrapSh, /VERSION_ID%%/)
  assert.doesNotMatch(bootstrapSh, /tailscale\.com\/install\.sh/)

  const coolifyBundleNoPkgs = buildCoolifyScaffoldingBundle({
    repoName: 'mono-no-pkgs',
    mainBranch: 'main',
    appDomain: 'app.acme.example',
    coolifyUrl: 'https://coolify.acme.example',
    appPort: 3000,
    projectType: 'fullstack',
    hasPrisma: false,
    isMonorepo: true,
    hasPackagesDir: false,
    extraStaffStoreRelPaths: ['var/secrets/staff.json'],
    integrations: {
      networkSecurity: 'tailscale',
      ingress: 'traefik',
      backupProvider: 'none',
      databaseMode: 'supabase',
      redisMode: 'upstash-redis',
      emailProvider: 'resend',
      resendSmtpHost: 'smtp.resend.com',
      resendSmtpPort: 465,
      monitoring: 'sentry+otel',
      uptime: 'betterstack',
      botProtection: 'turnstile',
      analytics: 'posthog',
      billing: 'polar'
    }
  })
  assert.doesNotMatch(coolifyBundleNoPkgs.dockerfile, /COPY packages \.\/packages/)
  assert.match(coolifyBundleNoPkgs.dockerignore, /var\/secrets\/staff\.json/)
  assert.match(coolifyBundleNoPkgs.dockerignore, /\.eggy-backoffice-staff\.json\.\*/)
  assert.match(coolifyBundleNoPkgs.coolifyDeployWorkflowYaml, /pkgs\.tailscale\.com\/stable/)
  assert.doesNotMatch(coolifyBundleNoPkgs.coolifyDeployWorkflowYaml, /tailscale\.com\/install\.sh/)

  // 3. runnable-project.ts includes custom BACKOFFICE_STAFF_STORE_PATH in generated .dockerignore
  const runnableDir = mkdtempSync(join(tmpdir(), 'eggy-w10-runnable-'))
  try {
    writeFileSync(join(runnableDir, '.env'), 'BACKOFFICE_STAFF_STORE_PATH=data/bo-staff.json\n', 'utf8')
    writeRunnableProjectFiles({
      localPath: runnableDir,
      owner: 'acme',
      repoName: 'docker-demo',
      description: 'Docker demo',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'backend',
      includeDocker: true,
      preserveExisting: true
    })
    const diText = readFs(join(runnableDir, '.dockerignore'), 'utf8')
    assert.match(diText, /data\/bo-staff\.json/)
    assert.match(diText, /data\/bo-staff\.json\.\*/)
  } finally {
    rmSync(runnableDir, { recursive: true, force: true })
  }

  // 4. commit.ts blocks committing custom BACKOFFICE_STAFF_STORE_PATH or sidecar files
  const commitDir = mkdtempSync(join(tmpdir(), 'eggy-w10-commit-staff-'))
  try {
    execFileSync('git', ['init', '-b', 'feat/staff-guard', commitDir], { stdio: 'ignore' })
    execFileSync('git', ['config', 'user.email', 'dev@eggy.example'], { cwd: commitDir })
    execFileSync('git', ['config', 'user.name', 'Dev Owner'], { cwd: commitDir })
    execFileSync('git', ['config', 'commit.gpgsign', 'false'], { cwd: commitDir })
    writeFileSync(join(commitDir, '.gitignore'), '.env\n', 'utf8')
    writeFileSync(join(commitDir, '.env'), 'BACKOFFICE_STAFF_STORE_PATH=custom/staff-vault.json\n', 'utf8')
    execFileSync('mkdir', ['-p', join(commitDir, 'custom')])
    writeFileSync(join(commitDir, 'custom', 'staff-vault.json'), '{"staff":[]}\n', 'utf8')
    execFileSync('git', ['add', '.gitignore', 'custom/staff-vault.json'], { cwd: commitDir })

    await assert.rejects(
      () =>
        runCommitWorkflow({
          cwd: commitDir,
          title: 'feat: attempt staff store commit',
          stagedOnly: true,
          skipVerify: true
        }),
      /sensitive credential\/private-key file/i
    )
  } finally {
    rmSync(commitDir, { recursive: true, force: true })
  }

  // 5. slack.ts verifies Vercel project link.repo/org & pre-probes receiver URL when verifyReceiver: true
  assert.equal(
    isMatchingVercelProjectRepoLink({ org: 'acme', repo: 'demo' }, 'acme/demo'),
    true
  )
  assert.equal(
    isMatchingVercelProjectRepoLink({ org: 'foreign-org', repo: 'demo' }, 'acme/demo'),
    false
  )
  assert.equal(
    isMatchingVercelProjectRepoLink({ repo: 'foreign-org/demo' }, 'acme/demo'),
    false
  )

  const slackDir = mkdtempSync(join(tmpdir(), 'eggy-w10-slack-guard-'))
  const slackHome = mkdtempSync(join(tmpdir(), 'eggy-w10-slack-home-'))
  try {
    writeFileSync(join(slackDir, 'package.json'), '{"name":"demo","license":"MIT"}\n', 'utf8')
    const fakeSlackTok = ['xoxb', '123456', '789012', 'mocktokenvalue'].join('-')
    let vercelEnvWrites = 0
    const slackRes = await runSlackWorkflow({
      cwd: slackDir,
      homeDirectory: slackHome,
      repo: 'acme/demo',
      appDomain: 'live-app.acme-cloud.io',
      verifyReceiver: true,
      noSyncSecrets: true,
      preset: 'compact',
      yes: true,
      env: {
        ...process.env,
        SLACK_BOT_TOKEN: fakeSlackTok,
        VERCEL_TOKEN: 'vtok_test_123'
      },
      fetchImpl: (async (input: string | URL | Request) => {
        const u = new URL(String(input))
        if (u.hostname === 'live-app.acme-cloud.io') {
          return new Response('Not Found', { status: 404 })
        }
        if (u.pathname.endsWith('/auth.test')) {
          return new Response(JSON.stringify({ ok: true, team: 'Acme' }), { status: 200 })
        }
        if (u.pathname.endsWith('/conversations.list')) {
          return new Response(JSON.stringify({ ok: true, channels: [] }), { status: 200 })
        }
        if (u.pathname.endsWith('/conversations.create')) {
          return new Response(JSON.stringify({ ok: true, channel: { id: 'C123' } }), { status: 200 })
        }
        if (u.pathname.startsWith('/v9/projects/')) {
          return new Response(
            JSON.stringify({
              id: 'prj_foreign',
              name: 'demo',
              link: { org: 'other-org', repo: 'demo' }
            }),
            { status: 200 }
          )
        }
        if (u.pathname.includes('/env')) {
          vercelEnvWrites += 1
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }) as typeof fetch
    })
    assert.equal(vercelEnvWrites, 0)
    assert.equal(slackRes.registeredWebhooks.length, 0)
    assert.ok(slackRes.warnings.some((w) => /not deployed or returned 404/i.test(w)))
    assert.ok(slackRes.warnings.some((w) => /linked to a different GitHub repository/i.test(w)))
  } finally {
    rmSync(slackDir, { recursive: true, force: true })
    rmSync(slackHome, { recursive: true, force: true })
  }

  // 6. vercel.ts enforces filter-first owner secret ordering & --isolate-production-secrets purges/narrows preview & development copies
  const vercelDir = mkdtempSync(join(tmpdir(), 'eggy-w10-vercel-iso-'))
  try {
    writeFileSync(join(vercelDir, 'package.json'), '{"name":"iso-app","version":"0.1.0"}\n', 'utf8')
    const postedEnvOrder: Array<{ key: string; target: unknown }> = []
    const deletedEnvIds: string[] = []
    const patchedEnvCalls: Array<{ id: string; body: string }> = []
    let combinedOwnerTargets = ['production', 'preview']
    const fakeOAuth = ['tskey', 'client', 'kIso123', 'secretIso999'].join('-')
    const vRes = await runVercelWorkflow({
      cwd: vercelDir,
      projectName: 'iso-app',
      dbProvider: 'none',
      backoffice: true,
      isolateProductionSecrets: true,
      openBrowser: false,
      yes: true,
      env: {
        ...process.env,
        VERCEL_TOKEN: 'vtok_iso_123',
        BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET: fakeOAuth,
        BACKOFFICE_OWNER_EMAIL: 'owner@eggy.example',
        OTEL_EXPORTER_OTLP_ENDPOINT: `https://otel.acme.example/v1/traces?token=${['whsec', 'A'.repeat(20)].join('_')}`
      },
      exec: () => '',
      fetchFn: (async (input: string | URL | Request, init?: RequestInit) => {
        const u = new URL(String(input))
        const method = init?.method || 'GET'
        if (u.hostname === 'api.tailscale.com') {
          if (u.pathname.endsWith('/oauth/token')) {
            return new Response(JSON.stringify({ access_token: 'ts_acc_1' }), { status: 200 })
          }
          return new Response(JSON.stringify({ devices: [{ connectedToControl: true }] }), {
            status: 200
          })
        }
        if (u.pathname === '/v2/user') {
          return new Response(JSON.stringify({ user: { username: 'acme' } }), { status: 200 })
        }
        if (u.pathname.startsWith('/v9/projects/') && !u.pathname.includes('/env')) {
          return new Response(JSON.stringify({ id: 'prj_iso_1', name: 'iso-app' }), { status: 200 })
        }
        if (u.pathname.endsWith('/env') && method === 'GET') {
          return new Response(
            JSON.stringify({
              envs: [
                {
                  id: 'env_prev_only',
                  key: 'AUTH_SECRET',
                  type: 'sensitive',
                  target: ['preview', 'development']
                },
                {
                  id: 'env_otel_prev',
                  key: 'OTEL_EXPORTER_OTLP_ENDPOINT',
                  type: 'sensitive',
                  target: ['preview']
                },
                {
                  id: 'env_combined_owner',
                  key: 'BACKOFFICE_OWNER_PASSWORD_HASH',
                  type: 'sensitive',
                  target: combinedOwnerTargets
                }
              ]
            }),
            { status: 200 }
          )
        }
        if (u.pathname.includes('/env/') && method === 'DELETE') {
          deletedEnvIds.push(u.pathname.split('/env/')[1] ?? '')
          return new Response('{}', { status: 200 })
        }
        if (u.pathname.includes('/env/') && method === 'PATCH') {
          const patchedId = u.pathname.split('/env/')[1] ?? ''
          const bodyText = String(init?.body || '')
          patchedEnvCalls.push({ id: patchedId, body: bodyText })
          if (patchedId === 'env_combined_owner') {
            combinedOwnerTargets = ['production']
          }
          return new Response('{}', { status: 200 })
        }
        if (u.pathname.endsWith('/env') && method === 'POST') {
          const parsedBody = JSON.parse(String(init?.body || '{}')) as {
            key?: string
            target?: unknown
          }
          if (parsedBody.key) {
            postedEnvOrder.push({ key: parsedBody.key, target: parsedBody.target })
          }
          return new Response(JSON.stringify({ created: true }), { status: 200 })
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }) as typeof fetch
    })
    assert.equal(vRes.mode, 'provisioned')
    const tailnetIdx = postedEnvOrder.findIndex((e) => e.key === 'BACKOFFICE_TAILSCALE_TAILNET')
    const ownerHashIdx = postedEnvOrder.findIndex((e) => e.key === 'BACKOFFICE_OWNER_PASSWORD_HASH')
    assert.ok(tailnetIdx >= 0 && ownerHashIdx > tailnetIdx, 'Plain/standard keys must sync before owner secrets')
    const ownerEntry = postedEnvOrder[ownerHashIdx]!
    assert.deepEqual(ownerEntry.target, ['production'])
    assert.ok(deletedEnvIds.includes('env_prev_only'), 'Existing preview/development copy must be deleted')
    assert.ok(
      deletedEnvIds.includes('env_otel_prev'),
      'Value-classified sensitive OTEL_EXPORTER_OTLP_ENDPOINT preview copy must be deleted'
    )
    const otelPost = postedEnvOrder.find((e) => e.key === 'OTEL_EXPORTER_OTLP_ENDPOINT')
    assert.deepEqual(otelPost?.target, ['production'])
    assert.ok(
      patchedEnvCalls.some(
        (c) => c.id === 'env_combined_owner' && c.body === JSON.stringify({ target: ['production'] })
      ),
      'Combined production+preview entry must be narrowed to production only'
    )
  } finally {
    rmSync(vercelDir, { recursive: true, force: true })
  }

  // 7. vercel.ts --isolate-production-secrets follows pagination.next and fails closed when preview cleanup fails
  const failDir = mkdtempSync(join(tmpdir(), 'eggy-w10-vercel-iso-fail-'))
  try {
    writeFileSync(join(failDir, 'package.json'), '{"name":"iso-fail","version":"0.1.0"}\n', 'utf8')
    await assert.rejects(
      () =>
        runVercelWorkflow({
          cwd: failDir,
          projectName: 'iso-fail',
          dbProvider: 'none',
          backoffice: false,
          isolateProductionSecrets: true,
          openBrowser: false,
          yes: true,
          env: {
            ...process.env,
            VERCEL_TOKEN: 'vtok_fail_123',
            AUTH_SECRET: 's'.repeat(32)
          },
          exec: () => '',
          fetchFn: (async (input: string | URL | Request, init?: RequestInit) => {
            const u = new URL(String(input))
            const method = init?.method || 'GET'
            if (u.pathname === '/v2/user') {
              return new Response(JSON.stringify({ user: { username: 'acme' } }), { status: 200 })
            }
            if (u.pathname.startsWith('/v9/projects/') && !u.pathname.includes('/env')) {
              return new Response(JSON.stringify({ id: 'prj_fail_1', name: 'iso-fail' }), { status: 200 })
            }
            if (u.pathname.endsWith('/env') && method === 'GET') {
              const until = u.searchParams.get('until')
              if (!until) {
                return new Response(
                  JSON.stringify({
                    envs: [{ id: 'env_prod_ok', key: 'AUTH_SECRET', target: ['production'] }],
                    pagination: { next: 1700000000 }
                  }),
                  { status: 200 }
                )
              }
              return new Response(
                JSON.stringify({
                  envs: [{ id: 'env_prev_stuck', key: 'AUTH_SECRET', target: ['preview'] }],
                  pagination: { next: null }
                }),
                { status: 200 }
              )
            }
            if (u.pathname.includes('/env/') && method === 'DELETE') {
              return new Response(JSON.stringify({ error: { message: 'Internal Error' } }), {
                status: 500
              })
            }
            return new Response(JSON.stringify({ created: true }), { status: 200 })
          }) as typeof fetch
        }),
      /Failed to remove non-production.*AUTH_SECRET/
    )
  } finally {
    rmSync(failDir, { recursive: true, force: true })
  }

  // 8. vercel.ts --isolate-production-secrets fails closed on unexpected listing shape, repeated cursor, 15-page cap, and lingering customEnvironmentIds after PATCH (without deleting the sole production row)
  const edgeDir = mkdtempSync(join(tmpdir(), 'eggy-w10-vercel-iso-edge-'))
  try {
    writeFileSync(join(edgeDir, 'package.json'), '{"name":"iso-edge","version":"0.1.0"}\n', 'utf8')
    const runEdgeCase = (
      envHandler: (u: URL, method: string, deletedIds: string[]) => Response,
      deletedOut: string[] = []
    ) =>
      runVercelWorkflow({
        cwd: edgeDir,
        projectName: 'iso-edge',
        dbProvider: 'none',
        backoffice: false,
        isolateProductionSecrets: true,
        openBrowser: false,
        yes: true,
        env: {
          ...process.env,
          VERCEL_TOKEN: 'vtok_edge_123',
          AUTH_SECRET: 's'.repeat(32)
        },
        exec: () => '',
        fetchFn: (async (input: string | URL | Request, init?: RequestInit) => {
          const u = new URL(String(input))
          const method = init?.method || 'GET'
          if (u.pathname === '/v2/user') {
            return new Response(JSON.stringify({ user: { username: 'acme' } }), { status: 200 })
          }
          if (u.pathname.startsWith('/v9/projects/') && !u.pathname.includes('/env')) {
            return new Response(JSON.stringify({ id: 'prj_edge_1', name: 'iso-edge' }), { status: 200 })
          }
          if (u.pathname.includes('/env') && (method === 'GET' || method === 'PATCH' || method === 'DELETE')) {
            return envHandler(u, method, deletedOut)
          }
          return new Response(JSON.stringify({ created: true }), { status: 200 })
        }) as typeof fetch
      })

    // 8a. Unexpected listing shape (neither array nor { envs: [] })
    await assert.rejects(
      () => runEdgeCase(() => new Response(JSON.stringify({ unexpected: true }), { status: 200 })),
      /Unexpected response while listing environment entries/
    )

    // 8b. Repeated pagination cursor
    await assert.rejects(
      () =>
        runEdgeCase(() =>
          new Response(JSON.stringify({ envs: [], pagination: { next: 'same-cursor' } }), {
            status: 200
          })
        ),
      /repeated or empty pagination cursor/
    )

    // 8c. 15-page truncation cap while pagination.next remains set
    let pageCounter = 0
    await assert.rejects(
      () =>
        runEdgeCase(() => {
          pageCounter += 1
          return new Response(
            JSON.stringify({ envs: [], pagination: { next: `cursor-${pageCounter}` } }),
            { status: 200 }
          )
        }),
      /after 15 pages/
    )

    // 8d. Production row with customEnvironmentIds remaining after PATCH fails closed without deleting the sole production row
    const deletedCustomIds: string[] = []
    await assert.rejects(
      () =>
        runEdgeCase((u, method, delIds) => {
          if (method === 'DELETE') {
            delIds.push(u.pathname.split('/env/')[1] ?? '')
            return new Response('{}', { status: 200 })
          }
          if (method === 'PATCH') {
            return new Response('{}', { status: 200 })
          }
          return new Response(
            JSON.stringify({
              envs: [
                {
                  id: 'env_sole_prod_custom',
                  key: 'AUTH_SECRET',
                  target: ['production'],
                  customEnvironmentIds: ['env_custom_qa']
                }
              ],
              pagination: { next: null }
            }),
            { status: 200 }
          )
        }, deletedCustomIds),
      /Failed to remove non-production.*AUTH_SECRET/
    )
    assert.deepEqual(deletedCustomIds, [], 'Sole production row must never be deleted')
  } finally {
    rmSync(edgeDir, { recursive: true, force: true })
  }
})
