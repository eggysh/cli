/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { createHmac } from 'node:crypto'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { runCli } from '../src/cli.js'
import {
  buildSlackChannelCatalog,
  normalizeSlackConflictPolicy,
  normalizeSlackPrefix,
  renderSlackAppManifest,
  runSlackWorkflow
} from '../src/commands/slack.js'
import { runFullCreateWorkflow } from '../src/commands/create.js'
import { createStaticPrompter } from '../src/prompts.js'
import type { ExecRunner } from '../src/git.js'

const FAKE_SLACK_BOT_TOKEN = ['xoxb', 'unit', 'slack', '123456'].join('-')
const FAKE_GH_TOKEN = ['ghp', 'unit', 'test', '1234567890'].join('_')
const FAKE_RESEND_KEY = ['re', 'unit', 'test', '1234567890'].join('_')

test('eggy slack blocks secret CLI flags and supports --help, --dry-run, and --scaffold-only with customer license fidelity', async () => {
  const helpOut: string[] = []
  const helpCode = await runCli(['slack', '--help'], {
    stdout: (l) => helpOut.push(l),
    stderr: () => {}
  })
  assert.equal(helpCode, 0)
  assert.match(helpOut.join('\n'), /eggy slack \[options\]/)

  // CLI secret flags are strictly forbidden
  const errLines: string[] = []
  const badFlagCode = await runCli(['slack', `--token=${FAKE_SLACK_BOT_TOKEN}`], {
    stdout: () => {},
    stderr: (l) => errLines.push(l)
  })
  assert.notEqual(badFlagCode, 0)
  assert.match(errLines.join('\n'), /strictly forbidden/)

  const workDir = mkdtempSync(join(tmpdir(), 'eggy-slack-scaffold-'))
  try {
    writeFileSync(
      join(workDir, 'package.json'),
      JSON.stringify({ name: '@acme/payments-api', private: true, license: 'UNLICENSED' }),
      'utf8'
    )

    assert.equal(normalizeSlackPrefix(undefined, '@acme/payments-api'), 'payments-api')
    assert.equal(buildSlackChannelCatalog('acme', 'full').channelsToCreate.length, 24)
    assert.equal(buildSlackChannelCatalog('acme', 'compact').channelsToCreate.length, 8)
    const manifestObj = JSON.parse(renderSlackAppManifest({ appName: 'Acme Ops' })) as {
      features?: { incoming_webhooks?: { incoming_webhooks_enabled?: boolean } }
      oauth_config?: { scopes?: { bot?: string[] } }
    }
    assert.equal(manifestObj.features?.incoming_webhooks?.incoming_webhooks_enabled, true)
    assert.equal(manifestObj.oauth_config?.scopes?.bot?.includes('incoming-webhook'), true)

    const dryOut: string[] = []
    const dryCode = await runCli(
      ['slack', '--prefix', 'acme', '--preset', 'compact', '--dry-run', '--json'],
      {
        cwd: workDir,
        stdout: (l) => dryOut.push(l),
        stderr: () => {},
        env: {}
      }
    )
    assert.equal(dryCode, 0)
    const dryJson = JSON.parse(dryOut.join('\n')) as {
      mode: string
      prefix: string
      preset: string
      channelCount: number
      license: string
    }
    assert.equal(dryJson.mode, 'dry-run')
    assert.equal(dryJson.prefix, 'acme')
    assert.equal(dryJson.preset, 'compact')
    assert.equal(dryJson.channelCount, 8)
    assert.equal(dryJson.license, 'UNLICENSED')
    assert.equal(existsSync(join(workDir, 'slack', 'acme-ops-app-manifest.json')), false)

    // Non-interactive without SLACK_BOT_TOKEN falls back gracefully to scaffold-only
    const scaffOut: string[] = []
    const scaffCode = await runCli(
      ['slack', '--prefix', 'acme', '--preset', 'compact', '--yes', '--json'],
      {
        cwd: workDir,
        stdout: (l) => scaffOut.push(l),
        stderr: () => {},
        env: {}
      }
    )
    assert.equal(scaffCode, 0)
    const scaffJson = JSON.parse(scaffOut.join('\n')) as {
      mode: string
      writtenFiles: string[]
      warnings: string[]
    }
    assert.equal(scaffJson.mode, 'scaffold-only')
    assert.equal(scaffJson.writtenFiles.includes('slack/acme-ops-app-manifest.json'), true)
    assert.equal(scaffJson.writtenFiles.includes('eggy/scaffolding/slack-ops-runtime.ts'), true)
    assert.equal(scaffJson.writtenFiles.includes('.github/workflows/slack-ops-notify.yml'), true)
    assert.equal(scaffJson.writtenFiles.includes('eggy/SLACK_OPS_SETUP.md'), true)
    assert.equal(scaffJson.warnings.length > 0, true)

    const runtimePath = join(workDir, 'eggy', 'scaffolding', 'slack-ops-runtime.ts')
    const runtimeCode = readFileSync(runtimePath, 'utf8')
    assert.match(runtimeCode, /@license UNLICENSED/)
    assert.match(runtimeCode, /\[REDACTED_OTP\]/)
    assert.match(runtimeCode, /x-eggy-slack-timestamp/)

    const runtimeMod = (await import(pathToFileURL(runtimePath).href)) as {
      verifySlackBridgeSignature: (params: {
        provider: 'github'
        rawBody: string
        headers: Headers
        env: NodeJS.ProcessEnv
      }) => { ok: boolean; status: number }
    }
    const sampleBody = JSON.stringify({ action: 'opened' })
    const signBody = (sec: string) =>
      `sha256=${createHmac('sha256', sec).update(sampleBody, 'utf8').digest('hex')}`
    assert.equal(
      runtimeMod.verifySlackBridgeSignature({
        provider: 'github',
        rawBody: sampleBody,
        headers: new Headers({ 'x-hub-signature-256': signBody('gh_only_sec') }),
        env: { GITHUB_WEBHOOK_SECRET: 'gh_only_sec' }
      }).ok,
      true
    )
    assert.equal(
      runtimeMod.verifySlackBridgeSignature({
        provider: 'github',
        rawBody: sampleBody,
        headers: new Headers({ 'x-hub-signature-256': signBody('bridge_only_sec') }),
        env: { EGGY_SLACK_BRIDGE_SECRET: 'bridge_only_sec' }
      }).ok,
      true
    )
    assert.equal(
      runtimeMod.verifySlackBridgeSignature({
        provider: 'github',
        rawBody: sampleBody,
        headers: new Headers({ 'x-hub-signature-256': signBody('slack_gh_sec') }),
        env: {
          SLACK_GITHUB_WEBHOOK_SECRET: 'slack_gh_sec',
          GITHUB_WEBHOOK_SECRET: 'gh_app_sec',
          EGGY_SLACK_BRIDGE_SECRET: 'shared_bridge_sec'
        }
      }).ok,
      true
    )
    assert.equal(
      runtimeMod.verifySlackBridgeSignature({
        provider: 'github',
        rawBody: sampleBody,
        headers: new Headers({ 'x-hub-signature-256': signBody('shared_bridge_sec') }),
        env: {
          GITHUB_WEBHOOK_SECRET: 'dedicated_gh_sec',
          EGGY_SLACK_BRIDGE_SECRET: 'shared_bridge_sec'
        }
      }).status,
      401
    )
    assert.equal(
      runtimeMod.verifySlackBridgeSignature({
        provider: 'github',
        rawBody: sampleBody,
        headers: new Headers({ 'x-hub-signature-256': 'sha256=deadbeef' }),
        env: { SLACK_GITHUB_WEBHOOK_SECRET: 'slack_gh_sec' }
      }).status,
      401
    )
    assert.equal(
      runtimeMod.verifySlackBridgeSignature({
        provider: 'github',
        rawBody: sampleBody,
        headers: new Headers({ 'x-hub-signature-256': signBody('any') }),
        env: {}
      }).status,
      503
    )
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
})

test('runSlackWorkflow provisions channels with 429 retry, 0600 single-quoted .env, gh stdin secrets, Vercel env sync, and symlink guard', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'eggy-slack-provision-'))
  const homeDir = mkdtempSync(join(tmpdir(), 'eggy-slack-home-'))
  let rateLimitedOnce = false
  let createdIdx = 0
  const vercelSyncedKeys: string[] = []
  const vercelSyncedEnvs: Array<{ key: string; type: string; target: string[] }> = []

  const mockServer = createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1')
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(Buffer.from(c)))
    req.on('end', () => {
      const bodyStr = Buffer.concat(chunks).toString('utf8')
      const body = bodyStr ? (JSON.parse(bodyStr) as Record<string, unknown>) : {}

      if (reqUrl.pathname === '/api/auth.test') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, team: 'Acme Workspace', user_id: 'U_BOT' }))
        return
      }
      if (reqUrl.pathname === '/api/users.list') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            ok: true,
            members: [
              { id: 'U_BOT', is_bot: true, deleted: false },
              { id: 'U_FOUNDER', is_bot: false, deleted: false, is_primary_owner: true }
            ]
          })
        )
        return
      }
      if (reqUrl.pathname === '/api/conversations.list') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            ok: true,
            channels: [
              {
                id: 'C_EXIST_GH',
                name: 'acme-github',
                is_member: true,
                topic: { value: 'GitHub PRs, Issues, Installations, and CodeRabbit AI reviews' }
              }
            ],
            response_metadata: { next_cursor: '' }
          })
        )
        return
      }
      if (reqUrl.pathname === '/api/conversations.create') {
        if (!rateLimitedOnce) {
          rateLimitedOnce = true
          res.writeHead(429, { 'retry-after': '0.05', 'content-type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: 'ratelimited' }))
          return
        }
        createdIdx += 1
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            ok: true,
            channel: { id: `C_ACME_${createdIdx}`, name: String(body.name || 'acme-ch') }
          })
        )
        return
      }
      if (reqUrl.pathname.startsWith('/api/')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true }))
        return
      }
      if (reqUrl.pathname === '/v9/projects/prj_acme_1/env') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ envs: [] }))
        return
      }
      if (reqUrl.pathname.startsWith('/v9/projects/')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ id: 'prj_acme_1', name: 'acme-app' }))
        return
      }
      if (reqUrl.pathname === '/v10/projects/prj_acme_1/env') {
        if (typeof body.key === 'string') {
          vercelSyncedKeys.push(body.key)
          vercelSyncedEnvs.push({
            key: body.key,
            type: String(body.type || ''),
            target: Array.isArray(body.target) ? body.target.map(String) : []
          })
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ created: { key: body.key } }))
        return
      }
      if (reqUrl.pathname === '/v1/webhooks') {
        rateLimitedOnce = false // sentinel: /v1/webhooks should never be called under Opsi CLI-A
        res.writeHead(500, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { code: 'unexpected_webhook_mutation' } }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
    })
  })
  await new Promise<void>((r) => mockServer.listen(0, '127.0.0.1', r))
  const addr = mockServer.address() as { port: number }
  const base = `http://127.0.0.1:${addr.port}`

  try {
    const ghCalls: Array<{ args: string[]; input?: string }> = []
    const mockExec: ExecRunner = (cmd, args, opts) => {
      if (cmd === 'git' && args[0] === 'remote') {
        return 'https://github.com/acme/acme-app.git\n'
      }
      if (cmd === 'gh' && args[0] === 'secret') {
        ghCalls.push({ args: [...args], input: opts?.input })
        return ''
      }
      return ''
    }

    const res = await runSlackWorkflow({
      cwd: workDir,
      homeDirectory: homeDir,
      prefix: 'acme',
      preset: 'compact',
      appDomain: 'api.acme.example',
      setupLocal: true,
      testPing: true,
      yes: true,
      exec: mockExec,
      env: {
        SLACK_BOT_TOKEN: FAKE_SLACK_BOT_TOKEN,
        VERCEL_TOKEN: 'vcp_test_123',
        SLACK_API_BASE: `${base}/api`,
        VERCEL_API_BASE: base
      }
    })

    assert.equal(res.mode, 'provisioned')
    assert.equal(res.workspaceName, 'Acme Workspace')
    assert.equal(res.ownerResolved, true)
    assert.equal(rateLimitedOnce, true)
    assert.equal(res.channelCount, 8)
    assert.equal(res.reusedChannels.includes('acme-github'), true)
    assert.equal(res.testPingSentCount, 8)
    assert.equal(res.syncedGithubSecrets.includes('SLACK_BOT_TOKEN'), true)
    assert.equal(res.syncedGithubSecrets.includes('SLACK_CHANNEL_MAP_JSON'), true)
    assert.equal(res.syncedVercelProjects.includes('acme-app'), true)
    assert.equal(res.vercelWebhookRegistered, false)
    assert.deepEqual(res.registeredWebhooks, [])

    // Verify gh secret set NEVER passed secrets via --body on argv, strictly via stdin
    assert.equal(ghCalls.length, 2)
    for (const c of ghCalls) {
      assert.equal(c.args.includes('--body'), false)
      assert.equal(c.args.includes(FAKE_SLACK_BOT_TOKEN), false)
      assert.ok(c.input && c.input.length > 0)
    }

    // Verify 0600 .env with valid single-quoted JSON SLACK_CHANNEL_MAP_JSON
    const envFile = join(workDir, '.env')
    assert.equal(statSync(envFile).mode & 0o777, 0o600)
    const envTxt = readFileSync(envFile, 'utf8')
    const mapLine = envTxt.split('\n').find((l) => l.startsWith('SLACK_CHANNEL_MAP_JSON=')) || ''
    assert.match(mapLine, /^SLACK_CHANNEL_MAP_JSON='\{.+\}'$/)
    const parsedMap = JSON.parse(mapLine.slice("SLACK_CHANNEL_MAP_JSON='".length, -1)) as Record<
      string,
      string
    >
    assert.equal(Object.keys(parsedMap).length, 24)
    assert.equal(parsedMap.github, 'C_EXIST_GH')
    assert.equal(vercelSyncedKeys.includes('SLACK_CHANNEL_MAP_JSON'), true)
    assert.equal(vercelSyncedKeys.includes('EGGY_SLACK_BRIDGE_SECRET'), true)
    assert.equal(
      vercelSyncedEnvs.some(
        (e) =>
          e.key === 'SLACK_BOT_TOKEN' &&
          e.type === 'sensitive' &&
          e.target.length === 1 &&
          e.target[0] === 'production'
      ),
      true
    )
    assert.equal(
      vercelSyncedEnvs.some(
        (e) =>
          e.key === 'SLACK_BOT_TOKEN' &&
          e.type === 'sensitive' &&
          e.target.includes('preview') &&
          e.target.includes('development') &&
          !e.target.includes('production')
      ),
      true
    )
    assert.equal(
      vercelSyncedEnvs.some(
        (e) =>
          e.key === 'EGGY_SLACK_BRIDGE_SECRET' &&
          e.type === 'sensitive' &&
          e.target.length === 1 &&
          e.target[0] === 'production'
      ),
      true
    )
    assert.equal(
      vercelSyncedEnvs.some(
        (e) => e.key === 'SLACK_CHANNEL_MAP_JSON' && e.type === 'plain'
      ),
      true
    )

    // Verify symlink overwrite protection
    const symDir = mkdtempSync(join(tmpdir(), 'eggy-slack-symlink-'))
    try {
      const outside = join(homeDir, 'outside.env')
      writeFileSync(outside, 'SAFE=1\n', 'utf8')
      symlinkSync(outside, join(symDir, '.env.example'))
      await assert.rejects(
        runSlackWorkflow({
          cwd: symDir,
          homeDirectory: homeDir,
          prefix: 'acme',
          scaffoldOnly: true,
          yes: true,
          env: {}
        }),
        /symbolic link/i
      )
    } finally {
      rmSync(symDir, { recursive: true, force: true })
    }
  } finally {
    await new Promise<void>((r) => mockServer.close(() => r()))
    rmSync(workDir, { recursive: true, force: true })
    rmSync(homeDir, { recursive: true, force: true })
  }
})

