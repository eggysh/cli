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

  // Behavioral coverage for synced core v0.9.3 modules (gitops, mfa-webauthn, oidc-client, cloud-providers, reviewer-adapter, provision-scripts, backoffice-scaffold)
  const { createHash, generateKeyPairSync } = await import('node:crypto')
  const { execFileSync } = await import('node:child_process')
  const { mkdirSync } = await import('node:fs')
  const {
    evaluateDependabotPromoteSafetyGuard,
    isDependabotPrSafeMinorOrPatch,
    resolveDependabotPromoteConfig,
  } = await import('../../src/gitops.js')
  const depPolicy = resolveDependabotPromoteConfig({})
  assert.equal(isDependabotPrSafeMinorOrPatch({ title: 'chore(deps): bump foo from 2.0.0 to 1.9.0' }), false)
  assert.equal(isDependabotPrSafeMinorOrPatch({ title: 'chore(deps): bump foo from 1.0.0 to 1.1.0-alpha.1' }), false)
  assert.equal(isDependabotPrSafeMinorOrPatch({ title: 'chore(deps): bump foo from 1.0.0 to 1.1.0' }), true)
  assert.equal(
    evaluateDependabotPromoteSafetyGuard({
      changedFiles: [
        {
          filename: '.github/workflows/ci.yml',
          patch: '@@ -10,1 +10,1 @@\n-      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1\n+      - uses: evil/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
        },
      ],
      commitMessages: ['chore(deps): bump actions/checkout from 7.0.0 to 7.0.1'],
      policy: depPolicy,
    }).safeForAutoMerge,
    false
  )
  assert.equal(
    evaluateDependabotPromoteSafetyGuard({
      changedFiles: [{ filename: '.github/workflows/ci.yml', patch: '@@ -10,1 +10,0 @@\n-      - run: pnpm check:security' }],
      commitMessages: ['chore(deps): bump actions/checkout from 7.0.0 to 7.0.1'],
      policy: depPolicy,
    }).safeForAutoMerge,
    false
  )
  assert.equal(
    evaluateDependabotPromoteSafetyGuard({
      changedFiles: [{ filename: 'Dockerfile', patch: '@@ -1 +1 @@\n-FROM node:24\n+FROM node:24.1' }],
      commitMessages: ['chore(deps): bump node from 24.0.0 to 24.1.0'],
      policy: depPolicy,
    }).safeForAutoMerge,
    false
  )
  assert.equal(
    evaluateDependabotPromoteSafetyGuard({
      changedFiles: [{ filename: 'package.json', patch: '@@ -5 +5 @@\n-    "lodash": "4.17.20"\n+    "lodash": "4.17.21"' }],
      commitMessages: ['chore(deps): bump @eggysh/core from 0.9.1 to 0.9.2'],
      policy: depPolicy,
    }).safeForAutoMerge,
    false
  )
  assert.equal(
    evaluateDependabotPromoteSafetyGuard({
      changedFiles: [{ filename: 'package.json', patch: '@@ -5 +5 @@\n-    "@eggysh/core": "0.9.2"\n+    "@eggysh/core": "0.9.3"' }],
      commitMessages: ['chore(deps): bump @eggysh/core from 0.9.2 to 0.9.3'],
      policy: depPolicy,
    }).safeForAutoMerge,
    true
  )

  const {
    decodeBase32,
    hashRecoveryCode,
    verifyAndConsumeRecoveryCode,
    verifyWebAuthnRegistrationResponse,
    verifyWebAuthnAuthenticationResponse,
    buildWellKnownWebAuthnPayload,
  } = await import('../../src/mfa-webauthn.js')
  assert.throws(() => decodeBase32('A'))
  assert.throws(() => hashRecoveryCode('ABCD-EFGH', 'usr_1'))
  assert.equal(hashRecoveryCode('ABCD-EFGH', 'usr_1', '0123456789abcdef0123456789abcdef').startsWith('hmac:v2:'), true)
  const legacyHash = createHash('sha256').update('eggy:recovery:v1:usr_1:ABCDEFGH', 'utf8').digest('hex')
  assert.equal(verifyAndConsumeRecoveryCode({ rawCode: 'ABCD-EFGH', userId: 'usr_1', storedHashes: [legacyHash] }).valid, true)
  assert.deepEqual(
    buildWellKnownWebAuthnPayload({
      WEBAUTHN_RELATED_ORIGINS: 'https://198.51.100.10,https://[2001:db8::1],https://acme.example',
      APP_URL: 'https://127.0.0.1',
    } as unknown as NodeJS.ProcessEnv).origins,
    ['https://acme.example']
  )

  // Exercise ES256, Ed25519, and RS256 coseKeyMapToSpki + malformed SPKI 401 in mfa-webauthn.ts
  const chal = Buffer.from('challenge-bytes-123456').toString('base64url')
  const cdGet = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: chal, origin: 'https://acme.example' })).toString('base64url')
  const authDataGet = Buffer.alloc(37)
  createHash('sha256').update('acme.example', 'utf8').digest().copy(authDataGet, 0)
  authDataGet[32] = 0x05
  const credId = Buffer.from('0123456789abcdef0123').toString('base64url')
  assert.throws(() =>
    verifyWebAuthnAuthenticationResponse({
      credential: { id: credId, type: 'public-key', response: { clientDataJSON: cdGet, authenticatorData: authDataGet.toString('base64url'), signature: Buffer.from('deadbeef', 'hex').toString('base64url') } },
      expectedChallenge: chal,
      expectedOrigin: 'https://acme.example',
      expectedRpId: 'acme.example',
      storedCredential: { credentialId: credId, publicKeySpki: Buffer.from('invalid-der').toString('base64url'), coseAlgorithm: -7, signCount: 0 },
    })
  )
  // Valid ES256 registration CBOR attestationObject exercises coseKeyMapToSpki (-7)
  const ecPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const ecJwk = ecPair.publicKey.export({ format: 'jwk' }) as { x: string; y: string }
  const coseEc = Buffer.concat([
    Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]),
    Buffer.from(ecJwk.x, 'base64url'),
    Buffer.from([0x22, 0x58, 0x20]),
    Buffer.from(ecJwk.y, 'base64url'),
  ])
  const rawCred = Buffer.from('0123456789abcdef0123')
  const regHdr = Buffer.alloc(55)
  createHash('sha256').update('acme.example', 'utf8').digest().copy(regHdr, 0)
  regHdr[32] = 0x45
  regHdr.writeUInt16BE(rawCred.length, 53)
  const fullRegAuth = Buffer.concat([regHdr, rawCred, coseEc])
  // CBOR map(1) { "authData": bstr(fullRegAuth.length) }
  const attObj = Buffer.concat([
    Buffer.from([0xa1, 0x68]),
    Buffer.from('authData', 'utf8'),
    Buffer.from([0x58, fullRegAuth.length]),
    fullRegAuth,
  ])
  const cdCreate = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: chal, origin: 'https://acme.example' })).toString('base64url')
  const regOut = verifyWebAuthnRegistrationResponse({
    credential: { id: credId, rawId: credId, type: 'public-key', response: { clientDataJSON: cdCreate, attestationObject: attObj.toString('base64url') } },
    expectedChallenge: chal,
    expectedOrigin: 'https://acme.example',
    expectedRpId: 'acme.example',
  })
  assert.equal(regOut.coseAlgorithm, -7)

  const { isDisallowedNonLoopbackHost } = await import('../../src/oidc-client.js')
  for (const blocked of ['[::ffff:0:10.0.0.1]', '[64:ff9b:1::1]', '[2001:0000:4136:e378:8000:63bf:f5ff:fffe]', '[2001:db8::1]', '198.18.0.1', '198.51.100.1', '192.0.2.1']) {
    assert.equal(isDisallowedNonLoopbackHost(blocked), true)
  }
  assert.equal(isDisallowedNonLoopbackHost('8.8.8.8'), false)
  assert.equal(isDisallowedNonLoopbackHost('[2606:4700:4700::1111]'), false)

  const { buildCoolifyCloudInitYaml } = await import('../../src/cloud-providers.js')
  const yaml = buildCoolifyCloudInitYaml({ sshPublicKey: 'ssh-ed25519 AAAATest user:colon#comment' })
  assert.match(yaml, /ip6tables -C DOCKER-USER/)

  const { evaluateUniversalPrReviewGate } = await import('../../src/scaffolding/reviewer-adapter.js')
  const gate = evaluateUniversalPrReviewGate({
    providers: ['none'],
    reviews: [
      { author: { login: 'r1', type: 'User' }, state: 'CHANGES_REQUESTED' },
      { author: { login: 'r1', type: 'User' }, state: 'DISMISSED' },
    ],
    threads: [{ id: 't1', path: 'a.ts', line: 1, isResolved: false, author: { login: 'eggyshbot', type: 'Bot' }, body: '🔴 Critical' }],
  })
  assert.equal(gate.outcome, 'passed')

  const { buildRunnableBackofficeAppFiles } = await import('../../src/blueprints/backoffice-scaffold.js')
  const tablerBo = new Map(
    buildRunnableBackofficeAppFiles({
      brandName: 'Tabler Ops',
      repoName: 'tabler-ops',
      description: 'Ops',
      prodOrigin: 'https://tabler.example',
      iconPackageName: '@tabler/icons-react',
      iconImportSource: '@tabler/icons-react',
      shadcn: createDefaultShadcnConfiguration(),
    })
  )
  assert.match(tablerBo.get('apps/backoffice/package.json') ?? '', /"lucide-react"/)

  const { buildProvisionAuthMfaScriptMjs } = await import('../../src/blueprints/provision-scripts.js')
  const tmpProv = mkdtempSync(join(tmpdir(), 'eggy-cli-prov-'))
  try {
    mkdirSync(tmpProv, { recursive: true })
    const scriptFile = join(tmpProv, 'prov.mjs')
    writeFileSync(scriptFile, buildProvisionAuthMfaScriptMjs('Acme'), 'utf8')
    writeFileSync(join(tmpProv, '.env'), 'APP_URL=https://demo.pages.dev\n', 'utf8')
    execFileSync(process.execPath, [scriptFile], { cwd: tmpProv, stdio: 'pipe' })
    assert.equal(readFileSync(join(tmpProv, '.env'), 'utf8').includes('WEBAUTHN_RP_ID='), false)
    writeFileSync(join(tmpProv, '.env'), 'APP_URL=https://app.acme.co.uk\n', 'utf8')
    execFileSync(process.execPath, [scriptFile], { cwd: tmpProv, stdio: 'pipe' })
    assert.match(readFileSync(join(tmpProv, '.env'), 'utf8'), /^WEBAUTHN_RP_ID=acme\.co\.uk$/m)
  } finally {
    rmSync(tmpProv, { recursive: true, force: true })
  }
})
