/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { runCli } from '../src/cli.js'
import { buildStandardVercelGitDeploymentEnabled } from '../src/backend-preset.js'
import { isParkedDraftTrustedBotPr, isTrustedBotPrItem, loadRepoEggyPushConfig } from '../src/commands/commit.js'
import {
  buildRulesetPayloads,
  KNOWN_EGGY_GITHUB_APPS,
  resolveEnvironmentBypassAppIds,
  resolveEnvironmentEggyAppId,
  resolveKnownEggyAppId
} from '../src/github.js'
import { writeCommonScaffoldingFiles } from '../src/templates.js'

const TOKEN = 'gho_mockDepsToken0123456789abcdef'

test('isTrustedBotPrItem & isParkedDraftTrustedBotPr fail closed on forks, null head.repo, and human actors', () => {
  assert.equal(
    isParkedDraftTrustedBotPr(
      {
        draft: true,
        user: { login: 'dependabot[bot]', type: 'Bot' },
        head: { ref: 'dependabot/npm_and_yarn/lodash-4.17.21', repo: { full_name: 'mnrendra/demo', fork: false } }
      },
      'mnrendra/demo'
    ),
    true
  )

  // Ready-for-review bot PR is trusted, but NOT parked draft
  assert.equal(
    isParkedDraftTrustedBotPr(
      {
        draft: false,
        user: { login: 'dependabot[bot]', type: 'Bot' },
        head: { ref: 'dependabot/npm_and_yarn/lodash-4.17.21', repo: { full_name: 'mnrendra/demo', fork: false } }
      },
      'mnrendra/demo'
    ),
    false
  )

  // Deleted fork (`head.repo === null`) must fail closed
  assert.equal(
    isTrustedBotPrItem(
      {
        user: { login: 'dependabot[bot]', type: 'Bot' },
        head: { ref: 'dependabot/npm_and_yarn/lodash-4.17.21', repo: null }
      },
      'mnrendra/demo'
    ),
    false
  )

  // Human spoofing dependabot/* must fail closed
  assert.equal(
    isTrustedBotPrItem(
      {
        user: { login: 'attacker', type: 'User' },
        head: { ref: 'dependabot/npm_and_yarn/evil-1.0.0', repo: { full_name: 'mnrendra/demo', fork: false } }
      },
      'mnrendra/demo'
    ),
    false
  )

  // Vercel preview suppression covers bot branches (including nested slashes)
  const vercelCfg = buildStandardVercelGitDeploymentEnabled()
  assert.equal(vercelCfg['dependabot/**'], false)
  assert.equal(vercelCfg['renovate/**'], false)
  assert.equal(vercelCfg['stepsecurity/**'], false)

  // Default CLI scaffolding & Rulesets: `app` mode auto-enables `branch-pool` (`chore/dependabot`) + 6th ruleset,
  // while `actions` mode defaults to `draft-pool` (`dev`) + 5 rulesets.
  const rules5 = buildRulesetPayloads({ mode: 'personal', mainBranch: 'main', devBranch: 'dev' })
  assert.equal(rules5.length, 5)
  const rules6 = buildRulesetPayloads({
    mode: 'personal',
    mainBranch: 'main',
    devBranch: 'dev',
    dependabotPoolBranch: 'chore/dependabot',
    eggyAppId: KNOWN_EGGY_GITHUB_APPS['eggysh-dev'],
    eggyAppIds: [
      KNOWN_EGGY_GITHUB_APPS.eggysh,
      KNOWN_EGGY_GITHUB_APPS['eggysh-hot'],
      KNOWN_EGGY_GITHUB_APPS['eggysh-stg'],
      KNOWN_EGGY_GITHUB_APPS['eggysh-local']
    ]
  })
  assert.equal(rules6.length, 6)
  assert.equal(rules6[5]?.name, 'Eggy dependabot Pool Protection')
  assert.deepEqual(rules6[0]?.bypass_actors, [])
  assert.deepEqual(rules6[3]?.bypass_actors, [])
  assert.deepEqual(rules6[4]?.bypass_actors, [])
  assert.equal((rules6[1]?.bypass_actors as unknown[]).length, 5)
  assert.equal((rules6[2]?.bypass_actors as unknown[]).length, 5)
  assert.equal((rules6[5]?.bypass_actors as unknown[]).length, 5)

  assert.equal(resolveKnownEggyAppId('eggysh-hot'), 6300616)
  assert.equal(resolveKnownEggyAppId('eggysh-stg'), 6300614)
  assert.equal(resolveKnownEggyAppId('eggysh-local'), 6300610)
  assert.equal(resolveEnvironmentEggyAppId({ GITHUB_APP_SLUG: 'eggysh-stg' }), 6300614)
  assert.deepEqual(
    resolveEnvironmentBypassAppIds({
      EGGY_GITHUB_APP_ID: '6149935',
      EGGY_BYPASS_APP_IDS: '6151206,6300614,6149935'
    }),
    [6149935, 6151206, 6300614]
  )

  const tmpApp = mkdtempSync(join(tmpdir(), 'eggy-scaff-app-'))
  const tmpAct = mkdtempSync(join(tmpdir(), 'eggy-scaff-act-'))
  try {
    writeCommonScaffoldingFiles({
      localPath: tmpApp,
      owner: 'mnrendra',
      repoName: 'demo',
      description: 'Demo repo',
      mainBranch: 'main',
      devBranch: 'dev',
      mode: 'app'
    })
    const appEggy = JSON.parse(readFileSync(join(tmpApp, '.github/eggy.json'), 'utf8')) as {
      dependabotMode?: string
      dependabotPoolBranch?: string
    }
    assert.equal(appEggy.dependabotMode, 'branch-pool')
    assert.equal(appEggy.dependabotPoolBranch, 'chore/dependabot')
    assert.equal(
      readFileSync(join(tmpApp, '.github/dependabot.yml'), 'utf8').includes('target-branch: "chore/dependabot"'),
      true
    )

    writeCommonScaffoldingFiles({
      localPath: tmpAct,
      owner: 'mnrendra',
      repoName: 'demo',
      description: 'Demo repo',
      mainBranch: 'main',
      devBranch: 'dev',
      mode: 'actions'
    })
    const actEggy = JSON.parse(readFileSync(join(tmpAct, '.github/eggy.json'), 'utf8')) as {
      dependabotMode?: string
      dependabotPoolBranch?: string
    }
    assert.equal(actEggy.dependabotMode, 'draft-pool')
    assert.equal(actEggy.dependabotPoolBranch, undefined)
    assert.equal(
      readFileSync(join(tmpAct, '.github/dependabot.yml'), 'utf8').includes('target-branch: "dev"'),
      true
    )
  } finally {
    rmSync(tmpApp, { recursive: true, force: true })
    rmSync(tmpAct, { recursive: true, force: true })
  }
})