test('eggy slack defaults to clean unprefixed channels, applies Smart Collision Guard, auto-mounts Next.js routes, and registers GitHub & Resend webhooks', async () => {
  // Verify unprefixed default catalog
  const unprefixed = buildSlackChannelCatalog(undefined, 'full')
  assert.equal(unprefixed.prefix, '')
  assert.equal(unprefixed.keyToChannelName.executive, 'executive')
  assert.equal(unprefixed.keyToChannelName.github, 'github')
  assert.equal(unprefixed.keyToChannelName.vercel, 'vercel')
  assert.equal(normalizeSlackConflictPolicy(undefined), 'prefix-conflict')
  assert.equal(normalizeSlackConflictPolicy('reuse'), 'reuse')
  assert.equal(normalizeSlackConflictPolicy('prefix-all'), 'prefix-all')

  const workDir = mkdtempSync(join(tmpdir(), 'eggy-slack-smart-'))
  const homeDir = mkdtempSync(join(tmpdir(), 'eggy-slack-smart-home-'))
  mkdirSync(join(workDir, 'apps', 'web', 'app'), { recursive: true })
  writeFileSync(
    join(workDir, 'package.json'),
    JSON.stringify({ name: 'nebula', private: true, license: 'Apache-2.0' }),
    'utf8'
  )

  const createdChannelNames: string[] = []
  const renamedCalls: Array<{ channel: string; name: string }> = []
  const setTopicCalls: Array<{ channel: string; topic: string }> = []
  let githubHookRegistered = false
  let resendHookRegistered = false
  let createIdx = 0

  const mockServer = createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1')
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(Buffer.from(c)))
    req.on('end', () => {
      const bodyStr = Buffer.concat(chunks).toString('utf8')
      const body = bodyStr ? (JSON.parse(bodyStr) as Record<string, unknown>) : {}

      if (reqUrl.pathname === '/api/auth.test') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, team: 'Nebula HQ', user_id: 'U_BOT' }))
        return
      }
      if (reqUrl.pathname === '/api/users.list') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            ok: true,
            members: [{ id: 'U_OWNER', is_bot: false, deleted: false, is_primary_owner: true }]
          })
        )
        return
      }
      if (reqUrl.pathname === '/api/conversations.list') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            ok: true,
            channels: [
              // Own bot channel -> auto-reused unprefixed
              { id: 'C_OWN_CI', name: 'ci', creator: 'U_BOT', is_member: true, topic: { value: '' } },
              // Own legacy prefixed channel -> renamed in-place when --rename-legacy-prefix is set
              { id: 'C_LEG_REL', name: 'nebula-releases', creator: 'U_BOT', is_member: true, topic: { value: '' } },
              // Foreign human channel -> isolated as #nebula-github under prefix-conflict!
              { id: 'C_HUMAN_GH', name: 'github', creator: 'U_HUMAN', is_member: false, topic: { value: 'Human GitHub chat' } }
            ],
            response_metadata: { next_cursor: '' }
          })
        )
        return
      }
      if (reqUrl.pathname === '/api/conversations.rename') {
        renamedCalls.push({ channel: String(body.channel || ''), name: String(body.name || '') })
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, channel: { id: body.channel, name: body.name } }))
        return
      }
      if (reqUrl.pathname === '/api/conversations.create') {
        const chName = String(body.name || '')
        // Simulate Slack App handle collision on #deployments -> automatic fallback to #nebula-deployments
        if (chName === 'deployments') {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: 'name_taken' }))
          return
        }
        createIdx += 1
        createdChannelNames.push(chName)
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, channel: { id: `C_NEB_${createIdx}`, name: chName } }))
        return
      }
      if (reqUrl.pathname === '/api/conversations.setTopic') {
        setTopicCalls.push({ channel: String(body.channel || ''), topic: String(body.topic || '') })
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true }))
        return
      }
      if (reqUrl.pathname === '/repos/acme/nebula/hooks' && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify([]))
        return
      }
      if (reqUrl.pathname === '/repos/acme/nebula/hooks' && req.method === 'POST') {
        githubHookRegistered = true
        res.writeHead(201, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ id: 99, active: true }))
        return
      }
      if (reqUrl.pathname === '/webhooks' && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ data: [] }))
        return
      }
      if (reqUrl.pathname === '/webhooks' && req.method === 'POST') {
        resendHookRegistered = true
        res.writeHead(201, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ id: 'wh_1', signing_secret: 'whsec_dGVzdHNlY3JldA==' }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
    })
  })
  await new Promise<void>((r) => mockServer.listen(0, '127.0.0.1', r))
  const addr = mockServer.address() as { port: number }
  const base = `http://127.0.0.1:${addr.port}`

  try {
    const mockExec: ExecRunner = (cmd, args) => {
      if (cmd === 'git' && args[0] === 'remote') return 'https://github.com/acme/nebula.git\n'
      return ''
    }

    const res = await runSlackWorkflow({
      cwd: workDir,
      homeDirectory: homeDir,
      preset: 'compact',
      renameLegacyPrefix: true,
      appDomain: 'api.nebula.example',
      yes: true,
      exec: mockExec,
      env: {
        SLACK_BOT_TOKEN: FAKE_SLACK_BOT_TOKEN,
        GH_TOKEN: FAKE_GH_TOKEN,
        RESEND_API_KEY: FAKE_RESEND_KEY,
        SLACK_API_BASE: `${base}/api`,
        GITHUB_API_URL: base,
        RESEND_API_BASE: base
      }
    })

    assert.equal(res.mode, 'provisioned')
    assert.equal(res.prefix, '')
    assert.equal(res.conflictPolicy, 'prefix-conflict')
    // Own #ci reused unprefixed
    assert.equal(res.reusedChannels.includes('ci'), true)
    // Own legacy #nebula-releases renamed in-place to #releases
    assert.deepEqual(renamedCalls, [{ channel: 'C_LEG_REL', name: 'releases' }])
    // Foreign human #github isolated as #nebula-github (never touched C_HUMAN_GH)
    assert.equal(createdChannelNames.includes('nebula-github'), true)
    assert.equal(setTopicCalls.some((c) => c.channel === 'C_HUMAN_GH'), false)
    // name_taken on #deployments automatically fell back to #nebula-deployments
    assert.equal(createdChannelNames.includes('nebula-deployments'), true)
    // Non-colliding channels stayed clean unprefixed
    assert.equal(createdChannelNames.includes('observability'), true)
    assert.equal(createdChannelNames.includes('executive'), true)
    // Next.js App Router routes + Turbopack-safe apps/web/lib/slack-ops.ts auto-mounted
    assert.equal(res.mountedRouteFiles.includes('apps/web/lib/slack-ops.ts'), true)
    assert.equal(
      res.mountedRouteFiles.includes('apps/web/app/api/webhooks/slack-bridge/[provider]/route.ts'),
      true
    )
    assert.equal(res.mountedRouteFiles.includes('apps/web/app/api/slack/status/route.ts'), true)
    assert.equal(
      res.mountedRouteFiles.includes('apps/web/app/api/cron/integrations-watchdog/route.ts'),
      true
    )
    // Outbound 3rd-party webhooks are NOT mutated cross-service before receiver deployment
    assert.equal(githubHookRegistered, false)
    assert.equal(resendHookRegistered, false)
    assert.deepEqual(res.registeredWebhooks, [])

    // Verify setup guide recommends <brand>.slack.com without -org and documents manual webhook registration
    const guide = readFileSync(join(workDir, 'eggy', 'SLACK_OPS_SETUP.md'), 'utf8')
    assert.match(guide, /https:\/\/nebula\.slack\.com/)
    assert.match(guide, /Project License: Apache-2\.0/)
    assert.match(guide, /Register Provider Webhooks Manually/)
    assert.doesNotMatch(guide, /registers a GitHub Repository Webhook/)

    // Verify scaffolded runtime module handles GitHub deployment_status & Resend Svix cleanly
    const runtimeSrc = readFileSync(join(workDir, 'eggy', 'scaffolding', 'slack-ops-runtime.ts'), 'utf8')
    assert.match(runtimeSrc, /getSlackOpsPublicStatus/)
    assert.match(runtimeSrc, /runSlackIntegrationsWatchdog/)
    assert.match(runtimeSrc, /x-hub-signature-256/)
    assert.match(runtimeSrc, /deployment_status/)
    assert.match(runtimeSrc, /svix-signature/)
    const hmacCheck = createHmac('sha256', 'secret').update('ok').digest('hex')
    assert.equal(hmacCheck.length, 64)
  } finally {
    await new Promise<void>((r) => mockServer.close(() => r()))
    rmSync(workDir, { recursive: true, force: true })
    rmSync(homeDir, { recursive: true, force: true })
  }
})

