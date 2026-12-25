/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { runCli } from '../src/cli.js'
import {
  runVercelDeepsecWorkflow,
  runVercelWorkflow,
  validateSafeUpstashRestUrl
} from '../src/commands/vercel.js'
import type { ExecRunner } from '../src/git.js'

test('eggy vercel --dry-run and --scaffold-only emit Vercel + Official NestJS Mau/Devtools/Observe 40-char SHA workflows cleanly', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'eggy-vercel-scaffold-'))
  try {
    writeFileSync(join(workDir, 'pnpm-workspace.yaml'), 'packages:\n  - "apps/*"\n', 'utf8')
    const logs: string[] = []
    const dryRes = await runVercelWorkflow({
      cwd: workDir,
      repo: 'mnrendra/neon-saas',
      dbProvider: 'neon',
      userDomain: 'https://www.MyApp.co.id/',
      nestjsDevtools: true,
      nestjsObserve: true,
      nestjsMau: true,
      dryRun: true,
      yes: true,
      log: (l) => logs.push(l)
    })
    assert.equal(dryRes.mode, 'dry-run')
    assert.equal(dryRes.projectName, 'neon-saas')
    assert.equal(dryRes.domains.userDomain, 'myapp.co.id')
    assert.equal(dryRes.domains.deploymentUrl, 'https://myapp.co.id')
    assert.equal(existsSync(join(workDir, 'apps/api/vercel.json')), false)

    const outLines: string[] = []
    const exitCode = await runCli(
      [
        'vercel',
        '--repo',
        'mnrendra/neon-saas',
        '--db-provider',
        'neon',
        '--nestjs-devtools',
        '--nestjs-observe',
        '--nestjs-mau',
        '--scaffold-only',
        '--yes'
      ],
      {
        cwd: workDir,
        stdout: (line) => outLines.push(line),
        stderr: (line) => outLines.push(line)
      }
    )
    assert.equal(exitCode, 0)
    assert.ok(existsSync(join(workDir, 'apps/api/vercel.json')))
    assert.ok(existsSync(join(workDir, 'apps/api/mau.json')))
    assert.ok(existsSync(join(workDir, '.github/workflows/vercel-deploy.yml')))
    assert.ok(existsSync(join(workDir, '.github/workflows/mau-deploy.yml')))
    assert.ok(existsSync(join(workDir, 'eggy/VERCEL_INTEGRATIONS.md')))
    assert.ok(existsSync(join(workDir, 'eggy/NESTJS_MAU_DEPLOYMENT.md')))

    const vercelJsonParsed = JSON.parse(
      readFileSync(join(workDir, 'apps/api/vercel.json'), 'utf8')
    ) as { git?: { deploymentEnabled?: Record<string, boolean> } }
    assert.equal(vercelJsonParsed.git?.deploymentEnabled?.main, true)
    assert.equal(vercelJsonParsed.git?.deploymentEnabled?.dev, true)
    assert.equal(vercelJsonParsed.git?.deploymentEnabled?.['release/*'], true)
    assert.equal(vercelJsonParsed.git?.deploymentEnabled?.['release/v0.0.1'], false)
    assert.equal(vercelJsonParsed.git?.deploymentEnabled?.['hotfix/*'], true)
    assert.equal(vercelJsonParsed.git?.deploymentEnabled?.['feat/*'], false)

    const vercelWf = readFileSync(join(workDir, '.github/workflows/vercel-deploy.yml'), 'utf8')
    const mauWf = readFileSync(join(workDir, '.github/workflows/mau-deploy.yml'), 'utf8')
    assert.match(vercelWf, /actions\/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1/)
    assert.match(vercelWf, /persist-credentials: false/)
    assert.match(vercelWf, /!release\/v0\.0\.1/)
    assert.match(vercelWf, /pull_request:/)
    assert.match(vercelWf, /converted_to_draft/)
    assert.match(vercelWf, /eggy-vercel-preview:pr-/)
    assert.match(vercelWf, /vercel@latest remove/)
    assert.match(mauWf, /@nestjs\/mau@latest deploy/)
    assert.match(mauWf, /persist-credentials: false/)
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
})

test('eggy vercel turnkey workflow verifies Vercel + Neon API v2 + Resend + Upstash + Better Stack + Cloudflare DNS, syncs encrypted envs & gh secrets via stdin, and auto-opens browser', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'eggy-vercel-turnkey-'))
  try {
    const execCalls: Array<{ cmd: string; args: string[]; input?: string }> = []
    const mockExec: ExecRunner = (cmd, args, opts) => {
      execCalls.push({ cmd, args: [...args], input: opts?.input })
      if (cmd === 'git' && args[0] === 'remote') {
        return 'https://github.com/eggysh/cloud-studio.git\n'
      }
      return ''
    }

    const upsertedVercelEnvs: Array<{
      key: string
      value: string
      type: string
      target?: string[]
    }> = []
    let attachedDomain = ''
    const attachedDomains: string[] = []
    let betterStackMonitoredUrl = ''
    let cloudflareCnameTarget = ''

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = (init?.method || 'GET').toUpperCase()

      if (url === 'https://api.vercel.com/v2/user') {
        return new Response(
          JSON.stringify({ user: { id: 'team_eggy_01', username: 'eggysh' } }),
          { status: 200 }
        )
      }
      if (url.startsWith('https://api.vercel.com/v9/projects/')) {
        return new Response(JSON.stringify({ error: { code: 'not_found' } }), { status: 404 })
      }
      if (
        url.startsWith('https://api.vercel.com/v10/projects') &&
        !url.includes('/env') &&
        !url.includes('/domains')
      ) {
        return new Response(JSON.stringify({ id: 'prj_cloud_studio_1', name: 'cloud-studio' }), {
          status: 200
        })
      }
      if (url.includes('/v10/projects/prj_cloud_studio_1/env?upsert=true') && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}')) as {
          key: string
          value: string
          type: string
          target?: string[]
        }
        upsertedVercelEnvs.push(body)
        return new Response(JSON.stringify({ created: { key: body.key } }), { status: 200 })
      }
      if (url.includes('/v10/projects/prj_cloud_studio_1/domains') && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}')) as { name: string }
        attachedDomain = body.name
        attachedDomains.push(body.name)
        return new Response(JSON.stringify({ name: body.name }), { status: 200 })
      }
      if (url === 'https://console.neon.tech/api/v2/projects' && method === 'GET') {
        return new Response(JSON.stringify({ projects: [{ id: 'neon-123', name: 'cloud-studio' }] }), {
          status: 200
        })
      }
      if (url.includes('console.neon.tech/api/v2/projects/neon-123/connection_uri')) {
        const isPooled = url.includes('pooled=true')
        return new Response(
          JSON.stringify({
            uri: isPooled
              ? 'postgresql://neondb_owner:s3cr3t@ep-fast-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require'
              : 'postgresql://neondb_owner:s3cr3t@ep-fast.us-east-2.aws.neon.tech/neondb?sslmode=require'
          }),
          { status: 200 }
        )
      }
      if (url === 'https://fast.upstash.io/ping') {
        return new Response(JSON.stringify({ result: 'PONG' }), { status: 200 })
      }
      if (url === 'https://api.resend.com/domains') {
        return new Response(
          JSON.stringify({ data: [{ name: 'eggy.test', status: 'verified' }] }),
          { status: 200 }
        )
      }
      if (url === 'https://uptime.betterstack.com/api/v2/monitors' && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}')) as { url: string }
        betterStackMonitoredUrl = body.url
        return new Response(JSON.stringify({ data: { id: 'mon_1' } }), { status: 201 })
      }
      if (url.startsWith('https://api.cloudflare.com/client/v4/zones?name=')) {
        return new Response(JSON.stringify({ result: [{ id: 'zone_cf_1' }] }), { status: 200 })
      }
      if (url.includes('/zones/zone_cf_1/dns_records?name=')) {
        return new Response(JSON.stringify({ result: [] }), { status: 200 })
      }
      if (url.endsWith('/zones/zone_cf_1/dns_records') && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}')) as { content: string }
        cloudflareCnameTarget = body.content
        return new Response(JSON.stringify({ success: true }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }

    const res = await runVercelWorkflow({
      cwd: workDir,
      dbProvider: 'neon',
      appDomain: 'cloud.eggy.test',
      nestjsDevtools: true,
      nestjsObserve: true,
      nestjsMau: true,
      yes: true,
      platform: 'darwin',
      exec: mockExec,
      fetchFn: mockFetch,
      env: {
        VERCEL_TOKEN: 'vcp_test_turnkey_token_123456789',
        NEON_API_KEY: 'napi_test_turnkey_123456',
        MAU_API_KEY: 'mau_test_secret_123456',
        NESTJS_DEVTOOLS_API_KEY: 'ndev_test_secret_123456',
        UPSTASH_REDIS_REST_URL: 'https://fast.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 'AX_upstash_test',
        RESEND_API_KEY: 're_test_1234567890',
        SENTRY_DSN: 'https://pub123@o1.ingest.sentry.io/99',
        BETTERSTACK_API_KEY: 'bs_test_123',
        CLOUDFLARE_API_TOKEN: 'cf_dns_token_1234567890',
        POLAR_ACCESS_TOKEN: 'polar_oat_123456'
      }
    })

    assert.equal(res.mode, 'provisioned')
    assert.equal(res.repository, 'eggysh/cloud-studio')
    assert.equal(res.domains.deploymentUrl, 'https://cloud.eggy.test')
    assert.equal(res.domains.customDomainConfigured, true)
    assert.equal(attachedDomain, 'cloud.eggy.test')
    assert.deepEqual(attachedDomains, [
      'cloud-stg.eggy.test',
      'cloud-hot.eggy.test',
      'cloud-dev.eggy.test',
      'cloud.eggy.test'
    ])
    assert.ok(res.thirdPartyReadiness.syncedGitHubSecrets.includes('VERCEL_STG_DOMAIN'))
    assert.ok(res.thirdPartyReadiness.syncedGitHubSecrets.includes('VERCEL_HOT_DOMAIN'))
    assert.ok(res.thirdPartyReadiness.syncedGitHubSecrets.includes('VERCEL_DEV_DOMAIN'))
    assert.equal(cloudflareCnameTarget, 'cname.vercel-dns.com')
    assert.equal(betterStackMonitoredUrl, 'https://cloud.eggy.test/api/health')

    // Auto-resolved Neon pooled + direct URLs, generated AUTH_SECRET, and synced encrypted secrets to Vercel
    assert.equal(res.thirdPartyReadiness.neonVerified, true)
    assert.equal(res.thirdPartyReadiness.databaseConfigured, true)
    assert.equal(res.thirdPartyReadiness.authSecretGenerated, true)
    assert.equal(res.thirdPartyReadiness.upstashRedisVerified, true)
    assert.equal(res.thirdPartyReadiness.resendVerified, true)
    assert.equal(res.thirdPartyReadiness.betterStackMonitorCreated, true)
    assert.ok(
      upsertedVercelEnvs.some(
        (e) =>
          e.key === 'DATABASE_URL' &&
          e.type === 'sensitive' &&
          e.value.includes('-pooler.us-east-2.aws.neon.tech')
      )
    )
    assert.ok(
      upsertedVercelEnvs.some(
        (e) =>
          e.key === 'DIRECT_URL' &&
          e.type === 'sensitive' &&
          e.value.includes('ep-fast.us-east-2.aws.neon.tech')
      )
    )
    assert.ok(
      upsertedVercelEnvs
        .filter((e) => e.type === 'sensitive' && Array.isArray(e.target))
        .every((e) => !e.target!.includes('production') || e.target!.length === 1),
      'Sensitive production env vars must never be combined with preview/development targets'
    )
    assert.ok(
      upsertedVercelEnvs.some(
        (e) => e.key === 'RESEND_FROM_EMAIL' && e.value === 'cloud-studio <noreply@cloud.eggy.test>'
      )
    )

    // Verify gh secret set passed secrets strictly over stdin (never in args!)
    const ghSecretCalls = execCalls.filter((c) => c.cmd === 'gh' && c.args[0] === 'secret')
    assert.ok(ghSecretCalls.length >= 5)
    for (const call of ghSecretCalls) {
      assert.equal(
        call.args.some((a) => a.includes('vcp_') || a.includes('mau_') || a.includes('ndev_')),
        false,
        'Secrets must never appear in CLI argv'
      )
      assert.ok((call.input ?? '').length > 0)
    }

    // Verify browser auto-opened https://cloud.eggy.test
    assert.equal(res.browserOpened, true)
    assert.equal(res.browserOpenedUrl, 'https://cloud.eggy.test')
    assert.ok(execCalls.some((c) => c.cmd === 'open' && c.args[0] === 'https://cloud.eggy.test'))
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
})

