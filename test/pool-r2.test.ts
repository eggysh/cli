/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  assertNoDependabotPoolRefConflict,
  conflictsWithDependabotPoolRef,
  provisionDependabotPoolDay0
} from '../src/commands/create.js'
import { runDepsWorkflow } from '../src/commands/deps.js'
import { runInitWorkflow } from '../src/commands/ops.js'
import {
  buildRulesetPayloads,
  createGitHubClient,
  DEPENDABOT_POOL_RULESET_NAME,
  type GitHubClient
} from '../src/github.js'

const TOKEN = 'ghp_' + 'p'.repeat(36)

interface MockReply {
  status: number
  data: unknown
}

type MockHandler = (
  method: string,
  path: string,
  url: URL,
  body: Record<string, unknown>
) => MockReply | null

async function withMockGitHub<T>(
  handler: MockHandler,
  run: (baseUrl: string, events: string[]) => Promise<T>
): Promise<T> {
  const events: string[] = []
  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const raw = Buffer.concat(chunks).toString('utf8')
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
    events.push(`${req.method} ${url.pathname}`)
    const reply = handler(req.method || 'GET', url.pathname, url, body) ?? {
      status: 404,
      data: { message: `Unhandled ${req.method} ${url.pathname}` }
    }
    res.statusCode = reply.status
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(reply.data))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const addr = server.address()
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`
  try {
    return await run(baseUrl, events)
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
  }
}

test('pool ruleset blocks non-bypass updates and pool ref conflicts are exact', () => {
  const rulesets = buildRulesetPayloads({
    mode: 'personal',
    mainBranch: 'main',
    devBranch: 'dev',
    dependabotPoolBranch: 'chore/dependabot',
    eggyAppId: 123
  })
  const pool = rulesets.find((r) => r.name === DEPENDABOT_POOL_RULESET_NAME)
  assert.ok(pool)
  const rules = pool.rules as Array<{ type: string; parameters?: Record<string, unknown> }>
  const update = rules.find((r) => r.type === 'update')
  assert.deepEqual(update?.parameters, { update_allows_fetch_and_merge: false })
  assert.deepEqual(pool.bypass_actors, [
    { actor_id: 123, actor_type: 'Integration', bypass_mode: 'always' }
  ])

  assert.equal(conflictsWithDependabotPoolRef('chore'), true)
  assert.equal(conflictsWithDependabotPoolRef('chore/dependabot'), true)
  assert.equal(conflictsWithDependabotPoolRef('chore/dependabot/x'), true)
  assert.equal(conflictsWithDependabotPoolRef('chore/integration'), false)
  assert.equal(conflictsWithDependabotPoolRef('chores'), false)
  assert.equal(conflictsWithDependabotPoolRef('  '), false)
  assert.doesNotThrow(() => assertNoDependabotPoolRefConflict(['main', 'chore/integration', null]))
  assert.throws(() => assertNoDependabotPoolRefConflict(['main', 'chore']), /conflicts with Dependabot pool branch/)
})

test('updatePoolRulesetAppBypass applies the App bypass and never falls back to an empty bypass list', async () => {
  const puts: Array<Record<string, unknown>> = []
  let rejectAll = false
  await withMockGitHub(
    (method, path, _url, body) => {
      if (method === 'PUT' && path === '/repos/o/r/rulesets/9') {
        puts.push(body)
        return rejectAll ? { status: 422, data: { message: 'Invalid actor' } } : { status: 200, data: { id: 9 } }
      }
      return null
    },
    async (baseUrl) => {
      const client = createGitHubClient({ token: TOKEN, apiUrl: baseUrl })
      const opts = {
        mode: 'personal' as const,
        mainBranch: 'main',
        devBranch: 'dev',
        dependabotPoolBranch: 'chore/dependabot',
        eggyAppId: 77,
        eggyAppIds: [88]
      }
      assert.equal(await client.updatePoolRulesetAppBypass!('o', 'r', 9, opts), true)
      assert.equal(puts[0]?.name, DEPENDABOT_POOL_RULESET_NAME)
      assert.equal((puts[0]?.bypass_actors as unknown[]).length, 2)

      puts.length = 0
      rejectAll = true
      assert.equal(await client.updatePoolRulesetAppBypass!('o', 'r', 9, opts), false)
      assert.equal(puts.length, 3)
      assert.equal(
        puts.some((p) => Array.isArray(p.bypass_actors) && p.bypass_actors.length === 0),
        false
      )
      assert.equal(
        await client.updatePoolRulesetAppBypass!('o', 'r', 9, { ...opts, dependabotPoolBranch: null }),
        false
      )
      assert.equal(await client.updatePoolRulesetAppBypass!('o', 'r', 0, opts), false)
    }
  )
})

test('provisionDependabotPoolDay0 reports failed steps with an init-pool recovery hint', async () => {
  const baseClient = {
    apiUrl: 'http://127.0.0.1:1',
    request: async () => ({ ok: true, status: 200, data: null, errorMessage: '' }),
    getAuthenticatedUser: async () => ({ login: 'me' })
  } as unknown as GitHubClient
  const params = { owner: 'o', repo: 'r', devBranch: 'dev', baseSha: 'a'.repeat(40) }

  const issueFail = await provisionDependabotPoolDay0(
    {
      ...baseClient,
      createIssue: async () => {
        throw new Error('issues disabled')
      },
      createRemoteBranch: async () => undefined
    },
    params
  )
  assert.match(issueFail ?? '', /creating the 'chore: dependabot' pool issue: issues disabled/)
  assert.match(issueFail ?? '', /eggy deps init-pool/)

  const created: string[] = []
  const branchFail = await provisionDependabotPoolDay0(
    {
      ...baseClient,
      createIssue: async () => ({ number: 5, nodeId: 'I_5', title: 'chore: dependabot', htmlUrl: '' }),
      createLinkedBranch: async () => {
        throw new Error('linked failed')
      },
      createRemoteBranch: async () => {
        throw new Error('ref exists')
      }
    },
    { ...params, assigneeLogin: 'me', repositoryNodeId: 'R_1' }
  )
  assert.match(branchFail ?? '', /creating the 'chore\/dependabot' branch \(pool issue #5 was created\): ref exists/)

  const ok = await provisionDependabotPoolDay0(
    {
      ...baseClient,
      createIssue: async () => ({ number: 6, nodeId: 'I_6', title: 'chore: dependabot', htmlUrl: '' }),
      createRemoteBranch: async (_o: string, _r: string, branch: string) => {
        created.push(branch)
      }
    },
    params
  )
  assert.equal(ok, null)
  assert.deepEqual(created, ['chore/dependabot'])

  const unsupported = await provisionDependabotPoolDay0(baseClient, params)
  assert.match(unsupported ?? '', /does not support/)
})

interface PoolScenario {
  compare?: MockReply
  poolRef?: MockReply
  rules?: MockReply
  ruleset?: MockReply
  gql?: MockReply
  existingPr?: boolean
  behindDev?: number
}

async function runPoolPromote(scenario: PoolScenario) {
  const cwd = mkdtempSync(join(tmpdir(), 'eggy-pool-r2-'))
  let poolHead = 'e'.repeat(40)
  const merged: string[] = []
  try {
    return await withMockGitHub(
      (method, path, url, body) => {
        if (path === '/repos/o/r/git/ref/heads/chore/dependabot') {
          return scenario.poolRef ?? { status: 200, data: { object: { sha: poolHead } } }
        }
        if (path === '/repos/o/r/git/ref/heads/main') {
          return { status: 200, data: { object: { sha: 'a'.repeat(40) } } }
        }
        if (path === '/repos/o/r/git/ref/heads/dev') {
          return { status: 200, data: { object: { sha: 'd'.repeat(40) } } }
        }
        if (path.startsWith('/repos/o/r/compare/')) {
          return (
            scenario.compare ?? { status: 200, data: { ahead_by: 2, behind_by: scenario.behindDev ?? 0 } }
          )
        }
        if (path === '/repos/o/r/rules/branches/chore/dependabot') {
          return scenario.rules ?? { status: 200, data: [] }
        }
        if (path === '/repos/o/r/rulesets/41') {
          return scenario.ruleset ?? { status: 200, data: { name: 'Pool', current_user_can_bypass: 'always' } }
        }
        if (path === '/repos/o/r/merges' && method === 'POST') {
          poolHead = 'c'.repeat(40)
          return { status: 201, data: { sha: poolHead } }
        }
        if (path === '/repos/o/r/pulls' && method === 'GET') {
          if (url.searchParams.get('head') && scenario.existingPr) {
            return { status: 200, data: [{ number: 77, head: { sha: 'e'.repeat(40) }, html_url: 'u' }] }
          }
          return { status: 200, data: [] }
        }
        if (path === '/repos/o/r/pulls/77' && method === 'GET') {
          return { status: 200, data: { number: 77, head: { sha: poolHead }, html_url: 'u' } }
        }
        if (path === '/repos/o/r/pulls' && method === 'POST') {
          return { status: 201, data: { number: 77, head: { sha: poolHead }, html_url: 'u' } }
        }
        if (path.endsWith('/check-runs')) {
          return {
            status: 200,
            data: {
              total_count: 2,
              check_runs: [
                { name: 'validate', status: 'completed', conclusion: 'success', app: { slug: 'eggysh' } },
                { name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } }
              ]
            }
          }
        }
        if (path.endsWith('/status')) return { status: 200, data: { statuses: [] } }
        if (path === '/graphql') {
          return (
            scenario.gql ?? {
              status: 200,
              data: { data: { repository: { pullRequest: { reviewDecision: null, reviewThreads: { nodes: [] } } } } }
            }
          )
        }
        if (path === '/repos/o/r/pulls/77/merge' && method === 'PUT') {
          const sentSha = typeof body.sha === 'string' ? body.sha : ''
          if (sentSha !== poolHead) {
            return { status: 409, data: { message: 'Head branch was modified' } }
          }
          merged.push(sentSha)
          return { status: 200, data: { merged: true, sha: 'f'.repeat(40) } }
        }
        if (path === '/repos/o/r/issues' && method === 'GET') {
          return { status: 200, data: [{ number: 3, node_id: 'I_3', title: 'chore: dependabot' }] }
        }
        if (path.startsWith('/repos/o/r/issues/')) return { status: 200, data: {} }
        if (path === '/repos/o/r/git/refs/heads/chore/dependabot' && method === 'PATCH') {
          return { status: 200, data: {} }
        }
        if (path === '/repos/o/r/git/refs/heads/chore/dependabot' && method === 'DELETE') {
          return { status: 204, data: {} }
        }
        if (path === '/repos/o/r/git/refs' && method === 'POST') return { status: 201, data: {} }
        if (path === '/repos/o/r') return { status: 200, data: { node_id: 'R_1' } }
        if (path === '/user') return { status: 200, data: { login: 'me' } }
        return null
      },
      async (baseUrl, events) => {
        const run = runDepsWorkflow({
          action: 'promote',
          pool: true,
          repo: 'o/r',
          cwd,
          timeoutMs: 5_000,
          env: { GITHUB_TOKEN: TOKEN, GITHUB_API_URL: baseUrl, GITHUB_GRAPHQL_URL: `${baseUrl}/graphql` },
          readGhCliToken: () => null
        })
        return { result: await run.catch((err: unknown) => err), events, merged }
      }
    )
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

test('deps pool promotion: failed inspection is never treated as an empty pool', async () => {
  const cmpFail = await runPoolPromote({ compare: { status: 403, data: { message: 'rate limited' } } })
  assert.match(String((cmpFail.result as Error).message), /Failed to compare 'dev'\.\.\.'chore\/dependabot' \(rate limited\)/)

  const refFail = await runPoolPromote({ poolRef: { status: 500, data: { message: 'boom' } } })
  assert.match(String((refFail.result as Error).message), /Failed to inspect pool branch 'chore\/dependabot' \(boom\)/)

  const missing = await runPoolPromote({ poolRef: { status: 404, data: { message: 'Not Found' } } })
  assert.deepEqual((missing.result as { processed: unknown[] }).processed, [])
})

test('deps pool promotion: requires a bypass-capable credential before mutating the pool', async () => {
  const blocked = await runPoolPromote({
    rules: { status: 200, data: [{ type: 'update', ruleset_id: 41, ruleset_source_type: 'Repository' }] },
    ruleset: { status: 200, data: { name: DEPENDABOT_POOL_RULESET_NAME, current_user_can_bypass: 'never' } },
    behindDev: 1
  })
  assert.match(String((blocked.result as Error).message), /cannot bypass it, so promotion was not started/)
  assert.equal(blocked.events.includes('POST /repos/o/r/merges'), false)
  assert.equal(blocked.merged.length, 0)

  const rulesFail = await runPoolPromote({ rules: { status: 500, data: { message: 'down' } } })
  assert.match(String((rulesFail.result as Error).message), /Could not inspect rules protecting 'chore\/dependabot' \(down\)/)

  const rulesetFail = await runPoolPromote({
    rules: { status: 200, data: [{ type: 'deletion', ruleset_id: 41 }] },
    ruleset: { status: 500, data: { message: 'nope' } }
  })
  assert.match(String((rulesetFail.result as Error).message), /Could not inspect ruleset #41/)

  const unsupportedPlan = await runPoolPromote({
    rules: { status: 403, data: { message: 'Upgrade to GitHub Pro or make this repository public to enable this feature.' } }
  })
  assert.equal(unsupportedPlan.merged.length, 1)
})

test('deps pool promotion: reloads the promotion PR after syncing and rejects failed review inspection', async () => {
  const synced = await runPoolPromote({
    existingPr: true,
    behindDev: 1,
    rules: { status: 200, data: [{ type: 'non_fast_forward', ruleset_id: 41 }] }
  })
  assert.ok(!(synced.result instanceof Error), String(synced.result))
  assert.equal(synced.events.includes('GET /repos/o/r/pulls/77'), true)
  assert.deepEqual(synced.merged, ['c'.repeat(40)])

  const gqlFail = await runPoolPromote({ gql: { status: 200, data: { errors: [{ message: 'Something went wrong' }] } } })
  assert.match(String((gqlFail.result as Error).message), /Could not inspect reviews for Pull Request #77/)
  assert.equal(gqlFail.merged.length, 0)

  const noThreads = await runPoolPromote({
    gql: { status: 200, data: { data: { repository: { pullRequest: { reviewDecision: null } } } } }
  })
  assert.match(String((noThreads.result as Error).message), /Could not inspect review threads/)
})

test('eggy init reports an actionable warning when Dependabot pool branch creation fails', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'eggy-init-pool-warn-'))
  try {
    execFileSync('git', ['init', '-b', 'main', cwd], { stdio: 'ignore' })
    execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/o/r.git'], { cwd })
    await withMockGitHub(
      (method, path, _url, body) => {
        if (path === '/user') return { status: 200, data: { login: 'me' } }
        if (path === '/repos/o/r' && method === 'GET') {
          return {
            status: 200,
            data: { node_id: 'R_1', default_branch: 'main', owner: { type: 'User' } }
          }
        }
        if (path === '/repos/o/r' && method === 'PATCH') return { status: 200, data: {} }
        if (path === '/repos/o/r/rulesets' && method === 'GET') return { status: 200, data: [] }
        if (path === '/repos/o/r/rulesets' && method === 'POST') return { status: 201, data: { id: 1 } }
        if (path === '/repos/o/r/branches/dev') {
          return { status: 200, data: { name: 'dev', commit: { sha: 'd'.repeat(40) } } }
        }
        if (path === '/repos/o/r/git/ref/heads/main') {
          return { status: 200, data: { object: { sha: 'a'.repeat(40) } } }
        }
        if (path === '/repos/o/r/git/ref/heads/dev') {
          return { status: 200, data: { object: { sha: 'd'.repeat(40) } } }
        }
        if (path === '/repos/o/r/issues' && method === 'GET') {
          return { status: 200, data: [{ number: 12, node_id: 'I_12', title: 'chore: dependabot' }] }
        }
        if (path === '/repos/o/r/git/ref/heads/chore/dependabot') {
          return { status: 404, data: { message: 'Not Found' } }
        }
        if (path === '/graphql') {
          const query = String(body.query ?? '')
          if (query.includes('createLinkedBranch')) {
            return { status: 200, data: { errors: [{ message: 'linked branch rejected' }] } }
          }
          return { status: 200, data: { data: { viewer: { login: 'me' } } } }
        }
        if (path === '/repos/o/r/git/refs' && method === 'POST') {
          return { status: 403, data: { message: 'Resource not accessible by integration' } }
        }
        return { status: 200, data: {} }
      },
      async (baseUrl) => {
        const res = await runInitWorkflow({
          cwd,
          eggyApp: 'eggysh',
          env: {
            ...process.env,
            GITHUB_TOKEN: TOKEN,
            GITHUB_API_URL: baseUrl,
            GITHUB_GRAPHQL_URL: `${baseUrl}/graphql`
          },
          readGhCliToken: () => null
        })
        const poolWarn = res.warnings.find((w) => w.includes('Dependabot pool setup failed'))
        assert.ok(poolWarn, `Expected pool warning, got: ${JSON.stringify(res.warnings)}`)
        assert.match(poolWarn, /Completed: found pool issue #12/)
        assert.match(poolWarn, /eggy deps init-pool/)
      }
    )
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('stripTrailingSlashes strips trailing slashes in linear time without polynomial backtracking', async () => {
  const { stripTrailingSlashes } = await import('../src/github.js')
  assert.equal(stripTrailingSlashes('release///'), 'release')
  assert.equal(stripTrailingSlashes('///'), '')
  assert.equal(stripTrailingSlashes(''), '')
  assert.equal(stripTrailingSlashes('https://github.com/'), 'https://github.com')
  const started = performance.now()
  assert.equal(stripTrailingSlashes(`a${'/'.repeat(100_000)}`), 'a')
  assert.ok(performance.now() - started < 1000)
})

test('cli#19 hardening: fail-closed pool ruleset without App ID, non-destructive probe restore on 503, ccTLDs, & actions-mode package.yml docs', async () => {
  // 1. Pool ruleset is emitted fail-closed even when eggyAppId is initially absent (custom App slug)
  const rulesWithoutAppId = buildRulesetPayloads({
    mode: 'personal',
    mainBranch: 'main',
    devBranch: 'dev',
    dependabotPoolBranch: 'chore/dependabot'
  })
  const poolNoApp = rulesWithoutAppId.find((r) => r.name === DEPENDABOT_POOL_RULESET_NAME)
  assert.ok(poolNoApp, 'Expected fail-closed pool ruleset even when no App ID is known yet')
  assert.deepEqual(poolNoApp.bypass_actors, [])
  const poolRules = poolNoApp.rules as Array<{ type: string; parameters?: Record<string, unknown> }>
  assert.ok(poolRules.some((r) => r.type === 'update'))

  // 2. Probing preserves existing live bypass actors and restores them if the final write fails (503)
  let currentLiveActors: unknown[] = [
    { actor_id: 77, actor_type: 'Integration', bypass_mode: 'always' }
  ]
  const seenProbeActorIds: number[][] = []
  let failFinalWrite = true
  await withMockGitHub(
    (method, path, _url, body) => {
      if (method === 'GET' && path === '/repos/o/r/rulesets/9') {
        return {
          status: 200,
          data: { id: 9, name: DEPENDABOT_POOL_RULESET_NAME, bypass_actors: currentLiveActors }
        }
      }
      if (method === 'PUT' && path === '/repos/o/r/rulesets/9') {
        const ids = ((body.bypass_actors as Array<{ actor_id: number }>) ?? []).map(
          (a) => a.actor_id
        )
        seenProbeActorIds.push(ids)
        if (ids.includes(88)) {
          return { status: 422, data: { message: 'App 88 not installed' } }
        }
        if (failFinalWrite && ids.length === 2 && ids.includes(77) && ids.includes(99) && seenProbeActorIds.length >= 5) {
          failFinalWrite = false
          return { status: 503, data: { message: 'Service Unavailable' } }
        }
        currentLiveActors = (body.bypass_actors as unknown[]) ?? []
        return { status: 200, data: { id: 9 } }
      }
      return null
    },
    async (baseUrl) => {
      const client = createGitHubClient({ token: TOKEN, apiUrl: baseUrl })
      const ok = await client.updatePoolRulesetAppBypass!('o', 'r', 9, {
        mode: 'personal',
        mainBranch: 'main',
        devBranch: 'dev',
        dependabotPoolBranch: 'chore/dependabot',
        eggyAppId: 77,
        eggyAppIds: [88, 99]
      })
      assert.equal(ok, false)
      // Live actor 77 was never stripped during probing and was restored after 503
      assert.ok(seenProbeActorIds.every((ids) => ids.includes(77)))
      assert.deepEqual(
        (currentLiveActors as Array<{ actor_id: number }>).map((a) => a.actor_id),
        [77]
      )
    }
  )

  // 3. Real multi-label ccTLDs (co.ke, com.pk) resolve to root & stg.<domain>
  const { resolveFourStageCustomDomains } = await import('../src/presets/preset-catalogs-and-state.js')
  assert.equal(resolveFourStageCustomDomains('example.co.ke')?.staging, 'stg.example.co.ke')
  assert.equal(resolveFourStageCustomDomains('example.com.pk')?.staging, 'stg.example.com.pk')
  assert.equal(resolveFourStageCustomDomains('example.co.ae')?.staging, 'stg.example.co.ae')
  assert.equal(resolveFourStageCustomDomains('api.com.ae')?.staging, 'api-stg.com.ae')
  const { deriveRegistrableRootDomain } = await import('../src/presets/preset-catalogs-and-state.js')
  assert.equal(deriveRegistrableRootDomain('example.co.rs'), 'example.co.rs')
  assert.equal(resolveFourStageCustomDomains('example.co.rs')?.staging, 'stg.example.co.rs')
  assert.equal(deriveRegistrableRootDomain('foo.bar.ck'), 'foo.bar.ck')
  assert.equal(deriveRegistrableRootDomain('sub.www.ck'), 'www.ck')
  assert.equal(deriveRegistrableRootDomain('sub.city.kawasaki.jp'), 'city.kawasaki.jp')

  // 4. Bare CLI actions-mode scaffolding documents package.yml for npm publishing
  const { writeCommonScaffoldingFiles } = await import('../src/templates.js')
  const { readFileSync } = await import('node:fs')
  const tmpCli = mkdtempSync(join(tmpdir(), 'eggy-cli-actions-docs-'))
  try {
    writeCommonScaffoldingFiles({
      localPath: tmpCli,
      owner: 'acme',
      repoName: 'my-cli',
      description: 'My CLI',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'cli',
      mode: 'actions'
    })
    const thirdParty = readFileSync(join(tmpCli, 'eggy/THIRD_PARTY_STACK.md'), 'utf8')
    const features = readFileSync(join(tmpCli, 'eggy/FEATURES_SETUP.md'), 'utf8')
    assert.ok(thirdParty.includes('.github/workflows/package.yml'))
    assert.ok(!thirdParty.includes('.github/workflows/release.yml'))
    assert.ok(features.includes('.github/workflows/{ci,codeql,package,release}.yml'))
    assert.ok(features.includes('via `.github/workflows/package.yml`'))
  } finally {
    rmSync(tmpCli, { recursive: true, force: true })
  }
})