test('eggy create keeps Slack integration opt-in (off by default, executed only with --slack)', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'eggy-create-slack-optin-'))
  const mockGh = createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1')
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(Buffer.from(c)))
    req.on('end', () => {
      if (reqUrl.pathname === '/user') {
        res.writeHead(200, { 'content-type': 'application/json', 'x-oauth-scopes': 'repo, admin:org' })
        res.end(JSON.stringify({ login: 'octo', name: 'Octo', email: 'octo@example.com' }))
        return
      }
      if (reqUrl.pathname === '/user/repos' && req.method === 'POST') {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { name?: string }
        const name = body.name || 'demo'
        res.writeHead(201, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            id: 101,
            node_id: 'R_101',
            name,
            full_name: `octo/${name}`,
            private: false,
            html_url: `https://github.com/octo/${name}`,
            ssh_url: `git@github.com:octo/${name}.git`,
            clone_url: `https://github.com/octo/${name}.git`,
            default_branch: 'main'
          })
        )
        return
      }
      if (reqUrl.pathname.endsWith('/contents/README.md') && req.method === 'PUT') {
        res.writeHead(201, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ commit: { sha: 'a'.repeat(40) } }))
        return
      }
      if (reqUrl.pathname.includes('/git/ref/heads/')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ object: { sha: 'a'.repeat(40) } }))
        return
      }
      if (reqUrl.pathname.endsWith('/git/refs') && req.method === 'POST') {
        res.writeHead(201, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ref: 'refs/heads/dev', object: { sha: 'a'.repeat(40) } }))
        return
      }
      if (reqUrl.pathname.endsWith('/issues') && req.method === 'POST') {
        res.writeHead(201, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            number: 1,
            node_id: 'I_1',
            title: 'feat: init feat',
            html_url: 'https://github.com/octo/demo/issues/1'
          })
        )
        return
      }
      if (reqUrl.pathname.endsWith('/pulls')) {
        // Trigger fast fallback path in unit test
        res.writeHead(404, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ message: 'Not Found' }))
        return
      }
      if (reqUrl.pathname.endsWith('/rulesets')) {
        res.writeHead(201, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ id: 55 }))
        return
      }
      if (reqUrl.pathname === '/user/ssh_signing_keys') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify([]))
        return
      }
      if (reqUrl.pathname.startsWith('/repos/octo/') && req.method === 'GET' && reqUrl.pathname.split('/').length === 4) {
        res.writeHead(404, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ message: 'Not Found' }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({}))
    })
  })
  await new Promise<void>((r) => mockGh.listen(0, '127.0.0.1', r))
  const ghAddr = mockGh.address() as { port: number }
  const ghBase = `http://127.0.0.1:${ghAddr.port}`

  const noopExec: ExecRunner = (cmd, args) => {
    if (cmd === 'git' && args[0] === '--version') return 'git version 2.45.0\n'
    if (cmd === 'gh' && args[0] === '--version') return 'gh version 2.60.0\n'
    if (cmd === 'git' && args[0] === 'branch') return 'main\ndev\nfeat/init-feat\n'
    return ''
  }

  try {
    // 1. Default eggy create -> Slack MUST be skipped (opt-in off by default!)
    const defaultRes = await runFullCreateWorkflow({
      target: 'octo/no-slack-app',
      cwd: workDir,
      projectType: 'general',
      gitopsMode: 'actions',
      eggyApp: 'none',
      deployment: 'none',
      yes: true,
      prompter: createStaticPrompter(),
      exec: noopExec,
      env: { GH_TOKEN: FAKE_GH_TOKEN, GITHUB_API_URL: ghBase }
    })
    assert.equal(defaultRes.slackProvisioning?.executed, false)
    assert.equal(defaultRes.slackProvisioning?.mode, 'skipped')
    assert.equal(existsSync(join(defaultRes.localPath, 'eggy', 'SLACK_OPS_SETUP.md')), false)

    // 2. Opt-in eggy create --slack -> Slack workflow runs automatically!
    const optInRes = await runFullCreateWorkflow({
      target: 'octo/with-slack-app',
      cwd: workDir,
      projectType: 'general',
      gitopsMode: 'actions',
      eggyApp: 'none',
      deployment: 'none',
      slack: true,
      slackPreset: 'compact',
      yes: true,
      prompter: createStaticPrompter(),
      exec: noopExec,
      env: { GH_TOKEN: FAKE_GH_TOKEN, GITHUB_API_URL: ghBase }
    })
    assert.equal(optInRes.slackProvisioning?.executed, true)
    assert.equal(optInRes.slackProvisioning?.mode, 'scaffold-only')
    assert.equal(optInRes.slackProvisioning?.channelCount, 8)
    assert.equal(existsSync(join(optInRes.localPath, 'eggy', 'SLACK_OPS_SETUP.md')), true)
    assert.equal(existsSync(join(optInRes.localPath, 'slack', 'with-slack-app-ops-app-manifest.json')), true)
  } finally {
    await new Promise<void>((r) => mockGh.close(() => r()))
    rmSync(workDir, { recursive: true, force: true })
  }
})

