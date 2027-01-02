/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildFullstackAppBlueprintMarkdown } from '../../src/blueprints/autopilot-and-tests.js'
import {
  buildBackofficeBlueprintMarkdown,
  isBackofficeSensitiveEnvKey,
} from '../../src/blueprints/backoffice-scaffold.js'
import { buildFullstackUiBlocksTsx } from '../../src/blueprints/fullstack-ui-blocks.js'
import { buildIntegrationsBlueprintTs } from '../../src/blueprints/integrations-runtime.js'
import { buildGitHubAppProvisionScriptMjs } from '../../src/distribution/github-marketplace-workflows.js'
import { maskIntegrationFieldValue } from '../../src/integrations-catalog.js'
import { createDefaultUserConfiguration } from '../../src/scaffolding.js'
import { buildDesignSystemMarkdown, createDefaultShadcnConfiguration } from '../../src/shadcn-preset.js'

function resolveCliRoot(): string {
  let cur = dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 6; i += 1) {
    try {
      const pkg = JSON.parse(readFileSync(join(cur, 'package.json'), 'utf8')) as { name?: string }
      if (pkg.name === '@eggysh/cli') return cur
    } catch {
      // walk up
    }
    cur = resolve(cur, '..')
  }
  return process.cwd()
}

const CLI_ROOT = resolveCliRoot()

