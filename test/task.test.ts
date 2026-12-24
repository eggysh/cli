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
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import {
  buildInteractiveTaskChoices,
  CliError,
  createGitHubClient,
  createReadlinePrompter,
  createStaticPrompter,
  DEFAULT_TASK_TYPES,
  deriveCommitTitleFromBranch,
  MAX_COMMIT_HEADER_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  parseInteractiveTaskChoice,
  reinforceLocalBranchLocksAndTrustedHooks,
  renderPreMergeCommitHook,
  renderReferenceTransactionHook,
  resolveTaskDescription,
  runCli,
  validateTaskTitleAndScope,
  type ExecRunner
} from '../src/index.js'

const TOKEN = 'gho_0123456789abcdefghijABCDEFGHIJ'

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
  const payload = JSON.stringify(body).replace(/</g, '\\u003c')
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  })
  res.end(payload)
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  if (chunks.length === 0) return null
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function advanceBareBranch(options: {
  bareRepoPath: string
  branch: string
  filePath: string
  content: string
  message: string
}): string {
  const work = mkdtempSync(join(tmpdir(), 'eggy-task-bare-advance-'))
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

function squashBranchIntoBareBase(options: {
  bareRepoPath: string
  baseBranch: string
  headBranch: string
  commitTitle: string
  commitBody: string
}): string {
  const work = mkdtempSync(join(tmpdir(), 'eggy-task-bare-squash-'))
  try {
    execFileSync('git', ['clone', options.bareRepoPath, work], { stdio: 'ignore' })
    execFileSync('git', ['checkout', options.baseBranch], { cwd: work, stdio: 'ignore' })
    execFileSync('git', ['merge', '--squash', `origin/${options.headBranch}`], {
      cwd: work,
      stdio: 'ignore'
    })
    execFileSync(
      'git',
      [
        '-c',
        'user.name=GitHub Squash',
        '-c',
        'user.email=noreply@github.com',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-m',
        options.commitTitle,
        '-m',
        options.commitBody
      ],
      { cwd: work }
    )
    execFileSync('git', ['push', 'origin', options.baseBranch], { cwd: work, stdio: 'ignore' })
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: work, encoding: 'utf8' }).trim()
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

test('validateTaskTitleAndScope, resolveTaskDescription, and CLI task help enforce Conventional Commit best practices and external --desc safety', async () => {
  const scoped = validateTaskTitleAndScope({
    taskType: 'feat',
    taskTitle: 'init aut',
    scope: 'auth'
  })
  assert.equal(scoped.issueTitle, 'feat(auth): init aut')
  assert.equal(scoped.branchName, 'feat/auth/init-aut')
  assert.equal(scoped.scope, 'auth')
  assert.equal(deriveCommitTitleFromBranch(scoped.branchName), scoped.issueTitle)

  const multiWordScope = validateTaskTitleAndScope({
    taskType: 'fix',
    taskTitle: 'resolve token expiry',
    scope: 'user-auth'
  })
  assert.equal(multiWordScope.issueTitle, 'fix(user-auth): resolve token expiry')
  assert.equal(multiWordScope.branchName, 'fix/user-auth/resolve-token-expiry')
  assert.equal(deriveCommitTitleFromBranch(multiWordScope.branchName), multiWordScope.issueTitle)

  const breakingScoped = validateTaskTitleAndScope({
    taskType: 'feat',
    taskTitle: 'drop legacy session',
    scope: 'auth',
    breaking: true
  })
  assert.equal(breakingScoped.issueTitle, 'feat(auth)!: drop legacy session')
  assert.equal(breakingScoped.branchName, 'feat-breaking/auth/drop-legacy-session')
  assert.equal(deriveCommitTitleFromBranch(breakingScoped.branchName), breakingScoped.issueTitle)

  const breakingUnscoped = validateTaskTitleAndScope({
    taskType: 'feat',
    taskTitle: 'drop node 22',
    breaking: true
  })
  assert.equal(breakingUnscoped.issueTitle, 'feat!: drop node 22')
  assert.equal(breakingUnscoped.branchName, 'feat-breaking/drop-node-22')
  assert.equal(deriveCommitTitleFromBranch(breakingUnscoped.branchName), breakingUnscoped.issueTitle)

  for (const t of DEFAULT_TASK_TYPES) {
    const spec = validateTaskTitleAndScope({
      taskType: t,
      taskTitle: 'update core config'
    })
    assert.equal(spec.issueTitle, `${t}: update core config`)
    assert.equal(spec.branchName, `${t}/update-core-config`)
    assert.equal(deriveCommitTitleFromBranch(spec.branchName), spec.issueTitle)
  }

  // Accepts real-world technical titles (mixed case, dots, slashes, internal hyphens/plus) while slugifying branch names safely
  const techOauth = validateTaskTitleAndScope({
    taskType: 'feat',
    taskTitle: 'Support OAuth2.0 PKCE',
    scope: 'auth'
  })
  assert.equal(techOauth.issueTitle, 'feat(auth): Support OAuth2.0 PKCE')
  assert.equal(techOauth.branchName, 'feat/auth/support-oauth2-0-pkce')

  const techNext = validateTaskTitleAndScope({
    taskType: 'chore',
    taskTitle: 'upgrade Next.js 15.2'
  })
  assert.equal(techNext.issueTitle, 'chore: upgrade Next.js 15.2')
  assert.equal(techNext.branchName, 'chore/upgrade-next-js-15-2')

  const techPath = validateTaskTitleAndScope({
    taskType: 'fix',
    taskTitle: 'handle /api/webhook multi-tenant C++20 retry'
  })
  assert.equal(techPath.issueTitle, 'fix: handle /api/webhook multi-tenant C++20 retry')
  assert.equal(techPath.branchName, 'fix/handle-api-webhook-multi-tenant-c-20-retry')

  // Rejects bad task types, reserved CLI commands, trailing period/punctuation, duplicate prefix, path traversal '..', bad symbols, consecutive spaces, and excessive lengths
  assert.throws(
    () => validateTaskTitleAndScope({ taskType: 'release', taskTitle: 'bump version' }),
    CliError
  )
  assert.throws(
    () => validateTaskTitleAndScope({ taskType: 'init', taskTitle: 'adopt existing repo' }),
    CliError
  )
  assert.throws(
    () => validateTaskTitleAndScope({ taskType: 'task', taskTitle: 'nested task keyword' }),
    CliError
  )

  // Verify interactive task menu choices & numbered/named readline picker
  const menu = buildInteractiveTaskChoices()
  assert.deepEqual(menu.choices.slice(0, 5), [
    'feat',
    'fix',
    'fix --hotfix',
    'fix --release',
    'chore'
  ])
  assert.deepEqual(parseInteractiveTaskChoice('feat'), {
    taskType: 'feat',
    hotfix: false,
    release: false
  })
  assert.deepEqual(parseInteractiveTaskChoice('fix --hotfix'), {
    taskType: 'fix',
    hotfix: true,
    release: false
  })
  assert.deepEqual(parseInteractiveTaskChoice('fix --release'), {
    taskType: 'fix',
    hotfix: false,
    release: true
  })

  const mockIn = new PassThrough()
  const mockOut = new PassThrough()
  const renderedChunks: string[] = []
  mockOut.on('data', (chunk) => renderedChunks.push(String(chunk)))
  const rlPrompter = createReadlinePrompter({
    input: mockIn,
    output: mockOut,
    useColor: false
  })
  try {
    setImmediate(() => {
      mockIn.end('3\n')
    })
    const chosenByNum = await rlPrompter.askChoice({
      label: 'Select task type',
      choices: menu.choices,
      defaultValue: menu.defaultChoice,
      descriptions: menu.descriptions,
      listStyle: true
    })
    assert.equal(chosenByNum, 'fix --hotfix')
    const renderedMenu = renderedChunks.join('')
    assert.match(renderedMenu, /1\) feat/)
    assert.match(renderedMenu, /2\) fix /)
    assert.match(renderedMenu, /3\) fix --hotfix/)
    assert.match(renderedMenu, /4\) fix --release/)
    assert.match(renderedMenu, /5\) chore/)
  } finally {
    rlPrompter.close()
  }

  const nonTtyErr: string[] = []
  assert.equal(
    await runCli(['task'], {
      isInteractiveTty: false,
      stdout: () => {},
      stderr: (l) => nonTtyErr.push(l)
    }),
    1
  )
  assert.match(nonTtyErr.join('\n'), /Missing task type and title/)
  assert.throws(
    () => validateTaskTitleAndScope({ taskType: 'feat', taskTitle: 'init auth.' }),
    /must not end with a period/
  )
  assert.throws(
    () => validateTaskTitleAndScope({ taskType: 'feat', taskTitle: 'init auth-' }),
    /trailing punctuation/
  )
  assert.throws(
    () => validateTaskTitleAndScope({ taskType: 'feat', taskTitle: 'init..auth' }),
    /must not contain '\.\.'/
  )
  assert.throws(
    () => validateTaskTitleAndScope({ taskType: 'feat', taskTitle: 'feat: init auth' }),
    /do not include a '<type>:' prefix/
  )
  assert.throws(
    () => validateTaskTitleAndScope({ taskType: 'feat', taskTitle: 'init  auth' }),
    /consecutive spaces/
  )
  assert.throws(
    () => validateTaskTitleAndScope({ taskType: 'feat', taskTitle: 'init auth! @#$' }),
    /disallowed characters/
  )
  assert.throws(
    () => validateTaskTitleAndScope({ taskType: 'feat', taskTitle: 'ab' }),
    /too short/
  )
  assert.throws(
    () =>
      validateTaskTitleAndScope({
        taskType: 'feat',
        taskTitle: `a${'b'.repeat(MAX_TASK_TITLE_LENGTH)}`
      }),
    /exceeds maximum length/
  )
  assert.throws(
    () =>
      validateTaskTitleAndScope({
        taskType: 'refactor',
        scope: 'authentication-service-v2',
        taskTitle: 'extract webhook signature verification middleware now'
      }),
    new RegExp(`${MAX_COMMIT_HEADER_LENGTH}-character subject limit`)
  )
  assert.throws(
    () => validateTaskTitleAndScope({ taskType: 'feat', taskTitle: 'init auth', scope: 'Auth UI' }),
    /Invalid --scope/
  )
  assert.throws(
    () => validateTaskTitleAndScope({ taskType: 'feat', taskTitle: 'init auth', scope: '   ' }),
    /--scope cannot be empty/
  )

  // External file loading & secret-file protection for `--desc`
  const tempDir = mkdtempSync(join(tmpdir(), 'eggy-task-desc-'))
  try {
    const specFile = join(tempDir, 'auth-spec.md')
    const mdBody = '## Auth Spec\n\n- Support OAuth 2.0 + PKCE\n- Enforce CSRF state validation\n'
    writeFileSync(specFile, mdBody, 'utf8')
    writeFileSync(join(tempDir, '.env'), 'SECRET_KEY=supersecret\n', 'utf8')
    writeFileSync(join(tempDir, 'id_ed25519'), '-----BEGIN OPENSSH PRIVATE KEY-----\n', 'utf8')

    const inline = resolveTaskDescription({
      description: 'Implement initial auth flow.',
      cwd: tempDir
    })
    assert.equal(inline.description, 'Implement initial auth flow.')
    assert.equal(inline.sourceFile, null)

    const fromDirectPath = resolveTaskDescription({
      description: './auth-spec.md',
      cwd: tempDir
    })
    assert.equal(fromDirectPath.description, mdBody)
    assert.equal(fromDirectPath.sourceFile, realpathSync(specFile))

    const fromAtPath = resolveTaskDescription({
      description: '@auth-spec.md',
      cwd: tempDir
    })
    assert.equal(fromAtPath.description, mdBody)
    assert.equal(fromAtPath.sourceFile, realpathSync(specFile))

    // Symlink pointing to `.env` or `id_ed25519` MUST be caught via `lstatSync` + `realpathSync`!
    symlinkSync(join(tempDir, '.env'), join(tempDir, 'sneaky-link.md'))
    assert.throws(
      () => resolveTaskDescription({ description: './sneaky-link.md', cwd: tempDir }),
      /Refusing to read sensitive file/
    )
    assert.throws(
      () => resolveTaskDescription({ description: '@sneaky-link.md', cwd: tempDir }),
      /Refusing to read sensitive file/
    )

    assert.throws(
      () => resolveTaskDescription({ description: '@missing.md', cwd: tempDir }),
      /was not found/
    )
    assert.throws(
      () => resolveTaskDescription({ description: './missing-spec.md', cwd: tempDir }),
      /was not found/
    )
    assert.throws(
      () => resolveTaskDescription({ description: '.env', cwd: tempDir }),
      /Refusing to read sensitive file/
    )
    assert.throws(
      () => resolveTaskDescription({ description: '@id_ed25519', cwd: tempDir }),
      /Refusing to read sensitive file/
    )
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }

  // Help routing for `eggy help task`, `eggy task --help`, `eggy task chore --help`, and rejection of legacy top-level `eggy feat ...`
  const out: string[] = []
  assert.equal(
    await runCli(['help', 'task'], { stdout: (l) => out.push(l), stderr: () => {} }),
    0
  )
  assert.match(out.join('\n'), /eggy task \[<commit-convention>\]/)
  out.length = 0
  assert.equal(
    await runCli(['task', '--help'], { stdout: (l) => out.push(l), stderr: () => {} }),
    0
  )
  assert.match(out.join('\n'), /--scope <scope-name>/)
  out.length = 0
  assert.equal(
    await runCli(['task', 'chore', '--help'], { stdout: (l) => out.push(l), stderr: () => {} }),
    0
  )
  assert.match(out.join('\n'), /--hotfix/)

  const legacyErr: string[] = []
  assert.equal(
    await runCli(['feat', 'legacy top level'], {
      stdout: () => {},
      stderr: (l) => legacyErr.push(l)
    }),
    1
  )
  assert.match(legacyErr.join('\n'), /eggy task feat "<task-title>"/)

    // Verify `createLinkedBranch(..., { requireIssueLink: true })` fails closed if GraphQL cannot link the Issue to the branch!
    const prevFetch = globalThis.fetch
    globalThis.fetch = async (input) => {
      const url = String(input)
      if (url.endsWith('/graphql')) {
        return Response.json(
          { errors: [{ message: 'GraphQL createLinkedBranch rejected' }] },
          { status: 200 }
        )
      }
      return Response.json({}, { status: 200 })
    }
    try {
      const ghClient = createGitHubClient({ token: TOKEN })
      await assert.rejects(
        () =>
          ghClient.createLinkedBranch!({
            owner: 'mnrendra',
            repo: 'task-demo',
            issueNodeId: 'I_99',
            issueNumber: 99,
            baseSha: 'a'.repeat(40),
            branchName: 'feat/auth/init-aut',
            requireIssueLink: true
          }),
        /Failed to create and link branch 'feat\/auth\/init-aut' to Issue #99/
      )
    } finally {
      globalThis.fetch = prevFetch
    }
  })