test('eggy vercel --db-provider mongodb-atlas wires Gemini 4, Claude, ChatGPT, Slack, Discord, Linear, Notion, ClickUp, Jira, & Docker Hub secrets', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'eggy-vercel-atlas-ai-'))
  try {
    const execCalls: Array<{ cmd: string; args: string[]; input?: string }> = []
    const mockExec: ExecRunner = (cmd, args, opts) => {
      execCalls.push({ cmd, args: [...args], input: opts?.input })
      if (cmd === 'git' && args[0] === 'remote') {
        return 'https://github.com/eggysh/atlas-ai.git\n'
      }
      return ''
    }

    const upsertedEnvs: Array<{ key: string; value: string; type: string; target?: string[] }> = []
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = (init?.method || 'GET').toUpperCase()
      if (url === 'https://api.vercel.com/v2/user') {
        return new Response(JSON.stringify({ user: { id: 'team_1', username: 'eggysh' } }), {
          status: 200
        })
      }
      if (url.startsWith('https://api.vercel.com/v9/projects/')) {
        return new Response(JSON.stringify({ id: 'prj_atlas_ai', name: 'atlas-ai' }), {
          status: 200
        })
      }
      if (url.includes('/v10/projects/prj_atlas_ai/env?upsert=true') && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}')) as {
          key: string
          value: string
          type: string
          target?: string[]
        }
        upsertedEnvs.push(body)
        return new Response(JSON.stringify({ created: { key: body.key } }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }

    // Reject deprecated Gemini model
    await assert.rejects(
      () =>
        runVercelWorkflow({
          cwd: workDir,
          dbProvider: 'mongodb-atlas',
          yes: true,
          openBrowser: false,
          exec: mockExec,
          fetchFn: mockFetch,
          env: {
            VERCEL_TOKEN: 'vcp_test_123456789012345',
            GEMINI_API_KEY: 'AIzaSyTestGeminiKey123456789',
            GEMINI_MODEL: 'gemini-1.5-pro'
          }
        }),
      /deprecated/
    )

    const res = await runVercelWorkflow({
      cwd: workDir,
      dbProvider: 'mongodb-atlas',
      yes: true,
      openBrowser: false,
      exec: mockExec,
      fetchFn: mockFetch,
      env: {
        VERCEL_TOKEN: 'vcp_test_123456789012345',
        DATABASE_URL:
          'mongodb+srv://eggy:s3cr3t@cluster0.abc.mongodb.net/atlasai?retryWrites=true&w=majority',
        DOCKERHUB_USERNAME: 'eggysh',
        DOCKERHUB_TOKEN: 'dckr_pat_test_secret_123',
        GEMINI_API_KEY: 'AIzaSyTestGeminiKey123456789',
        ANTHROPIC_API_KEY: 'sk-ant-api03-test123456789',
        OPENAI_API_KEY: 'sk-proj-test123456789',
        SLACK_BOT_TOKEN: 'xoxb-test-slack',
        DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/1/abc',
        LINEAR_API_KEY: 'lin_api_test123',
        NOTION_API_KEY: 'ntn_test123',
        CLICKUP_API_TOKEN: 'pk_test123',
        JIRA_SITE_URL: 'https://eggyhq.atlassian.net',
        JIRA_USER_EMAIL: 'dev@eggy.example',
        JIRA_API_TOKEN: 'ATATT3xTest123'
      }
    })

    assert.equal(res.thirdPartyReadiness.databaseProvider, 'mongodb-atlas')
    assert.equal(res.domains.zeroDomainFallback, true)
    assert.equal(res.domains.appDomain, 'atlas-ai.vercel.app')
    assert.equal(res.domains.devDomain, 'atlas-ai-dev.vercel.app')
    assert.equal(res.domains.stgDomain, 'atlas-ai-stg.vercel.app')
    assert.equal(res.domains.hotDomain, 'atlas-ai-hot.vercel.app')
    assert.ok(res.thirdPartyReadiness.syncedGitHubSecrets.includes('VERCEL_DEV_DOMAIN'))
    assert.ok(res.thirdPartyReadiness.syncedGitHubSecrets.includes('VERCEL_STG_DOMAIN'))
    assert.ok(res.thirdPartyReadiness.syncedGitHubSecrets.includes('VERCEL_HOT_DOMAIN'))
    assert.equal(res.thirdPartyReadiness.mongodbAtlasConfigured, true)
    assert.equal(res.thirdPartyReadiness.dockerVerified, true)
    assert.deepEqual(res.thirdPartyReadiness.aiProvidersConfigured, ['gemini', 'claude', 'chatgpt'])
    assert.deepEqual(res.thirdPartyReadiness.messagingProvidersConfigured, ['slack', 'discord'])
    assert.deepEqual(res.thirdPartyReadiness.pmProvidersConfigured, [
      'linear',
      'notion',
      'clickup',
      'jira'
    ])
    assert.ok(
      upsertedEnvs.some((e) => e.key === 'GEMINI_MODEL' && e.value === 'gemini-4-hydrogen')
    )
    assert.ok(
      upsertedEnvs.some((e) => e.key === 'GEMINI_API_KEY' && e.type === 'sensitive')
    )
    assert.ok(
      upsertedEnvs.some(
        (e) =>
          e.key === 'GEMINI_API_KEY' &&
          e.type === 'sensitive' &&
          Array.isArray(e.target) &&
          e.target.length === 1 &&
          e.target[0] === 'production'
      ) &&
        upsertedEnvs.some(
          (e) =>
            e.key === 'GEMINI_API_KEY' &&
            e.type === 'sensitive' &&
            Array.isArray(e.target) &&
            e.target.length === 1 &&
            e.target[0] === 'preview'
        )
    )
    assert.ok(
      execCalls.some(
        (c) =>
          c.cmd === 'gh' &&
          c.args.includes('DOCKERHUB_TOKEN') &&
          c.input === 'dckr_pat_test_secret_123'
      )
    )
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
})

