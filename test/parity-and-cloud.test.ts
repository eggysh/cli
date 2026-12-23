/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  CliError,
  createDefaultEggyCreatePresetState,
  createDefaultNotificationSelection,
  createDefaultSurfaceSelection,
  decodeEggyCreatePresetToken,
  DEFAULT_EGGY_PRESET_TOKEN,
  encodeEggyCreatePresetToken,
  MAX_PAYMENT_GATEWAYS,
  parseAdditionalDatabaseSpec,
  parsePaymentGatewaysCsv,
  resolveInitialAiPromptInput,
  runCli,
  saveEggyCloudCredentials,
  writeCommonScaffoldingFiles,
  writeRunnableProjectFiles
} from '../src/index.js'

test('Eggy v6 Fixed 9-Char Base62 Preset-Token codec is bit-identical with Web App (always 9 chars like shadcn b44FiwNyC + legacy e09m backward-compat + max 1 payment gateway)', () => {
  assert.equal(MAX_PAYMENT_GATEWAYS, 1)
  const defaults = createDefaultEggyCreatePresetState()
  const defaultToken = encodeEggyCreatePresetToken(defaults)
  assert.equal(defaultToken, DEFAULT_EGGY_PRESET_TOKEN)
  assert.equal(defaultToken.length, 9)
  assert.match(defaultToken, /^e[0-9A-Za-z]{8}$/)
  // Legacy 4-char 'e09m' remains backward-compatible on decode
  assert.equal(decodeEggyCreatePresetToken('e09m').architecture, 'fullstack')
  const decodedDefault = decodeEggyCreatePresetToken(defaultToken)
  assert.equal(decodedDefault.architecture, 'fullstack')
  assert.equal(decodedDefault.defaultTheme, 'dark')
  assert.deepEqual(decodedDefault.paymentGateways, [])

  // 6-atom multi-panel customization (Team/Org governance + Coolify/Hetzner + shadcn Heading + Font + Payment Gateway + AI SDK) is ALWAYS 9 chars like shadcn `b44FiwNyC`
  const multiPanel6 = {
    ...defaults,
    shadcn: {
      ...defaults.shadcn,
      heading: 'playfair-display' as const,
      font: 'inter' as const
    },
    deployment: {
      ...defaults.deployment,
      target: 'coolify' as const,
      coolifyProvider: 'hetzner' as const
    },
    paymentGateways: parsePaymentGatewaysCsv('mitrans'),
    thirdParties: {
      ...defaults.thirdParties!,
      aiSdk: 'gemini' as const
    },
    governance: {
      ...defaults.governance!,
      accountType: 'organization' as const
    }
  }
  const shortMultiToken = encodeEggyCreatePresetToken(multiPanel6)
  assert.match(shortMultiToken, /^e[0-9A-Za-z]{8}$/)
  assert.equal(
    shortMultiToken.length,
    9,
    `Expected multi-panel Eggy Preset-Token === 9 chars like shadcn b44FiwNyC, got '${shortMultiToken}' (${shortMultiToken.length} chars)`
  )
  const decodedMulti6 = decodeEggyCreatePresetToken(shortMultiToken)
  assert.equal(decodedMulti6.shadcn.heading, 'playfair-display')
  assert.equal(decodedMulti6.shadcn.font, 'inter')
  assert.equal(decodedMulti6.deployment.target, 'coolify')
  assert.equal(decodedMulti6.deployment.coolifyProvider, 'hetzner')
  assert.deepEqual(decodedMulti6.paymentGateways, ['midtrans'])
  assert.equal(decodedMulti6.thirdParties?.aiSdk, 'gemini')
  assert.equal(decodedMulti6.governance?.accountType, 'organization')

  // 7-atom customization (+ MongoDB/Mongoose) is ALSO consistently 9 chars
  const multiPanel7 = {
    ...multiPanel6,
    database: {
      ...defaults.database,
      engine: 'mongodb' as const,
      provider: 'mongodb-atlas' as const,
      orm: 'mongoose' as const
    }
  }
  const tier2Token = encodeEggyCreatePresetToken(multiPanel7)
  assert.equal(tier2Token.length, 9)
  assert.match(tier2Token, /^e[0-9A-Za-z]{8}$/)
  const decodedMulti7 = decodeEggyCreatePresetToken(tier2Token)
  assert.equal(decodedMulti7.database.engine, 'mongodb')
  assert.equal(decodedMulti7.database.orm, 'mongoose')
  assert.deepEqual(decodedMulti7.paymentGateways, ['midtrans'])
  assert.equal(decodedMulti7.governance?.accountType, 'organization')

  // Enforce max 1 payment gateway in CSV parser
  assert.throws(
    () => parsePaymentGatewaysCsv('xendit,midtrans'),
    /at most 1 payment gateway/
  )

  const customized = {
    ...defaults,
    architecture: 'custom' as const,
    defaultTheme: 'light' as const,
    customLayers: {
      ...defaults.customLayers,
      customStack: true,
      programmingLanguages: ['typescript', 'go', 'rust'] as Array<
        'typescript' | 'go' | 'rust'
      >,
      customProgrammingLanguages: ['Zig', 'Elixir']
    },
    additionalDatabases: [
      parseAdditionalDatabaseSpec('redis:ioredis:upstash-redis'),
      parseAdditionalDatabaseSpec('mongodb:mongoose:mongodb-atlas')
    ],
    domainConfig: {
      ...defaults.domainConfig,
      prodSubdomainMode: 'app' as const,
      enableBackoffice: true,
      additionalSubdomains: ['docs', 'cdn', 'webhooks', 'billing-portal']
    },
    paymentGateways: parsePaymentGatewaysCsv('xendit'),
    surfaces: {
      ...createDefaultSurfaceSelection(),
      backoffice: true
    },
    notifications: {
      ...createDefaultNotificationSelection(),
      desktopIpc: true,
      realtimeTransport: 'ably' as const
    },
    governance: {
      ...defaults.governance!,
      releaseBranch: 'release-stg',
      hotfixBranch: 'hotfix-prod'
    }
  }

  const customToken = encodeEggyCreatePresetToken(customized)
  assert.equal(customToken.length, 9)
  assert.match(customToken, /^e[0-9A-Za-z]{8}$/)
  const roundTripped = decodeEggyCreatePresetToken(customToken)
  assert.equal(roundTripped.architecture, 'custom')
  assert.equal(roundTripped.defaultTheme, 'light')
  assert.deepEqual(roundTripped.customLayers.programmingLanguages, [
    'typescript',
    'go',
    'rust'
  ])
  assert.deepEqual(roundTripped.customLayers.customProgrammingLanguages, ['Zig', 'Elixir'])
  assert.equal(roundTripped.additionalDatabases?.length, 2)
  assert.equal(roundTripped.additionalDatabases?.[0]?.engine, 'redis')
  assert.equal(roundTripped.additionalDatabases?.[1]?.engine, 'mongodb')
  assert.deepEqual(roundTripped.paymentGateways, ['xendit'])
  assert.equal(roundTripped.surfaces.backoffice, true)
  assert.equal(roundTripped.notifications?.desktopIpc, true)
  assert.equal(roundTripped.notifications?.realtimeTransport, 'ably')
  assert.equal(roundTripped.domainConfig.prodSubdomainMode, 'app')
  assert.equal(roundTripped.governance?.releaseBranch, 'release-stg')
  assert.equal(roundTripped.governance?.hotfixBranch, 'hotfix-prod')
})