test('eggy task [commit-convention] executes all 10 steps end-to-end (feat, fix, fix --hotfix, fix --release, chore, & interactive picker) and hands off cleanly to eggy push', async () => {
  const root = mkdtempSync(join(tmpdir(), 'eggy-task-e2e-'))
  const bareRemote = join(root, 'remote.git')
  const seedWork = join(root, 'seed')
  const localRepo = join(root, 'local')

  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Rendra',
    GIT_AUTHOR_EMAIL: 'maintainer@example.com',
    GIT_COMMITTER_NAME: 'Rendra',
    GIT_COMMITTER_EMAIL: 'maintainer@example.com',
    GIT_CONFIG_NOSYSTEM: '1'
  }

  const realGitExec: ExecRunner = (cmd, args, opts) =>
    execFileSync(cmd, args, {
      cwd: opts?.cwd,
      env: { ...gitEnv, ...opts?.env },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    })

  const createdIssues: Array<{
    number: number
    node_id: string
    title: string
    body: string
    assignees: string[]
  }> = []
  const linkedBranchInputs: Array<{ issueId: string; oid: string; name: string }> = []
  let activePr: {
    number: number
    title: string
    body: string
    head: string
    base: string
    draft: boolean
    assignees: string[]
  } | null = null

  const server = createServer(async (req, res) => {
    const url = req.url || '/'
    const method = (req.method || 'GET').toUpperCase()
    const body = method === 'POST' || method === 'PATCH' || method === 'PUT' ? await readJsonBody(req) : null

    if (url === '/rate_limit') return sendJson(res, 200, {})
    if (url === '/user') {
      return sendJson(
        res,
        200,
        { id: 1001, node_id: 'U_1001', login: 'mnrendra', name: 'Rendra', type: 'User' },
        { 'x-oauth-scopes': 'repo, read:org, workflow' }
      )
    }

    if (url === '/graphql' && method === 'POST') {
      const gql = body as {
        query?: string
        variables?: {
          input?: { repositoryId?: string; issueId: string; oid: string; name: string }
          pullRequestId?: string
        }
      }
      const q = gql?.query || ''
      if (q.includes('viewer')) {
        return sendJson(res, 200, { data: { viewer: { login: 'mnrendra' } } })
      }
      if (q.includes('repository(owner:')) {
        return sendJson(res, 200, {
          data: {
            repository: {
              id: 'R_501',
              pullRequest: { reviewThreads: { nodes: [] } }
            }
          }
        })
      }
      if (q.includes('createLinkedBranch') && gql.variables?.input) {
        linkedBranchInputs.push({
          issueId: gql.variables.input.issueId,
          oid: gql.variables.input.oid,
          name: gql.variables.input.name
        })
        execFileSync(
          'git',
          ['update-ref', `refs/heads/${gql.variables.input.name}`, gql.variables.input.oid],
          { cwd: bareRemote, env: gitEnv }
        )
        return sendJson(res, 200, {
          data: {
            createLinkedBranch: {
              linkedBranch: { ref: { name: gql.variables.input.name } }
            }
          }
        })
      }
      if (q.includes('markPullRequestReadyForReview')) {
        if (activePr) activePr.draft = false
        return sendJson(res, 200, {
          data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } }
        })
      }
      if (q.includes('reviewThreads')) {
        return sendJson(res, 200, {
          data: { node: { reviewThreads: { nodes: [] } } }
        })
      }
      return sendJson(res, 200, { data: {} })
    }

    if (url === '/repos/mnrendra/task-demo/git/refs' && method === 'POST') {
      const payload = body as { ref: string; sha: string }
      execFileSync('git', ['update-ref', payload.ref, payload.sha], {
        cwd: bareRemote,
        env: gitEnv
      })
      return sendJson(res, 201, { ref: payload.ref, object: { sha: payload.sha } })
    }

    if (
      url === '/repos/mnrendra/task-demo/git/matching-refs/heads/release/v' &&
      method === 'GET'
    ) {
      const refsOut = execFileSync(
        'git',
        ['for-each-ref', '--format=%(refname)|%(objectname)', 'refs/heads/release/v*'],
        { cwd: bareRemote, env: gitEnv, encoding: 'utf8' }
      )
      const items = refsOut
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => {
          const [ref = '', sha = ''] = line.split('|')
          return { ref, object: { sha } }
        })
      return sendJson(res, 200, items)
    }

    const refGetMatch = url.match(/^\/repos\/mnrendra\/task-demo\/git\/ref\/heads\/(.+)$/)
    if (refGetMatch && method === 'GET') {
      const branch = decodeURIComponent(refGetMatch[1]!)
      try {
        const sha = execFileSync('git', ['rev-parse', `refs/heads/${branch}`], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore']
        }).trim()
        return sendJson(res, 200, { ref: `refs/heads/${branch}`, object: { sha } })
      } catch {
        return sendJson(res, 404, { message: 'Not Found' })
      }
    }

    const refDelMatch = url.match(/^\/repos\/mnrendra\/task-demo\/git\/refs\/heads\/(.+)$/)
    if (refDelMatch && method === 'DELETE') {
      const branch = decodeURIComponent(refDelMatch[1]!)
      try {
        execFileSync('git', ['branch', '-D', branch], {
          cwd: bareRemote,
          env: gitEnv,
          stdio: 'ignore'
        })
      } catch {
        // Ignore if already deleted
      }
      return sendJson(res, 204, null)
    }

    if (url === '/repos/mnrendra/task-demo/issues' && method === 'POST') {
      const payload = body as { title: string; body: string }
      const num = createdIssues.length + 1
      const issue = {
        number: num,
        node_id: `I_${num}`,
        title: payload.title,
        body: payload.body,
        assignees: [] as string[]
      }
      createdIssues.push(issue)
      return sendJson(res, 201, {
        ...issue,
        html_url: `https://github.com/mnrendra/task-demo/issues/${num}`
      })
    }

    if (url.startsWith('/repos/mnrendra/task-demo/issues?state=open') && method === 'GET') {
      return sendJson(
        res,
        200,
        createdIssues.map((it) => ({
          ...it,
          state: 'open',
          html_url: `https://github.com/mnrendra/task-demo/issues/${it.number}`
        }))
      )
    }

    const assignMatch = url.match(/^\/repos\/mnrendra\/task-demo\/issues\/(\d+)\/assignees$/)
    if (assignMatch && method === 'POST') {
      const num = Number(assignMatch[1])
      const assignees = ((body as { assignees?: string[] })?.assignees ?? []).slice()
      const issue = createdIssues.find((it) => it.number === num)
      if (issue) issue.assignees = assignees
      if (activePr && activePr.number === num) activePr.assignees = assignees
      return sendJson(res, 201, { number: num, assignees: assignees.map((login) => ({ login })) })
    }

    if (url.startsWith('/repos/mnrendra/task-demo/pulls?state=open') && method === 'GET') {
      if (!activePr) return sendJson(res, 200, [])
      return sendJson(res, 200, [
        {
          number: activePr.number,
          node_id: 'PR_20',
          title: activePr.title,
          body: activePr.body,
          draft: activePr.draft,
          html_url: `https://github.com/mnrendra/task-demo/pull/${activePr.number}`,
          head: { ref: activePr.head, repo: { full_name: 'mnrendra/task-demo' } },
          base: { ref: activePr.base }
        }
      ])
    }

    if (url === '/repos/mnrendra/task-demo/pulls' && method === 'POST') {
      const p = body as { title: string; body: string; head: string; base: string; draft: boolean }
      activePr = {
        number: 20,
        title: p.title,
        body: p.body,
        head: p.head,
        base: p.base,
        draft: p.draft,
        assignees: []
      }
      return sendJson(res, 201, {
        number: 20,
        node_id: 'PR_20',
        title: p.title,
        body: p.body,
        draft: p.draft,
        html_url: 'https://github.com/mnrendra/task-demo/pull/20'
      })
    }

    if (url === '/repos/mnrendra/task-demo/pulls/20' && method === 'GET') {
      return sendJson(res, 200, {
        number: 20,
        state: 'open',
        draft: activePr?.draft ?? false,
        mergeable: true,
        mergeable_state: 'clean'
      })
    }

    if (url === '/repos/mnrendra/task-demo/pulls/20' && method === 'PATCH') {
      const p = body as { title?: string; body?: string; draft?: boolean }
      if (activePr) {
        if (typeof p.title === 'string') activePr.title = p.title
        if (typeof p.body === 'string') activePr.body = p.body
        if (typeof p.draft === 'boolean') activePr.draft = p.draft
      }
      return sendJson(res, 200, {
        number: 20,
        node_id: 'PR_20',
        title: activePr?.title ?? '',
        body: activePr?.body ?? '',
        draft: activePr?.draft ?? false,
        html_url: 'https://github.com/mnrendra/task-demo/pull/20'
      })
    }

    if (url.includes('/check-runs') && method === 'GET') {
      return sendJson(res, 200, {
        check_runs: [
          { name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
          { name: 'codecov/patch', status: 'completed', conclusion: 'success', app: { slug: 'codecov' } }
        ]
      })
    }

    if (url.includes('/status') && method === 'GET') {
      return sendJson(res, 200, { statuses: [] })
    }

    if (url.startsWith('/repos/mnrendra/task-demo/pulls/20/reviews') && method === 'GET') {
      return sendJson(res, 200, [
        {
          id: 901,
          state: 'APPROVED',
          body: 'LGTM!',
          submitted_at: new Date().toISOString(),
          user: { login: 'coderabbitai[bot]', type: 'Bot' }
        }
      ])
    }

    if (url === '/repos/mnrendra/task-demo/issues/20/comments' && method === 'POST') {
      return sendJson(res, 201, { id: 999 })
    }

    if (url.startsWith('/repos/mnrendra/task-demo/issues/20/comments') && method === 'GET') {
      return sendJson(res, 200, [])
    }

    if (url.startsWith('/repos/mnrendra/task-demo/pulls/20/comments') && method === 'GET') {
      return sendJson(res, 200, [])
    }

    if (url === '/repos/mnrendra/task-demo/pulls/20/merge' && method === 'PUT') {
      const m = body as { commit_title: string; commit_message?: string }
      const mergedSha = squashBranchIntoBareBase({
        bareRepoPath: bareRemote,
        baseBranch: activePr!.base,
        headBranch: activePr!.head,
        commitTitle: m.commit_title,
        commitBody: m.commit_message || ''
      })
      activePr = null
      return sendJson(res, 200, { merged: true, sha: mergedSha })
    }

    return sendJson(res, 404, { message: 'Not Found' })
  })

  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', () => resolveListen()))
  const addr = server.address() as { port: number }
  const apiOrigin = `http://127.0.0.1:${addr.port}`

  try {
    // Initialize bare remote with `main` and `dev`
    execFileSync('git', ['init', '--bare', '--initial-branch=main', bareRemote], {
      env: gitEnv,
      stdio: 'ignore'
    })
    execFileSync('git', ['clone', bareRemote, seedWork], { env: gitEnv, stdio: 'ignore' })
    mkdirSync(join(seedWork, '.github'), { recursive: true })
    writeFileSync(
      join(seedWork, '.github/eggy.json'),
      JSON.stringify(
        {
          mainBranch: 'main',
          devBranch: 'dev',
          hotfixBranch: 'hotfix',
          reviewer: { provider: 'coderabbit', plan: 'free', autoReviewDrafts: false },
          tester: { provider: 'codecov', plan: 'free' }
        },
        null,
        2
      ),
      'utf8'
    )
    writeFileSync(join(seedWork, 'README.md'), '# Task Demo\n', 'utf8')
    execFileSync('git', ['add', '-A'], { cwd: seedWork, env: gitEnv })
    execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-m', 'chore: init commit'], {
      cwd: seedWork,
      env: gitEnv
    })
    execFileSync('git', ['push', 'origin', 'main'], { cwd: seedWork, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['checkout', '-b', 'dev'], { cwd: seedWork, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', 'origin', 'dev'], { cwd: seedWork, env: gitEnv, stdio: 'ignore' })

    // Clone into `localRepo` and install `.githooks` (including local `dev` merge-lock hooks!)
    execFileSync('git', ['clone', bareRemote, localRepo], { env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['config', 'user.name', 'Rendra'], { cwd: localRepo, env: gitEnv })
    execFileSync('git', ['config', 'user.email', 'maintainer@example.com'], { cwd: localRepo, env: gitEnv })
    execFileSync('git', ['config', 'commit.gpgsign', 'false'], { cwd: localRepo, env: gitEnv })
    mkdirSync(join(localRepo, '.githooks'), { recursive: true })
    writeFileSync(
      join(localRepo, '.githooks/pre-merge-commit'),
      renderPreMergeCommitHook('dev', ['hotfix']),
      { mode: 0o755 }
    )
    writeFileSync(
      join(localRepo, '.githooks/reference-transaction'),
      renderReferenceTransactionHook('dev', ['hotfix']),
      { mode: 0o755 }
    )
    execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { cwd: localRepo, env: gitEnv })
    execFileSync('git', ['checkout', '-b', 'dev', '--track', 'origin/dev'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })

    // Prepare 3 local branches to verify Step #9 pruning behavior:
    // 1. `chore/merged-stale`: pushed to `origin`, then deleted on `origin` -> MUST be deleted!
    execFileSync('git', ['checkout', '-b', 'chore/merged-stale'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    execFileSync('git', ['push', '--set-upstream', 'origin', 'chore/merged-stale'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    execFileSync('git', ['branch', '-D', 'chore/merged-stale'], {
      cwd: bareRemote,
      env: gitEnv,
      stdio: 'ignore'
    })

    // 2. `wip/unmerged-stale`: pushed to `origin`, deleted on `origin`, has unmerged commit -> MUST be preserved!
    execFileSync('git', ['checkout', '-b', 'wip/unmerged-stale', 'dev'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    writeFileSync(join(localRepo, 'keep-experiment.txt'), 'unmerged work\n', 'utf8')
    execFileSync('git', ['add', 'keep-experiment.txt'], { cwd: localRepo, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'chore: local unmerged work'], {
      cwd: localRepo,
      env: gitEnv
    })
    execFileSync('git', ['push', '--set-upstream', 'origin', 'wip/unmerged-stale'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    execFileSync('git', ['branch', '-D', 'wip/unmerged-stale'], {
      cwd: bareRemote,
      env: gitEnv,
      stdio: 'ignore'
    })

    // 3. `feat/brand-new-local`: never pushed to remote -> MUST be preserved!
    execFileSync('git', ['branch', 'feat/brand-new-local', 'dev'], { cwd: localRepo, env: gitEnv })

    // Switch onto an active work branch `feat/prev-work`
    execFileSync('git', ['checkout', '-b', 'feat/prev-work', 'dev'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })

    const taskEnv: NodeJS.ProcessEnv = {
      ...gitEnv,
      GITHUB_API_URL: apiOrigin,
      GITHUB_GRAPHQL_URL: `${apiOrigin}/graphql`,
      GITHUB_STATUS_URL: ''
    }

    // === TEST STEP #1: Conflict in working tree MUST abort immediately with resolve-conflict error ===
    writeFileSync(
      join(localRepo, 'README.md'),
      '<<<<<<< HEAD\n# Local\n=======\n# Remote\n>>>>>>> branch\n',
      'utf8'
    )
    const conflictErr: string[] = []
    const conflictCode = await runCli(
      ['task', 'feat', 'init aut', '--scope', 'auth', '--repo', 'mnrendra/task-demo'],
      {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => conflictErr.push(l)
      }
    )
    assert.equal(conflictCode, 1)
    assert.match(conflictErr.join('\n'), /Unresolved Git merge conflicts detected: README\.md/)
    assert.equal(createdIssues.length, 0, 'Must not create GitHub Issue when conflicts exist')

    // Clean up conflict and leave genuine unstaged + untracked work on `feat/prev-work` for Step #2 auto-stash!
    writeFileSync(join(localRepo, 'README.md'), '# Task Demo (WIP edit to be stashed)\n', 'utf8')
    writeFileSync(join(localRepo, 'scratch-notes.txt'), 'draft notes to be stashed\n', 'utf8')

    // External description file placed outside tracked git tree so stash doesn't touch it (and also test external file path!)
    const externalSpecPath = join(root, 'auth-issue-desc.md')
    const fullExternalDesc = [
      '## Objective',
      '',
      'Bootstrap authentication module with PKCE and session rotation.',
      '',
      '## Checklist',
      '- [ ] Token validation',
      '- [ ] Rate limiting'
    ].join('\n')
    writeFileSync(externalSpecPath, fullExternalDesc, 'utf8')

    // Advance remote `origin/dev` BEFORE running `eggy task feat` so Steps #6, #7, and #8 prove remote->local dev sync!
    const latestRemoteDevSha = advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'dev',
      filePath: 'UPSTREAM_DEV.md',
      content: 'Latest commit on remote dev!\n',
      message: 'chore: advance remote dev'
    })

    // === RUN FULL 10-STEP `eggy task feat "init aut" --scope auth --desc <external-file>` ===
    const taskOut: string[] = []
    const taskErr: string[] = []
    const taskCode = await runCli(
      [
        'task',
        'feat',
        'init aut',
        '--scope',
        'auth',
        '--desc',
        externalSpecPath,
        '--repo',
        'mnrendra/task-demo',
        '--json'
      ],
      {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => taskOut.push(l),
        stderr: (l) => taskErr.push(l)
      }
    )
    assert.equal(taskCode, 0, taskErr.join('\n'))
    const taskResult = JSON.parse(taskOut.join('\n')) as {
      issueTitle: string
      branchName: string
      devSha: string
      stashed: boolean
      issueLinkedToBranch: boolean
      assignedTo: string
      deletedLocalBranches: string[]
      preservedLocalBranches: Array<{ branch: string }>
      mandatoryTaskRules: Array<{ id: string; number: number }>
      issue: { number: number; title: string }
    }

    // Verify Steps #2..#10 outcomes!
    assert.equal(taskResult.stashed, true, 'Step #2 must auto-stash dirty working tree')
    assert.equal(taskResult.issueLinkedToBranch, true, 'Step #6 must strictly link Issue to created branch')
    assert.equal(
      existsSync(join(localRepo, 'scratch-notes.txt')),
      true,
      'Step #10 must automatically apply stashed uncommitted edits onto the newly checked-out remote task branch by default'
    )
    // Remove auto-carried scratch files so the subsequent push step commits only auth-login.ts
    rmSync(join(localRepo, 'scratch-notes.txt'), { force: true })
    execFileSync('git', ['checkout', '--', 'README.md'], { cwd: localRepo, env: gitEnv })

    // Step #4 & #5: Issue created with `feat(auth): init aut` + external file description + 5-rule Mandatory Eggy Task Checklist + assigned to `mnrendra`
    assert.equal(createdIssues.length, 1)
    assert.equal(createdIssues[0]!.title, 'feat(auth): init aut')
    assert.ok(
      createdIssues[0]!.body.startsWith(`${fullExternalDesc.trimEnd()}\n\n<!-- eggy-task-dod: v1 -->`),
      'Task Issue body must preserve user description and append Mandatory Eggy Task Checklist'
    )
    assert.match(createdIssues[0]!.body, /unit tests/i)
    assert.match(createdIssues[0]!.body, /README\.md/)
    assert.match(createdIssues[0]!.body, /eslint/i)
    assert.match(createdIssues[0]!.body, /security checks/i)
    assert.equal(taskResult.mandatoryTaskRules.length, 5)
    assert.equal(
      execFileSync('git', ['config', '--get', 'branch.feat/auth/init-aut.eggyTaskStrictRules'], {
        cwd: localRepo,
        env: gitEnv,
        encoding: 'utf8'
      }).trim(),
      'v1'
    )
    assert.deepEqual(createdIssues[0]!.assignees, ['mnrendra'])
    assert.equal(taskResult.assignedTo, 'mnrendra')

    // Step #6: Linked branch `feat/auth/init-aut` created on remote from latest `dev` SHA & strictly linked to Issue `I_1`
    assert.equal(linkedBranchInputs.length, 1)
    assert.equal(linkedBranchInputs[0]!.issueId, 'I_1')
    assert.equal(linkedBranchInputs[0]!.name, 'feat/auth/init-aut')
    assert.equal(linkedBranchInputs[0]!.oid, latestRemoteDevSha)

    // Step #7 & #8: Local `dev` is up-to-date with `origin/dev` AND `origin/feat/auth/init-aut` is fetched locally
    const localDevHead = execFileSync('git', ['rev-parse', 'refs/heads/dev'], {
      cwd: localRepo,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
    assert.equal(localDevHead, latestRemoteDevSha)
    assert.equal(existsSync(join(localRepo, 'UPSTREAM_DEV.md')), true)

    // Step #9: `chore/merged-stale` deleted; `wip/unmerged-stale` & `feat/brand-new-local` preserved!
    assert.deepEqual(taskResult.deletedLocalBranches, ['chore/merged-stale'])
    assert.deepEqual(
      taskResult.preservedLocalBranches.map((p) => p.branch),
      ['wip/unmerged-stale']
    )
    const remainingBranches = execFileSync(
      'git',
      ['for-each-ref', '--format=%(refname:short)', 'refs/heads'],
      { cwd: localRepo, env: gitEnv, encoding: 'utf8' }
    )
      .split(/\r?\n/)
      .filter(Boolean)
    assert.equal(remainingBranches.includes('chore/merged-stale'), false)
    assert.equal(remainingBranches.includes('wip/unmerged-stale'), true)
    assert.equal(remainingBranches.includes('feat/brand-new-local'), true)

    // Step #10: Active checked-out branch is `feat/auth/init-aut` (`Issue = Commit = Branch`)
    const activeBranch = execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], {
      cwd: localRepo,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
    assert.equal(activeBranch, 'feat/auth/init-aut')
    assert.equal(
      execFileSync('git', ['config', '--get', 'branch.feat/auth/init-aut.eggyTitle'], {
        cwd: localRepo,
        env: gitEnv,
        encoding: 'utf8'
      }).trim(),
      'feat(auth): init aut'
    )

    // Unset `eggyTitle` before running `eggy push` AND make an intermediate manual `git commit -m "wip"`
    // to prove:
    //  1. `deriveCommitTitleFromBranch('feat/auth/init-aut')` derives `feat(auth): init aut` 1-to-1 purely from the branch name, AND
    //  2. manual intermediate `wip` commits NEVER corrupt PR title or Issue matching, AND
    //  3. `--draft-only` and `--ready-only` work cleanly before full squash-merge!
    execFileSync('git', ['config', '--unset', 'branch.feat/auth/init-aut.eggyTitle'], {
      cwd: localRepo,
      env: gitEnv
    })

    // Test third-party `.githooks` trust guard on an untrusted clone
    const untrustedDir = mkdtempSync(join(tmpdir(), 'eggy-untrusted-hooks-'))
    try {
      execFileSync('git', ['init', '--initial-branch=main', untrustedDir], {
        env: gitEnv,
        stdio: 'ignore'
      })
      mkdirSync(join(untrustedDir, '.githooks'), { recursive: true })
      writeFileSync(join(untrustedDir, '.githooks/pre-commit'), '#!/bin/sh\nexit 0\n', {
        mode: 0o755
      })
      const untrustedRes = reinforceLocalBranchLocksAndTrustedHooks({
        repoRoot: untrustedDir,
        repoOwner: 'stranger-org',
        actorLogin: 'mnrendra',
        devBranch: 'dev'
      })
      assert.equal(untrustedRes.hooksActivated, false)
      assert.match(untrustedRes.untrustedHooksWarning || '', /Skipped auto-enabling '\.githooks'/)
    } finally {
      rmSync(untrustedDir, { recursive: true, force: true })
    }

    mkdirSync(join(localRepo, 'src'), { recursive: true })
    writeFileSync(join(localRepo, 'src/wip.ts'), 'export const wip = 1\n', 'utf8')
    execFileSync('git', ['add', 'src/wip.ts'], { cwd: localRepo, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'wip: local checkpoint before lunch'], {
      cwd: localRepo,
      env: gitEnv
    })
    writeFileSync(join(localRepo, 'src/auth.ts'), 'export const authReady = true\n', 'utf8')

    // 1) `--draft-only`: opens Draft PR `feat(auth): init aut` linked to Issue #1 and exits 0 immediately!
    const draftOut: string[] = []
    const draftCode = await runCli(
      ['push', '--repo', 'mnrendra/task-demo', '--draft-only', '--json'],
      {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => draftOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(draftCode, 0)
    const draftResult = JSON.parse(draftOut.join('\n')) as {
      status: string
      pullRequest: { title: string; draft: boolean; merged: boolean }
      issue: { number: number }
    }
    assert.equal(draftResult.status, 'draft-opened')
    assert.equal(draftResult.pullRequest.title, 'feat(auth): init aut')
    assert.equal(draftResult.pullRequest.draft, true)
    assert.equal(draftResult.issue.number, 1)

    // 2) `--ready-only`: runs Draft CI/Codecov, marks Ready for Review, passes CodeRabbit, and stops before merge!
    const readyOut: string[] = []
    const readyCode = await runCli(
      ['push', '--repo', 'mnrendra/task-demo', '--ready-only', '--poll-interval-ms', '25', '--json'],
      {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => readyOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(readyCode, 0)
    const readyResult = JSON.parse(readyOut.join('\n')) as {
      status: string
      pullRequest: { draft: boolean; merged: boolean }
    }
    assert.equal(readyResult.status, 'ready-for-review')
    assert.equal(readyResult.pullRequest.draft, false)
    assert.equal(readyResult.pullRequest.merged, false)

    // 3) Full `eggy push`: squash-merges into `dev` and syncs local workspace!
    const pushOut: string[] = []
    const pushErr: string[] = []
    const pushCode = await runCli(
      ['push', '--repo', 'mnrendra/task-demo', '--poll-interval-ms', '25', '--json'],
      {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => pushOut.push(l),
        stderr: (l) => pushErr.push(l)
      }
    )
    assert.equal(pushCode, 0, pushErr.join('\n'))
    const pushResult = JSON.parse(pushOut.join('\n')) as {
      status: string
      commitTitle: string
      issueAutoCreated: boolean
      issue: { number: number; title: string }
      pullRequest: { title: string; merged: boolean }
    }
    assert.equal(pushResult.status, 'merged')
    assert.equal(pushResult.commitTitle, 'feat(auth): init aut')
    assert.equal(pushResult.pullRequest.title, 'feat(auth): init aut')
    assert.equal(pushResult.issueAutoCreated, false)
    assert.equal(pushResult.issue.number, 1)

    // 4) Verify `--breaking` carries uncommitted WIP edits onto `feat-breaking/auth/drop-v1` and `--no-carry` keeps stash in `git stash list`!
    writeFileSync(join(localRepo, 'carried-wip.txt'), 'carried onto new branch!\n', 'utf8')
    const carryOut: string[] = []
    const carryCode = await runCli(
      [
        'task',
        'feat',
        'drop v1',
        '--scope',
        'auth',
        '--breaking',
        '--carry',
        '--repo',
        'mnrendra/task-demo',
        '--json'
      ],
      {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => carryOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(carryCode, 0)
    const carryRes = JSON.parse(carryOut.join('\n')) as {
      issueTitle: string
      branchName: string
      stashed: boolean
      stashCarried: boolean
    }
    assert.equal(carryRes.issueTitle, 'feat(auth)!: drop v1')
    assert.equal(carryRes.branchName, 'feat-breaking/auth/drop-v1')
    assert.equal(carryRes.stashed, true)
    assert.equal(carryRes.stashCarried, true)
    assert.equal(existsSync(join(localRepo, 'carried-wip.txt')), true)

    // Verify `--no-carry` stashes dirty changes without popping them onto the new branch
    const noCarryOut: string[] = []
    const noCarryCode = await runCli(
      [
        'task',
        'docs',
        'document no carry',
        '--no-carry',
        '--repo',
        'mnrendra/task-demo',
        '--json'
      ],
      {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => noCarryOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(noCarryCode, 0)
    const noCarryRes = JSON.parse(noCarryOut.join('\n')) as {
      stashed: boolean
      stashCarried: boolean
    }
    assert.equal(noCarryRes.stashed, true)
    assert.equal(noCarryRes.stashCarried, false)
    assert.equal(existsSync(join(localRepo, 'carried-wip.txt')), false)
    const stashListNoCarry = execFileSync('git', ['stash', 'list'], {
      cwd: localRepo,
      env: gitEnv,
      encoding: 'utf8'
    })
    assert.match(stashListNoCarry, /eggy: auto-stash before docs\/document-no-carry/)

    // 5) Verify `eggy task chore "<title>" --desc "<desc>"` branches `chore/*` from `dev`
    const choreOut: string[] = []
    const choreCode = await runCli(
      [
        'task',
        'chore',
        'refresh ci cache',
        '--desc',
        'Speed up pnpm cache restore',
        '--repo',
        'mnrendra/task-demo',
        '--json'
      ],
      {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => choreOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(choreCode, 0)
    const choreRes = JSON.parse(choreOut.join('\n')) as {
      baseBranch: string
      baseSource: string
      branchName: string
      issueTitle: string
    }
    assert.equal(choreRes.baseSource, 'dev')
    assert.equal(choreRes.baseBranch, 'dev')
    assert.equal(choreRes.branchName, 'chore/refresh-ci-cache')
    assert.equal(choreRes.issueTitle, 'chore: refresh ci cache')

    // 6) Verify `eggy task fix "<title>" --desc "<desc>"` defaults to creating `fix/*` from `dev`!
    const fixDevOut: string[] = []
    const fixDevCode = await runCli(
      [
        'task',
        'fix',
        'resolve session skew',
        '--desc',
        'Clamp OAuth clock skew tolerance',
        '--repo',
        'mnrendra/task-demo',
        '--json'
      ],
      {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => fixDevOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(fixDevCode, 0)
    const fixDevRes = JSON.parse(fixDevOut.join('\n')) as {
      baseBranch: string
      baseSource: string
      branchName: string
      issueTitle: string
    }
    assert.equal(fixDevRes.baseSource, 'dev')
    assert.equal(fixDevRes.baseBranch, 'dev')
    assert.equal(fixDevRes.branchName, 'fix/resolve-session-skew')
    assert.equal(fixDevRes.issueTitle, 'fix: resolve session skew')

    // 7) Reject `--hotfix` and `--release` on non-`fix` conventions (`eggy task feat`, `eggy task chore`)
    const badHotfixErr: string[] = []
    assert.equal(
      await runCli(['task', 'feat', 'illegal hotfix feat', '--hotfix', '--repo', 'mnrendra/task-demo'], {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => badHotfixErr.push(l)
      }),
      1
    )
    assert.match(badHotfixErr.join('\n'), /only available for 'eggy task fix'/)

    const badReleaseErr: string[] = []
    assert.equal(
      await runCli(['task', 'chore', 'illegal release chore', '--release', '--repo', 'mnrendra/task-demo'], {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => badReleaseErr.push(l)
      }),
      1
    )
    assert.match(badReleaseErr.join('\n'), /only available for 'eggy task fix'/)

    // 8) Verify `eggy task fix "<title>" --hotfix` creates `fix/*` from `hotfix` (auto-created from `main`)!
    const mainSha = execFileSync('git', ['rev-parse', 'refs/heads/main'], {
      cwd: bareRemote,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
    const fixHotfixOut: string[] = []
    const fixHotfixCode = await runCli(
      [
        'task',
        'fix',
        'urgent token leak patch',
        '--hotfix',
        '--desc',
        'Patch production token leak',
        '--repo',
        'mnrendra/task-demo',
        '--json'
      ],
      {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => fixHotfixOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(fixHotfixCode, 0)
    const fixHotfixRes = JSON.parse(fixHotfixOut.join('\n')) as {
      baseBranch: string
      baseSource: string
      branchName: string
      devSha: string
    }
    assert.equal(fixHotfixRes.baseSource, 'hotfix')
    assert.equal(fixHotfixRes.baseBranch, 'hotfix/v0.1.0')
    assert.equal(fixHotfixRes.branchName, 'fix/urgent-token-leak-patch')
    assert.equal(fixHotfixRes.devSha, mainSha)

    // 9) Create a staged `release/v0.1.0` branch from `dev` on bareRemote, then verify BOTH:
    //    a) `eggy task fix "<title>" --release` creates `fix/*` from `release/v0.1.0`, AND
    //    b) interactive `eggy task` (0 args) selecting `'fix --release'` and `'fix --hotfix'` and `'feat'`!
    const devHeadNow = execFileSync('git', ['rev-parse', 'refs/heads/dev'], {
      cwd: bareRemote,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
    execFileSync('git', ['update-ref', 'refs/heads/release/v0.1.0', devHeadNow], {
      cwd: bareRemote,
      env: gitEnv
    })

    const fixReleaseOut: string[] = []
    const fixReleaseCode = await runCli(
      [
        'task',
        'fix',
        'uat modal focus trap',
        '--release',
        '--desc',
        'Fix focus trap on UAT release',
        '--repo',
        'mnrendra/task-demo',
        '--json'
      ],
      {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => fixReleaseOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(fixReleaseCode, 0)
    const fixReleaseRes = JSON.parse(fixReleaseOut.join('\n')) as {
      baseBranch: string
      baseSource: string
      branchName: string
      devSha: string
    }
    assert.equal(fixReleaseRes.baseSource, 'release')
    assert.equal(fixReleaseRes.baseBranch, 'release/v0.1.0')
    assert.equal(fixReleaseRes.branchName, 'fix/uat-modal-focus-trap')
    assert.equal(fixReleaseRes.devSha, devHeadNow)

    // 10) Interactive `eggy task` (typing `eggy task` + Enter -> selecting `fix --release`, `fix --hotfix`, and `feat`)
    const interactiveRelOut: string[] = []
    const interactiveRelCode = await runCli(['task', '--repo', 'mnrendra/task-demo', '--json'], {
      cwd: localRepo,
      env: taskEnv,
      exec: realGitExec,
      readGhCliToken: () => TOKEN,
      prompter: createStaticPrompter({
        'Select task type': 'fix --release',
        'Task title': 'interactive uat fix',
        'Task description': 'Created from interactive eggy task menu'
      }),
      stdout: (l) => interactiveRelOut.push(l),
      stderr: () => {}
    })
    assert.equal(interactiveRelCode, 0)
    const interactiveRelRes = JSON.parse(interactiveRelOut.join('\n')) as {
      baseBranch: string
      baseSource: string
      branchName: string
      issueTitle: string
    }
    assert.equal(interactiveRelRes.baseSource, 'release')
    assert.equal(interactiveRelRes.baseBranch, 'release/v0.1.0')
    assert.equal(interactiveRelRes.branchName, 'fix/interactive-uat-fix')
    assert.equal(interactiveRelRes.issueTitle, 'fix: interactive uat fix')

    const interactiveHotfixOut: string[] = []
    const interactiveHotfixCode = await runCli(['task', '--repo', 'mnrendra/task-demo', '--json'], {
      cwd: localRepo,
      env: taskEnv,
      exec: realGitExec,
      readGhCliToken: () => TOKEN,
      prompter: createStaticPrompter({
        'Select task type': 'fix --hotfix',
        'Task title': 'interactive hotfix patch'
      }),
      stdout: (l) => interactiveHotfixOut.push(l),
      stderr: () => {}
    })
    assert.equal(interactiveHotfixCode, 0)
    const interactiveHotfixRes = JSON.parse(interactiveHotfixOut.join('\n')) as {
      baseBranch: string
      baseSource: string
      branchName: string
    }
    assert.equal(interactiveHotfixRes.baseSource, 'hotfix')
    assert.equal(interactiveHotfixRes.baseBranch, 'hotfix/v0.1.0')
    assert.equal(interactiveHotfixRes.branchName, 'fix/interactive-hotfix-patch')
  } finally {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
    rmSync(root, { recursive: true, force: true })
  }
})

test('TODO 5 hardening: resolveTaskDescription blocks secret/BiDi/system-path exfiltration & bare-word LICENSE slurping, blocks --breaking + --hotfix, and supports eggy task --dry-run', async () => {
  const sb = mkdtempSync(join(tmpdir(), 'eggy-task-todo5-'))
  try {
    writeFileSync(join(sb, 'LICENSE'), 'MIT LICENSE FULL TEXT SHOULD NOT BE SLURPED\n', 'utf8')
    writeFileSync(join(sb, 'spec.md'), 'Clean Markdown task specification.\n', 'utf8')
    writeFileSync(
      join(sb, 'leaked.md'),
      '-----BEGIN OPENSSH PRIVATE KEY-----\nsecret\n-----END OPENSSH PRIVATE KEY-----\n',
      'utf8'
    )

    // 1. Bare word `--desc "LICENSE"` MUST stay inline text rather than implicitly reading ./LICENSE!
    const bareLicense = resolveTaskDescription({ description: 'LICENSE', cwd: sb })
    assert.equal(bareLicense.sourceFile, null)
    assert.equal(bareLicense.description, 'LICENSE')

    // 2. Explicit `.md` file path still loads cleanly when safe
    const mdSpec = resolveTaskDescription({ description: 'spec.md', cwd: sb })
    assert.ok(mdSpec.sourceFile?.endsWith('spec.md'))
    assert.equal(mdSpec.description.trim(), 'Clean Markdown task specification.')

    // 3. Private keys, GitHub tokens, Trojan-Source BiDi Unicode, & system `/etc/...` paths fail closed!
    assert.throws(
      () => resolveTaskDescription({ descriptionFile: 'leaked.md', cwd: sb }),
      /Potential secret, private key, or API token detected/
    )
    assert.throws(
      () =>
        resolveTaskDescription({
          description: `Token leak ghp_${'A'.repeat(36)} in issue body`,
          cwd: sb
        }),
      /Potential secret, private key, or API token detected/
    )
    assert.throws(
      () => resolveTaskDescription({ description: 'Trojan \u202E source attack', cwd: sb }),
      /Bidirectional Unicode Trojan Source/
    )
    assert.throws(
      () => resolveTaskDescription({ descriptionFile: '/etc/hosts', cwd: sb }),
      /Refusing to read system file/
    )

    // 4. `--breaking` + `--hotfix` fails closed upfront before any network calls
    const conflictErr: string[] = []
    assert.equal(
      await runCli(['task', 'fix', 'urgent patch', '--hotfix', '--breaking'], {
        cwd: sb,
        stdout: () => {},
        stderr: (l) => conflictErr.push(l)
      }),
      1
    )
    assert.match(
      conflictErr.join('\n'),
      /Breaking changes \(--breaking\) cannot target 'hotfix'/
    )

    // 5. `eggy task --dry-run --json` previews planned Issue title & branch with zero network calls
    execFileSync('git', ['init', '-b', 'dev'], { cwd: sb })
    execFileSync(
      'git',
      ['remote', 'add', 'origin', 'https://github.com/mnrendra/task-dry.git'],
      { cwd: sb }
    )
    const dryOut: string[] = []
    const dryErr: string[] = []
    const dryCode = await runCli(
      [
        'task',
        'feat',
        'oauth pkce login',
        '--scope',
        'auth',
        '--repo',
        'mnrendra/task-dry',
        '--dry-run',
        '--json'
      ],
      {
        cwd: sb,
        stdout: (l) => dryOut.push(l),
        stderr: (l) => dryErr.push(l)
      }
    )
    assert.equal(dryCode, 0, dryErr.join('\n'))
    const dryJson = JSON.parse(dryOut.join('\n')) as {
      dryRun: boolean
      issueTitle: string
      branchName: string
      baseBranch: string
    }
    assert.equal(dryJson.dryRun, true)
    assert.equal(dryJson.issueTitle, 'feat(auth): oauth pkce login')
    assert.equal(dryJson.branchName, 'feat/auth/oauth-pkce-login')
    assert.equal(dryJson.baseBranch, 'dev')
  } finally {
    rmSync(sb, { recursive: true, force: true })
  }
})

test('Strict SOP Enforcement: single-string headers, --dev-branch staging ban, release/hotfix context routing onto dev + local pruning, eggy-task-base marker, and idempotent create-or-checkout', async () => {
  const root = mkdtempSync(join(tmpdir(), 'eggy-task-strict-sop-'))
  const bareRemote = join(root, 'remote.git')
  const seedWork = join(root, 'seed')
  const localRepo = join(root, 'local')

  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Rendra',
    GIT_AUTHOR_EMAIL: 'maintainer@example.com',
    GIT_COMMITTER_NAME: 'Rendra',
    GIT_COMMITTER_EMAIL: 'maintainer@example.com',
    GIT_CONFIG_NOSYSTEM: '1'
  }

  const realGitExec: ExecRunner = (cmd, args, opts) =>
    execFileSync(cmd, args, {
      cwd: opts?.cwd,
      env: { ...gitEnv, ...opts?.env },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    })

  const createdIssues: Array<{
    number: number
    node_id: string
    title: string
    body: string
    assignees: string[]
  }> = []
  let simulateWebhookRaceToDev = false

  const server = createServer(async (req, res) => {
    const url = req.url || '/'
    const method = (req.method || 'GET').toUpperCase()
    const body =
      method === 'POST' || method === 'PATCH' || method === 'PUT' ? await readJsonBody(req) : null

    if (url === '/rate_limit') return sendJson(res, 200, {})
    if (url === '/user') {
      return sendJson(
        res,
        200,
        { id: 1001, node_id: 'U_1001', login: 'mnrendra', name: 'Rendra', type: 'User' },
        { 'x-oauth-scopes': 'repo, read:org, workflow' }
      )
    }

    if (url === '/graphql' && method === 'POST') {
      const gql = body as {
        query?: string
        variables?: {
          input?: { repositoryId?: string; issueId: string; oid: string; name: string }
        }
      }
      const q = gql?.query || ''
      if (q.includes('viewer')) {
        return sendJson(res, 200, { data: { viewer: { login: 'mnrendra' } } })
      }
      if (q.includes('repository(owner:')) {
        return sendJson(res, 200, { data: { repository: { id: 'R_901' } } })
      }
      if (q.includes('createLinkedBranch') && gql.variables?.input) {
        if (simulateWebhookRaceToDev) {
          // Simulate GitHub App webhook having already raced and created the branch from `dev`
          const devShaNow = execFileSync('git', ['rev-parse', 'refs/heads/dev'], {
            cwd: bareRemote,
            env: gitEnv,
            encoding: 'utf8'
          }).trim()
          execFileSync(
            'git',
            ['update-ref', `refs/heads/${gql.variables.input.name}`, devShaNow],
            { cwd: bareRemote, env: gitEnv }
          )
          return sendJson(res, 200, {
            data: {
              createLinkedBranch: {
                linkedBranch: { ref: { name: gql.variables.input.name } }
              }
            }
          })
        }
        execFileSync(
          'git',
          ['update-ref', `refs/heads/${gql.variables.input.name}`, gql.variables.input.oid],
          { cwd: bareRemote, env: gitEnv }
        )
        return sendJson(res, 200, {
          data: {
            createLinkedBranch: {
              linkedBranch: { ref: { name: gql.variables.input.name } }
            }
          }
        })
      }
      return sendJson(res, 200, { data: {} })
    }

    const matchingRefMatch = url.match(
      /^\/repos\/mnrendra\/sop-demo\/git\/matching-refs\/heads\/(.+)$/
    )
    if (matchingRefMatch && method === 'GET') {
      const prefix = decodeURIComponent(matchingRefMatch[1]!)
      const refsOut = execFileSync(
        'git',
        ['for-each-ref', '--format=%(refname)|%(objectname)', `refs/heads/${prefix}*`],
        { cwd: bareRemote, env: gitEnv, encoding: 'utf8' }
      )
      const items = refsOut
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => {
          const [ref = '', sha = ''] = line.split('|')
          return { ref, object: { sha } }
        })
      return sendJson(res, 200, items)
    }

    const refGetMatch = url.match(/^\/repos\/mnrendra\/sop-demo\/git\/ref\/heads\/(.+)$/)
    if (refGetMatch && method === 'GET') {
      const branch = decodeURIComponent(refGetMatch[1]!)
      try {
        const sha = execFileSync('git', ['rev-parse', `refs/heads/${branch}`], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore']
        }).trim()
        return sendJson(res, 200, { ref: `refs/heads/${branch}`, object: { sha } })
      } catch {
        return sendJson(res, 404, { message: 'Not Found' })
      }
    }

    const refPatchMatch = url.match(/^\/repos\/mnrendra\/sop-demo\/git\/refs\/heads\/(.+)$/)
    if (refPatchMatch && method === 'PATCH') {
      const branch = decodeURIComponent(refPatchMatch[1]!)
      const payload = body as { sha: string }
      execFileSync('git', ['update-ref', `refs/heads/${branch}`, payload.sha], {
        cwd: bareRemote,
        env: gitEnv
      })
      return sendJson(res, 200, { ref: `refs/heads/${branch}`, object: { sha: payload.sha } })
    }

    const cmpMatch = url.match(/^\/repos\/mnrendra\/sop-demo\/compare\/(.+?)\.\.\.(.+)$/)
    if (cmpMatch && method === 'GET') {
      const baseB = decodeURIComponent(cmpMatch[1]!)
      const headB = decodeURIComponent(cmpMatch[2]!)
      const ahead = Number(
        execFileSync('git', ['rev-list', '--count', `refs/heads/${baseB}..refs/heads/${headB}`], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8'
        }).trim()
      )
      const behind = Number(
        execFileSync('git', ['rev-list', '--count', `refs/heads/${headB}..refs/heads/${baseB}`], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8'
        }).trim()
      )
      return sendJson(res, 200, { ahead_by: ahead, behind_by: behind })
    }

    if (url === '/repos/mnrendra/sop-demo/issues' && method === 'POST') {
      const payload = body as { title: string; body: string }
      const num = createdIssues.length + 1
      const issue = {
        number: num,
        node_id: `I_SOP_${num}`,
        title: payload.title,
        body: payload.body,
        assignees: [] as string[]
      }
      createdIssues.push(issue)
      return sendJson(res, 201, {
        ...issue,
        html_url: `https://github.com/mnrendra/sop-demo/issues/${num}`
      })
    }

    const issuePatchMatch = url.match(/^\/repos\/mnrendra\/sop-demo\/issues\/(\d+)$/)
    if (issuePatchMatch && method === 'PATCH') {
      const num = Number(issuePatchMatch[1])
      const payload = body as { body?: string; title?: string }
      const found = createdIssues.find((it) => it.number === num)
      if (found) {
        if (typeof payload.body === 'string') found.body = payload.body
        if (typeof payload.title === 'string') found.title = payload.title
      }
      return sendJson(res, 200, found ?? { number: num })
    }

    if (url.startsWith('/repos/mnrendra/sop-demo/issues?state=open') && method === 'GET') {
      return sendJson(
        res,
        200,
        createdIssues.map((it) => ({
          ...it,
          state: 'open',
          html_url: `https://github.com/mnrendra/sop-demo/issues/${it.number}`
        }))
      )
    }

    const assignMatch = url.match(/^\/repos\/mnrendra\/sop-demo\/issues\/(\d+)\/assignees$/)
    if (assignMatch && method === 'POST') {
      const num = Number(assignMatch[1])
      const assignees = ((body as { assignees?: string[] })?.assignees ?? []).slice()
      const issue = createdIssues.find((it) => it.number === num)
      if (issue) issue.assignees = assignees
      return sendJson(res, 201, { number: num, assignees: assignees.map((login) => ({ login })) })
    }

    if (url.startsWith('/repos/mnrendra/sop-demo/pulls?state=open') && method === 'GET') {
      return sendJson(res, 200, [])
    }

    return sendJson(res, 404, { message: 'Not Found' })
  })

  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', () => resolveListen()))
  const addr = server.address() as { port: number }
  const apiOrigin = `http://127.0.0.1:${addr.port}`

  try {
    execFileSync('git', ['init', '--bare', '--initial-branch=main', bareRemote], {
      env: gitEnv,
      stdio: 'ignore'
    })
    execFileSync('git', ['clone', bareRemote, seedWork], { env: gitEnv, stdio: 'ignore' })
    mkdirSync(join(seedWork, '.github'), { recursive: true })
    writeFileSync(
      join(seedWork, '.github/eggy.json'),
      JSON.stringify(
        {
          mainBranch: 'main',
          devBranch: 'dev',
          releaseBranch: 'release/v*',
          hotfixBranch: 'hotfix/v*'
        },
        null,
        2
      ),
      'utf8'
    )
    writeFileSync(join(seedWork, 'README.md'), '# SOP Demo\n', 'utf8')
    execFileSync('git', ['add', '-A'], { cwd: seedWork, env: gitEnv })
    execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-m', 'chore: init commit'], {
      cwd: seedWork,
      env: gitEnv
    })
    execFileSync('git', ['push', 'origin', 'main'], { cwd: seedWork, env: gitEnv, stdio: 'ignore' })
    const mainSha = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: seedWork,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()

    execFileSync('git', ['checkout', '-b', 'dev'], { cwd: seedWork, env: gitEnv, stdio: 'ignore' })
    writeFileSync(join(seedWork, 'DEV_ONLY.md'), 'unreleased dev work\n', 'utf8')
    execFileSync('git', ['add', '-A'], { cwd: seedWork, env: gitEnv })
    execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-m', 'feat: initial dev work'], {
      cwd: seedWork,
      env: gitEnv
    })
    execFileSync('git', ['push', 'origin', 'dev'], { cwd: seedWork, env: gitEnv, stdio: 'ignore' })
    const devSha = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: seedWork,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()

    // Cut `release/v0.2.0` from `mainSha` (so `release/v0.2.0` is distinct from `devSha`!) and `hotfix/v0.2.1` from `mainSha`
    execFileSync('git', ['update-ref', 'refs/heads/release/v0.2.0', mainSha], {
      cwd: bareRemote,
      env: gitEnv
    })
    execFileSync('git', ['update-ref', 'refs/heads/hotfix/v0.2.1', mainSha], {
      cwd: bareRemote,
      env: gitEnv
    })

    execFileSync('git', ['clone', bareRemote, localRepo], { env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['config', 'user.name', 'Rendra'], { cwd: localRepo, env: gitEnv })
    execFileSync('git', ['config', 'user.email', 'maintainer@example.com'], { cwd: localRepo, env: gitEnv })
    execFileSync('git', ['config', 'commit.gpgsign', 'false'], { cwd: localRepo, env: gitEnv })
    execFileSync('git', ['checkout', '-b', 'dev', '--track', 'origin/dev'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })

    const taskEnv: NodeJS.ProcessEnv = {
      ...gitEnv,
      GITHUB_API_URL: apiOrigin,
      GITHUB_GRAPHQL_URL: `${apiOrigin}/graphql`,
      GITHUB_STATUS_URL: ''
    }

    // 1. `--dev-branch` targeting `release/v0.2.0`, `hotfix/v0.2.1`, `main`, or `chore/dependabot` MUST be rejected!
    for (const forbiddenDev of ['release/v0.2.0', 'hotfix/v0.2.1', 'main', 'chore/dependabot']) {
      const badDevErr: string[] = []
      const badDevCode = await runCli(
        ['task', 'feat', 'sneak onto staging', '--dev-branch', forbiddenDev, '--repo', 'mnrendra/sop-demo'],
        {
          cwd: localRepo,
          env: taskEnv,
          exec: realGitExec,
          readGhCliToken: () => TOKEN,
          stdout: () => {},
          stderr: (l) => badDevErr.push(l)
        }
      )
      assert.equal(badDevCode, 1, `Expected --dev-branch '${forbiddenDev}' to be rejected`)
      assert.match(badDevErr.join('\n'), /Invalid --dev-branch/)
    }

    // 2. Single-string Conventional Commit header (`eggy task "feat(ui): build billing page"`) WHILE checked out on `release/v0.2.0`:
    //    - Routes to `dev` (`devSha`, NOT `release/v0.2.0`!),
    //    - Creates 1:1 Issue `feat(ui): build billing page`,
    //    - Checks out `feat/ui/build-billing-page` from `origin/dev`,
    //    - Prunes local `release/v0.2.0`!
    execFileSync('git', ['checkout', '-b', 'release/v0.2.0', '--track', 'origin/release/v0.2.0'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    const featFromRelOut: string[] = []
    const featFromRelErr: string[] = []
    const featFromRelCode = await runCli(
      ['task', 'feat(ui): build billing page', '--repo', 'mnrendra/sop-demo', '--json'],
      {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => featFromRelOut.push(l),
        stderr: (l) => featFromRelErr.push(l)
      }
    )
    assert.equal(featFromRelCode, 0, featFromRelErr.join('\n'))
    const featFromRelRes = JSON.parse(featFromRelOut.join('\n')) as {
      baseBranch: string
      baseSource: string
      branchName: string
      issueTitle: string
      devSha: string
      deletedLocalBranches: string[]
    }
    assert.equal(featFromRelRes.baseSource, 'dev')
    assert.equal(featFromRelRes.baseBranch, 'dev')
    assert.equal(featFromRelRes.branchName, 'feat/ui/build-billing-page')
    assert.equal(featFromRelRes.issueTitle, 'feat(ui): build billing page')
    assert.equal(featFromRelRes.devSha, devSha)
    assert.equal(existsSync(join(localRepo, 'DEV_ONLY.md')), true)
    assert.ok(
      featFromRelRes.deletedLocalBranches.includes('release/v0.2.0'),
      'Local release/v0.2.0 must be pruned after switching to feat/ui/build-billing-page'
    )

    // 3. `eggy task "feat!: redesign auth"` WHILE checked out on `hotfix/v0.2.1` -> routes to `dev` and prunes local `hotfix/v0.2.1`!
    execFileSync('git', ['checkout', '-b', 'hotfix/v0.2.1', '--track', 'origin/hotfix/v0.2.1'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    const breakingFromHfOut: string[] = []
    const breakingFromHfCode = await runCli(
      ['task', 'feat!: redesign auth', '--repo', 'mnrendra/sop-demo', '--json'],
      {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => breakingFromHfOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(breakingFromHfCode, 0)
    const breakingFromHfRes = JSON.parse(breakingFromHfOut.join('\n')) as {
      baseBranch: string
      branchName: string
      issueTitle: string
      breaking: boolean
      deletedLocalBranches: string[]
    }
    assert.equal(breakingFromHfRes.baseBranch, 'dev')
    assert.equal(breakingFromHfRes.breaking, true)
    assert.equal(breakingFromHfRes.branchName, 'feat-breaking/redesign-auth')
    assert.equal(breakingFromHfRes.issueTitle, 'feat!: redesign auth')
    assert.ok(
      breakingFromHfRes.deletedLocalBranches.includes('hotfix/v0.2.1'),
      'Local hotfix/v0.2.1 must be pruned after switching to feat-breaking/redesign-auth'
    )

    // 4. 2-arg redundant matching prefix (`eggy task feat "feat: add audit export"`) + Idempotent re-run when `feat/add-audit-export` ALREADY exists remotely!
    const twoArgOut1: string[] = []
    assert.equal(
      await runCli(
        ['task', 'feat', 'feat: add audit export', '--repo', 'mnrendra/sop-demo', '--json'],
        {
          cwd: localRepo,
          env: taskEnv,
          exec: realGitExec,
          readGhCliToken: () => TOKEN,
          stdout: (l) => twoArgOut1.push(l),
          stderr: () => {}
        }
      ),
      0
    )
    const twoArgRes1 = JSON.parse(twoArgOut1.join('\n')) as {
      branchName: string
      issueTitle: string
      issue: { number: number }
    }
    assert.equal(twoArgRes1.branchName, 'feat/add-audit-export')
    assert.equal(twoArgRes1.issueTitle, 'feat: add audit export')

    // Switch back to `dev`, then run `eggy task "feat: add audit export"` AGAIN -> idempotently reuses Issue and checks out `feat/add-audit-export` without crashing!
    execFileSync('git', ['checkout', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
    const idempOut: string[] = []
    const idempErr: string[] = []
    assert.equal(
      await runCli(['task', 'feat: add audit export', '--repo', 'mnrendra/sop-demo', '--json'], {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => idempOut.push(l),
        stderr: (l) => idempErr.push(l)
      }),
      0,
      idempErr.join('\n')
    )
    const idempRes = JSON.parse(idempOut.join('\n')) as {
      branchName: string
      branchReused?: boolean
      issueReused: boolean
      issue: { number: number }
    }
    assert.equal(idempRes.branchName, 'feat/add-audit-export')
    assert.equal(idempRes.branchReused, true)
    assert.equal(idempRes.issueReused, true)
    assert.equal(idempRes.issue.number, twoArgRes1.issue.number)

    // 5. `eggy task fix "..." --release` embeds `<!-- eggy-task-base: release/v0.2.0 -->` in Issue body AND recovers if a 200ms webhook raced and branched from `dev`!
    simulateWebhookRaceToDev = true
    const relFixOut: string[] = []
    const relFixErr: string[] = []
    assert.equal(
      await runCli(
        [
          'task',
          'fix',
          'patch uat safari crash',
          '--release',
          '--desc',
          'Guard Safari NullPointer',
          '--repo',
          'mnrendra/sop-demo',
          '--json'
        ],
        {
          cwd: localRepo,
          env: taskEnv,
          exec: realGitExec,
          readGhCliToken: () => TOKEN,
          stdout: (l) => relFixOut.push(l),
          stderr: (l) => relFixErr.push(l)
        }
      ),
      0,
      relFixErr.join('\n')
    )
    simulateWebhookRaceToDev = false
    const relFixRes = JSON.parse(relFixOut.join('\n')) as {
      baseBranch: string
      branchName: string
      issue: { number: number }
    }
    assert.equal(relFixRes.baseBranch, 'release/v0.2.0')
    const relFixIssue = createdIssues.find((it) => it.number === relFixRes.issue.number)!
    assert.ok(
      relFixIssue.body.startsWith(
        '<!-- eggy-task-base: release/v0.2.0 -->\nGuard Safari NullPointer\n\n<!-- eggy-task-dod: v1 -->'
      ),
      `Expected release task base marker + user description + 5-rule mandatory checklist, got:\n${relFixIssue.body}`
    )
    const checkedOutHeadSha = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: localRepo,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
    assert.equal(
      checkedOutHeadSha,
      mainSha,
      'Must align raced remote fix/* branch from devSha back to release/v0.2.0 SHA (mainSha)'
    )
    assert.equal(
      execFileSync('git', ['config', '--get', 'branch.fix/patch-uat-safari-crash.eggyBase'], {
        cwd: localRepo,
        env: gitEnv,
        encoding: 'utf8'
      }).trim(),
      'release/v0.2.0'
    )

    // 6. Context-aware `fix`: standing directly on `release/v0.2.0` and running `eggy task "fix: fix uat button"` WITHOUT `--release` auto-targets `release/v0.2.0` and prunes local `release/v0.2.0`!
    execFileSync('git', ['checkout', '-b', 'release/v0.2.0', '--track', 'origin/release/v0.2.0'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    const autoRelFixOut: string[] = []
    assert.equal(
      await runCli(['task', 'fix: fix uat button', '--repo', 'mnrendra/sop-demo', '--json'], {
        cwd: localRepo,
        env: taskEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => autoRelFixOut.push(l),
        stderr: () => {}
      }),
      0
    )
    const autoRelFixRes = JSON.parse(autoRelFixOut.join('\n')) as {
      baseBranch: string
      baseSource: string
      deletedLocalBranches: string[]
      issue: { number: number }
    }
    assert.equal(autoRelFixRes.baseSource, 'release')
    assert.equal(autoRelFixRes.baseBranch, 'release/v0.2.0')
    assert.ok(autoRelFixRes.deletedLocalBranches.includes('release/v0.2.0'))
    const autoRelIssue = createdIssues.find((it) => it.number === autoRelFixRes.issue.number)!
    assert.match(autoRelIssue.body, /^<!-- eggy-task-base: release\/v0\.2\.0 -->\n/)

    // 7. `--cherry-pick` escape hatch: rejects dev target, rejects `feat:` commits, and cleanly backports a non-breaking `fix:` commit onto `release/v0.2.0`!
    execFileSync('git', ['checkout', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
    writeFileSync(join(localRepo, 'patch-only.txt'), 'patched\n', 'utf8')
    execFileSync('git', ['add', 'patch-only.txt'], { cwd: localRepo, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'fix: isolated release patch'], { cwd: localRepo, env: gitEnv })
    const fixOnlySha = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: localRepo,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
    execFileSync('git', ['push', 'origin', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })

    const devCpErr: string[] = []
    assert.equal(
      await runCli(
        ['task', 'fix', 'bad dev cherry pick', '--cherry-pick', fixOnlySha, '--repo', 'mnrendra/sop-demo'],
        {
          cwd: localRepo,
          env: taskEnv,
          exec: realGitExec,
          readGhCliToken: () => TOKEN,
          stdout: () => {},
          stderr: (l) => devCpErr.push(l)
        }
      ),
      1
    )
    assert.match(devCpErr.join('\n'), /--cherry-pick.*strictly restricted/i)

    const featCpErr: string[] = []
    assert.equal(
      await runCli(
        ['task', 'fix', 'sneak feat cherry pick', '--release', '--cherry-pick', devSha, '--repo', 'mnrendra/sop-demo'],
        {
          cwd: localRepo,
          env: taskEnv,
          exec: realGitExec,
          readGhCliToken: () => TOKEN,
          stdout: () => {},
          stderr: (l) => featCpErr.push(l)
        }
      ),
      1
    )
    assert.match(featCpErr.join('\n'), /Refusing '--cherry-pick' of commit.*strictly accepts non-breaking 'fix' commits only/i)

    const validCpOut: string[] = []
    const validCpErr: string[] = []
    assert.equal(
      await runCli(
        [
          'task',
          'fix',
          'backport isolated patch',
          '--release',
          '--cherry-pick',
          fixOnlySha,
          '--repo',
          'mnrendra/sop-demo',
          '--json'
        ],
        {
          cwd: localRepo,
          env: taskEnv,
          exec: realGitExec,
          readGhCliToken: () => TOKEN,
          stdout: (l) => validCpOut.push(l),
          stderr: (l) => validCpErr.push(l)
        }
      ),
      0,
      validCpErr.join('\n')
    )
    const validCpRes = JSON.parse(validCpOut.join('\n')) as {
      baseBranch: string
      branchName: string
      cherryPickedCommits?: string[]
      warnings: string[]
    }
    assert.equal(validCpRes.baseBranch, 'release/v0.2.0')
    assert.equal(validCpRes.branchName, 'fix/backport-isolated-patch')
    assert.deepEqual(validCpRes.cherryPickedCommits, [fixOnlySha])
    assert.ok(validCpRes.warnings.some((w) => w.includes('NOT RECOMMENDED')))
    assert.equal(existsSync(join(localRepo, 'patch-only.txt')), true)
    assert.equal(existsSync(join(localRepo, 'DEV_ONLY.md')), false, 'Cherry-pick must NOT bring unreleased dev features')
  } finally {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
    rmSync(root, { recursive: true, force: true })
  }
})