test('TODO 14 hardening: validateSafeUpstashRestUrl blocks SSRF/HTTP/IPs, blocks CLI secret flags, resolves multi-label TLD Cloudflare zones, and falls back to scaffold-only when token omitted', async () => {
  // 1. SSRF & Bearer token exfiltration guards on UPSTASH_REDIS_REST_URL
  assert.equal(validateSafeUpstashRestUrl('https://fast.upstash.io/'), 'https://fast.upstash.io')
  assert.throws(() => validateSafeUpstashRestUrl('http://fast.upstash.io'), /HTTPS is strictly required/)
  assert.throws(() => validateSafeUpstashRestUrl('https://169.254.169.254'), /Unsafe UPSTASH_REDIS_REST_URL/)
  assert.throws(() => validateSafeUpstashRestUrl('https://127.0.0.1:8080'), /Unsafe UPSTASH_REDIS_REST_URL/)
  assert.throws(() => validateSafeUpstashRestUrl('https://[::1]'), /Unsafe UPSTASH_REDIS_REST_URL/)
  assert.throws(() => validateSafeUpstashRestUrl('https://127.0.0.1.nip.io'), /Unsafe UPSTASH_REDIS_REST_URL/)
  assert.throws(() => validateSafeUpstashRestUrl('https://user:pass@fast.upstash.io'), /credentials/)

  // 2. CLI rejects secret flags in argv
  const errLines: string[] = []
  const badFlagCode = await runCli(['vercel', '--vercel-token', 'vcp_leaked_in_ps_aux'], {
    stdout: () => {},
    stderr: (l) => errLines.push(l)
  })
  assert.equal(badFlagCode, 1)
  assert.match(errLines.join('\n'), /strictly forbidden on the command line/)

  // 3. Multi-label TLD Cloudflare zone lookup (`app.startupku.co.id` -> `startupku.co.id`, NOT `co.id`) + fallbackToScaffoldWhenNoToken
  const workDir = mkdtempSync(join(tmpdir(), 'eggy-vercel-todo14-'))
  try {
    mkdirSync(join(workDir, '.github'), { recursive: true })
    writeFileSync(
      join(workDir, '.github/eggy.json'),
      JSON.stringify({ mainBranch: 'main', projectType: 'fullstack', backend: { monorepo: true } }),
      'utf8'
    )

    const fallbackRes = await runVercelWorkflow({
      cwd: workDir,
      repo: 'eggysh/startupku',
      fallbackToScaffoldWhenNoToken: true,
      yes: true,
      env: {}
    })
    assert.equal(fallbackRes.mode, 'scaffold-only')
    assert.equal(fallbackRes.tokenSetupUrl, 'https://vercel.com/account/tokens')
    assert.ok(fallbackRes.warnings.some((w) => w.includes('https://vercel.com/account/tokens')))

    const queriedCfZones: string[] = []
    await runVercelWorkflow({
      cwd: workDir,
      repo: 'eggysh/startupku',
      appDomain: 'app.startupku.co.id',
      openBrowser: false,
      yes: true,
      exec: () => '',
      fetchFn: async (input) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        if (url === 'https://api.vercel.com/v2/user') {
          return new Response(JSON.stringify({ user: { id: 'u_1', username: 'eggysh' } }), { status: 200 })
        }
        if (url.startsWith('https://api.vercel.com/v9/projects/')) {
          return new Response(JSON.stringify({ id: 'prj_id_1', name: 'startupku' }), { status: 200 })
        }
        if (url.startsWith('https://api.cloudflare.com/client/v4/zones?name=')) {
          const parsed = new URL(url)
          queriedCfZones.push(parsed.searchParams.get('name') || '')
          return new Response(JSON.stringify({ result: [{ id: 'zone_id_1' }] }), { status: 200 })
        }
        if (url.includes('/dns_records?name=')) {
          return new Response(JSON.stringify({ result: [] }), { status: 200 })
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      },
      env: {
        VERCEL_TOKEN: 'vcp_test_id_tld_123456',
        CLOUDFLARE_API_TOKEN: 'cf_test_id_tld_123456'
      }
    })
    assert.ok(queriedCfZones.length >= 1)
    assert.ok(
      queriedCfZones.every((z) => z === 'startupku.co.id'),
      `Expected Cloudflare zone query 'startupku.co.id', got ${JSON.stringify(queriedCfZones)}`
    )

    // 4. Stage-domain input (`docs-dev.eggy.sh`) normalizes production host to `docs.eggy.sh`
    // and preserves existing validated stage overrides (e.g. `staging: "qa.eggy.sh"`) in `.github/eggy.json`
    const overrideDir = mkdtempSync(join(tmpdir(), 'eggy-vercel-override-'))
    try {
      mkdirSync(join(overrideDir, '.github'), { recursive: true })
      writeFileSync(
        join(overrideDir, '.github/eggy.json'),
        JSON.stringify({
          mainBranch: 'main',
          projectType: 'frontend',
          domains: {
            production: 'docs.eggy.sh',
            staging: 'qa.eggy.sh',
            hotfix: 'docs-hot.eggy.sh',
            development: 'docs-dev.eggy.sh'
          }
        }),
        'utf8'
      )
      const normRes = await runVercelWorkflow({
        cwd: overrideDir,
        repo: 'eggysh/docs',
        appDomain: 'docs-dev.eggy.sh',
        scaffoldOnly: true,
        yes: true,
        env: {}
      })
      assert.equal(normRes.domains.appDomain, 'docs.eggy.sh')
      assert.equal(normRes.domains.deploymentUrl, 'https://docs.eggy.sh')
      assert.equal(normRes.domains.stgDomain, 'qa.eggy.sh')
      assert.equal(normRes.domains.devDomain, 'docs-dev.eggy.sh')
      const persistedEggy = JSON.parse(
        readFileSync(join(overrideDir, '.github/eggy.json'), 'utf8')
      ) as { domains?: Record<string, string>; deployment?: Record<string, string> }
      assert.equal(persistedEggy.domains?.production, 'docs.eggy.sh')
      assert.equal(persistedEggy.domains?.staging, 'qa.eggy.sh')
      assert.equal(persistedEggy.deployment?.domain, 'docs.eggy.sh')
    } finally {
      rmSync(overrideDir, { recursive: true, force: true })
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
})

test('runVercelWorkflow syncs full Slack Operations Hub channel map & webhook bridge secrets cleanly', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'eggy-vercel-slack-sync-'))
  try {
    writeFileSync(
      join(workDir, 'package.json'),
      JSON.stringify({ name: 'slack-sync-test', private: true, dependencies: { next: '16.0.0' } }),
      'utf8'
    )
    const syncedEnvs: Array<{ key: string; value: string }> = []
    const fakeToken = ['xoxb', 'unit', 'slack'].join('-')
    const mockExec: ExecRunner = (cmd, args) => {
      if (cmd === 'git' && args[0] === 'remote') {
        return 'https://github.com/eggysh/slack-sync-test.git\n'
      }
      return ''
    }
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = String(init?.method || 'GET').toUpperCase()
      if (url.includes('slack.com/api/auth.test')) {
        return new Response(JSON.stringify({ ok: true, team: 'Eggy' }), { status: 200 })
      }
      if (url.includes('/v2/user')) {
        return new Response(JSON.stringify({ user: { id: 'u1', username: 'eggy' } }), {
          status: 200,
        })
      }
      if (url.includes('/v9/projects/') && !url.includes('/env') && !url.includes('/domains')) {
        return new Response(JSON.stringify({ id: 'prj_slack_1', name: 'slack-sync-test' }), {
          status: 200,
        })
      }
      if (url.includes('/env') && method === 'POST') {
        const parsed = JSON.parse(String(init?.body || '{}')) as
          | { key: string; value: string }
          | Array<{ key: string; value: string }>
        const list = Array.isArray(parsed) ? parsed : [parsed]
        for (const item of list) {
          if (item?.key) syncedEnvs.push({ key: item.key, value: String(item.value ?? '') })
        }
        return new Response(JSON.stringify({ created: list }), { status: 200 })
      }
      return new Response(JSON.stringify({}), { status: 200 })
    }
    const res = await runVercelWorkflow({
      cwd: workDir,
      repo: 'eggysh/slack-sync-test',
      yes: true,
      exec: mockExec,
      fetchFn: mockFetch,
      env: {
        VERCEL_TOKEN: 'vercel_test_token',
        SLACK_BOT_TOKEN: fakeToken,
        SLACK_OWNER_USER_ID: 'U01FOUNDER',
        SLACK_DEFAULT_CHANNEL_ID: 'C01WATCH',
        SLACK_CHANNEL_MAP_JSON: `{\\"vercel\\":\\"C01VERCEL\\",\\"executive\\":\\"C01EXEC\\"}`,
        VERCEL_WEBHOOK_SECRET: 'vh_secret_1',
        SENTRY_WEBHOOK_SECRET: 'sh_secret_2',
        BETTERSTACK_WEBHOOK_SECRET: 'bh_secret_3',
        EGGY_SLACK_BRIDGE_SECRET: 'eb_secret_4',
      },
    })

    assert.equal(res.thirdPartyReadiness.messagingProvidersConfigured.includes('slack'), true)
    const byKey = new Map(syncedEnvs.map((e) => [e.key, e.value]))
    assert.equal(byKey.get('SLACK_OWNER_USER_ID'), 'U01FOUNDER')
    assert.equal(byKey.get('SLACK_DEFAULT_CHANNEL_ID'), 'C01WATCH')
    assert.equal(
      byKey.get('SLACK_CHANNEL_MAP_JSON'),
      JSON.stringify({ vercel: 'C01VERCEL', executive: 'C01EXEC' })
    )
    assert.equal(byKey.get('VERCEL_WEBHOOK_SECRET'), 'vh_secret_1')
    assert.equal(byKey.get('SENTRY_WEBHOOK_SECRET'), 'sh_secret_2')
    assert.equal(byKey.get('BETTERSTACK_WEBHOOK_SECRET'), 'bh_secret_3')
    assert.equal(byKey.get('EGGY_SLACK_BRIDGE_SECRET'), 'eb_secret_4')
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
})

