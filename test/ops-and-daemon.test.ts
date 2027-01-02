/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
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
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  isLocalBranchSafelyMerged,
  pruneRemoteGarbageBranches,
  pruneWorktreesAndReleaseCleanLocks
} from '../src/branch-hygiene.js'
import { defaultExecRunner } from '../src/git.js'
import {
  detectPolyglotEcosystem,
  getScaffoldingPaths,
  listOpenRepositoryIssues,
  queryLocalDaemonStatus,
  readStoredDaemonState,
  renderPolyglotCiWorkflow,
  runCli,
  startInProcessDaemonServer,
  stopLocalDaemon,
  validateSafeDeviceVerificationUrl,
  writeCommonScaffoldingFiles,
} from '../src/index.js'

test('listOpenRepositoryIssues paginates past 100 open PRs/Issues and filters pull_request items', async () => {
  const requestedUrls: string[] = []
  const mockClient = {
    request: async <T = unknown>(url: string) => {
      requestedUrls.push(url)
      if (url === '/repos/eggysh/big-repo/issues?state=open&per_page=100') {
        // 100 open Pull Requests flooding page 1
        const prs = Array.from({ length: 100 }, (_, idx) => ({
          number: idx + 1,
          title: `feat: pr ${idx + 1}`,
          pull_request: { url: 'https://api.github.com/...' },
        }))
        return { status: 200, ok: true, data: prs as unknown as T, errorMessage: '' }
      }
      if (url === '/repos/eggysh/big-repo/issues?state=open&per_page=100&page=2') {
        const page2 = [
          {
            number: 142,
            node_id: 'I_142',
            title: 'feat: Support OAuth2.0 PKCE',
            html_url: 'https://github.com/eggysh/big-repo/issues/142',
          },
        ]
        return { status: 200, ok: true, data: page2 as unknown as T, errorMessage: '' }
      }
      return { status: 404, ok: false, data: null, errorMessage: 'Not found' }
    },
  }

  const res = await listOpenRepositoryIssues(mockClient, '/repos/eggysh/big-repo')
  assert.equal(res.ok, true)
  assert.equal(requestedUrls.length, 2)
  assert.equal(res.items.length, 1)
  assert.equal(res.items[0]!.number, 142)
})

