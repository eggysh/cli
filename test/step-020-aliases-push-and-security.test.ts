/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { CliError } from '../src/auth.js'
import { CLI_COMMAND_CATALOG } from '../src/cli-help-catalog.js'
import { runCli } from '../src/cli.js'
import { buildCoolifyServerBootstrapScript, runCoolifyWorkflow } from '../src/commands/coolify.js'
import { isLikelyEggyDaemonProcess, startInProcessDaemonServer } from '../src/commands/daemon.js'
import { buildIsolatedWorktreeVerifyEnv } from '../src/commands/deps.js'
import { saveEggyCloudCredentials } from '../src/commands/login.js'
import {
  classifyCodeRabbitThreadSeverity,
  isNonBlockingCodeRabbitThread,
  runPushWorkflow
} from '../src/commands/push.js'

const TOKEN = 'gho_mockStep020Token0123456789abcdef'

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(payload === null ? '' : JSON.stringify(payload))
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
  if (chunks.length === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
}

test('STEP-020 (A4, P2-12, P2-15, P3-15): every advertised CLI alias dispatches to its canonical command, eggy org + billing cancel + team members + --broker-url/--dedupe-builds work end-to-end', async () => {
  // 1. Every single alias across all 40 catalog commands executes its canonical command (--help returns canonical usage!)
  assert.equal(CLI_COMMAND_CATALOG.length, 40)
  assert.ok(CLI_COMMAND_CATALOG.some((c) => c.command === 'org'))

  for (const entry of CLI_COMMAND_CATALOG) {
    for (const alias of entry.aliases) {
      const out: string[] = []
      const code = await runCli([alias, '--help'], {
        stdout: (l) => out.push(l),
        stderr: () => {}
      })
      assert.equal(code, 0, `Alias 'eggy ${alias} --help' must succeed`)
      assert.match(
        out.join('\n'),
        new RegExp(`eggy\\s+${entry.command}\\b`),
        `Alias 'eggy ${alias}' must dispatch to canonical 'eggy ${entry.command}'`
      )
    }
  }

  // `eggy doctor --json` invokes `eggy version --doctor --json`
  const docOut: string[] = []
  const docCode = await runCli(['doctor', '--json'], {
    exec: () => 'v24.0.0',
    stdout: (l) => docOut.push(l),
    stderr: () => {}
  })
  assert.equal(docCode, 0)
  const docJson = JSON.parse(docOut.join('\n')) as { healthy?: boolean }
  assert.equal(docJson.healthy, true)

  // 2. `eggy create --broker-url https://api.eggy.sh --dedupe-builds --dry-run` accepts both flags cleanly
  const createOut: string[] = []
  const sbCreate = mkdtempSync(join(tmpdir(), 'eggy-step020-create-'))
  const ghCreateServer = createServer((req, res) => {
    const url = req.url ?? '/'
    req.resume()
    req.on('end', () => {
      if (url === '/rate_limit' || url === '/status') return sendJson(res, 200, {})
      if (url === '/user') {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'X-OAuth-Scopes': 'repo, read:org, workflow'
        })
        res.end(JSON.stringify({ login: 'mnrendra', id: 1, type: 'User' }))
        return
      }
      if (url.startsWith('/repos/mnrendra/')) return sendJson(res, 404, { message: 'Not Found' })
      return sendJson(res, 200, {})
    })
  })
  await new Promise<void>((r) => ghCreateServer.listen(0, '127.0.0.1', () => r()))
  const ghPort = (ghCreateServer.address() as { port: number }).port
  try {
    const cCode = await runCli(
      [
        'new',
        'demo-alias-repo',
        '--dir',
        join(sbCreate, 'demo-alias-repo'),
        '--broker-url',
        'https://api.eggy.sh',
        '--dedupe-builds',
        '--dry-run',
        '--yes',
        '--json'
      ],
      {
        cwd: sbCreate,
        env: {
          ...process.env,
          GITHUB_API_URL: `http://127.0.0.1:${ghPort}`,
          GITHUB_GRAPHQL_URL: `http://127.0.0.1:${ghPort}/graphql`,
          GITHUB_STATUS_URL: ''
        },
        readGhCliToken: () => TOKEN,
        stdout: (l) => createOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(cCode, 0)
  } finally {
    await new Promise<void>((r) => ghCreateServer.close(() => r()))
    rmSync(sbCreate, { recursive: true, force: true })
  }

  // 3. `eggy billing plans` ($4/mo, $36/yr), `eggy billing cancel` (POST /billing/cancel), `eggy org`, and `eggy team members`
  const tempHome = mkdtempSync(join(tmpdir(), 'eggy-step020-cloud-'))
  let cancelPayload: Record<string, unknown> | null = null
  let membersQueriedTeamId = ''
  const cloudServer = createServer(async (req, res) => {
    const url = req.url ?? '/'
    const method = req.method ?? 'GET'
    const body = await readJsonBody(req)
    if (url === '/billing/cancel' && method === 'POST') {
      cancelPayload = body
      return sendJson(res, 200, { canceled: true, cancelAtPeriodEnd: Boolean(body.atPeriodEnd) })
    }
    if (url === '/platform/hierarchy' && method === 'GET') {
      return sendJson(res, 200, {
        selfHostedOrganization: { slug: 'acme', name: 'Acme Self-Hosted' },
        activeTeamId: 'team_77',
        teams: [{ id: 'team_77', slug: 'acme-eng', name: 'Acme Eng', ownerType: 'organization' }]
      })
    }
    if (url.startsWith('/platform/teams/members?teamId=') && method === 'GET') {
      membersQueriedTeamId = decodeURIComponent(url.split('teamId=')[1] ?? '')
      return sendJson(res, 200, {
        members: [{ userId: 'u_1', username: 'alice', email: 'alice@acme.example', role: 'admin' }]
      })
    }
    return sendJson(res, 404, { error: 'Not Found' })
  })
  await new Promise<void>((r) => cloudServer.listen(0, '127.0.0.1', () => r()))
  const cloudPort = (cloudServer.address() as { port: number }).port
  const cloudOrigin = `http://127.0.0.1:${cloudPort}`

  try {
    saveEggyCloudCredentials(
      {
        platformUrl: cloudOrigin,
        accessToken: `eggy_cli_${'x'.repeat(32)}`,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        plan: 'pro',
        user: { id: 'u_1', username: 'mnrendra', email: 'dev@eggy.example', name: 'Rendra', githubLogin: 'mnrendra' },
        savedAt: new Date().toISOString()
      },
      {},
      tempHome
    )

    const plansOut: string[] = []
    assert.equal(
      await runCli(['plan', 'plans', '--json'], {
        homeDirectory: tempHome,
        stdout: (l) => plansOut.push(l),
        stderr: () => {}
      }),
      0
    )
    assert.match(plansOut.join('\n'), /\$4\/mo \(\$36\/yr\)/)

    const cancelOut: string[] = []
    assert.equal(
      await runCli(['billing', 'cancel', '--json'], {
        homeDirectory: tempHome,
        stdout: (l) => cancelOut.push(l),
        stderr: () => {}
      }),
      0
    )
    assert.deepEqual(cancelPayload, { atPeriodEnd: true })

    const orgOut: string[] = []
    assert.equal(
      await runCli(['orgs', '--json'], {
        homeDirectory: tempHome,
        stdout: (l) => orgOut.push(l),
        stderr: () => {}
      }),
      0
    )
    assert.match(orgOut.join('\n'), /Acme Self-Hosted/)

    const memOut: string[] = []
    assert.equal(
      await runCli(['teams', 'members', '--json'], {
        homeDirectory: tempHome,
        stdout: (l) => memOut.push(l),
        stderr: () => {}
      }),
      0
    )
    assert.equal(membersQueriedTeamId, 'team_77')
    assert.match(memOut.join('\n'), /"username": "alice"/)
  } finally {
    await new Promise<void>((r) => cloudServer.close(() => r()))
    rmSync(tempHome, { recursive: true, force: true })
  }
})