test('runVercelEnvSetWorkflow & runVercelHardenSecretsWorkflow enforce Always-Private sensitive policy', async () => {
  const { runVercelEnvSetWorkflow, runVercelHardenSecretsWorkflow } = await import(
    '../src/commands/vercel.js'
  )

  const fakeBotTok = `${'xoxb'}-999999-test-tok`
  await assert.rejects(
    () =>
      runVercelEnvSetWorkflow({
        key: 'SLACK_BOT_TOKEN',
        value: fakeBotTok,
        projectName: 'eggy-web',
        plain: true,
        dryRun: true
      }),
    /Refusing --plain/
  )

  const posted: Array<{ url: string; method: string; body?: string }> = []
  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method || 'GET'
    posted.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined })
    if (method === 'GET' && url.includes('/v9/projects/eggy-web/env')) {
      return new Response(
        JSON.stringify({
          envs: [
            {
              id: 'env_legacy_1',
              key: 'SLACK_BOT_TOKEN',
              type: 'encrypted',
              target: ['production', 'preview', 'development']
            }
          ]
        }),
        { status: 200 }
      )
    }
    if (method === 'GET' && url.includes('/v9/projects?')) {
      return new Response(JSON.stringify({ projects: [{ name: 'eggy-web' }] }), { status: 200 })
    }
    if (method === 'GET' && url.includes('/v10/projects/eggy-web/env')) {
      return new Response(
        JSON.stringify({
          envs: [
            {
              id: 'env_flag_1',
              key: 'SLACK_BOT_TOKEN',
              type: 'encrypted',
              target: ['production', 'preview', 'development'],
              securityIssues: ['readable-secret']
            },
            {
              id: 'env_plain_1',
              key: 'APP_URL',
              type: 'plain',
              target: ['production', 'preview']
            }
          ]
        }),
        { status: 200 }
      )
    }
    if (method === 'GET' && url.includes('/v1/projects/eggy-web/env/env_flag_1')) {
      return new Response(JSON.stringify({ id: 'env_flag_1', key: 'SLACK_BOT_TOKEN', value: fakeBotTok }), {
        status: 200
      })
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  }) as typeof fetch

  const setRes = await runVercelEnvSetWorkflow({
    key: 'SLACK_BOT_TOKEN',
    value: fakeBotTok,
    projectName: 'eggy-web',
    env: { VERCEL_TOKEN: 'v_tok' },
    fetchFn: mockFetch
  })
  assert.equal(setRes.envType, 'sensitive')
  assert.deepEqual(setRes.targetGroups, [['production'], ['preview', 'development']])
  assert.deepEqual(setRes.reconciledDeletedIds, ['env_legacy_1'])

  const dryHarden = await runVercelHardenSecretsWorkflow({
    allProjects: true,
    dryRun: true,
    env: { VERCEL_TOKEN: 'v_tok' },
    fetchFn: mockFetch
  })
  assert.equal(dryHarden.mode, 'dry-run')
  assert.equal(dryHarden.hardenedCount, 1)
  assert.equal(dryHarden.items[0]?.key, 'SLACK_BOT_TOKEN')

  const liveHarden = await runVercelHardenSecretsWorkflow({
    allProjects: true,
    dryRun: false,
    env: { VERCEL_TOKEN: 'v_tok' },
    fetchFn: mockFetch
  })
  assert.equal(liveHarden.mode, 'hardened')
  assert.equal(liveHarden.hardenedCount, 1)
  assert.equal(liveHarden.items[0]?.action, 'split-sensitive')
})

test('runVercelDeepsecWorkflow enforces .gitignore .deepsec/, validates caps, and executes shell-free', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'eggy-vercel-deepsec-'))
  try {
    writeFileSync(join(workDir, 'pnpm-workspace.yaml'), 'packages:\n', 'utf8')
    writeFileSync(join(workDir, '.gitignore'), 'node_modules/\n', 'utf8')

    const dry = await runVercelDeepsecWorkflow({ cwd: workDir, dryRun: true })
    assert.equal(dry.mode, 'dry-run')
    assert.equal(dry.command, 'pnpm')
    assert.deepEqual(dry.args, [
      'dlx',
      'deepsec',
      'init',
      '--max-cost-usd',
      '10',
      '--max-duration',
      '30m'
    ])
    assert.equal(dry.gitignoreHasDeepsec, false)
    assert.equal(dry.gitignoreUpdated, false)

    const recorded: Array<{ cmd: string; args: readonly string[] }> = []
    const live = await runVercelDeepsecWorkflow({
      cwd: workDir,
      maxCostUsd: 20,
      maxDuration: '1h',
      agent: 'codex',
      modelAuth: 'gateway',
      diff: 'working',
      spawnRunner: (cmd, args) => {
        recorded.push({ cmd, args })
        return { status: 0 }
      }
    })
    assert.equal(live.mode, 'completed')
    assert.equal(live.gitignoreHasDeepsec, true)
    assert.equal(live.gitignoreUpdated, true)
    assert.match(readFileSync(join(workDir, '.gitignore'), 'utf8'), /\.deepsec\//)
    assert.equal(recorded.length, 1)
    assert.deepEqual(recorded[0]?.args, [
      'dlx',
      'deepsec',
      'init',
      '--max-cost-usd',
      '20',
      '--max-duration',
      '1h',
      '--agent',
      'codex',
      '--model-auth',
      'gateway',
      '--diff-working'
    ])

    await assert.rejects(
      () => runVercelDeepsecWorkflow({ cwd: workDir, maxCostUsd: -5, dryRun: true }),
      /max-cost-usd/
    )
    await assert.rejects(
      () => runVercelDeepsecWorkflow({ cwd: workDir, maxDuration: '5d', dryRun: true }),
      /max-duration/
    )
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
})