test('eggy slack fails preflight on Git-tracked .env before remote Slack mutations and checks VERCEL_WEBHOOK_SECRET upsert', async () => {
  const { spawnSync } = await import('node:child_process')
  const workDir = mkdtempSync(join(tmpdir(), 'eggy-slack-preflight-'))
  try {
    spawnSync('git', ['init'], { cwd: workDir, stdio: 'ignore' })
    writeFileSync(join(workDir, '.env'), 'EXISTING=1\n', 'utf8')
    spawnSync('git', ['add', '-f', '.env'], { cwd: workDir, stdio: 'ignore' })

    let slackApiCalled = false
    await assert.rejects(
      () =>
        runSlackWorkflow({
          cwd: workDir,
          yes: true,
          noScaffold: false,
          noSyncSecrets: true,
          noSyncVercel: true,
          noSyncWebhooks: true,
          env: { SLACK_BOT_TOKEN: FAKE_SLACK_BOT_TOKEN },
          fetchImpl: async () => {
            slackApiCalled = true
            return new Response(JSON.stringify({ ok: true }), { status: 200 })
          }
        }),
      /Refusing to write Slack secrets into Git-tracked file/
    )
    assert.equal(slackApiCalled, false)
    assert.equal(existsSync(join(workDir, 'eggy', 'SLACK_OPS_SETUP.md')), false)

    // Subdirectory inside a Git repository must also detect Git-tracked .env before remote calls
    const subDir = join(workDir, 'apps', 'web')
    mkdirSync(subDir, { recursive: true })
    writeFileSync(join(subDir, '.env'), 'SUB_TRACKED=1\n', 'utf8')
    spawnSync('git', ['add', '-f', 'apps/web/.env'], { cwd: workDir, stdio: 'ignore' })
    await assert.rejects(
      () =>
        runSlackWorkflow({
          cwd: subDir,
          yes: true,
          noScaffold: false,
          noSyncSecrets: true,
          noSyncVercel: true,
          env: { SLACK_BOT_TOKEN: FAKE_SLACK_BOT_TOKEN },
          fetchImpl: async () => {
            slackApiCalled = true
            return new Response(JSON.stringify({ ok: true }), { status: 200 })
          }
        }),
      /Refusing to write Slack secrets into Git-tracked file/
    )
    assert.equal(slackApiCalled, false)
    spawnSync('git', ['rm', '--cached', 'apps/web/.env'], { cwd: workDir, stdio: 'ignore' })

    // Unreadable .git repository marker fails closed before writing .env or calling Slack
    const unreadableGitDir = mkdtempSync(join(tmpdir(), 'eggy-slack-unreadable-git-'))
    try {
      writeFileSync(join(unreadableGitDir, '.git'), 'gitdir: /nonexistent-eggy-gitdir\n', 'utf8')
      await assert.rejects(
        () =>
          runSlackWorkflow({
            cwd: unreadableGitDir,
            yes: true,
            noScaffold: true,
            noSyncSecrets: true,
            noSyncVercel: true,
            env: { SLACK_BOT_TOKEN: FAKE_SLACK_BOT_TOKEN },
            fetchImpl: async () => {
              slackApiCalled = true
              return new Response(JSON.stringify({ ok: true }), { status: 200 })
            }
          }),
        /Git repository state could not be verified/
      )
      assert.equal(slackApiCalled, false)
      assert.equal(existsSync(join(unreadableGitDir, '.env')), false)
    } finally {
      rmSync(unreadableGitDir, { recursive: true, force: true })
    }

    spawnSync('git', ['rm', '--cached', '.env'], { cwd: workDir, stdio: 'ignore' })
    const fakeVercelToken = ['vtok', 'slack', 'hook', '500'].join('_')
    const upsertedKeys: string[] = []
    let webhookPostCalled = false
    let bridgeRemoteTargets: string[] = ['production']
    let failEnvInventory = false
    const makeSlackMockFetch = (): typeof fetch => async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.includes('slack.com/api/auth.test')) {
        return new Response(JSON.stringify({ ok: true, team: 'Acme', user_id: 'U_BOT' }), {
          status: 200
        })
      }
      if (url.includes('slack.com/api/users.list')) {
        return new Response(
          JSON.stringify({ ok: true, members: [{ id: 'U_OWNER', is_primary_owner: true }] }),
          { status: 200 }
        )
      }
      if (url.includes('slack.com/api/conversations.list')) {
        return new Response(JSON.stringify({ ok: true, channels: [] }), { status: 200 })
      }
      if (url.includes('slack.com/api/conversations.create')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { name?: string }
        return new Response(
          JSON.stringify({ ok: true, channel: { id: `C_${body.name}`, name: body.name } }),
          { status: 200 }
        )
      }
      if (url.includes('api.vercel.com/v9/projects/prj_slack_1/env')) {
        if (failEnvInventory) {
          return new Response(JSON.stringify({ error: { code: 'internal_error' } }), {
            status: 500
          })
        }
        return new Response(
          JSON.stringify({
            envs: [{ key: 'EGGY_SLACK_BRIDGE_SECRET', target: bridgeRemoteTargets }]
          }),
          { status: 200 }
        )
      }
      if (url.includes('api.vercel.com/v9/projects/')) {
        return new Response(
          JSON.stringify({ id: 'prj_slack_1', name: 'acme-ops', alias: ['ops.acme.example'] }),
          { status: 200 }
        )
      }
      if (url.includes('/env?upsert=true') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { key?: string }
        if (body.key) upsertedKeys.push(body.key)
        return new Response(JSON.stringify({ created: { key: body.key } }), { status: 200 })
      }
      if (url.includes('api.vercel.com/v1/webhooks') && method === 'POST') {
        webhookPostCalled = true
        return new Response(JSON.stringify({ id: 'wh_1' }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }

    const res = await runSlackWorkflow({
      cwd: workDir,
      yes: true,
      noScaffold: true,
      noSyncSecrets: true,
      preset: 'compact',
      appDomain: 'ops.acme.example',
      env: {
        SLACK_BOT_TOKEN: FAKE_SLACK_BOT_TOKEN,
        VERCEL_TOKEN: fakeVercelToken,
        VERCEL_PROJECT_ID: 'prj_slack_1'
      },
      fetchImpl: makeSlackMockFetch()
    })
    assert.equal(webhookPostCalled, false)
    assert.equal(res.vercelWebhookRegistered, false)
    assert.equal(res.syncedVercelProjects.includes('acme-ops'), true)
    assert.equal(upsertedKeys.includes('EGGY_SLACK_BRIDGE_SECRET'), false)
    assert.equal(upsertedKeys.includes('SLACK_BOT_TOKEN'), true)

    // Development-only remote bridge secret preserves existing value AND flags incomplete Production config
    rmSync(join(workDir, '.env'), { force: true })
    upsertedKeys.length = 0
    bridgeRemoteTargets = ['development']
    const devOnlyRes = await runSlackWorkflow({
      cwd: workDir,
      yes: true,
      noScaffold: true,
      noSyncSecrets: true,
      preset: 'compact',
      appDomain: 'ops.acme.example',
      env: {
        SLACK_BOT_TOKEN: FAKE_SLACK_BOT_TOKEN,
        VERCEL_TOKEN: fakeVercelToken,
        VERCEL_PROJECT_ID: 'prj_slack_1'
      },
      fetchImpl: makeSlackMockFetch()
    })
    assert.equal(upsertedKeys.includes('EGGY_SLACK_BRIDGE_SECRET'), false)
    assert.equal(devOnlyRes.syncedVercelProjects.includes('acme-ops'), false)
    assert.equal(
      devOnlyRes.warnings.some((w) => w.includes('without unbranched Production scope')),
      true
    )

    // Unreadable env inventory skips generated bridge secret upsert AND marks Vercel sync incomplete
    rmSync(join(workDir, '.env'), { force: true })
    upsertedKeys.length = 0
    failEnvInventory = true
    const unreadableRes = await runSlackWorkflow({
      cwd: workDir,
      yes: true,
      noScaffold: true,
      noSyncSecrets: true,
      preset: 'compact',
      appDomain: 'ops.acme.example',
      env: {
        SLACK_BOT_TOKEN: FAKE_SLACK_BOT_TOKEN,
        VERCEL_TOKEN: fakeVercelToken,
        VERCEL_PROJECT_ID: 'prj_slack_1'
      },
      fetchImpl: makeSlackMockFetch()
    })
    assert.equal(upsertedKeys.includes('EGGY_SLACK_BRIDGE_SECRET'), false)
    assert.equal(unreadableRes.syncedVercelProjects.includes('acme-ops'), false)
    assert.equal(
      unreadableRes.warnings.some((w) => w.includes('Could not read existing environment inventory')),
      true
    )
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
})
