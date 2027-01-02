/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { stripNonCloudProviderSecretsFromEnv } from '../../src/commands/coolify.js'
import {
  hasVerifiedPeerHumanApproval,
  runWatchPrReviewWorkflow,
  stripSensitiveSubprocessEnv
} from '../../src/commands/push.js'
import { runSlackWorkflow } from '../../src/commands/slack.js'
import {
  assertSafeWorkspaceSecretFile,
  runVercelHardenSecretsWorkflow,
  runVercelWorkflow,
  writeAtomicSecretFile0600
} from '../../src/commands/vercel.js'
import type { ExecRunner } from '../../src/git.js'
import { writeRunnableProjectFiles } from '../../src/scaffolds/runnable-project.js'
import { writeCommonScaffoldingFiles } from '../../src/templates.js'

const FAKE_SLACK_TOKEN = ['xoxb', '999999', '888888', 'Wave15TestTokenValue'].join('-')

test('[S-05] eggy vercel enforces validateSafeVercelApiBase, workspace symlink containment, default production-only owner secrets, scrypt$ validation, and non-destructive harden-secrets PATCH', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'eggy-w15-s05-'))
  const outsideDir = mkdtempSync(join(tmpdir(), 'eggy-w15-s05-out-'))
  try {
    mkdirSync(join(workDir, 'apps', 'backoffice'), { recursive: true })

    // 1. SSRF rejection on harden-secrets VERCEL_API_BASE
    await assert.rejects(
      () =>
        runVercelHardenSecretsWorkflow({
          projectName: 'acme-web',
          env: { VERCEL_TOKEN: 'vtok_test', VERCEL_API_BASE: 'https://evil-attacker.example' }
        }),
      /VERCEL_API_BASE|api\.vercel\.com/i
    )

    // 2. Symlink & workspace containment guards
    const outsideSecret = join(outsideDir, 'stolen.env')
    writeFileSync(outsideSecret, 'SAFE=1\n', 'utf8')
    assert.throws(
      () => assertSafeWorkspaceSecretFile(workDir, outsideSecret),
      /escapes workspace root/i
    )
    const symOwnerPath = join(workDir, '.env.backoffice-owner.local')
    symlinkSync(outsideSecret, symOwnerPath)
    assert.throws(
      () => writeAtomicSecretFile0600(symOwnerPath, 'SECRET=1\n', workDir),
      /symbolic link/i
    )
    rmSync(symOwnerPath, { force: true })

    // 3. Reject corrupted / dotenv-expanded BACKOFFICE_OWNER_PASSWORD_HASH
    const noopFetch: typeof fetch = async (input) => {
      const url = String(input)
      if (url === 'https://api.vercel.com/v2/user') {
        return new Response(JSON.stringify({ user: { username: 'acme' } }), { status: 200 })
      }
      if (url.startsWith('https://api.vercel.com/v9/projects/') && url.includes('/env')) {
        return new Response(JSON.stringify({ envs: [] }), { status: 200 })
      }
      if (url.startsWith('https://api.vercel.com/v9/projects/')) {
        return new Response(JSON.stringify({ id: 'prj_s05', accountId: 'team_s05' }), { status: 200 })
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
          fetchFn: noopFetch,
          exec: (() => '') as ExecRunner,
          env: {
            VERCEL_TOKEN: 'vtok_test',
            BACKOFFICE_OWNER_EMAIL: 'owner@acme.example',
            BACKOFFICE_OWNER_PASSWORD_HASH: 'scrypt' // corrupted by unquoted $ expansion
          }
        }),
      /Invalid BACKOFFICE_OWNER_PASSWORD_HASH format/
    )

    // 4. Default production-only isolation, ordered VPN push before CGNAT flag, single-quoted scrypt$, and merged superadmin emails
    const fakeTsSecret = ['tskey', 'client', 'kW15Id', 'mockSecretValue777'].join('-')
    const upsertedOrder: Array<{ key: string; target: string[]; value: string }> = []
    const trackingFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url === 'https://api.vercel.com/v2/user') {
        return new Response(JSON.stringify({ user: { username: 'acme' } }), { status: 200 })
      }
      if (url.startsWith('https://api.vercel.com/v9/projects/') && url.includes('/env')) {
        return new Response(JSON.stringify({ envs: [] }), { status: 200 })
      }
      if (url.startsWith('https://api.vercel.com/v9/projects/')) {
        return new Response(JSON.stringify({ id: 'prj_s05', accountId: 'team_s05' }), { status: 200 })
      }
      if (url === 'https://api.tailscale.com/api/v2/oauth/token' && method === 'POST') {
        return new Response(JSON.stringify({ access_token: 'tok_ts', expires_in: 3600 }), { status: 200 })
      }
      if (url.startsWith('https://api.tailscale.com/api/v2/tailnet/-/devices')) {
        return new Response(
          JSON.stringify({ devices: [{ authorized: true, connectedToControl: true, os: 'macOS' }] }),
          { status: 200 }
        )
      }
      if (url.includes('/env?upsert=true') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          key: string
          value: string
          target: string[]
        }
        upsertedOrder.push(body)
        return new Response(JSON.stringify({ created: body.key }), { status: 200 })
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
      fetchFn: trackingFetch,
      exec: (() => '') as ExecRunner,
      env: {
        VERCEL_TOKEN: 'vtok_test',
        TAILSCALE_OAUTH_CLIENT_SECRET: fakeTsSecret,
        BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN: '1',
        BACKOFFICE_OWNER_EMAIL: 'owner@acme.example',
        BACKOFFICE_SUPERADMIN_EMAILS: 'co-founder@acme.example'
      }
    })

    for (const ownerKey of [
      'BACKOFFICE_OWNER_PASSWORD_HASH',
      'BACKOFFICE_OWNER_TOTP_SECRET_HEX',
      'BACKOFFICE_VPN_HEADER_SECRET',
      'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET'
    ]) {
      const calls = upsertedOrder.filter((e) => e.key === ownerKey)
      assert.equal(calls.length, 1, `${ownerKey} must only be synced once to production`)
      assert.deepEqual(calls[0]?.target, ['production'])
    }

    const secretIdx = upsertedOrder.findIndex(
      (e) => e.key === 'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET'
    )
    const cgnatIdx = upsertedOrder.findIndex(
      (e) => e.key === 'BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN'
    )
    assert.ok(cgnatIdx >= 0 && secretIdx > cgnatIdx, 'Plain/standard keys sync before owner secrets')

    const superadminEntry = upsertedOrder.find((e) => e.key === 'BACKOFFICE_SUPERADMIN_EMAILS')
    assert.equal(superadminEntry?.value, 'co-founder@acme.example,owner@acme.example')

    const ownerEnvRaw = readFileSync(join(workDir, '.env.backoffice-owner.local'), 'utf8')
    assert.match(ownerEnvRaw, /^BACKOFFICE_OWNER_PASSWORD_HASH='scrypt\$\d+\$\d+\$\d+\$[0-9a-f]+\$[0-9a-f]+'$/m)

    // 5. Non-destructive harden-secrets: in-place PATCH on reusable nonProd & zero DELETE when POST body.failed occurs
    const ops: string[] = []
    const hardenPatchFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      ops.push(`${method} ${url}`)
      if (method === 'GET' && url.includes('/v10/projects/acme-web/env')) {
        return new Response(
          JSON.stringify({
            envs: [
              { id: 'env_prod_combo', key: 'SLACK_BOT_TOKEN', type: 'encrypted', target: ['production', 'preview'] },
              { id: 'env_prev_existing', key: 'SLACK_BOT_TOKEN', type: 'sensitive', target: ['preview'] }
            ]
          }),
          { status: 200 }
        )
      }
      if (method === 'GET' && url.includes('/v1/projects/acme-web/env/env_prod_combo')) {
        return new Response(JSON.stringify({ value: FAKE_SLACK_TOKEN }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }
    const hardened = await runVercelHardenSecretsWorkflow({
      projectName: 'acme-web',
      env: { VERCEL_TOKEN: 'vtok_test' },
      fetchFn: hardenPatchFetch
    })
    assert.equal(hardened.hardenedCount, 1)
    assert.equal(ops.some((o) => o.startsWith('DELETE ')), false)
    assert.equal(ops.filter((o) => o.startsWith('PATCH ')).length, 2)

    const failOps: string[] = []
    await assert.rejects(
      () =>
        runVercelHardenSecretsWorkflow({
          projectName: 'acme-web',
          env: { VERCEL_TOKEN: 'vtok_test' },
          fetchFn: async (input, init) => {
            const url = String(input)
            const method = (init?.method ?? 'GET').toUpperCase()
            failOps.push(`${method} ${url}`)
            if (method === 'GET' && url.includes('/v10/projects/acme-web/env')) {
              return new Response(
                JSON.stringify({
                  envs: [{ id: 'env_combo_2', key: 'SLACK_BOT_TOKEN', type: 'plain', target: ['production', 'preview'] }]
                }),
                { status: 200 }
              )
            }
            if (method === 'GET' && url.includes('/v1/projects/acme-web/env/env_combo_2')) {
              return new Response(JSON.stringify({ value: FAKE_SLACK_TOKEN }), { status: 200 })
            }
            if (method === 'POST') {
              return new Response(
                JSON.stringify({ created: [], failed: [{ error: { code: 'ENV_CONFLICT' } }] }),
                { status: 200 }
              )
            }
            return new Response(JSON.stringify({ ok: true }), { status: 200 })
          }
        }),
      /Failed to create split non-production sensitive env/
    )
    assert.equal(failOps.some((o) => o.startsWith('DELETE ')), false)
  } finally {
    rmSync(workDir, { recursive: true, force: true })
    rmSync(outsideDir, { recursive: true, force: true })
  }
})