test('eggy vercel automates Backoffice $0 Serverless Tailscale OAuth verification, sensitive secret sync, owner bootstrap email, and backoffice subdomain', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'eggy-vercel-bo-ts-'))
  try {
    mkdirSync(join(workDir, 'apps', 'backoffice'), { recursive: true })
    const fakeTsSecret = ['tskey', 'client', 'kCliTs123', 'mockSecretValue999'].join('-')
    const upsertedEnvs: Array<{ key: string; value: string; type: string; target: string[] }> = []
    const attachedDomains: string[] = []
    let resendOwnerSentTo = ''

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url === 'https://api.vercel.com/v2/user') {
        return new Response(JSON.stringify({ user: { username: 'acme' } }), { status: 200 })
      }
      if (url.startsWith('https://api.vercel.com/v9/projects/')) {
        return new Response(JSON.stringify({ id: 'prj_bo_1', accountId: 'team_bo_1' }), { status: 200 })
      }
      if (url === 'https://api.tailscale.com/api/v2/oauth/token' && method === 'POST') {
        return new Response(JSON.stringify({ access_token: 'tok_ts_1', expires_in: 3600 }), { status: 200 })
      }
      if (url.startsWith('https://api.tailscale.com/api/v2/tailnet/-/devices')) {
        return new Response(
          JSON.stringify({
            devices: [
              { authorized: true, connectedToControl: true, os: 'macOS' },
              { authorized: true, connectedToControl: true, os: 'iOS' }
            ]
          }),
          { status: 200 }
        )
      }
      if (url === 'https://api.resend.com/domains') {
        return new Response(JSON.stringify({ data: [] }), { status: 200 })
      }
      if (url === 'https://api.resend.com/emails' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { to?: string[] }
        resendOwnerSentTo = body.to?.[0] ?? ''
        return new Response(JSON.stringify({ id: 'email_bo_1' }), { status: 200 })
      }
      if (url.includes('/env?upsert=true') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          key: string
          value: string
          type: string
          target: string[]
        }
        upsertedEnvs.push(body)
        return new Response(JSON.stringify({ created: body.key }), { status: 200 })
      }
      if (url.includes('/domains') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { name: string }
        attachedDomains.push(body.name)
        return new Response(JSON.stringify({ name: body.name }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }

    const res = await runVercelWorkflow({
      cwd: workDir,
      repo: 'acme/acme-saas',
      projectName: 'acme-saas',
      dbProvider: 'none',
      userDomain: 'acme.dev',
      yes: true,
      openBrowser: false,
      fetchFn: mockFetch,
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_bo_test',
        TAILSCALE_OAUTH_CLIENT_SECRET: fakeTsSecret,
        BACKOFFICE_TAILSCALE_STRICT_EXACT_IP: '1',
        BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN: '1',
        BACKOFFICE_OWNER_EMAIL: 'owner@acme.dev',
        RESEND_API_KEY: 're_mock_key_123456',
        RESEND_FROM_EMAIL: 'Acme <noreply@acme.dev>'
      }
    })

    assert.equal(res.thirdPartyReadiness.backofficeDetected, true)
    assert.equal(res.thirdPartyReadiness.backofficeTailscaleVerified, true)
    assert.equal(res.thirdPartyReadiness.backofficeTailscaleConnectedDevices, 2)
    assert.equal(res.thirdPartyReadiness.backofficeOwnerBootstrapped, true)
    assert.equal(res.thirdPartyReadiness.backofficeOwnerEmailDelivered, true)
    assert.equal(resendOwnerSentTo, 'owner@acme.dev')
    assert.ok(attachedDomains.includes('backoffice.acme.dev'))

    const upsertedOrder = upsertedEnvs.map((e) => e.key)
    assert.ok(
      upsertedOrder.indexOf('BACKOFFICE_REQUIRE_VPN') <
        upsertedOrder.indexOf('BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS'),
      'BACKOFFICE_REQUIRE_VPN must be upserted before permissive Tailscale flags'
    )
    assert.ok(
      upsertedOrder.indexOf('BACKOFFICE_TAILSCALE_STRICT_EXACT_IP') <
        upsertedOrder.indexOf('BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS') &&
        upsertedOrder.indexOf('BACKOFFICE_TAILSCALE_STRICT_EXACT_IP') <
          upsertedOrder.indexOf('BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN'),
      'BACKOFFICE_TAILSCALE_STRICT_EXACT_IP must be upserted before permissive flags'
    )

    assert.ok(
      upsertedEnvs.some(
        (e) =>
          e.key === 'BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN' &&
          e.type === 'plain' &&
          e.value === '1'
      )
    )

    assert.ok(
      upsertedEnvs.some(
        (e) =>
          e.key === 'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID' &&
          e.type === 'plain' &&
          e.value === 'kCliTs123'
      )
    )
    assert.ok(
      upsertedEnvs.some(
        (e) =>
          e.key === 'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET' &&
          e.type === 'sensitive' &&
          e.target.length === 1 &&
          e.target[0] === 'production'
      )
    )
    assert.ok(
      upsertedEnvs.some(
        (e) =>
          e.key === 'BACKOFFICE_VPN_HEADER_SECRET' &&
          e.type === 'sensitive' &&
          e.target[0] === 'production'
      )
    )
    assert.ok(
      upsertedEnvs.some(
        (e) =>
          e.key === 'BACKOFFICE_OWNER_PASSWORD_HASH' &&
          e.type === 'sensitive' &&
          e.value.startsWith('scrypt$')
      )
    )
    assert.equal(existsSync(join(workDir, '.env.backoffice-owner.local')), true)
    assert.equal(existsSync(join(workDir, '.eggy-backoffice-staff.json')), true)
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
})

