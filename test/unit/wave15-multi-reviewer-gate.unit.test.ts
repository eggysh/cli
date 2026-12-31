/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { runCli } from '../../src/cli.js'
import { loadRepoEggyPushConfig } from '../../src/commands/commit.js'
import {
  EXCLUDED_TRIGGER_BOT_LOGINS,
  extractActionableReviewBodyForTerminal,
  runPushWorkflow,
  runWatchPrReviewWorkflow
} from '../../src/commands/push.js'
import { defaultExecRunner, type ExecRunner } from '../../src/git.js'

const FAKE_GH_TOK = ['ghp', 'A'.repeat(38)].join('_')

test('[S-07] loadRepoEggyPushConfig, EXCLUDED_TRIGGER_BOT_LOGINS, and extractActionableReviewBodyForTerminal support popular multi-reviewer configs', () => {
  for (const bot of [
    'coderabbitai[bot]',
    'greptile-apps[bot]',
    'cursor[bot]',
    'copilot-pull-request-reviewer[bot]',
    'gemini-code-assist[bot]',
    'claude[bot]',
    'github-actions[bot]',
    'codecov[bot]',
    'vercel[bot]',
    'dependabot[bot]',
    'eggysh[bot]'
  ]) {
    assert.equal(EXCLUDED_TRIGGER_BOT_LOGINS.has(bot), true, `Missing excluded bot ${bot}`)
  }

  const richBody = '<!-- hidden -->\n🔴 Critical: Missing tenant check\nFile: src/db.ts:44\nFix WHERE clause.'
  assert.match(extractActionableReviewBodyForTerminal(richBody, { compact: false }), /\n\s+File: src\/db\.ts:44/)
  assert.doesNotMatch(extractActionableReviewBodyForTerminal(richBody, { compact: true }), /\n/)

  const dir = mkdtempSync(join(tmpdir(), 'eggy-w15-s07-cfg-'))
  try {
    mkdirSync(join(dir, '.github'), { recursive: true })
    writeFileSync(join(dir, '.github/eggy.json'), JSON.stringify({ reviewerProvider: 'greptile,cursor' }), 'utf8')
    const cfgCsv = loadRepoEggyPushConfig(dir)
    assert.equal(cfgCsv.reviewer.provider, 'greptile')
    assert.deepEqual(cfgCsv.reviewer.providers, ['greptile', 'cursor'])

    writeFileSync(join(dir, '.github/eggy.json'), JSON.stringify({ reviewerProvider: ['gemini', 'claude'] }), 'utf8')
    assert.deepEqual(loadRepoEggyPushConfig(dir).reviewer.providers, ['gemini', 'claude'])

    writeFileSync(join(dir, '.github/eggy.json'), JSON.stringify({ botReviewer: 'cursor[bot]' }), 'utf8')
    assert.equal(loadRepoEggyPushConfig(dir).reviewer.provider, 'cursor')

    writeFileSync(join(dir, '.github/eggy.json'), JSON.stringify({ botReviewer: '' }), 'utf8')
    assert.equal(loadRepoEggyPushConfig(dir).reviewer.provider, 'none')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('[S-07] eggy watch & eggy init --reviewer enforce Universal Multi-Reviewer 3-signal evaluation, CI exit codes, and Hard 2-Round Circuit Breaker', async () => {
  let prReviews: Array<Record<string, unknown>> = [
    { state: 'CHANGES_REQUESTED', commit_id: 'sha_r1', submitted_at: '2026-12-31T01:00:00Z', user: { login: 'gemini-code-assist[bot]', type: 'Bot' } },
    { state: 'CHANGES_REQUESTED', commit_id: 'sha_r2', submitted_at: '2026-12-31T01:10:00Z', user: { login: 'gemini-code-assist[bot]', type: 'Bot' } },
    { state: 'CHANGES_REQUESTED', commit_id: 'sha_r3', submitted_at: '2026-12-31T01:20:00Z', user: { login: 'gemini-code-assist[bot]', type: 'Bot' } }
  ]
  let checkConclusion = 'success'
  const postedComments: string[] = []
  let initRulesetsPut = 0

  const server = createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1')
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(Buffer.from(c)))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}

      if (reqUrl.pathname === '/graphql') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            data: {
              repository: {
                pullRequest: {
                  reviewThreads: {
                    pageInfo: { hasNextPage: false },
                    nodes: [
                      {
                        id: 't_res_1',
                        isResolved: true,
                        isOutdated: false,
                        comments: { nodes: [{ body: 'Prior fix', path: 'src/auth.ts', line: 12, author: { __typename: 'Bot', login: 'gemini-code-assist' } }] }
                      },
                      {
                        id: 't_blk_1',
                        isResolved: false,
                        isOutdated: false,
                        comments: { nodes: [{ body: '![high] Missing null check', path: 'src/api.ts', line: 77, author: { __typename: 'Bot', login: 'gemini-code-assist' } }] }
                      }
                    ]
                  }
                }
              }
            }
          })
        )
        return
      }
      if (reqUrl.pathname === '/repos/acme/demo/pulls/42') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ state: 'open', merged: false, head: { sha: 'sha_r3' } }))
        return
      }
      if (reqUrl.pathname.includes('/check-runs')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            check_runs: [
              { id: 1, name: 'test', status: 'completed', conclusion: checkConclusion, app: { slug: 'github-actions' } },
              { id: 2, name: 'gemini-review', status: 'completed', conclusion: 'success', app: { slug: 'gemini-code-assist' } }
            ]
          })
        )
        return
      }
      if (reqUrl.pathname === '/repos/acme/demo/pulls/42/reviews') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify(prReviews))
        return
      }
      if (reqUrl.pathname === '/repos/acme/demo/issues/42/comments') {
        if (req.method === 'POST') {
          postedComments.push(String(body.body || ''))
          res.writeHead(201, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ id: 99 }))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify([]))
        return
      }
      // eggy init endpoints
      if (reqUrl.pathname === '/api/v2/status.json') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ status: { indicator: 'none' } }))
        return
      }
      if (reqUrl.pathname === '/user/emails') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify([{ email: 'acme@acme.example', primary: true, verified: true }]))
        return
      }
      if (reqUrl.pathname === '/rate_limit' || reqUrl.pathname === '/user') {
        res.writeHead(200, { 'content-type': 'application/json', 'x-oauth-scopes': 'repo, read:org, workflow' })
        res.end(JSON.stringify({ login: 'acme', id: 1, name: 'Acme', email: 'acme@acme.example', type: 'User', resources: {} }))
        return
      }
      if (reqUrl.pathname === '/repos/acme/init-multi') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ id: 5, node_id: 'R_5', name: 'init-multi', full_name: 'acme/init-multi', private: false, owner: { login: 'acme', type: 'User' } }))
        return
      }
      if (reqUrl.pathname.includes('/git/ref/heads/')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ object: { sha: 'a'.repeat(40) } }))
        return
      }
      if (reqUrl.pathname.endsWith('/rulesets')) {
        if (req.method === 'POST' || req.method === 'PUT') initRulesetsPut += 1
        res.writeHead(req.method === 'GET' ? 200 : 201, { 'content-type': 'application/json' })
        res.end(JSON.stringify(req.method === 'GET' ? [] : { id: initRulesetsPut }))
        return
      }
      if (reqUrl.pathname.endsWith('/issues')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify([]))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true, installations: [] }))
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  const apiOrigin = `http://127.0.0.1:${port}`

  const initDir = mkdtempSync(join(tmpdir(), 'eggy-w15-s07-init-'))
  try {
    await assert.rejects(
      () =>
        runWatchPrReviewWorkflow({
          repo: 'acme/demo',
          prNumber: 42,
          intervalSec: Number.NaN,
          env: { GH_TOKEN: FAKE_GH_TOK, GITHUB_API_URL: apiOrigin, GITHUB_GRAPHQL_URL: `${apiOrigin}/graphql` }
        }),
      /Invalid --interval-sec/
    )

    // 1. 3rd CHANGES_REQUESTED triggers circuitBreakerTriggered + resolvedFileMemory
    const blockedWatch = await runWatchPrReviewWorkflow({
      repo: 'acme/demo',
      prNumber: 42,
      reviewers: 'gemini',
      env: { GH_TOKEN: FAKE_GH_TOK, GITHUB_API_URL: apiOrigin, GITHUB_GRAPHQL_URL: `${apiOrigin}/graphql` }
    })
    assert.equal(blockedWatch.status, 'CHANGES_REQUESTED')
    assert.equal(blockedWatch.reviewFixRounds, 3)
    assert.equal(blockedWatch.circuitBreakerTriggered, true)
    assert.equal(blockedWatch.resolvedFileMemory?.[0]?.path, 'src/auth.ts')
    assert.equal(blockedWatch.blockingFindings?.[0]?.path, 'src/api.ts')

    // 2. When reviewer passes (providers: 'none', 0 reviews) but CI failed, `eggy watch` exits 1!
    prReviews = []
    checkConclusion = 'failure'
    const watchOut: string[] = []
    const watchCode = await runCli(
      ['watch', '42', '--repo', 'acme/demo', '--reviewer', 'none'],
      {
        stdout: (l) => watchOut.push(l),
        stderr: () => {},
        env: { GH_TOKEN: FAKE_GH_TOK, GITHUB_API_URL: apiOrigin, GITHUB_GRAPHQL_URL: `${apiOrigin}/graphql` }
      }
    )
    assert.equal(watchCode, 1, 'eggy watch must exit non-zero when CI checks failed')
    assert.match(watchOut.join('\n'), /CI FAILED: test:failure/)

    // 3. `eggy init --reviewer greptile,gemini --reviewer-plan pro` writes multi-reviewer files cleanly
    const initBare = join(initDir, 'remote.git')
    const initWork = join(initDir, 'work')
    mkdirSync(initBare, { recursive: true })
    mkdirSync(initWork, { recursive: true })
    const initGitEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: 'Acme',
      GIT_AUTHOR_EMAIL: 'acme@acme.example',
      GIT_COMMITTER_NAME: 'Acme',
      GIT_COMMITTER_EMAIL: 'acme@acme.example'
    }
    execFileSync('git', ['init', '--bare', '-b', 'main'], { cwd: initBare, env: initGitEnv, stdio: 'ignore' })
    execFileSync('git', ['init', '-b', 'main'], { cwd: initWork, env: initGitEnv, stdio: 'ignore' })
    execFileSync('git', ['remote', 'add', 'origin', initBare], { cwd: initWork, env: initGitEnv, stdio: 'ignore' })
    writeFileSync(join(initWork, 'package.json'), '{"name":"init-multi"}\n', 'utf8')
    execFileSync('git', ['add', 'package.json'], { cwd: initWork, env: initGitEnv, stdio: 'ignore' })
    execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: initWork, env: initGitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', 'origin', 'HEAD:main', 'HEAD:dev'], { cwd: initWork, env: initGitEnv, stdio: 'ignore' })
    const initOut: string[] = []
    const initErr: string[] = []
    const initCode = await runCli(
      [
        'init',
        '--repo',
        'acme/init-multi',
        '--eggy',
        'none',
        '--reviewer',
        'greptile,gemini',
        '--reviewer-plan',
        'pro',
        '--no-coderabbit-cli',
        '--json'
      ],
      {
        cwd: initWork,
        stdout: (l) => initOut.push(l),
        stderr: (l) => initErr.push(l),
        env: {
          ...initGitEnv,
          GH_TOKEN: FAKE_GH_TOK,
          GITHUB_API_URL: apiOrigin,
          GITHUB_GRAPHQL_URL: `${apiOrigin}/graphql`,
          GITHUB_STATUS_URL: `${apiOrigin}/api/v2/status.json`
        }
      }
    )
    assert.equal(initCode, 0, initErr.join('\n'))
    assert.equal(existsSync(join(initWork, 'greptile.json')), true)
    assert.equal(existsSync(join(initWork, '.gemini/config.yaml')), true)
    assert.equal(existsSync(join(initWork, '.gemini/styleguide.md')), true)
    assert.equal(existsSync(join(initWork, 'eggy/CODE_INVARIANTS.md')), true)
    assert.equal(existsSync(join(initWork, '.coderabbit.yaml')), false)
    const eggyJson = JSON.parse(readFileSync(join(initWork, '.github/eggy.json'), 'utf8')) as {
      reviewer?: { provider: string; providers: string[]; plan: string }
    }
    assert.equal(eggyJson.reviewer?.provider, 'greptile')
    assert.deepEqual(eggyJson.reviewer?.providers, ['greptile', 'gemini'])
    assert.equal(eggyJson.reviewer?.plan, 'pro')
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(initDir, { recursive: true, force: true })
  }
})

