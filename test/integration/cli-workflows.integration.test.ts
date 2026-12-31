/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  buildVerifySecurityScriptMjs,
  runCommitWorkflow,
  runEggyLoginWorkflow,
  runEggyLogoutWorkflow,
  runEggyWhoamiWorkflow,
  runHotfixWorkflow,
  runInitWorkflow,
  runStashWorkflow,
  runStatusWorkflow
} from '../../src/index.js'

const MOCK_GH_TOKEN = 'gho_0123456789abcdefghijABCDEFGHIJ'

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
): void {
  if (body === null) {
    res.writeHead(status, headers)
    res.end()
    return
  }
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  })
  res.end(JSON.stringify(body))
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  if (chunks.length === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
}

test('Integration: login -> whoami -> logout device-code lifecycle against real loopback HTTP cloud server', async () => {
  const tempHome = mkdtempSync(join(tmpdir(), 'eggy-int-cloud-auth-'))
  let pollAttempts = 0
  let revokedToken = ''

  const server = createServer(async (req, res) => {
    const url = req.url || '/'
    const method = (req.method || 'GET').toUpperCase()
    const port = (server.address() as AddressInfo).port
    const baseUrl = `http://127.0.0.1:${port}`

    if (url === '/device/start' && method === 'POST') {
      return sendJson(res, 200, {
        deviceCode: 'dev_code_int_001',
        userCode: 'EGGY-2026',
        verificationUri: `${baseUrl}/device`,
        verificationUriComplete: `${baseUrl}/device?code=EGGY-2026`,
        expiresInSeconds: 120,
        intervalSeconds: 1
      })
    }

    if (url === '/device/poll' && method === 'POST') {
      pollAttempts += 1
      if (pollAttempts === 1) {
        return sendJson(res, 200, { status: 'pending', expiresInSeconds: 118 })
      }
      return sendJson(res, 200, {
        status: 'approved',
        accessToken: `eggy_cli_${'x'.repeat(28)}`,
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        plan: 'pro',
        user: {
          id: 'u_int_1',
          username: 'acme-dev',
          email: 'dev@eggy.example',
          name: 'Acme Developer',
          githubLogin: 'acme-dev'
        }
      })
    }

    if (url === '/device/me' && method === 'GET') {
      return sendJson(res, 200, {
        plan: 'pro',
        workspacesCount: 3,
        user: {
          id: 'u_int_1',
          username: 'acme-dev',
          email: 'dev@eggy.example',
          name: 'Acme Developer',
          githubLogin: 'acme-dev'
        }
      })
    }

    if (url === '/device/revoke' && method === 'POST') {
      revokedToken = String(req.headers.authorization ?? '')
      return sendJson(res, 200, { revoked: true })
    }

    return sendJson(res, 404, { error: 'Not Found' })
  })

  await new Promise<void>((resolvePromise) => server.listen(0, '127.0.0.1', () => resolvePromise()))
  const { port } = server.address() as AddressInfo
  const platformUrl = `http://127.0.0.1:${port}`

  try {
    const creds = await runEggyLoginWorkflow({
      platformUrl,
      noBrowser: true,
      pollIntervalMs: 5,
      timeoutMs: 5_000,
      homeDirectory: tempHome,
      env: {},
      sleep: async () => {}
    })
    assert.equal(creds.plan, 'pro')
    assert.equal(creds.user.email, 'dev@eggy.example')
    assert.equal(pollAttempts, 2)

    const whoami = await runEggyWhoamiWorkflow({
      homeDirectory: tempHome,
      env: {},
      verifyOnline: true
    })
    assert.equal(whoami.authenticated, true)
    assert.equal(whoami.plan, 'pro')
    assert.equal(whoami.workspacesCount, 3)

    const logout = await runEggyLogoutWorkflow({
      homeDirectory: tempHome,
      env: {}
    })
    assert.equal(logout.cleared, true)
    assert.equal(logout.revokedOnline, true)
    assert.match(revokedToken, /^Bearer eggy_cli_/)

    const afterLogout = await runEggyWhoamiWorkflow({
      homeDirectory: tempHome,
      env: {},
      verifyOnline: false
    })
    assert.equal(afterLogout.authenticated, false)
  } finally {
    await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()))
    rmSync(tempHome, { recursive: true, force: true })
  }
})

