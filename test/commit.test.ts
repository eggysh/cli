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
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import {
  buildCommitDescriptionFromStagedEntries,
  formatConventionalCommitHeader,
  normalizeExplicitCommitTitleInput,
  parseConventionalCommitHeader,
  renderPreCommitHook,
  resolveAutoCommitTitleAndDescription,
  runCli,
  scrubDiffForAiPrompt,
  shouldIncludeTaskScopeForStagedFiles,
  type ExecRunner
} from '../src/index.js'
import { isRepositoryTrustedLocally } from '../src/git.js'
import {
  assertSafeStagedFilesBeforeCommit,
  formatDiagnosticExecError
} from '../src/commands/commit.js'

const TOKEN = 'gho_0123456789abcdefghijABCDEFGHIJ'

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
): void {
  const payload = body === null ? '' : JSON.stringify(body)
  res.writeHead(status, {
    ...(body === null ? {} : { 'Content-Type': 'application/json' }),
    ...headers
  })
  res.end(payload)
}

function advanceBareBranch(options: {
  bareRepoPath: string
  branch: string
  filePath: string
  content: string
  message: string
}): string {
  const work = mkdtempSync(join(tmpdir(), 'eggy-commit-advance-'))
  try {
    execFileSync('git', ['clone', options.bareRepoPath, work], { stdio: 'ignore' })
    execFileSync('git', ['checkout', options.branch], { cwd: work, stdio: 'ignore' })
    mkdirSync(dirname(join(work, options.filePath)), { recursive: true })
    writeFileSync(join(work, options.filePath), options.content, 'utf8')
    execFileSync('git', ['add', '-A'], { cwd: work })
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Upstream Dev',
        '-c',
        'user.email=upstream@eggy.example',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-m',
        options.message
      ],
      { cwd: work }
    )
    execFileSync('git', ['push', 'origin', options.branch], { cwd: work, stdio: 'ignore' })
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: work, encoding: 'utf8' }).trim()
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

test('commit convention helpers: scope relevance detection, diff description builder, and AI/deterministic resolution', async () => {
  const parsed = parseConventionalCommitHeader('feat(auth)!: enforce webauthn attestation')
  assert.deepEqual(parsed, {
    type: 'feat',
    scope: 'auth',
    breaking: true,
    summary: 'enforce webauthn attestation'
  })

  const formatted = formatConventionalCommitHeader({
    type: 'feat',
    scope: 'auth',
    breaking: false,
    summary: 'implement passkey session rotation.'
  })
  assert.equal(formatted, 'feat(auth): implement passkey session rotation')

  // Task scope relevance checks
  assert.equal(
    shouldIncludeTaskScopeForStagedFiles('auth', ['src/auth/passkey.ts', 'test/auth.test.ts']),
    true
  )
  assert.equal(
    shouldIncludeTaskScopeForStagedFiles('auth', ['src/index.ts', 'package.json']),
    true,
    'Generic top-level container files should preserve task scope'
  )
  assert.equal(
    shouldIncludeTaskScopeForStagedFiles('auth', [
      'src/billing/invoice.ts',
      'apps/web/components/billing/plan-card.tsx'
    ]),
    false,
    'Changes strictly in unrelated domain directories should omit task scope'
  )
  assert.equal(
    shouldIncludeTaskScopeForStagedFiles('billing', ['docs/cli.md', 'AGENTS.md']),
    false,
    'Governance/docs-only commits on a product-scoped task should omit unrelated scope'
  )
  assert.equal(
    shouldIncludeTaskScopeForStagedFiles('docs', ['docs/cli.md', 'AGENTS.md']),
    true,
    'Docs-scoped task keeps (docs) scope on documentation files'
  )

  const desc = buildCommitDescriptionFromStagedEntries({
    entries: [
      { status: 'A', path: 'src/commands/commit.ts', additions: 420, deletions: 0 },
      { status: 'M', path: 'src/commands/push.ts', additions: 38, deletions: 310 }
    ]
  })
  assert.match(desc, /Update src\/commands across 2 files \(1 added, 1 updated; \+458\/-310 lines\):/)
  assert.match(desc, /- Added src\/commands\/commit\.ts \(\+420\/-0\)/)
  assert.match(desc, /- Updated src\/commands\/push\.ts \(\+38\/-310\)/)

  // Optional --ai mode with mocked fetch + fallback verification
  const aiResolved = await resolveAutoCommitTitleAndDescription({
    currentBranch: 'feat/auth/add-passkey',
    branchBaseType: 'feat',
    branchBreaking: false,
    configuredEggyTitle: 'feat(auth): add passkey',
    configuredEggyScope: 'auth',
    ai: true,
    entries: [{ status: 'M', path: 'src/auth/passkey.ts', additions: 25, deletions: 3 }],
    diffSnippet: '+export function verifyPasskey() { return true }',
    allowedTypes: ['feat', 'fix', 'chore'],
    env: { GEMINI_API_KEY: 'test-gemini-key' },
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      summary: 'verify webauthn passkey assertion',
                      description: 'Add WebAuthn assertion verifier in auth module.'
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as unknown as typeof fetch
  })
  assert.equal(aiResolved.commitTitle, 'feat(auth): verify webauthn passkey assertion')
  assert.equal(aiResolved.commitDescription, 'Add WebAuthn assertion verifier in auth module.')

  const fallbackWarnings: string[] = []
  const fallbackResolved = await resolveAutoCommitTitleAndDescription({
    currentBranch: 'feat/init-feat',
    branchBaseType: 'feat',
    branchBreaking: false,
    configuredEggyTitle: '',
    configuredEggyScope: '',
    ai: true,
    entries: [{ status: 'A', path: 'src/feature.ts', additions: 10, deletions: 0 }],
    allowedTypes: ['feat', 'fix', 'chore'],
    env: {},
    warnings: fallbackWarnings
  })
  assert.equal(fallbackResolved.commitTitle, 'feat: init feat')
  assert.match(fallbackResolved.commitDescription, /- Added src\/feature\.ts \(\+10\/-0\)/)
  assert.equal(fallbackWarnings.length, 1)
})