test('eggy create supports all Web App presets, emits Preset-Token, scaffolds multi-DB/payments/light-theme/backoffice, and warns on desktop-only flags', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'eggy-parity-create-'))
  try {
    const out: string[] = []
    const err: string[] = []
    const codePrint = await runCli(['create', '--print-preset'], {
      stdout: (l) => out.push(l),
      stderr: (l) => err.push(l),
      cwd: tempRoot
    })
    assert.equal(codePrint, 0)
    assert.equal(out.join('\n').trim(), DEFAULT_EGGY_PRESET_TOKEN)
    assert.equal(out.join('\n').trim().length, 9)

    const dryOut: string[] = []
    const dryErr: string[] = []
    const promptPath = join(tempRoot, 'product-goal.md')
    writeFileSync(
      promptPath,
      'Build a multi-tenant Indonesian SaaS billing dashboard with QRIS & Virtual Account checkout.\n',
      'utf8'
    )

    const codeDry = await runCli(
      [
        'create',
        'mnrendra/indo-saas',
        '--dry-run',
        '--json',
        '--project-type',
        'custom',
        '--custom-layers',
        'web,backend,custom',
        '--languages',
        'typescript,go',
        '--custom-languages',
        'Zig',
        '--default-theme',
        'light',
        '--add-db',
        'redis:ioredis:upstash-redis',
        '--add-db',
        'mongodb:prisma:mongodb-atlas',
        '--domain',
        'acme.id',
        '--prod-subdomain',
        'app',
        '--backoffice-subdomain',
        '--subdomains',
        'docs,cdn',
        '--social-auth',
        'github,google,apple',
        '--payment-gateways',
        'xendit',
        '--release-branch',
        'release-stg',
        '--hotfix-branch',
        'hotfix-prod',
        '--notif-transport',
        'ably',
        '--notif-desktop-ipc',
        '--ai-model',
        'gemini-3.1-pro',
        '--thinking-level',
        'max',
        '--ai-prompt',
        '@./product-goal.md',
        '--preview-ui',
        '--execute-ai-prompt',
        '--test-desktop-tray'
      ],
      {
        stdout: (l) => dryOut.push(l),
        stderr: (l) => dryErr.push(l),
        cwd: tempRoot
      }
    )
    assert.equal(codeDry, 0)
    const parsedDry = JSON.parse(dryOut.join('\n')) as {
      plan: {
        eggy_preset_token: string
        default_theme: string
        release_branch: string
        hotfix_branch: string
        additional_databases: Array<{ engine: string }>
        payment_gateways: string[]
        domain_subdomains: { prodHost: string; backofficeHost: string; allHosts: string[] }
      }
    }
    assert.match(parsedDry.plan.eggy_preset_token, /^e[0-9A-Za-z]+$/)
    assert.equal(parsedDry.plan.default_theme, 'light')
    assert.equal(parsedDry.plan.release_branch, 'release-stg/v*')
    assert.equal(parsedDry.plan.hotfix_branch, 'hotfix-prod/v*')
    assert.equal(parsedDry.plan.additional_databases.length, 2)
    assert.deepEqual(parsedDry.plan.payment_gateways, ['xendit'])
    assert.equal(parsedDry.plan.domain_subdomains.prodHost, 'app.acme.id')
    assert.equal(parsedDry.plan.domain_subdomains.backofficeHost, 'backoffice.acme.id')
    assert.ok(parsedDry.plan.domain_subdomains.allHosts.includes('docs.acme.id'))

    const joinedDryErr = dryErr.join('\n')
    assert.match(joinedDryErr, /Live Design System.*available on Eggy desktop app/)
    assert.match(joinedDryErr, /Autonomous AI coding agent.*available on Eggy desktop app/)
    assert.match(joinedDryErr, /Native OS tray.*available on Eggy desktop app/)

    // Enforce max 3 social auth providers on --social-auth
    const socialErr: string[] = []
    const badSocialCode = await runCli(
      [
        'create',
        'mnrendra/too-many-socials',
        '--dry-run',
        '--social-auth',
        'github,google,apple,microsoft'
      ],
      { stdout: () => {}, stderr: (l) => socialErr.push(l), cwd: tempRoot }
    )
    assert.notEqual(badSocialCode, 0)
    assert.match(socialErr.join('\n'), /at most 3 providers/)

    // Enforce max 1 payment gateway on --payment-gateways
    const paymentErr: string[] = []
    const badPaymentCode = await runCli(
      [
        'create',
        'mnrendra/too-many-gateways',
        '--dry-run',
        '--payment-gateways',
        'xendit,midtrans'
      ],
      { stdout: () => {}, stderr: (l) => paymentErr.push(l), cwd: tempRoot }
    )
    assert.notEqual(badPaymentCode, 0)
    assert.match(paymentErr.join('\n'), /at most 1 payment gateway/)

    // Block sensitive paths in --ai-prompt
    assert.throws(() => resolveInitialAiPromptInput('@./.env', tempRoot), CliError)

    // Verify light theme + backoffice + multi-db + payment gateway scaffolding files
    const scaffoldDir = join(tempRoot, 'scaffolded')
    writeCommonScaffoldingFiles({
      localPath: scaffoldDir,
      owner: 'mnrendra',
      repoName: 'indo-saas',
      description: 'Indonesian SaaS',
      mainBranch: 'main',
      devBranch: 'dev',
      releaseBranch: 'release-stg',
      hotfixBranch: 'hotfix-prod',
      projectType: 'fullstack',
      eggyPresetToken: parsedDry.plan.eggy_preset_token,
      defaultTheme: 'light',
      additionalDatabases: [parseAdditionalDatabaseSpec('redis:ioredis:upstash-redis')],
      surfaces: { ...createDefaultSurfaceSelection(), backoffice: true },
      notifications: createDefaultNotificationSelection(),
      paymentGateways: ['xendit'],
      aiPromptConfig: {
        model: 'gemini-3.1-pro',
        thinkingLevel: 'high',
        prompt: 'Build QRIS checkout.'
      }
    })
    writeRunnableProjectFiles({
      localPath: scaffoldDir,
      owner: 'mnrendra',
      repoName: 'indo-saas',
      description: 'Indonesian SaaS',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'fullstack',
      defaultTheme: 'light',
      surfaces: { ...createDefaultSurfaceSelection(), backoffice: true }
    })

    const layoutContent = readFileSync(
      join(scaffoldDir, 'apps/web/app/layout.tsx'),
      'utf8'
    )
    assert.doesNotMatch(layoutContent, /className="dark"/)
    assert.ok(
      existsSync(join(scaffoldDir, 'apps/web/app/(dashboard)/backoffice/page.tsx'))
    )
    assert.ok(existsSync(join(scaffoldDir, 'scripts/bootstrap-backoffice-owner.mjs')))
    assert.ok(existsSync(join(scaffoldDir, 'apps/backoffice/proxy.ts')))
    assert.ok(existsSync(join(scaffoldDir, 'apps/backoffice/app/page.tsx')))
    assert.ok(existsSync(join(scaffoldDir, 'apps/backoffice/lib/owner-onboarding-handoff.ts')))
    assert.ok(existsSync(join(scaffoldDir, 'apps/backoffice/components/backoffice-login-shell.tsx')))
    assert.ok(existsSync(join(scaffoldDir, 'apps/backoffice/components/views/users-tab.tsx')))
    assert.ok(existsSync(join(scaffoldDir, 'apps/backoffice/components/views/security-tab.tsx')))
    assert.ok(existsSync(join(scaffoldDir, 'apps/backoffice/test/backoffice.test.mjs')))
    assert.ok(existsSync(join(scaffoldDir, 'eggy/BACKOFFICE_BLUEPRINT.md')))
    assert.ok(existsSync(join(scaffoldDir, 'eggy/scaffolding/backoffice-ui-blocks.tsx')))

    const boBootstrapSrc = readFileSync(
      join(scaffoldDir, 'scripts/bootstrap-backoffice-owner.mjs'),
      'utf8'
    )
    assert.match(boBootstrapSrc, /generateSecurePassword\(24\)/)
    assert.match(boBootstrapSrc, /user-select:all/)
    assert.match(boBootstrapSrc, /bo_setup/)

    const rootPkgJson = JSON.parse(readFileSync(join(scaffoldDir, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>
    }
    assert.equal(
      rootPkgJson.scripts?.['backoffice:bootstrap-owner'],
      'node scripts/bootstrap-backoffice-owner.mjs'
    )
    const boSessionSrc = readFileSync(
      join(scaffoldDir, 'apps/backoffice/lib/backoffice-session-server.ts'),
      'utf8'
    )
    assert.ok(boSessionSrc.includes("BACKOFFICE_SESSION_COOKIE = 'bo_session'"))
    assert.ok(boSessionSrc.includes('BACKOFFICE_TOTP_ISSUER'))
    const boSecuritySrc = readFileSync(
      join(scaffoldDir, 'apps/backoffice/components/views/security-tab.tsx'),
      'utf8'
    )
    const s1 = boSecuritySrc.indexOf('Step 1 · Change Generated Initial Password')
    const s2 = boSecuritySrc.indexOf('Step 2 · 3-Channel Phone OTP')
    const s3 = boSecuritySrc.indexOf('Step 3 · 2FA / MFA Authenticator')
    const s4 = boSecuritySrc.indexOf('Step 4 · Setup Passkey')
    assert.ok(s1 > 0 && s2 > s1 && s3 > s2 && s4 > s3)

    const boLoginSrc = readFileSync(
      join(scaffoldDir, 'apps/backoffice/components/backoffice-login-shell.tsx'),
      'utf8'
    )
    assert.match(boLoginSrc, /variant="default"[\s\S]{0,350}Sign in with a Passkey/)
    assert.match(boLoginSrc, /variant="outline"[\s\S]{0,350}Continue with Google/)
    assert.match(boLoginSrc, /type="submit"[\s\S]{0,160}variant="secondary"[\s\S]{0,240}Continue to Backoffice/)

    // Run generated verifiers & Backoffice unit test directly on the scaffolded repository
    execFileSync(process.execPath, [join(scaffoldDir, 'scripts/verify-production-readiness.mjs')], {
      cwd: scaffoldDir,
      stdio: 'pipe'
    })
    execFileSync(process.execPath, [join(scaffoldDir, 'scripts/verify-design-system.mjs')], {
      cwd: scaffoldDir,
      stdio: 'pipe'
    })
    execFileSync(
      process.execPath,
      [join(scaffoldDir, 'scripts/verify-nextjs-best-practices.mjs')],
      {
        cwd: scaffoldDir,
        stdio: 'pipe'
      }
    )
    execFileSync(
      process.execPath,
      ['--test', join(scaffoldDir, 'apps/backoffice/test/backoffice.test.mjs')],
      {
        cwd: scaffoldDir,
        stdio: 'pipe'
      }
    )
    assert.ok(existsSync(join(scaffoldDir, 'eggy/MULTI_DATABASE_ARCHITECTURE.md')))
    assert.ok(existsSync(join(scaffoldDir, 'eggy/PAYMENT_GATEWAYS_BLUEPRINT.md')))
    assert.ok(existsSync(join(scaffoldDir, 'eggy/APP_SURFACES.json')))
    assert.ok(existsSync(join(scaffoldDir, 'eggy/NOTIFICATIONS_REALTIME.md')))
    assert.ok(existsSync(join(scaffoldDir, 'eggy/INITIAL_AI_PROMPT.md')))
    const envExample = readFileSync(join(scaffoldDir, '.env.example'), 'utf8')
    assert.match(envExample, /XENDIT_SECRET_KEY=/)
    assert.match(envExample, /REDIS_URL=/)
    const eggyJson = JSON.parse(
      readFileSync(join(scaffoldDir, '.github/eggy.json'), 'utf8')
    ) as { releaseBranch?: string; hotfixBranch?: string }
    assert.equal(eggyJson.releaseBranch, 'release-stg/v*')
    assert.equal(eggyJson.hotfixBranch, 'hotfix-prod/v*')
  } finally {
    rmSync(tempRoot, { recursive: true, force: true })
  }
})