test('eggy deps & eggy dependabot alias: status, security retarget, rebase, undraft, & TOCTOU squash merge', async () => {
  const prs = new Map<number, Record<string, unknown>>([
    [
      10,
      {
        number: 10,
        node_id: 'PR_kwDODeps10',
        title: 'chore(deps): bump lodash from 4.17.20 to 4.17.21',
        state: 'open',
        draft: true,
        merged: false,
        mergeable: true,
        mergeable_state: 'clean',
        html_url: 'https://github.com/mnrendra/demo/pull/10',
        user: { login: 'dependabot[bot]', type: 'Bot' },
        base: { ref: 'dev', repo: { full_name: 'mnrendra/demo' } },
        head: {
          ref: 'dependabot/npm_and_yarn/lodash-4.17.21',
          sha: '1'.repeat(40),
          repo: { full_name: 'mnrendra/demo', fork: false }
        },
        labels: [{ name: 'dependencies' }]
      }
    ],
    [
      11,
      {
        number: 11,
        node_id: 'PR_kwDOSec11',
        title: 'chore(deps): bump tar from 6.1.0 to 6.2.1',
        state: 'open',
        draft: true,
        merged: false,
        mergeable: false,
        mergeable_state: 'behind',
        html_url: 'https://github.com/mnrendra/demo/pull/11',
        user: { login: 'dependabot[bot]', type: 'Bot' },
        base: { ref: 'main', repo: { full_name: 'mnrendra/demo' } },
        head: {
          ref: 'dependabot/npm_and_yarn/tar-6.2.1',
          sha: '2'.repeat(40),
          repo: { full_name: 'mnrendra/demo', fork: false }
        },
        labels: []
      }
    ],
    [
      12,
      {
        number: 12,
        node_id: 'PR_kwDOHuman12',
        title: 'feat: unrelated human pr',
        state: 'open',
        draft: true,
        merged: false,
        mergeable: true,
        mergeable_state: 'clean',
        html_url: 'https://github.com/mnrendra/demo/pull/12',
        user: { login: 'mnrendra', type: 'User' },
        base: { ref: 'dev', repo: { full_name: 'mnrendra/demo' } },
        head: {
          ref: 'feat/unrelated',
          sha: '3'.repeat(40),
          repo: { full_name: 'mnrendra/demo', fork: false }
        },
        labels: []
      }
    ]
  ])

  const actionsLog: string[] = []
  const mergedShas: Array<{ pr: number; sha: string }> = []

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const path = url.pathname
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const rawBody = Buffer.concat(chunks).toString('utf8')
    const body = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {}

    const send = (status: number, data: unknown) => {
      res.statusCode = status
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(data))
    }

    if (path === '/graphql' && req.method === 'POST') {
      const query = String(body.query || '')
      if (query.includes('markPullRequestReadyForReview')) {
        const id = String((body.variables as { input?: { pullRequestId?: string } })?.input?.pullRequestId || '')
        for (const pr of prs.values()) {
          if (pr.node_id === id) {
            pr.draft = false
            actionsLog.push(`undraft:${pr.number}`)
          }
        }
        return send(200, { data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } } })
      }
      return send(200, {
        data: {
          repository: {
            pullRequest: {
              reviewDecision: 'APPROVED',
              reviewThreads: { nodes: [{ isResolved: true }] }
            }
          }
        }
      })
    }

    if (path === '/repos/mnrendra/demo/pulls' && req.method === 'GET') {
      const base = url.searchParams.get('base')
      const items = [...prs.values()].filter(
        (p) => p.state === 'open' && (!base || (p.base as { ref?: string }).ref === base)
      )
      return send(200, items)
    }

    const prMatch = path.match(/^\/repos\/mnrendra\/demo\/pulls\/(\d+)$/)
    if (prMatch) {
      const num = Number(prMatch[1])
      const pr = prs.get(num)
      if (!pr) return send(404, { message: 'Not Found' })
      if (req.method === 'GET') return send(200, pr)
      if (req.method === 'PATCH') {
        if (typeof body.base === 'string') {
          ;(pr.base as { ref: string }).ref = body.base
          actionsLog.push(`retarget:${num}:${body.base}`)
        }
        return send(200, pr)
      }
    }

    const reviewsMatch = path.match(/^\/repos\/mnrendra\/demo\/pulls\/(\d+)\/reviews$/)
    if (reviewsMatch && req.method === 'GET') {
      return send(200, [])
    }

    const commentMatch = path.match(/^\/repos\/mnrendra\/demo\/issues\/(\d+)\/comments$/)
    if (commentMatch && req.method === 'GET') {
      return send(200, [])
    }
    if (commentMatch && req.method === 'POST') {
      const num = Number(commentMatch[1])
      const text = String(body.body || '')
      actionsLog.push(`comment:${num}:${text}`)
      if (text === '@dependabot rebase') {
        const pr = prs.get(num)
        if (pr) {
          ;(pr.head as { sha: string }).sha = '9'.repeat(40)
          pr.mergeable = true
          pr.mergeable_state = 'clean'
        }
      }
      return send(201, { id: 1 })
    }

    const labelMatch = path.match(/^\/repos\/mnrendra\/demo\/issues\/(\d+)\/labels$/)
    if (labelMatch && req.method === 'POST') {
      return send(200, [])
    }

    const mergeMatch = path.match(/^\/repos\/mnrendra\/demo\/pulls\/(\d+)\/merge$/)
    if (mergeMatch && req.method === 'PUT') {
      const num = Number(mergeMatch[1])
      const pr = prs.get(num)
      if (!pr) return send(404, { message: 'Not Found' })
      const expectedSha = (pr.head as { sha: string }).sha
      if (body.sha !== expectedSha) {
        return send(409, { message: 'Head branch was modified' })
      }
      mergedShas.push({ pr: num, sha: String(body.sha) })
      pr.state = 'closed'
      pr.merged = true
      return send(200, { merged: true, sha: 'a'.repeat(40) })
    }

    if (path.includes('/check-runs') && req.method === 'GET') {
      return send(200, {
        check_runs: [
          { name: 'validate', status: 'completed', conclusion: 'success', app: { slug: 'eggysh' } },
          { name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
          { name: 'CodeRabbit', status: 'completed', conclusion: 'success', app: { slug: 'coderabbitai' } }
        ]
      })
    }

    if (path.endsWith('/status') && req.method === 'GET') {
      return send(200, { statuses: [] })
    }

    return send(404, { message: `Unhandled ${req.method} ${path}` })
  })

  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  const addr = server.address()
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`

  try {
    const outChunks: string[] = []
    const errChunks: string[] = []
    const env = {
      ...process.env,
      GITHUB_TOKEN: TOKEN,
      GITHUB_API_URL: baseUrl,
      GITHUB_GRAPHQL_URL: `${baseUrl}/graphql`
    }

    // 1. `eggy dependabot status --json` lists bot PRs (#10, #11) and ignores human PR #12
    const statusCode = await runCli(['dependabot', 'status', '--repo', 'mnrendra/demo', '--json'], {
      env,
      stdout: (l) => outChunks.push(l),
      stderr: (l) => errChunks.push(l)
    })
    assert.equal(statusCode, 0)
    const statusJson = JSON.parse(outChunks.join('\n')) as {
      prs: Array<{ number: number; needsRetarget: boolean }>
    }
    assert.deepEqual(
      statusJson.prs.map((p) => p.number),
      [10, 11]
    )
    assert.equal(statusJson.prs[1]?.needsRetarget, true)

    // 2. Refuses to promote human PR #12
    const humanErr: string[] = []
    const humanCode = await runCli(['deps', 'promote', '12', '--repo', 'mnrendra/demo'], {
      env,
      stdout: () => {},
      stderr: (l) => humanErr.push(l)
    })
    assert.equal(humanCode, 1)
    assert.match(humanErr.join('\n'), /not an open, same-repo, trusted dependency bot PR/)

    // 3. Human PR #12 on `dev` blocks promotion under `devQueueLock: 'all'`, then once #12 closes,
    // `eggy deps promote 11` retargets main->dev, rebases, undrafts, gates checks, and squash-merges with fresh SHA
    const lockedErr: string[] = []
    const lockedCode = await runCli(['deps', 'promote', '11', '--repo', 'mnrendra/demo'], {
      env,
      stdout: () => {},
      stderr: (l) => lockedErr.push(l)
    })
    assert.equal(lockedCode, 1)
    assert.match(lockedErr.join('\n'), /locked by Pull Request #12/)

    prs.get(12)!.state = 'closed'
    const promoteOut: string[] = []
    const promoteErr: string[] = []
    const promoteCode = await runCli(
      ['deps', 'promote', '11', '--repo', 'mnrendra/demo', '--json'],
      {
        env,
        stdout: (l) => promoteOut.push(l),
        stderr: (l) => promoteErr.push(l)
      }
    )
    assert.equal(promoteCode, 0, promoteErr.join('\n'))
    assert.equal(actionsLog.includes('retarget:11:dev'), true)
    assert.equal(actionsLog.includes('comment:11:@dependabot rebase'), true)
    assert.equal(actionsLog.includes('undraft:11'), true)
    assert.deepEqual(mergedShas, [{ pr: 11, sha: '9'.repeat(40) }])
  } finally {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
  }
})

test('eggy deps branch-pool: init-pool, chore/dependabot -> dev signed squash promote, safe reset, & config parsing', async () => {
  const tmpRepo = mkdtempSync(join(tmpdir(), 'eggy-deps-pool-'))
  mkdirSync(join(tmpRepo, '.github'), { recursive: true })
  writeFileSync(
    join(tmpRepo, '.github/eggy.json'),
    JSON.stringify({ mainBranch: 'main', devBranch: 'dev', dependabotMode: 'branch-pool', botReviewer: 'none' }),
    'utf8'
  )
  const parsedCfg = loadRepoEggyPushConfig(tmpRepo)
  assert.equal(parsedCfg.dependabotMode, 'branch-pool')
  assert.equal(parsedCfg.dependabotPoolBranch, 'chore/dependabot')

  let poolExists = false
  let poolIssueNum = 0
  let nextPoolIssueNum = 101
  let createdIssueBody = ''
  let createdIssueLabels: unknown[] = []
  let createdIssueAssignees: unknown[] = []
  let linkedIssueNodeId = ''
  const createdRepoLabels: string[] = []
  const priorityFieldUpdates: Array<Record<string, unknown>> = []
  const closedIssues: Array<{ number: number; state?: unknown; state_reason?: unknown }> = []
  const events: string[] = []
  const openPoolPrs: Array<Record<string, unknown>> = [
    {
      number: 55,
      user: { login: 'dependabot[bot]', type: 'Bot' }
    }
  ]

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const path = url.pathname
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const rawBody = Buffer.concat(chunks).toString('utf8')
    const body = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {}
    const send = (status: number, data: unknown) => {
      res.statusCode = status
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(data))
    }

    if (path === '/graphql' && req.method === 'POST') {
      const gqlQuery = String(body.query || '')
      if (gqlQuery.includes('issueFields')) {
        return send(200, {
          data: {
            organization: {
              issueFields: {
                nodes: [
                  {
                    id: 'IFSS_priority',
                    name: 'Priority',
                    options: [
                      { id: 'IFSSO_high', name: 'High' },
                      { id: 'IFSSO_low', name: 'Low' }
                    ]
                  }
                ]
              }
            }
          }
        })
      }
      if (gqlQuery.includes('setIssueFieldValue')) {
        const input = (body.variables as { input?: Record<string, unknown> } | undefined)?.input
        if (input) priorityFieldUpdates.push(input)
        return send(200, { data: { setIssueFieldValue: { issue: { id: 'I_pool_101' } } } })
      }
      if (gqlQuery.includes('repository(owner:') && !gqlQuery.includes('pullRequest')) {
        return send(200, { data: { repository: { id: 'R_demo' } } })
      }
      if (gqlQuery.includes('createLinkedBranch')) {
        const input = (body.variables as { input?: { issueId?: string; name?: string } } | undefined)?.input
        linkedIssueNodeId = String(input?.issueId || '')
        poolExists = true
        events.push(`create-linked:${String(input?.name || '')}:${linkedIssueNodeId}`)
        return send(200, {
          data: { createLinkedBranch: { linkedBranch: { id: 'LB_1', ref: { name: input?.name } } } }
        })
      }
      return send(200, {
        data: { repository: { pullRequest: { reviewDecision: 'APPROVED', reviewThreads: { nodes: [] } } } }
      })
    }
    if (path === '/user' && req.method === 'GET') {
      return send(200, { login: 'mnrendra' })
    }
    if (path === '/repos/mnrendra/demo/labels' && req.method === 'POST') {
      createdRepoLabels.push(String(body.name || ''))
      return send(201, { name: body.name })
    }
    if (path === '/repos/mnrendra/demo') {
      return send(200, { node_id: 'R_demo', owner: { type: 'User' } })
    }
    if (path === '/repos/mnrendra/demo/git/ref/heads/dev') {
      return send(200, { object: { sha: 'd'.repeat(40) } })
    }
    if (path === '/repos/mnrendra/demo/git/ref/heads/chore/dependabot') {
      return poolExists ? send(200, { object: { sha: 'e'.repeat(40) } }) : send(404, { message: 'Not Found' })
    }
    if (path === '/repos/mnrendra/demo/git/refs' && req.method === 'POST') {
      poolExists = true
      events.push(`create-ref:${String(body.ref)}`)
      return send(201, { ref: body.ref })
    }
    if (path === '/repos/mnrendra/demo/git/refs/heads/chore/dependabot' && req.method === 'PATCH') {
      events.push(`reset-ref:${Boolean(body.force)}`)
      return send(200, { object: { sha: body.sha } })
    }
    if (path.startsWith('/repos/mnrendra/demo/compare/dev...chore/dependabot')) {
      return send(200, { ahead_by: 3, behind_by: 0 })
    }
    if (path === '/repos/mnrendra/demo/issues' && req.method === 'GET') {
      return send(
        200,
        poolIssueNum ? [{ number: poolIssueNum, node_id: `I_pool_${poolIssueNum}`, title: 'chore: dependabot' }] : []
      )
    }
    if (path === '/repos/mnrendra/demo/issues' && req.method === 'POST') {
      poolIssueNum = nextPoolIssueNum
      nextPoolIssueNum += 1
      createdIssueBody = String(body.body || '')
      createdIssueLabels = Array.isArray(body.labels) ? body.labels : []
      createdIssueAssignees = Array.isArray(body.assignees) ? body.assignees : []
      events.push(`create-issue:${poolIssueNum}:${String(body.title)}`)
      return send(201, { number: poolIssueNum, node_id: `I_pool_${poolIssueNum}`, title: body.title })
    }
    if (path.match(/^\/repos\/mnrendra\/demo\/issues\/\d+$/) && req.method === 'PATCH') {
      const num = Number(path.split('/').pop())
      closedIssues.push({
        number: num,
        state: body.state,
        state_reason: body.state_reason
      })
      if (body.state === 'closed' && num === poolIssueNum) {
        poolIssueNum = 0
      }
      return send(200, { number: num, state: body.state })
    }
    if (path.match(/^\/repos\/mnrendra\/demo\/pulls\/\d+\/reviews$/) && req.method === 'GET') {
      return send(200, [])
    }
    if (path.match(/^\/repos\/mnrendra\/demo\/issues\/\d+\/comments$/) && req.method === 'GET') {
      return send(200, [])
    }
    if (path.match(/^\/repos\/mnrendra\/demo\/issues\/\d+\/comments$/) && req.method === 'POST') {
      events.push(`comment:${String(body.body)}`)
      return send(201, { id: 1 })
    }
    if (path === '/repos/mnrendra/demo/pulls' && req.method === 'GET') {
      const base = url.searchParams.get('base')
      if (base === 'chore/dependabot') return send(200, openPoolPrs)
      return send(200, [])
    }
    if (path === '/repos/mnrendra/demo/pulls' && req.method === 'POST') {
      events.push(`open-pr:${String(body.title)}:${String(body.head)}->${String(body.base)}`)
      return send(201, {
        number: 88,
        title: body.title,
        head: { ref: body.head, sha: 'e'.repeat(40) },
        base: { ref: body.base },
        html_url: 'https://github.com/mnrendra/demo/pull/88'
      })
    }
    if (path === '/repos/mnrendra/demo/pulls/88/merge' && req.method === 'PUT') {
      events.push(`squash-merge:88:${String(body.merge_method)}`)
      return send(200, { merged: true, sha: 'f'.repeat(40) })
    }
    if (path.includes('/check-runs')) {
      return send(200, {
        check_runs: [
          { name: 'validate', status: 'completed', conclusion: 'success', app: { slug: 'eggysh' } },
          { name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
          { name: 'CodeRabbit', status: 'completed', conclusion: 'success', app: { slug: 'coderabbitai' } }
        ]
      })
    }
    if (path.endsWith('/status')) {
      return send(200, { statuses: [] })
    }
    return send(404, { message: `Unhandled ${req.method} ${path}` })
  })

  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  const addr = server.address()
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`

  try {
    const env = {
      ...process.env,
      GITHUB_TOKEN: TOKEN,
      GITHUB_API_URL: baseUrl,
      GITHUB_GRAPHQL_URL: `${baseUrl}/graphql`
    }

    const initOut: string[] = []
    const initCode = await runCli(['dependabot', 'init-pool', '--repo', 'mnrendra/demo', '--json'], {
      env,
      stdout: (l) => initOut.push(l),
      stderr: () => {}
    })
    assert.equal(initCode, 0)
    assert.equal(events.includes('create-linked:chore/dependabot:I_pool_101'), true)
    assert.equal(linkedIssueNodeId, 'I_pool_101')
    assert.deepEqual(createdRepoLabels, ['dependencies', 'do-not-close'])
    assert.deepEqual(createdIssueLabels, ['dependencies', 'do-not-close'])
    assert.deepEqual(createdIssueAssignees, ['mnrendra'])
    assert.equal(priorityFieldUpdates.length >= 1, true)
    assert.deepEqual(priorityFieldUpdates[0], {
      issueId: 'I_pool_101',
      issueFields: [{ fieldId: 'IFSS_priority', singleSelectOptionId: 'IFSSO_low' }]
    })
    assert.match(
      createdIssueBody,
      /\[`chore\/dependabot`\]\(https:\/\/github\.com\/mnrendra\/demo\/tree\/chore\/dependabot\)/
    )
    assert.match(createdIssueBody, /\[`dependabot\[bot\]`\]\(https:\/\/github\.com\/dependabot\)/)
    assert.match(createdIssueBody, /\[`dev`\]\(https:\/\/github\.com\/mnrendra\/demo\/tree\/dev\)/)
    assert.match(
      createdIssueBody,
      /\[`eggy deps promote`\]\(https:\/\/docs\.eggy\.sh\/cli\/deps#promote\)/
    )
    assert.match(
      createdIssueBody,
      /\[`eggy dependabot promote`\]\(https:\/\/docs\.eggy\.sh\/cli\/dependabot#promote\)/
    )
    assert.match(
      createdIssueBody,
      /\[`chore: dependabot`\]\(https:\/\/github\.com\/mnrendra\/demo\/compare\/dev\.\.\.chore\/dependabot\)/
    )
    assert.match(createdIssueBody, /> \[!IMPORTANT\]/)
    assert.match(createdIssueBody, /automatically closed/)
    assert.doesNotMatch(createdIssueBody, /permanently/i)
    assert.match(createdIssueBody, /<!-- eggy-existing-branch: chore\/dependabot -->/)
    assert.equal(events.includes('create-issue:101:chore: dependabot'), true)

    const promoErr: string[] = []
    const promoCode = await runCli(
      ['deps', 'promote', '--pool', '--repo', 'mnrendra/demo', '--json'],
      {
        env,
        stdout: () => {},
        stderr: (l) => promoErr.push(l)
      }
    )
    assert.equal(promoCode, 0, promoErr.join('\n'))
    assert.equal(events.includes('open-pr:chore: dependabot:chore/dependabot->dev'), true)
    assert.equal(events.includes('squash-merge:88:squash'), true)
    assert.deepEqual(closedIssues, [{ number: 101, state: 'closed', state_reason: 'completed' }])
    assert.equal(events.includes('create-issue:102:chore: dependabot'), true)
    assert.equal(events.includes('reset-ref:true'), true)
    assert.equal(events.includes('comment:@dependabot rebase'), true)
  } finally {
    rmSync(tmpRepo, { recursive: true, force: true })
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
  }
})

