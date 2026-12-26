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
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import {
  buildCodeRabbitYamlContent,
  deriveCommitTitleFromBranch,
  isVerifiedCodeRabbitBotUser,
  parseGitHubRepoFromRemoteUrl,
  renderPreMergeCommitHook,
  renderReferenceTransactionHook,
  runCli,
  runPushWorkflow,
  validateExplicitPushTitle,
  validateWorkBranchForPush,
  type ExecRunner
} from '../src/index.js'
import {
  buildStandardEggyPrDescription,
  cleanGitHubMarkdownForTerminal,
  EXCLUDED_TRIGGER_BOT_LOGINS,
  extractActionableReviewBodyForTerminal,
  isCodeRabbitReviewTriggerBodyForSha,
  isDraftSkippedCodeRabbitText
} from '../src/commands/push.js'
import { doesCommitTitleMatchBranchSlug } from '../src/commands/commit.js'
import { normalizeEggyPlatformUrl } from '../src/commands/login.js'
import { resolveEggyAppSlugForUrl } from '../src/github.js'

const TOKEN = 'gho_0123456789abcdefghijABCDEFGHIJ'

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
): void {
  for (const [key, val] of Object.entries(headers)) {
    res.setHeader(key, val)
  }
  res.statusCode = status
  if (body === null) {
    res.end()
    return
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.end(JSON.stringify(body))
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
  const work = mkdtempSync(join(tmpdir(), 'eggy-bare-advance-'))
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
  const work = mkdtempSync(join(tmpdir(), 'eggy-bare-squash-'))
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

test('deriveCommitTitleFromBranch, parseGitHubRepoFromRemoteUrl, and strict --eggy flag rejection work cleanly', async () => {
  assert.equal(deriveCommitTitleFromBranch('feat/init-feat'), 'feat: init feat')
  assert.equal(deriveCommitTitleFromBranch('fix/oauth_callback-bug'), 'fix: oauth callback bug')
  assert.equal(deriveCommitTitleFromBranch('security/svix-replay'), 'security: svix replay')
  assert.equal(deriveCommitTitleFromBranch('quick-patch'), 'chore: quick patch')

  assert.deepEqual(parseGitHubRepoFromRemoteUrl('https://github.com/eggysh/eggy-app.git'), {
    owner: 'eggysh',
    repo: 'eggy-app'
  })
  assert.deepEqual(parseGitHubRepoFromRemoteUrl('ssh://git@github.com/eggysh/eggy-cli.git'), {
    owner: 'eggysh',
    repo: 'eggy-cli'
  })
  assert.deepEqual(parseGitHubRepoFromRemoteUrl('git@github.com:mnrendra/demo.git'), {
    owner: 'mnrendra',
    repo: 'demo'
  })
  assert.equal(parseGitHubRepoFromRemoteUrl('/tmp/local-bare.git'), null)

  // Legacy `--eggy-app` flag MUST be rejected (strictly `--eggy` only)
  const errLines: string[] = []
  const legacyExit = await runCli(['create', 'demo', '--eggy-app', 'eggy', '--dry-run'], {
    stdout: () => {},
    stderr: (l) => errLines.push(l)
  })
  assert.equal(legacyExit, 1)
  assert.match(errLines.join('\n'), /Unknown option '--eggy-app'/)

  // Bot-login spoofing defense: reject human accounts starting with `coderabbit...`
  assert.equal(isVerifiedCodeRabbitBotUser({ login: 'coderabbitai[bot]', type: 'Bot' }), true)
  assert.equal(isVerifiedCodeRabbitBotUser({ login: 'coderabbitai[bot]' }), true)
  assert.equal(isVerifiedCodeRabbitBotUser({ login: 'coderabbit-fan', type: 'User' }), false)
  assert.equal(isVerifiedCodeRabbitBotUser({ login: 'coderabbitai', type: 'User' }), false)
  assert.equal(isVerifiedCodeRabbitBotUser({ login: 'coderabbit123' }), false)

  // Preflight branch governance & `--title` validators
  assert.deepEqual(validateWorkBranchForPush('feat/checkout'), { baseType: 'feat', breaking: false })
  assert.deepEqual(validateWorkBranchForPush('feat-breaking/v2-api'), {
    baseType: 'feat',
    breaking: true
  })
  assert.throws(
    () => validateWorkBranchForPush('feature/login-page'),
    /git branch -m feat\/login-page/
  )
  assert.throws(() => validateWorkBranchForPush('my-branch'), /git branch -m feat\/my-branch/)
  assert.equal(
    validateExplicitPushTitle('feat(billing): add stripe checkout', 'feat'),
    'feat(billing): add stripe checkout'
  )
  assert.throws(
    () => validateExplicitPushTitle('fix: wrong type for feat branch', 'feat'),
    /must match current branch prefix 'feat\/'/
  )
})

test('eggy push executes full 13-stage workflow: conflict guard, origin/dev sync, Draft Codecov gate, Ready-for-Review CodeRabbit gate, auto-squash merge, and safe local branch pruning', async () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-push-e2e-'))
  const bareRemote = join(sandbox, 'remote.git')
  const localRepo = join(sandbox, 'work')
  mkdirSync(bareRemote, { recursive: true })

  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(sandbox, 'gitconfig'),
    GIT_TERMINAL_PROMPT: '0'
  }
  writeFileSync(
    join(sandbox, 'gitconfig'),
    '[user]\n\tname = Muhammad Rendra\n\temail = maintainer@example.com\n[commit]\n\tgpgsign = false\n',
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

  // Initialize bare remote with `main` and `dev`
  execFileSync('git', ['init', '--bare', '--initial-branch=main', bareRemote], { env: gitEnv })
  execFileSync('git', ['clone', bareRemote, localRepo], { env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'main'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  mkdirSync(join(localRepo, '.github'), { recursive: true })
  writeFileSync(join(localRepo, 'README.md'), '# push-demo\n', 'utf8')
  writeFileSync(
    join(localRepo, '.github/eggy.json'),
    JSON.stringify(
      {
        mainBranch: 'main',
        devBranch: 'dev',
        hotfixBranch: 'hotfix',
        requiredChecks: ['test'],
        reviewer: { provider: 'coderabbit', plan: 'free', reviewDrafts: false },
        tester: { provider: 'codecov', plan: 'free', useOidc: true, patchTargetPercent: 80 }
      },
      null,
      2
    ),
    'utf8'
  )
  mkdirSync(join(localRepo, '.githooks'), { recursive: true })
  writeFileSync(join(localRepo, '.githooks/pre-merge-commit'), renderPreMergeCommitHook('dev'), {
    encoding: 'utf8',
    mode: 0o755
  })
  writeFileSync(
    join(localRepo, '.githooks/reference-transaction'),
    renderReferenceTransactionHook('dev'),
    {
      encoding: 'utf8',
      mode: 0o755
    }
  )
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['config', 'branch.dev.mergeOptions', '--no-ff'], {
    cwd: localRepo,
    env: gitEnv
  })
  execFileSync('git', ['config', 'branch.dev.rebase', 'true'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['add', '-A'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'chore: init commit'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', '-u', 'origin', 'main'], {
    cwd: localRepo,
    env: gitEnv,
    stdio: 'ignore'
  })
  execFileSync('git', ['checkout', '-b', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['push', '-u', 'origin', 'dev'], {
    cwd: localRepo,
    env: gitEnv,
    stdio: 'ignore'
  })

  // Mock GitHub state across the 3 iterations of `eggy push`
  let phase: 'draft-fail' | 'review-changes' | 'approve-and-merge' = 'draft-fail'
  const issues: Array<{ number: number; node_id: string; title: string; html_url: string }> = []
  interface MockPrState {
    number: number
    node_id: string
    title: string
    body: string
    head: string
    base: string
    draft: boolean
    html_url: string
    assignees: string[]
    merged: boolean
  }
  let prState = null as MockPrState | null
  let competingActiveDevPr: {
    number: number
    title: string
    headRef: string
    htmlUrl: string
  } | null = null
  const issueComments: Array<{ id: number; body: string; user: { login: string } }> = []
  const prReviews: Array<{
    id: number
    state: string
    body: string
    commit_id: string
    user: { login: string }
  }> = []
  let unresolvedThread: { path: string; line: number; body: string } | null = null

  const server = createServer(async (req, res) => {
    const url = req.url || '/'
    const method = (req.method || 'GET').toUpperCase()
    const body = method === 'POST' || method === 'PUT' || method === 'PATCH' ? await readJsonBody(req) : null

    if (url === '/status') return sendJson(res, 200, { status: { indicator: 'none' } })
    if (url === '/rate_limit') return sendJson(res, 200, { rate: { remaining: 4999 } })
    if (url === '/user') {
      return sendJson(
        res,
        200,
        { id: 1001, node_id: 'U_1001', login: 'mnrendra', name: 'Muhammad Rendra', email: 'maintainer@example.com' },
        { 'x-oauth-scopes': 'repo, read:org, workflow' }
      )
    }

    if (url === '/graphql' && method === 'POST') {
      const gql = body as { query: string }
      if (gql.query.includes('markPullRequestReadyForReview')) {
        if (prState) prState.draft = false
        return sendJson(res, 200, {
          data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } }
        })
      }
      if (gql.query.includes('reviewThreads')) {
        return sendJson(res, 200, {
          data: {
            repository: {
              pullRequest: {
                reviewThreads: {
                  nodes: unresolvedThread
                    ? [
                        {
                          isResolved: false,
                          isOutdated: false,
                          comments: {
                            nodes: [
                              {
                                body: unresolvedThread.body,
                                path: unresolvedThread.path,
                                line: unresolvedThread.line,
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
      return sendJson(res, 200, { data: { viewer: { login: 'mnrendra' } } })
    }

    if (url.startsWith('/repos/mnrendra/push-demo/issues?state=open') && method === 'GET') {
      return sendJson(res, 200, issues)
    }

    if (url === '/repos/mnrendra/push-demo/issues' && method === 'POST') {
      const payload = body as { title: string }
      const created = {
        number: issues.length + 10,
        node_id: `I_${issues.length + 10}`,
        title: payload.title,
        html_url: `https://github.com/mnrendra/push-demo/issues/${issues.length + 10}`
      }
      issues.push(created)
      return sendJson(res, 201, created)
    }

    if (url.startsWith('/repos/mnrendra/push-demo/pulls?state=open') && method === 'GET') {
      const parsedUrl = new URL(url, 'http://127.0.0.1')
      const headFilter = parsedUrl.searchParams.get('head')
      const openList: Array<Record<string, unknown>> = []
      if (competingActiveDevPr) {
        openList.push({
          number: competingActiveDevPr.number,
          node_id: `PR_${competingActiveDevPr.number}`,
          title: competingActiveDevPr.title,
          body: 'Closes #99',
          draft: false,
          html_url: competingActiveDevPr.htmlUrl,
          head: {
            ref: competingActiveDevPr.headRef,
            repo: { full_name: 'mnrendra/push-demo' }
          },
          base: { ref: 'dev' }
        })
      }
      if (prState && !prState.merged) {
        openList.push({
          ...prState,
          head: {
            ref: prState.head,
            repo: { full_name: 'mnrendra/push-demo' }
          },
          base: { ref: prState.base }
        })
      }
      const filtered = headFilter
        ? openList.filter((item) => {
            const h = item.head as { ref?: string } | undefined
            return `mnrendra:${h?.ref ?? ''}` === headFilter
          })
        : openList
      return sendJson(res, 200, filtered)
    }

    if (url === '/repos/mnrendra/push-demo/pulls' && method === 'POST') {
      const payload = body as {
        title: string
        body: string
        head: string
        base: string
        draft: boolean
      }
      prState = {
        number: 1,
        node_id: 'PR_1',
        title: payload.title,
        body: payload.body,
        head: payload.head,
        base: payload.base,
        draft: Boolean(payload.draft),
        html_url: 'https://github.com/mnrendra/push-demo/pull/1',
        assignees: [],
        merged: false
      }
      return sendJson(res, 201, prState)
    }

    if (url === '/repos/mnrendra/push-demo/pulls/1' && method === 'PATCH') {
      const payload = body as { title?: string; body?: string; draft?: boolean }
      if (prState) {
        if (payload.title !== undefined) prState.title = payload.title
        if (payload.body !== undefined) prState.body = payload.body
        if (payload.draft !== undefined) prState.draft = payload.draft
      }
      return sendJson(res, 200, prState)
    }

    if (url === '/repos/mnrendra/push-demo/issues/1/assignees' && method === 'POST') {
      const payload = body as { assignees: string[] }
      if (prState) prState.assignees = payload.assignees
      return sendJson(res, 201, { assignees: payload.assignees })
    }

    const checksMatch = url.match(
      /^\/repos\/mnrendra\/push-demo\/commits\/([0-9a-f]{40})\/check-runs/
    )
    if (checksMatch && method === 'GET') {
      if (phase === 'draft-fail') {
        return sendJson(res, 200, {
          check_runs: [
            {
              name: 'test',
              status: 'completed',
              conclusion: 'success',
              app: { slug: 'github-actions' }
            },
            {
              name: 'codecov/patch',
              status: 'completed',
              conclusion: 'failure',
              app: { slug: 'codecov' },
              details_url: 'https://app.codecov.io/gh/mnrendra/push-demo/pull/1',
              output: { title: 'Patch coverage 42.00% is below 80% target' }
            }
          ]
        })
      }
      return sendJson(res, 200, {
        check_runs: [
          {
            name: 'test',
            status: 'completed',
            conclusion: 'success',
            app: { slug: 'github-actions' }
          },
          {
            name: 'codecov/patch',
            status: 'completed',
            conclusion: 'success',
            app: { slug: 'codecov' }
          },
          ...(prState && !prState.draft
            ? [
                {
                  name: 'CodeRabbit',
                  status: 'completed',
                  conclusion: 'success',
                  app: { slug: 'coderabbitai' }
                }
              ]
            : [])
        ]
      })
    }

    const statusMatch = url.match(
      /^\/repos\/mnrendra\/push-demo\/commits\/([0-9a-f]{40})\/status$/
    )
    if (statusMatch && method === 'GET') {
      return sendJson(res, 200, { state: 'success', statuses: [] })
    }

    if (url === '/repos/mnrendra/push-demo/issues/1/comments' && method === 'POST') {
      const payload = body as { body: string }
      issueComments.push({
        id: issueComments.length + 1,
        body: payload.body,
        user: { login: 'mnrendra' }
      })
      const shaMatch = payload.body.match(/eggy-push-review:([0-9a-f]{40})/)
      const reviewedSha = shaMatch?.[1] || ''

      // Simulate CodeRabbit responding immediately after `@coderabbitai review`
      issueComments.push({
        id: issueComments.length + 1,
        body: `Walkthrough summary for ${reviewedSha.slice(0, 7)}`,
        user: { login: 'coderabbitai[bot]' }
      })
      if (phase === 'review-changes') {
        unresolvedThread = {
          path: 'src/metrics.ts',
          line: 14,
          body: 'Sanitize metric label before exporting to Prometheus.'
        }
        prReviews.push({
          id: prReviews.length + 1,
          state: 'CHANGES_REQUESTED',
          body: 'Actionable comments posted: 1',
          commit_id: reviewedSha,
          user: { login: 'coderabbitai[bot]' }
        })
      } else if (phase === 'approve-and-merge') {
        unresolvedThread = null
        prReviews.push({
          id: prReviews.length + 1,
          state: 'APPROVED',
          body: 'All previous review findings resolved. LGTM!',
          commit_id: reviewedSha,
          user: { login: 'coderabbitai[bot]' }
        })
      }
      return sendJson(res, 201, issueComments.at(-2))
    }

    if (url.startsWith('/repos/mnrendra/push-demo/issues/1/comments') && method === 'GET') {
      return sendJson(res, 200, issueComments)
    }

    if (url.startsWith('/repos/mnrendra/push-demo/pulls/1/reviews') && method === 'GET') {
      return sendJson(res, 200, prReviews)
    }

    if (url === '/repos/mnrendra/push-demo/pulls/1/merge' && method === 'PUT') {
      const payload = body as {
        commit_title: string
        commit_message: string
        merge_method: string
      }
      assert.equal(payload.merge_method, 'squash')
      const squashSha = squashBranchIntoBareBase({
        bareRepoPath: bareRemote,
        baseBranch: 'dev',
        headBranch: prState!.head,
        commitTitle: payload.commit_title,
        commitBody: payload.commit_message
      })
      prState!.merged = true
      return sendJson(res, 200, { merged: true, sha: squashSha })
    }

    const delRefMatch = url.match(/^\/repos\/mnrendra\/push-demo\/git\/refs\/heads\/(.+)$/)
    if (delRefMatch && method === 'DELETE') {
      const branchToDelete = decodeURIComponent(delRefMatch[1]!)
      try {
        execFileSync('git', ['branch', '-D', branchToDelete], { cwd: bareRemote, env: gitEnv })
      } catch {
        // Already deleted
      }
      return sendJson(res, 204, null)
    }

    return sendJson(res, 404, { message: `Unhandled ${method} ${url}` })
  })

  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Failed to bind mock server')
  const origin = `http://127.0.0.1:${address.port}`
  const pushEnv: NodeJS.ProcessEnv = {
    ...gitEnv,
    GITHUB_API_URL: origin,
    GITHUB_GRAPHQL_URL: `${origin}/graphql`,
    GITHUB_STATUS_URL: `${origin}/status`
  }

  try {
    // 1. Guard: Reject `eggy push` directly on protected branch `dev`
    const errProtected: string[] = []
    const codeProtected = await runCli(['push', '--repo', 'mnrendra/push-demo', '--yes'], {
      cwd: localRepo,
      env: pushEnv,
      exec: realGitExec,
      readGhCliToken: () => TOKEN,
      stdout: () => {},
      stderr: (l) => errProtected.push(l)
    })
    assert.equal(codeProtected, 1)
    assert.match(errProtected.join('\n'), /Refusing to run 'eggy push' directly on protected branch 'dev'/)

    // Create three extra local branches to verify safe stale-branch cleanup later:
    // 1. `feat/brand-new-unpushed` (purely local branch never pushed to `origin` -> MUST NOT be deleted!)
    // 2. `chore/merged-cleanup` (pushed to `origin`, ancestor of `dev`, then deleted on `origin` -> safe to prune!)
    // 3. `wip/unmerged-experiment` (pushed to `origin`, deleted on `origin`, has unmerged local commit -> MUST be preserved with warning!)
    execFileSync('git', ['branch', 'feat/brand-new-unpushed'], { cwd: localRepo, env: gitEnv })

    execFileSync('git', ['checkout', '-b', 'chore/merged-cleanup'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    execFileSync('git', ['push', '--set-upstream', 'origin', 'chore/merged-cleanup'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    execFileSync('git', ['branch', '-D', 'chore/merged-cleanup'], {
      cwd: bareRemote,
      env: gitEnv,
      stdio: 'ignore'
    })

    execFileSync('git', ['checkout', '-b', 'wip/unmerged-experiment', 'dev'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    writeFileSync(join(localRepo, 'experiment.txt'), 'do not lose me\n', 'utf8')
    execFileSync('git', ['add', 'experiment.txt'], { cwd: localRepo, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'chore: unmerged local experiment'], {
      cwd: localRepo,
      env: gitEnv
    })
    execFileSync('git', ['push', '--set-upstream', 'origin', 'wip/unmerged-experiment'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    execFileSync('git', ['branch', '-D', 'wip/unmerged-experiment'], {
      cwd: bareRemote,
      env: gitEnv,
      stdio: 'ignore'
    })
    execFileSync('git', ['checkout', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })

    // 1b. Guard: Local `dev` branch MUST reject `git merge` from ANY branch (`--ff`, `--ff-only`, `--no-ff`, `--squash`, default)
    const devTipBeforeMergeAttempt = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: localRepo,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
    for (const badMerge of [
      ['merge', 'wip/unmerged-experiment'],
      ['merge', '--ff', 'wip/unmerged-experiment'],
      ['merge', '--ff-only', 'wip/unmerged-experiment'],
      ['merge', '--no-ff', 'wip/unmerged-experiment'],
      ['merge', '--squash', 'wip/unmerged-experiment']
    ]) {
      assert.throws(
        () =>
          execFileSync('git', badMerge, {
            cwd: localRepo,
            env: gitEnv,
            stdio: 'pipe'
          }),
        /locked|cannot be used together|aborted by hook/i
      )
      try {
        execFileSync('git', ['reset', '--merge'], {
          cwd: localRepo,
          env: gitEnv,
          stdio: 'ignore'
        })
      } catch {
        // Ignore if no merge state was written
      }
      assert.equal(
        execFileSync('git', ['rev-parse', 'HEAD'], {
          cwd: localRepo,
          env: gitEnv,
          encoding: 'utf8'
        }).trim(),
        devTipBeforeMergeAttempt
      )
    }

    // Switch to work branch `feat/add-metrics`
    execFileSync('git', ['checkout', '-b', 'feat/add-metrics'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })

    // 1c. Guard: Remote `dev` branch lock rejects `eggy push` when another PR (#99) is already being processed on `dev`!
    competingActiveDevPr = {
      number: 99,
      title: 'feat: active in-flight feature',
      headRef: 'feat/active-in-flight',
      htmlUrl: 'https://github.com/mnrendra/push-demo/pull/99'
    }
    const errRemoteLocked: string[] = []
    const codeRemoteLocked = await runCli(['push', '--repo', 'mnrendra/push-demo', '--yes'], {
      cwd: localRepo,
      env: pushEnv,
      exec: realGitExec,
      readGhCliToken: () => TOKEN,
      stdout: () => {},
      stderr: (l) => errRemoteLocked.push(l)
    })
    assert.equal(codeRemoteLocked, 1)
    assert.match(
      errRemoteLocked.join('\n'),
      /Remote branch 'dev' is locked while Pull Request #99 \('feat: active in-flight feature' from 'feat\/active-in-flight'\)/
    )
    competingActiveDevPr = null

    // 2. Guard: Reject unresolved conflict markers in local working tree (even when isInteractiveTty=true without --yes!)
    mkdirSync(join(localRepo, 'src'), { recursive: true })
    writeFileSync(
      join(localRepo, 'src/metrics.ts'),
      '<<<<<<< HEAD\nexport const m = 1\n=======\nexport const m = 2\n>>>>>>> other\n',
      'utf8'
    )
    const errConflict: string[] = []
    const codeConflict = await runCli(['push', '--repo', 'mnrendra/push-demo'], {
      cwd: localRepo,
      env: pushEnv,
      exec: realGitExec,
      isInteractiveTty: true,
      readGhCliToken: () => TOKEN,
      stdout: () => {},
      stderr: (l) => errConflict.push(l)
    })
    assert.equal(codeConflict, 1)
    assert.match(errConflict.join('\n'), /Unresolved Git merge conflicts detected.*src\/metrics\.ts/)
    assert.match(errConflict.join('\n'), /Automatic conflict resolution in CLI is disabled for safety/)

    // 2b. Real 3-way merge conflict when `origin/dev` modifies the exact same file (`src/metrics.ts`) -> fail closed!
    writeFileSync(
      join(localRepo, 'src/metrics.ts'),
      'export function formatMetric(label: string): string {\n  return label\n}\n',
      'utf8'
    )
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'dev',
      filePath: 'src/metrics.ts',
      content: 'export function formatMetric(rawLabel: string): string {\n  return rawLabel.trim()\n}\n',
      message: 'feat: upstream metrics trim on dev'
    })
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'dev',
      filePath: 'UPSTREAM.md',
      content: 'Upstream commit on dev before local commit!\n',
      message: 'chore: upstream dev update'
    })

    const errMergeConflict: string[] = []
    const codeMergeConflict = await runCli(['push', '--repo', 'mnrendra/push-demo'], {
      cwd: localRepo,
      env: pushEnv,
      exec: realGitExec,
      isInteractiveTty: true,
      readGhCliToken: () => TOKEN,
      stdout: () => {},
      stderr: (l) => errMergeConflict.push(l)
    })
    assert.equal(codeMergeConflict, 1)
    assert.match(
      errMergeConflict.join('\n'),
      /Unresolved Git merge conflicts detected \(merging 'origin\/dev' into 'feat\/add-metrics'\): src\/metrics\.ts/
    )
    assert.match(errMergeConflict.join('\n'), /see AGENTS\.md/)

    // Resolve conflict markers & stage, but leave `MERGE_HEAD` uncommitted -> `eggy push` STILL fails closed until merge commit is concluded!
    writeFileSync(
      join(localRepo, 'src/metrics.ts'),
      'export function formatMetric(label: string): string {\n  return label.trim()\n}\n',
      'utf8'
    )
    execFileSync('git', ['add', 'src/metrics.ts'], { cwd: localRepo, env: gitEnv })
    const errInProgressMerge: string[] = []
    const codeInProgressMerge = await runCli(['push', '--repo', 'mnrendra/push-demo', '--yes'], {
      cwd: localRepo,
      env: pushEnv,
      exec: realGitExec,
      readGhCliToken: () => TOKEN,
      stdout: () => {},
      stderr: (l) => errInProgressMerge.push(l)
    })
    assert.equal(codeInProgressMerge, 1)
    assert.match(errInProgressMerge.join('\n'), /In-progress Git merge operation detected/)

    // Conclude the merge commit (just as AI coding agent / developer does per AGENTS.md)
    execFileSync('git', ['commit', '--no-edit'], { cwd: localRepo, env: gitEnv })
    assert.equal(
      execFileSync('git', ['rev-list', '--count', 'HEAD..origin/dev'], {
        cwd: localRepo,
        env: gitEnv,
        encoding: 'utf8'
      }).trim(),
      '0'
    )

    // Also advance `origin/dev` once more with a NON-conflicting commit to verify clean auto-sync before push!
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'dev',
      filePath: 'UPSTREAM_2.md',
      content: 'Second non-conflicting upstream commit on dev!\n',
      message: 'chore: second upstream dev update'
    })

    // 2c. Pre-commit staged safety guard: unignored `.env.production` staged by `git add -A` fails closed & unstages index!
    writeFileSync(join(localRepo, '.env.production'), 'DATABASE_URL=postgres://secret\n', 'utf8')
    const errSecretGuard: string[] = []
    const codeSecretGuard = await runCli(['push', '--repo', 'mnrendra/push-demo', '--yes'], {
      cwd: localRepo,
      env: pushEnv,
      exec: realGitExec,
      readGhCliToken: () => TOKEN,
      stdout: () => {},
      stderr: (l) => errSecretGuard.push(l)
    })
    assert.equal(codeSecretGuard, 1)
    assert.match(
      errSecretGuard.join('\n'),
      /Refusing to commit unsafe or oversized files[\s\S]*\.env\.production/
    )
    assert.equal(
      execFileSync('git', ['diff', '--cached', '--name-only'], {
        cwd: localRepo,
        env: gitEnv,
        encoding: 'utf8'
      }).trim(),
      '',
      'Index must be cleanly unstaged after safety guard blocks commit'
    )
    rmSync(join(localRepo, '.env.production'), { force: true })

    // 3. Iteration #1: `--no-create-issue` + Codecov fails while PR is Draft -> exit code 1
    phase = 'draft-fail'
    const errRun1: string[] = []
    const codeRun1 = await runCli(
      [
        'push',
        '--repo',
        'mnrendra/push-demo',
        '--no-create-issue',
        '--poll-interval-ms',
        '30',
        '--yes'
      ],
      {
        cwd: localRepo,
        env: pushEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => errRun1.push(l)
      }
    )
    assert.equal(codeRun1, 1)
    assert.match(errRun1.join('\n'), /codecov\/patch \[failure\]/)
    assert.match(errRun1.join('\n'), /Fix the failing checks locally and run `eggy push` again/)
    // Both upstream commits from `origin/dev` are integrated (`HEAD..origin/dev == 0`) before push!
    assert.equal(existsSync(join(localRepo, 'UPSTREAM.md')), true)
    assert.equal(existsSync(join(localRepo, 'UPSTREAM_2.md')), true)
    assert.equal(
      execFileSync('git', ['rev-list', '--count', 'HEAD..origin/dev'], {
        cwd: localRepo,
        env: gitEnv,
        encoding: 'utf8'
      }).trim(),
      '0'
    )
    // Feature commit title derived from `feat/add-metrics` -> `feat: add metrics` + auto-generated diff description via `eggy commit`!
    assert.match(
      execFileSync(
        'git',
        ['log', '--reverse', '--no-merges', '--pretty=%B', 'origin/dev..HEAD'],
        {
          cwd: localRepo,
          env: gitEnv,
          encoding: 'utf8'
        }
      ).trim(),
      /^feat: add metrics\n\nUpdate src across 1 file[\s\S]*- Added src\/metrics\.ts/
    )
    // PR was opened as Draft, assigned to `mnrendra`, with advisory note (no unrelated Issue linked)
    assert.ok(prState)
    assert.equal(prState.draft, true)
    assert.deepEqual(prState.assignees, ['mnrendra'])
    assert.equal(prState.title, 'feat: add metrics')
    assert.match(prState.body, /No matching GitHub Issue was found/)
    assert.match(prState.body, /PR Title = First Commit Title = Issue Title/)
    assert.equal(issues.length, 0)

    // 4. Iteration #2: Fix coverage locally -> Draft checks pass -> Ready for Review -> CodeRabbit requests changes -> exit code 1
    phase = 'review-changes'
    writeFileSync(
      join(localRepo, 'src/metrics.test.ts'),
      'export const tested = true\n',
      'utf8'
    )
    const errRun2: string[] = []
    const codeRun2 = await runCli(
      ['push', '--repo', 'mnrendra/push-demo', '--poll-interval-ms', '30', '--yes'],
      {
        cwd: localRepo,
        env: pushEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => errRun2.push(l)
      }
    )
    assert.equal(codeRun2, 1)
    assert.equal(issues.length, 1)
    assert.equal(issues[0]?.title, 'feat: add metrics')
    assert.match(
      prState.body,
      /^issues:\n- feat: add metrics \(#10\)\n\ncommits:\n- feat: add metrics \([0-9a-f]{7}\)/
    )
    assert.equal(prState.draft, false)
    assert.match(errRun2.join('\n'), /\[src\/metrics\.ts:14\] @coderabbitai\[bot\]: Sanitize metric label/)
    assert.match(errRun2.join('\n'), /Apply the requested fixes locally and run `eggy push` again/)

    // 5. Iteration #3: Fix CodeRabbit finding -> Codecov & CodeRabbit pass -> Squash & Merge -> Remote deleted -> Local pruned & synced on `dev`!
    phase = 'approve-and-merge'
    writeFileSync(
      join(localRepo, 'src/metrics.ts'),
      'export function formatMetric(label: string): string {\n  return label.replace(/[^a-zA-Z0-9_]/g, "_")\n}\n',
      'utf8'
    )
    const outRun3: string[] = []
    const errRun3: string[] = []
    const codeRun3 = await runCli(
      ['push', '--repo', 'mnrendra/push-demo', '--poll-interval-ms', '30', '--yes'],
      {
        cwd: localRepo,
        env: pushEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => outRun3.push(l),
        stderr: (l) => errRun3.push(l)
      }
    )
    assert.equal(codeRun3, 0, errRun3.join('\n'))
    const joinedOut3 = outRun3.join('\n')
    assert.match(joinedOut3, /Pull Request #1 squash-merged into 'dev' and local workspace synced!/)
    assert.match(joinedOut3, /Linked Issue : #10 — feat: add metrics/)

    // Local branch is now `dev`, synced with the squash-merged commit containing sanitized `src/metrics.ts`!
    const activeLocalBranch = execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], {
      cwd: localRepo,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
    assert.equal(activeLocalBranch, 'dev')
    assert.match(readFileSync(join(localRepo, 'src/metrics.ts'), 'utf8'), /replace\(\/\[\^a-zA-Z0-9_\]\/g/)

    // Verify local branches: `feat/add-metrics` and `chore/merged-cleanup` were pruned, while `wip/unmerged-experiment` was safely preserved with warning!
    const remainingLocalBranches = execFileSync(
      'git',
      ['for-each-ref', '--format=%(refname:short)', 'refs/heads'],
      { cwd: localRepo, env: gitEnv, encoding: 'utf8' }
    )
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)

    assert.equal(remainingLocalBranches.includes('feat/add-metrics'), false)
    assert.equal(remainingLocalBranches.includes('chore/merged-cleanup'), false)
    assert.equal(
      remainingLocalBranches.includes('feat/brand-new-unpushed'),
      true,
      'Brand-new unpushed local branches must NEVER be deleted by eggy push!'
    )
    assert.equal(remainingLocalBranches.includes('wip/unmerged-experiment'), true)
    assert.match(errRun3.join('\n'), /Preserved local branch 'wip\/unmerged-experiment'/)

    // Verify remote `feat/add-metrics` was deleted on the bare remote
    const remainingRemoteBranches = execFileSync(
      'git',
      ['for-each-ref', '--format=%(refname:short)', 'refs/heads'],
      { cwd: bareRemote, env: gitEnv, encoding: 'utf8' }
    )
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
    assert.equal(remainingRemoteBranches.includes('feat/add-metrics'), false)
  } finally {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('eggy hotfix cuts/fast-forwards hotfix from main, checks out fix/<slug> with eggyBase=hotfix, and eggy push squash-merges unsigned local commits into hotfix', async () => {
  const { normalizeHotfixTarget } = await import('../src/commands/hotfix.js')
  assert.deepEqual(normalizeHotfixTarget('urgent-auth-bug'), {
    slug: 'urgent-auth-bug',
    fixBranch: 'fix/urgent-auth-bug',
    issueTitle: 'fix: urgent auth bug'
  })
  assert.deepEqual(normalizeHotfixTarget('fix/urgent-auth-bug'), {
    slug: 'urgent-auth-bug',
    fixBranch: 'fix/urgent-auth-bug',
    issueTitle: 'fix: urgent auth bug'
  })
  assert.deepEqual(normalizeHotfixTarget('fix: urgent auth bug'), {
    slug: 'urgent-auth-bug',
    fixBranch: 'fix/urgent-auth-bug',
    issueTitle: 'fix: urgent auth bug'
  })
  assert.throws(() => normalizeHotfixTarget('feat/not-a-hotfix'), /must use the 'fix\/' prefix/)
  const longHotfix = normalizeHotfixTarget(
    'fix: extremely long production hotfix title that exceeds fifty six characters cap by far'
  )
  assert.ok(
    longHotfix.slug.length <= 56,
    `Expected hotfix slug capped at 56 chars, got ${longHotfix.slug.length}`
  )

  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-hotfix-e2e-'))
  const bareRemote = join(sandbox, 'remote.git')
  const localRepo = join(sandbox, 'local')
  const homeDir = join(sandbox, 'home')
  mkdirSync(homeDir, { recursive: true })
  mkdirSync(localRepo, { recursive: true })

  const gitEnv: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: homeDir,
    GIT_CONFIG_NOSYSTEM: '1'
  }

  execFileSync('git', ['init', '--bare', '--initial-branch=main', bareRemote], { env: gitEnv })
  execFileSync('git', ['clone', bareRemote, localRepo], { env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'main'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['config', 'user.name', 'Muhammad Rendra'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['config', 'user.email', 'maintainer@example.com'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['config', 'commit.gpgsign', 'false'], { cwd: localRepo, env: gitEnv })
  mkdirSync(join(localRepo, '.github'), { recursive: true })
  writeFileSync(join(localRepo, 'README.md'), '# Hotfix Demo v1.0.0\n', 'utf8')
  writeFileSync(
    join(localRepo, '.github/eggy.json'),
    JSON.stringify({
      mainBranch: 'main',
      devBranch: 'dev',
      hotfixBranch: 'hotfix',
      reviewer: { provider: 'none', plan: 'free', reviewDrafts: false },
      tester: { provider: 'none', plan: 'free', useOidc: true }
    }),
    'utf8'
  )
  execFileSync('git', ['add', '-A'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'release: v1.0.0 (#1)'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', '-u', 'origin', 'main'], {
    cwd: localRepo,
    env: gitEnv,
    stdio: 'ignore'
  })
  const mainV1Sha = execFileSync('git', ['rev-parse', 'refs/heads/main'], {
    cwd: bareRemote,
    env: gitEnv,
    encoding: 'utf8'
  }).trim()
  execFileSync('git', ['update-ref', 'refs/heads/dev', mainV1Sha], { cwd: bareRemote, env: gitEnv })
  // Advance `dev` with an unreleased feature so `dev` is ahead of `main` during the production hotfix!
  advanceBareBranch({
    bareRepoPath: bareRemote,
    branch: 'dev',
    filePath: 'UNRELEASED_V1_1.md',
    content: 'Work in progress for v1.1\n',
    message: 'feat: unreleased v1.1 work'
  })
  execFileSync('git', ['fetch', '--all', '--prune'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-B', 'dev', '--track', 'origin/dev'], {
    cwd: localRepo,
    env: gitEnv,
    stdio: 'ignore'
  })

  const realGitExec = (
    file: string,
    args: string[],
    opts?: { cwd?: string; env?: NodeJS.ProcessEnv }
  ): string => {
    if (file === 'gh' && args[0] === '--version') return 'gh version 2.65.0'
    return execFileSync(file, args, {
      cwd: opts?.cwd,
      env: opts?.env ?? gitEnv,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    })
  }

  const hotfixIssues: Array<{ number: number; title: string; body?: string }> = []
  let hotfixPr: { number: number; title: string; head: string; base: string; draft: boolean } | null = null

  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null
      const url = req.url || '/'
      const method = req.method || 'GET'

      if (url === '/rate_limit') return sendJson(res, 200, {})
      if (url === '/status') return sendJson(res, 200, { components: [] })
      if (url === '/user') {
        return sendJson(
          res,
          200,
          { id: 1001, node_id: 'U_1001', login: 'mnrendra', name: 'Rendra', email: 'maintainer@example.com', type: 'User' },
          { 'X-OAuth-Scopes': 'repo, read:org, workflow' }
        )
      }
      if (url === '/graphql' && method === 'POST') {
        const q = String(body?.query || '')
        if (q.includes('createLinkedBranch')) {
          const inp = (body?.variables as { input: { name: string; oid: string } }).input
          execFileSync('git', ['update-ref', `refs/heads/${inp.name}`, inp.oid], {
            cwd: bareRemote,
            env: gitEnv
          })
          return sendJson(res, 200, {
            data: { createLinkedBranch: { linkedBranch: { ref: { name: inp.name } } } }
          })
        }
        if (q.includes('markPullRequestReadyForReview')) {
          if (hotfixPr) hotfixPr.draft = false
          return sendJson(res, 200, {
            data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } }
          })
        }
        return sendJson(res, 200, { data: { viewer: { login: 'mnrendra' } } })
      }

      const refMatch = url.match(/^\/repos\/mnrendra\/hotfix-demo\/git\/ref\/heads\/(.+)$/)
      if (refMatch && method === 'GET') {
        const branchName = decodeURIComponent(refMatch[1]!)
        try {
          const sha = execFileSync(
            'git',
            ['rev-parse', '--verify', '--quiet', `refs/heads/${branchName}^{commit}`],
            {
              cwd: bareRemote,
              env: gitEnv,
              encoding: 'utf8',
              stdio: ['ignore', 'pipe', 'pipe']
            }
          ).trim()
          return sendJson(res, 200, { ref: `refs/heads/${branchName}`, object: { sha } })
        } catch {
          return sendJson(res, 404, { message: 'Not Found' })
        }
      }

      if (url === '/repos/mnrendra/hotfix-demo/git/refs' && method === 'POST') {
        const ref = String(body?.ref || '')
        const sha = String(body?.sha || '')
        execFileSync('git', ['update-ref', ref, sha], { cwd: bareRemote, env: gitEnv })
        return sendJson(res, 201, { ref, object: { sha } })
      }

      const patchRefMatch = url.match(/^\/repos\/mnrendra\/hotfix-demo\/git\/refs\/heads\/(.+)$/)
      if (patchRefMatch && method === 'PATCH') {
        const branchName = decodeURIComponent(patchRefMatch[1]!)
        const sha = String(body?.sha || '')
        execFileSync('git', ['update-ref', `refs/heads/${branchName}`, sha], {
          cwd: bareRemote,
          env: gitEnv
        })
        return sendJson(res, 200, { object: { sha } })
      }
      if (patchRefMatch && method === 'DELETE') {
        const branchName = decodeURIComponent(patchRefMatch[1]!)
        try {
          execFileSync('git', ['branch', '-D', branchName], { cwd: bareRemote, env: gitEnv })
        } catch {
          // Ignore
        }
        return sendJson(res, 204, null)
      }

      const cmpMatch = url.match(/^\/repos\/mnrendra\/hotfix-demo\/compare\/(.+?)\.\.\.(.+)$/)
      if (cmpMatch && method === 'GET') {
        const baseB = decodeURIComponent(cmpMatch[1]!)
        const headB = decodeURIComponent(cmpMatch[2]!)
        const ahead = Number(
          execFileSync('git', ['rev-list', '--count', `refs/heads/${baseB}..${headB}`], {
            cwd: bareRemote,
            env: gitEnv,
            encoding: 'utf8'
          }).trim()
        )
        const behind = Number(
          execFileSync('git', ['rev-list', '--count', `${headB}..refs/heads/${baseB}`], {
            cwd: bareRemote,
            env: gitEnv,
            encoding: 'utf8'
          }).trim()
        )
        return sendJson(res, 200, { ahead_by: ahead, behind_by: behind })
      }

      if (url.startsWith('/repos/mnrendra/hotfix-demo/issues?') && method === 'GET') {
        return sendJson(res, 200, hotfixIssues)
      }
      if (url === '/repos/mnrendra/hotfix-demo/issues' && method === 'POST') {
        const created = {
          number: 50 + hotfixIssues.length + 1,
          node_id: `I_HF_${hotfixIssues.length + 1}`,
          title: String(body?.title || ''),
          body: String(body?.body || ''),
          html_url: 'https://github.com/mnrendra/hotfix-demo/issues/51'
        }
        hotfixIssues.push(created)
        return sendJson(res, 201, created)
      }
      if (url.startsWith('/repos/mnrendra/hotfix-demo/pulls?') && method === 'GET') {
        return sendJson(
          res,
          200,
          hotfixPr
            ? [
                {
                  number: hotfixPr.number,
                  node_id: 'PR_HF_1',
                  title: hotfixPr.title,
                  html_url: 'https://github.com/mnrendra/hotfix-demo/pull/61',
                  draft: hotfixPr.draft,
                  base: { ref: hotfixPr.base },
                  head: { ref: hotfixPr.head, repo: { full_name: 'mnrendra/hotfix-demo' } }
                }
              ]
            : []
        )
      }
      if (url === '/repos/mnrendra/hotfix-demo/pulls' && method === 'POST') {
        hotfixPr = {
          number: 61,
          title: String(body?.title || ''),
          head: String(body?.head || ''),
          base: String(body?.base || ''),
          draft: true
        }
        return sendJson(res, 201, {
          number: 61,
          node_id: 'PR_HF_1',
          html_url: 'https://github.com/mnrendra/hotfix-demo/pull/61',
          draft: true
        })
      }
      if (url.endsWith('/assignees') && method === 'POST') {
        return sendJson(res, 201, {})
      }
      if (url.includes('/check-runs')) {
        return sendJson(res, 200, {
          check_runs: [{ name: 'validate', status: 'completed', conclusion: 'success' }]
        })
      }
      if (url.endsWith('/status')) {
        return sendJson(res, 200, { state: 'success', statuses: [] })
      }
      if (url === '/repos/mnrendra/hotfix-demo/pulls/61/merge' && method === 'PUT') {
        assert.equal(body?.merge_method, 'squash')
        assert.equal(hotfixPr?.base, 'hotfix/v1.0.1')
        const squashSha = squashBranchIntoBareBase({
          bareRepoPath: bareRemote,
          baseBranch: hotfixPr!.base,
          headBranch: hotfixPr!.head,
          commitTitle: String(body?.commit_title || ''),
          commitBody: String(body?.commit_message || '')
        })
        hotfixPr = null
        return sendJson(res, 200, { merged: true, sha: squashSha })
      }

      return sendJson(res, 404, { message: `Unhandled ${method} ${url}` })
    })
  })

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  const origin = `http://127.0.0.1:${port}`
  const hfEnv: NodeJS.ProcessEnv = {
    ...gitEnv,
    GITHUB_API_URL: origin,
    GITHUB_GRAPHQL_URL: `${origin}/graphql`,
    GITHUB_STATUS_URL: `${origin}/status`
  }

  try {
    // 1. `eggy hotfix urgent-auth-bug` cuts `hotfix` from `main` (ignoring unreleased `UNRELEASED_V1_1.md` on `dev`!)
    const hfOut1: string[] = []
    const hfErr1: string[] = []
    const hfCode1 = await runCli(
      ['hotfix', 'urgent-auth-bug', '--repo', 'mnrendra/hotfix-demo', '--json'],
      {
        cwd: localRepo,
        env: hfEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => hfOut1.push(l),
        stderr: (l) => hfErr1.push(l)
      }
    )
    assert.equal(hfCode1, 0, hfErr1.join('\n'))
    const hfRes1 = JSON.parse(hfOut1.join('\n')) as {
      hotfixBranch: string
      hotfixBranchStatus: string
      hotfixSha: string
      fixBranch: string
      issueTitle: string
    }
    assert.equal(hfRes1.hotfixBranch, 'hotfix/v1.0.1')
    assert.equal(hfRes1.hotfixBranchStatus, 'created')
    assert.equal(hfRes1.hotfixSha, mainV1Sha)
    assert.equal(hfRes1.fixBranch, 'fix/urgent-auth-bug')
    assert.equal(hfRes1.issueTitle, 'fix: urgent auth bug')
    assert.equal(existsSync(join(localRepo, 'UNRELEASED_V1_1.md')), false)
    assert.match(
      hotfixIssues[0]?.body || '',
      /^<!-- eggy-task-base: hotfix\/v1\.0\.1 -->\n/,
      'eggy hotfix must prepend <!-- eggy-task-base: hotfix/v... --> to Issue body'
    )

    // Re-running `eggy hotfix urgent-auth-bug` while `fix/urgent-auth-bug` already exists on origin is idempotent!
    const hfRerunOut: string[] = []
    const hfRerunErr: string[] = []
    const hfRerunCode = await runCli(
      ['hotfix', 'urgent-auth-bug', '--repo', 'mnrendra/hotfix-demo', '--json'],
      {
        cwd: localRepo,
        env: hfEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => hfRerunOut.push(l),
        stderr: (l) => hfRerunErr.push(l)
      }
    )
    assert.equal(hfRerunCode, 0, hfRerunErr.join('\n'))
    assert.equal(hotfixIssues.length, 1, 'Idempotent hotfix rerun must reuse open hotfix Issue')

    // 2. Write an UNSIGNED local fix on `fix/urgent-auth-bug` and run `eggy push` -> automatically targets `hotfix/v1.0.1` via `eggyBase` and squash-merges!
    writeFileSync(join(localRepo, 'auth-patch.ts'), 'export const fixed = true\n', 'utf8')
    const pushOut: string[] = []
    const pushErr: string[] = []
    const pushCode = await runCli(
      ['push', '--repo', 'mnrendra/hotfix-demo', '--poll-interval-ms', '25', '--yes', '--json'],
      {
        cwd: localRepo,
        env: hfEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => pushOut.push(l),
        stderr: (l) => pushErr.push(l)
      }
    )
    assert.equal(pushCode, 0, pushErr.join('\n'))
    const pushRes = JSON.parse(pushOut.join('\n')) as { status: string; devBranch: string }
    assert.equal(pushRes.status, 'merged')
    assert.equal(pushRes.devBranch, 'hotfix/v1.0.1')
    assert.equal(
      execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], {
        cwd: localRepo,
        env: gitEnv,
        encoding: 'utf8'
      }).trim(),
      'dev',
      'After hotfix fix PR merges, local HEAD must return to dev (not stay on ephemeral hotfix/v*)'
    )
    const localBranchesAfterHotfix = execFileSync(
      'git',
      ['for-each-ref', '--format=%(refname:short)', 'refs/heads'],
      { cwd: localRepo, env: gitEnv, encoding: 'utf8' }
    )
      .trim()
      .split(/\r?\n/)
      .sort()
    assert.deepEqual(
      localBranchesAfterHotfix,
      ['dev', 'main'],
      'Local repository must retain ONLY main and dev branches after hotfix PR merges'
    )

    // 3. Simulate `hotfix/v1.0.1 -> main` release (`v1.0.1`) + subsequent `v1.1.0` release on `main`, then run 2nd hotfix -> cuts fresh `hotfix/v1.1.1` at new `main` SHA!
    const hotfixTipSha = execFileSync('git', ['rev-parse', 'refs/heads/hotfix/v1.0.1'], {
      cwd: bareRemote,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
    execFileSync('git', ['update-ref', 'refs/heads/main', hotfixTipSha], {
      cwd: bareRemote,
      env: gitEnv
    })
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'main',
      filePath: 'RELEASE_V1_1.md',
      content: 'Released v1.1.0\n',
      message: 'release: v1.1.0 (#7)'
    })
    const mainV1_1Sha = execFileSync('git', ['rev-parse', 'refs/heads/main'], {
      cwd: bareRemote,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()

    const hfOut2: string[] = []
    const hfErr2: string[] = []
    const hfCode2 = await runCli(
      ['hotfix', 'second-bug', '--repo', 'mnrendra/hotfix-demo', '--json'],
      {
        cwd: localRepo,
        env: hfEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => hfOut2.push(l),
        stderr: (l) => hfErr2.push(l)
      }
    )
    assert.equal(hfCode2, 0, hfErr2.join('\n'))
    const hfRes2 = JSON.parse(hfOut2.join('\n')) as {
      hotfixBranch: string
      hotfixBranchStatus: string
      hotfixSha: string
      fixBranch: string
    }
    assert.equal(hfRes2.hotfixBranch, 'hotfix/v1.1.1')
    assert.equal(hfRes2.hotfixBranchStatus, 'created')
    assert.equal(hfRes2.hotfixSha, mainV1_1Sha)
    assert.equal(hfRes2.fixBranch, 'fix/second-bug')
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('eggy push handles concurrent Eggy GitHub App auto-merge HTTP 405 race as success and avoids duplicate @coderabbitai review comments', async () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-push-race-'))
  const bareRemote = join(sandbox, 'remote.git')
  const localRepo = join(sandbox, 'work')
  mkdirSync(bareRemote, { recursive: true })

  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(sandbox, 'gitconfig'),
    GIT_TERMINAL_PROMPT: '0'
  }
  writeFileSync(
    join(sandbox, 'gitconfig'),
    '[user]\n\tname = Rendra\n\temail = maintainer@example.com\n[commit]\n\tgpgsign = false\n',
    'utf8'
  )

  let leakedTokenDuringLocalCommit = false
  const localOnlySubcommands = new Set([
    'commit',
    'checkout',
    'branch',
    'status',
    'for-each-ref',
    'merge-base'
  ])
  const realGitExec: ExecRunner = (cmd, args, opts) => {
    if (cmd === 'gh' && args[0] === '--version') return 'gh version 2.65.0'
    if (cmd === 'git' && args[0] && localOnlySubcommands.has(args[0])) {
      if (opts?.env?.GH_TOKEN || opts?.env?.GITHUB_TOKEN) {
        leakedTokenDuringLocalCommit = true
      }
    }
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
    JSON.stringify({ mainBranch: 'main', devBranch: 'dev', reviewer: { provider: 'coderabbit' } }),
    'utf8'
  )
  execFileSync('git', ['add', '-A'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', 'origin', 'main'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['push', 'origin', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'feat/race-safe'], {
    cwd: localRepo,
    env: gitEnv,
    stdio: 'ignore'
  })
  writeFileSync(join(localRepo, 'race.ts'), 'export const ok = 1\n', 'utf8')

  let prHeadSha = ''
  let mergedCommitSha = ''
  const postedComments: string[] = []

  const server = createServer(async (req, res) => {
    const url = req.url || '/'
    const method = req.method || 'GET'
    const body = (await readJsonBody(req)) as Record<string, unknown> | null

    if (url === '/rate_limit') return sendJson(res, 200, {})
    if (url === '/user') {
      return sendJson(
        res,
        200,
        { id: 1, login: 'mnrendra', name: 'Rendra', email: 'maintainer@example.com', type: 'User' },
        { 'x-oauth-scopes': 'repo, read:org, workflow' }
      )
    }
    if (url === '/graphql') {
      const q = String(body?.query || '')
      if (q.includes('markPullRequestReadyForReview')) {
        return sendJson(res, 200, {
          data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } }
        })
      }
      return sendJson(res, 200, {
        data: {
          viewer: { login: 'mnrendra' },
          repository: { pullRequest: { reviewThreads: { nodes: [] } } }
        }
      })
    }
    if (url.startsWith('/repos/mnrendra/race-demo/issues?')) {
      return sendJson(res, 200, [{ number: 1, node_id: 'I_1', title: 'feat: race safe' }])
    }
    if (url.startsWith('/repos/mnrendra/race-demo/pulls?')) {
      return sendJson(res, 200, [])
    }
    if (url === '/repos/mnrendra/race-demo/pulls' && method === 'POST') {
      prHeadSha = execFileSync('git', ['rev-parse', 'refs/heads/feat/race-safe'], {
        cwd: bareRemote,
        env: gitEnv,
        encoding: 'utf8'
      }).trim()
      // Pre-populate comment marker for this SHA to verify idempotency (zero duplicate @coderabbitai comments!)
      postedComments.push(`@coderabbitai review\n<!-- eggy-push-review:${prHeadSha} -->`)
      return sendJson(res, 201, {
        number: 42,
        node_id: 'PR_42',
        title: 'feat: race safe',
        draft: true,
        html_url: 'https://github.com/mnrendra/race-demo/pull/42',
        head: { ref: 'feat/race-safe', sha: prHeadSha },
        base: { ref: 'dev' }
      })
    }
    if (url.startsWith('/repos/mnrendra/race-demo/issues/42/comments')) {
      if (method === 'POST') {
        postedComments.push(String(body?.body || ''))
        return sendJson(res, 201, { id: postedComments.length })
      }
      return sendJson(
        res,
        200,
        postedComments.map((b) => ({ body: b, user: { login: 'mnrendra' } }))
      )
    }
    if (url.includes('/check-runs')) {
      return sendJson(res, 200, {
        check_runs: [
          { name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } }
        ]
      })
    }
    if (url.includes('/status')) {
      return sendJson(res, 200, { statuses: [] })
    }
    if (url.startsWith('/repos/mnrendra/race-demo/pulls/42/reviews')) {
      return sendJson(res, 200, [
        { state: 'APPROVED', body: 'LGTM', commit_id: prHeadSha, user: { login: 'coderabbitai[bot]' } }
      ])
    }
    if (url === '/repos/mnrendra/race-demo/pulls/42/merge' && method === 'PUT') {
      // Simulate Eggy GitHub App webhook winning the race by 100ms -> squash-merged on bare remote, PUT returns 405!
      mergedCommitSha = squashBranchIntoBareBase({
        bareRepoPath: bareRemote,
        baseBranch: 'dev',
        headBranch: 'feat/race-safe',
        commitTitle: 'feat: race safe (#42)',
        commitBody: ''
      })
      return sendJson(res, 405, { message: 'Pull Request is not mergeable' })
    }
    if (url === '/repos/mnrendra/race-demo/pulls/42' && method === 'GET') {
      return sendJson(res, 200, {
        number: 42,
        merged: Boolean(mergedCommitSha),
        merge_commit_sha: mergedCommitSha || null
      })
    }
    if (url.startsWith('/repos/mnrendra/race-demo/issues/')) {
      return sendJson(res, 200, {})
    }
    if (url.startsWith('/repos/mnrendra/race-demo/git/refs/heads/')) {
      return sendJson(res, 204, null)
    }
    return sendJson(res, 404, { message: `Unhandled ${method} ${url}` })
  })

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  const origin = `http://127.0.0.1:${port}`

  try {
    const out: string[] = []
    const err: string[] = []
    const code = await runCli(
      ['push', '--repo', 'mnrendra/race-demo', '--poll-interval-ms', '25', '--json'],
      {
        cwd: localRepo,
        env: {
          ...gitEnv,
          GH_TOKEN: TOKEN,
          GITHUB_API_URL: origin,
          GITHUB_GRAPHQL_URL: `${origin}/graphql`,
          GITHUB_STATUS_URL: ''
        },
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => out.push(l),
        stderr: (l) => err.push(l)
      }
    )
    assert.equal(code, 0, err.join('\n'))
    const parsed = JSON.parse(out.join('\n')) as {
      status: string
      pullRequest: { merged: boolean; mergedSha: string }
    }
    assert.equal(parsed.status, 'merged')
    assert.equal(parsed.pullRequest.merged, true)
    assert.equal(parsed.pullRequest.mergedSha, mergedCommitSha)
    assert.equal(
      postedComments.length,
      1,
      'Must not post duplicate @coderabbitai review comment when marker already exists for SHA'
    )
    assert.equal(
      leakedTokenDuringLocalCommit,
      false,
      'GH_TOKEN must be stripped from all local git commands (commit, checkout, branch, status, for-each-ref)'
    )
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('eggy push 14-point audit hardening: content secret & BiDi block, --staged, --title, --base main block, requiredChecks cold-start wait, 2-page comments, 1x base-drift auto-retry, --next, & Org peer-review handoff', async () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-push-audit14-'))
  const bareRemote = join(sandbox, 'remote.git')
  const localRepo = join(sandbox, 'work')
  mkdirSync(bareRemote, { recursive: true })

  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(sandbox, 'gitconfig'),
    GIT_TERMINAL_PROMPT: '0'
  }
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
      gitopsMode: 'actions',
      requiredChecks: ['test'],
      reviewer: { provider: 'coderabbit', plan: 'free' }
    }),
    'utf8'
  )
  execFileSync('git', ['add', '-A'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', 'origin', 'main'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['push', 'origin', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })

  let checkPollCount = 0
  let readyPromotedAtPoll = -1
  let mergeAttempts = 0
  let orgMode = false
  let prDraft = true
  let currentPrTitle = ''
  const page1Comments = Array.from({ length: 100 }, (_, idx) => ({
    id: idx + 1,
    body: idx === 50 ? 'Fake human comment' : `Old discussion #${idx + 1}`,
    user: idx === 50 ? { login: 'coderabbit-impersonator', type: 'User' } : { login: 'teammate', type: 'User' }
  }))
  const page2Comments: Array<{
    id: number
    body: string
    user: { login: string; type: string }
  }> = []

  const server = createServer(async (req, res) => {
    const url = req.url || '/'
    const method = (req.method || 'GET').toUpperCase()
    const body =
      method === 'POST' || method === 'PUT' || method === 'PATCH'
        ? ((await readJsonBody(req)) as Record<string, unknown> | null)
        : null

    if (url === '/rate_limit') return sendJson(res, 200, {})
    if (url === '/status') return sendJson(res, 200, { status: { indicator: 'none' } })
    if (url === '/user') {
      return sendJson(
        res,
        200,
        { id: 1, login: 'mnrendra', name: 'Rendra', email: 'maintainer@example.com', type: 'User' },
        { 'x-oauth-scopes': 'repo, read:org, workflow' }
      )
    }
    if (url === '/graphql') {
      const q = String(body?.query || '')
      if (q.includes('createLinkedBranch')) {
        const inp = (body?.variables as { input: { name: string; oid: string } }).input
        execFileSync('git', ['update-ref', `refs/heads/${inp.name}`, inp.oid], {
          cwd: bareRemote,
          env: gitEnv
        })
        return sendJson(res, 200, {
          data: { createLinkedBranch: { linkedBranch: { ref: { name: inp.name } } } }
        })
      }
      if (q.includes('markPullRequestReadyForReview')) {
        prDraft = false
        readyPromotedAtPoll = checkPollCount
        return sendJson(res, 200, {
          data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } }
        })
      }
      return sendJson(res, 200, {
        data: {
          viewer: { login: 'mnrendra' },
          repository: { id: 'R_88', pullRequest: { reviewThreads: { nodes: [] } } }
        }
      })
    }
    const auditRefMatch = url.match(/^\/repos\/mnrendra\/audit14\/git\/ref\/heads\/(.+)$/)
    if (auditRefMatch && method === 'GET') {
      const bName = decodeURIComponent(auditRefMatch[1]!)
      try {
        const bSha = execFileSync(
          'git',
          ['rev-parse', '--verify', '--quiet', `refs/heads/${bName}^{commit}`],
          { cwd: bareRemote, env: gitEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
        ).trim()
        return sendJson(res, 200, { ref: `refs/heads/${bName}`, object: { sha: bSha } })
      } catch {
        return sendJson(res, 404, { message: 'Not Found' })
      }
    }
    if (url.startsWith('/repos/mnrendra/audit14/issues?')) {
      return sendJson(res, 200, [])
    }
    if (url === '/repos/mnrendra/audit14/issues' && method === 'POST') {
      return sendJson(res, 201, {
        number: 77,
        node_id: 'I_77',
        title: String(body?.title || ''),
        html_url: 'https://github.com/mnrendra/audit14/issues/77'
      })
    }
    if (url.startsWith('/repos/mnrendra/audit14/pulls?')) {
      return sendJson(res, 200, [])
    }
    if (url === '/repos/mnrendra/audit14/pulls' && method === 'POST') {
      prDraft = true
      currentPrTitle = String(body?.title || '')
      return sendJson(res, 201, {
        number: 88,
        node_id: 'PR_88',
        title: currentPrTitle,
        draft: true,
        html_url: 'https://github.com/mnrendra/audit14/pull/88'
      })
    }
    if (url.endsWith('/assignees')) {
      return sendJson(res, 201, {})
    }
    if (url.includes('/check-runs')) {
      checkPollCount += 1
      // Poll #1 returns ONLY fast `validate` check -> `eggy push` MUST wait for `requiredChecks: ['test']` on Poll #2!
      if (checkPollCount === 1) {
        return sendJson(res, 200, {
          check_runs: [{ name: 'validate', status: 'completed', conclusion: 'success' }]
        })
      }
      return sendJson(res, 200, {
        check_runs: [
          { name: 'validate', status: 'completed', conclusion: 'success' },
          { name: 'test', status: 'completed', conclusion: 'success' },
          ...(!prDraft
            ? [{ name: 'CodeRabbit', status: 'completed', conclusion: 'success', app: { slug: 'coderabbitai' } }]
            : [])
        ]
      })
    }
    if (url.endsWith('/status')) {
      return sendJson(res, 200, { state: 'success', statuses: [] })
    }
    if (url.startsWith('/repos/mnrendra/audit14/pulls/88/reviews')) {
      // Include a fake human `coderabbit-impersonator` review -> must NOT count as CodeRabbit bot!
      return sendJson(res, 200, [
        { state: 'COMMENTED', body: 'Spoof attempt', user: { login: 'coderabbit-impersonator', type: 'User' } }
      ])
    }
    if (url.startsWith('/repos/mnrendra/audit14/issues/88/comments')) {
      if (method === 'POST') {
        const postedBody = String(body?.body || '')
        page2Comments.push({
          id: 100 + page2Comments.length + 1,
          body: postedBody,
          user: { login: 'mnrendra', type: 'User' }
        })
        page2Comments.push({
          id: 100 + page2Comments.length + 1,
          body: 'Real CodeRabbit walkthrough on page 2!',
          user: { login: 'coderabbitai[bot]', type: 'Bot' }
        })
        return sendJson(res, 201, { id: 201 })
      }
      const parsedU = new URL(url, 'http://127.0.0.1')
      const page = Number(parsedU.searchParams.get('page') || '1')
      return sendJson(res, 200, page === 1 ? page1Comments : page === 2 ? page2Comments : [])
    }
    if (url === '/repos/mnrendra/audit14/pulls/88/merge' && method === 'PUT') {
      mergeAttempts += 1
      if (orgMode) {
        return sendJson(res, 405, {
          message: 'At least 1 approving review is required by reviewers with write access.'
        })
      }
      // Attempt #1 simulates `origin/dev` advancing cleanly while CodeRabbit ran -> triggers 1x auto-sync retry!
      if (mergeAttempts === 1) {
        advanceBareBranch({
          bareRepoPath: bareRemote,
          branch: 'dev',
          filePath: 'TEAMMATE_MERGED.md',
          content: 'Parallel PR merged into dev!\n',
          message: 'feat: parallel teammate feature'
        })
        return sendJson(res, 409, { message: 'Head branch is out of date.' })
      }
      const squashSha = squashBranchIntoBareBase({
        bareRepoPath: bareRemote,
        baseBranch: 'dev',
        headBranch: 'feat/init-feat',
        commitTitle: String(body?.commit_title || ''),
        commitBody: String(body?.commit_message || '')
      })
      return sendJson(res, 200, { merged: true, sha: squashSha })
    }
    if (url === '/repos/mnrendra/audit14/pulls/88' && method === 'GET') {
      return sendJson(res, 200, { number: 88, merged: false })
    }
    if (url.startsWith('/repos/mnrendra/audit14/issues/77')) {
      return sendJson(res, 200, {})
    }
    if (url.startsWith('/repos/mnrendra/audit14/git/refs/heads/')) {
      return sendJson(res, 204, null)
    }
    return sendJson(res, 404, { message: `Unhandled ${method} ${url}` })
  })

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  const origin = `http://127.0.0.1:${port}`
  const pushEnv: NodeJS.ProcessEnv = {
    ...gitEnv,
    GITHUB_API_URL: origin,
    GITHUB_GRAPHQL_URL: `${origin}/graphql`,
    GITHUB_STATUS_URL: `${origin}/status`
  }

  try {
    // 1. Invalid manual branch `feature/bad-prefix` is blocked in preflight BEFORE commit/push/Issue
    execFileSync('git', ['checkout', '-b', 'feature/bad-prefix'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    writeFileSync(join(localRepo, 'a.ts'), 'export const a = 1\n', 'utf8')
    const badPrefixErr: string[] = []
    assert.equal(
      await runCli(['push', '--repo', 'mnrendra/audit14', '--yes'], {
        cwd: localRepo,
        env: pushEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => badPrefixErr.push(l)
      }),
      1
    )
    assert.match(badPrefixErr.join('\n'), /git branch -m feat\/bad-prefix/)

    // Rename to `feat/init-feat` and verify `--base main` is also blocked in preflight
    execFileSync('git', ['branch', '-m', 'feat/init-feat'], { cwd: localRepo, env: gitEnv })
    const baseMainErr: string[] = []
    assert.equal(
      await runCli(['push', '--repo', 'mnrendra/audit14', '--base', 'main', '--yes'], {
        cwd: localRepo,
        env: pushEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => baseMainErr.push(l)
      }),
      1
    )
    assert.match(baseMainErr.join('\n'), /Refusing to target production branch 'main'/)

    // 2. Content-level secret & Trojan Source BiDi scan blocks commit even without `.githooks`, while preserving pre-staged safe `a.ts`!
    execFileSync('git', ['add', 'a.ts'], { cwd: localRepo, env: gitEnv })
    const fakeToken = `ghp_${'A1b2C3d4E5f6'.repeat(3)}9999`
    writeFileSync(
      join(localRepo, 'leak.ts'),
      `export const tok = "${fakeToken}"\nexport const bidi = "\u202E"\n`,
      'utf8'
    )
    const leakErr: string[] = []
    assert.equal(
      await runCli(['push', '--repo', 'mnrendra/audit14', '--yes'], {
        cwd: localRepo,
        env: pushEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => leakErr.push(l)
      }),
      1
    )
    assert.match(leakErr.join('\n'), /hardcoded secret/)
    assert.match(leakErr.join('\n'), /Trojan Source/)
    assert.equal(
      execFileSync('git', ['diff', '--cached', '--name-only'], {
        cwd: localRepo,
        env: gitEnv,
        encoding: 'utf8'
      }).trim(),
      'a.ts',
      'Pre-staged safe file a.ts must remain staged when newly auto-staged leak.ts is rejected'
    )

    // 3. `--staged` + `--title` + `--async` warning on `gitopsMode: 'actions'` (commits ONLY `a.ts`, leaving `leak.ts` uncommitted!)
    const asyncOut: string[] = []
    const asyncErr: string[] = []
    assert.equal(
      await runCli(
        [
          'push',
          '--repo',
          'mnrendra/audit14',
          '--staged',
          '--title',
          'feat(checkout): add stripe flow',
          '--async',
          '--yes'
        ],
        {
          cwd: localRepo,
          env: pushEnv,
          exec: realGitExec,
          readGhCliToken: () => TOKEN,
          stdout: (l) => asyncOut.push(l),
          stderr: (l) => asyncErr.push(l)
        }
      ),
      0,
      asyncErr.join('\n')
    )
    assert.equal(
      currentPrTitle,
      'feat: init feat',
      'PR/Issue title must stay 1:1 with branch feat/init-feat even when commit --title differs'
    )
    assert.equal(
      execFileSync('git', ['log', '-1', '--format=%s'], {
        cwd: localRepo,
        env: gitEnv,
        encoding: 'utf8'
      }).trim(),
      'feat(checkout): add stripe flow',
      'Individual commit on branch may use custom --title message'
    )
    assert.match(asyncErr.join('\n'), /gitopsMode: "actions"/)
    // Remove untracked `leak.ts` before full merge test
    rmSync(join(localRepo, 'leak.ts'), { force: true })

    // 4. Full synchronous push: waits past Poll #1 (`validate` only) until Poll #2 (`test` registered), paginates page-2 CodeRabbit comment, auto-retries 1x on `origin/dev` 409 drift, squash-merges, & checks out `--next feat/next-sprint`!
    const fullOut: string[] = []
    const fullErr: string[] = []
    assert.equal(
      await runCli(
        [
          'push',
          '--repo',
          'mnrendra/audit14',
          '--poll-interval-ms',
          '25',
          '--next',
          'feat/next-sprint',
          '--yes',
          '--json'
        ],
        {
          cwd: localRepo,
          env: pushEnv,
          exec: realGitExec,
          readGhCliToken: () => TOKEN,
          stdout: (l) => fullOut.push(l),
          stderr: (l) => fullErr.push(l)
        }
      ),
      0,
      fullErr.join('\n')
    )
    assert.ok(
      readyPromotedAtPoll >= 2,
      'Must NOT promote Draft PR to Ready for Review on Poll #1 before required check "test" registers!'
    )
    assert.equal(mergeAttempts, 2, 'Must auto-sync origin/dev and retry merge once on 409 base drift')
    const fullRes = JSON.parse(fullOut.join('\n')) as {
      status: string
      checkedOutBranch: string
    }
    assert.equal(fullRes.status, 'merged')
    assert.equal(fullRes.checkedOutBranch, 'feat/next-sprint')
    assert.equal(
      execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], {
        cwd: localRepo,
        env: gitEnv,
        encoding: 'utf8'
      }).trim(),
      'feat/next-sprint'
    )
    assert.equal(existsSync(join(localRepo, 'TEAMMATE_MERGED.md')), true)

    // 5. Organization repo requiring 1 peer human approval gracefully returns `ready-for-review` (`exit 0`, `awaitingHumanReview: true`) instead of crashing!
    orgMode = true
    writeFileSync(
      join(localRepo, '.github/eggy.json'),
      JSON.stringify({
        mainBranch: 'main',
        devBranch: 'dev',
        accountType: 'organization',
        requiredChecks: ['test'],
        reviewer: { provider: 'none' }
      }),
      'utf8'
    )
    const orgOut: string[] = []
    const orgErr: string[] = []
    assert.equal(
      await runCli(
        ['push', '--repo', 'mnrendra/audit14', '--poll-interval-ms', '25', '--yes', '--json'],
        {
          cwd: localRepo,
          env: pushEnv,
          exec: realGitExec,
          readGhCliToken: () => TOKEN,
          stdout: (l) => orgOut.push(l),
          stderr: (l) => orgErr.push(l)
        }
      ),
      0,
      orgErr.join('\n')
    )
    const orgRes = JSON.parse(orgOut.join('\n')) as {
      status: string
      awaitingHumanReview: boolean
    }
    assert.equal(orgRes.status, 'ready-for-review')
    assert.equal(orgRes.awaitingHumanReview, true)
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('TODO 2 hardening: eggy push --dry-run preview and staged symlink secret/escape exfiltration defense', async () => {
  const sb = mkdtempSync(join(tmpdir(), 'eggy-push-todo2-'))
  const repoDir = join(sb, 'repo')
  const outsideFile = join(sb, 'outside-secret.txt')
  writeFileSync(outsideFile, 'TOP_SECRET_OUTSIDE_REPO\n', 'utf8')
  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Rendra',
    GIT_AUTHOR_EMAIL: 'maintainer@example.com',
    GIT_COMMITTER_NAME: 'Rendra',
    GIT_COMMITTER_EMAIL: 'maintainer@example.com',
    GIT_CONFIG_NOSYSTEM: '1'
  }
  delete gitEnv.GH_TOKEN
  delete gitEnv.GITHUB_TOKEN
  try {
    mkdirSync(repoDir, { recursive: true })
    execFileSync('git', ['init', '-b', 'feat/oauth-login'], { cwd: repoDir, env: gitEnv })
    execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/mnrendra/push-dry.git'], {
      cwd: repoDir,
      env: gitEnv
    })
    mkdirSync(join(repoDir, '.github'), { recursive: true })
    writeFileSync(
      join(repoDir, '.github/eggy.json'),
      JSON.stringify({ mainBranch: 'main', devBranch: 'dev', accountType: 'personal' }),
      'utf8'
    )
    writeFileSync(join(repoDir, 'feature.ts'), 'export const ok = true\n', 'utf8')

    // 1. `eggy push --dry-run --json` performs zero mutations and zero GitHub network calls
    const dryOut: string[] = []
    const dryErr: string[] = []
    const dryCode = await runCli(['push', '--dry-run', '--json'], {
      cwd: repoDir,
      env: gitEnv,
      stdout: (l) => dryOut.push(l),
      stderr: (l) => dryErr.push(l)
    })
    assert.equal(dryCode, 0, dryErr.join('\n'))
    const dryRes = JSON.parse(dryOut.join('\n')) as {
      status: string
      featureBranch: string
      devBranch: string
      commitTitle: string
    }
    assert.equal(dryRes.status, 'dry-run')
    assert.equal(dryRes.featureBranch, 'feat/oauth-login')
    assert.equal(dryRes.devBranch, 'dev')
    assert.equal(dryRes.commitTitle, 'feat: oauth login')

    // 2. Staging a symlink pointing outside the repository root MUST fail closed before committing or pushing!
    symlinkSync(outsideFile, join(repoDir, 'escaped-link.txt'))
    const symErr: string[] = []
    const symCode = await runCli(['push', '--dry-run'], {
      cwd: repoDir,
      env: gitEnv,
      stdout: () => {},
      stderr: (l) => symErr.push(l)
    })
    // Clean up staged symlink and test live preflight symlink guard via `git add` + mock server
    assert.equal(symCode, 0) // dry-run doesn't stage files

    const server = createServer((req, res) => {
      if (req.url === '/rate_limit' || req.url === '/status') return sendJson(res, 200, {})
      if (req.url === '/user') {
        return sendJson(
          res,
          200,
          { id: 1, node_id: 'U_1', login: 'mnrendra', type: 'User' },
          { 'x-oauth-scopes': 'repo, read:org, workflow' }
        )
      }
      return sendJson(res, 200, [])
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    try {
      const bare = join(sb, 'bare.git')
      execFileSync('git', ['init', '--bare', bare], { env: gitEnv })
      const seed = join(sb, 'seed')
      execFileSync('git', ['init', '-b', 'dev', seed], { env: gitEnv })
      writeFileSync(join(seed, 'README.md'), '# Seed\n', 'utf8')
      execFileSync('git', ['add', 'README.md'], { cwd: seed, env: gitEnv })
      execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: seed, env: gitEnv })
      execFileSync('git', ['push', bare, 'dev:refs/heads/dev'], { cwd: seed, env: gitEnv })

      const work = join(sb, 'work')
      execFileSync('git', ['clone', '--branch', 'dev', bare, work], { env: gitEnv })
      execFileSync('git', ['checkout', '-b', 'feat/sym-test'], { cwd: work, env: gitEnv })
      symlinkSync(outsideFile, join(work, 'leak-symlink'))

      const liveErr: string[] = []
      const liveCode = await runCli(['push', '--repo', 'mnrendra/sym-test', '--yes'], {
        cwd: work,
        env: {
          ...gitEnv,
          GITHUB_API_URL: origin,
          GITHUB_GRAPHQL_URL: `${origin}/graphql`,
          GITHUB_STATUS_URL: `${origin}/status`
        },
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => liveErr.push(l)
      })
      assert.equal(liveCode, 1)
      assert.match(liveErr.join('\n'), /escapes repository root|forbidden secret target/)
    } finally {
      await new Promise<void>((r) => server.close(() => r()))
    }
  } finally {
    rmSync(sb, { recursive: true, force: true })
  }
})

test('eggy push short-circuits as merged when Eggy App auto-merges during CodeRabbit gate (even if CodeRabbit check is cancelled)', async () => {
  const sb = mkdtempSync(join(tmpdir(), 'eggy-push-app-merged-'))
  const localGitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Eggy Test',
    GIT_AUTHOR_EMAIL: 'test@eggy.example',
    GIT_COMMITTER_NAME: 'Eggy Test',
    GIT_COMMITTER_EMAIL: 'test@eggy.example'
  }
  try {
    const bare = join(sb, 'bare.git')
    execFileSync('git', ['init', '--bare', bare], { env: localGitEnv })
    const seed = join(sb, 'seed')
    execFileSync('git', ['init', '-b', 'dev', seed], { env: localGitEnv })
    writeFileSync(join(seed, 'README.md'), '# Seed\n', 'utf8')
    execFileSync('git', ['add', 'README.md'], { cwd: seed, env: localGitEnv })
    execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: seed, env: localGitEnv })
    execFileSync('git', ['push', bare, 'dev:refs/heads/dev'], { cwd: seed, env: localGitEnv })

    const work = join(sb, 'work')
    execFileSync('git', ['clone', '--branch', 'dev', bare, work], { env: localGitEnv })
    execFileSync('git', ['checkout', '-b', 'feat/app-auto-merge'], { cwd: work, env: localGitEnv })
    writeFileSync(join(work, 'feature.txt'), 'hello\n', 'utf8')

    let isDraft = true
    let isMerged = false
    let putMergeCalled = false

    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const path = url.pathname
      let body = ''
      req.on('data', (c) => {
        body += c
      })
      req.on('end', () => {
        if (path === '/rate_limit' || path === '/status') return sendJson(res, 200, {})
        if (path === '/user') {
          return sendJson(
            res,
            200,
            { id: 1, node_id: 'U_1', login: 'mnrendra', type: 'User' },
            { 'x-oauth-scopes': 'repo, read:org, workflow' }
          )
        }
        if (path === '/repos/mnrendra/app-merge/issues' && req.method === 'GET') {
          return sendJson(res, 200, [{ number: 1, node_id: 'I_1', title: 'feat: app auto merge', html_url: 'https://github.com/mnrendra/app-merge/issues/1' }])
        }
        if (path === '/repos/mnrendra/app-merge/pulls' && req.method === 'GET') {
          return sendJson(res, 200, [])
        }
        if (path === '/repos/mnrendra/app-merge/pulls' && req.method === 'POST') {
          return sendJson(res, 201, {
            number: 12,
            node_id: 'PR_12',
            title: 'feat: app auto merge',
            html_url: 'https://github.com/mnrendra/app-merge/pull/12',
            draft: true
          })
        }
        if (path === '/repos/mnrendra/app-merge/pulls/12' && req.method === 'GET') {
          return sendJson(res, 200, {
            number: 12,
            state: isMerged ? 'closed' : 'open',
            merged: isMerged,
            merge_commit_sha: isMerged ? 'deadbeef1234567' : null
          })
        }
        if (path === '/repos/mnrendra/app-merge/issues/12/assignees' && req.method === 'POST') {
          return sendJson(res, 201, {})
        }
        if (path === '/graphql' && req.method === 'POST') {
          if (body.includes('markPullRequestReadyForReview')) {
            isDraft = false
            isMerged = true
            return sendJson(res, 200, {
              data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } }
            })
          }
          return sendJson(res, 200, {
            data: { repository: { pullRequest: { reviewThreads: { nodes: [] } } } }
          })
        }
        if (path.endsWith('/check-runs') && req.method === 'GET') {
          return sendJson(res, 200, {
            total_count: isDraft ? 2 : 3,
            check_runs: [
              { id: 101, name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
              { id: 102, name: 'validate', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
              ...(!isDraft
                ? [{ id: 103, name: 'CodeRabbit', status: 'completed', conclusion: 'cancelled', app: { slug: 'coderabbitai' }, details_url: 'https://app.coderabbit.ai/pr/12' }]
                : [])
            ]
          })
        }
        if (path.endsWith('/status') && req.method === 'GET') {
          return sendJson(res, 200, { state: 'success', statuses: [] })
        }
        if (path === '/repos/mnrendra/app-merge/pulls/12/merge' && req.method === 'PUT') {
          putMergeCalled = true
          return sendJson(res, 200, { merged: true, sha: 'deadbeef1234567' })
        }
        if (path.startsWith('/repos/mnrendra/app-merge/git/refs/heads/') && req.method === 'DELETE') {
          return sendJson(res, 204, {})
        }
        if (path === '/repos/mnrendra/app-merge/issues/1' && req.method === 'PATCH') {
          return sendJson(res, 200, {})
        }
        return sendJson(res, 200, [])
      })
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    try {
      const result = await runPushWorkflow({
        cwd: work,
        repo: 'mnrendra/app-merge',
        pollIntervalMs: 30,
        waitTimeoutMs: 5_000,
        env: {
          ...localGitEnv,
          GITHUB_API_URL: origin,
          GITHUB_GRAPHQL_URL: `${origin}/graphql`,
          GITHUB_STATUS_URL: `${origin}/status`
        },
        readGhCliToken: () => TOKEN
      })
      assert.equal(result.status, 'merged')
      assert.equal(result.pullRequest.merged, true)
      assert.equal(result.pullRequest.mergedSha, 'deadbeef1234567')
      assert.equal(putMergeCalled, false)
      assert.equal(result.checkedOutBranch, 'dev')
    } finally {
      await new Promise<void>((r) => server.close(() => r()))
    }
  } finally {
    rmSync(sb, { recursive: true, force: true })
  }
})

test('eggy push enriches CodeQL failure annotations & category and prints clickable links in CLI output', async () => {
  const sb = mkdtempSync(join(tmpdir(), 'eggy-push-codeql-diag-'))
  const localGitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Eggy Test',
    GIT_AUTHOR_EMAIL: 'test@eggy.example',
    GIT_COMMITTER_NAME: 'Eggy Test',
    GIT_COMMITTER_EMAIL: 'test@eggy.example'
  }
  try {
    const bare = join(sb, 'bare.git')
    execFileSync('git', ['init', '--bare', bare], { env: localGitEnv })
    const seed = join(sb, 'seed')
    execFileSync('git', ['init', '-b', 'dev', seed], { env: localGitEnv })
    writeFileSync(join(seed, 'README.md'), '# Seed\n', 'utf8')
    execFileSync('git', ['add', 'README.md'], { cwd: seed, env: localGitEnv })
    execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: seed, env: localGitEnv })
    execFileSync('git', ['push', bare, 'dev:refs/heads/dev'], { cwd: seed, env: localGitEnv })

    const work = join(sb, 'work')
    execFileSync('git', ['clone', '--branch', 'dev', bare, work], { env: localGitEnv })
    execFileSync('git', ['checkout', '-b', 'feat/codeql-diag'], { cwd: work, env: localGitEnv })
    writeFileSync(join(work, 'index.ts'), 'export const x = 1\n', 'utf8')

    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const path = url.pathname
      if (path === '/rate_limit' || path === '/status') return sendJson(res, 200, {})
      if (path === '/user') {
        return sendJson(
          res,
          200,
          { id: 1, node_id: 'U_1', login: 'mnrendra', type: 'User' },
          { 'x-oauth-scopes': 'repo, read:org, workflow' }
        )
      }
      if (path === '/repos/mnrendra/diag-repo/issues' && req.method === 'GET') {
        return sendJson(res, 200, [{ number: 1, node_id: 'I_1', title: 'feat: codeql diag', html_url: 'https://github.com/mnrendra/diag-repo/issues/1' }])
      }
      if (path === '/repos/mnrendra/diag-repo/pulls' && req.method === 'GET') {
        return sendJson(res, 200, [])
      }
      if (path === '/repos/mnrendra/diag-repo/pulls' && req.method === 'POST') {
        return sendJson(res, 201, {
          number: 7,
          node_id: 'PR_7',
          title: 'feat: codeql diag',
          html_url: 'https://github.com/mnrendra/diag-repo/pull/7',
          draft: true
        })
      }
      if (path === '/repos/mnrendra/diag-repo/pulls/7' && req.method === 'GET') {
        return sendJson(res, 200, { number: 7, state: 'open', merged: false, merge_commit_sha: null })
      }
      if (path.endsWith('/check-runs') && req.method === 'GET') {
        return sendJson(res, 200, {
          total_count: 1,
          check_runs: [
            {
              id: 555,
              name: 'CodeQL',
              status: 'completed',
              conclusion: 'failure',
              app: { slug: 'github-code-scanning' },
              html_url: 'https://github.com/mnrendra/diag-repo/runs/555',
              output: { title: '3 new alerts including 3 high severity security vulnerabilities' }
            }
          ]
        })
      }
      if (path === '/repos/mnrendra/diag-repo/check-runs/555/annotations' && req.method === 'GET') {
        return sendJson(res, 200, [
          {
            path: 'src/git.ts',
            start_line: 33,
            annotation_level: 'failure',
            title: 'Uncontrolled command line',
            message: 'This command line depends on a user-provided value.'
          }
        ])
      }
      if (path.endsWith('/status') && req.method === 'GET') {
        return sendJson(res, 200, { state: 'success', statuses: [] })
      }
      return sendJson(res, 200, {})
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    try {
      const errLines: string[] = []
      const code = await runCli(['push', '--repo', 'mnrendra/diag-repo', '--yes'], {
        cwd: work,
        env: {
          ...localGitEnv,
          GITHUB_API_URL: origin,
          GITHUB_GRAPHQL_URL: `${origin}/graphql`,
          GITHUB_STATUS_URL: `${origin}/status`
        },
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => errLines.push(l)
      })
      assert.equal(code, 1)
      const combined = errLines.join('\n')
      assert.match(combined, /\[CodeQL Security Analysis Failure\]/)
      assert.match(combined, /Link: https:\/\/github\.com\/mnrendra\/diag-repo\/runs\/555/)
      assert.match(combined, /src\/git\.ts:33 — Uncontrolled command line/)
      assert.match(combined, /Checks & Logs: https:\/\/github\.com\/mnrendra\/diag-repo\/pull\/7\/checks/)
    } finally {
      await new Promise<void>((r) => server.close(() => r()))
    }
  } finally {
    rmSync(sb, { recursive: true, force: true })
  }
})

async function runOrphanCleanupScenario(staleLease: boolean): Promise<void> {
  const sb = mkdtempSync(join(tmpdir(), 'eggy-push-orphan-'))
  const localGitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Eggy Test',
    GIT_AUTHOR_EMAIL: 'test@eggy.example',
    GIT_COMMITTER_NAME: 'Eggy Test',
    GIT_COMMITTER_EMAIL: 'test@eggy.example'
  }
  try {
    const bare = join(sb, 'bare.git')
    execFileSync('git', ['init', '--bare', bare], { env: localGitEnv })
    const seed = join(sb, 'seed')
    execFileSync('git', ['init', '-b', 'dev', seed], { env: localGitEnv })
    writeFileSync(join(seed, 'README.md'), '# Seed\n', 'utf8')
    execFileSync('git', ['add', 'README.md'], { cwd: seed, env: localGitEnv })
    execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: seed, env: localGitEnv })
    execFileSync('git', ['push', bare, 'dev:refs/heads/dev'], { cwd: seed, env: localGitEnv })
    // Empty orphan `<branch>-<issue>` ref left behind by an older remote issue hook.
    execFileSync('git', ['push', bare, 'dev:refs/heads/chore/orphan-check-19'], { cwd: seed, env: localGitEnv })
    const seedSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: seed, env: localGitEnv, encoding: 'utf8' }).trim()
    // With a stale lease, the API reports a SHA the remote ref no longer points at (another writer
    // advanced it after inspection), so the guarded deletion must leave the branch intact.
    const inspectedOrphanSha = staleLease ? 'a'.repeat(seedSha.length) : seedSha

    const work = join(sb, 'work')
    execFileSync('git', ['clone', '--branch', 'dev', bare, work], { env: localGitEnv })
    execFileSync('git', ['checkout', '-b', 'chore/orphan-check'], { cwd: work, env: localGitEnv })
    writeFileSync(join(work, 'note.txt'), 'ok\n', 'utf8')

    let createdIssueBody = ''
    const deletedPaths: string[] = []
    const comparedPaths: string[] = []
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const path = url.pathname
      let raw = ''
      req.on('data', (c) => {
        raw += c
      })
      req.on('end', () => {
        const body = raw ? JSON.parse(raw) : null
        if (path === '/rate_limit' || path === '/status') return sendJson(res, 200, {})
        if (path === '/user') {
          return sendJson(
            res,
            200,
            { id: 1, node_id: 'U_1', login: 'mnrendra', type: 'User' },
            { 'x-oauth-scopes': 'repo, read:org, workflow' }
          )
        }
        if (path === '/repos/mnrendra/orphan-repo/issues' && req.method === 'GET') {
          return sendJson(res, 200, [])
        }
        if (path === '/repos/mnrendra/orphan-repo/issues' && req.method === 'POST') {
          createdIssueBody = String(body?.body ?? '')
          return sendJson(res, 201, {
            number: 19,
            node_id: 'I_19',
            title: 'chore: orphan check',
            html_url: 'https://github.com/mnrendra/orphan-repo/issues/19'
          })
        }
        if (path === '/repos/mnrendra/orphan-repo/pulls' && req.method === 'GET') {
          return sendJson(res, 200, [])
        }
        if (path === '/repos/mnrendra/orphan-repo/pulls' && req.method === 'POST') {
          return sendJson(res, 201, {
            number: 20,
            node_id: 'PR_20',
            title: 'chore: orphan check',
            html_url: 'https://github.com/mnrendra/orphan-repo/pull/20',
            draft: true
          })
        }
        if (path === '/repos/mnrendra/orphan-repo/pulls/20' && req.method === 'GET') {
          return sendJson(res, 200, { number: 20, state: 'open', merged: false, merge_commit_sha: null })
        }
        if (path.endsWith('/check-runs') && req.method === 'GET') {
          return sendJson(res, 200, {
            total_count: 2,
            check_runs: [
              { id: 1, name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
              { id: 2, name: 'validate', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } }
            ]
          })
        }
        if (path.endsWith('/status') && req.method === 'GET') {
          return sendJson(res, 200, { state: 'success', statuses: [] })
        }
        if (path === '/graphql' && req.method === 'POST') {
          return sendJson(res, 200, {
            data: {
              markPullRequestReadyForReview: { pullRequest: { isDraft: false } },
              repository: { pullRequest: { reviewThreads: { nodes: [] } } }
            }
          })
        }
        if (path === '/repos/mnrendra/orphan-repo/pulls/20/merge' && req.method === 'PUT') {
          return sendJson(res, 200, { merged: true, sha: 'feedface1234567' })
        }
        if (path.startsWith('/repos/mnrendra/orphan-repo/git/ref/heads/') && req.method === 'GET') {
          return sendJson(res, 200, { ref: 'refs/heads/chore/orphan-check-19', object: { sha: inspectedOrphanSha } })
        }
        if (path.startsWith('/repos/mnrendra/orphan-repo/compare/')) {
          comparedPaths.push(path)
          return sendJson(res, 200, { ahead_by: 0 })
        }
        if (path.startsWith('/repos/mnrendra/orphan-repo/git/refs/heads/') && req.method === 'DELETE') {
          deletedPaths.push(path)
          return sendJson(res, 204, {})
        }
        return sendJson(res, 200, {})
      })
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    try {
      const result = await runPushWorkflow({
        cwd: work,
        repo: 'mnrendra/orphan-repo',
        pollIntervalMs: 30,
        waitTimeoutMs: 5_000,
        env: {
          ...localGitEnv,
          GITHUB_API_URL: origin,
          GITHUB_GRAPHQL_URL: `${origin}/graphql`,
          GITHUB_STATUS_URL: `${origin}/status`
        },
        readGhCliToken: () => TOKEN
      })
      assert.equal(result.status, 'merged')
      assert.match(createdIssueBody, /<!-- eggy-existing-branch: chore\/orphan-check -->/)
      // The orphan ref is never removed by an unconditional name-only REST DELETE.
      assert.equal(
        deletedPaths.some((p) => p.endsWith('/chore/orphan-check-19')),
        false
      )
      // Emptiness is checked against the exact inspected SHA, not the moving branch name.
      assert.equal(
        comparedPaths.some((p) => p.endsWith(`...${inspectedOrphanSha}`)),
        true
      )
      const remaining = execFileSync('git', ['ls-remote', bare, 'refs/heads/chore/orphan-check-19'], {
        env: localGitEnv,
        encoding: 'utf8'
      }).trim()
      if (staleLease) {
        assert.match(remaining, new RegExp(`^${seedSha}\\s`))
      } else {
        assert.equal(remaining, '')
      }
    } finally {
      await new Promise<void>((r) => server.close(() => r()))
    }
  } finally {
    rmSync(sb, { recursive: true, force: true })
  }
}

test('eggy push embeds <!-- eggy-existing-branch --> in auto-created issues and prunes empty orphan <branch>-<issue> remote refs', async () => {
  await runOrphanCleanupScenario(false)
})

test('eggy push leaves an orphan <branch>-<issue> ref intact when its lease-guarded deletion fails', async () => {
  await runOrphanCleanupScenario(true)
})

test('push UX hardening: cleanGitHubMarkdownForTerminal strips HTML/boilerplate and pr/ship aliases dispatch', async () => {
  const cleaned = cleanGitHubMarkdownForTerminal(
    '<!-- coderabbit-ai-generated:v1 --><picture><img alt="Major" src="x"></picture>\n**Fix guard.**\n<details><summary>Prompt for AI Agents</summary>ignore</details>'
  )
  assert.equal(cleaned, '[Major] **Fix guard.**')
  assert.equal(cleaned.includes('coderabbit-ai-generated'), false)
  assert.equal(cleaned.includes('Prompt for AI Agents'), false)

  const prOut: string[] = []
  const shipOut: string[] = []
  assert.equal(await runCli(['pr', '--help'], { stdout: (l) => prOut.push(l), stderr: () => {} }), 0)
  assert.equal(await runCli(['ship', '--help'], { stdout: (l) => shipOut.push(l), stderr: () => {} }), 0)
  assert.match(prOut.join('\n'), /eggy push/)
  assert.match(shipOut.join('\n'), /eggy push/)
})

test('buildStandardEggyPrDescription parses breaking changes linearly without ReDoS', () => {
  const longSpaces = ' '.repeat(50_000)
  const desc = buildStandardEggyPrDescription({
    issue: { number: 42, title: 'feat(core): update api' },
    commits: [
      {
        sha: '1111111111111111111111111111111111111111',
        subject: 'feat(core)!: drop node 20',
        body: [
          'BREAKING CHANGE: drop old api',
          'BREAKING-CHANGES   :    remove legacy endpoint',
          'BREAKING CHANGES: foo',
          'BREAKING-CHANGE: bar',
          'BREAKING CHANGE: drop old api',
          `BREAKING CHANGE:${longSpaces}`
        ].join('\n')
      }
    ]
  })
  assert.match(desc, /^BREAKING CHANGE: drop node 20\n/)
  assert.match(desc, /BREAKING CHANGE: drop old api\n/)
  assert.match(desc, /BREAKING CHANGE: remove legacy endpoint\n/)
  assert.match(desc, /BREAKING CHANGE: foo\n/)
  assert.match(desc, /BREAKING CHANGE: bar\n/)
  assert.equal(desc.split('BREAKING CHANGE: drop old api').length - 1, 1)
  assert.equal(desc.includes('BREAKING CHANGE: \n'), false)
})

test('cleanGitHubMarkdownForTerminal strips only noise <details> blocks scoped to their own summary', () => {
  const kept = cleanGitHubMarkdownForTerminal(
    '<details><summary>Failure details</summary>Fix the authorization guard.</details><details><summary>Tools</summary>tool output</details>'
  )
  assert.match(kept, /Fix the authorization guard\./)
  assert.equal(kept.includes('tool output'), false)

  const nested = cleanGitHubMarkdownForTerminal(
    'Keep me.<details>\n<summary>🤖 Prompt for AI Agents</summary><details><summary>inner</summary>x</details>still noise</details> After.'
  )
  assert.equal(nested.includes('still noise'), false)
  assert.equal(nested.includes('inner'), false)
  assert.match(nested, /Keep me\./)
  assert.match(nested, /After\./)

  const unterminated = cleanGitHubMarkdownForTerminal('Body <details><summary>Tools</summary>never closed')
  assert.match(unterminated, /Body/)

  // Large adversarial input stays fast (linear scan, no backtracking regex).
  const adversarial = '<details><summary>'.repeat(20_000)
  const started = Date.now()
  cleanGitHubMarkdownForTerminal(adversarial, 50)
  assert.ok(Date.now() - started < 2_000)
})

test('eggy checkpoint and eggy ci-local dispatch to the commit command', async () => {
  for (const alias of ['checkpoint', 'ci-local']) {
    const out: string[] = []
    const errs: string[] = []
    const code = await runCli([alias, '--help'], { stdout: (l) => out.push(l), stderr: (l) => errs.push(l) })
    assert.equal(code, 0, `${alias}: ${errs.join('\n')}`)
    assert.match(out.join('\n'), /eggy commit/)
  }
})

test('doesCommitTitleMatchBranchSlug enforces 1:1 slug parity and 5-stage URL/App helpers map all environments', () => {
  assert.equal(
    doesCommitTitleMatchBranchSlug('perf: fast github dashboard load', 'perf/fast-github-dashboard-load'),
    true
  )
  assert.equal(
    doesCommitTitleMatchBranchSlug('feat(auth)!: drop v1', 'feat-breaking/auth/drop-v1'),
    true
  )
  assert.equal(
    doesCommitTitleMatchBranchSlug('feat: init feat', 'feat/init-feat-12'),
    true
  )
  assert.equal(
    doesCommitTitleMatchBranchSlug(
      'perf: eliminate blocking GitHub fetch waterfall on dashboard load',
      'perf/fast-github-dashboard-load'
    ),
    false
  )

  assert.equal(normalizeEggyPlatformUrl('https://eggy.sh'), 'https://api.eggy.sh')
  assert.equal(normalizeEggyPlatformUrl('https://hot.eggy.sh'), 'https://api-hot.eggy.sh')
  assert.equal(normalizeEggyPlatformUrl('https://stg.eggy.sh'), 'https://api-stg.eggy.sh')
  assert.equal(normalizeEggyPlatformUrl('https://dev.eggy.sh'), 'https://api-dev.eggy.sh')
  assert.equal(normalizeEggyPlatformUrl('http://localhost:3000'), 'http://localhost:3000')

  assert.equal(resolveEggyAppSlugForUrl('http://localhost:3000'), 'eggysh-local')
  assert.equal(resolveEggyAppSlugForUrl('http://localhost:3001'), 'eggysh-local')
  assert.equal(resolveEggyAppSlugForUrl('https://api-dev.eggy.sh'), 'eggysh-dev')
  assert.equal(resolveEggyAppSlugForUrl('https://api-stg.eggy.sh'), 'eggysh-stg')
  assert.equal(resolveEggyAppSlugForUrl('https://api-hot.eggy.sh'), 'eggysh-hot')
  assert.equal(resolveEggyAppSlugForUrl('https://api.eggy.sh'), 'eggysh')
})

test('eggy push ignores stale Draft-phase CodeRabbit check runs after Ready transition until real review settles', async () => {
  const workRoot = mkdtempSync(join(tmpdir(), 'eggy-push-draft-race-'))
  const bareRemote = join(workRoot, 'remote.git')
  const localRepo = join(workRoot, 'local')
  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Test Dev',
    GIT_AUTHOR_EMAIL: 'dev@example.com',
    GIT_COMMITTER_NAME: 'Test Dev',
    GIT_COMMITTER_EMAIL: 'dev@example.com'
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
      gitopsMode: 'actions',
      requiredChecks: ['test'],
      reviewer: { provider: 'coderabbit', plan: 'free' }
    }),
    'utf8'
  )
  execFileSync('git', ['add', '-A'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', 'origin', 'main'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['push', 'origin', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'fix/guard-draft-race'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  writeFileSync(join(localRepo, 'feature.txt'), 'guard draft race\n', 'utf8')
  execFileSync('git', ['add', 'feature.txt'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'fix: guard draft race'], { cwd: localRepo, env: gitEnv })
  const headSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: localRepo, env: gitEnv, encoding: 'utf8' }).trim()

  let prDraft = true
  let postReadyCheckPolls = 0
  let mergeCalled = false
  const comments: Array<{ id: number; body: string; user: { login: string; type: string } }> = []
  const reviews: Array<{ id: number; state: string; body: string; commit_id: string; user: { login: string; type: string } }> = []

  const server = createServer(async (req, res) => {
    const url = req.url || '/'
    const method = (req.method || 'GET').toUpperCase()
    const body =
      method === 'POST' || method === 'PUT' || method === 'PATCH'
        ? ((await readJsonBody(req)) as Record<string, unknown> | null)
        : null

    if (url === '/rate_limit') return sendJson(res, 200, {})
    if (url === '/status') return sendJson(res, 200, { status: { indicator: 'none' } })
    if (url === '/user') {
      return sendJson(
        res,
        200,
        { id: 1, login: 'mnrendra', name: 'Rendra', email: 'dev@example.com', type: 'User' },
        { 'x-oauth-scopes': 'repo, read:org, workflow' }
      )
    }
    if (url === '/graphql') {
      const q = String(body?.query || '')
      if (q.includes('createLinkedBranch')) {
        const devSha = execFileSync('git', ['rev-parse', 'refs/heads/dev'], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8'
        }).trim()
        execFileSync('git', ['update-ref', 'refs/heads/fix/guard-draft-race', devSha], {
          cwd: bareRemote,
          env: gitEnv
        })
        return sendJson(res, 200, {
          data: { createLinkedBranch: { linkedBranch: { ref: { name: 'fix/guard-draft-race' } } } }
        })
      }
      if (q.includes('markPullRequestReadyForReview')) {
        prDraft = false
        return sendJson(res, 200, { data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } } })
      }
      return sendJson(res, 200, {
        data: {
          viewer: { login: 'mnrendra' },
          repository: {
            id: 'R_RACE',
            pullRequest: {
              reviewDecision: reviews.some((r) => r.state === 'CHANGES_REQUESTED') ? 'CHANGES_REQUESTED' : null,
              reviewThreads: {
                pageInfo: { hasNextPage: false },
                nodes: reviews.some((r) => r.state === 'CHANGES_REQUESTED')
                  ? [
                      {
                        isResolved: false,
                        isOutdated: false,
                        comments: {
                          nodes: [
                            {
                              body: 'Major security bug caught after Ready transition',
                              path: 'feature.txt',
                              line: 1,
                              url: 'https://github.com/mnrendra/draft-race/pull/10#discussion_r1',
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
    const refMatch = url.match(/^\/repos\/mnrendra\/draft-race\/git\/ref\/heads\/(.+)$/)
    if (refMatch && method === 'GET') {
      const allowedRefs: Record<string, string> = {
        main: 'main',
        dev: 'dev',
        'fix/guard-draft-race': 'fix/guard-draft-race'
      }
      const safeBranch = allowedRefs[decodeURIComponent(refMatch[1]!)]
      if (!safeBranch) {
        return sendJson(res, 404, { message: 'Not Found' })
      }
      try {
        const sha = execFileSync('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${safeBranch}^{commit}`], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe']
        }).trim()
        return sendJson(res, 200, { ref: `refs/heads/${safeBranch}`, object: { sha } })
      } catch {
        return sendJson(res, 404, { message: 'Not Found' })
      }
    }
    if (url.startsWith('/repos/mnrendra/draft-race/issues?')) return sendJson(res, 200, [])
    if (url === '/repos/mnrendra/draft-race/issues' && method === 'POST') {
      return sendJson(res, 201, { number: 10, node_id: 'I_10', title: 'fix: guard draft race', html_url: 'https://github.com/mnrendra/draft-race/issues/10' })
    }
    if (url.startsWith('/repos/mnrendra/draft-race/pulls?')) return sendJson(res, 200, [])
    if (url === '/repos/mnrendra/draft-race/pulls' && method === 'POST') {
      prDraft = true
      return sendJson(res, 201, { number: 10, node_id: 'PR_10', title: 'fix: guard draft race', draft: true, html_url: 'https://github.com/mnrendra/draft-race/pull/10' })
    }
    if (url === '/repos/mnrendra/draft-race/pulls/10' && method === 'GET') {
      return sendJson(res, 200, { state: 'open', merged: false, merge_commit_sha: null, mergeable: true, mergeable_state: 'clean' })
    }
    if (url.endsWith('/assignees')) return sendJson(res, 201, {})
    if (url.includes('/check-runs')) {
      const staleDraftCr = {
        id: 501,
        name: 'CodeRabbit',
        status: 'completed',
        conclusion: 'neutral',
        completed_at: new Date(Date.now() - 60_000).toISOString(),
        app: { slug: 'coderabbitai' },
        output: { title: 'Review skipped', summary: 'Draft PR not reviewed' }
      }
      if (prDraft) {
        return sendJson(res, 200, {
          check_runs: [
            { id: 101, name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
            staleDraftCr
          ]
        })
      }
      postReadyCheckPolls += 1
      // Polls 1-2 after Ready still return ONLY stale Draft check 501; Poll 3 starts real review 502; Poll 4 finishes with CHANGES_REQUESTED
      if (postReadyCheckPolls <= 2) {
        return sendJson(res, 200, {
          check_runs: [
            { id: 101, name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
            staleDraftCr
          ]
        })
      }
      if (postReadyCheckPolls === 3) {
        return sendJson(res, 200, {
          check_runs: [
            { id: 101, name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
            staleDraftCr,
            { id: 502, name: 'CodeRabbit', status: 'in_progress', conclusion: null, app: { slug: 'coderabbitai' } }
          ]
        })
      }
      if (reviews.length === 0) {
        reviews.push({
          id: 9001,
          state: 'CHANGES_REQUESTED',
          body: 'Actionable comments posted: 1',
          commit_id: headSha,
          user: { login: 'coderabbitai[bot]', type: 'Bot' }
        })
      }
      return sendJson(res, 200, {
        check_runs: [
          { id: 101, name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
          staleDraftCr,
          { id: 502, name: 'CodeRabbit', status: 'completed', conclusion: 'success', completed_at: new Date().toISOString(), app: { slug: 'coderabbitai' } }
        ]
      })
    }
    if (url.endsWith('/status')) return sendJson(res, 200, { state: 'success', statuses: [] })
    if (url.startsWith('/repos/mnrendra/draft-race/issues/10/comments')) {
      if (method === 'POST') {
        const safeBody = String(body?.body || '').includes('@coderabbitai')
          ? '@coderabbitai review'
          : 'recorded-comment'
        comments.push({ id: comments.length + 1, body: safeBody, user: { login: 'mnrendra', type: 'User' } })
        return sendJson(res, 201, { id: comments.length, body: safeBody, user: { login: 'mnrendra', type: 'User' } })
      }
      return sendJson(res, 200, comments)
    }
    if (url.startsWith('/repos/mnrendra/draft-race/pulls/10/reviews')) {
      return sendJson(res, 200, reviews)
    }
    if (url === '/repos/mnrendra/draft-race/pulls/10/merge' && method === 'PUT') {
      mergeCalled = true
      return sendJson(res, 200, { merged: true, sha: headSha })
    }
    return sendJson(res, 200, {})
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address() as { port: number }
  const apiUrl = `http://127.0.0.1:${addr.port}`

  try {
    const result = await runPushWorkflow({
      cwd: localRepo,
      yes: true,
      pollIntervalMs: 15,
      waitTimeoutMs: 10_000,
      repo: 'mnrendra/draft-race',
      env: {
        ...gitEnv,
        GH_TOKEN: TOKEN,
        GITHUB_API_URL: apiUrl,
        GITHUB_GRAPHQL_URL: `${apiUrl}/graphql`,
        GITHUB_STATUS_URL: `${apiUrl}/status`
      },
      log: () => {}
    })
    assert.equal(result.status, 'review-changes-requested', 'must wait for real post-Ready CodeRabbit review instead of merging on stale Draft check')
    assert.equal(mergeCalled, false, 'must NOT merge before post-Ready CodeRabbit review completes')
    assert.ok(postReadyCheckPolls >= 4, `expected >= 4 post-Ready polls, got ${postReadyCheckPolls}`)
    assert.ok(result.reviewFindings.some((f) => f.body.includes('Major security bug caught after Ready transition')))
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    rmSync(workRoot, { recursive: true, force: true })
  }
})

test('cli buildCodeRabbitYamlContent and .coderabbit.yaml use quiet major-blocking v2 auto-approvals without deprecated keys', () => {
  const generated = buildCodeRabbitYamlContent({
    reviewer: { provider: 'coderabbit', plan: 'free', reviewDrafts: false },
    mainBranch: 'main',
    devBranch: 'dev',
    releaseBranch: 'release/v*',
    hotfixBranch: 'hotfix/v*',
    isPublic: true
  })
  assert.match(generated, /profile:\s*"quiet"/)
  assert.match(generated, /min_blocking_severity:\s*"major"/)
  assert.match(generated, /approve_on_skipped_review:\s*false/)
  assert.doesNotMatch(generated, /request_changes_workflow/)

  const repoCfg = readFileSync(join(process.cwd(), '.coderabbit.yaml'), 'utf8')
  assert.match(repoCfg, /profile:\s*"quiet"/)
  assert.match(repoCfg, /min_blocking_severity:\s*"major"/)
  assert.match(repoCfg, /\^release\/v\.\+\$/)
  assert.match(repoCfg, /\^hotfix\/v\.\+\$/)
  assert.doesNotMatch(repoCfg, /request_changes_workflow/)
  assert.doesNotMatch(repoCfg, /eggysh\/platform/)
})

test('extractActionableReviewBodyForTerminal preserves all Architecture Findings and Inline Comments while stripping noise blocks', () => {
  const largeHtmlReview = [
    '<!-- coderabbit-ai-generated:v1 -->',
    '## Review comments',
    '#### Architecture Findings',
    '<dl><dd>',
    '<details><summary>&nbsp;· Finding One Summary.</summary><dl><dd><div><strong>meets blocking threshold</strong> — Finding One Summary. ' +
      'A'.repeat(420) +
      '</div></dd></dl></details>',
    '<details><summary>&nbsp;· 2</summary><dl><dd>',
    '<sub></sub> · Finding Two Summary.',
    '<dl><dd><div>Finding Two Summary. Phone enrollment UI only mutates React state instead of persisting verified channels to the server.</div></dd></dl>',
    '<sub></sub> · Finding Three Summary.',
    '<dl><dd><div>Finding Three Summary. Another bot with PR comment permission can spoof the review dedup marker without including @coderabbitai review.</div></dd></dl>',
    '</dd></dl></details>',
    '</dd></dl>',
    '#### Inline Comments',
    '<dl><dd><ol>',
    '<li><a href="https://example.com/1">Complete the configured production Google callback.</a></li>',
    '<li><a href="https://example.com/2">Preserve private escalation when the primary channel is rejected.</a></li>',
    '</ol></dd></dl>',
    '<details><summary>Prompt to fix issues</summary><pre>INTERNAL_PROMPT_NOISE_DO_NOT_SHOW</pre></details>',
    '<details><summary>Run configuration</summary><ul><li>Review profile: QUIET</li></ul></details>',
    '<details><summary>&nbsp;· Harden devtools fingerprints and tips handling.</summary><dl><dd><div>Harden devtools fingerprints and tips handling across session checks.</div></dd></dl></details>',
    '<details><summary>&nbsp;· Ensure all backoffice API endpoints validate Tailscale VPN headers before reading session cookie A.</summary><dl><dd><div>Ensure all backoffice API endpoints validate Tailscale VPN headers before reading session cookie A.</div></dd></dl></details>',
    '<details><summary>&nbsp;· Ensure all backoffice API endpoints validate Tailscale VPN headers before reading session cookie B.</summary><dl><dd><div>Ensure all backoffice API endpoints validate Tailscale VPN headers before reading session cookie B.</div></dd></dl></details>'
  ].join('\n')

  const extracted = extractActionableReviewBodyForTerminal(largeHtmlReview)
  assert.match(extracted, /meets blocking threshold.*Finding One Summary/)
  assert.match(extracted, /Finding Two Summary.*persisting verified channels/)
  assert.match(extracted, /Finding Three Summary.*spoof the review dedup marker/)
  assert.match(extracted, /Complete the configured production Google callback/)
  assert.match(extracted, /Preserve private escalation when the primary channel is rejected/)
  assert.match(extracted, /Harden devtools fingerprints and tips handling/)
  assert.match(extracted, /reading session cookie A/)
  assert.match(extracted, /reading session cookie B/)
  assert.doesNotMatch(extracted, /INTERNAL_PROMPT_NOISE_DO_NOT_SHOW/)
  assert.doesNotMatch(extracted, /Review profile: QUIET/)
  assert.ok(extracted.split('\n').length >= 8, 'should keep each finding on its own readable line')

  assert.equal(isDraftSkippedCodeRabbitText('Review skipped: Draft PR not reviewed'), true)
  assert.equal(isDraftSkippedCodeRabbitText('Review skipped\nDraft PR'), true)
  assert.equal(isDraftSkippedCodeRabbitText('Draft PR: auto-review disabled for drafts'), true)
  assert.equal(isDraftSkippedCodeRabbitText('Auto-review disabled for drafts'), true)
  assert.equal(isDraftSkippedCodeRabbitText('Auto review completed: Reviewed draft handling.'), false)

  const comparisonHtml =
    '<div>Ensure authIssued < curCutoff rejects stale sessions before calling <code>HSET</code>.</div>'
  const comparisonExtracted = extractActionableReviewBodyForTerminal(comparisonHtml)
  assert.match(comparisonExtracted, /Ensure authIssued < curCutoff rejects stale sessions before calling HSET\s*\./)

  const nestedLtHtml = '<div>Check a<b and c < d before <code>HSET</code>.</div>'
  const nestedLtExtracted = extractActionableReviewBodyForTerminal(nestedLtHtml)
  assert.match(nestedLtExtracted, /Check a<b and c < d before HSET\s*\./)

  const sampleSha = 'a'.repeat(40)
  assert.equal(
    isCodeRabbitReviewTriggerBodyForSha(`<!-- eggy-app:review:${sampleSha} -->\n@coderabbitai review`, sampleSha),
    true
  )
  assert.equal(
    isCodeRabbitReviewTriggerBodyForSha(`@coderabbitai review\n<!-- eggy-push-review:${sampleSha} -->`, sampleSha),
    true
  )
  assert.equal(
    isCodeRabbitReviewTriggerBodyForSha(`@coderabbitai review\n<!-- eggy-release-review:${sampleSha} -->`, sampleSha),
    true
  )
  assert.equal(
    isCodeRabbitReviewTriggerBodyForSha(`<!-- eggy-push-review:${sampleSha} -->`, sampleSha),
    false
  )
  assert.equal(
    isCodeRabbitReviewTriggerBodyForSha(`> @coderabbitai review\n<!-- eggy-push-review:${sampleSha} -->\nExtra`, sampleSha),
    false
  )
  assert.equal(EXCLUDED_TRIGGER_BOT_LOGINS.has('coderabbitai[bot]'), true)
})

test('runPushWorkflow CodeRabbit grace fallback blocks merge when unresolved human review findings exist', async () => {
  const workRoot = mkdtempSync(join(tmpdir(), 'eggy-push-grace-findings-'))
  const bareRemote = join(workRoot, 'remote.git')
  const localRepo = join(workRoot, 'repo')
  const homeDir = join(workRoot, 'home')
  mkdirSync(bareRemote, { recursive: true })
  mkdirSync(localRepo, { recursive: true })
  mkdirSync(homeDir, { recursive: true })

  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: homeDir,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test Dev',
    GIT_AUTHOR_EMAIL: 'dev@eggy.test',
    GIT_COMMITTER_NAME: 'Test Dev',
    GIT_COMMITTER_EMAIL: 'dev@eggy.test'
  }
  execFileSync('git', ['init', '--bare', bareRemote], { env: gitEnv })
  execFileSync('git', ['init', '-b', 'main'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['remote', 'add', 'origin', bareRemote], { cwd: localRepo, env: gitEnv })
  writeFileSync(join(localRepo, 'README.md'), '# demo\n', 'utf8')
  execFileSync('git', ['add', '.'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['checkout', '-b', 'dev'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', '-u', 'origin', 'dev'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['checkout', '-b', 'fix/guard-grace-findings'], { cwd: localRepo, env: gitEnv })
  writeFileSync(join(localRepo, 'feature.txt'), 'grace-check\n', 'utf8')
  execFileSync('git', ['add', '.'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'fix: guard grace findings'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', '-u', 'origin', 'fix/guard-grace-findings'], { cwd: localRepo, env: gitEnv })

  let mergeCalled = false
  const server = createServer(async (req, res) => {
    const url = req.url ?? '/'
    const method = req.method ?? 'GET'
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    const rawBody = Buffer.concat(chunks).toString('utf8')
    const body = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {}

    if (url === '/user') return sendJson(res, 200, { login: 'mnrendra', name: 'Rendra', id: 1 })
    if (url === '/repos/mnrendra/grace-findings') {
      return sendJson(res, 200, {
        id: 1,
        full_name: 'mnrendra/grace-findings',
        private: false,
        default_branch: 'main',
        allow_squash_merge: true,
        allow_merge_commit: true,
        allow_rebase_merge: false,
        delete_branch_on_merge: true,
        owner: { login: 'mnrendra', type: 'User' },
        permissions: { admin: true, push: true, pull: true }
      })
    }
    if (url.startsWith('/repos/mnrendra/grace-findings/rulesets')) return sendJson(res, 200, [])
    if (url === '/graphql') {
      const q = String(body.query ?? '')
      if (q.includes('repository(owner:')) {
        return sendJson(res, 200, {
          data: {
            viewer: { login: 'mnrendra' },
            repository: {
              id: 'R_GRACE',
              pullRequest: {
                reviewDecision: null,
                reviewThreads: {
                  pageInfo: { hasNextPage: false },
                  nodes: [
                    {
                      isResolved: false,
                      isOutdated: false,
                      comments: {
                        nodes: [
                          {
                            body: 'Please address this human review thread before merging.',
                            path: 'feature.txt',
                            line: 1,
                            url: 'https://github.com/mnrendra/grace-findings/pull/12#discussion_r99',
                            author: { login: 'teammate' }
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
      return sendJson(res, 200, { data: { viewer: { login: 'mnrendra' } } })
    }
    if (url.startsWith('/repos/mnrendra/grace-findings/git/ref/heads/')) {
      const branch = decodeURIComponent(url.replace('/repos/mnrendra/grace-findings/git/ref/heads/', ''))
      try {
        const sha = execFileSync('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}^{commit}`], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe']
        }).trim()
        return sendJson(res, 200, { ref: `refs/heads/${branch}`, object: { sha } })
      } catch {
        return sendJson(res, 404, { message: 'Not Found' })
      }
    }
    if (url.startsWith('/repos/mnrendra/grace-findings/issues?')) {
      return sendJson(res, 200, [
        { number: 12, node_id: 'I_12', title: 'fix: guard grace findings', html_url: 'https://github.com/mnrendra/grace-findings/issues/12' }
      ])
    }
    if (url.startsWith('/repos/mnrendra/grace-findings/pulls?')) {
      if (!url.includes('head=')) return sendJson(res, 200, [])
      return sendJson(res, 200, [
        {
          number: 12,
          node_id: 'PR_12',
          title: 'fix: guard grace findings',
          draft: false,
          html_url: 'https://github.com/mnrendra/grace-findings/pull/12',
          head: { ref: 'fix/guard-grace-findings', label: 'mnrendra:fix/guard-grace-findings' },
          base: { ref: 'dev' }
        }
      ])
    }
    if (url === '/repos/mnrendra/grace-findings/pulls/12' && method === 'GET') {
      return sendJson(res, 200, { state: 'open', merged: false, merge_commit_sha: null, mergeable: true, mergeable_state: 'clean' })
    }
    if (url.includes('/check-runs')) {
      return sendJson(res, 200, {
        check_runs: [
          { id: 101, name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
          {
            id: 501,
            name: 'CodeRabbit',
            status: 'completed',
            conclusion: 'neutral',
            completed_at: new Date(Date.now() - 60_000).toISOString(),
            app: { slug: 'coderabbitai' },
            output: { title: 'Review skipped', summary: 'Draft PR not reviewed' }
          }
        ]
      })
    }
    if (url.endsWith('/status')) return sendJson(res, 200, { state: 'success', statuses: [] })
    if (url.startsWith('/repos/mnrendra/grace-findings/issues/12/comments')) {
      return sendJson(res, method === 'POST' ? 201 : 200, method === 'POST' ? { id: 1 } : [])
    }
    if (url.startsWith('/repos/mnrendra/grace-findings/pulls/12/reviews')) return sendJson(res, 200, [])
    if (url === '/repos/mnrendra/grace-findings/pulls/12/merge' && method === 'PUT') {
      mergeCalled = true
      return sendJson(res, 200, { merged: true, sha: 'a'.repeat(40) })
    }
    return sendJson(res, 200, {})
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address() as { port: number }
  const apiUrl = `http://127.0.0.1:${addr.port}`

  try {
    const result = await runPushWorkflow({
      cwd: localRepo,
      yes: true,
      pollIntervalMs: 15,
      waitTimeoutMs: 10_000,
      repo: 'mnrendra/grace-findings',
      env: {
        ...gitEnv,
        GH_TOKEN: 'ghp_test_token_grace_123456',
        GITHUB_API_URL: apiUrl,
        GITHUB_GRAPHQL_URL: `${apiUrl}/graphql`,
        GITHUB_STATUS_URL: `${apiUrl}/status`
      },
      log: () => {}
    })
    assert.equal(result.status, 'review-changes-requested')
    assert.equal(mergeCalled, false, 'grace fallback must NOT merge when unresolved human review findings exist')
    assert.ok(result.reviewFindings.some((f) => f.body.includes('Please address this human review thread')))
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    rmSync(workRoot, { recursive: true, force: true })
  }
})