test('Integration: init -> hotfix -> stash -> commit --check -> status across real local Git repos and loopback GitHub API', async () => {
  const root = mkdtempSync(join(tmpdir(), 'eggy-int-workflows-'))
  const bareOrigin = join(root, 'origin.git')
  const workRepo = join(root, 'work')
  const fakeBin = join(root, 'bin')
  mkdirSync(fakeBin, { recursive: true })

  // Stub `gh` CLI in PATH for prerequisite checks & credential helper
  const ghStub = join(fakeBin, 'gh')
  writeFileSync(
    ghStub,
    `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "gh version 2.65.0"; exit 0; fi\nif [ "$1" = "auth" ] && [ "$2" = "git-credential" ]; then exit 0; fi\nexit 0\n`,
    { encoding: 'utf8', mode: 0o755 }
  )

  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${fakeBin}:${process.env.PATH ?? ''}`,
    GH_TOKEN: MOCK_GH_TOKEN,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(root, 'global.gitconfig'),
    GIT_AUTHOR_NAME: 'Integration Tester',
    GIT_AUTHOR_EMAIL: 'tester@eggy.example',
    GIT_COMMITTER_NAME: 'Integration Tester',
    GIT_COMMITTER_EMAIL: 'tester@eggy.example'
  }
  writeFileSync(
    join(root, 'global.gitconfig'),
    `[user]\n\tname = Integration Tester\n\temail = tester@eggy.example\n[commit]\n\tgpgsign = false\n`,
    'utf8'
  )

  execFileSync('git', ['init', '--bare', '-b', 'main', bareOrigin], { env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['clone', bareOrigin, workRepo], { env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'main'], { cwd: workRepo, env: gitEnv, stdio: 'ignore' })

  mkdirSync(join(workRepo, 'src'), { recursive: true })
  mkdirSync(join(workRepo, 'test'), { recursive: true })
  mkdirSync(join(workRepo, 'scripts'), { recursive: true })

  writeFileSync(
    join(workRepo, 'package.json'),
    `${JSON.stringify(
      {
        name: 'acme-service',
        version: '0.1.0',
        private: true,
        type: 'module',
        scripts: {
          lint: 'node --check src/service.mjs && node --check test/service.test.mjs',
          'check:security': 'node scripts/verify-security.mjs',
          'test:unit': 'node --test test/service.test.mjs',
          'test:integration': 'node --test test/service.test.mjs',
          'test:e2e': 'node --test test/service.test.mjs',
          test: 'node --test test/service.test.mjs'
        }
      },
      null,
      2
    )}\n`,
    'utf8'
  )
  writeFileSync(join(workRepo, 'README.md'), '# acme-service\n\nProduction service.\n', 'utf8')
  writeFileSync(
    join(workRepo, 'src/service.mjs'),
    'export function computeTotal(a, b) {\n  return a + b\n}\n',
    'utf8'
  )
  writeFileSync(
    join(workRepo, 'test/service.test.mjs'),
    "import assert from 'node:assert/strict'\nimport test from 'node:test'\nimport { computeTotal } from '../src/service.mjs'\n\ntest('computeTotal sums numbers', () => {\n  assert.equal(computeTotal(2, 3), 5)\n})\n",
    'utf8'
  )
  writeFileSync(
    join(workRepo, 'scripts/verify-security.mjs'),
    buildVerifySecurityScriptMjs('acme-service'),
    'utf8'
  )

  execFileSync('git', ['add', '-A'], { cwd: workRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'chore: init commit'], { cwd: workRepo, env: gitEnv })
  execFileSync('git', ['tag', 'v0.1.0'], { cwd: workRepo, env: gitEnv })
  execFileSync('git', ['push', 'origin', 'main', '--tags'], {
    cwd: workRepo,
    env: gitEnv,
    stdio: 'ignore'
  })

  const createdIssues: Array<{ number: number; title: string; body: string; node_id: string }> = []

  const readBareBranchSha = (branch: string): string | null => {
    try {
      return execFileSync('git', ['rev-parse', '--verify', `refs/heads/${branch}`], {
        cwd: bareOrigin,
        env: gitEnv,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore']
      }).trim()
    } catch {
      return null
    }
  }

  const server = createServer(async (req, res) => {
    const rawUrl = req.url || '/'
    const [pathname = '/'] = rawUrl.split('?')
    const method = (req.method || 'GET').toUpperCase()
    const body =
      method === 'POST' || method === 'PUT' || method === 'PATCH' ? await readJsonBody(req) : {}

    if (pathname === '/api/v2/status.json') {
      return sendJson(res, 200, { status: { indicator: 'none', description: 'All Systems Operational' } })
    }
    if (pathname === '/rate_limit') {
      return sendJson(res, 200, { rate: { remaining: 4999 } })
    }
    if (pathname === '/user') {
      return sendJson(
        res,
        200,
        { id: 42, node_id: 'U_42', login: 'acme', name: 'Acme Maintainer', type: 'User' },
        { 'x-oauth-scopes': 'repo, read:org, workflow' }
      )
    }
    if (pathname === '/graphql' && method === 'POST') {
      const q = String(body.query ?? '')
      const vars = (body.variables ?? {}) as {
        input?: { name?: string; oid?: string }
      }
      if (q.includes('viewer')) {
        return sendJson(res, 200, { data: { viewer: { login: 'acme' } } })
      }
      if (q.includes('createLinkedBranch') && vars.input?.name && vars.input?.oid) {
        execFileSync(
          'git',
          ['update-ref', `refs/heads/${vars.input.name}`, vars.input.oid],
          { cwd: bareOrigin, env: gitEnv }
        )
        return sendJson(res, 200, {
          data: {
            createLinkedBranch: {
              linkedBranch: { ref: { name: vars.input.name } }
            }
          }
        })
      }
      if (q.includes('repository(')) {
        return sendJson(res, 200, { data: { repository: { id: 'R_100' } } })
      }
      return sendJson(res, 200, { data: {} })
    }

    if (pathname === '/repos/acme/acme-service' && method === 'GET') {
      return sendJson(res, 200, {
        id: 100,
        node_id: 'R_100',
        name: 'acme-service',
        full_name: 'acme/acme-service',
        private: false,
        default_branch: 'main',
        owner: { id: 42, login: 'acme', type: 'User' }
      })
    }
    if (pathname === '/repos/acme/acme-service' && method === 'PATCH') {
      return sendJson(res, 200, { id: 100 })
    }
    if (pathname.startsWith('/repos/acme/acme-service/vulnerability-alerts')) {
      return sendJson(res, 204, null)
    }
    if (pathname.startsWith('/repos/acme/acme-service/automated-security-fixes')) {
      return sendJson(res, 204, null)
    }
    if (pathname.startsWith('/repos/acme/acme-service/private-vulnerability-reporting')) {
      return sendJson(res, 204, null)
    }
    if (pathname === '/repos/acme/acme-service/rulesets') {
      if (method === 'GET') return sendJson(res, 200, [])
      return sendJson(res, 201, { id: 1 })
    }
    if (pathname.startsWith('/apps/')) {
      return sendJson(res, 200, { id: 99, slug: pathname.slice('/apps/'.length) })
    }
    if (pathname === '/user/installations') {
      return sendJson(res, 200, { total_count: 0, installations: [] })
    }
    if (pathname === '/repos/acme/acme-service/labels') {
      return sendJson(res, 201, { name: body.name ?? 'dependencies' })
    }
    if (pathname === '/repos/acme/acme-service/releases/latest') {
      return sendJson(res, 200, { tag_name: 'v0.1.0', draft: false, prerelease: false })
    }
    if (pathname === '/repos/acme/acme-service/tags') {
      const mainSha = readBareBranchSha('main') ?? '0'.repeat(40)
      return sendJson(res, 200, [{ name: 'v0.1.0', commit: { sha: mainSha } }])
    }
    if (pathname === '/repos/acme/acme-service/pulls') {
      return sendJson(res, 200, [])
    }
    if (pathname === '/repos/acme/acme-service/issues' && method === 'GET') {
      return sendJson(res, 200, createdIssues)
    }
    if (pathname === '/repos/acme/acme-service/issues' && method === 'POST') {
      const nextNum = createdIssues.length + 1
      const issue = {
        number: nextNum,
        node_id: `I_${nextNum}`,
        title: String(body.title ?? ''),
        body: String(body.body ?? ''),
        html_url: `https://github.com/acme/acme-service/issues/${nextNum}`,
        state: 'open',
        pull_request: undefined
      }
      createdIssues.push(issue)
      return sendJson(res, 201, issue)
    }
    if (/^\/repos\/acme\/acme-service\/issues\/\d+\/assignees$/.test(pathname)) {
      return sendJson(res, 201, {})
    }
    if (pathname === '/repos/acme/acme-service/git/refs' && method === 'POST') {
      const ref = String(body.ref ?? '')
      const sha = String(body.sha ?? '')
      execFileSync('git', ['update-ref', ref, sha], { cwd: bareOrigin, env: gitEnv })
      return sendJson(res, 201, { ref, object: { sha } })
    }
    if (pathname.startsWith('/repos/acme/acme-service/git/matching-refs/heads/')) {
      const prefix = decodeURIComponent(
        pathname.slice('/repos/acme/acme-service/git/matching-refs/heads/'.length)
      )
      const out = execFileSync(
        'git',
        ['for-each-ref', '--format=%(refname)|%(objectname)', `refs/heads/${prefix}*`],
        { cwd: bareOrigin, env: gitEnv, encoding: 'utf8' }
      )
      const items = out
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
          const [ref = '', sha = ''] = line.split('|')
          return { ref, object: { sha } }
        })
      return sendJson(res, 200, items)
    }
    if (pathname.startsWith('/repos/acme/acme-service/git/ref/heads/')) {
      const branch = decodeURIComponent(
        pathname.slice('/repos/acme/acme-service/git/ref/heads/'.length)
      )
      const sha = readBareBranchSha(branch)
      if (!sha) return sendJson(res, 404, { message: 'Not Found' })
      return sendJson(res, 200, { ref: `refs/heads/${branch}`, object: { sha } })
    }

    return sendJson(res, 200, {})
  })

  await new Promise<void>((resolvePromise) => server.listen(0, '127.0.0.1', () => resolvePromise()))
  const { port } = server.address() as AddressInfo
  const apiEnv: NodeJS.ProcessEnv = {
    ...gitEnv,
    GITHUB_API_URL: `http://127.0.0.1:${port}`,
    GITHUB_GRAPHQL_URL: `http://127.0.0.1:${port}/graphql`,
    GITHUB_STATUS_URL: `http://127.0.0.1:${port}/api/v2/status.json`
  }

  try {
    // 1. `eggy init` adopts the brownfield repository & writes updated strict governance rules
    const initRes = await runInitWorkflow({
      cwd: workRepo,
      repo: 'acme/acme-service',
      env: apiEnv
    })
    assert.equal(initRes.ecosystem, 'node')
    assert.equal(initRes.devBranchCreated, true)
    assert.ok(existsSync(join(workRepo, '.github/eggy.json')))
    assert.match(readFileSync(join(workRepo, 'AGENTS.md'), 'utf8'), /zero fake import-scanner tests/i)
    assert.match(readFileSync(join(workRepo, 'eggy/AI_AUTOPILOT.md'), 'utf8'), /eslint --max-warnings=0/)

    // Commit the initialized governance files on a governed chore branch and simulate remote PR merge into origin/main & origin/dev
    execFileSync('git', ['checkout', '-b', 'chore/adopt-eggy-governance'], {
      cwd: workRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    execFileSync('git', ['add', '-A'], { cwd: workRepo, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'chore: adopt eggy governance'], {
      cwd: workRepo,
      env: gitEnv
    })
    execFileSync(
      'git',
      ['-c', 'core.hooksPath=/dev/null', 'push', 'origin', 'HEAD:main', 'HEAD:dev'],
      {
        cwd: workRepo,
        env: gitEnv,
        stdio: 'ignore'
      }
    )
    execFileSync('git', ['fetch', 'origin'], { cwd: workRepo, env: gitEnv, stdio: 'ignore' })

    // 2. `eggy hotfix` cuts `hotfix/v0.1.1` from `main`, opens `fix: urgent auth bug` Issue with 5-rule DoD, and checks out `fix/urgent-auth-bug`
    const hotfixRes = await runHotfixWorkflow({
      target: 'urgent-auth-bug',
      cwd: workRepo,
      repo: 'acme/acme-service',
      env: apiEnv
    })
    assert.equal(hotfixRes.hotfixBranch, 'hotfix/v0.1.1')
    assert.equal(hotfixRes.fixBranch, 'fix/urgent-auth-bug')
    assert.equal(hotfixRes.issueTitle, 'fix: urgent auth bug')
    assert.equal(hotfixRes.issueAutoCreated, true)
    const hotfixIssue = createdIssues.find((i) => i.title === 'fix: urgent auth bug')
    assert.ok(hotfixIssue)
    assert.match(hotfixIssue.body, /<!-- eggy-task-dod: v1 -->/)
    assert.match(hotfixIssue.body, /zero fake import-scanner tests/i)

    // 3. `eggy stash` lists, shows, and pops WIP changes cleanly
    writeFileSync(
      join(workRepo, 'src/service.mjs'),
      'export function computeTotal(a, b) {\n  return Number(a) + Number(b)\n}\n',
      'utf8'
    )
    execFileSync('git', ['stash', 'push', '-m', 'wip: guard numeric coercion'], {
      cwd: workRepo,
      env: gitEnv
    })
    const stashList = await runStashWorkflow({ cwd: workRepo, action: 'list', env: apiEnv })
    assert.equal(stashList.summary.stashCount, 1)
    const stashShow = await runStashWorkflow({
      cwd: workRepo,
      action: 'show',
      selector: '0',
      env: apiEnv
    })
    assert.match(stashShow.diffOutput ?? '', /Number\(a\)/)
    const stashPop = await runStashWorkflow({
      cwd: workRepo,
      action: 'pop',
      selector: '0',
      env: apiEnv
    })
    assert.equal(stashPop.applied, true)

    // Add corresponding unit test update so all 5 Strict Eggy Task Rules pass during `commit --check`
    writeFileSync(
      join(workRepo, 'test/service.test.mjs'),
      "import assert from 'node:assert/strict'\nimport test from 'node:test'\nimport { computeTotal } from '../src/service.mjs'\n\ntest('computeTotal coerces numeric strings safely', () => {\n  assert.equal(computeTotal('2', 3), 5)\n})\n",
      'utf8'
    )

    // 4. `eggy commit --check` runs security verifier, lint, and test suites and creates 1 local commit without pushing
    const commitRes = await runCommitWorkflow({
      cwd: workRepo,
      repo: 'acme/acme-service',
      runUncommittedChecks: true,
      title: 'fix: coerce numeric inputs in computeTotal',
      description: 'Prevent string concatenation on numeric string operands.',
      env: apiEnv
    })
    assert.equal(commitRes.commitCreated, true)
    assert.equal(commitRes.featureBranch, 'fix/urgent-auth-bug')

    // 5. `eggy status` reports active branch, linked hotfix issue, clean working tree, and next SemVer tag
    const statusRes = await runStatusWorkflow({
      cwd: workRepo,
      env: apiEnv
    })
    assert.equal(statusRes.currentBranch, 'fix/urgent-auth-bug')
    assert.equal(statusRes.workingTreeClean, true)
    assert.equal(statusRes.stashCount, 0)
    assert.match(statusRes.nextCalculatedTag, /^v0\.1\.1$|^v0\.2\.0$/)
  } finally {
    await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()))
    rmSync(root, { recursive: true, force: true })
  }
})