test('eggy deps supports -C flag, pool subaction (dry-run), and check subaction (--no-local-verify)', async () => {
  const { runCli } = await import('../src/cli.js')
  const tmpRepo = mkdtempSync(join(tmpdir(), 'eggy-deps-pool-check-'))
  execFileSync('git', ['init'], { cwd: tmpRepo, stdio: 'ignore' })
  mkdirSync(join(tmpRepo, '.github'), { recursive: true })
  writeFileSync(
    join(tmpRepo, '.github/eggy.json'),
    JSON.stringify({
      mainBranch: 'main',
      devBranch: 'dev',
      dependabotMode: 'branch-pool',
      dependabotPoolBranch: 'chore/dependabot'
    }),
    'utf8'
  )

  const server = createServer((req, res) => {
    const url = req.url || '/'
    res.setHeader('Content-Type', 'application/json')
    if (url.includes('/pulls?state=open&base=chore%2Fdependabot')) {
      res.end(
        JSON.stringify([
          {
            number: 141,
            node_id: 'PR_141',
            title: 'chore: bump nestjs group',
            state: 'open',
            draft: false,
            mergeable: true,
            mergeable_state: 'clean',
            html_url: 'https://github.com/eggysh/demo/pull/141',
            user: { login: 'dependabot[bot]', type: 'Bot' },
            base: { ref: 'chore/dependabot', repo: { full_name: 'eggysh/demo' } },
            head: {
              ref: 'dependabot/npm_and_yarn/chore/dependabot/nestjs',
              sha: 'b'.repeat(40),
              repo: { full_name: 'eggysh/demo', fork: false }
            },
            labels: [{ name: 'dependencies' }]
          }
        ])
      )
      return
    }
    if (url.includes('/pulls?state=open')) {
      res.end(JSON.stringify([]))
      return
    }
    if (url.endsWith('/pulls/141')) {
      res.end(
        JSON.stringify({
          number: 141,
          node_id: 'PR_141',
          title: 'chore: bump nestjs group',
          state: 'open',
          draft: false,
          mergeable: true,
          mergeable_state: 'clean',
          html_url: 'https://github.com/eggysh/demo/pull/141',
          user: { login: 'dependabot[bot]', type: 'Bot' },
          base: { ref: 'chore/dependabot', repo: { full_name: 'eggysh/demo' } },
          head: {
            ref: 'dependabot/npm_and_yarn/chore/dependabot/nestjs',
            sha: 'b'.repeat(40),
            repo: { full_name: 'eggysh/demo', fork: false }
          },
          labels: [{ name: 'dependencies' }]
        })
      )
      return
    }
    if (url.includes('/issues?state=open')) {
      res.end(JSON.stringify([{ number: 19, node_id: 'I_19', title: 'chore: dependabot' }]))
      return
    }
    if (url.includes('/git/ref/heads/chore/dependabot')) {
      res.end(JSON.stringify({ object: { sha: 'a'.repeat(40) } }))
      return
    }
    if (url.includes('/compare/dev...chore/dependabot')) {
      res.end(JSON.stringify({ ahead_by: 1, behind_by: 0, commits: [] }))
      return
    }
    if (url.includes('/check-runs')) {
      res.end(
        JSON.stringify({
          check_runs: [
            { id: 10, name: 'validate', status: 'completed', conclusion: 'cancelled', app: { slug: 'github-actions' } },
            { id: 20, name: 'validate', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
            { id: 21, name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } }
          ]
        })
      )
      return
    }
    if (url.endsWith('/status')) {
      res.end(JSON.stringify({ statuses: [] }))
      return
    }
    res.statusCode = 404
    res.end(JSON.stringify({ message: `unhandled ${url}` }))
  })

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const addr = server.address() as { port: number }
  const apiUrl = `http://127.0.0.1:${addr.port}`

  try {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      GH_TOKEN: 'gho_test_token',
      GITHUB_API_URL: apiUrl,
      GITHUB_GRAPHQL_URL: `${apiUrl}/graphql`
    }

    const poolOut: string[] = []
    const poolCode = await runCli(
      ['deps', 'pool', '--all', '--dry-run', '-C', tmpRepo, '--repo', 'eggysh/demo', '--json'],
      { env, stdout: (l) => poolOut.push(l), stderr: () => {} }
    )
    assert.equal(poolCode, 0)
    const poolJson = JSON.parse(poolOut.join('\n'))
    assert.equal(poolJson.action, 'pool')
    assert.equal(poolJson.processed[0]?.toBase, 'chore/dependabot')

    const checkOut: string[] = []
    const checkCode = await runCli(
      ['deps', 'check', '--no-local-verify', '-C', tmpRepo, '--repo', 'eggysh/demo', '--json'],
      { env, stdout: (l) => checkOut.push(l), stderr: () => {} }
    )
    assert.equal(checkCode, 0)
    const checkJson = JSON.parse(checkOut.join('\n'))
    assert.equal(checkJson.action, 'check')
    assert.equal(checkJson.safe, true)
  } finally {
    rmSync(tmpRepo, { recursive: true, force: true })
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
  }
})