test('STEP-020 (P2-13, S-15, S-17): eggy push ignores Minor/Trivial CodeRabbit threads on APPROVED PR, blocks on Major, uses server updatedAt on Ready, and fails closed if installed CodeRabbit never registers post-Ready', async () => {
  assert.equal(classifyCodeRabbitThreadSeverity('_🔴 Critical_ | SQL injection'), 'critical')
  assert.equal(classifyCodeRabbitThreadSeverity('<picture><img alt="Major" src="x"></picture>'), 'major')
  assert.equal(classifyCodeRabbitThreadSeverity('_🟡 Minor_ | Optional style suggestion'), 'minor')
  assert.equal(classifyCodeRabbitThreadSeverity('_🔵 Trivial_ | Typo in comment'), 'trivial')
  assert.equal(isNonBlockingCodeRabbitThread('coderabbitai[bot]', '_🟡 Minor_ | Optional rename'), true)
  assert.equal(isNonBlockingCodeRabbitThread('coderabbitai[bot]', '_🟠 Major_ | Missing auth check'), false)
  assert.equal(isNonBlockingCodeRabbitThread('human-reviewer', '_🟡 Minor_ | Human thread stays blocking'), false)

  const sb = mkdtempSync(join(tmpdir(), 'eggy-step020-push-'))
  const bare = join(sb, 'remote.git')
  const work = join(sb, 'work')
  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Test Author',
    GIT_AUTHOR_EMAIL: 'author@eggy.example',
    GIT_COMMITTER_NAME: 'Test Author',
    GIT_COMMITTER_EMAIL: 'author@eggy.example',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1'
  }
  const realGitExec = (cmd: string, args: string[], opts?: { cwd?: string; env?: NodeJS.ProcessEnv }) =>
    execFileSync(cmd, args, {
      cwd: opts?.cwd,
      env: opts?.env ?? gitEnv,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    })

  let scenario: 'minor-passes' | 'installed-timeout-fails-closed' = 'minor-passes'
  let prDraft = true
  let mergedSha = ''
  let prHeadSha = ''
  const comments: Array<{ body: string; user: { login: string; type: string } }> = []

  const server = createServer(async (req, res) => {
    const url = req.url ?? '/'
    const method = req.method ?? 'GET'
    const body = await readJsonBody(req)
    if (url === '/rate_limit' || url === '/status') return sendJson(res, 200, {})
    if (url === '/user') {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'X-OAuth-Scopes': 'repo, read:org, workflow'
      })
      res.end(JSON.stringify({ login: 'mnrendra', id: 1, type: 'User' }))
      return
    }
    if (url === '/graphql' && method === 'POST') {
      const q = String(body.query ?? '')
      if (q.includes('markPullRequestReadyForReview')) {
        prDraft = false
        return sendJson(res, 200, {
          data: {
            markPullRequestReadyForReview: {
              pullRequest: { isDraft: false, updatedAt: '2026-12-28T15:00:00Z' }
            }
          }
        })
      }
      if (q.includes('reviewThreads')) {
        return sendJson(res, 200, {
          data: {
            repository: {
              pullRequest: {
                reviewDecision: 'APPROVED',
                reviewThreads: {
                  pageInfo: { hasNextPage: false },
                  nodes:
                    scenario === 'minor-passes'
                      ? [
                          {
                            isResolved: false,
                            isOutdated: false,
                            comments: {
                              nodes: [
                                {
                                  body: '_🟡 Minor_ | Consider extracting constant.',
                                  path: 'src/index.ts',
                                  line: 1,
                                  author: { login: 'coderabbitai' }
                                }
                              ]
                            }
                          },
                          {
                            isResolved: false,
                            isOutdated: false,
                            comments: {
                              nodes: [
                                {
                                  body: '_🔵 Trivial_ | Nitpick doc wording.',
                                  path: 'src/index.ts',
                                  line: 2,
                                  author: { login: 'coderabbitai[bot]' }
                                }
                              ]
                            }
                          }
                        ]
                      : []
                }
              }
            }
          }
        })
      }
      return sendJson(res, 200, { data: {} })
    }
    if (url.includes('/rulesets') || url.includes('/branches/')) {
      return sendJson(res, 200, [{ id: 1, enforcement: 'active', target: 'branch', conditions: { ref_name: { include: ['~DEFAULT_BRANCH', 'refs/heads/dev'] } }, rules: [{ type: 'pull_request' }, { type: 'required_signatures' }] }])
    }
    if (url.startsWith('/repos/mnrendra/push-sev/issues?')) {
      return sendJson(res, 200, [{ number: 1, node_id: 'I_1', title: 'feat: minor thread test', html_url: 'https://github.com/mnrendra/push-sev/issues/1' }])
    }
    if (url.startsWith('/repos/mnrendra/push-sev/pulls?')) {
      if (!prHeadSha) return sendJson(res, 200, [])
      return sendJson(res, 200, [
        {
          number: 10,
          node_id: 'PR_10',
          title: 'feat: minor thread test',
          draft: prDraft,
          state: mergedSha ? 'closed' : 'open',
          merged: Boolean(mergedSha),
          html_url: 'https://github.com/mnrendra/push-sev/pull/10',
          user: { login: 'mnrendra', type: 'User' },
          head: { ref: 'feat/minor-thread-test', sha: prHeadSha, repo: { full_name: 'mnrendra/push-sev', fork: false } },
          base: { ref: 'dev' }
        }
      ])
    }
    if (url === '/repos/mnrendra/push-sev/pulls' && method === 'POST') {
      prHeadSha = String((body as { head?: unknown }).head ? execFileSync('git', ['rev-parse', 'refs/heads/feat/minor-thread-test'], { cwd: bare, env: gitEnv, encoding: 'utf8' }).trim() : '')
      prDraft = true
      return sendJson(res, 201, {
        number: 10,
        node_id: 'PR_10',
        title: 'feat: minor thread test',
        draft: true,
        html_url: 'https://github.com/mnrendra/push-sev/pull/10',
        head: { ref: 'feat/minor-thread-test', sha: prHeadSha },
        base: { ref: 'dev' }
      })
    }
    if (url === '/repos/mnrendra/push-sev/pulls/10' && method === 'GET') {
      return sendJson(res, 200, {
        number: 10,
        node_id: 'PR_10',
        state: mergedSha ? 'closed' : 'open',
        draft: prDraft,
        merged: Boolean(mergedSha),
        merge_commit_sha: mergedSha || null,
        mergeable: true,
        mergeable_state: 'clean'
      })
    }
    if (url.startsWith('/repos/mnrendra/push-sev/issues/10/comments')) {
      if (method === 'POST') {
        comments.push({ body: String(body.body ?? ''), user: { login: 'mnrendra', type: 'User' } })
        return sendJson(res, 201, { id: comments.length })
      }
      return sendJson(res, 200, comments)
    }
    if (url.includes('/check-runs')) {
      // Pre-Ready CodeRabbit skipped check completed BEFORE server updatedAt ('2026-12-28T14:59:55Z' < '2026-12-28T15:00:00Z')
      const runs: Array<Record<string, unknown>> = [
        { id: 1, name: 'validate', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
        { id: 2, name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
        {
          id: 90,
          name: 'CodeRabbit',
          status: 'completed',
          conclusion: 'neutral',
          completed_at: '2026-12-28T14:59:55Z',
          output: { title: 'Review skipped', summary: 'Auto review skipped on draft PR' },
          app: { slug: 'coderabbitai' }
        }
      ]
      if (!prDraft && scenario === 'minor-passes') {
        runs.push({
          id: 91,
          name: 'CodeRabbit',
          status: 'completed',
          conclusion: 'success',
          completed_at: '2026-12-28T15:00:10Z',
          output: { title: 'Review completed', summary: 'Approved with minor suggestions' },
          app: { slug: 'coderabbitai' }
        })
      }
      return sendJson(res, 200, { check_runs: runs })
    }
    if (url.includes('/status')) {
      return sendJson(res, 200, { statuses: [] })
    }
    if (url.startsWith('/repos/mnrendra/push-sev/pulls/10/reviews')) {
      if (!prDraft && scenario === 'minor-passes') {
        return sendJson(res, 200, [
          { state: 'APPROVED', body: 'Approved', commit_id: prHeadSha, user: { login: 'coderabbitai[bot]', type: 'Bot' } }
        ])
      }
      return sendJson(res, 200, [])
    }
    if (url === '/repos/mnrendra/push-sev/pulls/10/merge' && method === 'PUT') {
      mergedSha = prHeadSha
      execFileSync('git', ['update-ref', 'refs/heads/dev', prHeadSha], { cwd: bare, env: gitEnv })
      return sendJson(res, 200, { merged: true, sha: mergedSha })
    }
    if (url.includes('/git/refs/heads/')) {
      return sendJson(res, 204, null)
    }
    return sendJson(res, 200, {})
  })

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const port = (server.address() as { port: number }).port
  const pushEnv: NodeJS.ProcessEnv = {
    ...gitEnv,
    GITHUB_API_URL: `http://127.0.0.1:${port}`,
    GITHUB_GRAPHQL_URL: `http://127.0.0.1:${port}/graphql`,
    GITHUB_STATUS_URL: ''
  }

  try {
    execFileSync('git', ['init', '--bare', '--initial-branch=main', bare], { env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['clone', bare, work], { env: gitEnv, stdio: 'ignore' })
    mkdirSync(join(work, '.github'), { recursive: true })
    mkdirSync(join(work, 'src'), { recursive: true })
    writeFileSync(
      join(work, '.github/eggy.json'),
      JSON.stringify({ mainBranch: 'main', devBranch: 'dev', reviewer: { provider: 'coderabbit' }, tester: { provider: 'none' } }, null, 2),
      'utf8'
    )
    writeFileSync(join(work, 'src/index.ts'), 'export const x = 1\n', 'utf8')
    execFileSync('git', ['add', '.'], { cwd: work, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: work, env: gitEnv })
    execFileSync('git', ['push', 'origin', 'main'], { cwd: work, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['checkout', '-b', 'dev'], { cwd: work, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', 'origin', 'dev'], { cwd: work, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['checkout', '-b', 'feat/minor-thread-test'], { cwd: work, env: gitEnv, stdio: 'ignore' })
    writeFileSync(join(work, 'src/index.ts'), 'export const x = 2\n', 'utf8')
    execFileSync('git', ['add', '.'], { cwd: work, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'feat: minor thread test'], { cwd: work, env: gitEnv })

    // 1. Unresolved Minor + Trivial CodeRabbit threads do NOT block merge when CodeRabbit approves!
    const res1 = await runPushWorkflow({
      cwd: work,
      repo: 'mnrendra/push-sev',
      env: pushEnv,
      exec: realGitExec,
      readGhCliToken: () => TOKEN,
      pollIntervalMs: 25,
      waitTimeoutMs: 5_000,
      skipVerify: true
    })
    assert.equal(res1.status, 'merged')

    // 2. S-17: If CodeRabbit App WAS seen during Draft (`id: 90`), but post-Ready review never registers within grace polls, fail closed!
    scenario = 'installed-timeout-fails-closed'
    mergedSha = ''
    prHeadSha = ''
    prDraft = true
    comments.length = 0
    execFileSync('git', ['checkout', '-b', 'feat/minor-thread-test'], { cwd: work, env: gitEnv, stdio: 'ignore' })
    writeFileSync(join(work, 'src/index.ts'), 'export const x = 3\n', 'utf8')
    execFileSync('git', ['add', '.'], { cwd: work, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'feat: minor thread test'], { cwd: work, env: gitEnv })

    await assert.rejects(
      () =>
        runPushWorkflow({
          cwd: work,
          repo: 'mnrendra/push-sev',
          env: pushEnv,
          exec: realGitExec,
          readGhCliToken: () => TOKEN,
          pollIntervalMs: 25,
          waitTimeoutMs: 5_000,
          skipVerify: true
        }),
      (err: unknown) =>
        err instanceof CliError && /Refusing to merge unreviewed/.test(err.message)
    )
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(sb, { recursive: true, force: true })
  }
})

test('STEP-020 (P2-10, C-16): deps worktree env strips secrets, Coolify hides tunnel token from argv & cleans up failed newly provisioned VM, and daemon runs async + win32 PID check', async () => {
  // 1. Deps isolated worktree env strips all credentials
  const scrubbed = buildIsolatedWorktreeVerifyEnv({
    PATH: '/usr/bin:/bin',
    HOME: '/tmp/home',
    GH_TOKEN: 'ghp_secret',
    GITHUB_TOKEN: 'ghs_secret',
    EGGY_TOKEN: 'eggy_secret',
    NPM_TOKEN: 'npm_secret',
    VERCEL_TOKEN: 'vercel_secret',
    STRIPE_SECRET_KEY: 'sk_live_secret',
    AWS_SECRET_ACCESS_KEY: 'aws_secret'
  })
  assert.equal(scrubbed.PATH, '/usr/bin:/bin')
  assert.equal(scrubbed.GH_TOKEN, undefined)
  assert.equal(scrubbed.GITHUB_TOKEN, undefined)
  assert.equal(scrubbed.EGGY_TOKEN, undefined)
  assert.equal(scrubbed.NPM_TOKEN, undefined)
  assert.equal(scrubbed.VERCEL_TOKEN, undefined)
  assert.equal(scrubbed.STRIPE_SECRET_KEY, undefined)
  assert.equal(scrubbed.AWS_SECRET_ACCESS_KEY, undefined)

  // 2. Coolify bootstrap script never passes Cloudflare tunnel token on argv and verifies install.sh before running
  const script = buildCoolifyServerBootstrapScript({
    networkSecurity: 'tailscale',
    ingress: 'cloudflare-tunnel',
    sshPort: 22,
    cloudflareTunnelToken: 'eyJhIjoiY2YtdHVubmVsLXNlY3JldCJ9'
  })
  assert.doesNotMatch(script, /cloudflared\s+service\s+install/)
  assert.match(script, /EnvironmentFile=\/etc\/cloudflared\/tunnel\.env/)
  assert.doesNotMatch(script, /curl[^\n]*install\.sh\s*\|\s*bash/)
  assert.match(script, /COOLIFY_INSTALL_TMP=\$\(mktemp\)/)

  // 3. Newly provisioned DigitalOcean Droplet is automatically destroyed via DELETE if initial SSH preflight fails
  const sbCoolify = mkdtempSync(join(tmpdir(), 'eggy-step020-coolify-'))
  let deletedDropletId = ''
  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const m = (init?.method ?? 'GET').toUpperCase()
    if (u === 'https://api.digitalocean.com/v2/account/keys' && m === 'POST') {
      return new Response(JSON.stringify({ ssh_key: { id: 12 } }), { status: 201 })
    }
    if (u === 'https://api.digitalocean.com/v2/droplets' && m === 'POST') {
      return new Response(
        JSON.stringify({
          droplet: { id: 987654, networks: { v4: [{ type: 'public', ip_address: '203.0.113.77' }] } }
        }),
        { status: 202 }
      )
    }
    if (u === 'https://api.digitalocean.com/v2/droplets/987654' && m === 'DELETE') {
      deletedDropletId = '987654'
      return new Response(null, { status: 204 })
    }
    return new Response('{}', { status: 200 })
  }) as typeof fetch

  try {
    await assert.rejects(
      () =>
        runCoolifyWorkflow({
          cwd: sbCoolify,
          homeDirectory: sbCoolify,
          sshDir: join(sbCoolify, '.ssh'),
          cloudProvider: 'digitalocean',
          provisionVm: true,
          yes: true,
          sshBootMaxRetries: 1,
          sshBootRetryDelayMs: 0,
          env: { DIGITALOCEAN_ACCESS_TOKEN: 'dop_v1_mocktoken123456' },
          fetchImpl: mockFetch,
          exec: (bin) => {
            if (bin === 'ssh-keygen') {
              mkdirSync(join(sbCoolify, '.ssh'), { recursive: true })
              writeFileSync(join(sbCoolify, '.ssh/id_ed25519_eggy_coolify'), 'PRIVATE', { mode: 0o600 })
              writeFileSync(
                join(sbCoolify, '.ssh/id_ed25519_eggy_coolify.pub'),
                'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEggy test@eggy\n'
              )
              return ''
            }
            if (bin === 'ssh') {
              throw new Error('Permission denied (publickey).')
            }
            return ''
          }
        }),
      CliError
    )
    assert.equal(deletedDropletId, '987654', 'Failed SSH bootstrap must auto-delete newly created Droplet')
  } finally {
    rmSync(sbCoolify, { recursive: true, force: true })
  }

  // 4. Daemon async workspace refresh + Windows PID verification
  assert.equal(
    isLikelyEggyDaemonProcess(
      42424,
      (bin, args) => {
        assert.equal(bin, 'powershell.exe')
        assert.ok(args.some((a) => a.includes('42424')))
        return '"C:\\Program Files\\nodejs\\node.exe" C:\\eggy\\dist\\cli.js daemon run'
      },
      {},
      'win32'
    ),
    true
  )

  const sbDaemon = mkdtempSync(join(tmpdir(), 'eggy-step020-daemon-'))
  execFileSync('git', ['init', sbDaemon], { stdio: 'ignore' })
  const handle = await startInProcessDaemonServer({ homeDirectory: sbDaemon })
  try {
    const regRes = await fetch(`http://127.0.0.1:${handle.port}/v1/workspaces/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${handle.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ path: sbDaemon })
    })
    assert.equal(regRes.status, 200)
    const wsRes = await fetch(`http://127.0.0.1:${handle.port}/v1/workspaces`, {
      headers: { Authorization: `Bearer ${handle.token}` }
    })
    assert.equal(wsRes.status, 200)
    const wsJson = (await wsRes.json()) as { workspaces: Array<{ path: string }> }
    assert.equal(wsJson.workspaces.length, 1)
  } finally {
    await handle.close()
    rmSync(sbDaemon, { recursive: true, force: true })
  }
})