test('[S-06, S-09, P-07.2] eggy slack & scaffolds enforce Tern binary-only logging, monorepo root & git-tracked .env protection, private channel isolation, Vercel teamId, FQDN validation, and trusted proxy feedback guard', async () => {
  const monoRoot = mkdtempSync(join(tmpdir(), 'eggy-w15-s06-'))
  const homeDir = mkdtempSync(join(tmpdir(), 'eggy-w15-s06-home-'))
  const subAppDir = join(monoRoot, 'apps', 'web')
  mkdirSync(subAppDir, { recursive: true })
  mkdirSync(join(monoRoot, '.vercel'), { recursive: true })
  writeFileSync(join(monoRoot, 'package.json'), JSON.stringify({ name: 'mono-root', private: true }), 'utf8')
  writeFileSync(join(subAppDir, 'package.json'), JSON.stringify({ name: 'web-sub', private: true }), 'utf8')
  writeFileSync(
    join(monoRoot, '.vercel', 'project.json'),
    JSON.stringify({ projectId: 'prj_team_1', orgId: 'team_acme_99' }),
    'utf8'
  )

  const createdChannels: Array<{ name: string; isPrivate: boolean }> = []
  const vercelUrls: string[] = []
  const mockServer = createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1')
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(Buffer.from(c)))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
      if (reqUrl.pathname === '/api/auth.test') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, team: 'Mono HQ', user_id: 'U_BOT' }))
        return
      }
      if (reqUrl.pathname === '/api/users.list') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, members: [] }))
        return
      }
      if (reqUrl.pathname === '/api/conversations.list') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            ok: true,
            channels: [
              // Public #executive channel must NOT be reused for private executive alerts!
              { id: 'C_PUB_EXEC', name: 'executive', is_private: false, is_member: true, creator: 'U_HUMAN', topic: { value: 'Public chat' } }
            ],
            response_metadata: { next_cursor: '' }
          })
        )
        return
      }
      if (reqUrl.pathname === '/api/conversations.create') {
        createdChannels.push({
          name: String(body.name || ''),
          isPrivate: Boolean(body.is_private)
        })
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            ok: true,
            channel: { id: `C_${String(body.name || 'ch')}`, name: String(body.name || 'ch') }
          })
        )
        return
      }
      if (reqUrl.pathname.startsWith('/v9/') || reqUrl.pathname.startsWith('/v10/') || reqUrl.pathname.startsWith('/v1/')) {
        vercelUrls.push(`${reqUrl.pathname}${reqUrl.search}`)
        if (reqUrl.pathname.startsWith('/v9/projects/')) {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ id: 'prj_team_1', name: 'mono-app' }))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, created: { key: body.key } }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
    })
  })
  await new Promise<void>((r) => mockServer.listen(0, '127.0.0.1', r))
  const port = (mockServer.address() as { port: number }).port
  const base = `http://127.0.0.1:${port}`

  try {
    // 1. Reject invalid / private / IP --app-domain values
    for (const badDomain of ['127.0.0.1', 'localhost', 'internal.local', 'api.acme.com:8443/hook']) {
      await assert.rejects(
        () =>
          runSlackWorkflow({
            cwd: subAppDir,
            homeDirectory: homeDir,
            appDomain: badDomain,
            scaffoldOnly: true,
            yes: true
          }),
        /Invalid '--app-domain'/
      )
    }

    // 2. Reject writing secrets into git-tracked .env
    await assert.rejects(
      () =>
        runSlackWorkflow({
          cwd: subAppDir,
          homeDirectory: homeDir,
          preset: 'compact',
          yes: true,
          exec: ((cmd, args) => {
            if (cmd === 'git' && args[0] === 'rev-parse') return `${monoRoot}\n`
            if (cmd === 'git' && args[0] === 'remote') return 'https://github.com/acme/mono-app.git\n'
            if (cmd === 'git' && args[0] === 'ls-files') return '.env\n'
            return ''
          }) as ExecRunner,
          env: {
            SLACK_BOT_TOKEN: FAKE_SLACK_TOKEN,
            SLACK_API_BASE: `${base}/api`,
            NO_SYNC_VERCEL: '1'
          }
        }),
      /git-tracked file '\.env'/
    )

    // 3. Subdir monorepo root discovery, private #executive isolation, Tern binary-only host.luau, and Vercel teamId forwarding
    const okRes = await runSlackWorkflow({
      cwd: subAppDir,
      homeDirectory: homeDir,
      preset: 'compact',
      onConflict: 'reuse',
      appDomain: 'api.acme.example',
      setupLocal: true,
      withTern: true,
      noSyncSecrets: true,
      yes: true,
      exec: ((cmd, args) => {
        if (cmd === 'git' && args[0] === 'rev-parse') return `${monoRoot}\n`
        if (cmd === 'git' && args[0] === 'remote') return 'https://github.com/acme/mono-app.git\n'
        return ''
      }) as ExecRunner,
      env: {
        SLACK_BOT_TOKEN: FAKE_SLACK_TOKEN,
        VERCEL_TOKEN: 'vtok_team_test',
        SLACK_API_BASE: `${base}/api`,
        VERCEL_API_BASE: base
      }
    })

    assert.equal(existsSync(join(monoRoot, '.env')), true)
    assert.equal(existsSync(join(subAppDir, '.env')), false)
    assert.ok(
      createdChannels.some((c) => c.name === 'mono-app-executive' && c.isPrivate === true),
      'Private #executive must never reuse public #executive'
    )
    assert.ok(okRes.warnings.some((w) => w.includes('requires private visibility')))

    const luauTxt = readFileSync(
      join(
        homeDir,
        'Library',
        'Application Support',
        'Tern',
        'plugins',
        'mono-app-slack',
        'host.luau'
      ),
      'utf8'
    )
    assert.match(luauTxt, /Executable: " \.\. cmd_name/)
    assert.doesNotMatch(luauTxt, /Command: " \.\. tostring\(ev\.line/)

    assert.ok(vercelUrls.some((u) => u.startsWith('/v9/projects/mono-app?teamId=team_acme_99')))
    assert.ok(vercelUrls.some((u) => u.startsWith('/v10/projects/prj_team_1/env?') && u.includes('teamId=team_acme_99')))
    assert.ok(vercelUrls.some((u) => u.startsWith('/v1/webhooks?teamId=team_acme_99')))

    // 4. [S-09 & P-07.2] Coolify .dockerignore staff store path, fail-closed invalid staff store path, and trusted-proxy /api/feedback
    const scafDir = mkdtempSync(join(tmpdir(), 'eggy-w15-s09-'))
    try {
      writeFileSync(
        join(scafDir, '.env'),
        'BACKOFFICE_STAFF_STORE_PATH=secrets/custom-staff.json\n',
        'utf8'
      )
      writeCommonScaffoldingFiles({
        localPath: scafDir,
        owner: 'acme',
        repoName: 'coolify-svc',
        description: 'Coolify service',
        mainBranch: 'main',
        devBranch: 'dev',
        mode: 'app',
        projectType: 'backend',
        backend: {
          framework: 'nestjs',
          packageManager: 'pnpm',
          monorepo: false,
          database: 'postgres',
          orm: 'prisma',
          databaseProvider: 'supabase',
          deployment: 'coolify',
          nestjsDevtools: false,
          nestjsObserve: false,
          nestjsMau: false
        }
      })
      const dockerignore = readFileSync(join(scafDir, '.dockerignore'), 'utf8')
      assert.match(dockerignore, /secrets\/custom-staff\.json/)

      writeRunnableProjectFiles({
        localPath: scafDir,
        owner: 'acme',
        repoName: 'coolify-svc',
        description: 'Fullstack app',
        mainBranch: 'main',
        devBranch: 'dev',
        projectType: 'fullstack',
        preserveExisting: true
      })
      const feedbackRoute = readFileSync(
        join(scafDir, 'apps', 'web', 'app', 'api', 'feedback', 'route.ts'),
        'utf8'
      )
      assert.match(feedbackRoute, /process\.env\.VERCEL === '1'/)
      assert.match(feedbackRoute, /process\.env\.TRUST_PROXY === '1'/)

      writeFileSync(join(scafDir, '.env'), 'BACKOFFICE_STAFF_STORE_PATH=.\n', 'utf8')
      assert.throws(
        () =>
          writeRunnableProjectFiles({
            localPath: scafDir,
            owner: 'acme',
            repoName: 'coolify-svc',
            description: 'Docker app',
            mainBranch: 'main',
            devBranch: 'dev',
            projectType: 'docker',
            preserveExisting: false
          }),
        /BACKOFFICE_STAFF_STORE_PATH/
      )
    } finally {
      rmSync(scafDir, { recursive: true, force: true })
    }
  } finally {
    await new Promise<void>((r) => mockServer.close(() => r()))
    rmSync(monoRoot, { recursive: true, force: true })
    rmSync(homeDir, { recursive: true, force: true })
  }
})