test('eggy vercel validates .eggy-backoffice-staff.json before writing owner env and allocates unused staff IDs on retry', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'eggy-vercel-bo-store-'))
  try {
    mkdirSync(join(workDir, 'apps', 'backoffice'), { recursive: true })
    const storePath = join(workDir, '.eggy-backoffice-staff.json')
    const ownerEnvPath = join(workDir, '.env.backoffice-owner.local')
    writeFileSync(storePath, '{corrupted', 'utf8')

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url === 'https://api.vercel.com/v2/user') {
        return new Response(JSON.stringify({ user: { username: 'acme' } }), { status: 200 })
      }
      if (url.startsWith('https://api.vercel.com/v9/projects/')) {
        return new Response(JSON.stringify({ id: 'prj_bo_2', accountId: 'team_bo_2' }), { status: 200 })
      }
      if (url.includes('/env?upsert=true') && method === 'POST') {
        return new Response(JSON.stringify({ created: true }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }

    await assert.rejects(
      () =>
        runVercelWorkflow({
          cwd: workDir,
          repo: 'acme/acme-saas',
          projectName: 'acme-saas',
          dbProvider: 'none',
          yes: true,
          openBrowser: false,
          fetchFn: mockFetch,
          exec: (() => '') as ExecRunner,
          env: {
            VERCEL_TOKEN: 'vtok_bo_test',
            BACKOFFICE_OWNER_EMAIL: 'owner@acme.dev'
          }
        }),
      /Existing staff store is unreadable/
    )
    assert.equal(existsSync(ownerEnvPath), false)

    writeFileSync(
      storePath,
      JSON.stringify([
        { id: 'bo_staff_1', email: 'first@acme.dev', role: 'support', passwordHash: 'scrypt$16384$8$1$00$00' },
        { email: 'second@acme.dev', role: 'support', passwordHash: 'scrypt$16384$8$1$11$11' }
      ]),
      'utf8'
    )
    await runVercelWorkflow({
      cwd: workDir,
      repo: 'acme/acme-saas',
      projectName: 'acme-saas',
      dbProvider: 'none',
      yes: true,
      openBrowser: false,
      fetchFn: mockFetch,
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_bo_test',
        BACKOFFICE_OWNER_EMAIL: 'owner@acme.dev'
      }
    })
    assert.equal(existsSync(ownerEnvPath), true)
    const snap = JSON.parse(readFileSync(storePath, 'utf8')) as { staff: Array<{ id: string; email: string }> }
    const ids = snap.staff.map((s) => s.id)
    assert.equal(new Set(ids).size, snap.staff.length)
    assert.ok(ids.includes('bo_owner_01'))
    assert.ok(ids.includes('bo_staff_1'))
    assert.ok(ids.includes('bo_staff_2'))

    // Re-running after owner env file deletion must reuse existing staff store scrypt$ hash without wiping MFA/Passkey/Phone
    rmSync(ownerEnvPath, { force: true })
    const hydratedSnap = JSON.parse(readFileSync(storePath, 'utf8')) as {
      staff: Array<Record<string, unknown>>
      removedStaffIds: string[]
      revokedStaffBefore: Record<string, number>
      revokedSessionIds: string[]
    }
    const existingOwner = hydratedSnap.staff.find((s) => s.email === 'owner@acme.dev')!
    existingOwner.totpEnabled = true
    existingOwner.passkeys = [{ id: 'cred_1', publicKeySpkiB64: 'abc', counter: 1 }]
    existingOwner.phoneE164 = '+6281234567890'
    existingOwner.verifiedPhoneChannels = ['whatsapp']
    const preservedHash = String(existingOwner.passwordHash)
    writeFileSync(storePath, JSON.stringify(hydratedSnap, null, 2), 'utf8')

    const rerunUpserted: Array<{ key: string; value: string }> = []
    await runVercelWorkflow({
      cwd: workDir,
      repo: 'acme/acme-saas',
      projectName: 'acme-saas',
      dbProvider: 'none',
      yes: true,
      openBrowser: false,
      fetchFn: async (input, init) => {
        const url = String(input)
        const method = (init?.method ?? 'GET').toUpperCase()
        if (url.includes('/env?upsert=true') && method === 'POST') {
          const parsed = JSON.parse(String(init?.body || '{}')) as { key: string; value: string }
          rerunUpserted.push({ key: parsed.key, value: parsed.value })
        }
        return mockFetch(input, init)
      },
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_bo_test',
        BACKOFFICE_OWNER_EMAIL: 'owner@acme.dev',
        EGGY_BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN: '1',
        BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN: '0',
        BACKOFFICE_TAILSCALE_STRICT_EXACT_IP: '0'
      }
    })
    assert.equal(existsSync(ownerEnvPath), false, 'must reuse store hash without regenerating owner env file')
    const afterRerun = JSON.parse(readFileSync(storePath, 'utf8')) as { staff: Array<Record<string, unknown>> }
    const ownerAfter = afterRerun.staff.find((s) => s.email === 'owner@acme.dev')!
    assert.equal(ownerAfter.passwordHash, preservedHash)
    assert.equal(ownerAfter.totpEnabled, true)
    assert.deepEqual(ownerAfter.verifiedPhoneChannels, ['whatsapp'])
    assert.ok(
      rerunUpserted.some((e) => e.key === 'BACKOFFICE_OWNER_PASSWORD_HASH' && e.value === preservedHash)
    )
    assert.ok(
      !rerunUpserted.some((e) => e.key === 'BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN' && e.value === '1'),
      'must not leak host EGGY_BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN=1 into user project'
    )
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
})

