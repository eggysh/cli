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
    if (method === 'GET' && url.includes('/v1/projects/eggy-web/env/env_legacy_1')) {
      return new Response(JSON.stringify({ id: 'env_legacy_1', key: 'SLACK_BOT_TOKEN', value: fakeBotTok }), {
        status: 200
      })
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
      if (url.startsWith('https://api.vercel.com/v10/projects/') && url.includes('/env') && method === 'GET') {
        return new Response(JSON.stringify({ envs: [] }), { status: 200 })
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
      if (url.startsWith('https://api.vercel.com/v10/projects/') && url.includes('/env') && method === 'GET') {
        return new Response(JSON.stringify({ envs: [] }), { status: 200 })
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

test('eggy vercel refuses owner replacement against populated Upstash store, reuses active Upstash owner, and atomically retires prior local owners with nested dirs & empty dotenv overrides', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'eggy-vercel-bo-local-atomic-'))
  try {
    mkdirSync(join(workDir, 'apps', 'backoffice'), { recursive: true })
    const storePath = join(workDir, '.eggy-backoffice-staff.json')
    const webauthnPath = `${storePath}.webauthn.json`
    writeFileSync(
      storePath,
      JSON.stringify({
        staff: [
          {
            id: 'bo_owner_01',
            email: 'old-owner@acme.dev',
            role: 'superadmin',
            passwordHash: 'scrypt$16384$8$1$aa$bb'
          },
          {
            id: 'bo_staff_9',
            email: 'promoted@acme.dev',
            role: 'support',
            passwordHash: 'scrypt$16384$8$1$cc$dd'
          }
        ],
        removedStaffIds: ['bo_owner_02']
      }),
      'utf8'
    )
    writeFileSync(
      webauthnPath,
      JSON.stringify({
        bo_owner_01: [{ id: 'cred_old_owner', credentialId: 'cred_old_owner', counter: 1 }],
        bo_staff_9: [{ id: 'cred_staff_9', credentialId: 'cred_staff_9', counter: 2 }]
      }),
      'utf8'
    )
    let sawUpstashStaffMutation = false
    let upstashPipelineData: Array<{ result: unknown }> = [
      {
        result: [
          'bo_owner_01',
          JSON.stringify({
            id: 'bo_owner_01',
            email: 'old-owner@acme.dev',
            role: 'superadmin',
            passwordHash: 'scrypt$16384$8$1$upstashsalt$upstashhash',
            totpSecretHex: 'e'.repeat(40)
          })
        ]
      },
      { result: [] },
      { result: [] },
      { result: null },
      { result: [] }
    ]

    let mockUpstashLeaseRow: {
      id: string
      key: string
      value: string
      type: string
      target: string[]
    } | null = null
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url === 'https://api.vercel.com/v2/user') {
        return new Response(JSON.stringify({ user: { username: 'acme' } }), { status: 200 })
      }
      if (url.includes('/env/env_mock_upstash_lease') && method === 'PATCH') {
        const body = JSON.parse(String(init?.body || '{}')) as { value?: string }
        if (mockUpstashLeaseRow && typeof body.value === 'string') {
          mockUpstashLeaseRow = { ...mockUpstashLeaseRow, value: body.value }
          return new Response(JSON.stringify({ id: 'env_mock_upstash_lease' }), { status: 200 })
        }
        return new Response(JSON.stringify({ error: { message: 'not_found' } }), { status: 404 })
      }
      if (url.includes('/env/env_mock_upstash_lease') && method === 'DELETE') {
        mockUpstashLeaseRow = null
        return new Response(JSON.stringify({ deleted: 'env_mock_upstash_lease' }), { status: 200 })
      }
      if (
        (url.startsWith('https://api.vercel.com/v10/projects/') ||
          url.startsWith('https://api.vercel.com/v9/projects/')) &&
        url.includes('/env') &&
        method === 'GET'
      ) {
        return new Response(
          JSON.stringify({ envs: mockUpstashLeaseRow ? [mockUpstashLeaseRow] : [] }),
          { status: 200 }
        )
      }
      if (
        url.startsWith('https://api.vercel.com/v10/projects/') &&
        url.includes('/env') &&
        !url.includes('upsert=true') &&
        method === 'POST'
      ) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          key: string
          value: string
          type: string
          target: string[]
        }
        if (body.key === 'EGGY_BACKOFFICE_UPSTASH_SYNC_LEASE') {
          if (mockUpstashLeaseRow) {
            return new Response(JSON.stringify({ error: { code: 'ENV_CONFLICT' } }), { status: 409 })
          }
          mockUpstashLeaseRow = { id: 'env_mock_upstash_lease', ...body }
          return new Response(JSON.stringify({ id: 'env_mock_upstash_lease' }), { status: 200 })
        }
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
        const cmds = JSON.parse(String(init?.body || '[]')) as Array<string[]>
        if (cmds.some((cmd) => !['HGETALL', 'SMEMBERS', 'GET'].includes(String(cmd[0] || '')))) {
          sawUpstashStaffMutation = true
        }
        return new Response(JSON.stringify(upstashPipelineData), { status: 200 })
      }
      if (new URL(url).origin === 'https://fast.upstash.io' && method === 'POST') {
        sawUpstashStaffMutation = true
        return new Response(JSON.stringify({ result: 'OK' }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }

    // 1. Populated Upstash store MUST refuse owner replacement instead of mutating local files and claiming readiness
    const beforeUpstashRejectRaw = readFileSync(storePath, 'utf8')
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
            UPSTASH_REDIS_REST_URL: 'https://fast.upstash.io',
            UPSTASH_REDIS_REST_TOKEN: 'AX_upstash_test',
            BACKOFFICE_OWNER_EMAIL: 'promoted@acme.dev'
          }
        }),
      /Cannot replace or retire Backoffice owner via 'eggy vercel' while the deployment's Upstash Redis store is already populated/
    )
    assert.equal(sawUpstashStaffMutation, false, 'eggy vercel must never mutate hosted Upstash Redis staff records directly')
    assert.equal(readFileSync(storePath, 'utf8'), beforeUpstashRejectRaw, 'rejected Upstash replacement must leave local store untouched')

    // 1b. Idempotent same-owner run against populated Upstash reuses Upstash's authoritative hash without local overwrite
    const upstashSameOwnerUpserts: Array<{ key: string; value: string }> = []
    const upstashSameOwnerRes = await runVercelWorkflow({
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
          upstashSameOwnerUpserts.push({ key: parsed.key, value: parsed.value })
          return new Response(JSON.stringify({ created: true }), { status: 200 })
        }
        return mockFetch(input, init)
      },
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_bo_test',
        UPSTASH_REDIS_REST_URL: 'https://fast.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 'AX_upstash_test',
        BACKOFFICE_OWNER_EMAIL: 'old-owner@acme.dev'
      }
    })
    assert.equal(upstashSameOwnerRes.thirdPartyReadiness.backofficeOwnerBootstrapped, true)
    assert.ok(
      upstashSameOwnerUpserts.some(
        (e) =>
          e.key === 'BACKOFFICE_OWNER_PASSWORD_HASH' &&
          e.value === 'scrypt$16384$8$1$upstashsalt$upstashhash'
      )
    )

    // 2. File-backed deployment (no Upstash) atomically retires prior local owner IDs & passkeys
    upstashPipelineData = [{ result: [] }, { result: [] }, { result: [] }, { result: null }, { result: [] }]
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
        BACKOFFICE_OWNER_EMAIL: 'promoted@acme.dev'
      }
    })

    const snap = JSON.parse(readFileSync(storePath, 'utf8')) as {
      staff: Array<{ id: string; email: string; role: string; username: string }>
      removedStaffIds: string[]
      revokedStaffBefore: Record<string, number>
    }
    assert.equal(snap.staff.length, 1)
    assert.equal(snap.staff[0]?.id, 'bo_owner_03', 'must avoid active bo_owner_01 and retired bo_owner_02')
    assert.equal(snap.staff[0]?.email, 'promoted@acme.dev')
    assert.equal(snap.staff[0]?.role, 'superadmin')
    assert.equal(snap.staff[0]?.username, 'owner')
    assert.ok(snap.removedStaffIds.includes('bo_owner_01'))
    assert.ok(snap.removedStaffIds.includes('bo_owner_02'))
    assert.ok(snap.removedStaffIds.includes('bo_staff_9'))
    assert.ok(Number(snap.revokedStaffBefore.bo_owner_01) > 0)
    const prunedWa = JSON.parse(readFileSync(webauthnPath, 'utf8')) as Record<string, unknown>
    assert.equal(Object.prototype.hasOwnProperty.call(prunedWa, 'bo_owner_01'), false)
    assert.equal(Object.prototype.hasOwnProperty.call(prunedWa, 'bo_staff_9'), false)

    // Idempotent re-run with permanent local owner password & invited superadmin colleague preserves permanent passwordHash
    const permanentHash = 'scrypt$16384$8$1$permanent$hashvalue'
    writeFileSync(
      storePath,
      JSON.stringify({
        staff: [
          {
            id: 'bo_owner_03',
            email: 'promoted@acme.dev',
            role: 'superadmin',
            passwordHash: permanentHash,
            mustChangePassword: false,
            totpEnabled: true,
            totpSecretHex: 'f'.repeat(40)
          },
          {
            id: 'bo_cto_777',
            email: 'cto@acme.dev',
            role: 'superadmin',
            passwordHash: 'scrypt$16384$8$1$ee$ff'
          }
        ],
        removedStaffIds: ['bo_owner_01', 'bo_owner_02', 'bo_staff_9']
      }),
      'utf8'
    )
    const upsertedOnRerun: Array<{ key: string; value: string }> = []
    const rerunMockFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.includes('/env?upsert=true') && method === 'POST') {
        const parsed = JSON.parse(String(init?.body || '{}')) as { key: string; value: string }
        upsertedOnRerun.push({ key: parsed.key, value: parsed.value })
        return new Response(JSON.stringify({ created: true }), { status: 200 })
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
        BACKOFFICE_OWNER_EMAIL: 'promoted@acme.dev',
        BACKOFFICE_OWNER_PASSWORD_HASH: 'not-a-valid-scrypt-placeholder'
      }
    })
    assert.ok(
      upsertedOnRerun.some(
        (e) => e.key === 'BACKOFFICE_OWNER_PASSWORD_HASH' && e.value === permanentHash
      ),
      'permanent passwordHash from local store must override stale .env.backoffice-owner.local temp hash and invalid non-scrypt$ env placeholder'
    )
    assert.ok(
      upsertedOnRerun.some((e) => e.key === 'BACKOFFICE_OWNER_ID' && e.value === 'bo_owner_03'),
      'rotated owner ID bo_owner_03 from durable store must be synced via BACKOFFICE_OWNER_ID'
    )

    // Custom BACKOFFICE_STAFF_STORE_PATH and <repo>/apps/backoffice cwd normalization + inline # comment stripping in .env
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
    const customPathUpserts: Array<{ key: string; value: string; target?: string[] }> = []
    const customPathFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.includes('/env?upsert=true') && method === 'POST') {
        const parsed = JSON.parse(String(init?.body || '{}')) as {
          key: string
          value: string
          target?: string[]
        }
        customPathUpserts.push({ key: parsed.key, value: parsed.value, target: parsed.target })
        return new Response(JSON.stringify({ created: true }), { status: 200 })
      }
      return mockFetch(input, init)
    }
    const existingBoVercelJson = join(workDir, 'apps', 'backoffice', 'vercel.json')
    const boVercelSeed = '{\n  "framework": "nextjs"\n}\n'
    writeFileSync(existingBoVercelJson, boVercelSeed, 'utf8')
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
        (e) =>
          e.key === 'BACKOFFICE_OWNER_PASSWORD_HASH' &&
          e.value === customPermanentHash &&
          Array.isArray(e.target) &&
          e.target.length === 1 &&
          e.target[0] === 'production'
      ),
      'runVercelWorkflow invoked from apps/backoffice must normalize workspace root, honor BACKOFFICE_STAFF_STORE_PATH, and scope owner credentials strictly to production'
    )
    assert.equal(
      readFileSync(existingBoVercelJson, 'utf8'),
      boVercelSeed,
      'invoking runVercelWorkflow from apps/backoffice must preserve apps/backoffice/vercel.json untouched'
    )
    assert.equal(
      existsSync(join(workDir, '.github', 'workflows', 'vercel-deploy.yml')),
      true,
      'invoking runVercelWorkflow from apps/backoffice must scaffold deployment files at the repository root'
    )
    assert.equal(
      existsSync(join(workDir, 'apps', 'backoffice', '.github')),
      false,
      'invoking runVercelWorkflow from apps/backoffice must not write .github inside apps/backoffice'
    )

    // Nested BACKOFFICE_STAFF_STORE_PATH must auto-create parent directory before acquiring lock (without pre-existing data/ dir)
    const customSubStoreRel = join('nested-auto-dir', 'isolated-staff.json')
    const customSubStoreAbs = join(workDir, customSubStoreRel)
    writeFileSync(
      join(workDir, '.env'),
      `BACKOFFICE_STAFF_STORE_PATH=${customSubStoreRel} # inline comment\n`,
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
      existsSync(`${customSubStoreAbs} # inline comment`),
      false,
      'must strip inline comment from BACKOFFICE_STAFF_STORE_PATH in .env'
    )
    assert.equal(existsSync(customSubStoreAbs), true)

    // Empty .env.local override must clear lower-priority .env BACKOFFICE_STAFF_STORE_PATH and select default .eggy-backoffice-staff.json
    rmSync(join(workDir, '.env.backoffice-owner.local'), { force: true })
    rmSync(storePath, { force: true })
    writeFileSync(join(workDir, '.env'), 'BACKOFFICE_STAFF_STORE_PATH=never-selected/staff.json\n', 'utf8')
    writeFileSync(join(workDir, '.env.local'), 'BACKOFFICE_STAFF_STORE_PATH=\n', 'utf8')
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
        BACKOFFICE_OWNER_EMAIL: 'empty-override@acme.dev'
      }
    })
    assert.equal(existsSync(join(workDir, 'never-selected', 'staff.json')), false)
    assert.equal(existsSync(storePath), true, 'empty .env.local override must fall back to default .eggy-backoffice-staff.json')

    // Deployment-stage dotenv chain: .env.production.local must win over .env.development.local when NODE_ENV is unset
    rmSync(join(workDir, '.env.backoffice-owner.local'), { force: true })
    rmSync(join(workDir, '.env'), { force: true })
    rmSync(join(workDir, '.env.local'), { force: true })
    writeFileSync(join(workDir, '.env.development.local'), 'BACKOFFICE_STAFF_STORE_PATH=dev-only/staff.json\n', 'utf8')
    writeFileSync(join(workDir, '.env.production.local'), 'BACKOFFICE_STAFF_STORE_PATH=prod-selected/staff.json\n', 'utf8')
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
        BACKOFFICE_OWNER_EMAIL: 'prod-stage@acme.dev'
      }
    })
    assert.equal(existsSync(join(workDir, 'prod-selected', 'staff.json')), true)
    assert.equal(existsSync(join(workDir, 'dev-only', 'staff.json')), false)
    rmSync(join(workDir, '.env.development.local'), { force: true })
    rmSync(join(workDir, '.env.production.local'), { force: true })
    rmSync(join(workDir, 'prod-selected'), { recursive: true, force: true })

    // Unexported workspace .env.local Upstash credentials must NOT silently assume authority over hosted Production Backoffice or publish to Preview
    rmSync(join(workDir, '.env'), { force: true })
    rmSync(join(workDir, '.env.backoffice-owner.local'), { force: true })
    rmSync(storePath, { force: true })
    const dotenvUpstashUrl = 'https://dotenv-redis.upstash.io'
    const dotenvUpstashToken = 'dotenv_upstash_tok_123456'
    writeFileSync(
      join(workDir, '.env.local'),
      `UPSTASH_REDIS_REST_URL=${dotenvUpstashUrl}\nUPSTASH_REDIS_REST_TOKEN=${dotenvUpstashToken}\n`,
      'utf8'
    )
    let contactedUnapprovedDotenvUpstash = false
    const dotenvUpstashUpserts: Array<{ key: string; value: string; target?: string[] }> = []
    const dotenvUpstashFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url === `${dotenvUpstashUrl}/pipeline` && method === 'POST') {
        contactedUnapprovedDotenvUpstash = true
      }
      if (url.includes('/env?upsert=true') && method === 'POST') {
        const parsed = JSON.parse(String(init?.body || '{}')) as {
          key: string
          value: string
          target?: string[]
        }
        dotenvUpstashUpserts.push({ key: parsed.key, value: parsed.value, target: parsed.target })
        return new Response(JSON.stringify({ created: true }), { status: 200 })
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
      fetchFn: dotenvUpstashFetch,
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_bo_test',
        BACKOFFICE_OWNER_EMAIL: 'upstash-dotenv@acme.dev'
      }
    })
    assert.equal(
      contactedUnapprovedDotenvUpstash,
      false,
      'unexported .env.local Upstash store must not silently govern hosted Production Backoffice'
    )
    assert.equal(
      dotenvUpstashUpserts.some((e) => e.key === 'UPSTASH_REDIS_REST_URL'),
      false,
      'unexported .env.local Upstash URL must not be published to hosted Vercel Production/Preview'
    )

    // .env.development.local Redis credentials must NEVER be synced to Vercel production/preview when NODE_ENV is unset; .env.production.local takes precedence
    rmSync(join(workDir, '.env.local'), { force: true })
    rmSync(join(workDir, '.env.backoffice-owner.local'), { force: true })
    rmSync(storePath, { force: true })
    const devOnlyUpstashUrl = 'https://dev-only-redis.upstash.io'
    const prodDotEnvUpstashUrl = 'https://prod-dotenv-redis.upstash.io'
    writeFileSync(
      join(workDir, '.env.development.local'),
      `UPSTASH_REDIS_REST_URL=${devOnlyUpstashUrl}\nUPSTASH_REDIS_REST_TOKEN=dev_tok_never_prod\n`,
      'utf8'
    )
    writeFileSync(
      join(workDir, '.env.production.local'),
      `UPSTASH_REDIS_REST_URL=${prodDotEnvUpstashUrl}\nUPSTASH_REDIS_REST_TOKEN=prod_tok_ok\n`,
      'utf8'
    )
    const prodDotEnvUpserts: Array<{ key: string; value: string }> = []
    let sawDevUpstashCall = false
    const prodDotEnvFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      let reqOrigin = ''
      try {
        reqOrigin = new URL(url).origin
      } catch {
        reqOrigin = ''
      }
      if (reqOrigin === new URL(devOnlyUpstashUrl).origin) {
        sawDevUpstashCall = true
      }
      if (url === `${prodDotEnvUpstashUrl}/pipeline` && method === 'POST') {
        return new Response(
          JSON.stringify([
            {
              result: [
                'bo_owner_09',
                JSON.stringify({
                  id: 'bo_owner_09',
                  email: 'prod-dotenv@acme.dev',
                  role: 'superadmin',
                  passwordHash: permanentHash,
                  totpSecretHex: 'd'.repeat(40)
                })
              ]
            },
            { result: [] },
            { result: [] },
            { result: null },
            { result: [] }
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      }
      if (url.includes('/env?upsert=true') && method === 'POST') {
        const parsed = JSON.parse(String(init?.body || '{}')) as { key: string; value: string }
        prodDotEnvUpserts.push({ key: parsed.key, value: parsed.value })
        return new Response(JSON.stringify({ created: true }), { status: 200 })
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
      fetchFn: prodDotEnvFetch,
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_bo_test',
        BACKOFFICE_OWNER_EMAIL: 'prod-dotenv@acme.dev'
      }
    })
    assert.equal(sawDevUpstashCall, false, '.env.development.local Upstash must never be contacted for Vercel deployment')
    assert.ok(
      prodDotEnvUpserts.some((e) => e.key === 'UPSTASH_REDIS_REST_URL' && e.value === prodDotEnvUpstashUrl),
      '.env.production.local Upstash URL must be synced when NODE_ENV is unset'
    )
    assert.ok(
      !prodDotEnvUpserts.some((e) => e.value === devOnlyUpstashUrl),
      'development-only Upstash URL must never be synced to Vercel'
    )
    rmSync(join(workDir, '.env.development.local'), { force: true })
    rmSync(join(workDir, '.env.production.local'), { force: true })

    // Generic .env.local Upstash credentials must NOT overwrite Vercel's already-configured production Upstash connection
    writeFileSync(
      join(workDir, '.env.local'),
      `UPSTASH_REDIS_REST_URL=${devOnlyUpstashUrl}\nUPSTASH_REDIS_REST_TOKEN=local_tok\n`,
      'utf8'
    )
    const remoteProdUpstashFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.includes('/v10/projects/') && url.includes('/env') && method === 'GET') {
        return new Response(
          JSON.stringify([
            { id: 'env_p1', key: 'UPSTASH_REDIS_REST_URL', target: ['production'] },
            { id: 'env_p2', key: 'UPSTASH_REDIS_REST_TOKEN', target: ['production'] }
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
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
          fetchFn: remoteProdUpstashFetch,
          exec: (() => '') as ExecRunner,
          env: {
            VERCEL_TOKEN: 'vtok_bo_test',
            BACKOFFICE_OWNER_EMAIL: 'cannot-override-prod@acme.dev'
          }
        }),
      /already has UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN configured/
    )
    rmSync(join(workDir, '.env.local'), { force: true })

    // Dockerfile.dockerignore override without exclusion must fail closed even if .dockerignore excludes the store
    rmSync(join(workDir, '.env.local'), { force: true })
    writeFileSync(join(workDir, 'Dockerfile'), 'FROM node:24-alpine\nCOPY . .\n', 'utf8')
    writeFileSync(
      join(workDir, '.dockerignore'),
      'private/override-staff.json\nprivate/override-staff.json.*\n',
      'utf8'
    )
    writeFileSync(join(workDir, 'Dockerfile.dockerignore'), '.git\nnode_modules\n', 'utf8')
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
            BACKOFFICE_OWNER_EMAIL: 'override-check@acme.dev',
            BACKOFFICE_STAFF_STORE_PATH: 'private/override-staff.json'
          }
        }),
      /Dockerfile\.dockerignore does not exclude/
    )
    rmSync(join(workDir, 'Dockerfile.dockerignore'), { force: true })
    rmSync(join(workDir, '.dockerignore'), { force: true })
    rmSync(join(workDir, 'Dockerfile'), { force: true })

    // Documented flat-array response from Vercel /v10/projects/{id}/env detects hosted Upstash & fails closed on unrecognized shape
    const flatArrayUpstashFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.includes('/v10/projects/') && url.includes('/env') && method === 'GET') {
        return new Response(
          JSON.stringify([
            { id: 'env_u1', key: 'UPSTASH_REDIS_REST_URL', target: ['production', 'preview'] },
            { id: 'env_u2', key: 'UPSTASH_REDIS_REST_TOKEN', target: ['production', 'preview'] }
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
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
          fetchFn: flatArrayUpstashFetch,
          exec: (() => '') as ExecRunner,
          env: {
            VERCEL_TOKEN: 'vtok_bo_test',
            BACKOFFICE_OWNER_EMAIL: 'flat-array-blocked@acme.dev'
          }
        }),
      /already has UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN configured/
    )

    // Development-only or branch-scoped remote Upstash keys must NOT block unscoped production/preview provisioning
    rmSync(join(workDir, '.env.backoffice-owner.local'), { force: true })
    rmSync(storePath, { force: true })
    const devAndBranchUpstashFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.includes('/v10/projects/') && url.includes('/env') && method === 'GET') {
        return new Response(
          JSON.stringify([
            { id: 'env_d1', key: 'UPSTASH_REDIS_REST_URL', target: ['development'] },
            { id: 'env_d2', key: 'UPSTASH_REDIS_REST_TOKEN', target: ['development'] },
            { id: 'env_b1', key: 'UPSTASH_REDIS_REST_URL', target: ['preview'], gitBranch: 'feat/sandbox' },
            { id: 'env_b2', key: 'UPSTASH_REDIS_REST_TOKEN', target: ['preview'], gitBranch: 'feat/sandbox' }
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      }
      return mockFetch(input, init)
    }
    const devScopeRes = await runVercelWorkflow({
      cwd: workDir,
      repo: 'acme/acme-saas',
      projectName: 'acme-saas',
      dbProvider: 'none',
      yes: true,
      openBrowser: false,
      fetchFn: devAndBranchUpstashFetch,
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_bo_test',
        BACKOFFICE_OWNER_EMAIL: 'prod-unblocked@acme.dev'
      }
    })
    assert.equal(devScopeRes.thirdPartyReadiness.backofficeOwnerBootstrapped, true)
    const malformedEnvFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.includes('/v10/projects/') && url.includes('/env') && method === 'GET') {
        return new Response(JSON.stringify({ unexpected: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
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
          fetchFn: malformedEnvFetch,
          exec: (() => '') as ExecRunner,
          env: {
            VERCEL_TOKEN: 'vtok_bo_test',
            BACKOFFICE_OWNER_EMAIL: 'malformed-env@acme.dev'
          }
        }),
      /unrecognized environment-variable response format/
    )

    // Cross-process provisioning lock serializes owner replacement through hosted Vercel env sync (Run A delayed notification cannot overwrite Run B)
    rmSync(join(workDir, '.env.backoffice-owner.local'), { force: true })
    rmSync(storePath, { force: true })
    const latestHostedEnv = new Map<string, string>()
    let resendSignalResolve: (() => void) | null = null
    const runAInResend = new Promise<void>((r) => {
      resendSignalResolve = r
    })
    const serializedFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url === 'https://api.resend.com/emails' && method === 'POST') {
        const body = String(init?.body || '')
        if (body.includes('owner-a@acme.dev')) {
          resendSignalResolve?.()
          await new Promise((r) => setTimeout(r, 80))
        }
        return new Response(JSON.stringify({ id: 'email_serialized' }), { status: 200 })
      }
      if (url.includes('/env?upsert=true') && method === 'POST') {
        const parsed = JSON.parse(String(init?.body || '{}')) as { key: string; value: string }
        latestHostedEnv.set(parsed.key, parsed.value)
        return new Response(JSON.stringify({ created: true }), { status: 200 })
      }
      return mockFetch(input, init)
    }
    const runA = runVercelWorkflow({
      cwd: workDir,
      repo: 'acme/acme-saas',
      projectName: 'acme-saas',
      dbProvider: 'none',
      yes: true,
      openBrowser: false,
      fetchFn: serializedFetch,
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_bo_test',
        RESEND_API_KEY: 're_serialized_test',
        RESEND_FROM_EMAIL: 'noreply@acme.dev',
        BACKOFFICE_OWNER_EMAIL: 'owner-a@acme.dev'
      }
    })
    await runAInResend
    const runB = runVercelWorkflow({
      cwd: workDir,
      repo: 'acme/acme-saas',
      projectName: 'acme-saas',
      dbProvider: 'none',
      yes: true,
      openBrowser: false,
      fetchFn: serializedFetch,
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_bo_test',
        BACKOFFICE_OWNER_EMAIL: 'owner-b@acme.dev'
      }
    })
    await Promise.all([runA, runB])
    const finalDiskSnap = JSON.parse(readFileSync(storePath, 'utf8')) as {
      staff: Array<{ id: string; email: string; passwordHash: string }>
    }
    assert.equal(finalDiskSnap.staff[0]?.email, 'owner-b@acme.dev')
    assert.equal(
      latestHostedEnv.get('BACKOFFICE_OWNER_EMAIL'),
      'owner-b@acme.dev',
      'serialized provisioning lock must prevent earlier delayed Run A from overwriting Run B hosted owner email'
    )
    assert.equal(
      latestHostedEnv.get('BACKOFFICE_OWNER_ID'),
      finalDiskSnap.staff[0]?.id,
      'serialized provisioning lock must keep hosted BACKOFFICE_OWNER_ID aligned with latest committed owner'
    )
    assert.equal(
      latestHostedEnv.get('BACKOFFICE_OWNER_PASSWORD_HASH'),
      finalDiskSnap.staff[0]?.passwordHash,
      'serialized provisioning lock must keep hosted BACKOFFICE_OWNER_PASSWORD_HASH aligned with latest committed owner'
    )

    // Directory-level .dockerignore exclusion (private/ + unrelated !README.md) covers private/staff.json and sidecars, while !private/staff.json.mfa.json fails closed
    const dirIgnoreWork = mkdtempSync(join(tmpdir(), 'eggy-cli-vercel-dir-ignore-'))
    try {
      mkdirSync(join(dirIgnoreWork, 'apps', 'backoffice'), { recursive: true })
      mkdirSync(join(dirIgnoreWork, 'private'), { recursive: true })
      writeFileSync(join(dirIgnoreWork, 'Dockerfile'), 'FROM node:24-alpine\nCOPY . .\n', 'utf8')
      writeFileSync(join(dirIgnoreWork, '.dockerignore'), 'private/\n!README.md\n', 'utf8')
      await runVercelWorkflow({
        cwd: dirIgnoreWork,
        repo: 'acme/acme-saas',
        projectName: 'acme-saas',
        dbProvider: 'none',
        yes: true,
        openBrowser: false,
        fetchFn: mockFetch,
        exec: (() => '') as ExecRunner,
        env: {
          VERCEL_TOKEN: 'vtok_bo_test',
          BACKOFFICE_OWNER_EMAIL: 'dir-ignore@acme.dev',
          BACKOFFICE_STAFF_STORE_PATH: 'private/staff.json'
        }
      })
      assert.equal(existsSync(join(dirIgnoreWork, 'private', 'staff.json')), true)
      for (const badDirRule of ['private/staff.json/**\n', 'private/\n!private/staff.json.mfa.json\n']) {
        writeFileSync(join(dirIgnoreWork, '.dockerignore'), badDirRule, 'utf8')
        await assert.rejects(
          () =>
            runVercelWorkflow({
              cwd: dirIgnoreWork,
              repo: 'acme/acme-saas',
              projectName: 'acme-saas',
              dbProvider: 'none',
              yes: true,
              openBrowser: false,
              fetchFn: mockFetch,
              exec: (() => '') as ExecRunner,
              env: {
                VERCEL_TOKEN: 'vtok_bo_test',
                BACKOFFICE_OWNER_EMAIL: 'dir-ignore@acme.dev',
                BACKOFFICE_STAFF_STORE_PATH: 'private/staff.json'
              }
            }),
          /does not exclude 'private\/staff\.json'/
        )
      }
    } finally {
      rmSync(dirIgnoreWork, { recursive: true, force: true })
    }

    // Empty-Upstash bootstrap interrupted by Vercel HTTP 503 does not create local staff files and cleanly reuses pending owner credentials on retry
    const retryUpstashWork = mkdtempSync(join(tmpdir(), 'eggy-cli-vercel-upstash-retry-'))
    try {
      mkdirSync(join(retryUpstashWork, 'apps', 'backoffice'), { recursive: true })
      let failEnvUpsertOnce = true
      const syncedRetryEnvs = new Map<string, string>()
      const emptyUpstashRetryFetch: typeof fetch = async (input, init) => {
        const url = String(input)
        const method = (init?.method ?? 'GET').toUpperCase()
        if (url === 'https://empty-retry.upstash.io/pipeline' && method === 'POST') {
          return new Response(
            JSON.stringify([{ result: [] }, { result: [] }, { result: [] }, { result: null }, { result: [] }]),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        }
        if (url.includes('/env?upsert=true') && method === 'POST') {
          if (failEnvUpsertOnce) {
            failEnvUpsertOnce = false
            return new Response(JSON.stringify({ error: { message: 'Temporary Vercel outage' } }), { status: 503 })
          }
          const parsed = JSON.parse(String(init?.body || '{}')) as { key: string; value: string }
          syncedRetryEnvs.set(parsed.key, parsed.value)
          return new Response(JSON.stringify({ created: true }), { status: 200 })
        }
        return mockFetch(input, init)
      }
      await assert.rejects(
        () =>
          runVercelWorkflow({
            cwd: retryUpstashWork,
            repo: 'acme/acme-saas',
            projectName: 'acme-saas',
            dbProvider: 'none',
            yes: true,
            openBrowser: false,
            fetchFn: emptyUpstashRetryFetch,
            exec: (() => '') as ExecRunner,
            env: {
              VERCEL_TOKEN: 'vtok_bo_test',
              BACKOFFICE_OWNER_EMAIL: 'upstash-retry@acme.dev',
              UPSTASH_REDIS_REST_URL: 'https://empty-retry.upstash.io',
              UPSTASH_REDIS_REST_TOKEN: 'tok_empty_retry'
            }
          }),
        /HTTP 503/
      )
      assert.equal(existsSync(join(retryUpstashWork, '.eggy-backoffice-staff.json')), false, 'empty-Upstash bootstrap must not create local file-backed staff store')
      const pendingEnvRaw = readFileSync(join(retryUpstashWork, '.env.backoffice-owner.local'), 'utf8')
      const expectedRetryHash = /^BACKOFFICE_OWNER_PASSWORD_HASH=(.+)$/m.exec(pendingEnvRaw)?.[1]?.trim() || ''
      assert.ok(expectedRetryHash.startsWith('scrypt$'))
      await runVercelWorkflow({
        cwd: retryUpstashWork,
        repo: 'acme/acme-saas',
        projectName: 'acme-saas',
        dbProvider: 'none',
        yes: true,
        openBrowser: false,
        fetchFn: emptyUpstashRetryFetch,
        exec: (() => '') as ExecRunner,
        env: {
          VERCEL_TOKEN: 'vtok_bo_test',
          BACKOFFICE_OWNER_EMAIL: 'upstash-retry@acme.dev',
          UPSTASH_REDIS_REST_URL: 'https://empty-retry.upstash.io',
          UPSTASH_REDIS_REST_TOKEN: 'tok_empty_retry'
        }
      })
      assert.equal(
        syncedRetryEnvs.get('BACKOFFICE_OWNER_PASSWORD_HASH'),
        expectedRetryHash,
        'retry of interrupted empty-Upstash bootstrap must reuse pending owner credentials'
      )

      // Incomplete Upstash /pipeline slots (missing result field) must fail closed instead of treating Redis as empty
      await assert.rejects(
        () =>
          runVercelWorkflow({
            cwd: retryUpstashWork,
            repo: 'acme/acme-saas',
            projectName: 'acme-saas',
            dbProvider: 'none',
            yes: true,
            openBrowser: false,
            fetchFn: async (input, init) => {
              const url = String(input)
              const method = (init?.method ?? 'GET').toUpperCase()
              if (url === 'https://empty-retry.upstash.io/pipeline' && method === 'POST') {
                return new Response(JSON.stringify([{}, {}, {}, {}, {}]), {
                  status: 200,
                  headers: { 'content-type': 'application/json' }
                })
              }
              return emptyUpstashRetryFetch(input, init)
            },
            exec: (() => '') as ExecRunner,
            env: {
              VERCEL_TOKEN: 'vtok_bo_test',
              BACKOFFICE_OWNER_EMAIL: 'upstash-retry@acme.dev',
              UPSTASH_REDIS_REST_URL: 'https://empty-retry.upstash.io',
              UPSTASH_REDIS_REST_TOKEN: 'tok_empty_retry'
            }
          }),
        /Unable to verify authoritative Upstash Redis Backoffice staff state/
      )

      // Custom owner ID (bo_ceo) + colleague superadmin (bo_cto_777): same-owner rerun must preserve BOTH accounts when owner ID is identified, and fail closed when ambiguous
      const customIdColleagueWork = mkdtempSync(join(tmpdir(), 'eggy-vercel-custom-colleague-'))
      try {
        mkdirSync(join(customIdColleagueWork, 'apps', 'backoffice'), { recursive: true })
        writeFileSync(
          join(customIdColleagueWork, '.eggy-backoffice-staff.json'),
          JSON.stringify(
            {
              staff: [
                {
                  id: 'bo_ceo',
                  name: 'CEO Owner',
                  username: 'ceo',
                  email: 'ceo@acme.dev',
                  role: 'superadmin',
                  passwordHash: 'scrypt$16384$8$1$ceosalt$ceohash',
                  mustChangePassword: false,
                  totpEnabled: true,
                  totpSecretHex: 'a'.repeat(40)
                },
                {
                  id: 'bo_cto_777',
                  name: 'CTO Colleague',
                  username: 'cto',
                  email: 'cto@acme.dev',
                  role: 'superadmin',
                  passwordHash: 'scrypt$16384$8$1$ctosalt$ctohash',
                  mustChangePassword: false,
                  totpEnabled: true,
                  totpSecretHex: 'b'.repeat(40)
                }
              ],
              removedStaffIds: []
            },
            null,
            2
          ),
          'utf8'
        )
        writeFileSync(
          join(customIdColleagueWork, '.eggy-backoffice-staff.json.webauthn.json'),
          JSON.stringify({ bo_cto_777: [{ id: 'pk_cto', credentialId: 'pk_cto' }] }, null, 2),
          'utf8'
        )
        // Without BACKOFFICE_OWNER_ID or .env.backoffice-owner.local, multiple custom-ID superadmins must reject ambiguously without deleting colleague
        await assert.rejects(
          () =>
            runVercelWorkflow({
              cwd: customIdColleagueWork,
              repo: 'acme/acme-saas',
              projectName: 'acme-saas',
              dbProvider: 'none',
              yes: true,
              openBrowser: false,
              fetchFn: mockFetch,
              exec: (() => '') as ExecRunner,
              env: {
                VERCEL_TOKEN: 'vtok_bo_test',
                BACKOFFICE_OWNER_EMAIL: 'ceo@acme.dev'
              }
            }),
          /Ambiguous Backoffice owner identity/
        )
        // With owner file identifying bo_ceo, same-owner rerun must preserve both bo_ceo and colleague bo_cto_777 + passkeys
        writeFileSync(
          join(customIdColleagueWork, '.env.backoffice-owner.local'),
          [
            'BACKOFFICE_OWNER_EMAIL=ceo@acme.dev',
            'BACKOFFICE_OWNER_ID=bo_ceo',
            'BACKOFFICE_OWNER_PASSWORD_HASH=scrypt$16384$8$1$ceosalt$ceohash'
          ].join('\n') + '\n',
          'utf8'
        )
        await runVercelWorkflow({
          cwd: customIdColleagueWork,
          repo: 'acme/acme-saas',
          projectName: 'acme-saas',
          dbProvider: 'none',
          yes: true,
          openBrowser: false,
          fetchFn: mockFetch,
          exec: (() => '') as ExecRunner,
          env: {
            VERCEL_TOKEN: 'vtok_bo_test',
            BACKOFFICE_OWNER_EMAIL: 'ceo@acme.dev'
          }
        })
        const afterColleagueSnap = JSON.parse(
          readFileSync(join(customIdColleagueWork, '.eggy-backoffice-staff.json'), 'utf8')
        ) as { staff: Array<{ id: string; passwordHash: string }> }
        assert.equal(afterColleagueSnap.staff.length, 2, 'colleague bo_cto_777 must not be deleted on same-owner rerun')
        assert.equal(afterColleagueSnap.staff.find((s) => s.id === 'bo_ceo')?.passwordHash, 'scrypt$16384$8$1$ceosalt$ceohash')
        assert.ok(afterColleagueSnap.staff.find((s) => s.id === 'bo_cto_777'))
        const afterColleagueWa = JSON.parse(
          readFileSync(join(customIdColleagueWork, '.eggy-backoffice-staff.json.webauthn.json'), 'utf8')
        ) as Record<string, unknown>
        assert.ok(Array.isArray(afterColleagueWa.bo_cto_777), 'colleague passkey sidecar must remain intact')

        // Retired numeric bo_owner_01 tombstone must NOT prevent recognizing active custom-ID superadmin bo_ceo when .env.backoffice-owner.local is absent
        rmSync(join(customIdColleagueWork, '.env.backoffice-owner.local'), { force: true })
        writeFileSync(
          join(customIdColleagueWork, '.eggy-backoffice-staff.json'),
          JSON.stringify(
            {
              staff: [
                {
                  id: 'bo_ceo',
                  name: 'CEO Owner',
                  username: 'ceo',
                  email: 'ceo@acme.dev',
                  role: 'superadmin',
                  passwordHash: 'scrypt$16384$8$1$ceosalt$ceohash',
                  mustChangePassword: false,
                  totpIssuer: 'Acme Backoffice',
                  totpSecretHex: 'c'.repeat(40),
                  totpEnabled: true,
                  recoveryCodeHashes: [],
                  passkeys: [],
                  phoneE164: '',
                  verifiedPhoneChannels: [],
                  createdAt: new Date().toISOString()
                }
              ],
              removedStaffIds: ['bo_owner_01'],
              revokedStaffBefore: { bo_owner_01: Date.now() - 10_000 },
              revokedSessionIds: []
            },
            null,
            2
          ),
          'utf8'
        )
        writeFileSync(
          join(customIdColleagueWork, '.eggy-backoffice-staff.json.webauthn.json'),
          JSON.stringify({
            bo_ceo: [
              {
                id: 'pk_ceo_1',
                credentialId: 'cred_ceo_1',
                publicKeySpkiBase64: 'pk_spki_ceo',
                signCount: 5,
                label: 'CEO Mac',
                createdAt: new Date().toISOString()
              }
            ]
          }),
          'utf8'
        )
        await runVercelWorkflow({
          cwd: customIdColleagueWork,
          repo: 'acme/acme-saas',
          projectName: 'acme-saas',
          dbProvider: 'none',
          yes: true,
          openBrowser: false,
          fetchFn: mockFetch,
          exec: (() => '') as ExecRunner,
          env: {
            VERCEL_TOKEN: 'vtok_bo_test',
            BACKOFFICE_OWNER_EMAIL: 'ceo@acme.dev'
          }
        })
        const afterTombstoneSnap = JSON.parse(
          readFileSync(join(customIdColleagueWork, '.eggy-backoffice-staff.json'), 'utf8')
        ) as { staff: Array<{ id: string; passwordHash: string }> }
        assert.equal(afterTombstoneSnap.staff.length, 1)
        assert.equal(afterTombstoneSnap.staff[0]?.id, 'bo_ceo')
        assert.equal(afterTombstoneSnap.staff[0]?.passwordHash, 'scrypt$16384$8$1$ceosalt$ceohash')
        const afterTombstoneWa = JSON.parse(
          readFileSync(join(customIdColleagueWork, '.eggy-backoffice-staff.json.webauthn.json'), 'utf8')
        ) as Record<string, unknown>
        assert.ok(Array.isArray(afterTombstoneWa.bo_ceo), 'active bo_ceo passkeys must be preserved when bo_owner_01 is retired')

        // Migration from separate legacy readable encrypted Production + Preview entries removes verified shared Preview copies while preserving independent/branch/unreadable safety
        const migStore: Array<{
          id: string
          key: string
          value: string
          type: string
          target: string[]
          gitBranch?: string
        }> = [
          {
            id: 'env_hash_prod',
            key: 'BACKOFFICE_OWNER_PASSWORD_HASH',
            value: 'scrypt$16384$8$1$oldsalt$oldhash',
            type: 'encrypted',
            target: ['production']
          },
          {
            id: 'env_hash_prev',
            key: 'BACKOFFICE_OWNER_PASSWORD_HASH',
            value: 'scrypt$16384$8$1$oldsalt$oldhash',
            type: 'encrypted',
            target: ['preview']
          },
          {
            id: 'env_totp_prod',
            key: 'BACKOFFICE_OWNER_TOTP_SECRET_HEX',
            value: 'a'.repeat(40),
            type: 'encrypted',
            target: ['production']
          },
          {
            id: 'env_totp_prev',
            key: 'BACKOFFICE_OWNER_TOTP_SECRET_HEX',
            value: 'a'.repeat(40),
            type: 'encrypted',
            target: ['preview'],
            gitBranch: 'staging-preview'
          }
        ]
        let failFirstTotpPost = true
        const migFetch: typeof fetch = async (input, init) => {
          const u = String(input)
          const m = (init?.method ?? 'GET').toUpperCase()
          if (u === 'https://api.vercel.com/v2/user') {
            return new Response(JSON.stringify({ user: { username: 'acme' } }), { status: 200 })
          }
          if (u.includes('/v1/projects/') && u.includes('/env/') && m === 'GET') {
            const detId = decodeURIComponent(u.split('/env/')[1]?.split('?')[0] || '')
            const found = migStore.find((e) => e.id === detId)
            return found
              ? new Response(JSON.stringify(found), { status: 200 })
              : new Response(JSON.stringify({ error: { message: 'not_found' } }), { status: 404 })
          }
          if (u.includes('/env/') && m === 'DELETE') {
            const delId = decodeURIComponent(u.split('/env/')[1]?.split('?')[0] || '')
            const idx = migStore.findIndex((e) => e.id === delId)
            if (idx >= 0) migStore.splice(idx, 1)
            return new Response(JSON.stringify({ deleted: delId }), { status: 200 })
          }
          if (u.includes('/env/') && m === 'PATCH') {
            const patchId = decodeURIComponent(u.split('/env/')[1]?.split('?')[0] || '')
            const body = JSON.parse(String(init?.body || '{}')) as { value?: string; target?: string[] }
            const row = migStore.find((e) => e.id === patchId)
            if (row) {
              if (typeof body.value === 'string') row.value = body.value
              if (Array.isArray(body.target)) row.target = [...body.target]
            }
            return new Response(JSON.stringify({ id: patchId }), { status: 200 })
          }
          if ((u.includes('/v10/projects/') || u.includes('/v9/projects/')) && u.includes('/env') && m === 'GET') {
            return new Response(JSON.stringify({ envs: migStore }), { status: 200 })
          }
          if (u.includes('/v10/projects/') && u.includes('/env?upsert=true') && m === 'POST') {
            const body = JSON.parse(String(init?.body || '{}')) as {
              key: string
              value: string
              type: string
              target: string[]
            }
            if (body.key === 'BACKOFFICE_OWNER_TOTP_SECRET_HEX' && failFirstTotpPost) {
              failFirstTotpPost = false
              return new Response(JSON.stringify({ error: { message: 'Conflict' } }), { status: 409 })
            }
            const existingProd = migStore.find(
              (e) =>
                e.key === body.key &&
                e.target.length === body.target.length &&
                body.target.every((t) => e.target.includes(t))
            )
            if (existingProd) {
              existingProd.value = body.value
              existingProd.type = body.type
            } else {
              migStore.push({
                id: `env_new_${migStore.length + 1}`,
                key: body.key,
                value: body.value,
                type: body.type,
                target: [...body.target]
              })
            }
            return new Response(JSON.stringify({ created: true }), { status: 200 })
          }
          if (u.startsWith('https://api.vercel.com/v9/projects/')) {
            return new Response(JSON.stringify({ id: 'prj_mig_1', accountId: 'team_mig_1' }), { status: 200 })
          }
          return mockFetch(input, init)
        }
        writeFileSync(
          join(customIdColleagueWork, '.eggy-backoffice-staff.json'),
          JSON.stringify({
            staff: [
              {
                id: 'bo_ceo',
                email: 'ceo@acme.dev',
                role: 'superadmin',
                passwordHash: 'scrypt$16384$8$1$ceosalt$ceohash',
                totpSecretHex: 'b'.repeat(40),
                totpEnabled: true
              }
            ]
          }),
          'utf8'
        )
        await runVercelWorkflow({
          cwd: customIdColleagueWork,
          repo: 'acme/acme-saas',
          projectName: 'acme-saas',
          dbProvider: 'none',
          yes: true,
          openBrowser: false,
          fetchFn: migFetch,
          exec: (() => '') as ExecRunner,
          env: {
            VERCEL_TOKEN: 'vtok_bo_test',
            BACKOFFICE_OWNER_EMAIL: 'ceo@acme.dev'
          }
        })
        for (const ownerSecretKey of [
          'BACKOFFICE_OWNER_PASSWORD_HASH',
          'BACKOFFICE_OWNER_TOTP_SECRET_HEX'
        ]) {
          const matching = migStore.filter((e) => e.key === ownerSecretKey)
          assert.equal(matching.length, 1, `${ownerSecretKey} must retain strictly 1 entry`)
          assert.deepEqual(matching[0]?.target, ['production'], `${ownerSecretKey} must have zero preview copies`)
        }
        assert.equal(
          migStore.find((e) => e.key === 'BACKOFFICE_OWNER_PASSWORD_HASH')?.value,
          'scrypt$16384$8$1$ceosalt$ceohash'
        )
        assert.equal(
          migStore.find((e) => e.key === 'BACKOFFICE_OWNER_TOTP_SECRET_HEX')?.value,
          'b'.repeat(40)
        )

        // Independent distinct non-production owner setting, incomplete pagination, or unrecognized env-list body must fail closed without deleting independent rows
        const distinctNonProdStore = [
          {
            id: 'env_ind_prev',
            key: 'BACKOFFICE_OWNER_ID',
            value: 'bo_independent_stg_owner',
            type: 'plain',
            target: ['preview']
          }
        ]
        let deletedIndependent = false
        await assert.rejects(
          () =>
            runVercelWorkflow({
              cwd: customIdColleagueWork,
              repo: 'acme/acme-saas',
              projectName: 'acme-saas',
              dbProvider: 'none',
              yes: true,
              openBrowser: false,
              fetchFn: async (input, init) => {
                const u = String(input)
                const m = (init?.method ?? 'GET').toUpperCase()
                if (u.includes('/env/') && m === 'DELETE') {
                  deletedIndependent = true
                  return new Response(JSON.stringify({ ok: true }), { status: 200 })
                }
                if ((u.includes('/v10/projects/') || u.includes('/v9/projects/')) && u.includes('/env') && m === 'GET') {
                  return new Response(JSON.stringify({ envs: distinctNonProdStore }), { status: 200 })
                }
                return migFetch(input, init)
              },
              exec: (() => '') as ExecRunner,
              env: {
                VERCEL_TOKEN: 'vtok_bo_test',
                BACKOFFICE_OWNER_EMAIL: 'ceo@acme.dev'
              }
            }),
          /Refusing to overwrite or leave unverified non-production 'BACKOFFICE_OWNER_ID'/
        )
        assert.equal(deletedIndependent, false, 'independent non-production owner setting must never be deleted')

        // Failed later-key migration after cleaning legacy Preview H0 keeps cleanup progress so retry succeeds, and unverified non-prod row aborts BEFORE Production upsert
        const retryMigStore: Array<{
          id: string
          key: string
          value?: string
          type: string
          target: string[]
        }> = [
          {
            id: 'env_hash_prod_h0',
            key: 'BACKOFFICE_OWNER_PASSWORD_HASH',
            value: 'scrypt$16384$8$1$legacysalt$legacyhash0',
            type: 'plain',
            target: ['production']
          },
          {
            id: 'env_hash_prev_h0',
            key: 'BACKOFFICE_OWNER_PASSWORD_HASH',
            value: 'scrypt$16384$8$1$legacysalt$legacyhash0',
            type: 'plain',
            target: ['preview']
          },
          {
            id: 'env_totp_prod_t0',
            key: 'BACKOFFICE_OWNER_TOTP_SECRET_HEX',
            value: 'c'.repeat(40),
            type: 'plain',
            target: ['production']
          }
        ]
        let failTotpOnce = true
        const retryMigFetch: typeof fetch = async (input, init) => {
          const u = String(input)
          const m = (init?.method ?? 'GET').toUpperCase()
          if ((u.includes('/v10/projects/') || u.includes('/v9/projects/')) && u.includes('/env') && m === 'GET') {
            return new Response(
              JSON.stringify({
                envs: retryMigStore.map((row) =>
                  row.type === 'sensitive' ? { ...row, value: undefined } : row
                )
              }),
              { status: 200 }
            )
          }
          if (u.includes('/v1/projects/') && u.includes('/env/') && m === 'GET') {
            const rid = u.split('/env/')[1]?.split('?')[0] || ''
            const found = retryMigStore.find((r) => r.id === rid)
            return new Response(JSON.stringify(found ?? {}), { status: found ? 200 : 404 })
          }
          if (u.includes('/env/') && m === 'DELETE') {
            const rid = decodeURIComponent(u.split('/env/')[1]?.split('?')[0] || '')
            const idx = retryMigStore.findIndex((r) => r.id === rid)
            if (idx >= 0) retryMigStore.splice(idx, 1)
            return new Response(JSON.stringify({ id: rid }), { status: 200 })
          }
          if (u.includes('/env/') && m === 'PATCH') {
            const rid = decodeURIComponent(u.split('/env/')[1]?.split('?')[0] || '')
            const body = JSON.parse(String(init?.body ?? '{}')) as {
              value?: string
              type?: string
              target?: string[]
            }
            const found = retryMigStore.find((r) => r.id === rid)
            if (found) {
              if (typeof body.value === 'string') found.value = body.value
              if (typeof body.type === 'string') found.type = body.type
              if (Array.isArray(body.target)) found.target = [...body.target]
            }
            return new Response(JSON.stringify({ id: rid }), { status: 200 })
          }
          if (u.includes('/v10/projects/') && u.includes('/env') && m === 'POST') {
            const body = JSON.parse(String(init?.body ?? '{}')) as {
              key: string
              value: string
              type: string
              target: string[]
            }
            if (failTotpOnce && body.key === 'BACKOFFICE_OWNER_TOTP_SECRET_HEX') {
              failTotpOnce = false
              return new Response(JSON.stringify({ error: { message: 'transient' } }), { status: 503 })
            }
            const existingIdx = retryMigStore.findIndex(
              (r) =>
                r.key === body.key &&
                r.target.length === body.target.length &&
                body.target.every((t) => r.target.includes(t))
            )
            if (existingIdx >= 0) {
              if (retryMigStore[existingIdx]!.type !== body.type) {
                return new Response(JSON.stringify({ error: { code: 'ENV_CONFLICT' } }), { status: 409 })
              }
              retryMigStore[existingIdx] = { ...retryMigStore[existingIdx]!, value: body.value }
              return new Response(JSON.stringify({ created: retryMigStore[existingIdx] }), { status: 200 })
            }
            const created = {
              id: `env_new_${retryMigStore.length + 1}`,
              key: body.key,
              value: body.value,
              type: body.type,
              target: body.target
            }
            retryMigStore.push(created)
            return new Response(JSON.stringify({ created }), { status: 200 })
          }
          return migFetch(input, init)
        }
        await assert.rejects(() =>
          runVercelWorkflow({
            cwd: customIdColleagueWork,
            repo: 'acme/acme-saas',
            projectName: 'acme-saas',
            dbProvider: 'none',
            yes: true,
            openBrowser: false,
            fetchFn: retryMigFetch,
            exec: (() => '') as ExecRunner,
            env: {
              VERCEL_TOKEN: 'vtok_bo_test',
              BACKOFFICE_OWNER_EMAIL: 'ceo@acme.dev'
            }
          })
        )
        assert.equal(
          retryMigStore.some(
            (r) => r.key === 'BACKOFFICE_OWNER_PASSWORD_HASH' && r.target.includes('preview')
          ),
          false,
          'verified Preview H0 cleanup must not be restored on transient later-key failure'
        )
        await runVercelWorkflow({
          cwd: customIdColleagueWork,
          repo: 'acme/acme-saas',
          projectName: 'acme-saas',
          dbProvider: 'none',
          yes: true,
          openBrowser: false,
          fetchFn: retryMigFetch,
          exec: (() => '') as ExecRunner,
          env: {
            VERCEL_TOKEN: 'vtok_bo_test',
            BACKOFFICE_OWNER_EMAIL: 'ceo@acme.dev'
          }
        })
        assert.equal(
          retryMigStore.filter((r) => r.key === 'BACKOFFICE_OWNER_PASSWORD_HASH').length,
          1
        )

        // Standalone single-object staff store representation ({ id, email, passwordHash }) must pass owner generation check
        const standaloneStoreWork = mkdtempSync(join(tmpdir(), 'eggy-vercel-standalone-store-'))
        try {
          mkdirSync(join(standaloneStoreWork, 'apps', 'backoffice'), { recursive: true })
          writeFileSync(
            join(standaloneStoreWork, '.eggy-backoffice-staff.json'),
            JSON.stringify({
              id: 'bo_owner_01',
              email: 'ceo@acme.dev',
              role: 'superadmin',
              passwordHash: 'scrypt$16384$8$1$standalonesalt$standalonehash1',
              totpSecretHex: 'd'.repeat(40)
            }),
            'utf8'
          )
          await runVercelWorkflow({
            cwd: standaloneStoreWork,
            repo: 'acme/acme-saas',
            projectName: 'acme-saas',
            dbProvider: 'none',
            yes: true,
            openBrowser: false,
            fetchFn: migFetch,
            exec: (() => '') as ExecRunner,
            env: {
              VERCEL_TOKEN: 'vtok_bo_test',
              BACKOFFICE_OWNER_EMAIL: 'ceo@acme.dev'
            }
          })
          // Shared write-only UPSTASH_REDIS_REST_TOKEN across ['production', 'preview'] must refuse narrowing before mutating UPSTASH_REDIS_REST_URL
          const sharedWriteOnlyUpstashMutations: string[] = []
          const sharedWriteOnlyUpstashFetch: typeof fetch = async (input, init) => {
            const u = String(input)
            const m = (init?.method ?? 'GET').toUpperCase()
            if (new URL(u).origin === 'https://shared-upstash.acme.example') {
              if (u.endsWith('/pipeline')) {
                return new Response(
                  JSON.stringify([
                    { result: [] },
                    { result: [] },
                    { result: [] },
                    { result: null },
                    { result: [] }
                  ]),
                  { status: 200 }
                )
              }
              return new Response(JSON.stringify({ result: 'OK' }), { status: 200 })
            }
            if ((u.includes('/v10/projects/') || u.includes('/v9/projects/')) && u.includes('/env') && m === 'GET') {
              return new Response(
                JSON.stringify({
                  envs: [
                    {
                      id: 'env_shared_upstash_url',
                      key: 'UPSTASH_REDIS_REST_URL',
                      type: 'plain',
                      value: 'https://legacy-shared.acme.example',
                      target: ['production', 'preview']
                    },
                    {
                      id: 'env_shared_upstash_tok',
                      key: 'UPSTASH_REDIS_REST_TOKEN',
                      type: 'sensitive',
                      target: ['production', 'preview']
                    }
                  ]
                }),
                { status: 200 }
              )
            }
            if (u.includes('/env') && (m === 'POST' || m === 'PATCH' || m === 'DELETE')) {
              sharedWriteOnlyUpstashMutations.push(`${m}:${u}`)
            }
            return migFetch(input, init)
          }
          const sharedUpstashWork = mkdtempSync(join(tmpdir(), 'eggy-vercel-shared-upstash-'))
          try {
            mkdirSync(join(sharedUpstashWork, 'apps', 'backoffice'), { recursive: true })
            await assert.rejects(
              () =>
                runVercelWorkflow({
                  cwd: sharedUpstashWork,
                  repo: 'acme/acme-saas',
                  projectName: 'acme-saas',
                  dbProvider: 'none',
                  yes: true,
                  openBrowser: false,
                  fetchFn: sharedWriteOnlyUpstashFetch,
                  exec: (() => '') as ExecRunner,
                  env: {
                    VERCEL_TOKEN: 'vtok_bo_test',
                    BACKOFFICE_OWNER_EMAIL: 'ceo@acme.dev',
                    UPSTASH_REDIS_REST_URL: 'https://shared-upstash.acme.example',
                    UPSTASH_REDIS_REST_TOKEN: 'new_prod_upstash_tok'
                  }
                }),
              /Refusing to narrow shared write-only 'UPSTASH_REDIS_REST_TOKEN' entry/
            )
            assert.deepEqual(
              sharedWriteOnlyUpstashMutations,
              [],
              'shared write-only UPSTASH_REDIS_REST_TOKEN must fail closed before mutating UPSTASH_REDIS_REST_URL or stripping Preview token'
            )

            // CLI Upstash production pair sync acquires immutable EGGY_BACKOFFICE_UPSTASH_SYNC_LEASE tightly around URL/token writes, reconciles prior URL under verified lease if interrupted mid-pair, aborts without mutating on takeover, and releases in finally
            const leaseEvents: string[] = []
            let activeLeaseRow: { id: string; key: string; value: string; type: string; target: string[] } | null = null
            let storedProdUpstashUrl: { id: string; key: string; value: string; type: string; target: string[] } | null = null
            let simulateExpiryAfterUrlWrite = false
            let failMidPairVerifyCount = 0
            const leaseVerifyFetch: typeof fetch = async (input, init) => {
              const u = String(input)
              const m = (init?.method ?? 'GET').toUpperCase()
              if (new URL(u).origin === 'https://shared-upstash.acme.example') {
                if (u.endsWith('/pipeline')) {
                  return new Response(
                    JSON.stringify([
                      { result: [] },
                      { result: [] },
                      { result: [] },
                      { result: null },
                      { result: [] }
                    ]),
                    { status: 200 }
                  )
                }
                return new Response(JSON.stringify({ result: 'OK' }), { status: 200 })
              }
              if ((u.includes('/v10/projects/') || u.includes('/v9/projects/')) && u.includes('/env') && m === 'GET') {
                if (failMidPairVerifyCount > 0) {
                  failMidPairVerifyCount -= 1
                  return new Response(JSON.stringify({ error: { message: 'Temporary 503' } }), { status: 503 })
                }
                const rows = [
                  ...(activeLeaseRow ? [activeLeaseRow] : []),
                  ...(storedProdUpstashUrl ? [storedProdUpstashUrl] : [])
                ]
                return new Response(JSON.stringify({ envs: rows }), { status: 200 })
              }
              if (u.includes('/v10/projects/') && u.includes('/env') && !u.includes('upsert=true') && m === 'POST') {
                const body = JSON.parse(String(init?.body || '{}')) as {
                  key: string
                  value: string
                  type: string
                  target: string[]
                }
                if (body.key === 'EGGY_BACKOFFICE_UPSTASH_SYNC_LEASE') {
                  if (activeLeaseRow) {
                    return new Response(JSON.stringify({ error: { code: 'env_already_exists' } }), { status: 409 })
                  }
                  activeLeaseRow = { id: 'env_cli_lease_1', ...body }
                  leaseEvents.push('acquire:EGGY_BACKOFFICE_UPSTASH_SYNC_LEASE')
                  return new Response(JSON.stringify({ id: 'env_cli_lease_1' }), { status: 200 })
                }
              }
              if (u.includes('/v10/projects/') && u.includes('/env?upsert=true') && m === 'POST') {
                const body = JSON.parse(String(init?.body || '{}')) as {
                  key: string
                  value: string
                  type: string
                  target: string[]
                }
                if (body.key === 'UPSTASH_REDIS_REST_URL' || body.key === 'UPSTASH_REDIS_REST_TOKEN') {
                  leaseEvents.push(`write:${body.key}:${body.value}:held=${Boolean(activeLeaseRow)}`)
                  if (body.key === 'UPSTASH_REDIS_REST_URL') {
                    storedProdUpstashUrl = {
                      id: 'env_prod_upstash_url',
                      key: body.key,
                      value: body.value,
                      type: body.type || 'plain',
                      target: body.target || ['production']
                    }
                    if (failMidPairVerifyCount < 0) {
                      failMidPairVerifyCount = Math.abs(failMidPairVerifyCount)
                    }
                  }
                  if (simulateExpiryAfterUrlWrite && body.key === 'UPSTASH_REDIS_REST_URL') {
                    activeLeaseRow = {
                      id: 'env_cli_lease_b',
                      key: 'EGGY_BACKOFFICE_UPSTASH_SYNC_LEASE',
                      value: `provisioner-b:${Date.now() + 300_000}`,
                      type: 'plain',
                      target: ['production']
                    }
                  }
                }
                return new Response(JSON.stringify({ created: true }), { status: 200 })
              }
              if (u.includes('/env/env_cli_lease_1') && m === 'DELETE') {
                if (activeLeaseRow?.id === 'env_cli_lease_1') activeLeaseRow = null
                leaseEvents.push('release:EGGY_BACKOFFICE_UPSTASH_SYNC_LEASE')
                return new Response(JSON.stringify({ deleted: 'env_cli_lease_1' }), { status: 200 })
              }
              return migFetch(input, init)
            }
            await runVercelWorkflow({
              cwd: sharedUpstashWork,
              repo: 'acme/acme-saas',
              projectName: 'acme-saas',
              dbProvider: 'none',
              yes: true,
              openBrowser: false,
              fetchFn: leaseVerifyFetch,
              exec: (() => '') as ExecRunner,
              env: {
                VERCEL_TOKEN: 'vtok_bo_test',
                BACKOFFICE_OWNER_EMAIL: 'ceo@acme.dev',
                UPSTASH_REDIS_REST_URL: 'https://shared-upstash.acme.example',
                UPSTASH_REDIS_REST_TOKEN: 'new_prod_upstash_tok'
              }
            })
            assert.deepEqual(
              leaseEvents,
              [
                'acquire:EGGY_BACKOFFICE_UPSTASH_SYNC_LEASE',
                'write:UPSTASH_REDIS_REST_URL:https://shared-upstash.acme.example:held=true',
                'write:UPSTASH_REDIS_REST_TOKEN:new_prod_upstash_tok:held=true',
                'release:EGGY_BACKOFFICE_UPSTASH_SYNC_LEASE'
              ],
              'eggy vercel must serialize Production Upstash URL/token writes under an immutable EGGY_BACKOFFICE_UPSTASH_SYNC_LEASE'
            )

            // Mid-pair HTTP 503 during pre-token lease verification restores previous Production URL U0 after verifying ownership
            leaseEvents.length = 0
            activeLeaseRow = null
            storedProdUpstashUrl = {
              id: 'env_prod_upstash_url',
              key: 'UPSTASH_REDIS_REST_URL',
              value: 'https://prior-u0.acme.example',
              type: 'plain',
              target: ['production']
            }
            failMidPairVerifyCount = -2
            await assert.rejects(
              () =>
                runVercelWorkflow({
                  cwd: sharedUpstashWork,
                  repo: 'acme/acme-saas',
                  projectName: 'acme-saas',
                  dbProvider: 'none',
                  yes: true,
                  openBrowser: false,
                  fetchFn: leaseVerifyFetch,
                  exec: (() => '') as ExecRunner,
                  env: {
                    VERCEL_TOKEN: 'vtok_bo_test',
                    BACKOFFICE_OWNER_EMAIL: 'ceo@acme.dev',
                    UPSTASH_REDIS_REST_URL: 'https://shared-upstash.acme.example',
                    UPSTASH_REDIS_REST_TOKEN: 'new_prod_upstash_tok'
                  }
                }),
              /restored previous UPSTASH_REDIS_REST_URL under verified lease/
            )
            assert.equal(
              (storedProdUpstashUrl as { value?: string } | null)?.value,
              'https://prior-u0.acme.example',
              'interrupted pre-token lease check must restore U0 once recovery verifies lease ownership'
            )
            failMidPairVerifyCount = 0
            storedProdUpstashUrl = null

            // Expiry / takeover between URL and token writes stops further mutations before writing UPSTASH_REDIS_REST_TOKEN
            leaseEvents.length = 0
            activeLeaseRow = null
            simulateExpiryAfterUrlWrite = true
            await assert.rejects(
              () =>
                runVercelWorkflow({
                  cwd: sharedUpstashWork,
                  repo: 'acme/acme-saas',
                  projectName: 'acme-saas',
                  dbProvider: 'none',
                  yes: true,
                  openBrowser: false,
                  fetchFn: leaseVerifyFetch,
                  exec: (() => '') as ExecRunner,
                  env: {
                    VERCEL_TOKEN: 'vtok_bo_test',
                    BACKOFFICE_OWNER_EMAIL: 'ceo@acme.dev',
                    UPSTASH_REDIS_REST_URL: 'https://shared-upstash.acme.example',
                    UPSTASH_REDIS_REST_TOKEN: 'new_prod_upstash_tok'
                  }
                }),
              /Unable to verify Vercel destination Upstash sync lease|Lost Vercel destination Upstash sync lease ownership/
            )
            assert.equal(
              leaseEvents.some((ev) => ev.startsWith('write:UPSTASH_REDIS_REST_TOKEN')),
              false,
              'lost lease after URL write must abort before mutating UPSTASH_REDIS_REST_TOKEN'
            )
            assert.equal(
              (activeLeaseRow as { id?: string } | null)?.id,
              'env_cli_lease_b',
              'lost lease cleanup must not delete replacement provisioner lease'
            )
            simulateExpiryAfterUrlWrite = false

            // Unconfirmed lease ID (empty POST JSON + empty recovery listing) aborts before any runtime writes
            leaseEvents.length = 0
            activeLeaseRow = null
            await assert.rejects(
              () =>
                runVercelWorkflow({
                  cwd: sharedUpstashWork,
                  repo: 'acme/acme-saas',
                  projectName: 'acme-saas',
                  dbProvider: 'none',
                  yes: true,
                  openBrowser: false,
                  fetchFn: async (input, init) => {
                    const u = String(input)
                    const m = (init?.method ?? 'GET').toUpperCase()
                    if (
                      u.includes('/v10/projects/') &&
                      u.includes('/env') &&
                      !u.includes('upsert=true') &&
                      m === 'POST'
                    ) {
                      return new Response('not-json', { status: 200 })
                    }
                    return leaseVerifyFetch(input, init)
                  },
                  exec: (() => '') as ExecRunner,
                  env: {
                    VERCEL_TOKEN: 'vtok_bo_test',
                    BACKOFFICE_OWNER_EMAIL: 'ceo@acme.dev',
                    UPSTASH_REDIS_REST_URL: 'https://shared-upstash.acme.example',
                    UPSTASH_REDIS_REST_TOKEN: 'new_prod_upstash_tok'
                  }
                }),
              /Unable to confirm Vercel destination Upstash sync lease ID/
            )
            assert.equal(leaseEvents.length, 0, 'unconfirmed lease ID must abort before any runtime writes')
            activeLeaseRow = {
              id: 'env_other_holder',
              key: 'EGGY_BACKOFFICE_UPSTASH_SYNC_LEASE',
              value: `other:${Date.now() + 55_000}`,
              type: 'plain',
              target: ['production']
            }
            await assert.rejects(
              () =>
                runVercelWorkflow({
                  cwd: sharedUpstashWork,
                  repo: 'acme/acme-saas',
                  projectName: 'acme-saas',
                  dbProvider: 'none',
                  yes: true,
                  openBrowser: false,
                  timeoutMs: 1_000,
                  fetchFn: leaseVerifyFetch,
                  exec: (() => '') as ExecRunner,
                  env: {
                    VERCEL_TOKEN: 'vtok_bo_test',
                    BACKOFFICE_OWNER_EMAIL: 'ceo@acme.dev',
                    UPSTASH_REDIS_REST_URL: 'https://shared-upstash.acme.example',
                    UPSTASH_REDIS_REST_TOKEN: 'new_prod_upstash_tok'
                  }
                }),
              /currently holds the Vercel destination Upstash sync lease/
            )
          } finally {
            rmSync(sharedUpstashWork, { recursive: true, force: true })
          }
        } finally {
          rmSync(standaloneStoreWork, { recursive: true, force: true })
        }
      } finally {
        rmSync(customIdColleagueWork, { recursive: true, force: true })
      }
    } finally {
      rmSync(retryUpstashWork, { recursive: true, force: true })
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
})