test('syncDependabotPoolWithDev fast-forwards non-destructively when ahead=0, resets on identical tree SHA, and merges when tree differs', async () => {
  const { syncDependabotPoolWithDev } = await import('../src/commands/deps.js')
  const { createGitHubClient } = await import('../src/github.js')

  let mode: 'ff' | 'same-tree' | 'diff-tree' = 'ff'
  let patchedRefBody: Record<string, unknown> | null = null
  let mergedCalled = false
  const server = createServer((req, res) => {
    const url = req.url || '/'
    const method = req.method || 'GET'
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(Buffer.from(c)))
    req.on('end', () => {
      res.setHeader('content-type', 'application/json')
      if (url.includes('/git/ref/heads/dev') && method === 'GET') {
        res.end(JSON.stringify({ object: { sha: 'd'.repeat(40) } }))
        return
      }
      if (url.includes('/git/ref/heads/chore/dependabot') && method === 'GET') {
        res.end(JSON.stringify({ object: { sha: 'b'.repeat(40) } }))
        return
      }
      if (url.includes('/compare/dev...chore/dependabot')) {
        if (mode === 'ff') {
          res.end(JSON.stringify({ ahead_by: 0, behind_by: 3, commits: [] }))
        } else {
          res.end(
            JSON.stringify({
              ahead_by: 1,
              behind_by: 5,
              commits: [{ sha: 'b'.repeat(40), commit: { message: 'chore: bump eggysh/gitops' } }]
            })
          )
        }
        return
      }
      if (url.includes(`/git/commits/${'d'.repeat(40)}`) && method === 'GET') {
        res.end(JSON.stringify({ tree: { sha: 't'.repeat(40) } }))
        return
      }
      if (url.includes(`/git/commits/${'b'.repeat(40)}`) && method === 'GET') {
        res.end(
          JSON.stringify({
            tree: { sha: mode === 'same-tree' ? 't'.repeat(40) : 'e'.repeat(40) }
          })
        )
        return
      }
      if (url.includes('/git/refs/heads/chore/dependabot') && method === 'PATCH') {
        patchedRefBody = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
        res.end(JSON.stringify({ ref: 'refs/heads/chore/dependabot', object: { sha: 'd'.repeat(40) } }))
        return
      }
      if (url.endsWith('/merges') && method === 'POST') {
        mergedCalled = true
        res.statusCode = 201
        res.end(JSON.stringify({ sha: 'm'.repeat(40) }))
        return
      }
      res.statusCode = 404
      res.end(JSON.stringify({ message: `unhandled ${method} ${url}` }))
    })
  })

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const addr = server.address() as { port: number }
  const client = createGitHubClient({
    token: 'gho_test_token',
    apiUrl: `http://127.0.0.1:${addr.port}`,
    timeoutMs: 5_000
  })

  try {
    mode = 'ff'
    patchedRefBody = null
    const ffOut = await syncDependabotPoolWithDev({
      client,
      repoPath: '/repos/eggysh/demo',
      devBranch: 'dev',
      poolBranch: 'chore/dependabot'
    })
    assert.equal(ffOut.status, 'reset')
    assert.deepEqual(patchedRefBody, { sha: 'd'.repeat(40), force: false })

    mode = 'same-tree'
    patchedRefBody = null
    const sameOut = await syncDependabotPoolWithDev({
      client,
      repoPath: '/repos/eggysh/demo',
      devBranch: 'dev',
      poolBranch: 'chore/dependabot'
    })
    assert.equal(sameOut.status, 'reset')
    assert.deepEqual(patchedRefBody, { sha: 'd'.repeat(40), force: true })

    mode = 'diff-tree'
    patchedRefBody = null
    mergedCalled = false
    const diffOut = await syncDependabotPoolWithDev({
      client,
      repoPath: '/repos/eggysh/demo',
      devBranch: 'dev',
      poolBranch: 'chore/dependabot'
    })
    assert.equal(diffOut.status, 'merged')
    assert.equal(mergedCalled, true)
    assert.equal(patchedRefBody, null)
  } finally {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
  }
})

test('H-21 hardening: resolveEggyAppPoolClient rejects insecure or private GITHUB_API_URL before signing RS256 App JWT', async () => {
  const { generateKeyPairSync } = await import('node:crypto')
  const { resolveEggyAppPoolClient } = await import('../src/commands/deps.js')
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()

  for (const badUrl of [
    'http://attacker.example',
    'https://169.254.169.254',
    'https://7f000001.nip.io',
    'https://user:pass@api.github.com'
  ]) {
    await assert.rejects(
      () =>
        resolveEggyAppPoolClient({
          env: {
            GITHUB_APP_ID: '12345',
            GITHUB_APP_PRIVATE_KEY: pem,
            GITHUB_API_URL: badUrl
          },
          owner: 'eggysh',
          repo: 'demo'
        }),
      /GITHUB_API_URL/
    )
  }
})