test('Eggy CLI cloud & workspace parity commands authenticate via Bearer token and emit desktop app notices on GUI actions', async () => {
  const tempHome = mkdtempSync(join(tmpdir(), 'eggy-cloud-parity-'))
  const seenAuthHeaders: string[] = []

  const server = createServer((req, res) => {
    seenAuthHeaders.push(String(req.headers.authorization ?? ''))
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    res.setHeader('Content-Type', 'application/json')

    if (url.pathname === '/platform/hierarchy') {
      res.end(
        JSON.stringify({
          selfHostedOrganization: null,
          teams: [
            {
              id: 'team_personal',
              slug: 'mnrendra',
              name: 'mnrendra',
              ownerType: 'personal',
              isPersonal: true,
              myRole: 'owner',
              canEditName: true
            },
            {
              id: 'team_1',
              slug: 'eggysh',
              name: 'Eggy Studio',
              ownerType: 'organization',
              isPersonal: false,
              myRole: 'owner',
              canEditName: true
            }
          ],
          repositories: [
            {
              id: 'repo_1',
              teamId: 'team_1',
              teamSlug: 'eggysh',
              teamName: 'Eggy Studio',
              ownerType: 'organization',
              isPersonalOwner: false,
              ownerLogin: 'eggysh',
              name: 'eggy-app',
              fullName: 'eggysh/eggy-app',
              projectType: 'fullstack'
            }
          ],
          activeContext: {
            teamId: 'team_1',
            teamSlug: 'eggysh',
            teamName: 'Eggy Studio',
            ownerType: 'organization',
            isPersonalOwner: false,
            repositoryId: 'repo_1',
            repositoryFullName: 'eggysh/eggy-app'
          }
        })
      )
      return
    }
    if (url.pathname === '/platform/dashboard') {
      res.end(
        JSON.stringify({
          personalPlan: 'pro',
          subscriptions: [{ id: 'sub_1', plan: 'pro', status: 'active' }],
          webhookAudits: [{ event: 'pull_request', repository: 'eggysh/eggy-app', status: 'verified' }],
          tokenAudits: [{ workflow: 'pr.yml', repository: 'eggysh/eggy-app', createdAt: '2026-12-15T00:00:00Z' }],
          activeDevices: [{ id: 'dev_1', clientType: 'cli', clientName: 'MacBook-Pro' }]
        })
      )
      return
    }
    if (url.pathname === '/platform/integrations') {
      res.end(
        JSON.stringify({
          integrations: [
            { providerId: 'vercel', category: 'cloud', connected: true },
            { providerId: 'supabase', category: 'database', connected: true }
          ]
        })
      )
      return
    }
    if (url.pathname === '/monitoring/status') {
      res.end(JSON.stringify({ sentryConfigured: true, otelEnabled: true, healthy: true }))
      return
    }
    if (url.pathname === '/notifications') {
      res.end(
        JSON.stringify({
          unreadCount: 1,
          items: [{ id: 'n_1', severity: 'success', title: 'Release v0.1.0 published', readAt: null }]
        })
      )
      return
    }
    if (url.pathname === '/auth/session') {
      res.end(
        JSON.stringify({
          authenticated: true,
          user: {
            id: 'u_1',
            username: 'mnrendra',
            name: 'Muhammad Rendra',
            email: 'dev@eggy.example',
            linkedProviders: [{ provider: 'github', handle: '@mnrendra' }]
          }
        })
      )
      return
    }
    res.end(JSON.stringify({ ok: true }))
  })

  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', () => resolveListen()))
  const addr = server.address()
  const port = typeof addr === 'object' && addr ? addr.port : 0
  const baseUrl = `http://127.0.0.1:${port}`

  try {
    saveEggyCloudCredentials(
      {
        platformUrl: baseUrl,
        accessToken: 'eggy_cli_test_token_1234567890abcdef',
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        plan: 'pro',
        user: {
          id: 'u_1',
          username: 'mnrendra',
          email: 'dev@eggy.example',
          name: 'Muhammad Rendra',
          githubLogin: 'mnrendra'
        },
        savedAt: new Date().toISOString()
      },
      {},
      tempHome
    )

    const runCmd = async (args: string[]) => {
      const out: string[] = []
      const err: string[] = []
      const exitCode = await runCli(args, {
        stdout: (l) => out.push(l),
        stderr: (l) => err.push(l),
        homeDirectory: tempHome,
        cwd: tempHome,
        env: {}
      })
      return { exitCode, out: out.join('\n'), err: err.join('\n') }
    }

    const spacesRes = await runCmd(['spaces'])
    assert.equal(spacesRes.exitCode, 0)
    assert.match(spacesRes.out, /Eggy Studio \(@eggysh, type=team/)
    assert.match(spacesRes.out, /eggysh\/eggy-app/)

    const orgStatusRes = await runCmd(['org'])
    assert.equal(orgStatusRes.exitCode, 0)
    assert.match(orgStatusRes.out, /Self-Hosted Eggy/)

    const orgCreateRes = await runCmd(['org', 'create', '--name', 'Forbidden SaaS Org'])
    assert.equal(orgCreateRes.exitCode, 1)
    assert.match(orgCreateRes.err, /Self-Hosted Eggy/)

    const teamCreateRes = await runCmd(['team', 'create', '--name', 'New Team'])
    assert.equal(teamCreateRes.exitCode, 0)

    const teamRes = await runCmd(['team', 'list', '--json'])
    assert.equal(teamRes.exitCode, 0)
    assert.match(teamRes.out, /Eggy Studio/)

    const repoSelect = await runCmd(['repo', 'select', 'repo_1'])
    assert.equal(repoSelect.exitCode, 0)

    const integRes = await runCmd(['integrations', 'list'])
    assert.equal(integRes.exitCode, 0)
    assert.match(integRes.out, /vercel/)

    const simRes = await runCmd([
      'config',
      'simulate',
      '--head',
      'feat/add-login',
      '--base',
      'dev',
      '--title',
      'feat: add login',
      '--gui',
      '--json'
    ])
    assert.equal(simRes.exitCode, 0)
    assert.equal((JSON.parse(simRes.out) as { allowed: boolean }).allowed, true)
    assert.match(simRes.err, /available on Eggy desktop app/)

    const simMismatch = await runCmd([
      'config',
      'simulate',
      '--head',
      'feat/login',
      '--base',
      'dev',
      '--title',
      'feat: add login',
      '--json'
    ])
    assert.equal(simMismatch.exitCode, 0)
    assert.equal((JSON.parse(simMismatch.out) as { allowed: boolean }).allowed, false)

    const graphGui = await runCmd(['graph', '--gui'])
    assert.equal(graphGui.exitCode, 0)
    assert.match(graphGui.err, /available on Eggy desktop app/)

    const monitRes = await runCmd(['monitoring', 'status', '--json'])
    assert.equal(monitRes.exitCode, 0)
    assert.match(monitRes.out, /"healthy": true/)

    const auditRes = await runCmd(['audit', '--json'])
    assert.equal(auditRes.exitCode, 0)
    assert.match(auditRes.out, /pull_request/)

    const notifList = await runCmd(['notifications', 'list'])
    assert.equal(notifList.exitCode, 0)
    assert.match(notifList.out, /Release v0.1.0 published/)

    const notifTray = await runCmd(['notifications', 'tray'])
    assert.equal(notifTray.exitCode, 0)
    assert.match(notifTray.err, /available on Eggy desktop app/)

    const chatRes = await runCmd(['chat', 'Optimize database queries'])
    assert.equal(chatRes.exitCode, 0)
    assert.match(chatRes.err, /available on Eggy desktop app/)

    const profShow = await runCmd(['profile', 'show'])
    assert.equal(profShow.exitCode, 0)
    assert.match(profShow.out, /@mnrendra/)

    const profAvatar = await runCmd(['profile', 'avatar'])
    assert.equal(profAvatar.exitCode, 0)
    assert.match(profAvatar.err, /available on Eggy desktop app/)

    const profPasskeyAdd = await runCmd(['profile', 'passkey', 'add'])
    assert.equal(profPasskeyAdd.exitCode, 0)
    assert.match(profPasskeyAdd.err, /available on Eggy desktop app/)

    const billingRes = await runCmd(['billing', 'status'])
    assert.equal(billingRes.exitCode, 0)
    assert.match(billingRes.out, /pro/)

    const deviceRes = await runCmd(['device', 'list'])
    assert.equal(deviceRes.exitCode, 0)
    assert.match(deviceRes.out, /MacBook-Pro/)

    assert.ok(
      seenAuthHeaders.every((h) => h === 'Bearer eggy_cli_test_token_1234567890abcdef')
    )
  } finally {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
    rmSync(tempHome, { recursive: true, force: true })
  }
})

test('GitHub App & GitHub Action CLI Parity: Preset-Token, Marketplace Flags, Custom Icon Sanitizer, & Runnable Verified Scaffolds Pass Readiness + Node 24 Tests', async () => {
  const { execFileSync } = await import('node:child_process')
  const { resolveMarketplaceIconFileInput } = await import('../src/commands/create.js')
  const { writeRunnableProjectFiles } = await import('../src/scaffolds/runnable-project.js')
  const { writeCommonScaffoldingFiles, writeInitialRepositoryFiles } = await import('../src/templates.js')

  const tempRoot = mkdtempSync(join(tmpdir(), 'eggy-gh-marketplace-'))
  try {
    // 1. CLI --dry-run --json plans deployment="none" for github-action and deployment="vercel" for github-app
    const actionDryOut: string[] = []
    const actionDryCode = await runCli(
      [
        'create',
        'mnrendra/eggy-guard-action',
        '--project-type',
        'github-action',
        '--marketplace-category',
        'security',
        '--marketplace-secondary-category',
        'code-quality',
        '--action-icon',
        'zap',
        '--action-color',
        'blue',
        '--dry-run',
        '--json'
      ],
      { stdout: (l) => actionDryOut.push(l), stderr: () => {}, cwd: tempRoot }
    )
    assert.equal(actionDryCode, 0)
    const actionPlan = JSON.parse(actionDryOut.join('\n')) as {
      plan: { project_type: string; deployment: string; eggy_preset_token: string }
    }
    assert.equal(actionPlan.plan.project_type, 'github-action')
    assert.equal(actionPlan.plan.deployment, 'none')
    assert.equal(
      decodeEggyCreatePresetToken(actionPlan.plan.eggy_preset_token).distribution?.githubMarketplace
        .primaryCategory,
      'security'
    )

    const appDryOut: string[] = []
    const appDryCode = await runCli(
      [
        'create',
        'mnrendra/eggy-guard-app',
        '--project-type',
        'github-app',
        '--marketplace-category',
        'code-review',
        '--app-permissions',
        'gitops-release',
        '--dry-run',
        '--json'
      ],
      { stdout: (l) => appDryOut.push(l), stderr: () => {}, cwd: tempRoot }
    )
    assert.equal(appDryCode, 0)
    const appPlan = JSON.parse(appDryOut.join('\n')) as {
      plan: { project_type: string; deployment: string; eggy_preset_token: string }
    }
    assert.equal(appPlan.plan.project_type, 'github-app')
    assert.equal(appPlan.plan.deployment, 'vercel')
    assert.equal(
      decodeEggyCreatePresetToken(appPlan.plan.eggy_preset_token).distribution?.githubMarketplace
        .appPermissionPreset,
      'gitops-release'
    )

    // 2. --marketplace-icon security validator blocks XSS SVG and accepts clean SVG
    const evilSvgPath = join(tempRoot, 'evil.svg')
    writeFileSync(evilSvgPath, '<svg><script>alert(1)</script></svg>', 'utf8')
    assert.throws(() => resolveMarketplaceIconFileInput(evilSvgPath, tempRoot), /script/i)

    const cleanSvgPath = join(tempRoot, 'brand-icon.svg')
    writeFileSync(
      cleanSvgPath,
      '<svg viewBox="0 0 512 512" width="512" height="512"><rect width="512" height="512" rx="96" fill="#2563eb"/></svg>',
      'utf8'
    )
    const validatedIcon = resolveMarketplaceIconFileInput(cleanSvgPath, tempRoot)
    assert.equal(validatedIcon.valid, true)
    assert.equal(validatedIcon.assetPath, 'assets/marketplace-icon.svg')

    // 3. Full local scaffold of `github-action` passes verify-production-readiness.mjs, verify-marketplace-readiness.mjs, and test/action.test.mjs!
    const actionRepoDir = join(tempRoot, 'eggy-guard-action')
    writeInitialRepositoryFiles({
      localPath: actionRepoDir,
      repoName: 'eggy-guard-action',
      description: 'Verified signed Node 24 GitHub Action for Eggy.',
      license: 'MIT',
      copyrightHolder: 'mnrendra',
      projectType: 'github-action'
    })
    writeCommonScaffoldingFiles({
      localPath: actionRepoDir,
      owner: 'mnrendra',
      repoName: 'eggy-guard-action',
      description: 'Verified signed Node 24 GitHub Action for Eggy.',
      mainBranch: 'main',
      devBranch: 'dev',
      mode: 'app',
      projectType: 'github-action'
    })
    writeRunnableProjectFiles({
      localPath: actionRepoDir,
      owner: 'mnrendra',
      repoName: 'eggy-guard-action',
      description: 'Verified signed Node 24 GitHub Action for Eggy.',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'github-action',
      marketplaceIcon: validatedIcon,
      distribution: decodeEggyCreatePresetToken(actionPlan.plan.eggy_preset_token).distribution,
      preserveExisting: true
    })

    execFileSync(process.execPath, ['scripts/verify-production-readiness.mjs'], {
      cwd: actionRepoDir,
      stdio: 'pipe'
    })
    execFileSync(process.execPath, ['scripts/verify-marketplace-readiness.mjs'], {
      cwd: actionRepoDir,
      stdio: 'pipe'
    })
    execFileSync(process.execPath, ['--test', 'test/action.test.mjs'], {
      cwd: actionRepoDir,
      stdio: 'pipe'
    })

    // 4. Full local scaffold of `github-app` passes verify-production-readiness.mjs, verify-marketplace-readiness.mjs, and test/github-app.test.mjs!
    const appRepoDir = join(tempRoot, 'eggy-guard-app')
    writeInitialRepositoryFiles({
      localPath: appRepoDir,
      repoName: 'eggy-guard-app',
      description: 'Verified signed Node 24 GitHub App for Eggy.',
      license: 'MIT',
      copyrightHolder: 'mnrendra',
      projectType: 'github-app'
    })
    writeCommonScaffoldingFiles({
      localPath: appRepoDir,
      owner: 'mnrendra',
      repoName: 'eggy-guard-app',
      description: 'Verified signed Node 24 GitHub App for Eggy.',
      mainBranch: 'main',
      devBranch: 'dev',
      mode: 'app',
      projectType: 'github-app'
    })
    writeRunnableProjectFiles({
      localPath: appRepoDir,
      owner: 'mnrendra',
      repoName: 'eggy-guard-app',
      description: 'Verified signed Node 24 GitHub App for Eggy.',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'github-app',
      deploymentMethod: 'coolify',
      distribution: decodeEggyCreatePresetToken(appPlan.plan.eggy_preset_token).distribution,
      preserveExisting: true
    })

    execFileSync(process.execPath, ['scripts/verify-production-readiness.mjs'], {
      cwd: appRepoDir,
      stdio: 'pipe'
    })
    execFileSync(process.execPath, ['scripts/verify-marketplace-readiness.mjs'], {
      cwd: appRepoDir,
      stdio: 'pipe'
    })
    execFileSync(process.execPath, ['--test', 'test/github-app.test.mjs'], {
      cwd: appRepoDir,
      stdio: 'pipe'
    })
  } finally {
    rmSync(tempRoot, { recursive: true, force: true })
  }
})

test('eggy create defaults Backoffice ON for fullstack (web+backend) and OFF for frontend-only or --no-backoffice', async () => {
  const capturePlan = async (args: string[]) => {
    const out: string[] = []
    const err: string[] = []
    const code = await runCli(['create', ...args, '--print-preset', '--json'], {
      stdout: (line) => out.push(line),
      stderr: (line) => err.push(line)
    })
    assert.equal(code, 0, `stderr: ${err.join('\n')}`)
    return JSON.parse(out.join('\n')) as { eggy_preset_token: string }
  }

  const fullstackDefault = decodeEggyCreatePresetToken(
    (await capturePlan(['--project-type', 'fullstack'])).eggy_preset_token
  )
  assert.equal(fullstackDefault.surfaces.backoffice, true)
  assert.equal(fullstackDefault.domainConfig.enableBackoffice, true)

  const frontendOnly = decodeEggyCreatePresetToken(
    (await capturePlan(['--project-type', 'web-frontend'])).eggy_preset_token
  )
  assert.equal(frontendOnly.surfaces.backoffice, false)
  assert.equal(frontendOnly.domainConfig.enableBackoffice, false)

  const fullstackOptOut = decodeEggyCreatePresetToken(
    (await capturePlan(['--project-type', 'fullstack', '--no-backoffice'])).eggy_preset_token
  )
  assert.equal(fullstackOptOut.surfaces.backoffice, false)
  assert.equal(fullstackOptOut.domainConfig.enableBackoffice, false)

  const frontendOptIn = decodeEggyCreatePresetToken(
    (await capturePlan(['--project-type', 'web-frontend', '--backoffice'])).eggy_preset_token
  )
  assert.equal(frontendOptIn.surfaces.backoffice, true)
  assert.equal(frontendOptIn.domainConfig.enableBackoffice, true)

  // Verify scaffolded @workspace/core verifyPasswordScrypt accepts 6-part binary-salt scrypt hashes
  // written by scripts/bootstrap-backoffice-owner.mjs (regression guard for salt Buffer parity)
  const tempRoot = mkdtempSync(join(tmpdir(), 'eggy-bo-scrypt-parity-'))
  try {
    writeRunnableProjectFiles({
      localPath: tempRoot,
      owner: 'mnrendra',
      repoName: 'scrypt-parity-app',
      description: 'Backoffice scrypt parity check.',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'fullstack',
      surfaces: {
        landingPage: true,
        authPages: true,
        dashboard: true,
        profile: true,
        cookieDialog: true,
        backoffice: true
      }
    })
    const coreIdxSrc = readFileSync(join(tempRoot, 'packages/core/src/index.ts'), 'utf8')
    const bootstrapSrc = readFileSync(join(tempRoot, 'scripts/bootstrap-backoffice-owner.mjs'), 'utf8')
    assert.match(coreIdxSrc, /Buffer\.from\(saltHex, 'hex'\)/)
    assert.match(coreIdxSrc, /if \(parts\.length === 6\)/)
    assert.match(bootstrapSrc, /const saltBuf = randomBytes\(16\)/)
    assert.match(bootstrapSrc, /scryptSync\(password, saltBuf, 64/)
    assert.equal(bootstrapSrc.includes('text-transform:uppercase'), false)

    const authClientSrc = readFileSync(
      join(tempRoot, 'apps/web/components/auth-card.tsx'),
      'utf8'
    )
    assert.match(authClientSrc, /disabled=\{busyAction !== null\}/)
    assert.equal(authClientSrc.includes("disabled={busyAction === 'passkey'}"), false)

    const profileClientSrc = readFileSync(
      join(tempRoot, 'apps/web/components/profile-view.tsx'),
      'utf8'
    )
    assert.match(profileClientSrc, /hasSavedRecoveryCodes/)
    assert.match(profileClientSrc, /disabled=\{!hasSavedRecoveryCodes\}/)
    assert.match(profileClientSrc, /I&apos;ve Saved My Backup Codes/)
    assert.equal(profileClientSrc.includes('ch.toUpperCase()'), false)

    const webDashShellSrc = readFileSync(
      join(tempRoot, 'apps/web/components/dashboard-shell.tsx'),
      'utf8'
    )
    assert.equal(
      webDashShellSrc.includes('<span>Profile & Security</span>'),
      false,
      'Scaffolded Web left nav must not duplicate Profile & Security alongside the bottom-left profile menu'
    )
    assert.match(webDashShellSrc, /initialProfile\.avatarDataUrl/)
    assert.match(webDashShellSrc, /Account Settings/)

    const boConsoleShellSrc = readFileSync(
      join(tempRoot, 'apps/backoffice/components/backoffice-console-shell.tsx'),
      'utf8'
    )
    assert.equal(
      boConsoleShellSrc.includes("{ id: 'security', label: 'Account Security'"),
      false,
      'Scaffolded Backoffice left nav must not duplicate Account Security alongside the bottom-left profile menu'
    )
    assert.match(boConsoleShellSrc, /<SidebarFooter[\s\S]*Account Security/)
    assert.match(boConsoleShellSrc, /<SidebarFooter[\s\S]*resolvedAvatarUrl/)
    assert.ok(existsSync(join(tempRoot, 'apps/backoffice/components/views/staff-tab.tsx')))
    assert.ok(existsSync(join(tempRoot, 'apps/backoffice/components/views/cookies-tab.tsx')))
    assert.ok(existsSync(join(tempRoot, 'apps/backoffice/components/views/emails-tab.tsx')))
    assert.ok(existsSync(join(tempRoot, 'apps/backoffice/components/views/alerts-tab.tsx')))
    assert.ok(existsSync(join(tempRoot, 'apps/web/app/api/cookie-consent/route.ts')))

    const cookieApiSrc = readFileSync(
      join(tempRoot, 'apps/web/app/api/cookie-consent/route.ts'),
      'utf8'
    )
    assert.match(cookieApiSrc, /sec-gpc/)
    assert.match(cookieApiSrc, /eggy-platform-telemetry\.json/)

    const boCookiesSrc = readFileSync(
      join(tempRoot, 'apps/backoffice/components/views/cookies-tab.tsx'),
      'utf8'
    )
    assert.match(boCookiesSrc, /User Cookie Consents/)
    assert.match(boCookiesSrc, /Active Session Cookies/)
    assert.match(boCookiesSrc, /Recent Consent Receipts/)
  } finally {
    rmSync(tempRoot, { recursive: true, force: true })
  }
})