test('polyglot detection, eggy status, eggy login/whoami/logout, and v0.2.0 background loopback daemon security work end-to-end', async () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-ops-daemon-'))
  const homeDir = join(sandbox, 'home')
  const goRepo = join(sandbox, 'go-service')
  const rustRepo = join(sandbox, 'rust-engine')

  try {
    execFileSync('git', ['init', '-b', 'main', goRepo], { stdio: 'ignore' })
    writeFileSync(join(goRepo, 'go.mod'), 'module example.com/svc\n\ngo 1.24\n', 'utf8')
    execFileSync(
      'git',
      ['-c', 'user.name=Dev', '-c', 'user.email=dev@eggy.example', '-c', 'commit.gpgsign=false', 'add', '.'],
      { cwd: goRepo }
    )
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Dev',
        '-c',
        'user.email=dev@eggy.example',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-m',
        'feat: initial go module',
      ],
      { cwd: goRepo, stdio: 'ignore' }
    )

    execFileSync('git', ['init', '-b', 'main', rustRepo], { stdio: 'ignore' })
    writeFileSync(join(rustRepo, 'Cargo.toml'), '[package]\nname = "engine"\nversion = "0.1.0"\n', 'utf8')

    // 1. Polyglot detector & SHA-pinned CI generator
    assert.equal(detectPolyglotEcosystem(goRepo), 'go')
    assert.equal(detectPolyglotEcosystem(rustRepo), 'rust')
    const goCi = renderPolyglotCiWorkflow({
      ecosystem: 'go',
      mainBranch: 'main',
      devBranch: 'dev',
    })
    assert.match(goCi, /go test \.\//)
    assert.match(goCi, /actions\/checkout@[0-9a-f]{40}/)
    assert.match(goCi, /persist-credentials: false/)

    // 2. `eggy status --offline --json` calculates v0.1.0 next SemVer release cleanly
    const statusOut: string[] = []
    const statusErr: string[] = []
    const statusCode = await runCli(['status', '--offline', '--json'], {
      cwd: goRepo,
      homeDirectory: homeDir,
      stdout: (l) => statusOut.push(l),
      stderr: (l) => statusErr.push(l),
    })
    assert.equal(statusCode, 0, statusErr.join('\n'))
    const statusJson = JSON.parse(statusOut.join('\n')) as {
      ecosystem: string
      currentBranch: string
      nextCalculatedTag: string
      workingTreeClean: boolean
    }
    assert.equal(statusJson.ecosystem, 'go')
    assert.equal(statusJson.currentBranch, 'main')
    assert.equal(statusJson.nextCalculatedTag, 'v0.1.0')
    assert.equal(statusJson.workingTreeClean, true)

    // 3. `eggy login`, `eggy whoami`, and `eggy logout` Device Flow with 0o600 permissions
    let pollCalls = 0
    const saasServer = createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json')
      if (req.method === 'POST' && req.url === '/device/start') {
        res.end(
          JSON.stringify({
            deviceCode: 'devcode_0123456789abcdef0123456789',
            userCode: 'EGGY-2026',
            verificationUri: 'http://127.0.0.1/device',
            verificationUriComplete: 'http://127.0.0.1/device?code=EGGY-2026',
            expiresInSeconds: 60,
            intervalSeconds: 0.05,
          })
        )
        return
      }
      if (req.method === 'POST' && req.url === '/device/poll') {
        pollCalls += 1
        if (pollCalls === 1) {
          res.end(JSON.stringify({ status: 'pending', expiresInSeconds: 55 }))
          return
        }
        res.end(
          JSON.stringify({
            status: 'approved',
            accessToken: 'eggy_cli_verifiedToken0123456789abcdef',
            tokenType: 'Bearer',
            expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            plan: 'pro',
            user: {
              id: 'usr_1',
              username: 'mnrendra',
              email: 'maintainer@example.com',
              name: 'Muhammad Rendra',
              githubLogin: 'mnrendra',
            },
          })
        )
        return
      }
      if (req.method === 'GET' && req.url === '/device/me') {
        res.end(
          JSON.stringify({
            authenticated: true,
            plan: 'pro',
            workspacesCount: 2,
            user: {
              id: 'usr_1',
              username: 'mnrendra',
              email: 'maintainer@example.com',
              name: 'Muhammad Rendra',
              githubLogin: 'mnrendra',
            },
          })
        )
        return
      }
      res.statusCode = 404
      res.end(JSON.stringify({ error: 'Not found' }))
    })
    await new Promise<void>((r) => saasServer.listen(0, '127.0.0.1', r))
    const saasOrigin = `http://127.0.0.1:${(saasServer.address() as AddressInfo).port}`

    try {
      const loginOut: string[] = []
      const loginCode = await runCli(
        ['login', '--url', saasOrigin, '--no-browser', '--json'],
        {
          homeDirectory: homeDir,
          stdout: (l) => loginOut.push(l),
          stderr: () => {},
        }
      )
      assert.equal(loginCode, 0)
      const credMode = statSync(join(homeDir, '.config', 'eggy', 'credentials.json')).mode & 0o777
      assert.equal(credMode, 0o600)

      const whoamiOut: string[] = []
      const whoamiCode = await runCli(['whoami', '--json'], {
        homeDirectory: homeDir,
        stdout: (l) => whoamiOut.push(l),
        stderr: () => {},
      })
      assert.equal(whoamiCode, 0)
      const whoamiJson = JSON.parse(whoamiOut.join('\n')) as {
        authenticated: boolean
        plan: string
        workspacesCount: number
      }
      assert.equal(whoamiJson.authenticated, true)
      assert.equal(whoamiJson.plan, 'pro')
      assert.equal(whoamiJson.workspacesCount, 2)

      // 4. Local Background Daemon IPC (`v0.2.0` Desktop App foundation): health, workspace registration, DNS-rebinding & Origin CSRF defense
      const daemon = await startInProcessDaemonServer({
        homeDirectory: homeDir,
        refreshIntervalMs: 60_000,
      })
      try {
        const status = await queryLocalDaemonStatus({ homeDirectory: homeDir })
        assert.equal(status.running, true)
        assert.equal(status.health?.cloudAuthenticated, true)
        assert.equal(status.health?.cloudPlan, 'pro')

        // Unauthenticated IPC call -> 401
        const unauthRes = await fetch(`http://127.0.0.1:${daemon.port}/v1/health`)
        assert.equal(unauthRes.status, 401)

        // Browser drive-by Origin attack -> 403
        const csrfRes = await fetch(`http://127.0.0.1:${daemon.port}/v1/health`, {
          headers: {
            Authorization: `Bearer ${daemon.token}`,
            Origin: 'https://malicious-site.example',
          },
        })
        assert.equal(csrfRes.status, 403)

        // Trusted Tauri v2 Desktop App webview Origin -> 200 + strict CORS preflight 204 on shortened /exec, /health, /repos/*
        const preflightEvil = await fetch(`http://127.0.0.1:${daemon.port}/exec`, {
          method: 'OPTIONS',
          headers: {
            Origin: 'https://evil.example',
          },
        })
        assert.equal(preflightEvil.status, 403)

        const preflightTauri = await fetch(`http://127.0.0.1:${daemon.port}/exec`, {
          method: 'OPTIONS',
          headers: {
            Origin: 'tauri://localhost',
          },
        })
        assert.equal(preflightTauri.status, 204)
        assert.equal(preflightTauri.headers.get('access-control-allow-origin'), 'tauri://localhost')

        const tauriRes = await fetch(`http://127.0.0.1:${daemon.port}/health`, {
          headers: {
            Authorization: `Bearer ${daemon.token}`,
            Origin: 'tauri://localhost',
          },
        })
        assert.equal(tauriRes.status, 200)

        // Executing local action on an UNREGISTERED path MUST fail closed with 403!
        const unregActRes = await fetch(`http://127.0.0.1:${daemon.port}/exec`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${daemon.token}`,
            Origin: 'tauri://localhost',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            workspacePath: rustRepo,
            action: 'status',
          }),
        })
        assert.equal(unregActRes.status, 403)

        // Register Go workspace over shortened IPC (/spaces/add) and read telemetry
        const regRes = await fetch(`http://127.0.0.1:${daemon.port}/spaces/add`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${daemon.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ path: goRepo }),
        })
        assert.equal(regRes.status, 200)
        const regBody = (await regRes.json()) as {
          ok: boolean
          workspaces: Array<{ currentBranch: string }>
        }
        assert.equal(regBody.ok, true)
        assert.equal(regBody.workspaces.length, 1)
        assert.equal(regBody.workspaces[0]!.currentBranch, 'main')

        // Execute status & multi-cloud coolify-scaffold via Desktop IPC (/exec) on registered Go workspace
        const statusActRes = await fetch(`http://127.0.0.1:${daemon.port}/exec`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${daemon.token}`,
            Origin: 'tauri://localhost',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            workspacePath: goRepo,
            action: 'status',
          }),
        })
        assert.equal(statusActRes.status, 200)

        const coolifyActRes = await fetch(`http://127.0.0.1:${daemon.port}/exec`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${daemon.token}`,
            Origin: 'tauri://localhost',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            workspacePath: goRepo,
            action: 'coolify-scaffold',
            coolifyProvider: 'google-cloud',
            coolifyAppDomain: 'go-svc.eggy.sh',
          }),
        })
        assert.equal(coolifyActRes.status, 200)
        assert.equal(existsSync(join(goRepo, 'infra/coolify-cloud-init.yaml')), true)
        assert.equal(existsSync(join(goRepo, 'infra/provision-coolify-vm.sh')), true)

        const stopped = await stopLocalDaemon({ homeDirectory: homeDir })
        assert.equal(stopped, true)
      } finally {
        await daemon.close()
      }

      const logoutOut: string[] = []
      await runCli(['logout', '--json'], {
        homeDirectory: homeDir,
        stdout: (l) => logoutOut.push(l),
        stderr: () => {},
      })
      assert.equal((JSON.parse(logoutOut.join('\n')) as { cleared: boolean }).cleared, true)
    } finally {
      await new Promise<void>((r) => saasServer.close(() => r()))
    }
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('eggy-cli Monitoring & World-Class Stack scaffolding preset writes centralized eggy/ directory, .env.example, and .github/eggy.json', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'eggy-mon-scaffold-'))
  try {
    const expectedPaths = getScaffoldingPaths('app', {
      projectType: 'general',
      monitoringProvider: 'sentry',
    })
    assert.ok(expectedPaths.includes('eggy/FEATURES_SETUP.md'))
    assert.ok(expectedPaths.includes('eggy/AI_AUTOPILOT.md'))
    assert.ok(expectedPaths.includes('eggy/THIRD_PARTY_STACK.md'))
    assert.ok(expectedPaths.includes('eggy/scaffolding/integrations-blueprint.ts'))
    assert.ok(expectedPaths.includes('.env.example'))

    const written = writeCommonScaffoldingFiles({
      localPath: dir,
      owner: 'eggysh',
      repoName: 'monitored-service',
      description: 'Monitored with Sentry + OpenTelemetry + World-Class Stack',
      mainBranch: 'main',
      devBranch: 'dev',
      mode: 'app',
      monitoring: {
        provider: 'sentry',
        plan: 'free',
        errorTracking: true,
        performanceTracing: true,
        uptimeHealthCheck: true,
      },
      stack: {
        botProtection: 'turnstile',
        uptime: 'betterstack',
        analytics: 'posthog',
        cache: 'upstash-redis',
        queue: 'inngest',
        billing: 'polar',
        storage: 'cloudflare-r2',
        e2e: 'playwright',
      },
    })
    assert.ok(written.includes('eggy/FEATURES_SETUP.md'))
    assert.ok(existsSync(join(dir, 'eggy/FEATURES_SETUP.md')))
    assert.ok(existsSync(join(dir, 'eggy/AI_AUTOPILOT.md')))
    assert.ok(existsSync(join(dir, 'eggy/THIRD_PARTY_STACK.md')))
    assert.ok(existsSync(join(dir, 'eggy/scaffolding/integrations-blueprint.ts')))
    assert.ok(existsSync(join(dir, 'eggy/scaffolding/playwright.config.ts')))
    assert.ok(existsSync(join(dir, '.env.example')))

    const guide = readFileSync(join(dir, 'eggy/FEATURES_SETUP.md'), 'utf8')
    assert.ok(guide.includes('Sentry Developer Free Plan'))
    assert.ok(guide.includes('sendDefaultPii: false'))
    assert.ok(guide.includes('Cloudflare Turnstile'))
    assert.ok(guide.includes('Polar.sh'))
    assert.ok(guide.includes('Cloudflare R2'))

    const envEx = readFileSync(join(dir, '.env.example'), 'utf8')
    assert.ok(envEx.includes('SENTRY_DSN='))
    assert.ok(envEx.includes('OTEL_EXPORTER_OTLP_ENDPOINT='))
    assert.ok(envEx.includes('TURNSTILE_SECRET_KEY='))
    assert.ok(envEx.includes('POLAR_WEBHOOK_SECRET='))
    assert.ok(envEx.includes('R2_BUCKET_NAME='))

    const eggyJson = JSON.parse(readFileSync(join(dir, '.github/eggy.json'), 'utf8')) as {
      monitoring?: { provider: string; plan: string }
      stack?: { botProtection: string; billing: string; storage: string }
    }
    assert.equal(eggyJson.monitoring?.provider, 'sentry')
    assert.equal(eggyJson.monitoring?.plan, 'free')
    assert.equal(eggyJson.stack?.botProtection, 'turnstile')
    assert.equal(eggyJson.stack?.billing, 'polar')
    assert.equal(eggyJson.stack?.storage, 'cloudflare-r2')

    // CLI help exposes --monitoring-provider and all 8 world-class stack flags
    const helpLines: string[] = []
    const helpCode = await runCli(['create', '--help'], {
      stdout: (l) => helpLines.push(l),
      stderr: () => {},
    })
    assert.equal(helpCode, 0)
    const helpJoined = helpLines.join('\n')
    assert.ok(helpJoined.includes('--monitoring-provider'))
    assert.ok(helpJoined.includes('--bot-protection'))
    assert.ok(helpJoined.includes('--billing-provider'))
    assert.ok(helpJoined.includes('--storage-provider'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('TODO 9-19 security & DX hardening: SemVer status sorting (v0.10.0 > v0.9.0), dry-run modes, symlink/phishing/PID guards, HTTP 413/400 daemon bounds, online logout revoke, daemon list, & eggy man topics', async () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-todo9-19-'))
  const homeDir = join(sandbox, 'home')
  const repoDir = join(sandbox, 'poly-dotnet')
  mkdirSync(homeDir, { recursive: true })
  mkdirSync(repoDir, { recursive: true })

  try {
    // 1. TODO 9: .NET polyglot detection + `eggy init --dry-run` + symlink overwrite block
    execFileSync('git', ['init', '-b', 'main', repoDir], { stdio: 'ignore' })
    execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/eggysh/poly-dotnet.git'], {
      cwd: repoDir
    })
    writeFileSync(join(repoDir, 'global.json'), '{"sdk":{"version":"9.0.100"}}\n', 'utf8')
    assert.equal(detectPolyglotEcosystem(repoDir), 'dotnet')
    assert.match(
      renderPolyglotCiWorkflow({ ecosystem: 'dotnet', mainBranch: 'main', devBranch: 'dev' }),
      /dotnet test --nologo/
    )

    const initDryOut: string[] = []
    assert.equal(
      await runCli(['init', '--dry-run', '--json'], {
        cwd: repoDir,
        stdout: (l) => initDryOut.push(l),
        stderr: () => {}
      }),
      0
    )
    const initDryJson = JSON.parse(initDryOut.join('\n')) as {
      dryRun: boolean
      ecosystem: string
      repository: string
    }
    assert.equal(initDryJson.dryRun, true)
    assert.equal(initDryJson.ecosystem, 'dotnet')
    assert.equal(initDryJson.repository, 'eggysh/poly-dotnet')

    // 2. TODO 10: `eggy status` accurately orders v0.10.0 above v0.9.0 (SemVer 2.0 vs lexicographical bug)
    execFileSync(
      'git',
      ['-c', 'user.name=Dev', '-c', 'user.email=dev@eggy.example', '-c', 'commit.gpgsign=false', 'add', '.'],
      { cwd: repoDir }
    )
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Dev',
        '-c',
        'user.email=dev@eggy.example',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-m',
        'feat: initial release'
      ],
      { cwd: repoDir, stdio: 'ignore' }
    )
    execFileSync('git', ['tag', 'v0.9.0'], { cwd: repoDir })
    writeFileSync(join(repoDir, 'v10.txt'), 'ten\n', 'utf8')
    execFileSync('git', ['add', '.'], { cwd: repoDir })
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Dev',
        '-c',
        'user.email=dev@eggy.example',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-m',
        'feat: tenth minor'
      ],
      { cwd: repoDir, stdio: 'ignore' }
    )
    execFileSync('git', ['tag', 'v0.10.0'], { cwd: repoDir })
    writeFileSync(join(repoDir, 'patch.txt'), 'fix\n', 'utf8')
    execFileSync('git', ['add', '.'], { cwd: repoDir })
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Dev',
        '-c',
        'user.email=dev@eggy.example',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-m',
        'fix: post v0.10.0 patch'
      ],
      { cwd: repoDir, stdio: 'ignore' }
    )

    const stOut: string[] = []
    assert.equal(
      await runCli(['status', '--offline', '--json'], {
        cwd: repoDir,
        stdout: (l) => stOut.push(l),
        stderr: () => {}
      }),
      0
    )
    const stJson = JSON.parse(stOut.join('\n')) as {
      latestTag: string
      nextCalculatedTag: string
      commitsSinceLatestTag: number
      nextRecommendedCommand: string
    }
    assert.equal(stJson.latestTag, 'v0.10.0')
    assert.equal(stJson.nextCalculatedTag, 'v0.10.1')
    assert.equal(stJson.commitsSinceLatestTag, 1)
    assert.ok(stJson.nextRecommendedCommand.length > 0)

    // 3. TODO 11, 12, 13: `sync --dry-run`, `hotfix --dry-run`, `rollback --dry-run`, and invalid rollback tag guard
    const syncConflictErr: string[] = []
    assert.equal(
      await runCli(['sync', '--carry', '--no-carry'], {
        cwd: repoDir,
        stdout: () => {},
        stderr: (l) => syncConflictErr.push(l)
      }),
      1
    )
    assert.match(syncConflictErr.join('\n'), /Cannot specify both --carry and --no-carry/)

    const syncDryOut: string[] = []
    assert.equal(
      await runCli(['sync', '--dry-run', '--json'], {
        cwd: repoDir,
        stdout: (l) => syncDryOut.push(l),
        stderr: () => {}
      }),
      0
    )
    assert.equal((JSON.parse(syncDryOut.join('\n')) as { dryRun: boolean }).dryRun, true)

    const hfDryOut: string[] = []
    assert.equal(
      await runCli(['hotfix', 'auth-bypass', '--dry-run', '--json'], {
        cwd: repoDir,
        stdout: (l) => hfDryOut.push(l),
        stderr: () => {}
      }),
      0
    )
    assert.equal((JSON.parse(hfDryOut.join('\n')) as { fixBranch: string }).fixBranch, 'fix/auth-bypass')

    const rbBadErr: string[] = []
    assert.equal(
      await runCli(['rollback', 'v1.0.0;rm'], {
        cwd: repoDir,
        stdout: () => {},
        stderr: (l) => rbBadErr.push(l)
      }),
      1
    )
    assert.match(rbBadErr.join('\n'), /Invalid rollback release tag/)

    const rbDryOut: string[] = []
    assert.equal(
      await runCli(['rollback', '--dry-run', '--json'], {
        cwd: repoDir,
        stdout: (l) => rbDryOut.push(l),
        stderr: () => {}
      }),
      0
    )
    const rbDryJson = JSON.parse(rbDryOut.join('\n')) as {
      targetTag: string
      nextRollbackTag: string
      rollbackBranch: string
    }
    assert.equal(rbDryJson.targetTag, 'v0.10.0')
    assert.equal(rbDryJson.nextRollbackTag, 'v0.10.1')
    assert.equal(rbDryJson.rollbackBranch, 'fix/rollback-to-v0-10-0')

    // 4. TODO 15, 16, 17: anti-phishing verification URL, masked login --json, expired whoami, & online /device/revoke logout
    assert.equal(
      validateSafeDeviceVerificationUrl('https://eggy.sh/device?code=ABCD', 'https://api.eggy.sh'),
      'https://eggy.sh/device?code=ABCD'
    )
    assert.throws(
      () => validateSafeDeviceVerificationUrl('https://evil-phish.example/device', 'https://api.eggy.sh'),
      /Untrusted device verification host/
    )
    assert.throws(
      () => validateSafeDeviceVerificationUrl('javascript:alert(1)', 'https://api.eggy.sh'),
      /Invalid|Insecure|Untrusted/
    )

    let revokeCalled = false
    const authSrv = createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json')
      if (req.url === '/device/start') {
        res.end(
          JSON.stringify({
            deviceCode: 'dc_test_123456',
            userCode: 'SAFE-1234',
            verificationUri: 'http://127.0.0.1/device',
            verificationUriComplete: 'http://127.0.0.1/device?code=SAFE-1234',
            expiresInSeconds: 60,
            intervalSeconds: 0.02
          })
        )
        return
      }
      if (req.url === '/device/poll') {
        res.end(
          JSON.stringify({
            status: 'approved',
            accessToken: 'eggy_cli_superSecretTokenValue987654321',
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            plan: 'enterprise',
            user: {
              id: 'u_9',
              username: 'eggysec',
              email: 'sec@eggy.example',
              name: 'Eggy Sec',
              githubLogin: 'eggysec'
            }
          })
        )
        return
      }
      if (req.url === '/device/revoke' && req.method === 'POST') {
        revokeCalled = req.headers.authorization === 'Bearer eggy_cli_superSecretTokenValue987654321'
        res.end(JSON.stringify({ revoked: true }))
        return
      }
      res.statusCode = 404
      res.end('{}')
    })
    await new Promise<void>((r) => authSrv.listen(0, '127.0.0.1', r))
    const authOrigin = `http://127.0.0.1:${(authSrv.address() as AddressInfo).port}`

    try {
      const loginJsonOut: string[] = []
      assert.equal(
        await runCli(['login', '--url', authOrigin, '--no-browser', '--json'], {
          homeDirectory: homeDir,
          stdout: (l) => loginJsonOut.push(l),
          stderr: () => {}
        }),
        0
      )
      const loginParsed = JSON.parse(loginJsonOut.join('\n')) as Record<string, unknown>
      assert.equal(loginParsed.authenticated, true)
      assert.equal('accessToken' in loginParsed, false, 'Raw accessToken must be redacted from stdout JSON')
      assert.match(String(loginParsed.accessTokenMasked), /^eggy_cli_/)

      const logoutOut: string[] = []
      assert.equal(
        await runCli(['logout', '--json'], {
          homeDirectory: homeDir,
          stdout: (l) => logoutOut.push(l),
          stderr: () => {}
        }),
        0
      )
      assert.equal(revokeCalled, true)
      assert.equal((JSON.parse(logoutOut.join('\n')) as { revokedOnline: boolean }).revokedOnline, true)

      // Expired credentials reported clearly by `eggy whoami`
      const cfgDir = join(homeDir, '.config', 'eggy')
      writeFileSync(
        join(cfgDir, 'credentials.json'),
        JSON.stringify({
          platformUrl: 'https://api.eggy.sh',
          accessToken: 'eggy_cli_expiredToken1234567890',
          expiresAt: '2020-01-01T00:00:00.000Z',
          plan: 'pro',
          user: { id: '1', username: 'old', email: 'old@eggy.example', name: 'Old', githubLogin: null },
          savedAt: '2019-12-31T00:00:00.000Z'
        }),
        { mode: 0o600 }
      )
      const expiredWhoOut: string[] = []
      assert.equal(
        await runCli(['whoami', '--offline', '--json'], {
          homeDirectory: homeDir,
          stdout: (l) => expiredWhoOut.push(l),
          stderr: () => {}
        }),
        0
      )
      assert.equal((JSON.parse(expiredWhoOut.join('\n')) as { expired?: boolean }).expired, true)

      // Symlinked credentials.json rejected on clear
      rmSync(join(cfgDir, 'credentials.json'), { force: true })
      const decoyTarget = join(sandbox, 'keep-important.txt')
      writeFileSync(decoyTarget, 'DO NOT DELETE\n', 'utf8')
      symlinkSync(decoyTarget, join(cfgDir, 'credentials.json'))
      const symLogoutErr: string[] = []
      assert.equal(
        await runCli(['logout'], {
          homeDirectory: homeDir,
          stdout: () => {},
          stderr: (l) => symLogoutErr.push(l)
        }),
        1
      )
      assert.equal(existsSync(decoyTarget), true)
      rmSync(join(cfgDir, 'credentials.json'), { force: true })
    } finally {
      await new Promise<void>((r) => authSrv.close(() => r()))
    }

    // 5. TODO 18: `eggy daemon` rejects forged `pid <= 1`, returns HTTP 413/400, enforces strict flags, and supports `daemon list`
    const cfgDir = join(homeDir, '.config', 'eggy')
    mkdirSync(cfgDir, { recursive: true })
    writeFileSync(
      join(cfgDir, 'daemon.json'),
      JSON.stringify({ pid: -1, port: 4321, token: 'eggy_daemon_123456789012345678901234', protocolVersion: '1.0', startedAt: '' }),
      { mode: 0o600 }
    )
    assert.equal(readStoredDaemonState(process.env, homeDir), null, 'Forged pid <= 1 must be rejected')
    rmSync(join(cfgDir, 'daemon.json'), { force: true })

    assert.equal(
      await runCli(['daemon', 'register', repoDir, '--json'], {
        homeDirectory: homeDir,
        stdout: () => {},
        stderr: () => {}
      }),
      0
    )
    const listOut: string[] = []
    assert.equal(
      await runCli(['daemon', 'list', '--json'], {
        homeDirectory: homeDir,
        stdout: (l) => listOut.push(l),
        stderr: () => {}
      }),
      0
    )
    const listJson = JSON.parse(listOut.join('\n')) as {
      count: number
      workspaces: Array<{ repository: string }>
    }
    assert.equal(listJson.count, 1)
    assert.equal(listJson.workspaces[0]!.repository, 'eggysh/poly-dotnet')

    const dmBadFlagErr: string[] = []
    assert.equal(
      await runCli(['daemon', 'status', '--bogus-flag'], {
        homeDirectory: homeDir,
        stdout: () => {},
        stderr: (l) => dmBadFlagErr.push(l)
      }),
      1
    )
    assert.match(dmBadFlagErr.join('\n'), /Unknown option/)

    const daemon = await startInProcessDaemonServer({ homeDirectory: homeDir, refreshIntervalMs: 60_000 })
    try {
      const badJsonRes = await fetch(`http://127.0.0.1:${daemon.port}/spaces/add`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${daemon.token}`, 'Content-Type': 'application/json' },
        body: '{not-valid-json'
      })
      assert.equal(badJsonRes.status, 400)

      const hugeRes = await fetch(`http://127.0.0.1:${daemon.port}/spaces/add`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${daemon.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: 'x'.repeat(70_000) })
      })
      assert.equal(hugeRes.status, 413)
    } finally {
      await daemon.close()
    }

    // 6. TODO 19: `eggy man create`, `eggy man --plain`, and `eggy man --json`
    const manTopicOut: string[] = []
    assert.equal(
      await runCli(['man', 'coolify'], {
        stdout: (l) => manTopicOut.push(l),
        stderr: () => {}
      }),
      0
    )
    assert.match(manTopicOut.join('\n'), /EGGY-COOLIFY\(1\)/)

    const manJsonOut: string[] = []
    assert.equal(
      await runCli(['man', '--json'], {
        stdout: (l) => manJsonOut.push(l),
        stderr: () => {}
      }),
      0
    )
    const manJson = JSON.parse(manJsonOut.join('\n')) as { section: number; title: string }
    assert.equal(manJson.section, 1)
    assert.equal(manJson.title, 'EGGY(1)')
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('eggy init scaffolds per-prompt eggy commit AI .md rules and non-destructively injects rule into existing brownfield AGENTS.md', async () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-init-ai-md-'))
  const brownfieldDir = join(sandbox, 'existing-rust-api')
  mkdirSync(brownfieldDir, { recursive: true })

  const ghServer = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json')
    const url = req.url || '/'
    if (url === '/rate_limit' || url === '/status') {
      res.end(JSON.stringify({}))
      return
    }
    if (url === '/user') {
      res.setHeader('x-oauth-scopes', 'repo, read:org, workflow')
      res.end(
        JSON.stringify({
          id: 1,
          login: 'mnrendra',
          name: 'Rendra',
          email: 'maintainer@example.com',
          type: 'User'
        })
      )
      return
    }
    if (url === '/repos/mnrendra/existing-rust-api') {
      res.end(
        JSON.stringify({
          id: 101,
          private: false,
          owner: { id: 1, type: 'User' }
        })
      )
      return
    }
    if (url === '/repos/mnrendra/existing-rust-api/git/ref/heads/main') {
      res.end(JSON.stringify({ object: { sha: '1111111111111111111111111111111111111111' } }))
      return
    }
    if (url === '/repos/mnrendra/existing-rust-api/git/ref/heads/dev') {
      res.end(JSON.stringify({ object: { sha: '1111111111111111111111111111111111111111' } }))
      return
    }
    if (url.includes('/rulesets')) {
      res.end(JSON.stringify([]))
      return
    }
    res.end(JSON.stringify({}))
  })

  await new Promise<void>((r) => ghServer.listen(0, '127.0.0.1', r))
  const origin = `http://127.0.0.1:${(ghServer.address() as AddressInfo).port}`

  try {
    execFileSync('git', ['init', '-b', 'main', brownfieldDir], { stdio: 'ignore' })
    execFileSync(
      'git',
      ['remote', 'add', 'origin', 'https://github.com/mnrendra/existing-rust-api.git'],
      { cwd: brownfieldDir }
    )
    writeFileSync(join(brownfieldDir, 'Cargo.toml'), '[package]\nname = "api"\nversion = "0.1.0"\n', 'utf8')
    // Pre-existing custom brownfield AGENTS.md that does NOT yet mention `eggy commit`
    writeFileSync(
      join(brownfieldDir, 'AGENTS.md'),
      '# Custom Rust Team Guidelines\n\n- Always run `cargo clippy` on crate modules.\n',
      'utf8'
    )

    const initOut: string[] = []
    const initErr: string[] = []
    const exitCode = await runCli(['init', '--eggy', 'none', '--json'], {
      cwd: brownfieldDir,
      env: {
        ...process.env,
        GITHUB_API_URL: origin,
        GITHUB_GRAPHQL_URL: `${origin}/graphql`,
        GITHUB_STATUS_URL: `${origin}/status`
      },
      readGhCliToken: () => 'gho_mockInitToken0123456789abcdef0123',
      stdout: (l) => initOut.push(l),
      stderr: (l) => initErr.push(l)
    })
    assert.equal(exitCode, 0, initErr.join('\n'))

    const mergedAgents = readFileSync(join(brownfieldDir, 'AGENTS.md'), 'utf8')
    assert.match(mergedAgents, /Custom Rust Team Guidelines/, 'Must preserve existing brownfield AGENTS.md rules')
    assert.match(mergedAgents, /1 Prompt Completed = 1 New Local Commit/, 'Must inject per-prompt eggy commit rule')
    assert.match(mergedAgents, /eggy commit --check/)
    assert.match(mergedAgents, /npx --yes @eggysh\/cli@latest commit --check/)

    assert.equal(existsSync(join(brownfieldDir, 'eggy/GITFLOW_STRICT.md')), true)
    assert.equal(existsSync(join(brownfieldDir, 'eggy/AI_AUTOPILOT.md')), true)
    assert.equal(existsSync(join(brownfieldDir, 'CLAUDE.md')), true)
    assert.equal(existsSync(join(brownfieldDir, 'GEMINI.md')), true)
    assert.equal(existsSync(join(brownfieldDir, '.github/copilot-instructions.md')), true)
    assert.match(
      readFileSync(join(brownfieldDir, '.github/copilot-instructions.md'), 'utf8'),
      /eggy commit --check/
    )

    // Re-running `eggy init` without `--overwrite` is 100% idempotent (never duplicates the appended section)
    const secondOut: string[] = []
    assert.equal(
      await runCli(['init', '--eggy', 'none', '--json'], {
        cwd: brownfieldDir,
        env: {
          ...process.env,
          GITHUB_API_URL: origin,
          GITHUB_GRAPHQL_URL: `${origin}/graphql`,
          GITHUB_STATUS_URL: `${origin}/status`
        },
        readGhCliToken: () => 'gho_mockInitToken0123456789abcdef0123',
        stdout: (l) => secondOut.push(l),
        stderr: () => {}
      }),
      0
    )
    assert.equal(readFileSync(join(brownfieldDir, 'AGENTS.md'), 'utf8'), mergedAgents)
  } finally {
    await new Promise<void>((r) => ghServer.close(() => r()))
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('branch-hygiene prunes multi-commit squash-merged branches, unlocks clean secondary worktrees, and supports --clean & remote garbage pruning', async () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-branch-hygiene-'))
  const bareOrigin = join(sandbox, 'origin.git')
  const repoDir = join(sandbox, 'repo')
  const wtDir = join(sandbox, 'wt-dev')
  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Eggy Test',
    GIT_AUTHOR_EMAIL: 'test@eggy.example',
    GIT_COMMITTER_NAME: 'Eggy Test',
    GIT_COMMITTER_EMAIL: 'test@eggy.example',
    GIT_TERMINAL_PROMPT: '0'
  }
  try {
    execFileSync('git', ['init', '--bare', bareOrigin], { env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['init', '-b', 'main', repoDir], { env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['config', 'commit.gpgsign', 'false'], { cwd: repoDir, env: gitEnv })
    execFileSync('git', ['remote', 'add', 'origin', bareOrigin], { cwd: repoDir, env: gitEnv })
    writeFileSync(join(repoDir, 'README.md'), '# Demo\n', 'utf8')
    execFileSync('git', ['add', 'README.md'], { cwd: repoDir, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'chore: init commit'], { cwd: repoDir, env: gitEnv })
    execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['checkout', '-b', 'dev'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', '-u', 'origin', 'dev'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })

    // 1. Multi-commit branch with intermediate `origin/dev` merge -> squash-merged into `origin/dev`!
    execFileSync('git', ['checkout', '-b', 'feat/multi-squash'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    writeFileSync(join(repoDir, 'a.txt'), 'alpha\n', 'utf8')
    execFileSync('git', ['add', 'a.txt'], { cwd: repoDir, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'feat: add alpha'], { cwd: repoDir, env: gitEnv })
    writeFileSync(join(repoDir, 'b.txt'), 'beta\n', 'utf8')
    execFileSync('git', ['add', 'b.txt'], { cwd: repoDir, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'feat: add beta'], { cwd: repoDir, env: gitEnv })
    execFileSync('git', ['push', '-u', 'origin', 'feat/multi-squash'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })

    // Simulate upstream `dev` advancing + merging into `feat/multi-squash` + squash-merging `feat/multi-squash` onto `dev`
    execFileSync('git', ['checkout', 'dev'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    writeFileSync(join(repoDir, 'upstream.txt'), 'from dev\n', 'utf8')
    execFileSync('git', ['add', 'upstream.txt'], { cwd: repoDir, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'chore: upstream dev'], { cwd: repoDir, env: gitEnv })
    execFileSync('git', ['push', 'origin', 'dev'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })

    execFileSync('git', ['checkout', 'feat/multi-squash'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['merge', '--no-edit', 'origin/dev'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })

    execFileSync('git', ['checkout', 'dev'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['merge', '--squash', 'feat/multi-squash'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['commit', '-m', 'feat: multi squash (#10)'], { cwd: repoDir, env: gitEnv })
    execFileSync('git', ['push', 'origin', 'dev'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    // Delete remote branch (like GitHub auto-delete after squash merge)
    execFileSync('git', ['branch', '-D', 'feat/multi-squash'], { cwd: bareOrigin, env: gitEnv, stdio: 'ignore' })

    // 2. Never-pushed empty local garbage branch + never-pushed unmerged WIP branch
    execFileSync('git', ['branch', 'chore/empty-untracked', 'dev'], { cwd: repoDir, env: gitEnv })
    execFileSync('git', ['checkout', '-b', 'feat/local-wip', 'dev'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    writeFileSync(join(repoDir, 'wip.txt'), 'keep me\n', 'utf8')
    execFileSync('git', ['add', 'wip.txt'], { cwd: repoDir, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'feat: local wip'], { cwd: repoDir, env: gitEnv })

    // Verify 3-way merge-tree recognizes `feat/multi-squash` as safely merged, and `feat/local-wip` as NOT merged
    assert.equal(
      isLocalBranchSafelyMerged({
        repoRoot: repoDir,
        branch: 'feat/multi-squash',
        comparisonBases: ['origin/dev'],
        exec: defaultExecRunner,
        env: gitEnv
      }),
      true
    )
    assert.equal(
      isLocalBranchSafelyMerged({
        repoRoot: repoDir,
        branch: 'feat/local-wip',
        comparisonBases: ['origin/dev'],
        exec: defaultExecRunner,
        env: gitEnv
      }),
      false
    )

    // 3. Create a clean secondary worktree locking `dev` and run `eggy sync --clean --no-prune-remote --json` from `main`
    execFileSync('git', ['checkout', 'main'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['worktree', 'add', wtDir, 'dev'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })

    const syncOut: string[] = []
    const syncErr: string[] = []
    const syncCode = await runCli(['sync', '--clean', '--no-prune-remote', '--json'], {
      cwd: repoDir,
      env: gitEnv,
      stdout: (l) => syncOut.push(l),
      stderr: (l) => syncErr.push(l)
    })
    assert.equal(syncCode, 0, syncErr.join('\n'))
    const syncRes = JSON.parse(syncOut.join('\n')) as {
      deletedLocalBranches: string[]
      preservedLocalBranches: Array<{ branch: string }>
    }
    assert.ok(syncRes.deletedLocalBranches.includes('feat/multi-squash'))
    assert.ok(syncRes.deletedLocalBranches.includes('chore/empty-untracked'))
    assert.equal(syncRes.deletedLocalBranches.includes('feat/local-wip'), false)

    // Confirm secondary worktree was detached cleanly so `dev` is unlocked
    const wtHead = execFileSync('git', ['-C', wtDir, 'rev-parse', '--abbrev-ref', 'HEAD'], {
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
    assert.equal(wtHead, 'HEAD')

    // 4. Test `pruneRemoteGarbageBranches`: deletes merged/orphan/released remote branches, protects standing/open PR/open Issue
    execFileSync('git', ['tag', 'v0.1.0', 'main'], { cwd: repoDir, env: gitEnv })
    execFileSync('git', ['push', 'origin', 'dev:refs/heads/chore/orphan-empty'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', 'origin', 'main:refs/heads/release/v0.1.0'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', 'origin', 'dev:refs/heads/release/v0.2.0'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', 'origin', 'dev:refs/heads/feat/open-issue-task'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', 'origin', 'dev:refs/heads/fix/enforce-strict-release-and-hotfix-fix-only-sop'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', 'origin', 'dev:refs/heads/feat/dark-mode-toggle'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', 'origin', 'dev:refs/heads/chore/dependabot'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['fetch', 'origin', '--prune'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })

    const devSha = execFileSync('git', ['rev-parse', 'origin/dev'], { cwd: repoDir, env: gitEnv, encoding: 'utf8' }).trim()
    const mainSha = execFileSync('git', ['rev-parse', 'origin/main'], { cwd: repoDir, env: gitEnv, encoding: 'utf8' }).trim()
    const deletedRemoteUrls: string[] = []
    const mockClient = {
      request: async <T = unknown>(path: string, opts?: { method?: string }) => {
        if (path.includes('/pulls?state=open')) {
          return {
            ok: true,
            status: 200,
            data: [{ head: { ref: 'release/v0.2.0' } }] as unknown as T,
            errorMessage: ''
          }
        }
        if (path.includes('/issues?state=open')) {
          return {
            ok: true,
            status: 200,
            data: [
              { number: 5, title: 'feat: open issue task' },
              { number: 6, title: 'fix: enforce strict release and hotfix fix-only sop' },
              { number: 7, title: 'feat(ui): dark-mode toggle' }
            ] as unknown as T,
            errorMessage: ''
          }
        }
        if (path.includes('/pulls?state=closed')) {
          return { ok: true, status: 200, data: [] as unknown as T, errorMessage: '' }
        }
        if (path.includes('/git/ref/heads/')) {
          const sha = path.endsWith('/release/v0.1.0') ? mainSha : devSha
          return { ok: true, status: 200, data: { object: { sha } } as unknown as T, errorMessage: '' }
        }
        if (opts?.method === 'DELETE' && path.includes('/git/refs/heads/')) {
          deletedRemoteUrls.push(path)
          return { ok: true, status: 204, data: null as unknown as T, errorMessage: '' }
        }
        return { ok: true, status: 200, data: null as unknown as T, errorMessage: '' }
      }
    } as unknown as Parameters<typeof pruneRemoteGarbageBranches>[0]['client']

    const remotePruneRes = await pruneRemoteGarbageBranches({
      client: mockClient,
      repoPath: '/repos/eggysh/demo',
      repoRoot: repoDir,
      mainBranch: 'main',
      devBranch: 'dev',
      hotfixBranch: 'hotfix',
      dependabotPoolBranch: 'chore/dependabot',
      activeLocalBranch: 'main',
      exec: defaultExecRunner,
      env: gitEnv
    })
    assert.deepEqual(
      [...remotePruneRes.deletedRemoteBranches].sort(),
      ['chore/orphan-empty', 'release/v0.1.0']
    )
    assert.equal(deletedRemoteUrls.length, 2)

    // Verify helper is exported & safe with empty targetBranches
    assert.deepEqual(
      pruneWorktreesAndReleaseCleanLocks({
        repoRoot: repoDir,
        targetBranches: [],
        exec: defaultExecRunner,
        env: gitEnv
      }),
      []
    )
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('Tier-3 Zero-Sync-Commit CLI: linear promotion (1-parent, 2-parent Web UI, 0-diff, seed guard, parent-anchored drift, atomic updateRefs CAS, CWE-459 ruleset restore, /sync-dev pending) & eggy sync --resolve + commit', async () => {
  const {
    encodeTier3SyncMetaComment,
    promoteSyncBranchLinearlyOntoDevCli
  } = await import('../src/sync-linear.js')
  const { detectLocalConflicts, runCommitWorkflow } = await import('../src/commands/commit.js')
  const { runSyncWorkflow } = await import('../src/commands/ops.js')
  const { defaultExecRunner } = await import('../src/git.js')

  const MAIN_SHA = '1'.repeat(40)
  const MAIN_TREE = 'a'.repeat(40)
  const BASE_DEV_SHA = '2'.repeat(40)
  const DRIFT_DEV_SHA = '3'.repeat(40)
  const HEAD_SHA = '4'.repeat(40)
  const HEAD_TREE = 'b'.repeat(40)
  const MINTED_1 = '5'.repeat(40)
  const MINTED_DRIFT = '6'.repeat(40)
  const DRIFT_TREE = 'c'.repeat(40)
  const ANCHOR_SHA = '8'.repeat(40)

  type MockMode =
    | 'cli-1p-drift'
    | 'webui-2p'
    | 'zero-diff'
    | 'untouched-seed'
    | 'non-admin-403'
    | 'non-admin-403-pending'
    | 'gql-cas-conflict'
    | 'ruleset-restore-fail'
    | 'head-restore-cas-conflict'

  const makeMockClient = (mode: MockMode) => {
    const patchOrder: string[] = []
    const mintedMsgs: string[] = []
    const anchorParents: string[][] = []
    const commentsPosted: string[] = []
    const closedIssues: number[] = []
    const gqlUpdates: Array<Record<string, unknown>> = []
    let devSha = mode === 'cli-1p-drift' ? DRIFT_DEV_SHA : BASE_DEV_SHA
    let prHead = mode === 'untouched-seed' ? MAIN_SHA : HEAD_SHA
    let delegatedDone = false
    let rulesetDisabled = false

    const client: Record<string, unknown> = {
      request: async <T = unknown>(
        path: string,
        init?: { method?: string; body?: unknown }
      ): Promise<{ ok: boolean; status: number; data: T | null; errorMessage: string }> => {
        const m = init?.method ?? 'GET'
        if (m === 'GET' && path === '/repos/eggysh/demo') {
          return { ok: true, status: 200, data: { node_id: 'R_kgDO_demo' } as T, errorMessage: '' }
        }
        if (m === 'GET' && path.endsWith('/git/ref/heads/main')) {
          return { ok: true, status: 200, data: { object: { sha: MAIN_SHA } } as T, errorMessage: '' }
        }
        if (m === 'GET' && path.endsWith('/git/ref/heads/dev')) {
          return { ok: true, status: 200, data: { object: { sha: devSha } } as T, errorMessage: '' }
        }
        if (m === 'GET' && path.includes(`/compare/${BASE_DEV_SHA}...${HEAD_SHA}`)) {
          return { ok: true, status: 200, data: { behind_by: 0, commits: [] } as T, errorMessage: '' }
        }
        if (m === 'GET' && path.includes(`/compare/${MAIN_SHA}...`)) {
          if (path.endsWith(`...${BASE_DEV_SHA}`)) {
            return {
              ok: true,
              status: 200,
              data: {
                commits: [
                  {
                    sha: BASE_DEV_SHA,
                    parents: [{}],
                    commit: { message: 'feat: docs ui (#95)\n\nCloses #90' }
                  }
                ]
              } as T,
              errorMessage: ''
            }
          }
          if (path.endsWith(`...${MAIN_SHA}`)) {
            return { ok: true, status: 200, data: { behind_by: 0, commits: [] } as T, errorMessage: '' }
          }
          return {
            ok: true,
            status: 200,
            data: {
              behind_by: 0,
              commits:
                mode === 'webui-2p'
                  ? [
                      {
                        sha: HEAD_SHA,
                        parents: [{ sha: MAIN_SHA }, { sha: BASE_DEV_SHA }],
                        commit: { message: "Merge branch 'dev'", tree: { sha: HEAD_TREE } }
                      }
                    ]
                  : mode === 'zero-diff'
                    ? [
                        {
                          sha: HEAD_SHA,
                          parents: [{ sha: MAIN_SHA }],
                          commit: {
                            message: `chore: confirm sync replay completion\n\nEggy-Sync-Resolved-Zero-Diff: true\nEggy-Replayed-Commit: ${BASE_DEV_SHA}`,
                            tree: { sha: MAIN_TREE },
                            author: { name: 'Rendra', email: 'dev@eggy.example' }
                          }
                        }
                      ]
                    : [
                        {
                          sha: HEAD_SHA,
                          parents: [{ sha: MAIN_SHA }],
                          commit: {
                            message: `feat: docs ui (#95)\n\nCloses #90\n\nEggy-Replayed-Commit: ${BASE_DEV_SHA}`,
                            tree: { sha: HEAD_TREE },
                            author: { name: 'Rendra', email: 'dev@eggy.example' }
                          }
                        }
                      ]
            } as T,
            errorMessage: ''
          }
        }
        if (m === 'GET' && path.includes(`/compare/${BASE_DEV_SHA}...${DRIFT_DEV_SHA}`)) {
          return {
            ok: true,
            status: 200,
            data: {
              ahead_by: 1,
              commits: [
                {
                  sha: DRIFT_DEV_SHA,
                  parents: [{ sha: BASE_DEV_SHA }],
                  commit: { message: 'fix: concurrent patch (#104)\n\nCloses #103' }
                }
              ]
            } as T,
            errorMessage: ''
          }
        }
        if (m === 'GET' && path.endsWith(`/git/commits/${MAIN_SHA}`)) {
          return { ok: true, status: 200, data: { tree: { sha: MAIN_TREE } } as T, errorMessage: '' }
        }
        if (m === 'GET' && path.endsWith(`/git/commits/${HEAD_SHA}`)) {
          return {
            ok: true,
            status: 200,
            data: { tree: { sha: mode === 'zero-diff' ? MAIN_TREE : HEAD_TREE } } as T,
            errorMessage: ''
          }
        }
        if (m === 'GET' && path.endsWith(`/git/commits/${MINTED_1}`)) {
          return { ok: true, status: 200, data: { tree: { sha: HEAD_TREE } } as T, errorMessage: '' }
        }
        if (m === 'POST' && path.endsWith('/git/refs')) {
          return { ok: true, status: 201, data: {} as T, errorMessage: '' }
        }
        if (m === 'POST' && path.endsWith('/merges')) {
          return {
            ok: true,
            status: 201,
            data: { sha: '7'.repeat(40), commit: { tree: { sha: DRIFT_TREE } } } as T,
            errorMessage: ''
          }
        }
        if (m === 'POST' && path.endsWith('/git/commits')) {
          const b = init?.body as { message: string; tree: string; parents?: string[] }
          if (b.message === 'eggy: ephemeral drift cherry-pick anchor') {
            anchorParents.push(b.parents ?? [])
            return { ok: true, status: 201, data: { sha: ANCHOR_SHA } as T, errorMessage: '' }
          }
          mintedMsgs.push(b.message)
          return {
            ok: true,
            status: 201,
            data: { sha: b.tree === DRIFT_TREE ? MINTED_DRIFT : MINTED_1 } as T,
            errorMessage: ''
          }
        }
        if (m === 'GET' && path.includes('/rulesets?')) {
          if (mode === 'non-admin-403' || mode === 'non-admin-403-pending') {
            return { ok: false, status: 403, data: null, errorMessage: 'Must have admin rights to Repository.' }
          }
          if (mode === 'ruleset-restore-fail') {
            return {
              ok: true,
              status: 200,
              data: [{ id: 901, name: 'Eggy dev Protection', target: 'branch' }] as T,
              errorMessage: ''
            }
          }
          return { ok: true, status: 200, data: [] as T, errorMessage: '' }
        }
        if (m === 'GET' && path.endsWith('/rulesets/901')) {
          return {
            ok: true,
            status: 200,
            data: { id: 901, name: 'Eggy dev Protection', target: 'branch', enforcement: 'active', rules: [] } as T,
            errorMessage: ''
          }
        }
        if (m === 'GET' && path.endsWith('/rules/branches/dev')) {
          if (mode === 'ruleset-restore-fail') {
            return {
              ok: true,
              status: 200,
              data: [{ type: 'required_signatures' }, { type: 'pull_request' }] as T,
              errorMessage: ''
            }
          }
          return { ok: true, status: 200, data: [] as T, errorMessage: '' }
        }
        if (m === 'PUT' && path.endsWith('/rulesets/901')) {
          rulesetDisabled = true
          return { ok: true, status: 200, data: {} as T, errorMessage: '' }
        }
        if (m === 'PATCH' && path.includes('/git/refs/heads/')) {
          const b = init?.body as { sha: string; expected_old_oid?: string }
          if (
            (mode === 'non-admin-403' ||
              mode === 'non-admin-403-pending' ||
              mode === 'head-restore-cas-conflict') &&
            path.endsWith('/dev')
          ) {
            return { ok: false, status: 403, data: null, errorMessage: 'Protected branch ruleset violation' }
          }
          if (
            mode === 'head-restore-cas-conflict' &&
            path.endsWith('/chore/sync-main-v0-2-0') &&
            b.expected_old_oid
          ) {
            return { ok: false, status: 409, data: null, errorMessage: 'expected_old_oid mismatch' }
          }
          if (mode === 'ruleset-restore-fail' && path.endsWith('/dev') && !rulesetDisabled) {
            return { ok: false, status: 422, data: null, errorMessage: 'Repository rule violations found' }
          }
          if (!path.includes('__eggy-sync-tmp-')) {
            patchOrder.push(path)
          }
          if (path.endsWith('/chore/sync-main-v0-2-0')) prHead = b.sha
          if (path.endsWith('/dev')) devSha = b.sha
          return { ok: true, status: 200, data: {} as T, errorMessage: '' }
        }
        if (m === 'POST' && path.endsWith('/issues/50/comments')) {
          const b = init?.body as { body: string }
          commentsPosted.push(b.body)
          if (mode === 'non-admin-403' || mode === 'ruleset-restore-fail') {
            delegatedDone = true
            devSha = MINTED_1
          }
          return { ok: true, status: 201, data: {} as T, errorMessage: '' }
        }
        if (m === 'GET' && path.endsWith('/pulls/50')) {
          const merged =
            delegatedDone ||
            (mode !== 'zero-diff' &&
              mode !== 'non-admin-403-pending' &&
              devSha !== BASE_DEV_SHA &&
              devSha !== DRIFT_DEV_SHA)
          return {
            ok: true,
            status: 200,
            data: { state: merged ? 'closed' : 'open', merged, head: { sha: prHead } } as T,
            errorMessage: ''
          }
        }
        if (m === 'PATCH' && path.endsWith('/issues/40')) {
          closedIssues.push(40)
          return { ok: true, status: 200, data: {} as T, errorMessage: '' }
        }
        return { ok: true, status: 200, data: {} as T, errorMessage: '' }
      }
    }

    if (mode === 'gql-cas-conflict') {
      client.graphql = async (
        _query: string,
        variables?: { input?: { refUpdates?: Array<Record<string, unknown>> } }
      ) => {
        const upd = variables?.input?.refUpdates?.[0]
        if (upd) gqlUpdates.push(upd)
        return {
          ok: false,
          status: 200,
          data: null,
          errorMessage: 'cannot lock ref refs/heads/dev: beforeOid mismatch (expected 2222...)'
        }
      }
    }

    return {
      client: client as never,
      patchOrder,
      mintedMsgs,
      anchorParents,
      commentsPosted,
      closedIssues,
      gqlUpdates,
      wasRulesetDisabled: () => rulesetDisabled
    }
  }

  const metaBody = `issues:\n- chore: sync main v0.2.0 (#40)\n\n${encodeTier3SyncMetaComment({ mainSha: MAIN_SHA, baseDevSha: BASE_DEV_SHA, conflictCommitSha: BASE_DEV_SHA, remainingCommits: [BASE_DEV_SHA], tag: 'v0.2.0' })}`

  // 1. 1-parent CLI replay + parent-anchored concurrent dev drift + head-first purple Merged order + Issue close
  const m1 = makeMockClient('cli-1p-drift')
  const r1 = await promoteSyncBranchLinearlyOntoDevCli({
    client: m1.client,
    repoPath: '/repos/eggysh/demo',
    mainBranch: 'main',
    devBranch: 'dev',
    prNumber: 50,
    prBody: metaBody,
    headRef: 'chore/sync-main-v0-2-0',
    headSha: HEAD_SHA,
    pollIntervalMs: 0
  })
  assert.equal(r1.status, 'promoted')
  assert.equal(r1.devSha, MINTED_DRIFT)
  assert.equal(m1.patchOrder[0]?.endsWith('/chore/sync-main-v0-2-0'), true)
  assert.equal(m1.patchOrder[1]?.endsWith('/dev'), true)
  assert.deepEqual(m1.anchorParents, [[BASE_DEV_SHA]])
  assert.deepEqual(m1.closedIssues, [40])
  assert.doesNotMatch(m1.mintedMsgs.join('\n'), /Closes #90|Closes #103|Eggy-Replayed-Commit/)

  // 2. Web UI 2-parent merge resolution
  const m2 = makeMockClient('webui-2p')
  const r2 = await promoteSyncBranchLinearlyOntoDevCli({
    client: m2.client,
    repoPath: '/repos/eggysh/demo',
    mainBranch: 'main',
    devBranch: 'dev',
    prNumber: 50,
    prBody: metaBody,
    headRef: 'chore/sync-main-v0-2-0',
    headSha: HEAD_SHA,
    pollIntervalMs: 0
  })
  assert.equal(r2.status, 'promoted')
  assert.ok(m2.mintedMsgs[0]?.startsWith('feat: docs ui (#95)'))

  // 3. Intentional 0-diff resolution aligns SHA(dev) === SHA(main) with 0 commits, while untouched seed is blocked
  const m3 = makeMockClient('zero-diff')
  const r3 = await promoteSyncBranchLinearlyOntoDevCli({
    client: m3.client,
    repoPath: '/repos/eggysh/demo',
    mainBranch: 'main',
    devBranch: 'dev',
    prNumber: 50,
    prBody: metaBody,
    headRef: 'chore/sync-main-v0-2-0',
    headSha: HEAD_SHA,
    pollIntervalMs: 0
  })
  assert.equal(r3.status, 'promoted')
  assert.equal(r3.devSha, MAIN_SHA)
  assert.equal(m3.mintedMsgs.length, 0)

  const mSeed = makeMockClient('untouched-seed')
  const rSeed = await promoteSyncBranchLinearlyOntoDevCli({
    client: mSeed.client,
    repoPath: '/repos/eggysh/demo',
    mainBranch: 'main',
    devBranch: 'dev',
    prNumber: 50,
    prBody: metaBody,
    headRef: 'chore/sync-main-v0-2-0',
    headSha: MAIN_SHA,
    pollIntervalMs: 0
  })
  assert.equal(rSeed.status, 'blocked')
  assert.match(rSeed.reason ?? '', /unresolved seed/i)

  // 4. Non-Admin Org member 403 delegates to `/sync-dev` (confirmed -> delegated-sync-dev; timeout -> delegated-pending)
  const m4 = makeMockClient('non-admin-403')
  const r4 = await promoteSyncBranchLinearlyOntoDevCli({
    client: m4.client,
    repoPath: '/repos/eggysh/demo',
    mainBranch: 'main',
    devBranch: 'dev',
    prNumber: 50,
    prBody: metaBody,
    headRef: 'chore/sync-main-v0-2-0',
    headSha: HEAD_SHA,
    pollIntervalMs: 0
  })
  assert.equal(r4.status, 'delegated-sync-dev')
  assert.deepEqual(m4.commentsPosted, ['/sync-dev'])

  const m4p = makeMockClient('non-admin-403-pending')
  const r4p = await promoteSyncBranchLinearlyOntoDevCli({
    client: m4p.client,
    repoPath: '/repos/eggysh/demo',
    mainBranch: 'main',
    devBranch: 'dev',
    prNumber: 50,
    prBody: metaBody,
    headRef: 'chore/sync-main-v0-2-0',
    headSha: HEAD_SHA,
    pollIntervalMs: 0
  })
  assert.equal(r4p.status, 'delegated-pending')
  assert.deepEqual(m4p.closedIssues, [])

  // 4b. Atomic GraphQL `updateRefs` beforeOid CAS mismatch fails closed without overwriting concurrent dev commits
  const mCas = makeMockClient('gql-cas-conflict')
  const rCas = await promoteSyncBranchLinearlyOntoDevCli({
    client: mCas.client,
    repoPath: '/repos/eggysh/demo',
    mainBranch: 'main',
    devBranch: 'dev',
    prNumber: 50,
    prBody: metaBody,
    headRef: 'chore/sync-main-v0-2-0',
    headSha: HEAD_SHA,
    pollIntervalMs: 0
  })
  assert.equal(rCas.status, 'failed')
  assert.match(rCas.reason ?? '', /atomic CAS/i)
  assert.equal(mCas.gqlUpdates.length, 2)
  assert.equal(mCas.gqlUpdates[0]?.beforeOid, BASE_DEV_SHA)

  // 4c. Strict Zero-Ruleset-Disable Policy: protected `dev` (`required_signatures` / `pull_request`) NEVER disables Ruleset #901,
  // NEVER mints unsigned user-token commits, NEVER overwrites `headRef`, and delegates immediately via `/sync-dev`
  const mRs = makeMockClient('ruleset-restore-fail')
  const rRs = await promoteSyncBranchLinearlyOntoDevCli({
    client: mRs.client,
    repoPath: '/repos/eggysh/demo',
    mainBranch: 'main',
    devBranch: 'dev',
    prNumber: 50,
    prBody: metaBody,
    headRef: 'chore/sync-main-v0-2-0',
    headSha: HEAD_SHA,
    pollIntervalMs: 0
  })
  assert.equal(rRs.status, 'delegated-sync-dev')
  assert.equal(mRs.wasRulesetDisabled(), false, 'must NEVER call PUT /rulesets/* to disable protection')
  assert.equal(mRs.mintedMsgs.length, 0, 'must NEVER mint unsigned user-token commits onto protected branch')
  assert.equal(mRs.patchOrder.length, 0, 'must NEVER overwrite PR headRef before /sync-dev delegation')
  assert.deepEqual(mRs.commentsPosted, ['/sync-dev'])

  // 4d. Concurrent push on sync branch during 403 fallback rejects atomic head restore (`beforeOid === verifiedSyncTipSha`) and stops before `/sync-dev`
  const mHeadCas = makeMockClient('head-restore-cas-conflict')
  const rHeadCas = await promoteSyncBranchLinearlyOntoDevCli({
    client: mHeadCas.client,
    repoPath: '/repos/eggysh/demo',
    mainBranch: 'main',
    devBranch: 'dev',
    prNumber: 50,
    prBody: metaBody,
    headRef: 'chore/sync-main-v0-2-0',
    headSha: HEAD_SHA,
    pollIntervalMs: 0
  })
  assert.equal(rHeadCas.status, 'failed')
  assert.match(rHeadCas.reason ?? '', /stopping before '\/sync-dev'/)
  assert.equal(mHeadCas.commentsPosted.length, 0)

  // 5. Real local Git test: semantic conflict resolution + durable replay ledger + empty cherry-pick + binary conflict guard
  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-tier3-sync-'))
  try {
    const bareRemote = join(sandbox, 'origin.git')
    const repoDir = join(sandbox, 'repo')
    const gitEnv: NodeJS.ProcessEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test User',
      GIT_AUTHOR_EMAIL: 'test@eggy.example',
      GIT_COMMITTER_NAME: 'Test User',
      GIT_COMMITTER_EMAIL: 'test@eggy.example'
    }
    defaultExecRunner('git', ['init', '--bare', bareRemote], { cwd: sandbox, env: gitEnv })
    defaultExecRunner('git', ['init', '-b', 'main', repoDir], { cwd: sandbox, env: gitEnv })
    defaultExecRunner('git', ['config', 'user.name', 'Test User'], { cwd: repoDir, env: gitEnv })
    defaultExecRunner('git', ['config', 'user.email', 'test@eggy.example'], { cwd: repoDir, env: gitEnv })
    defaultExecRunner('git', ['remote', 'add', 'origin', bareRemote], { cwd: repoDir, env: gitEnv })
    writeFileSync(join(repoDir, 'conflict.txt'), 'base\n', 'utf8')
    writeFileSync(join(repoDir, 'zero.txt'), 'base\n', 'utf8')
    writeFileSync(join(repoDir, 'bin.dat'), Buffer.from([0, 1, 2, 3]))
    defaultExecRunner('git', ['add', '-A'], { cwd: repoDir, env: gitEnv })
    defaultExecRunner('git', ['commit', '-m', 'chore: init'], { cwd: repoDir, env: gitEnv })

    // `dev` has 3 commits: (a) semantic conflict on conflict.txt, (b) empty-when-resolved on zero.txt, (c) clean feature.txt
    defaultExecRunner('git', ['checkout', '-b', 'dev'], { cwd: repoDir, env: gitEnv })
    writeFileSync(join(repoDir, 'conflict.txt'), 'dev\n', 'utf8')
    defaultExecRunner('git', ['add', '-A'], { cwd: repoDir, env: gitEnv })
    defaultExecRunner('git', ['commit', '-m', 'feat: update conflict file\n\nCloses #12'], {
      cwd: repoDir,
      env: gitEnv
    })
    writeFileSync(join(repoDir, 'zero.txt'), 'dev-version\n', 'utf8')
    defaultExecRunner('git', ['add', '-A'], { cwd: repoDir, env: gitEnv })
    defaultExecRunner('git', ['commit', '-m', 'fix: adjust zero file'], {
      cwd: repoDir,
      env: gitEnv
    })
    writeFileSync(join(repoDir, 'feature.txt'), 'new feature\n', 'utf8')
    defaultExecRunner('git', ['add', '-A'], { cwd: repoDir, env: gitEnv })
    defaultExecRunner('git', ['commit', '-m', 'feat: add feature widget'], {
      cwd: repoDir,
      env: gitEnv
    })

    // `main` modifies conflict.txt & zero.txt, and bin.dat for a separate binary conflict check
    defaultExecRunner('git', ['checkout', 'main'], { cwd: repoDir, env: gitEnv })
    writeFileSync(join(repoDir, 'conflict.txt'), 'prod\n', 'utf8')
    writeFileSync(join(repoDir, 'zero.txt'), 'prod-version\n', 'utf8')
    defaultExecRunner('git', ['add', '-A'], { cwd: repoDir, env: gitEnv })
    defaultExecRunner('git', ['commit', '-m', 'release: v0.2.0 (#1)'], { cwd: repoDir, env: gitEnv })
    defaultExecRunner('git', ['checkout', '-b', 'chore/sync-main-v0-2-0'], { cwd: repoDir, env: gitEnv })
    defaultExecRunner('git', ['push', '-u', 'origin', 'main', 'dev', 'chore/sync-main-v0-2-0'], {
      cwd: repoDir,
      env: gitEnv
    })
    defaultExecRunner('git', ['checkout', 'dev'], { cwd: repoDir, env: gitEnv })

    // 5a. First `eggy sync --resolve` stops on conflict.txt
    await assert.rejects(
      () => runSyncWorkflow({ cwd: repoDir, resolve: true, pruneRemote: false, env: gitEnv }),
      /Line-level conflict while replaying commit/
    )
    // Resolve semantically (`prod and dev`) and conclude with `eggy commit`
    writeFileSync(join(repoDir, 'conflict.txt'), 'prod and dev\n', 'utf8')
    const c1 = await runCommitWorkflow({ cwd: repoDir, skipVerify: true, env: gitEnv })
    assert.equal(c1.commitTitle, 'feat: update conflict file')

    // 5b. Re-running `eggy sync --resolve` skips already-resolved conflict.txt commit (despite different patch!) and hits zero.txt conflict
    await assert.rejects(
      () => runSyncWorkflow({ cwd: repoDir, resolve: true, pruneRemote: false, env: gitEnv }),
      /zero\.txt/
    )
    // Resolve zero.txt identically to production (`prod-version\n`) -> 0 staged delta -> `eggy commit` handles empty cherry-pick cleanly!
    writeFileSync(join(repoDir, 'zero.txt'), 'prod-version\n', 'utf8')
    const c2 = await runCommitWorkflow({ cwd: repoDir, skipVerify: true, env: gitEnv })
    assert.equal(c2.commitTitle, 'fix: adjust zero file')
    assert.equal(
      defaultExecRunner('git', ['log', '-1', '--format=%B'], { cwd: repoDir, env: gitEnv }).includes(
        'Eggy-Sync-Resolved-Zero-Diff: true'
      ),
      true
    )

    // 5c. Third `eggy sync --resolve` finishes cleanly with remaining feature.txt commit (and 1-parent linearity preserved!)
    const syncDone = await runSyncWorkflow({ cwd: repoDir, resolve: true, pruneRemote: false, env: gitEnv })
    assert.equal(syncDone.currentBranch, 'chore/sync-main-v0-2-0')
    assert.equal(syncDone.replayedCommits?.length, 1)
    const parentsRaw = defaultExecRunner('git', ['show', '-s', '--format=%P', 'HEAD'], {
      cwd: repoDir,
      env: gitEnv
    }).trim()
    assert.equal(parentsRaw.split(/\s+/).length, 1, 'HEAD must stay 1-parent linear (never reverse-merge origin/dev)')

    // 5d. Unresolved binary conflict during active cherry-pick MUST stay blocked even when ignoreIndexUnmergedIfMarkersClean=true
    defaultExecRunner('git', ['checkout', '-b', 'feat/bin-branch', 'main'], { cwd: repoDir, env: gitEnv })
    writeFileSync(join(repoDir, 'bin.dat'), Buffer.from([0, 9, 9, 9]))
    defaultExecRunner('git', ['add', 'bin.dat'], { cwd: repoDir, env: gitEnv })
    defaultExecRunner('git', ['commit', '-m', 'feat: change bin on branch'], { cwd: repoDir, env: gitEnv })
    const binCommitSha = defaultExecRunner('git', ['rev-parse', 'HEAD'], { cwd: repoDir, env: gitEnv }).trim()
    defaultExecRunner('git', ['checkout', 'chore/sync-main-v0-2-0'], { cwd: repoDir, env: gitEnv })
    writeFileSync(join(repoDir, 'bin.dat'), Buffer.from([0, 5, 5, 5]))
    defaultExecRunner('git', ['add', 'bin.dat'], { cwd: repoDir, env: gitEnv })
    defaultExecRunner('git', ['commit', '-m', 'fix: prod bin'], { cwd: repoDir, env: gitEnv })
    assert.throws(() =>
      defaultExecRunner('git', ['cherry-pick', binCommitSha], { cwd: repoDir, env: gitEnv })
    )
    const binConflicts = detectLocalConflicts({
      repoRoot: repoDir,
      exec: defaultExecRunner,
      env: gitEnv,
      ignoreIndexUnmergedIfMarkersClean: true
    })
    assert.deepEqual(binConflicts, ['bin.dat'])
    await assert.rejects(
      () => runCommitWorkflow({ cwd: repoDir, dryRun: true, skipVerify: true, env: gitEnv }),
      /bin\.dat/
    )
    defaultExecRunner('git', ['cherry-pick', '--abort'], { cwd: repoDir, env: gitEnv })
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('H-22 hardening: assertSafeRepoWriteTarget blocks intermediate directory symlinks BEFORE mkdirSync', async () => {
  const { assertSafeRepoWriteTarget } = await import('../src/commands/ops.js')
  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-ops-symlink-'))
  const repoDir = join(sandbox, 'repo')
  const outsideDir = join(sandbox, 'outside')
  mkdirSync(repoDir, { recursive: true })
  mkdirSync(outsideDir, { recursive: true })
  try {
    symlinkSync(outsideDir, join(repoDir, 'linked'))
    const targetAbs = join(repoDir, 'linked', 'deep', 'nested', 'ci.yml')
    assert.throws(
      () => assertSafeRepoWriteTarget(repoDir, targetAbs, 'linked/deep/nested/ci.yml'),
      /symbolic link|outside repository root/i
    )
    assert.equal(existsSync(join(outsideDir, 'deep')), false)

    const danglingOutside = join(sandbox, 'dangling-outside')
    symlinkSync(danglingOutside, join(repoDir, 'dangling'))
    assert.throws(
      () =>
        assertSafeRepoWriteTarget(
          repoDir,
          join(repoDir, 'dangling', 'deep', 'ci.yml'),
          'dangling/deep/ci.yml'
        ),
      /symbolic link|outside repository root/i
    )
    assert.equal(existsSync(danglingOutside), false)
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('PR-L2 hardening: readLiveDaemonState preserves live busy daemon.json, reviewThreads paginates >100 threads, multi-bot reviewFixRounds counts distinct commits per bot, and hooks/templates enforce OIDC & delete guards', async () => {
  const { spawnSync } = await import('node:child_process')
  const { createServer: createHttpServer } = await import('node:http')
  const { readLiveDaemonState, resolveDaemonStatePath } = await import('../src/commands/daemon.js')
  const { fetchUniversalPrGateSnapshot, runWatchPrReviewWorkflow } = await import(
    '../src/commands/push.js'
  )
  const { createGitHubClient } = await import('../src/github.js')
  const { renderPrePushHook, renderStandaloneGitopsActionWorkflows } = await import(
    '../src/templates.js'
  )

  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-pr-l2-'))
  try {
    // 1. Live busy daemon (fetch timeout) keeps daemon.json intact; dead PID cleans it up
    const stateFile = resolveDaemonStatePath(process.env, sandbox)
    mkdirSync(join(sandbox, '.config', 'eggy'), { recursive: true })
    writeFileSync(
      stateFile,
      JSON.stringify({
        pid: process.pid,
        port: 54321,
        token: 'eggy_daemon_1234567890123456789012345678',
        protocolVersion: '1.0',
        startedAt: '2026-12-31T00:00:00.000Z'
      }),
      { mode: 0o600 }
    )
    const busyRes = await readLiveDaemonState({
      homeDirectory: sandbox,
      isPidAlive: () => true,
      fetchImpl: async () => {
        throw new Error('TimeoutError: The operation was aborted due to timeout')
      }
    })
    assert.equal(busyRes, null)
    assert.equal(existsSync(stateFile), true, 'Live busy daemon PID must never have daemon.json deleted')

    const deadRes = await readLiveDaemonState({
      homeDirectory: sandbox,
      isPidAlive: () => false,
      fetchImpl: async () => {
        throw new Error('ECONNREFUSED')
      }
    })
    assert.equal(deadRes, null)
    assert.equal(existsSync(stateFile), false, 'Dead daemon PID must clean up stale daemon.json')

    // 2. Paginated reviewThreads (>100 threads across 2 pages) + multi-bot distinct-commit reviewFixRounds
    const fakeTok = ['ghp', 'unit', 'prl2', '1234567890abcdef'].join('_')
    const srv = createHttpServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1')
      const chunks: Buffer[] = []
      req.on('data', (c) => chunks.push(Buffer.from(c)))
      req.on('end', () => {
        const body = chunks.length > 0 ? (JSON.parse(Buffer.concat(chunks).toString('utf8')) as { variables?: { after?: string | null } }) : {}
        const send = (code: number, payload: unknown) => {
          res.writeHead(code, { 'content-type': 'application/json' })
          res.end(JSON.stringify(payload))
        }
        if (reqUrl.pathname === '/graphql') {
          const after = body.variables?.after ?? null
          if (!after) {
            return send(200, {
              data: {
                repository: {
                  pullRequest: {
                    reviewThreads: {
                      pageInfo: { hasNextPage: true, endCursor: 'cursor_p1' },
                      nodes: Array.from({ length: 100 }, (_, i) => ({
                        id: `t_${i}`,
                        isResolved: true,
                        isOutdated: false,
                        comments: { nodes: [] }
                      }))
                    }
                  }
                }
              }
            })
          }
          return send(200, {
            data: {
              repository: {
                pullRequest: {
                  reviewThreads: {
                    pageInfo: { hasNextPage: false, endCursor: null },
                    nodes: [
                      {
                        id: 't_101',
                        isResolved: false,
                        isOutdated: false,
                        comments: {
                          nodes: [
                            {
                              body: '_⚠️ Potential issue_ | _🔴 Critical_\nFix auth bypass',
                              path: 'src/guard.ts',
                              line: 44,
                              author: { __typename: 'Bot', login: 'coderabbitai' }
                            }
                          ]
                        }
                      }
                    ]
                  }
                }
              }
            }
          })
        }
        if (reqUrl.pathname === '/repos/acme/demo/pulls/88') {
          return send(200, { state: 'open', merged: false, head: { sha: 'sha_round_1' } })
        }
        if (reqUrl.pathname.includes('/check-runs')) {
          return send(200, {
            check_runs: [
              { id: 1, name: 'ci', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
              { id: 2, name: 'CodeRabbit', status: 'completed', conclusion: 'success', app: { slug: 'coderabbitai' } },
              { id: 3, name: 'gemini-review', status: 'completed', conclusion: 'success', app: { slug: 'gemini-code-assist' } }
            ]
          })
        }
        if (reqUrl.pathname === '/repos/acme/demo/pulls/88/reviews') {
          return send(200, [
            { state: 'CHANGES_REQUESTED', commit_id: 'sha_round_0', submitted_at: '2026-12-31T01:00:00Z', user: { login: 'coderabbitai[bot]', type: 'Bot' } },
            { state: 'CHANGES_REQUESTED', commit_id: 'sha_round_0', submitted_at: '2026-12-31T01:01:00Z', user: { login: 'gemini-code-assist[bot]', type: 'Bot' } },
            { state: 'CHANGES_REQUESTED', commit_id: 'sha_round_1', submitted_at: '2026-12-31T01:10:00Z', user: { login: 'coderabbitai[bot]', type: 'Bot' } },
            { state: 'CHANGES_REQUESTED', commit_id: 'sha_round_1', submitted_at: '2026-12-31T01:11:00Z', user: { login: 'gemini-code-assist[bot]', type: 'Bot' } }
          ])
        }
        return send(200, [])
      })
    })
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))
    const origin = `http://127.0.0.1:${(srv.address() as { port: number }).port}`
    try {
      const ghClient = createGitHubClient({
        token: fakeTok,
        apiUrl: origin,
        graphqlUrl: `${origin}/graphql`
      })
      const snap = await fetchUniversalPrGateSnapshot({
        client: ghClient,
        owner: 'acme',
        repo: 'demo',
        prNumber: 88,
        headSha: 'sha_round_1',
        providers: ['coderabbit', 'gemini']
      })
      assert.equal(snap.hasMoreThreads, false)
      assert.equal(snap.evalGate.blockingFindings[0]?.path, 'src/guard.ts')

      const watchOut = await runWatchPrReviewWorkflow({
        repo: 'acme/demo',
        prNumber: 88,
        reviewers: 'coderabbit,gemini',
        env: { GH_TOKEN: fakeTok, GITHUB_API_URL: origin, GITHUB_GRAPHQL_URL: `${origin}/graphql` }
      })
      assert.equal(watchOut.status, 'CHANGES_REQUESTED')
      assert.equal(watchOut.reviewFixRounds, 2, '2 bots across 2 commits = 2 rounds, not 4')
      assert.equal(watchOut.circuitBreakerTriggered, false)
    } finally {
      await new Promise<void>((r) => srv.close(() => r()))
    }

    // 3. renderStandaloneGitopsActionWorkflows quotes branch inputs, keeps no-App pr-merge & release on runner token, and dispatches release.yml
    const wfs = renderStandaloneGitopsActionWorkflows({
      mainBranch: 'trunk',
      devBranch: 'develop'
    })
    assert.match(wfs.prYml, /main-branch: "trunk"/)
    assert.match(wfs.prYml, /dev-branch: "develop"/)
    assert.match(wfs.prYml, /actions: write/)
    assert.match(wfs.prYml, /- id: merge\n\s+uses: eggysh\/gitops@[0-9a-f]{40} # v0\.5\.10\n\s+with:\n\s+mode: pr-merge\n\s+use-oidc: "false"\n\s+github-token: \$\{\{ github\.token \}\}/)
    assert.match(wfs.prYml, /if: steps\.merge\.outputs\.version != ''/)
    assert.match(wfs.prYml, /MAIN_BRANCH: "trunk"\n\s+run: gh workflow run release\.yml --repo "\$REPO" --ref "\$MAIN_BRANCH"/)
    assert.match(wfs.prYml, /statuses: read/)
    assert.match(wfs.releaseYml, /mode: release\n\s+use-oidc: "false"\n\s+github-token: \$\{\{ github\.token \}\}/)
    assert.doesNotMatch(wfs.releaseYml, /id-token: write/)
    assert.throws(
      () => renderStandaloneGitopsActionWorkflows({ mainBranch: 'main\nfoo: bar', devBranch: 'dev' }),
      /Invalid main-branch/
    )

    const zeroSha = '0'.repeat(40)
    const liveSha = 'a'.repeat(40)
    const renderedHook = renderPrePushHook(['main', 'dev', 'hotfix', 'release'])
    const hookResDeleteMain = spawnSync('sh', ['-c', renderedHook], {
      input: `(delete) ${zeroSha} refs/heads/main ${liveSha}\n`,
      encoding: 'utf8'
    })
    assert.notEqual(hookResDeleteMain.status, 0)
    const hookResDeleteRelease = spawnSync('sh', ['-c', renderedHook], {
      input: `(delete) ${zeroSha} refs/heads/release/v0.1.0 ${liveSha}\n`,
      encoding: 'utf8'
    })
    assert.equal(hookResDeleteRelease.status, 0)

    const repoPreCommit = readFileSync(join(process.cwd(), '.githooks', 'pre-commit'), 'utf8')
    const patLine = repoPreCommit.split(/\r?\n/).find((l) => l.startsWith("secret_pattern='"))
    assert.ok(patLine)
    assert.equal(patLine.includes('(?:'), false, 'pre-commit secret_pattern must be pure POSIX ERE')
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('PR-L3 forensic probes 5-10: dangling symlinks, watch CI_FAILED/status/headSha guards, Coolify fail-closed SHA-256, daemon port-reuse/stash, and deps GraphQL URL', async () => {
  const { execFileSync } = await import('node:child_process')
  const { createServer: createHttpServer } = await import('node:http')
  const { symlinkSync } = await import('node:fs')
  const {
    assertSafeWorkspaceSecretFile,
    runVercelDeepsecWorkflow,
    writeAtomicSecretFile0600
  } = await import('../src/commands/vercel.js')
  const { buildCoolifyServerBootstrapScript, upsertKnownHostsEntry } = await import(
    '../src/commands/coolify.js'
  )
  const { runWatchPrReviewWorkflow } = await import('../src/commands/push.js')
  const {
    inspectWorkspaceTelemetryAsync,
    readLiveDaemonState,
    registerWorkspacePath,
    resolveDaemonStatePath,
    resolveDaemonWorkspacesPath
  } = await import('../src/commands/daemon.js')
  const { resolveEggyAppPoolClient } = await import('../src/commands/deps.js')

  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-pr-l3-'))
  try {
    // Probe 5: dangling symlinks blocked in assertSafeWorkspaceSecretFile, writeAtomicSecretFile0600 (with & without workspaceRoot), and runVercelDeepsecWorkflow (.gitignore)
    const ws = join(sandbox, 'ws')
    const outsideDir = join(sandbox, 'outside')
    mkdirSync(ws, { recursive: true })
    mkdirSync(outsideDir, { recursive: true })

    const outsideSecret = join(outsideDir, 'pwned-secret.txt')
    const danglingSecret = join(ws, '.env.backoffice-owner.local')
    symlinkSync(outsideSecret, danglingSecret)
    assert.throws(
      () => assertSafeWorkspaceSecretFile(ws, danglingSecret),
      /symbolic link/i
    )
    assert.throws(
      () => writeAtomicSecretFile0600(danglingSecret, 'SECRET=1\n'),
      /symbolic link/i
    )
    assert.equal(existsSync(outsideSecret), false)

    // Attack 3: existing real directory inside a symlinked ancestor (ws/symdir -> outside, outside/nested exists) without workspaceRoot
    const outsideNested = join(outsideDir, 'nested')
    mkdirSync(outsideNested, { recursive: true })
    const symdir = join(ws, 'symdir')
    symlinkSync(outsideDir, symdir)
    assert.throws(
      () => writeAtomicSecretFile0600(join(symdir, 'nested', 'new.env'), 'SECRET=1\n'),
      /symbolic link/i
    )
    assert.equal(existsSync(join(outsideNested, 'new.env')), false)

    const outsideGitignore = join(outsideDir, 'pwned-gitignore.txt')
    symlinkSync(outsideGitignore, join(ws, '.gitignore'))
    await assert.rejects(
      () =>
        runVercelDeepsecWorkflow({
          cwd: ws,
          dryRun: false,
          spawnRunner: () => ({ status: 0 })
        }),
      /symlinked \.gitignore/i
    )
    assert.equal(existsSync(outsideGitignore), false)

    // Probe 8 & 9: upsertKnownHostsEntry blocks dangling symlink & symlinked parent; bootstrap script fails closed on SHA-256 verification
    const outsideHosts = join(outsideDir, 'pwned-known-hosts')
    const hostsDir = join(sandbox, 'ssh-dir')
    mkdirSync(hostsDir, { recursive: true })
    const danglingHosts = join(hostsDir, 'known_hosts')
    symlinkSync(outsideHosts, danglingHosts)
    assert.throws(
      () =>
        upsertKnownHostsEntry(
          danglingHosts,
          '203.0.113.10',
          22,
          '203.0.113.10 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestKey'
        ),
      /symbolic link/i
    )
    assert.equal(existsSync(outsideHosts), false)

    const symlinkParent = join(sandbox, 'ssh-symlink-parent')
    symlinkSync(outsideDir, symlinkParent)
    assert.throws(
      () =>
        upsertKnownHostsEntry(
          join(symlinkParent, 'nested', 'known_hosts'),
          '203.0.113.10',
          22,
          '203.0.113.10 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestKey'
        ),
      /symlinked/i
    )

    const coolifyScript = buildCoolifyServerBootstrapScript({
      networkSecurity: 'ufw-only',
      ingress: 'traefik',
      sshPort: 22
    })
    assert.match(coolifyScript, /EGGY_COOLIFY_REQUIRE_SHA256:-0/)
    assert.doesNotMatch(coolifyScript, /install\.sh\.sha256/)
    assert.match(
      coolifyScript,
      /raw\.githubusercontent\.com\/coollabsio\/coolify\/v4\.x\/scripts\/install\.sh/
    )
    assert.match(
      coolifyScript,
      /Failed to verify Coolify installer SHA-256 against pinned digest or upstream GitHub release mirror/
    )

    // Probe 6 & 7: runWatchPrReviewWorkflow rejects stale COMMENTED review when CI hasn't queued, honors legacy /status pending->success, and reports CI_FAILED when checks fail
    const fakeTok = ['gho', 'prL3WatchToken0123456789abcdef012345'].join('_')
    let watchMode: 'stale-comment' | 'legacy-status' | 'status-page2' | 'ci-failed' = 'stale-comment'
    let statusPolls = 0
    const srv = createHttpServer((req, res) => {
      const u = req.url || ''
      res.setHeader('Content-Type', 'application/json')
      if (u.endsWith('/pulls/91')) {
        res.end(JSON.stringify({ state: 'open', merged: false, head: { sha: 'head_sha_91' } }))
        return
      }
      if (u.includes('/check-runs')) {
        if (watchMode === 'ci-failed') {
          res.end(
            JSON.stringify({
              check_runs: [{ id: 1, name: 'unit-tests', status: 'completed', conclusion: 'failure' }]
            })
          )
          return
        }
        res.end(JSON.stringify({ check_runs: [] }))
        return
      }
      if (u.includes('/commits/head_sha_91/status')) {
        if (watchMode === 'status-page2') {
          const parsedUrl = new URL(u, 'http://127.0.0.1')
          const page = Number(parsedUrl.searchParams.get('page') || '1')
          res.end(
            JSON.stringify(
              page === 1
                ? {
                    total_count: 101,
                    statuses: Array.from({ length: 100 }, (_, i) => ({ context: `ctx-${i}`, state: 'success' }))
                  }
                : {
                    total_count: 101,
                    statuses: [{ context: 'ctx-100-late', state: 'failure' }]
                  }
            )
          )
          return
        }
        if (watchMode === 'legacy-status') {
          statusPolls += 1
          res.end(
            JSON.stringify({
              statuses: [{ context: 'ci/legacy', state: statusPolls === 1 ? 'pending' : 'success' }]
            })
          )
          return
        }
        res.end(JSON.stringify({ statuses: [] }))
        return
      }
      if (u.includes('/pulls/91/reviews')) {
        res.end(
          JSON.stringify([
            {
              state: 'COMMENTED',
              commit_id: '0000000000000000000000000000000000000000',
              user: { login: 'human-reviewer', type: 'User' }
            }
          ])
        )
        return
      }
      if (u.includes('/issues/91/comments')) {
        res.end(JSON.stringify([]))
        return
      }
      if (u === '/graphql') {
        res.end(
          JSON.stringify({
            data: {
              repository: {
                pullRequest: {
                  reviewThreads: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] }
                }
              }
            }
          })
        )
        return
      }
      res.statusCode = 404
      res.end('{}')
    })
    await new Promise<void>((resolveListen) => srv.listen(0, '127.0.0.1', () => resolveListen()))
    try {
      const addr = srv.address() as { port: number }
      const origin = `http://127.0.0.1:${addr.port}`
      const watchEnv = {
        GH_TOKEN: fakeTok,
        GITHUB_API_URL: origin,
        GITHUB_GRAPHQL_URL: `${origin}/graphql`
      }

      // Stale COMMENTED review with 0 check-runs & reviewers='none' must NOT false-positive APPROVED
      let clockNow = Date.now()
      const realNow = Date.now
      Date.now = () => clockNow
      try {
        const staleRes = await runWatchPrReviewWorkflow({
          repo: 'acme/demo',
          prNumber: 91,
          reviewers: 'none',
          intervalSec: 3,
          timeoutSec: 10,
          sleep: async () => {
            clockNow += 15_000
          },
          env: watchEnv
        })
        assert.equal(staleRes.status, 'TIMEOUT')
      } finally {
        Date.now = realNow
      }

      // Legacy Commit Status API pending -> success transitions cleanly to APPROVED
      watchMode = 'legacy-status'
      const legacyRes = await runWatchPrReviewWorkflow({
        repo: 'acme/demo',
        prNumber: 91,
        reviewers: 'none',
        intervalSec: 3,
        timeoutSec: 30,
        sleep: async () => {},
        env: watchEnv
      })
      assert.equal(legacyRes.status, 'APPROVED')
      assert.equal(statusPolls, 2)

      // Failing CI check with reviewers='none' returns CI_FAILED (never APPROVED)
      watchMode = 'ci-failed'
      const ciFailedRes = await runWatchPrReviewWorkflow({
        repo: 'acme/demo',
        prNumber: 91,
        reviewers: 'none',
        intervalSec: 3,
        timeoutSec: 30,
        sleep: async () => {},
        env: watchEnv
      })
      assert.equal(ciFailedRes.status, 'CI_FAILED')
      assert.deepEqual(ciFailedRes.failedCi, ['unit-tests:failure'])

      // Paginated combined commit statuses (>100 contexts) block approval when page 2 fails
      watchMode = 'status-page2'
      const page2FailedRes = await runWatchPrReviewWorkflow({
        repo: 'acme/demo',
        prNumber: 91,
        reviewers: 'none',
        intervalSec: 3,
        timeoutSec: 30,
        sleep: async () => {},
        env: watchEnv
      })
      assert.equal(page2FailedRes.status, 'CI_FAILED')
      assert.deepEqual(page2FailedRes.failedCi, ['ctx-100-late:failure'])
    } finally {
      await new Promise<void>((r) => srv.close(() => r()))
    }

    // Probe 10: daemon port-reuse 404 cleans stale daemon.json, writeSecureJson blocks dangling symlink, and inspectWorkspaceTelemetryAsync computes real redundantStashCount
    const { dirname: pathDirname } = await import('node:path')
    const fakeHome = join(sandbox, 'home')
    const portReuseSrv = createHttpServer((_req, res) => {
      res.statusCode = 404
      res.end('Not Eggy Daemon')
    })
    await new Promise<void>((r) => portReuseSrv.listen(0, '127.0.0.1', () => r()))
    try {
      const reusedPort = (portReuseSrv.address() as { port: number }).port
      const stateFile = resolveDaemonStatePath({}, fakeHome)
      mkdirSync(pathDirname(stateFile), { recursive: true })
      writeFileSync(
        stateFile,
        JSON.stringify({
          pid: 999_999,
          port: reusedPort,
          token: ['eggy_daemon', 'dead0123456789abcdef01234567'].join('_'),
          startedAt: new Date().toISOString(),
          protocolVersion: '1.0'
        }),
        'utf8'
      )
      const reusedLive = await readLiveDaemonState({
        homeDirectory: fakeHome,
        env: {},
        isPidAlive: () => false
      })
      assert.equal(reusedLive, null)
      assert.equal(existsSync(stateFile), false, 'stale daemon.json must be removed on port-reuse 404')

      // Stale-reader race guard: if daemon.json was replaced by a newer daemon mid-fetch, stale 401 reader must NOT delete the new daemon.json
      const staleTok = ['eggy_daemon', 'stale0123456789abcdef0123456'].join('_')
      const freshTok = ['eggy_daemon', 'fresh0123456789abcdef0123456'].join('_')
      writeFileSync(
        stateFile,
        JSON.stringify({
          pid: 111_111,
          port: reusedPort,
          token: staleTok,
          startedAt: new Date().toISOString(),
          protocolVersion: '1.0'
        }),
        'utf8'
      )
      const raceLive = await readLiveDaemonState({
        homeDirectory: fakeHome,
        env: {},
        isPidAlive: () => true,
        fetchImpl: (async () => {
          writeFileSync(
            stateFile,
            JSON.stringify({
              pid: 222_222,
              port: reusedPort,
              token: freshTok,
              startedAt: new Date().toISOString(),
              protocolVersion: '1.0'
            }),
            'utf8'
          )
          return new Response('Unauthorized', { status: 401 })
        }) as typeof fetch
      })
      assert.equal(raceLive, null)
      assert.equal(existsSync(stateFile), true, 'freshly replaced daemon.json must not be unlinked by stale reader')
      assert.equal((JSON.parse(readFileSync(stateFile, 'utf8')) as { pid: number }).pid, 222_222)
    } finally {
      await new Promise<void>((r) => portReuseSrv.close(() => r()))
    }

    // Dangling workspaces.json symlink blocked by writeSecureJson
    const bareGit = join(sandbox, 'remote.git')
    const localGit = join(sandbox, 'local-repo')
    mkdirSync(bareGit, { recursive: true })
    mkdirSync(localGit, { recursive: true })
    const gitEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: 'Acme',
      GIT_AUTHOR_EMAIL: 'acme@acme.example',
      GIT_COMMITTER_NAME: 'Acme',
      GIT_COMMITTER_EMAIL: 'acme@acme.example'
    }
    execFileSync('git', ['init', '--bare', '-b', 'dev'], { cwd: bareGit, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['init', '-b', 'dev'], { cwd: localGit, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['remote', 'add', 'origin', bareGit], { cwd: localGit, env: gitEnv, stdio: 'ignore' })
    writeFileSync(join(localGit, 'hello.txt'), 'v1\n', 'utf8')
    execFileSync('git', ['add', 'hello.txt'], { cwd: localGit, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: localGit, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', '-u', 'origin', 'dev'], { cwd: localGit, env: gitEnv, stdio: 'ignore' })

    const wsConfigPath = resolveDaemonWorkspacesPath({}, fakeHome)
    const outsideWsJson = join(outsideDir, 'pwned-workspaces.json')
    symlinkSync(outsideWsJson, wsConfigPath)
    assert.throws(
      () => registerWorkspacePath(localGit, { homeDirectory: fakeHome, env: {} }),
      /symbolic link/i
    )
    assert.equal(existsSync(outsideWsJson), false)

    // Real redundant stash detected by inspectWorkspaceTelemetryAsync
    writeFileSync(join(localGit, 'hello.txt'), 'v2\n', 'utf8')
    execFileSync('git', ['stash', 'push', '-m', 'eggy: auto-stash before feat/demo'], {
      cwd: localGit,
      env: gitEnv,
      stdio: 'ignore'
    })
    writeFileSync(join(localGit, 'hello.txt'), 'v2\n', 'utf8')
    execFileSync('git', ['add', 'hello.txt'], { cwd: localGit, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['commit', '-m', 'feat: land v2'], { cwd: localGit, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', 'origin', 'dev'], { cwd: localGit, env: gitEnv, stdio: 'ignore' })

    const asyncTelemetry = await inspectWorkspaceTelemetryAsync(localGit)
    assert.ok(asyncTelemetry)
    assert.equal(asyncTelemetry.stashCount, 1)
    assert.equal(asyncTelemetry.redundantStashCount, 1)

    // deps.ts: invalid GITHUB_GRAPHQL_URL fails closed instead of being swallowed into null
    await assert.rejects(
      () =>
        resolveEggyAppPoolClient({
          owner: 'acme',
          repo: 'demo',
          env: {
            GITHUB_APP_ID: '12345',
            GITHUB_APP_PRIVATE_KEY: 'dummy-pem',
            GITHUB_GRAPHQL_URL: 'http://evil.example/graphql'
          }
        }),
      /GITHUB_GRAPHQL_URL/
    )
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})