test('PR-C2 SSoT sync: blueprint SSRF/IPv6/OAuth fail-closed, env classifier, masking, openBrowser, and customer-clean templates', async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'eggy-cli-c2-'))
  const origFetch = globalThis.fetch
  try {
    const bpPath = join(tmpDir, 'integrations-runtime.mts')
    writeFileSync(bpPath, buildIntegrationsBlueprintTs(), 'utf8')
    const mod = (await import(pathToFileURL(bpPath).href)) as {
      isPrivateOrLoopbackWebhookHost: (host: string) => boolean
      validateSafeOutboundHttpsUrl: (raw: string, opts?: { allowCredentials?: boolean }) => URL | null
      captureSentryException: (err: unknown, ctx?: { env?: NodeJS.ProcessEnv }) => Promise<boolean>
      trackPostHogZeroPiiEvent: (id: string, ev: string, props?: Record<string, string>, env?: NodeJS.ProcessEnv) => Promise<boolean>
      checkUpstashSlidingWindowRateLimit: (p: { key: string; limit: number; windowSeconds: number; env?: NodeJS.ProcessEnv }) => Promise<{ allowed: boolean }>
      reportNestJsObserveDiagnosticSpan: (p: { route: string; method: string; statusCode: number; durationMs: number; env?: NodeJS.ProcessEnv }) => Promise<boolean>
      sendSlackNotification: (text: string, env?: NodeJS.ProcessEnv) => Promise<boolean>
      sendDiscordNotification: (text: string, env?: NodeJS.ProcessEnv) => Promise<boolean>
      autoProvisionSocialOAuthProviderLive: (p: { provider: 'microsoft' | 'github'; clientId: string; clientSecret: string; microsoftTenantId?: string; fetchImpl?: typeof fetch }) => Promise<{ ok: boolean }>
    }

    for (const h of ['0:0:0:0:0:ffff:7f00:1', '0:0:0:0:0:0:0:1', 'fe90::1', '2002:7f00:1::1', '::127.0.0.1', '0177.0.0.1', '203.0.113.5']) {
      assert.equal(mod.isPrivateOrLoopbackWebhookHost(h), true, `Expected blocked: ${h}`)
    }
    assert.equal(mod.isPrivateOrLoopbackWebhookHost('api.slack.com'), false)

    let calls = 0
    globalThis.fetch = (async () => {
      calls += 1
      return new Response(JSON.stringify([{ result: 1 }]), { status: 200 })
    }) as typeof fetch

    assert.equal(await mod.captureSentryException(new Error('x'), { env: { SENTRY_DSN: 'https://pub@[0:0:0:0:0:ffff:7f00:1]/1' } }), false)
    assert.equal(await mod.captureSentryException(new Error('x'), { env: { SENTRY_DSN: 'https://pub,sentry_client=evil@o1.ingest.sentry.io/42' } }), false)
    assert.equal(await mod.trackPostHogZeroPiiEvent('u', 'e', {}, { POSTHOG_PROJECT_API_KEY: 'k', POSTHOG_HOST: 'https://[fe90::1]' }), false)
    assert.equal((await mod.checkUpstashSlidingWindowRateLimit({ key: 'k', limit: 5, windowSeconds: 60, env: { UPSTASH_REDIS_REST_URL: 'https://[2002:7f00:1::1]', UPSTASH_REDIS_REST_TOKEN: 't' } })).allowed, true)
    assert.equal(await mod.reportNestJsObserveDiagnosticSpan({ route: '/r', method: 'GET', statusCode: 200, durationMs: 5, env: { NESTJS_OBSERVE_ENABLED: 'true', OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1/v1' } }), false)
    assert.equal(await mod.sendSlackNotification('hi', { SLACK_WEBHOOK_URL: 'https://169.254.169.254/hook' }), false)
    assert.equal(await mod.sendDiscordNotification('hi', { DISCORD_WEBHOOK_URL: 'https://[::ffff:10.0.0.1]/hook' }), false)
    assert.equal(calls, 0)

    assert.equal((await mod.autoProvisionSocialOAuthProviderLive({ provider: 'github', clientId: 'c', clientSecret: 's', fetchImpl: async () => { throw new Error('down') } })).ok, false)
    assert.equal((await mod.autoProvisionSocialOAuthProviderLive({ provider: 'microsoft', clientId: 'c', clientSecret: 's', microsoftTenantId: '../evil', fetchImpl: async () => new Response('{}', { status: 400 }) })).ok, false)
    assert.equal((await mod.autoProvisionSocialOAuthProviderLive({ provider: 'github', clientId: 'c', clientSecret: 's', fetchImpl: async () => new Response('{}', { status: 503 }) })).ok, false)
  } finally {
    globalThis.fetch = origFetch
    rmSync(tmpDir, { recursive: true, force: true })
  }

  assert.equal(isBackofficeSensitiveEnvKey('NEXT_PUBLIC_API_SECRET'), true)
  assert.equal(isBackofficeSensitiveEnvKey('CUSTOM_SERVER_KEY'), true)
  assert.equal(isBackofficeSensitiveEnvKey('BACKOFFICE_TAILSCALE_TAILNET'), false)
  assert.equal(maskIntegrationFieldValue('abcd', true), '••••••••')
  assert.equal(maskIntegrationFieldValue('123456789', true), '12••••••')
  assert.equal(maskIntegrationFieldValue('12345678901234', true), '123••••••••34')

  const prov = buildGitHubAppProvisionScriptMjs({ defaultOrg: 'acme', defaultRepoName: 'demo' })
  assert.match(prov, /spawn\('rundll32',\s*\['url\.dll,FileProtocolHandler'/)
  assert.doesNotMatch(prov, /spawn\('cmd',\s*\['\/c',\s*'start'/)

  const cfg = createDefaultUserConfiguration('fullstack')
  const ui = buildFullstackUiBlocksTsx({
    repoName: 'acme-web',
    owner: 'acme',
    mainBranch: 'main',
    devBranch: 'dev',
    projectType: 'fullstack',
    hasShadcn: true,
    hasNextJs: true,
    hasBackend: true,
    auth: cfg.auth!,
    email: cfg.email!,
    monitoring: cfg.monitoring!,
    stack: cfg.stack!,
  })
  assert.doesNotMatch(ui, /Badge variant="secondary">Soon<\/Badge>/)
  assert.doesNotMatch(buildDesignSystemMarkdown(createDefaultShadcnConfiguration()), /mandatory even before the chatbox backend is ready/)
  assert.doesNotMatch(buildFullstackAppBlueprintMarkdown({ repoName: 'acme-web', owner: 'acme', mainBranch: 'main', devBranch: 'dev', projectType: 'fullstack', hasShadcn: true, hasNextJs: true, hasBackend: true, auth: cfg.auth!, email: cfg.email!, monitoring: cfg.monitoring!, stack: cfg.stack! }), /AI Chatbox even when `Soon`/)
  assert.doesNotMatch(buildBackofficeBlueprintMarkdown({ brandName: 'Acme', repoName: 'acme-web', defaultTheme: 'dark', presetCode: 'b44FiwNyC' }), /\*\*AI Chat\*\* \(`Soon`\)/)

  const feedbackRoute = readFileSync(join(CLI_ROOT, 'templates/backoffice/app/api/feedback/route.ts'), 'utf8')
  assert.match(feedbackRoute, /evaluateBackofficeVpnAccessAsync/)
  assert.match(feedbackRoute, /readBoundedRequestText/)
  const sliceRoute = readFileSync(join(CLI_ROOT, 'templates/backoffice/app/api/backoffice/[slice]/route.ts'), 'utf8')
  assert.match(sliceRoute, /'Cache-Control':\s*'no-store'/)
})