test('[PR-CLI1] STEM_TO_TEST_FILES coverage mapping, ROOT_HELP deps listing, THIRD_PARTY_NOTICES.md packaging, POSIX .githooks, and fail-closed hooks.json parse guard', async () => {
  const cliRoot = existsSync(join(import.meta.dirname, '..', '..', 'scripts', 'run-compiled-tests.mjs'))
    ? join(import.meta.dirname, '..', '..')
    : join(import.meta.dirname, '..', '..', '..')
  const { pathToFileURL } = await import('node:url')
  const runnerModUrl = pathToFileURL(join(cliRoot, 'scripts', 'run-compiled-tests.mjs')).href
  const runnerMod = (await import(runnerModUrl)) as {
    resolveChangedTestTargets: (
      pkgDir: string,
      defaults: string[],
      runGit: () => string
    ) => string[]
  }
  const resolvedTargets = runnerMod.resolveChangedTestTargets(
    cliRoot,
    ['.test-build/test/unit/*.test.js'],
    () =>
      [
        'src/scaffolds/runnable-project.ts',
        'src/commands/ops.ts',
        'src/commands/daemon.ts',
        'src/cloud.ts',
        'src/github.ts'
      ].join('\n')
  )
  assert.ok(resolvedTargets.includes('.test-build/test/create.test.js'))
  assert.ok(resolvedTargets.includes('.test-build/test/ops-and-daemon.test.js'))
  assert.ok(resolvedTargets.includes('.test-build/test/parity-and-cloud.test.js'))
  assert.ok(resolvedTargets.includes('.test-build/test/push.test.js'))
  assert.ok(resolvedTargets.includes('.test-build/test/release.test.js'))

  const { ROOT_HELP } = await import('../../src/cli-help-catalog.js')
  assert.match(ROOT_HELP, /\bdeps \[action\] \[options\]/)

  const pkgJson = JSON.parse(readFileSync(join(cliRoot, 'package.json'), 'utf8')) as {
    files?: string[]
  }
  assert.ok(pkgJson.files?.includes('THIRD_PARTY_NOTICES.md'))
  const notices = readFileSync(join(cliRoot, 'THIRD_PARTY_NOTICES.md'), 'utf8')
  assert.match(notices, /Mozilla Public License Version 2\.0 \(MPL-2\.0\)/)

  const preCommit = readFileSync(join(cliRoot, '.githooks', 'pre-commit'), 'utf8')
  const preMerge = readFileSync(join(cliRoot, '.githooks', 'pre-merge-commit'), 'utf8')
  const refTx = readFileSync(join(cliRoot, '.githooks', 'reference-transaction'), 'utf8')
  assert.match(preCommit, /scripts\/verify-security\.mjs/)
  assert.match(preMerge, /release\/\*/)
  assert.match(refTx, /refs\/heads\/release\/\*/)
  assert.equal(refTx.includes('<<EOF'), false)

  // Fail-closed hooks.json parse guard: never overwrite user's ~/.gemini/config/hooks.json on syntax error
  const sbRoot = mkdtempSync(join(tmpdir(), 'eggy-cli1-hooks-'))
  const sbHome = mkdtempSync(join(tmpdir(), 'eggy-cli1-home-'))
  const slackSrv = createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1')
    res.writeHead(200, { 'content-type': 'application/json' })
    if (u.pathname === '/api/auth.test') {
      res.end(JSON.stringify({ ok: true, team: 'Acme', user_id: 'U1' }))
      return
    }
    if (u.pathname === '/api/users.list') {
      res.end(JSON.stringify({ ok: true, members: [] }))
      return
    }
    if (u.pathname === '/api/conversations.list') {
      res.end(JSON.stringify({ ok: true, channels: [], response_metadata: { next_cursor: '' } }))
      return
    }
    if (u.pathname === '/api/conversations.create') {
      res.end(JSON.stringify({ ok: true, channel: { id: 'C_NEW', name: 'ops' } }))
      return
    }
    res.end(JSON.stringify({ ok: true }))
  })
  await new Promise<void>((r) => slackSrv.listen(0, '127.0.0.1', r))
  const sPort = (slackSrv.address() as { port: number }).port
  try {
    writeFileSync(join(sbRoot, 'package.json'), JSON.stringify({ name: 'demo-hooks', private: true }), 'utf8')
    const hooksPath = join(sbHome, '.gemini', 'config', 'hooks.json')
    mkdirSync(join(sbHome, '.gemini', 'config'), { recursive: true })
    const malformedHooks = '{ /* user comment */ "myHook": true }\n'
    writeFileSync(hooksPath, malformedHooks, 'utf8')
    await assert.rejects(
      () =>
        runSlackWorkflow({
          cwd: sbRoot,
          homeDirectory: sbHome,
          setupLocal: true,
          noScaffold: true,
          noSyncSecrets: true,
          noSyncVercel: true,
          noSyncWebhooks: true,
          noBrowser: true,
          yes: true,
          exec: ((cmd, args) => {
            if (cmd === 'git' && args[0] === 'rev-parse') return `${sbRoot}\n`
            if (cmd === 'git' && args[0] === 'remote') return 'https://github.com/acme/demo-hooks.git\n'
            return ''
          }) as ExecRunner,
          env: {
            SLACK_BOT_TOKEN: FAKE_SLACK_TOKEN,
            SLACK_API_BASE: `http://127.0.0.1:${sPort}/api`
          }
        }),
      /Refusing to overwrite.*hooks\.json/
    )
    assert.equal(readFileSync(hooksPath, 'utf8'), malformedHooks, 'Malformed hooks.json must remain untouched')
  } finally {
    await new Promise<void>((r) => slackSrv.close(() => r()))
    rmSync(sbRoot, { recursive: true, force: true })
    rmSync(sbHome, { recursive: true, force: true })
  }

  // Subprocess env secret sanitizers (`stripSensitiveSubprocessEnv` & `stripNonCloudProviderSecretsFromEnv`)
  const strippedSubEnv = stripSensitiveSubprocessEnv(
    {
      PATH: '/usr/bin',
      HOME: '/tmp/home',
      GH_TOKEN: 'ghp_secret',
      NPM_TOKEN: 'npm_secret',
      AUTH_SECRET: 'auth_sec',
      CUSTOM_API_KEY: 'api_k',
      DB_PASSWORD: 'pw',
      SSH_PRIVATE_KEY: 'pk',
      INTERNAL_AUTH_KEY: 'ak'
    },
    { GIT_TERMINAL_PROMPT: '0' }
  )
  assert.equal(strippedSubEnv.PATH, '/usr/bin')
  assert.equal(strippedSubEnv.GIT_TERMINAL_PROMPT, '0')
  assert.equal(strippedSubEnv.GH_TOKEN, undefined)
  assert.equal(strippedSubEnv.NPM_TOKEN, undefined)
  assert.equal(strippedSubEnv.AUTH_SECRET, undefined)
  assert.equal(strippedSubEnv.CUSTOM_API_KEY, undefined)
  assert.equal(strippedSubEnv.DB_PASSWORD, undefined)
  assert.equal(strippedSubEnv.SSH_PRIVATE_KEY, undefined)
  assert.equal(strippedSubEnv.INTERNAL_AUTH_KEY, undefined)

  const strippedCloudEnv = stripNonCloudProviderSecretsFromEnv({
    PATH: '/usr/bin',
    HCLOUD_TOKEN: 'hc_keep_for_cloud_cli',
    DIGITALOCEAN_ACCESS_TOKEN: 'do_keep_for_cloud_cli',
    GH_TOKEN: 'gh_strip',
    GITHUB_TOKEN: 'gh2_strip',
    EGGY_TOKEN: 'eggy_strip',
    NPM_TOKEN: 'npm_strip',
    VERCEL_TOKEN: 'v_strip',
    SLACK_BOT_TOKEN: 's_strip',
    COOLIFY_API_TOKEN: 'c_strip',
    SUPABASE_ACCESS_TOKEN: 'sb_strip',
    NEON_API_KEY: 'n_strip',
    RESEND_API_KEY: 'r_strip',
    STRIPE_SECRET_KEY: 'st_strip',
    POLAR_ACCESS_TOKEN: 'p_strip',
    AUTH_SECRET: 'a_strip',
    ENCRYPTION_MASTER_KEY: 'm_strip'
  })
  assert.equal(strippedCloudEnv.HCLOUD_TOKEN, 'hc_keep_for_cloud_cli')
  assert.equal(strippedCloudEnv.DIGITALOCEAN_ACCESS_TOKEN, 'do_keep_for_cloud_cli')
  assert.equal(strippedCloudEnv.GH_TOKEN, undefined)
  assert.equal(strippedCloudEnv.GITHUB_TOKEN, undefined)
  assert.equal(strippedCloudEnv.ENCRYPTION_MASTER_KEY, undefined)

  // Peer human approval gate (`hasVerifiedPeerHumanApproval`): headSha, DISMISSED, CHANGES_REQUESTED, self-approval, bot, & Org write permission
  const headSha = 'aaaa1111bbbb2222cccc3333dddd4444eeee5555'
  // 1. Rejects missing commit_id, older commit_id, untrusted association, bot, and PR author self-approval
  assert.equal(
    await hasVerifiedPeerHumanApproval({
      reviews: [
        { user: { login: 'pr-author', type: 'User' }, state: 'APPROVED', commit_id: headSha, author_association: 'MEMBER' },
        { user: { login: 'coderabbitai[bot]', type: 'Bot' }, state: 'APPROVED', commit_id: headSha, author_association: 'CONTRIBUTOR' },
        { user: { login: 'peer-stale', type: 'User' }, state: 'APPROVED', commit_id: 'oldsha', author_association: 'MEMBER' },
        { user: { login: 'peer-nocommit', type: 'User' }, state: 'APPROVED', commit_id: '', author_association: 'MEMBER' },
        { user: { login: 'outsider', type: 'User' }, state: 'APPROVED', commit_id: headSha, author_association: 'NONE' }
      ],
      headSha,
      prAuthorLogin: 'pr-author',
      isOrganizationRepo: false,
      requestCollaboratorPermission: async () => ({ ok: true, data: { permission: 'write' } })
    }),
    false
  )
  // 2. Rejects APPROVED that was later DISMISSED or superseded by CHANGES_REQUESTED
  assert.equal(
    await hasVerifiedPeerHumanApproval({
      reviews: [
        { user: { login: 'peer-one', type: 'User' }, state: 'APPROVED', commit_id: headSha, author_association: 'MEMBER' },
        { user: { login: 'peer-one', type: 'User' }, state: 'DISMISSED', commit_id: headSha, author_association: 'MEMBER' },
        { user: { login: 'peer-two', type: 'User' }, state: 'APPROVED', commit_id: headSha, author_association: 'MEMBER' },
        { user: { login: 'peer-two', type: 'User' }, state: 'CHANGES_REQUESTED', commit_id: headSha, author_association: 'MEMBER' }
      ],
      headSha,
      prAuthorLogin: 'pr-author',
      isOrganizationRepo: false,
      requestCollaboratorPermission: async () => ({ ok: true, data: { permission: 'write' } })
    }),
    false
  )
  // 3. Organization repo rejects 'read' collaborator + API failure, accepts 'write'/'maintain'/'admin', and preserves APPROVED across later COMMENTED
  assert.equal(
    await hasVerifiedPeerHumanApproval({
      reviews: [
        { user: { login: 'triage-only', type: 'User' }, state: 'APPROVED', commit_id: headSha, author_association: 'MEMBER' },
        { user: { login: 'api-error-user', type: 'User' }, state: 'APPROVED', commit_id: headSha, author_association: 'MEMBER' },
        { user: { login: 'maintainer-peer', type: 'User' }, state: 'APPROVED', commit_id: headSha, author_association: 'COLLABORATOR' },
        { user: { login: 'maintainer-peer', type: 'User' }, state: 'COMMENTED', commit_id: headSha, author_association: 'COLLABORATOR' }
      ],
      headSha,
      prAuthorLogin: 'pr-author',
      isOrganizationRepo: true,
      requestCollaboratorPermission: async (login) => {
        if (login === 'triage-only') return { ok: true, data: { permission: 'read' } }
        if (login === 'api-error-user') throw new Error('network error')
        return { ok: true, data: { permission: 'maintain' } }
      }
    }),
    true
  )
  // 4. Personal repo accepts verified non-author collaborator APPROVED on exact headSha
  assert.equal(
    await hasVerifiedPeerHumanApproval({
      reviews: [
        { user: { login: 'trusted-collab', type: 'User' }, state: 'APPROVED', commit_id: headSha, author_association: 'COLLABORATOR' }
      ],
      headSha,
      prAuthorLogin: 'pr-author',
      isOrganizationRepo: false,
      requestCollaboratorPermission: async () => ({ ok: false, data: null })
    }),
    true
  )

  // `runWatchPrReviewWorkflow`: strips secrets from git remote env and refuses vacuous APPROVED when 0 CI checks & 0 head reviews exist
  let capturedRemoteEnv: NodeJS.ProcessEnv | undefined
  let watchPollCount = 0
  const watchResult = await runWatchPrReviewWorkflow({
    prNumber: 42,
    reviewers: 'none',
    intervalSec: 3,
    timeoutSec: 30,
    env: {
      GH_TOKEN: 'ghp_watch_secret_must_strip',
      GITHUB_API_URL: 'https://api.github.example',
      GITHUB_GRAPHQL_URL: 'https://api.github.example/graphql'
    },
    sleep: async () => undefined,
    exec: ((cmd, args, opts) => {
      if (cmd === 'git' && args[0] === 'remote') {
        capturedRemoteEnv = opts?.env
        return 'https://github.com/acme/watch-demo.git\n'
      }
      return ''
    }) as ExecRunner,
    fetchImpl: (async (input) => {
      const u = String(input)
      if (u.endsWith('/pulls/42')) {
        watchPollCount += 1
        return new Response(JSON.stringify({ state: 'open', merged: false, head: { sha: headSha } }), { status: 200 })
      }
      if (u.includes('/check-runs')) {
        // Poll 1: zero checks -> must NOT return vacuous APPROVED! Poll 2: completed check -> returns APPROVED.
        const checkRuns =
          watchPollCount >= 2
            ? [{ id: 1, name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } }]
            : []
        return new Response(JSON.stringify({ total_count: checkRuns.length, check_runs: checkRuns }), { status: 200 })
      }
      if (u.includes('/status?')) {
        return new Response(JSON.stringify({ total_count: 0, statuses: [] }), { status: 200 })
      }
      if (u.includes('/reviews?')) {
        return new Response(JSON.stringify([]), { status: 200 })
      }
      if (u.includes('/issues/42/comments')) {
        return new Response(JSON.stringify([]), { status: 200 })
      }
      if (u.endsWith('/graphql')) {
        return new Response(
          JSON.stringify({
            data: {
              repository: {
                pullRequest: {
                  reviewDecision: null,
                  reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] }
                }
              }
            }
          }),
          { status: 200 }
        )
      }
      return new Response(JSON.stringify({}), { status: 200 })
    }) as typeof fetch
  })
  assert.equal(watchResult.status, 'APPROVED')
  assert.equal(watchResult.repository, 'acme/watch-demo')
  assert.equal(watchPollCount, 2, 'Watch loop must wait past poll 1 when zero CI checks and zero reviews exist')
  assert.equal(capturedRemoteEnv?.GH_TOKEN, undefined, 'git remote subprocess env must strip GH_TOKEN')
  assert.equal(capturedRemoteEnv?.GIT_TERMINAL_PROMPT, '0')
})
