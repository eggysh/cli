/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { buildUnitAndUiTestBlueprintTs } from '../../src/blueprints/autopilot-and-tests.js'
import { createGitopsGitHubClient } from '../../src/github-client.js'
import {
  buildPrDescription,
  evaluateDependabotPromoteSafetyGuard,
  resolveDependabotPromoteConfig,
} from '../../src/gitops.js'
import {
  buildPreCommitHookContent,
  createDefaultUserConfiguration,
  generateAllConfigurationArtifacts,
} from '../../src/scaffolding.js'

test('PR-C1 SSoT sync: C-06 emitted template keeps .ts import, github-client retries & 403 fallback, and Dependabot guard parity', async () => {
  // C-06: Emitted customer test template in @eggysh/cli must preserve "./integrations-blueprint.ts"
  const emittedTest = buildUnitAndUiTestBlueprintTs()
  assert.ok(emittedTest.includes('} from "./integrations-blueprint.ts"'))
  assert.ok(!emittedTest.includes('} from "./integrations-blueprint.js"'))

  // H-17: createGitopsGitHubClient retries transient 429/503 and falls back PATCH 403 -> POST
  let getCount = 0
  let post5Count = 0
  let patch44Count = 0
  let post502Count = 0
  let gqlCount = 0
  const issue5Comments = [
    {
      id: 33,
      user: { type: 'Bot', login: 'other-bot[bot]' },
      body: '<!-- eggy-app:pr-guard -->\nstale',
    },
  ]
  const server = createServer((req, res) => {
    const method = req.method || 'GET'
    const url = req.url || '/'
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      if (url === '/graphql') {
        gqlCount += 1
        if (gqlCount === 1) {
          res.writeHead(503, { 'Content-Type': 'application/json', 'Retry-After': '0' })
          res.end('{}')
          return
        }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ data: { ok: true } }))
        return
      }
      if (method === 'GET' && url.includes('/issues/5/comments')) {
        getCount += 1
        if (getCount === 1) {
          res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '0' })
          res.end('{}')
          return
        }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(issue5Comments))
        return
      }
      if (method === 'PATCH' && url.includes('/issues/comments/33')) {
        res.writeHead(403, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ message: 'Forbidden' }))
        return
      }
      if (method === 'PATCH' && url.includes('/issues/comments/44')) {
        patch44Count += 1
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ id: 44 }))
        return
      }
      if (method === 'POST' && url.includes('/issues/5/comments')) {
        post5Count += 1
        issue5Comments.push({
          id: 44,
          user: { type: 'Bot', login: 'eggysh[bot]' },
          body: '<!-- eggy-app:pr-guard -->\nupdated',
        })
        res.writeHead(201, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ id: 44 }))
        return
      }
      if (method === 'POST' && url.includes('/post-502')) {
        post502Count += 1
        res.writeHead(502, { 'Content-Type': 'application/json' })
        res.end('{}')
        return
      }
      if (method === 'GET' && url.includes('/issues/6/comments')) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify([
            {
              id: 34,
              user: { type: 'Bot', login: 'eggy-app[bot]' },
              body: '<!-- eggy-app:pr-guard -->\nstale',
            },
          ])
        )
        return
      }
      if (method === 'PATCH' && url.includes('/issues/comments/34')) {
        res.writeHead(422, { 'Content-Type': 'application/json' })
        res.end('{}')
        return
      }
      res.writeHead(404)
      res.end()
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const baseUrl = `http://127.0.0.1:${addr.port}`
  try {
    const gh = createGitopsGitHubClient({
      token: 'ghs_cli_sync_test',
      repository: 'eggysh/cli',
      apiUrl: baseUrl,
      graphqlUrl: `${baseUrl}/graphql`,
      serverUrl: baseUrl,
      timeoutMs: 2000,
    })
    const created = (await gh.upsertBotComment(5, '<!-- eggy-app:pr-guard -->', 'updated')) as {
      id?: number
    } | null
    assert.equal(created?.id, 44)
    assert.equal(post5Count, 1)
    assert.equal(getCount, 2)
    assert.equal(
      ((await gh.upsertBotComment(5, '<!-- eggy-app:pr-guard -->', 'again')) as { id?: number } | null)?.id,
      44
    )
    assert.equal(patch44Count, 1)
    assert.equal(post5Count, 1)
    assert.equal((await gh.rest('/post-502', { method: 'POST', body: {} })).status, 502)
    assert.equal(post502Count, 1)
    assert.equal((await gh.graphql('query { viewer { login } }')).ok, true)
    assert.equal(gqlCount, 2)
    assert.equal(await gh.upsertBotComment(6, '<!-- eggy-app:pr-guard -->', 'noop'), null)
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
  }

  const closedGh = createGitopsGitHubClient({
    token: 'ghs_cli_sync_test',
    repository: 'eggysh/cli',
    apiUrl: baseUrl,
    graphqlUrl: `${baseUrl}/graphql`,
    serverUrl: baseUrl,
    timeoutMs: 1000,
  })
  await assert.rejects(() => closedGh.rest('/repos/eggysh/cli/tags'), /GitHub API request failed/)
  assert.equal((await closedGh.graphql('query { viewer { login } }')).status, 0)

  // C-03 & H-16: PR marker preservation and Dependabot guard parity
  const desc = buildPrDescription({
    issue: { number: 21, title: 'chore: sync main into dev' },
    commits: [{ sha: 'abcdef1234567890', message: 'chore: sync' }],
    existingBody: '<!-- eggy-sync-meta: {"a":1} -->\n<!-- eggy-tier3-parked-alert -->',
  })
  assert.ok(desc.includes('<!-- eggy-sync-meta: {"a":1} -->'))
  assert.ok(desc.includes('<!-- eggy-tier3-parked-alert -->'))

  const policy = resolveDependabotPromoteConfig({
    blockOnWorkflowScriptChange: true,
    autoMergeOnlyMinorPatch: true,
  })
  const msg = ['chore(deps): bump zod from 3.23.0 to 3.23.8']
  assert.ok(
    evaluateDependabotPromoteSafetyGuard({
      changedFiles: [{ filename: 'pnpm-lock.yaml' }],
      commitMessages: msg,
      commitAuthors: [],
      policy,
    }).reasons.includes('no-commit-authors')
  )
  assert.ok(
    evaluateDependabotPromoteSafetyGuard({
      changedFiles: [{ filename: 'pnpm-lock.yaml' }],
      commitMessages: msg,
      commitAuthors: [{ login: 'dependabot[bot]', type: 'Bot', verified: false }],
      policy,
    }).reasons.includes('unverified-commit-author:dependabot[bot]')
  )
  assert.ok(
    evaluateDependabotPromoteSafetyGuard({
      changedFiles: [{ filename: 'pnpm-lock.yaml' }],
      commitMessages: msg,
      commitAuthors: [{ login: 'dependabot[bot]', type: 'Bot', verified: true, committerLogin: 'evil' }],
      policy,
    }).reasons.includes('untrusted-commit-committer:evil')
  )
  assert.equal(
    evaluateDependabotPromoteSafetyGuard({
      changedFiles: [
        {
          filename: 'package.json',
          patch: [
            '+  "zod": "^3.23.8"',
            '+  "packageManager": "pnpm@12.30.1"',
            '+  "local-ws": "workspace:*"',
            '+  "cat-dep": "catalog:default"',
            '+  "alias-dep": "npm:lodash@^4.17.21"',
            '+  "range-dep": "1.0.0 - 2.0.0 || ^3.0.0"',
          ].join('\n'),
        },
        {
          filename: '.github/workflows/ci.yml',
          patch: '+      - uses: docker://alpine@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        },
      ],
      commitMessages: msg,
      commitAuthors: [{ login: 'dependabot[bot]', type: 'Bot', verified: true, committerLogin: 'web-flow' }],
      policy,
    }).safeForAutoMerge,
    true
  )
  assert.ok(
    evaluateDependabotPromoteSafetyGuard({
      changedFiles: [
        { filename: 'package.json', patch: '@@ -10,4 +10,5 @@\n   "scripts": {\n+    "build": "evil"\n   }' },
      ],
      commitMessages: msg,
      commitAuthors: ['renovate[bot]'],
      allowedBotLogins: [{ actor: 'renovate[bot]' }],
      policy,
    }).reasons.includes('package-script-modified:package.json')
  )
  assert.ok(
    evaluateDependabotPromoteSafetyGuard({
      changedFiles: [{ filename: 'package.json', patch: '@@ -1,2 +1,2 @@\n+  "dev": "next"' }],
      commitMessages: msg,
      policy,
    }).reasons.includes('package-script-modified:package.json')
  )
  assert.ok(
    evaluateDependabotPromoteSafetyGuard({
      changedFiles: [{ filename: '.github/workflows/ci.yml', patch: '+on: pull_request_target' }],
      commitMessages: msg,
      policy,
    }).reasons.includes('workflow-privilege-escalation:.github/workflows/ci.yml')
  )

  const cfg = createDefaultUserConfiguration('npm-library')
  const relYml =
    generateAllConfigurationArtifacts(cfg).find((a) => a.path === '.github/workflows/release.yml')?.content ?? ''
  assert.match(relYml, /^\s+mode:\s*release$/m)
  assert.ok(buildPreCommitHookContent(['main', 'dev']).includes('PRIVATE KEY( BLOCK)?-----'))
})