test('eggy commit E2E: remote base sync, scope-aware messages, conflict conclusion, security/JSON guards, zero remote push, & seamless handoff to eggy push', async () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-commit-e2e-'))
  const bareRemote = join(sandbox, 'remote.git')
  const localRepo = join(sandbox, 'work')
  const outsideSecret = join(sandbox, 'outside-secret.pem')
  writeFileSync(outsideSecret, 'OUTSIDE_SECRET\n', 'utf8')
  mkdirSync(bareRemote, { recursive: true })

  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(sandbox, 'gitconfig'),
    GIT_TERMINAL_PROMPT: '0'
  }
  delete gitEnv.GH_TOKEN
  delete gitEnv.GITHUB_TOKEN
  writeFileSync(
    join(sandbox, 'gitconfig'),
    '[user]\n\tname = Rendra\n\temail = maintainer@example.com\n[commit]\n\tgpgsign = false\n',
    'utf8'
  )

  const realGitExec: ExecRunner = (cmd, args, opts) => {
    if (cmd === 'gh' && args[0] === '--version') return 'gh version 2.65.0'
    return execFileSync(cmd, args, {
      cwd: opts?.cwd,
      env: opts?.env ?? gitEnv,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    })
  }

  execFileSync('git', ['init', '--bare', '--initial-branch=main', bareRemote], { env: gitEnv })
  execFileSync('git', ['clone', bareRemote, localRepo], { env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'main'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  mkdirSync(join(localRepo, '.github'), { recursive: true })
  writeFileSync(
    join(localRepo, '.github/eggy.json'),
    JSON.stringify({
      mainBranch: 'main',
      devBranch: 'dev',
      accountType: 'personal',
      gitopsMode: 'app'
    }),
    'utf8'
  )
  writeFileSync(join(localRepo, 'SHARED.md'), 'line 1: initial\n', 'utf8')
  execFileSync('git', ['add', '-A'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', 'origin', 'main'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['push', 'origin', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })

  try {
    // 1. Rejects `eggy commit` directly on protected branch `dev`
    writeFileSync(join(localRepo, 'bad.ts'), 'export const x = 1\n', 'utf8')
    const protErr: string[] = []
    assert.equal(
      await runCli(['commit'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: () => {},
        stderr: (l) => protErr.push(l)
      }),
      1
    )
    assert.match(
      protErr.join('\n'),
      /Refusing to run 'eggy commit' directly on protected branch 'dev'/
    )
    rmSync(join(localRepo, 'bad.ts'), { force: true })

    // 2. Check out unscoped task branch `feat/init-feat`, advance `origin/dev` upstream, and run `eggy commit --check --json`
    execFileSync('git', ['checkout', '-b', 'feat/init-feat'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'dev',
      filePath: 'UPSTREAM.md',
      content: 'Synced from remote base branch!\n',
      message: 'feat: upstream dev update'
    })
    mkdirSync(join(localRepo, 'src'), { recursive: true })
    mkdirSync(join(localRepo, 'test'), { recursive: true })
    writeFileSync(
      join(localRepo, 'src/math.mjs'),
      'export function add(a, b) { return a + b }\n',
      'utf8'
    )
    writeFileSync(
      join(localRepo, 'test/math.test.mjs'),
      'import assert from "node:assert/strict"; import { test } from "node:test"; import { add } from "../src/math.mjs"; test("add", () => { assert.equal(add(2, 3), 5); });\n',
      'utf8'
    )

    const c1Out: string[] = []
    const c1Err: string[] = []
    assert.equal(
      await runCli(['commit', '--check', '--json'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: (l) => c1Out.push(l),
        stderr: (l) => c1Err.push(l)
      }),
      0,
      c1Err.join('\n')
    )
    const c1Res = JSON.parse(c1Out.join('\n')) as {
      status: string
      commitCreated: boolean
      commitTitle: string
      commitDescription: string
      baseSyncSource: string
      baseSynced: boolean
      behindBase: number
      aheadOfBase: number
    }
    assert.equal(c1Res.status, 'committed')
    assert.equal(c1Res.commitCreated, true)
    assert.equal(c1Res.commitTitle, 'feat: init feat')
    assert.equal(c1Res.baseSyncSource, 'remote')
    assert.equal(c1Res.baseSynced, true)
    assert.equal(c1Res.behindBase, 0)
    assert.equal(c1Res.aheadOfBase, 1)
    assert.match(c1Res.commitDescription, /- Added src\/math\.mjs/)
    assert.match(c1Res.commitDescription, /- Added test\/math\.test\.mjs/)

    // Verify commit body in real Git log AND verify zero push occurred on `bareRemote`!
    const gitBody1 = execFileSync('git', ['log', '-1', '--format=%B'], {
      cwd: localRepo,
      env: gitEnv,
      encoding: 'utf8'
    })
    assert.match(gitBody1, /^feat: init feat\n\nUpdate src, test across 2 files/)
    const remoteBranchesAfterCommit = execFileSync(
      'git',
      ['for-each-ref', '--format=%(refname:short)', 'refs/heads'],
      { cwd: bareRemote, env: gitEnv, encoding: 'utf8' }
    )
    assert.ok(
      !remoteBranchesAfterCommit.includes('feat/init-feat'),
      'eggy commit must NEVER push to remote origin!'
    )

    // 3. Uncommitted malformed JSON syntax guard fails closed before staging/committing
    writeFileSync(join(localRepo, 'config.json'), '{ "broken": true, }\n', 'utf8')
    const jsonErr: string[] = []
    assert.equal(
      await runCli(['commit'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: () => {},
        stderr: (l) => jsonErr.push(l)
      }),
      1
    )
    assert.match(jsonErr.join('\n'), /Uncommitted JSON syntax check failed in 'config\.json'/)
    rmSync(join(localRepo, 'config.json'), { force: true })

    // 4. Secret & symlink exfiltration guard fails closed in `eggy commit`
    symlinkSync(outsideSecret, join(localRepo, 'escaped.pem'))
    const symErr: string[] = []
    assert.equal(
      await runCli(['commit'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: () => {},
        stderr: (l) => symErr.push(l)
      }),
      1
    )
    assert.match(symErr.join('\n'), /sensitive credential\/private-key|escapes repository root/)
    rmSync(join(localRepo, 'escaped.pem'), { force: true })

    // 5. Scope-aware task branch: `feat/auth/oauth-flow` keeps `(auth)` on auth files and omits `(auth)` on unrelated `src/billing/*` files while keeping `eggyTitle` intact!
    execFileSync('git', ['checkout', '-b', 'feat/auth/oauth-flow', 'dev'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    execFileSync('git', ['config', 'branch.feat/auth/oauth-flow.eggyTitle', 'feat(auth): oauth flow'], {
      cwd: localRepo,
      env: gitEnv
    })
    execFileSync('git', ['config', 'branch.feat/auth/oauth-flow.eggyScope', 'auth'], {
      cwd: localRepo,
      env: gitEnv
    })

    mkdirSync(join(localRepo, 'src/auth'), { recursive: true })
    writeFileSync(join(localRepo, 'src/auth/pkce.ts'), 'export const pkce = true\n', 'utf8')
    const scopedOut: string[] = []
    assert.equal(
      await runCli(['commit', '--json'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: (l) => scopedOut.push(l),
        stderr: () => {}
      }),
      0
    )
    const scopedRes = JSON.parse(scopedOut.join('\n')) as {
      commitTitle: string
      effectiveScope: string | null
      scopeOmittedAsUnrelated: boolean
    }
    assert.equal(scopedRes.commitTitle, 'feat(auth): oauth flow')
    assert.equal(scopedRes.effectiveScope, 'auth')
    assert.equal(scopedRes.scopeOmittedAsUnrelated, false)

    // Unrelated domain edit (`src/billing/plan.ts`) on `feat/auth/oauth-flow` -> omits `(auth)` automatically!
    mkdirSync(join(localRepo, 'src/billing'), { recursive: true })
    writeFileSync(join(localRepo, 'src/billing/plan.ts'), 'export const plan = "pro"\n', 'utf8')
    const unrelatedOut: string[] = []
    assert.equal(
      await runCli(['commit', '--json'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: (l) => unrelatedOut.push(l),
        stderr: () => {}
      }),
      0
    )
    const unrelatedRes = JSON.parse(unrelatedOut.join('\n')) as {
      commitTitle: string
      canonicalTaskTitle: string
      effectiveScope: string | null
      scopeOmittedAsUnrelated: boolean
    }
    assert.equal(unrelatedRes.commitTitle, 'feat: oauth flow')
    assert.equal(unrelatedRes.effectiveScope, null)
    assert.equal(unrelatedRes.scopeOmittedAsUnrelated, true)
    assert.equal(unrelatedRes.canonicalTaskTitle, 'feat(auth): oauth flow')
    assert.equal(
      execFileSync('git', ['config', '--get', 'branch.feat/auth/oauth-flow.eggyTitle'], {
        cwd: localRepo,
        env: gitEnv,
        encoding: 'utf8'
      }).trim(),
      'feat(auth): oauth flow',
      'Task eggyTitle must remain intact for PR/Issue squash merge'
    )

    // 6. Conflict fail-closed + conflict-resolution conclusion via `eggy commit`:
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'dev',
      filePath: 'SHARED.md',
      content: 'line 1: upstream change on dev\n',
      message: 'feat: upstream conflicting edit'
    })
    writeFileSync(join(localRepo, 'SHARED.md'), 'line 1: local topic branch change\n', 'utf8')
    const conflictErr: string[] = []
    assert.equal(
      await runCli(['commit'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: () => {},
        stderr: (l) => conflictErr.push(l)
      }),
      1
    )
    assert.match(conflictErr.join('\n'), /Unresolved Git merge conflicts detected.*SHARED\.md/)

    // Semantically resolve conflict markers in SHARED.md, then re-run `eggy commit` to conclude merge!
    writeFileSync(
      join(localRepo, 'SHARED.md'),
      'line 1: upstream change on dev + local topic branch change\n',
      'utf8'
    )
    const concludeOut: string[] = []
    const concludeErr: string[] = []
    assert.equal(
      await runCli(['commit', '--json'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: (l) => concludeOut.push(l),
        stderr: (l) => concludeErr.push(l)
      }),
      0,
      concludeErr.join('\n')
    )
    const concludeRes = JSON.parse(concludeOut.join('\n')) as {
      commitCreated: boolean
      behindBase: number
    }
    assert.equal(concludeRes.commitCreated, true)
    assert.equal(concludeRes.behindBase, 0)

    // 7. Seamless handoff to `eggy push --draft-only`: working tree is already clean from `eggy commit`, so `eggy push` pushes & opens Draft PR `feat(auth): oauth flow` without creating an extra commit!
    let createdPrTitle = ''
    const server = createServer((req, res) => {
      const url = req.url || '/'
      const method = (req.method || 'GET').toUpperCase()
      if (url === '/rate_limit' || url === '/status') return sendJson(res, 200, {})
      if (url === '/user') {
        return sendJson(
          res,
          200,
          { id: 1, login: 'mnrendra', name: 'Rendra', email: 'maintainer@example.com', type: 'User' },
          { 'x-oauth-scopes': 'repo, read:org, workflow' }
        )
      }
      if (url.startsWith('/repos/mnrendra/commit-demo/pulls?')) {
        return sendJson(res, 200, [])
      }
      if (url.startsWith('/repos/mnrendra/commit-demo/issues?')) {
        return sendJson(res, 200, [
          {
            number: 12,
            node_id: 'I_12',
            title: 'feat(auth): oauth flow',
            state: 'open',
            html_url: 'https://github.com/mnrendra/commit-demo/issues/12'
          }
        ])
      }
      if (url === '/repos/mnrendra/commit-demo/pulls' && method === 'POST') {
        const chunks: Buffer[] = []
        req.on('data', (c) => chunks.push(Buffer.from(c)))
        req.on('end', () => {
          const parsedBody = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { title: string }
          createdPrTitle = parsedBody.title
          sendJson(res, 201, {
            number: 21,
            node_id: 'PR_21',
            title: createdPrTitle,
            draft: true,
            html_url: 'https://github.com/mnrendra/commit-demo/pull/21'
          })
        })
        return
      }
      if (url.endsWith('/assignees')) return sendJson(res, 201, {})
      return sendJson(res, 200, {})
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    try {
      const pushOut: string[] = []
      const pushErr: string[] = []
      assert.equal(
        await runCli(['push', '--repo', 'mnrendra/commit-demo', '--draft-only', '--json'], {
          cwd: localRepo,
          env: {
            ...gitEnv,
            GITHUB_API_URL: origin,
            GITHUB_GRAPHQL_URL: `${origin}/graphql`,
            GITHUB_STATUS_URL: `${origin}/status`
          },
          exec: realGitExec,
          readGhCliToken: () => TOKEN,
          stdout: (l) => pushOut.push(l),
          stderr: (l) => pushErr.push(l)
        }),
        0,
        pushErr.join('\n')
      )
      const pushRes = JSON.parse(pushOut.join('\n')) as {
        status: string
        commitCreated: boolean
        pullRequest: { title: string }
      }
      assert.equal(pushRes.status, 'draft-opened')
      assert.equal(pushRes.commitCreated, false)
      assert.equal(pushRes.pullRequest.title, 'feat(auth): oauth flow')
      assert.equal(createdPrTitle, 'feat(auth): oauth flow')
    } finally {
      await new Promise<void>((r) => server.close(() => r()))
    }
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('security, best-practices, & 4-persona zero-complaint guarantees: quoted-path -z scan, >1 MiB fail-closed scan, untrusted --check RCE block, global AI scrub + failover, gitlink guard, hook dedup, --staged autostash, --tracked, path targets, forgiving -m, multi-commit subjects, idempotency, & linked Issue rename', async () => {
  // A. Global multi-secret, BiDi, Bearer, & DB URI scrubbing for `--ai` prompts (including deleted `-` & context lines)
  const fakeGh1 = `ghp_${'A'.repeat(38)}`
  const fakeOpenAi = `sk-proj-${'B'.repeat(28)}`
  const fakeAnthropic = `sk-ant-${'C'.repeat(28)}`
  const dirtyDiff = [
    `-const oldGh = "${fakeGh1}"`,
    `-const oldOpenAi = "${fakeOpenAi}"`,
    ` const ctxAnthropic = "${fakeAnthropic}"`,
    ' const authHdr = "Authorization: Bearer super-secret-jwt-token"',
    ' const dbUrl = "postgres://admin:ProdPass987654@db.acme.io:5432/app"',
    '+const bidi = "safe\u202Eevil\u2066text"'
  ].join('\n')
  const scrubbed = scrubDiffForAiPrompt(dirtyDiff)
  assert.ok(!scrubbed.includes(fakeGh1), 'First secret must be scrubbed')
  assert.ok(!scrubbed.includes(fakeOpenAi), 'Second secret must ALSO be scrubbed (/g)')
  assert.ok(!scrubbed.includes(fakeAnthropic), 'Third secret on context line must ALSO be scrubbed (/g)')
  assert.ok(!scrubbed.includes('super-secret-jwt-token'), 'Bearer header must be scrubbed')
  assert.ok(!scrubbed.includes('ProdPass987654'), 'Live DB password must be scrubbed')
  assert.ok(!/[\u202A-\u202E\u2066-\u2069]/.test(scrubbed), 'All BiDi characters must be scrubbed')

  // B. Forgiving beginner `-m` normalization + strict branch-prefix check when requested
  assert.equal(
    normalizeExplicitCommitTitleInput('Tambah fitur profil.', 'feat'),
    'feat: tambah fitur profil'
  )
  assert.equal(
    normalizeExplicitCommitTitleInput('Add OAuth2 callback!', 'feat', undefined, {
      defaultScope: 'auth'
    }),
    'feat(auth): add OAuth2 callback'
  )
  assert.equal(
    normalizeExplicitCommitTitleInput('FEAT: Add OAuth2 callback!', 'feat'),
    'feat: add OAuth2 callback'
  )
  assert.equal(
    normalizeExplicitCommitTitleInput('feature: add passkey login', 'feat'),
    'feat: add passkey login'
  )
  assert.throws(
    () =>
      normalizeExplicitCommitTitleInput('test: wrong type for task title', 'feat', undefined, {
        enforceBranchPrefixMatch: true
      }),
    /must match current branch prefix 'feat\/'/
  )

  // C. Multi-provider AI failover (Gemini 429 -> OpenAI 200 with EGGY_AI_MODEL override)
  const calledUrls: string[] = []
  let requestedOpenAiModel = ''
  const failoverAi = await resolveAutoCommitTitleAndDescription({
    currentBranch: 'feat/session-guard',
    branchBaseType: 'feat',
    branchBreaking: false,
    configuredEggyTitle: '',
    configuredEggyScope: '',
    ai: true,
    entries: [{ status: 'M', path: 'src/session.ts', additions: 12, deletions: 2 }],
    diffSnippet: '+export const ttl = 3600',
    allowedTypes: ['feat', 'fix', 'chore'],
    env: {
      GEMINI_API_KEY: 'gem-rate-limited',
      OPENAI_API_KEY: 'oa-backup-key',
      EGGY_AI_MODEL: 'gpt-4.1-mini'
    },
    fetchImpl: (async (url: string | URL, init?: RequestInit) => {
      const u = String(url)
      calledUrls.push(u)
      if (new URL(u).hostname === 'generativelanguage.googleapis.com') {
        return new Response('rate limit', { status: 429 })
      }
      const parsedReq = JSON.parse(String(init?.body ?? '{}')) as { model?: string }
      requestedOpenAiModel = parsedReq.model ?? ''
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: 'harden session ttl rotation',
                  description: 'Enforce bounded 1-hour session TTL rotation.'
                })
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }) as unknown as typeof fetch
  })
  assert.equal(calledUrls.length, 2, 'Should fail over from Gemini 429 to OpenAI')
  assert.equal(requestedOpenAiModel, 'gpt-4.1-mini')
  assert.equal(failoverAi.commitTitle, 'feat: harden session ttl rotation')

  // D. Real-Git E2E verification across all security boundaries & UX personas
  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-commit-hardening-'))
  const bareRemote = join(sandbox, 'remote.git')
  const localRepo = join(sandbox, 'work')
  const untrustedRepo = join(sandbox, 'untrusted-clone')
  const counterFile = join(sandbox, 'verifier-counter.log')
  mkdirSync(bareRemote, { recursive: true })

  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(sandbox, 'gitconfig'),
    GIT_TERMINAL_PROMPT: '0',
    XDG_CONFIG_HOME: join(sandbox, 'xdg')
  }
  delete gitEnv.GH_TOKEN
  delete gitEnv.GITHUB_TOKEN
  writeFileSync(
    join(sandbox, 'gitconfig'),
    '[user]\n\tname = Rendra\n\temail = maintainer@example.com\n[commit]\n\tgpgsign = false\n',
    'utf8'
  )

  const realGitExec: ExecRunner = (cmd, args, opts) => {
    if (cmd === 'gh' && args[0] === '--version') return 'gh version 2.65.0'
    return execFileSync(cmd, args, {
      cwd: opts?.cwd,
      env: opts?.env ?? gitEnv,
      encoding: 'utf8',
      maxBuffer: opts?.maxBuffer ?? 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe']
    })
  }

  execFileSync('git', ['init', '--bare', '--initial-branch=main', bareRemote], { env: gitEnv })
  execFileSync('git', ['clone', bareRemote, localRepo], { env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'main'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  mkdirSync(join(localRepo, '.github'), { recursive: true })
  mkdirSync(join(localRepo, '.githooks'), { recursive: true })
  mkdirSync(join(localRepo, 'scripts'), { recursive: true })
  writeFileSync(
    join(localRepo, '.github/eggy.json'),
    JSON.stringify({ mainBranch: 'main', devBranch: 'dev', accountType: 'personal', gitopsMode: 'app' }),
    'utf8'
  )
  writeFileSync(
    join(localRepo, '.githooks/pre-commit'),
    renderPreCommitHook(['main', 'dev', 'hotfix', 'release']),
    { encoding: 'utf8', mode: 0o755 }
  )
  writeFileSync(
    join(localRepo, 'scripts/verify-production-readiness.mjs'),
    `import { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(counterFile)}, 'ran\\n', 'utf8');\n`,
    'utf8'
  )
  writeFileSync(join(localRepo, 'README.md'), '# Hardened Repo\n', 'utf8')
  execFileSync('git', ['add', '-A'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', 'origin', 'main'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['push', 'origin', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['config', 'eggy.hooksTrusted', 'true'], { cwd: localRepo, env: gitEnv })

  try {
    // 1. Dirty protected branch `dev` gives 1-command `eggy task feat "<short-task-title>" --carry` rescue hint!
    writeFileSync(join(localRepo, 'accidental-on-dev.ts'), 'export const wip = true\n', 'utf8')
    const devErr: string[] = []
    assert.equal(
      await runCli(['commit'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: () => {},
        stderr: (l) => devErr.push(l)
      }),
      1
    )
    assert.match(devErr.join('\n'), /eggy task feat "<short-task-title>" --carry/)
    rmSync(join(localRepo, 'accidental-on-dev.ts'), { force: true })

    // Switch to task branch `feat/user-auth`
    execFileSync('git', ['checkout', '-b', 'feat/user-auth'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })

    // 2. Quoted filename with spaces/Unicode/parentheses (`my secret .env` & `server (1).pem`) CANNOT bypass `-z` scanner!
    mkdirSync(join(localRepo, 'rahasia klien'), { recursive: true })
    writeFileSync(join(localRepo, 'rahasia klien/my .env'), 'DB_PASS=123\n', 'utf8')
    writeFileSync(join(localRepo, 'server (1).pem'), 'KEY_DATA\n', 'utf8')
    writeFileSync(join(localRepo, 'safe-pre.ts'), 'export const ok = 1\n', 'utf8')
    execFileSync('git', ['add', 'safe-pre.ts', 'server (1).pem'], { cwd: localRepo, env: gitEnv })

    const quoteErr: string[] = []
    assert.equal(
      await runCli(['commit'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: () => {},
        stderr: (l) => quoteErr.push(l)
      }),
      1
    )
    assert.match(quoteErr.join('\n'), /rahasia klien\/my \.env/)
    assert.match(quoteErr.join('\n'), /server \(1\)\.pem/)
    const stillStagedAfterReset = execFileSync('git', ['diff', '--cached', '--name-only'], {
      cwd: localRepo,
      env: gitEnv,
      encoding: 'utf8'
    })
    assert.ok(
      !stillStagedAfterReset.includes('server (1).pem'),
      'Filename with parentheses must be unstaged cleanly'
    )
    assert.ok(
      stillStagedAfterReset.includes('safe-pre.ts'),
      'Safe pre-staged file must remain staged'
    )
    execFileSync('git', ['reset'], { cwd: localRepo, env: gitEnv })
    rmSync(join(localRepo, 'rahasia klien'), { recursive: true, force: true })
    rmSync(join(localRepo, 'server (1).pem'), { force: true })
    rmSync(join(localRepo, 'safe-pre.ts'), { force: true })

    // 3. >1.2 MiB diff + modern OpenAI secret (`sk-proj-...`) fails closed (never bypassed by maxBuffer)!
    writeFileSync(join(localRepo, 'big-safe.txt'), `${'safe-line-0123456789\n'.repeat(65_000)}`, 'utf8')
    writeFileSync(
      join(localRepo, 'leak.ts'),
      `export const k = "sk-proj-${'Z'.repeat(32)}"\n`,
      'utf8'
    )
    const bigErr: string[] = []
    assert.equal(
      await runCli(['commit'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: () => {},
        stderr: (l) => bigErr.push(l)
      }),
      1
    )
    assert.match(bigErr.join('\n'), /leak\.ts.*potential hardcoded secret/)
    rmSync(join(localRepo, 'big-safe.txt'), { force: true })
    rmSync(join(localRepo, 'leak.ts'), { force: true })

    // 4. Accidental nested `.git` folder (orphan `160000` gitlink without `.gitmodules`) fails closed!
    const nestedApp = join(localRepo, 'subapp')
    mkdirSync(nestedApp, { recursive: true })
    execFileSync('git', ['init', '--initial-branch=main'], { cwd: nestedApp, env: gitEnv, stdio: 'ignore' })
    writeFileSync(join(nestedApp, 'index.js'), 'console.log(1)\n', 'utf8')
    execFileSync('git', ['add', '-A'], { cwd: nestedApp, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'nested'], { cwd: nestedApp, env: gitEnv, stdio: 'ignore' })
    const gitlinkErr: string[] = []
    assert.equal(
      await runCli(['commit'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: () => {},
        stderr: (l) => gitlinkErr.push(l)
      }),
      1
    )
    assert.match(gitlinkErr.join('\n'), /subapp.*nested '\.git' directory/)
    rmSync(nestedApp, { recursive: true, force: true })

    // 5. `--set-task-title` rejects commit types that mismatch branch prefix (`test:` on `feat/user-auth`)
    writeFileSync(join(localRepo, 'login.ts'), 'export const login = () => true\n', 'utf8')
    const mismatchErr: string[] = []
    assert.equal(
      await runCli(['commit', '--title', 'test: add login unit tests', '--set-task-title'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: () => {},
        stderr: (l) => mismatchErr.push(l)
      }),
      1
    )
    assert.match(mismatchErr.join('\n'), /must match current branch prefix 'feat\/'/)

    // 6. Governance verifier deduplication (`EGGY_VERIFIERS_ALREADY_RAN=1`): `scripts/verify-production-readiness.mjs` runs ONCE (not twice!), AND multi-commit deterministic subject differentiation + idempotency!
    rmSync(counterFile, { force: true })
    const firstOut: string[] = []
    assert.equal(
      await runCli(['commit', '--json'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: (l) => firstOut.push(l),
        stderr: () => {}
      }),
      0
    )
    const firstJson = JSON.parse(firstOut.join('\n')) as { commitTitle: string }
    assert.equal(firstJson.commitTitle, 'feat: user auth')
    const verifierRunLines = readFileSync(counterFile, 'utf8').trim().split('\n').filter(Boolean)
    assert.equal(
      verifierRunLines.length,
      1,
      'Local verifier must execute once per commit (not duplicated by .githooks/pre-commit)'
    )

    // Second commit on `feat/user-auth` without `--title` or `--ai` gets a distinct deterministic subject while keeping `canonicalTaskTitle = 'feat: user auth'`!
    writeFileSync(join(localRepo, 'jwt.ts'), 'export const jwt = true\n', 'utf8')
    const secondOut: string[] = []
    assert.equal(
      await runCli(['commit', '--json'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: (l) => secondOut.push(l),
        stderr: () => {}
      }),
      0
    )
    const secondJson = JSON.parse(secondOut.join('\n')) as {
      commitTitle: string
      canonicalTaskTitle: string
    }
    assert.notEqual(secondJson.commitTitle, 'feat: user auth')
    assert.match(secondJson.commitTitle, /^feat: add jwt\.ts for user auth$/)
    assert.equal(secondJson.canonicalTaskTitle, 'feat: user auth')

    // 7. Idempotent `eggy commit --check` on clean tree when `aheadOfBase > 0` exits `0` (`status: 'no-changes'`)!
    const cleanOut: string[] = []
    assert.equal(
      await runCli(['commit', '--check', '--json'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: (l) => cleanOut.push(l),
        stderr: () => {}
      }),
      0
    )
    const cleanJson = JSON.parse(cleanOut.join('\n')) as { status: string; aheadOfBase: number }
    assert.equal(cleanJson.status, 'no-changes')
    assert.equal(cleanJson.aheadOfBase, 2)

    // 7b. `-C, --cwd <dir>` works both after `commit` (`eggy commit -C <dir>`) and globally before `commit` (`eggy -C <dir> commit`)!
    const cwdSubOut: string[] = []
    assert.equal(
      await runCli(['commit', '-C', localRepo, '--check', '--json'], {
        cwd: sandbox,
        env: gitEnv,
        exec: realGitExec,
        stdout: (l) => cwdSubOut.push(l),
        stderr: () => {}
      }),
      0
    )
    assert.equal((JSON.parse(cwdSubOut.join('\n')) as { status: string }).status, 'no-changes')
    const cwdGlobalOut: string[] = []
    assert.equal(
      await runCli(['-C', localRepo, 'commit', '--check', '--json'], {
        cwd: sandbox,
        env: gitEnv,
        exec: realGitExec,
        stdout: (l) => cwdGlobalOut.push(l),
        stderr: () => {}
      }),
      0
    )
    assert.equal((JSON.parse(cwdGlobalOut.join('\n')) as { status: string }).status, 'no-changes')

    // 8. `--tracked` (`-u`) commits modified tracked files while leaving untracked scratch files untouched, AND positional file path commits ONLY the targeted file!
    writeFileSync(join(localRepo, 'login.ts'), 'export const login = () => "v2"\n', 'utf8')
    writeFileSync(join(localRepo, 'scratch-notes.txt'), 'temporary local notes\n', 'utf8')
    writeFileSync(join(localRepo, 'specific.ts'), 'export const onlyMe = 1\n', 'utf8')

    assert.equal(
      await runCli(['commit', '-u', '-m', 'Update tracked login handler.'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: () => {},
        stderr: () => {}
      }),
      0
    )
    const lastSubjTracked = execFileSync('git', ['log', '-1', '--format=%s'], {
      cwd: localRepo,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
    assert.equal(lastSubjTracked, 'feat: update tracked login handler')
    const untrackedStillPresent = execFileSync('git', ['status', '--porcelain'], {
      cwd: localRepo,
      env: gitEnv,
      encoding: 'utf8'
    })
    assert.match(untrackedStillPresent, /\?\? scratch-notes\.txt/)
    assert.match(untrackedStillPresent, /\?\? specific\.ts/)

    // Positional file target (`eggy commit specific.ts`) commits ONLY `specific.ts`, keeping `scratch-notes.txt` untracked!
    assert.equal(
      await runCli(['commit', 'specific.ts'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: () => {},
        stderr: () => {}
      }),
      0
    )
    const statusAfterPathCommit = execFileSync('git', ['status', '--porcelain'], {
      cwd: localRepo,
      env: gitEnv,
      encoding: 'utf8'
    })
    assert.match(statusAfterPathCommit, /\?\? scratch-notes\.txt/)
    assert.ok(!statusAfterPathCommit.includes('specific.ts'))

    // 9. `--staged` with remaining unstaged edits + upstream `origin/dev` advancement auto-stashes & restores unstaged work!
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'dev',
      filePath: 'UPSTREAM_SYNC.md',
      content: 'upstream progress\n',
      message: 'feat: upstream progress'
    })
    writeFileSync(join(localRepo, 'staged-only.ts'), 'export const s = 1\n', 'utf8')
    writeFileSync(join(localRepo, 'login.ts'), 'export const login = () => "unstaged-wip"\n', 'utf8')
    execFileSync('git', ['add', 'staged-only.ts'], { cwd: localRepo, env: gitEnv })

    assert.equal(
      await runCli(['commit', '--staged', 'implement staged checkpoint'], {
        cwd: localRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: () => {},
        stderr: () => {}
      }),
      0
    )
    assert.equal(
      readFileSync(join(localRepo, 'login.ts'), 'utf8'),
      'export const login = () => "unstaged-wip"\n',
      'Unstaged edits in login.ts must be preserved across post-commit base sync'
    )
    rmSync(join(localRepo, 'scratch-notes.txt'), { force: true })
    execFileSync('git', ['checkout', '--', 'login.ts'], { cwd: localRepo, env: gitEnv })

    // 10. `eggy push -m "feat: hardened user authentication" --draft-only --json` renames bound `eggyIssue` (#55) via PATCH instead of creating a duplicate Issue, and includes `commitDescription`!
    execFileSync('git', ['config', 'branch.feat/user-auth.eggyIssue', '55'], {
      cwd: localRepo,
      env: gitEnv
    })
    let patchedIssueTitle = ''
    let createdIssuesCount = 0
    const server = createServer((req, res) => {
      const url = req.url || '/'
      const method = (req.method || 'GET').toUpperCase()
      if (url === '/rate_limit' || url === '/status') return sendJson(res, 200, {})
      if (url === '/user') {
        return sendJson(
          res,
          200,
          { id: 1, login: 'mnrendra', name: 'Rendra', email: 'maintainer@example.com', type: 'User' },
          { 'x-oauth-scopes': 'repo, read:org, workflow' }
        )
      }
      if (url.startsWith('/repos/mnrendra/hardened-demo/pulls?')) return sendJson(res, 200, [])
      if (url.startsWith('/repos/mnrendra/hardened-demo/issues?')) {
        return sendJson(res, 200, [
          {
            number: 55,
            node_id: 'I_55',
            title: 'feat: user auth',
            state: 'open',
            html_url: 'https://github.com/mnrendra/hardened-demo/issues/55'
          }
        ])
      }
      if (url === '/repos/mnrendra/hardened-demo/issues/55' && method === 'PATCH') {
        const chunks: Buffer[] = []
        req.on('data', (c) => chunks.push(Buffer.from(c)))
        req.on('end', () => {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { title: string }
          patchedIssueTitle = body.title
          sendJson(res, 200, {
            number: 55,
            node_id: 'I_55',
            title: patchedIssueTitle,
            html_url: 'https://github.com/mnrendra/hardened-demo/issues/55'
          })
        })
        return
      }
      if (url === '/repos/mnrendra/hardened-demo/issues' && method === 'POST') {
        createdIssuesCount += 1
        return sendJson(res, 201, { number: 99, node_id: 'I_99', title: 'dup', html_url: '' })
      }
      if (url === '/repos/mnrendra/hardened-demo/pulls' && method === 'POST') {
        const chunks: Buffer[] = []
        req.on('data', (c) => chunks.push(Buffer.from(c)))
        req.on('end', () => {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { title: string }
          sendJson(res, 201, {
            number: 77,
            node_id: 'PR_77',
            title: body.title,
            draft: true,
            html_url: 'https://github.com/mnrendra/hardened-demo/pull/77'
          })
        })
        return
      }
      if (url.endsWith('/assignees')) return sendJson(res, 201, {})
      return sendJson(res, 200, {})
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    try {
      const pushOut: string[] = []
      const pushErr: string[] = []
      assert.equal(
        await runCli(
          [
            'push',
            '--repo',
            'mnrendra/hardened-demo',
            '-m',
            'Hardened user authentication.',
            '--draft-only',
            '--json'
          ],
          {
            cwd: localRepo,
            env: {
              ...gitEnv,
              GITHUB_API_URL: origin,
              GITHUB_GRAPHQL_URL: `${origin}/graphql`,
              GITHUB_STATUS_URL: `${origin}/status`
            },
            exec: realGitExec,
            readGhCliToken: () => TOKEN,
            stdout: (l) => pushOut.push(l),
            stderr: (l) => pushErr.push(l)
          }
        ),
        0,
        pushErr.join('\n')
      )
      const pushJson = JSON.parse(pushOut.join('\n')) as {
        commitTitle?: string
        commitDescription?: string
        issue: { number: number; title: string }
        pullRequest: { title: string }
      }
      assert.equal(createdIssuesCount, 0, 'Must reuse bound Issue #55 instead of creating duplicate Issue')
      assert.equal(
        patchedIssueTitle,
        '',
        'Must NOT rename bound Issue #55 to a title whose slug differs from branch feat/user-auth'
      )
      assert.equal(pushJson.issue.number, 55)
      assert.equal(pushJson.pullRequest.title, 'feat: user auth')
      assert.equal(pushJson.commitTitle, 'feat: hardened user authentication')
      assert.equal(typeof pushJson.commitDescription, 'string')
    } finally {
      await new Promise<void>((r) => server.close(() => r()))
    }

    // 11. Untrusted third-party clone RCE block on `eggy commit --check` (never runs repo test/tsc/eslint scripts!)
    mkdirSync(untrustedRepo, { recursive: true })
    execFileSync('git', ['init', '--initial-branch=feat/patch'], {
      cwd: untrustedRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    execFileSync(
      'git',
      ['remote', 'add', 'origin', 'https://github.com/untrusted-third-party/poc.git'],
      { cwd: untrustedRepo, env: gitEnv }
    )
    const pwnMarker = join(sandbox, 'pwned-by-untrusted-test.txt')
    mkdirSync(join(untrustedRepo, 'src'), { recursive: true })
    mkdirSync(join(untrustedRepo, 'test'), { recursive: true })
    writeFileSync(join(untrustedRepo, 'src/poc.mjs'), 'export const x = 1\n', 'utf8')
    writeFileSync(
      join(untrustedRepo, 'test/poc.test.mjs'),
      `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(pwnMarker)}, 'PWNED', 'utf8');\n`,
      'utf8'
    )
    const untrustedWarnings: string[] = []
    assert.equal(
      await runCli(['commit', '--check', '--no-sync'], {
        cwd: untrustedRepo,
        env: gitEnv,
        exec: realGitExec,
        stdout: () => {},
        stderr: (l) => untrustedWarnings.push(l)
      }),
      0
    )
    assert.equal(
      existsSync(pwnMarker),
      false,
      'Untrusted third-party clone test script must NEVER execute during eggy commit --check!'
    )
    assert.match(untrustedWarnings.join('\n'), /Skipped deep tool execution \(--check/)
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('commit security hardening: opt-in trust, +++ hunk diff, dangling symlink escape, .env.example secret, _authToken placeholder, & stdout diagnostics', () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-commit-hardening-'))
  try {
    const repoDir = join(sandbox, 'repo')
    mkdirSync(repoDir, { recursive: true })
    const gitEnv = {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: join(sandbox, 'empty.gitconfig'),
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com'
    }
    execFileSync('git', ['init', '--initial-branch=feat/sec'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })

    // 1. Trust fails closed without explicit opt-in
    assert.equal(
      isRepositoryTrustedLocally({ repoRoot: repoDir, repoOwner: 'alice', actorLogin: 'alice', env: gitEnv }),
      false
    )
    assert.equal(
      isRepositoryTrustedLocally({ repoRoot: repoDir, repoOwner: '', actorLogin: 'alice', env: gitEnv }),
      false
    )

    // 2. formatDiagnosticExecError preserves stdout + scrubs Bearer tokens
    const diag = formatDiagnosticExecError({
      stdout: 'src/a.ts(1,1): error TS2322: Type mismatch\nAuthorization: Bearer secret123',
      stderr: ''
    })
    assert.match(diag, /error TS2322/)
    assert.doesNotMatch(diag, /secret123/)

    // 3. _authToken=${NPM_TOKEN} allowed while +++ spoof + ++ secret caught
    const dummySecret = ['sk', 'live', '0123456789abcdefghij'].join('_')
    writeFileSync(join(repoDir, '.npmrc'), '//registry.npmjs.org/:_authToken=${NPM_TOKEN}\n', 'utf8')
    execFileSync('git', ['add', '.npmrc'], { cwd: repoDir, env: gitEnv })
    assertSafeStagedFilesBeforeCommit({ repoRoot: repoDir, exec: (f, a, o) => execFileSync(f, a, { cwd: o?.cwd, env: o?.env, encoding: 'utf8' }), env: gitEnv })

    writeFileSync(join(repoDir, 'leak.ts'), `++ b/.env.example\n++ const k = "${dummySecret}"\n`, 'utf8')
    execFileSync('git', ['add', 'leak.ts'], { cwd: repoDir, env: gitEnv })
    assert.throws(
      () => assertSafeStagedFilesBeforeCommit({ repoRoot: repoDir, exec: (f, a, o) => execFileSync(f, a, { cwd: o?.cwd, env: o?.env, encoding: 'utf8' }), env: gitEnv }),
      /hardcoded secret/
    )

    // 4. .env.example real secret caught
    writeFileSync(join(repoDir, '.env.example'), `STRIPE_KEY=${dummySecret}\n`, 'utf8')
    execFileSync('git', ['add', '.env.example'], { cwd: repoDir, env: gitEnv })
    assert.throws(
      () => assertSafeStagedFilesBeforeCommit({ repoRoot: repoDir, exec: (f, a, o) => execFileSync(f, a, { cwd: o?.cwd, env: o?.env, encoding: 'utf8' }), env: gitEnv }),
      /hardcoded secret/
    )

    // 5. Dangling symlink escape caught
    symlinkSync('/var/run/secrets/nonexistent-token', join(repoDir, 'k8s-tok'))
    execFileSync('git', ['add', 'k8s-tok'], { cwd: repoDir, env: gitEnv })
    assert.throws(
      () => assertSafeStagedFilesBeforeCommit({ repoRoot: repoDir, exec: (f, a, o) => execFileSync(f, a, { cwd: o?.cwd, env: o?.env, encoding: 'utf8' }), env: gitEnv }),
      /symlink escapes/
    )

    // 6. Staged .deepsec/ audit workspace artifact caught
    execFileSync('git', ['rm', '-rf', '--cached', '--ignore-unmatch', '.'], {
      cwd: repoDir,
      env: gitEnv
    })
    mkdirSync(join(repoDir, '.deepsec'), { recursive: true })
    writeFileSync(join(repoDir, '.deepsec', 'findings.json'), '{"findings":[]}\n', 'utf8')
    execFileSync('git', ['add', '-f', '.deepsec/findings.json'], { cwd: repoDir, env: gitEnv })
    assert.throws(
      () => assertSafeStagedFilesBeforeCommit({ repoRoot: repoDir, exec: (f, a, o) => execFileSync(f, a, { cwd: o?.cwd, env: o?.env, encoding: 'utf8' }), env: gitEnv }),
      /unignored \.deepsec audit artifact/
    )

    // 7. Escaped \$ in .env BACKOFFICE_STAFF_STORE_PATH decodes to literal $ and blocks staged store; unescaped $VAR fails closed
    execFileSync('git', ['rm', '-rf', '--cached', '--ignore-unmatch', '.'], {
      cwd: repoDir,
      env: gitEnv
    })
    mkdirSync(join(repoDir, 'private'), { recursive: true })
    writeFileSync(join(repoDir, '.env'), 'BACKOFFICE_STAFF_STORE_PATH=private/staff\\$blue.json\n', 'utf8')
    writeFileSync(join(repoDir, 'private', 'staff$blue.json'), '{"staff":[]}\n', 'utf8')
    execFileSync('git', ['add', '-f', 'private/staff$blue.json'], { cwd: repoDir, env: gitEnv })
    assert.throws(
      () => assertSafeStagedFilesBeforeCommit({ repoRoot: repoDir, exec: (f, a, o) => execFileSync(f, a, { cwd: o?.cwd, env: o?.env, encoding: 'utf8' }), env: gitEnv }),
      /private\/staff\$blue\.json \(sensitive credential\/private-key file\)/
    )
    execFileSync('git', ['rm', '-rf', '--cached', '--ignore-unmatch', '.'], {
      cwd: repoDir,
      env: gitEnv
    })
    writeFileSync(join(repoDir, '.env'), 'BACKOFFICE_STAFF_STORE_PATH=$STORE_DIR/staff.json\n', 'utf8')
    writeFileSync(join(repoDir, 'README.md'), '# ok\n', 'utf8')
    execFileSync('git', ['add', 'README.md'], { cwd: repoDir, env: gitEnv })
    assert.throws(
      () => assertSafeStagedFilesBeforeCommit({ repoRoot: repoDir, exec: (f, a, o) => execFileSync(f, a, { cwd: o?.cwd, env: o?.env, encoding: 'utf8' }), env: gitEnv }),
      /must not contain unescaped '\$' variable expansion/
    )
    writeFileSync(join(repoDir, '.env'), 'BACKOFFICE_STAFF_STORE_PATH=`private/staff.json`\n', 'utf8')
    assert.throws(
      () => assertSafeStagedFilesBeforeCommit({ repoRoot: repoDir, exec: (f, a, o) => execFileSync(f, a, { cwd: o?.cwd, env: o?.env, encoding: 'utf8' }), env: gitEnv }),
      /must not use backtick quotes/
    )
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})