test('eggy vercel hydrates Upstash Redis staff state and atomically retires prior owner/staff IDs on promotion rotation', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'eggy-vercel-bo-upstash-'))
  try {
    mkdirSync(join(workDir, 'apps', 'backoffice'), { recursive: true })
    const storePath = join(workDir, '.eggy-backoffice-staff.json')
    let evalPayload: unknown[] | null = null
    let sawPipeline = false

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url === 'https://api.vercel.com/v2/user') {
        return new Response(JSON.stringify({ user: { username: 'acme' } }), { status: 200 })
      }
      if (url.startsWith('https://api.vercel.com/v9/projects/')) {
        return new Response(JSON.stringify({ id: 'prj_bo_3', accountId: 'team_bo_3' }), { status: 200 })
      }
      if (url.includes('/env?upsert=true') && method === 'POST') {
        return new Response(JSON.stringify({ created: true }), { status: 200 })
      }
      if (url === 'https://fast.upstash.io/ping') {
        return new Response(JSON.stringify({ result: 'PONG' }), { status: 200 })
      }
      if (url === 'https://fast.upstash.io/pipeline' && method === 'POST') {
        sawPipeline = true
        return new Response(
          JSON.stringify([
            {
              result: [
                'bo_owner_01',
                JSON.stringify({
                  id: 'bo_owner_01',
                  email: 'old-owner@acme.dev',
                  role: 'superadmin',
                  passwordHash: 'scrypt$16384$8$1$aa$bb'
                }),
                'bo_staff_9',
                JSON.stringify({
                  id: 'bo_staff_9',
                  email: 'promoted@acme.dev',
                  role: 'support',
                  passwordHash: 'scrypt$16384$8$1$cc$dd'
                })
              ]
            },
            {
              result: ['bo_owner_02']
            }
          ]),
          { status: 200 }
        )
      }
      if (url === 'https://fast.upstash.io' && method === 'POST') {
        evalPayload = JSON.parse(String(init?.body || '[]')) as unknown[]
        return new Response(JSON.stringify({ result: 'OK' }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }

    await runVercelWorkflow({
      cwd: workDir,
      repo: 'acme/acme-saas',
      projectName: 'acme-saas',
      dbProvider: 'none',
      yes: true,
      openBrowser: false,
      fetchFn: mockFetch,
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_bo_test',
        UPSTASH_REDIS_REST_URL: 'https://fast.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 'AX_upstash_test',
        BACKOFFICE_OWNER_EMAIL: 'promoted@acme.dev'
      }
    })

    assert.equal(sawPipeline, true)
    assert.ok(Array.isArray(evalPayload), 'must execute atomic Upstash Redis EVAL on owner rotation')
    assert.equal(evalPayload![0], 'EVAL')
    assert.equal(evalPayload![8], 'bo_owner_03', 'must avoid active bo_owner_01 and retired bo_owner_02 from Redis')
    assert.equal(evalPayload![10], '0', 'staff promotion must NOT preserve old identity epoch')
    assert.equal(evalPayload![12], 'promoted@acme.dev')
    const snap = JSON.parse(readFileSync(storePath, 'utf8')) as {
      staff: Array<{ id: string; email: string; role: string; username: string }>
      removedStaffIds: string[]
    }
    assert.equal(snap.staff.length, 1)
    assert.equal(snap.staff[0]?.id, 'bo_owner_03')
    assert.equal(snap.staff[0]?.email, 'promoted@acme.dev')
    assert.equal(snap.staff[0]?.role, 'superadmin')
    assert.equal(snap.staff[0]?.username, 'owner')
    assert.ok(snap.removedStaffIds.includes('bo_owner_01'))
    assert.ok(snap.removedStaffIds.includes('bo_owner_02'))
    assert.ok(snap.removedStaffIds.includes('bo_staff_9'))

    // Idempotent re-run with an invited bo_<uuid> superadmin colleague, rotated permanent password, and stale .env.backoffice-owner.local must preserve owner permanent password AND invited superadmin
    const permanentHash = 'scrypt$16384$8$1$permanent$hashvalue'
    const upsertedOnRerun: Array<{ key: string; value: string }> = []
    let evalCalledOnIdempotentRerun = false
    const rerunMockFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.includes('/env?upsert=true') && method === 'POST') {
        const parsed = JSON.parse(String(init?.body || '{}')) as { key: string; value: string }
        upsertedOnRerun.push({ key: parsed.key, value: parsed.value })
        return new Response(JSON.stringify({ created: true }), { status: 200 })
      }
      if (url === 'https://fast.upstash.io/pipeline' && method === 'POST') {
        return new Response(
          JSON.stringify([
            {
              result: [
                'bo_owner_03',
                JSON.stringify({
                  id: 'bo_owner_03',
                  email: 'promoted@acme.dev',
                  role: 'superadmin',
                  passwordHash: permanentHash,
                  mustChangePassword: false,
                  totpEnabled: true,
                  totpSecretHex: 'f'.repeat(40)
                }),
                'bo_cto_777',
                JSON.stringify({
                  id: 'bo_cto_777',
                  email: 'cto@acme.dev',
                  role: 'superadmin',
                  passwordHash: 'scrypt$16384$8$1$ee$ff'
                })
              ]
            },
            { result: ['bo_owner_01', 'bo_owner_02', 'bo_staff_9'] }
          ]),
          { status: 200 }
        )
      }
      if (url === 'https://fast.upstash.io' && method === 'POST') {
        evalCalledOnIdempotentRerun = true
        return new Response(JSON.stringify({ result: 'OK' }), { status: 200 })
      }
      return mockFetch(input, init)
    }

    await runVercelWorkflow({
      cwd: workDir,
      repo: 'acme/acme-saas',
      projectName: 'acme-saas',
      dbProvider: 'none',
      yes: true,
      openBrowser: false,
      fetchFn: rerunMockFetch,
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_bo_test',
        UPSTASH_REDIS_REST_URL: 'https://fast.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 'AX_upstash_test',
        BACKOFFICE_OWNER_EMAIL: 'promoted@acme.dev',
        BACKOFFICE_OWNER_PASSWORD_HASH: 'not-a-valid-scrypt-placeholder'
      }
    })
    assert.equal(evalCalledOnIdempotentRerun, false, 'must NOT trigger destructive rotation when invited superadmin colleague exists')
    assert.ok(
      upsertedOnRerun.some(
        (e) => e.key === 'BACKOFFICE_OWNER_PASSWORD_HASH' && e.value === permanentHash
      ),
      'live permanent passwordHash from Redis must override stale .env.backoffice-owner.local temp hash and invalid non-scrypt$ env placeholder'
    )

    // Pending owner journal reconciliation: if a prior Redis EVAL committed before local publish/Vercel sync completed, retry must reconcile the exact staged password without minting a second password or calling EVAL again
    const pendingJournalPath = `${storePath}.pending-owner.json`
    const stagedTempPw = 'StagedReconcilePass2026Ab'
    const stagedHash = 'scrypt$16384$8$1$stagedsalt$stagedhashvalue'
    writeFileSync(
      pendingJournalPath,
      JSON.stringify(
        {
          version: 1,
          operationId: 'op_reconcile_1',
          ownerEmail: 'successor@acme.dev',
          ownerId: 'bo_owner_04',
          tempPassword: stagedTempPw,
          passwordHash: stagedHash,
          totpSecretHex: 'c'.repeat(40),
          totpIssuer: 'acme-saas Backoffice',
          preserveSameOwnerSecurity: false,
          retiredOwnerIds: ['bo_owner_03'],
          createdAtMs: Date.now()
        },
        null,
        2
      ),
      'utf8'
    )
    let evalCalledOnReconcile = false
    const reconcileUpserts: Array<{ key: string; value: string }> = []
    const reconcileMockFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.includes('/env?upsert=true') && method === 'POST') {
        const parsed = JSON.parse(String(init?.body || '{}')) as { key: string; value: string }
        reconcileUpserts.push({ key: parsed.key, value: parsed.value })
        return new Response(JSON.stringify({ created: true }), { status: 200 })
      }
      if (url === 'https://fast.upstash.io/pipeline' && method === 'POST') {
        return new Response(
          JSON.stringify([
            {
              result: [
                'bo_owner_04',
                JSON.stringify({
                  id: 'bo_owner_04',
                  email: 'successor@acme.dev',
                  role: 'superadmin',
                  passwordHash: stagedHash,
                  mustChangePassword: true,
                  totpSecretHex: 'c'.repeat(40)
                })
              ]
            },
            { result: ['bo_owner_01', 'bo_owner_02', 'bo_owner_03', 'bo_staff_9'] }
          ]),
          { status: 200 }
        )
      }
      if (url === 'https://fast.upstash.io' && method === 'POST') {
        evalCalledOnReconcile = true
        return new Response(JSON.stringify({ result: 'OK' }), { status: 200 })
      }
      return mockFetch(input, init)
    }

    await runVercelWorkflow({
      cwd: workDir,
      repo: 'acme/acme-saas',
      projectName: 'acme-saas',
      dbProvider: 'none',
      yes: true,
      openBrowser: false,
      fetchFn: reconcileMockFetch,
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_bo_test',
        UPSTASH_REDIS_REST_URL: 'https://fast.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 'AX_upstash_test',
        BACKOFFICE_OWNER_EMAIL: 'successor@acme.dev'
      }
    })
    assert.equal(evalCalledOnReconcile, false, 'reconciliation must not re-run Redis EVAL when staged owner already committed')
    assert.equal(existsSync(pendingJournalPath), false, 'pending journal must be removed after local publish and Vercel env sync succeed')
    assert.ok(
      readFileSync(join(workDir, '.env.backoffice-owner.local'), 'utf8').includes(
        `BACKOFFICE_OWNER_TEMP_PASSWORD=${stagedTempPw}`
      ),
      'local owner env file must publish the exact reconciled temporary password'
    )
    assert.ok(
      reconcileUpserts.some(
        (e) => e.key === 'BACKOFFICE_OWNER_PASSWORD_HASH' && e.value === stagedHash
      ),
      'Vercel env sync must receive the exact reconciled password hash'
    )
    const reconciledLocalStore = JSON.parse(readFileSync(storePath, 'utf8')) as {
      revokedStaffBefore?: Record<string, number>
    }
    assert.ok(
      Number(reconciledLocalStore.revokedStaffBefore?.bo_owner_03) > 0,
      'reconciliation must populate revokedStaffBefore for retiredOwnerIds'
    )

    // Superseded pending-owner.json (owner already changed password to permanent hash in live Redis) must NOT resurrect stale temp password and must be cleaned up after Vercel sync
    const permanentSuccessorHash = 'scrypt$16384$8$1$permsuccsalt$permsucchash'
    writeFileSync(
      pendingJournalPath,
      JSON.stringify({
        version: 1,
        operationId: 'op_stale_superseded',
        ownerEmail: 'successor@acme.dev',
        ownerId: 'bo_owner_04',
        tempPassword: stagedTempPw,
        passwordHash: stagedHash,
        totpSecretHex: 'c'.repeat(40),
        preserveSameOwnerSecurity: false,
        retiredOwnerIds: ['bo_owner_03'],
        createdAtMs: Date.now()
      }),
      'utf8'
    )
    const supersededUpserts: Array<{ key: string; value: string }> = []
    let evalCalledOnSuperseded = false
    const supersededFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.includes('/env?upsert=true') && method === 'POST') {
        const parsed = JSON.parse(String(init?.body || '{}')) as { key: string; value: string }
        supersededUpserts.push({ key: parsed.key, value: parsed.value })
        return new Response(JSON.stringify({ created: true }), { status: 200 })
      }
      if (url === 'https://fast.upstash.io/pipeline' && method === 'POST') {
        return new Response(
          JSON.stringify([
            {
              result: [
                'bo_owner_04',
                JSON.stringify({
                  id: 'bo_owner_04',
                  email: 'successor@acme.dev',
                  role: 'superadmin',
                  passwordHash: permanentSuccessorHash,
                  mustChangePassword: false,
                  totpSecretHex: 'c'.repeat(40)
                })
              ]
            },
            { result: ['bo_owner_01', 'bo_owner_02', 'bo_owner_03', 'bo_staff_9'] }
          ]),
          { status: 200 }
        )
      }
      if (url === 'https://fast.upstash.io' && method === 'POST') {
        evalCalledOnSuperseded = true
        return new Response(JSON.stringify({ result: 'OK' }), { status: 200 })
      }
      return mockFetch(input, init)
    }

    await runVercelWorkflow({
      cwd: workDir,
      repo: 'acme/acme-saas',
      projectName: 'acme-saas',
      dbProvider: 'none',
      yes: true,
      openBrowser: false,
      fetchFn: supersededFetch,
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_bo_test',
        UPSTASH_REDIS_REST_URL: 'https://fast.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 'AX_upstash_test',
        BACKOFFICE_OWNER_EMAIL: 'successor@acme.dev'
      }
    })
    assert.equal(evalCalledOnSuperseded, false)
    assert.equal(
      existsSync(pendingJournalPath),
      false,
      'obsolete pending-owner.json must be removed once live permanent credentials sync to Vercel'
    )
    assert.ok(
      supersededUpserts.some(
        (e) => e.key === 'BACKOFFICE_OWNER_PASSWORD_HASH' && e.value === permanentSuccessorHash
      ),
      'must keep live permanent passwordHash instead of resurrecting superseded pending-owner.json hash'
    )

    // Custom BACKOFFICE_STAFF_STORE_PATH and <repo>/apps/backoffice cwd normalization parity with bootstrap-backoffice-owner.mjs
    rmSync(join(workDir, '.env.backoffice-owner.local'), { force: true })
    const customStoreRelPath = 'custom-backoffice-staff.json'
    const customStoreAbsPath = join(workDir, customStoreRelPath)
    const customPermanentHash = 'scrypt$16384$8$1$customsalt$customhash'
    writeFileSync(
      customStoreAbsPath,
      JSON.stringify({
        staff: [
          {
            id: 'bo_owner_01',
            email: 'custom-owner@acme.dev',
            role: 'superadmin',
            passwordHash: customPermanentHash,
            mustChangePassword: false,
            totpSecretHex: 'd'.repeat(40)
          }
        ],
        removedStaffIds: []
      }),
      'utf8'
    )
    const customPathUpserts: Array<{ key: string; value: string }> = []
    const customPathFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.includes('/env?upsert=true') && method === 'POST') {
        const parsed = JSON.parse(String(init?.body || '{}')) as { key: string; value: string }
        customPathUpserts.push({ key: parsed.key, value: parsed.value })
        return new Response(JSON.stringify({ created: true }), { status: 200 })
      }
      return mockFetch(input, init)
    }
    await runVercelWorkflow({
      cwd: join(workDir, 'apps', 'backoffice'),
      repo: 'acme/acme-saas',
      projectName: 'acme-saas',
      dbProvider: 'none',
      yes: true,
      openBrowser: false,
      fetchFn: customPathFetch,
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_bo_test',
        BACKOFFICE_OWNER_EMAIL: 'custom-owner@acme.dev',
        BACKOFFICE_STAFF_STORE_PATH: customStoreRelPath
      }
    })
    assert.ok(
      customPathUpserts.some(
        (e) => e.key === 'BACKOFFICE_OWNER_PASSWORD_HASH' && e.value === customPermanentHash
      ),
      'runVercelWorkflow invoked from apps/backoffice must normalize workspace root and honor BACKOFFICE_STAFF_STORE_PATH'
    )

    // Deferred pending-owner.json cleanup must NOT delete a newer operation's journal written while Vercel env sync was in flight
    const concurrentOpId = 'op_concurrent_newer_bootstrap'
    writeFileSync(
      pendingJournalPath,
      JSON.stringify({
        version: 1,
        operationId: 'op_earlier_run',
        ownerEmail: 'successor@acme.dev',
        ownerId: 'bo_owner_04',
        tempPassword: stagedTempPw,
        passwordHash: stagedHash,
        totpSecretHex: 'c'.repeat(40),
        preserveSameOwnerSecurity: false,
        retiredOwnerIds: ['bo_owner_03'],
        createdAtMs: Date.now()
      }),
      'utf8'
    )
    let swappedJournalDuringSync = false
    const concurrentJournalFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.includes('/env?upsert=true') && method === 'POST') {
        if (!swappedJournalDuringSync) {
          swappedJournalDuringSync = true
          writeFileSync(
            pendingJournalPath,
            JSON.stringify({
              version: 1,
              operationId: concurrentOpId,
              ownerEmail: 'successor@acme.dev',
              ownerId: 'bo_owner_05',
              tempPassword: 'NewerBootstrapPassword2026',
              passwordHash: 'scrypt$16384$8$1$newersalt$newerhash',
              totpSecretHex: 'e'.repeat(40),
              preserveSameOwnerSecurity: false,
              retiredOwnerIds: ['bo_owner_04'],
              createdAtMs: Date.now()
            }),
            'utf8'
          )
        }
        return new Response(JSON.stringify({ created: true }), { status: 200 })
      }
      return reconcileMockFetch(input, init)
    }
    await runVercelWorkflow({
      cwd: workDir,
      repo: 'acme/acme-saas',
      projectName: 'acme-saas',
      dbProvider: 'none',
      yes: true,
      openBrowser: false,
      fetchFn: concurrentJournalFetch,
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_bo_test',
        UPSTASH_REDIS_REST_URL: 'https://fast.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 'AX_upstash_test',
        BACKOFFICE_OWNER_EMAIL: 'successor@acme.dev'
      }
    })
    assert.equal(
      existsSync(pendingJournalPath),
      true,
      'earlier run cleanup must preserve pending-owner.json when a newer operationId replaced it'
    )
    const preservedJournal = JSON.parse(readFileSync(pendingJournalPath, 'utf8')) as {
      operationId?: string
    }
    assert.equal(preservedJournal.operationId, concurrentOpId)

    // Custom BACKOFFICE_STAFF_STORE_PATH must anchor its recovery journal under root .eggy-backoffice-staff.json.* (excluded from Coolify/Docker images) rather than inside custom subdirectories
    const { createHash } = await import('node:crypto')
    const customSubStoreRel = join('data', 'isolated-staff.json')
    const customSubStoreAbs = join(workDir, customSubStoreRel)
    mkdirSync(join(workDir, 'data'), { recursive: true })
    const expectedRootJournalPath = join(
      workDir,
      `.eggy-backoffice-staff.json.pending-owner.${createHash('sha256').update(customSubStoreAbs).digest('hex').slice(0, 12)}.json`
    )
    const customJournalFailFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url === 'https://fast.upstash.io/pipeline' && method === 'POST') {
        return new Response(JSON.stringify([{ result: [] }, { result: [] }]), { status: 200 })
      }
      if (url === 'https://fast.upstash.io' && method === 'POST') {
        return new Response(JSON.stringify({ error: '' }), { status: 503 })
      }
      return mockFetch(input, init)
    }
    await assert.rejects(
      () =>
        runVercelWorkflow({
          cwd: workDir,
          repo: 'acme/acme-saas',
          projectName: 'acme-saas',
          dbProvider: 'none',
          yes: true,
          openBrowser: false,
          fetchFn: customJournalFailFetch,
          exec: (() => '') as ExecRunner,
          env: {
            VERCEL_TOKEN: 'vtok_bo_test',
            UPSTASH_REDIS_REST_URL: 'https://fast.upstash.io',
            UPSTASH_REDIS_REST_TOKEN: 'AX_upstash_test',
            BACKOFFICE_OWNER_EMAIL: 'custom-journal@acme.dev',
            BACKOFFICE_STAFF_STORE_PATH: customSubStoreRel
          }
        }),
      /Upstash Redis owner bootstrap sync failed/
    )
    assert.equal(
      existsSync(`${customSubStoreAbs}.pending-owner.json`),
      false,
      'must NOT write plaintext pending-owner journal inside custom subdirectory'
    )
    assert.equal(
      existsSync(expectedRootJournalPath),
      true,
      'must anchor custom-store pending-owner journal at root under .eggy-backoffice-staff.json.*'
    )

    // Inline # comment in .env + legacy ad05d8e <customStore>.pending-owner.json must migrate and clean up without leaving plaintext in custom subdirectory
    rmSync(expectedRootJournalPath, { force: true })
    const legacyCustomJournalPath = `${customSubStoreAbs}.pending-owner.json`
    const legacyHash =
      'scrypt$16384$8$1$00112233445566778899aabbccddeeff$11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff'
    writeFileSync(
      join(workDir, '.env'),
      `BACKOFFICE_STAFF_STORE_PATH=${customSubStoreRel} # inline comment\n`,
      'utf8'
    )
    writeFileSync(
      legacyCustomJournalPath,
      JSON.stringify({
        operationId: 'legacy-cli-op-1',
        ownerEmail: 'custom-journal@acme.dev',
        tempPassword: 'LegacyCliPassword123',
        passwordHash: legacyHash,
        totpSecretHex: '0123456789abcdef0123456789abcdef01234567'
      }),
      'utf8'
    )
    await runVercelWorkflow({
      cwd: workDir,
      repo: 'acme/acme-saas',
      projectName: 'acme-saas',
      dbProvider: 'none',
      yes: true,
      openBrowser: false,
      fetchFn: mockFetch,
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_bo_test',
        BACKOFFICE_OWNER_EMAIL: 'custom-journal@acme.dev'
      }
    })
    assert.equal(
      existsSync(legacyCustomJournalPath),
      false,
      'must remove legacy ad05d8e pending-owner journal from custom subdirectory'
    )
    assert.equal(
      existsSync(`${customSubStoreAbs} # inline comment`),
      false,
      'must strip inline comment from BACKOFFICE_STAFF_STORE_PATH in .env'
    )
    assert.equal(existsSync(customSubStoreAbs), true)
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
})
