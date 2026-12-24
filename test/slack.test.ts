/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { runCli } from '../src/cli.js'
import {
  buildSlackChannelCatalog,
  normalizeSlackPrefix,
  renderSlackAppManifest,
  runSlackWorkflow
} from '../src/commands/slack.js'
import type { ExecRunner } from '../src/git.js'

const FAKE_SLACK_BOT_TOKEN = ['xoxb', 'unit', 'slack', '123456'].join('-')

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

    const runtimeCode = readFileSync(
      join(workDir, 'eggy', 'scaffolding', 'slack-ops-runtime.ts'),
      'utf8'
    )
    assert.match(runtimeCode, /@license UNLICENSED/)
    assert.match(runtimeCode, /\[REDACTED_OTP\]/)
    assert.match(runtimeCode, /x-eggy-slack-timestamp/)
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
      if (reqUrl.pathname.startsWith('/v9/projects/')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ id: 'prj_acme_1', name: 'acme-app' }))
        return
      }
      if (reqUrl.pathname === '/v10/projects/prj_acme_1/env') {
        if (typeof body.key === 'string') vercelSyncedKeys.push(body.key)
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ created: { key: body.key } }))
        return
      }
      if (reqUrl.pathname === '/v1/webhooks') {
        // Simulate Vercel Hobby plan restriction -> graceful warning, no crash
        res.writeHead(403, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { code: 'forbidden' } }))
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
    assert.equal(
      res.warnings.some((w) => w.includes('Vercel account webhooks require Vercel Pro/Team')),
      true
    )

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
