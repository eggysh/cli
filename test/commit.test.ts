import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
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
  parseConventionalCommitHeader,
  resolveAutoCommitTitleAndDescription,
  runCli,
  shouldIncludeTaskScopeForStagedFiles,
  type ExecRunner
} from '../src/index.js'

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
        'user.email=upstream@eggy.sh',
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
    '[user]\n\tname = Rendra\n\temail = mnrendra@eggy.sh\n[commit]\n\tgpgsign = false\n',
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
          { id: 1, login: 'mnrendra', name: 'Rendra', email: 'mnrendra@eggy.sh', type: 'User' },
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