test('Integration: Fullstack runnable scaffold wires backoffice:provision script & 2-tier Tailscale VPN module', async () => {
  const { writeRunnableProjectFiles } = await import('../../src/scaffolds/runnable-project.js')
  const { createDefaultShadcnConfiguration } = await import('../../src/shadcn-preset.js')
  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-cli-bo-int-'))
  try {
    writeRunnableProjectFiles({
      localPath: sandbox,
      repoName: 'acme-suite',
      description: 'Acme Suite',
      owner: 'acme',
      projectType: 'fullstack',
      mainBranch: 'main',
      devBranch: 'dev',
      hotfixBranch: 'hotfix',
      shadcn: createDefaultShadcnConfiguration(),
      surfaces: {
        landingPage: true,
        authPages: true,
        dashboard: true,
        profile: true,
        cookieDialog: true,
        backoffice: true
      }
    })
    const rootPkg = JSON.parse(readFileSync(join(sandbox, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>
    }
    assert.equal(rootPkg.scripts?.['backoffice:provision'], 'node scripts/provision-backoffice.mjs')
    assert.equal(existsSync(join(sandbox, 'scripts/provision-backoffice.mjs')), true)
    const vpnSrc = readFileSync(join(sandbox, 'apps/backoffice/lib/vpn-access.ts'), 'utf8')
    assert.match(vpnSrc, /evaluateBackofficeVpnAccessAsync/)
    assert.match(vpnSrc, /tailscale_control_plane_cgnat_asn/)
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})