test('[S-07.1, S-07.2] runPushWorkflow blocks fail-open merge when human CHANGES_REQUESTED exists without CodeRabbit app, enforces --coderabbit-cli --gate major, and merges cleanly with Cursor Bugbot + Copilot', async () => {
  const tmpRoot = mkdtempSync(join(tmpdir(), 'eggy-w15-s07-push-'))
  const bareDir = join(tmpRoot, 'remote.git')
  const workDir = join(tmpRoot, 'work')
  mkdirSync(bareDir, { recursive: true })
  mkdirSync(workDir, { recursive: true })
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Acme Dev',
    GIT_AUTHOR_EMAIL: 'dev@acme.example',
    GIT_COMMITTER_NAME: 'Acme Dev',
    GIT_COMMITTER_EMAIL: 'dev@acme.example'
  }
  execFileSync('git', ['init', '--bare', '-b', 'main'], { cwd: bareDir, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['init', '-b', 'main'], { cwd: workDir, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['remote', 'add', 'origin', bareDir], { cwd: workDir, env: gitEnv, stdio: 'ignore' })
  mkdirSync(join(workDir, '.github'), { recursive: true })
  writeFileSync(join(workDir, 'package.json'), '{"name":"s07-demo","version":"0.1.0"}\n', 'utf8')
  writeFileSync(
    join(workDir, '.github/eggy.json'),
    JSON.stringify({ mainBranch: 'main', devBranch: 'dev', requiredChecks: ['test'] }, null, 2),
    'utf8'
  )
  execFileSync('git', ['add', '-A'], { cwd: workDir, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: workDir, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['push', 'origin', 'HEAD:main', 'HEAD:dev'], { cwd: workDir, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'feat/multi-reviewer-demo'], { cwd: workDir, env: gitEnv, stdio: 'ignore' })
  writeFileSync(join(workDir, 'index.mjs'), 'export const ready = true\n', 'utf8')
  writeFileSync(join(workDir, '.coderabbit.yaml'), 'reviews:\n  profile: quiet\n', 'utf8')
  execFileSync('git', ['add', '-A'], { cwd: workDir, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['commit', '-m', 'feat: multi reviewer demo'], { cwd: workDir, env: gitEnv, stdio: 'ignore' })

  let activeReviews: Array<Record<string, unknown>> = [
    {
      state: 'CHANGES_REQUESTED',
      body: 'Human blocker: validate input first.',
      html_url: 'https://github.com/acme/s07-demo/pull/10#pullrequestreview-1',
      user: { login: 'lead-reviewer', type: 'User' },
      author_association: 'MEMBER'
    }
  ]
  let checkRuns: Array<Record<string, unknown>> = [
    { id: 101, name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } }
  ]
  let prDraft = true
  let prMerged = false
  let copilotRequested = false
  const triggerComments: string[] = []

  const server = createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1')
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(Buffer.from(c)))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}

      if (reqUrl.pathname === '/api/v2/status.json') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ status: { indicator: 'none' } }))
        return
      }
      if (reqUrl.pathname === '/user/emails') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify([{ email: 'acme@acme.example', primary: true, verified: true }]))
        return
      }
      if (reqUrl.pathname === '/rate_limit' || reqUrl.pathname === '/user') {
        res.writeHead(200, { 'content-type': 'application/json', 'x-oauth-scopes': 'repo, read:org, workflow' })
        res.end(JSON.stringify({ login: 'acme', id: 1, name: 'Acme', email: 'acme@acme.example', type: 'User', resources: {} }))
        return
      }
      if (reqUrl.pathname === '/graphql') {
        if (raw.includes('markPullRequestReadyForReview')) {
          prDraft = false
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false, updatedAt: '2026-12-31T02:00:00Z' } } } }))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            data: {
              repository: {
                pullRequest: {
                  reviewDecision: activeReviews.some((r) => r.state === 'CHANGES_REQUESTED') ? 'CHANGES_REQUESTED' : null,
                  reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] }
                }
              }
            }
          })
        )
        return
      }
      if (reqUrl.pathname === '/repos/acme/s07-demo') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ id: 9, private: false, owner: { login: 'acme', type: 'User' } }))
        return
      }
      if (reqUrl.pathname === '/repos/acme/s07-demo/rules/branches/dev') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify([{ type: 'pull_request' }]))
        return
      }
      if (reqUrl.pathname === '/repos/acme/s07-demo/issues') {
        if (req.method === 'POST') {
          res.writeHead(201, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ number: 1, node_id: 'I_1', title: body.title, html_url: 'https://github.com/acme/s07-demo/issues/1' }))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify([{ number: 1, node_id: 'I_1', title: 'feat: multi reviewer demo', html_url: 'https://github.com/acme/s07-demo/issues/1' }]))
        return
      }
      if (reqUrl.pathname === '/repos/acme/s07-demo/pulls') {
        const curSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: workDir }).toString().trim()
        const prObj = {
          number: 10,
          node_id: 'PR_10',
          title: 'feat: multi reviewer demo',
          html_url: 'https://github.com/acme/s07-demo/pull/10',
          draft: prDraft,
          state: 'open',
          head: { ref: 'feat/multi-reviewer-demo', sha: curSha, repo: { full_name: 'acme/s07-demo' } },
          base: { ref: 'dev' }
        }
        if (req.method === 'POST') {
          prDraft = Boolean(body.draft)
          res.writeHead(201, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ ...prObj, title: body.title, draft: prDraft }))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify(prMerged ? [] : [prObj]))
        return
      }
      if (reqUrl.pathname === '/repos/acme/s07-demo/pulls/10') {
        const curSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: workDir }).toString().trim()
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ number: 10, node_id: 'PR_10', title: 'feat: multi reviewer demo', html_url: 'https://github.com/acme/s07-demo/pull/10', draft: prDraft, merged: prMerged, state: prMerged ? 'closed' : 'open', mergeable: true, head: { ref: 'feat/multi-reviewer-demo', sha: curSha, repo: { full_name: 'acme/s07-demo' } }, base: { ref: 'dev' } }))
        return
      }
      if (reqUrl.pathname === '/repos/acme/s07-demo/pulls/10/requested_reviewers' && req.method === 'POST') {
        copilotRequested = true
        res.writeHead(201, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true }))
        return
      }
      if (reqUrl.pathname === '/repos/acme/s07-demo/pulls/10/merge' && req.method === 'PUT') {
        prMerged = true
        const headSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: workDir }).toString().trim()
        execFileSync('git', ['update-ref', 'refs/heads/dev', headSha], { cwd: bareDir, env: gitEnv })
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ merged: true, sha: headSha }))
        return
      }
      if (reqUrl.pathname.includes('/check-runs')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ check_runs: checkRuns }))
        return
      }
      if (reqUrl.pathname.includes('/status')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ statuses: [] }))
        return
      }
      if (reqUrl.pathname === '/repos/acme/s07-demo/pulls/10/reviews') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify(activeReviews))
        return
      }
      if (reqUrl.pathname === '/repos/acme/s07-demo/issues/10/comments') {
        if (req.method === 'POST') {
          triggerComments.push(String(body.body || ''))
          res.writeHead(201, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ id: triggerComments.length }))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify([]))
        return
      }
      if (reqUrl.pathname.includes('/git/ref/heads/dev')) {
        const devSha = execFileSync('git', ['rev-parse', 'refs/heads/dev'], { cwd: bareDir }).toString().trim()
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ object: { sha: devSha } }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  const apiOrigin = `http://127.0.0.1:${port}`
  const pushEnv = {
    ...gitEnv,
    GH_TOKEN: FAKE_GH_TOK,
    GITHUB_API_URL: apiOrigin,
    GITHUB_GRAPHQL_URL: `${apiOrigin}/graphql`,
    GITHUB_STATUS_URL: `${apiOrigin}/api/v2/status.json`
  }

  try {
    // 1. [S-07.2] --coderabbit-cli passes --gate major with 900s timeout and wraps failures in CliError
    let capturedCrArgs: string[] = []
    let capturedCrTimeout = 0
    const crExec: ExecRunner = (bin, args, opts) => {
      if (bin === 'coderabbit') {
        capturedCrArgs = [...args]
        capturedCrTimeout = opts?.timeoutMs ?? 0
        throw new Error('Found 1 Major finding')
      }
      return defaultExecRunner(bin, args, opts)
    }
    await assert.rejects(
      () =>
        runPushWorkflow({
          cwd: workDir,
          repo: 'acme/s07-demo',
          coderabbitCli: true,
          pollIntervalMs: 10,
          exec: crExec,
          env: pushEnv
        }),
      /Local CodeRabbit CLI gate \('--coderabbit-cli --gate major'\)/
    )
    assert.ok(capturedCrArgs.includes('--gate') && capturedCrArgs.includes('major'))
    assert.equal(capturedCrTimeout, 900_000)

    // 2. [S-07.1] CodeRabbit uninstalled + Human CHANGES_REQUESTED -> MUST fail closed ('review-changes-requested'), NEVER merge!
    const blockedRes = await runPushWorkflow({
      cwd: workDir,
      repo: 'acme/s07-demo',
      skipVerify: true,
      pollIntervalMs: 10,
      sleep: async () => {},
      env: pushEnv
    })
    assert.equal(blockedRes.status, 'review-changes-requested')
    assert.equal(prMerged, false)
    assert.ok(blockedRes.warnings.some((w) => w.includes('Reviewer configuration file modified alongside source code')))

    // 3. Switch repo to Universal Multi-Reviewer ('cursor,copilot') -> triggers Copilot + Cursor Bugbot & merges cleanly without needing APPROVED!
    writeFileSync(
      join(workDir, '.github/eggy.json'),
      JSON.stringify({ mainBranch: 'main', devBranch: 'dev', requiredChecks: ['test'], reviewerProvider: 'cursor,copilot' }, null, 2),
      'utf8'
    )
    execFileSync('git', ['add', '.github/eggy.json'], { cwd: workDir, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['commit', '-m', 'chore: switch to cursor and copilot'], { cwd: workDir, env: gitEnv, stdio: 'ignore' })
    const newHead = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: workDir }).toString().trim()
    activeReviews = [
      {
        state: 'COMMENTED',
        commit_id: newHead,
        submitted_at: '2026-12-31T02:05:00Z',
        body: 'Looks solid overall.',
        user: { login: 'copilot-pull-request-reviewer[bot]', type: 'Bot' }
      }
    ]
    checkRuns = [
      { id: 101, name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
      { id: 102, name: 'Cursor Bugbot', status: 'completed', conclusion: 'success', app: { slug: 'cursor' } }
    ]

    const mergedRes = await runPushWorkflow({
      cwd: workDir,
      repo: 'acme/s07-demo',
      skipVerify: true,
      pollIntervalMs: 10,
      sleep: async () => {},
      env: pushEnv
    })
    assert.equal(mergedRes.status, 'merged')
    assert.equal(copilotRequested, true)
    assert.ok(triggerComments.some((c) => c.includes('cursor review')))
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(tmpRoot, { recursive: true, force: true })
  }
})
