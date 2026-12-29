/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { CliError } from '../src/auth.js'
import { runCli } from '../src/cli.js'
import { buildStandardEggyPrDescription } from '../src/commands/push.js'
import {
  buildFallbackConventionalReleaseNotes,
  calculateReleaseVersionPlan,
  cascadeReplayOpenWorkBranchesOntoBase,
  isPrivateOrReservedIpAddress,
  isSameRepoPullRequestHead,
  probeProductionHealthEndpoint,
  resolveReleaseWebOrigin,
  resolveRepoReleaseEnvironmentUrls,
  sanitizeReleaseMarkdownLine,
  sanitizeStrictFqdn,
  syncBranchOntoBaseZeroCommit,
  validateSafeProductionHealthUrl,
  verifyReleaseConfirmationToken
} from '../src/commands/release.js'
import { selfHealDisabledEggyRulesets } from '../src/commands/ops.js'
import {
  buildBackendVercelDeployWorkflowYaml,
  buildStandardVercelGitDeploymentEnabled
} from '../src/backend-preset.js'
import { createStaticPrompter } from '../src/prompts.js'
import { writeCommonScaffoldingFiles } from '../src/templates.js'

const TOKEN = 'gho_mockReleaseToken0123456789abcdef'

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(payload === null ? '' : JSON.stringify(payload))
}

function advanceBareBranch(options: {
  bareRepoPath: string
  branch: string
  filePath: string
  content: string
  message: string
}): string {
  const work = mkdtempSync(join(tmpdir(), 'eggy-rel-bare-work-'))
  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Rendra',
    GIT_AUTHOR_EMAIL: 'maintainer@example.com',
    GIT_COMMITTER_NAME: 'Rendra',
    GIT_COMMITTER_EMAIL: 'maintainer@example.com'
  }
  try {
    execFileSync('git', ['clone', '--branch', options.branch, options.bareRepoPath, work], {
      env: gitEnv,
      stdio: 'ignore'
    })
    writeFileSync(join(work, options.filePath), options.content, 'utf8')
    execFileSync('git', ['add', options.filePath], { cwd: work, env: gitEnv })
    execFileSync('git', ['commit', '-m', options.message], { cwd: work, env: gitEnv })
    execFileSync('git', ['push', 'origin', options.branch], {
      cwd: work,
      env: gitEnv,
      stdio: 'ignore'
    })
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: work,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

function mergeBareBranch(options: {
  bareRepoPath: string
  baseBranch: string
  headBranch: string
  mergeMethod: 'merge' | 'squash'
  commitTitle: string
  commitBody: string
}): string {
  const work = mkdtempSync(join(tmpdir(), 'eggy-rel-merge-'))
  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'GitHub Web Flow',
    GIT_AUTHOR_EMAIL: 'noreply@github.com',
    GIT_COMMITTER_NAME: 'GitHub Web Flow',
    GIT_COMMITTER_EMAIL: 'noreply@github.com'
  }
  try {
    execFileSync('git', ['clone', '--branch', options.baseBranch, options.bareRepoPath, work], {
      env: gitEnv,
      stdio: 'ignore'
    })
    const isRawCommitSha = /^[0-9a-f]{40}$/i.test(options.headBranch)
    let mergeTarget = options.headBranch
    if (!isRawCommitSha) {
      execFileSync('git', ['fetch', 'origin', options.headBranch], {
        cwd: work,
        env: gitEnv,
        stdio: 'ignore'
      })
      mergeTarget = 'FETCH_HEAD'
    }
    const fullMsg = options.commitBody
      ? `${options.commitTitle}\n\n${options.commitBody}`
      : options.commitTitle
    if (options.mergeMethod === 'squash') {
      execFileSync('git', ['merge', '--squash', mergeTarget], {
        cwd: work,
        env: gitEnv,
        stdio: 'ignore'
      })
      execFileSync('git', ['commit', '--allow-empty', '-m', fullMsg], { cwd: work, env: gitEnv })
    } else {
      execFileSync('git', ['merge', '--no-ff', mergeTarget, '-m', fullMsg], {
        cwd: work,
        env: gitEnv,
        stdio: 'ignore'
      })
    }
    execFileSync('git', ['push', 'origin', options.baseBranch], {
      cwd: work,
      env: gitEnv,
      stdio: 'ignore'
    })
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: work,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

test('calculateReleaseVersionPlan, verifyReleaseConfirmationToken, and buildStandardEggyPrDescription cover all SemVer & formatting rules', () => {
  // 1. Initial release defaults to v0.1.0; initial --breaking jumps to v1.0.0
  const initPlan = calculateReleaseVersionPlan({
    existingTagNames: [],
    commits: [{ message: 'feat: initial auth module' }]
  })
  assert.equal(initPlan.nextTag, 'v0.1.0')
  assert.equal(initPlan.bump, 'initial')

  const initBreakingPlan = calculateReleaseVersionPlan({
    existingTagNames: [],
    commits: [{ message: 'chore: bootstrap' }],
    forceBreaking: true
  })
  assert.equal(initBreakingPlan.nextTag, 'v1.0.0')
  assert.equal(initBreakingPlan.bump, 'initial-major')

  // 2. Non-feat/fix commits (chore, docs, refactor, ci, test) STILL produce a patch release vX.Y.(Z+1)!
  const docsPatch = calculateReleaseVersionPlan({
    existingTagNames: ['v0.1.0'],
    commits: [{ message: 'docs: update readme' }, { message: 'chore: format lint' }]
  })
  assert.equal(docsPatch.nextTag, 'v0.1.1')
  assert.equal(docsPatch.bump, 'patch')

  // 3. `feat:` produces minor bump
  const featMinor = calculateReleaseVersionPlan({
    existingTagNames: ['v0.1.1'],
    commits: [{ message: 'feat(api): add health probe' }]
  })
  assert.equal(featMinor.nextTag, 'v0.2.0')
  assert.equal(featMinor.bump, 'minor')

  // 4. `--breaking` or `<type>!:` produces major bump (v0.2.0 -> v1.0.0, v1.0.0 -> v2.0.0)
  const bangMajor = calculateReleaseVersionPlan({
    existingTagNames: ['v0.2.0'],
    commits: [{ message: 'feat(auth)!: drop legacy cookie' }]
  })
  assert.equal(bangMajor.nextTag, 'v1.0.0')
  assert.equal(bangMajor.bump, 'major')
  assert.deepEqual(bangMajor.breakingNotes, ['drop legacy cookie'])

  const flagMajor = calculateReleaseVersionPlan({
    existingTagNames: ['v1.0.0'],
    commits: [{ message: 'chore: cut v2' }],
    forceBreaking: true
  })
  assert.equal(flagMajor.nextTag, 'v2.0.0')

  // 5. Confirmation token: interactive requires exact `<owner>/<repo> v<version>`, `--confirm` accepts `<owner>/<repo>@v<version>` or `v<version>` and fails closed on mismatch!
  assert.equal(
    verifyReleaseConfirmationToken({
      input: 'mnrendra/rel-demo v0.1.0',
      fullRepo: 'mnrendra/rel-demo',
      nextTag: 'v0.1.0',
      allowTagOnly: false
    }),
    'mnrendra/rel-demo v0.1.0'
  )
  assert.throws(
    () =>
      verifyReleaseConfirmationToken({
        input: 'v0.1.0',
        fullRepo: 'mnrendra/rel-demo',
        nextTag: 'v0.1.0',
        allowTagOnly: false
      }),
    CliError
  )
  assert.equal(
    verifyReleaseConfirmationToken({
      input: 'mnrendra/rel-demo@v0.1.0',
      fullRepo: 'mnrendra/rel-demo',
      nextTag: 'v0.1.0',
      allowTagOnly: true
    }),
    'mnrendra/rel-demo@v0.1.0'
  )
  assert.throws(
    () =>
      verifyReleaseConfirmationToken({
        input: 'mnrendra/rel-demo@v0.1.0',
        fullRepo: 'mnrendra/rel-demo',
        nextTag: 'v1.0.0',
        allowTagOnly: true
      }),
    /did not match expected/
  )

  // 6. Standardized PR description puts BREAKING CHANGE at the very top, above `issues:` and `commits:`
  const stdBreaking = buildStandardEggyPrDescription({
    issue: { number: 5, title: 'release: v1.0.0' },
    commits: [{ sha: 'abcdef1234567890', subject: 'feat(auth)!: remove legacy token' }]
  })
  assert.equal(
    stdBreaking,
    [
      'BREAKING CHANGE: remove legacy token',
      '',
      'issues:',
      '- release: v1.0.0 (#5)',
      '',
      'commits:',
      '- feat(auth)!: remove legacy token (abcdef1)'
    ].join('\n')
  )
})

test('End-to-end eggy release: UAT staging (--stage), eggy task fix --release UAT bugfix, interactive & --confirm releases, chore/docs patch bump, --breaking major bump, signed tag, & GitHub Auto-Generated Release Notes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'eggy-release-e2e-'))
  const bareRemote = join(root, 'remote.git')
  const seedWork = join(root, 'seed')
  const localRepo = join(root, 'local')

  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Rendra',
    GIT_AUTHOR_EMAIL: 'maintainer@example.com',
    GIT_COMMITTER_NAME: 'Rendra',
    GIT_COMMITTER_EMAIL: 'maintainer@example.com'
  }
  const realGitExec = (
    cmd: string,
    args: string[],
    opts?: { cwd?: string; env?: NodeJS.ProcessEnv }
  ) =>
    execFileSync(cmd, args, {
      cwd: opts?.cwd,
      env: opts?.env ?? gitEnv,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    })

  interface MockPr {
    number: number
    nodeId: string
    title: string
    body: string
    head: string
    base: string
    draft: boolean
    merged: boolean
    mergeMethodUsed?: string
  }

  const issues: Array<{ number: number; nodeId: string; title: string; body: string; state: string }> = []
  const prs: MockPr[] = []
  const tagObjects = new Map<string, { tag: string; commitSha: string; verified: boolean }>()
  const tagRefs = new Map<string, { sha: string; type: 'tag' | 'commit'; commitSha: string }>()
  const releases = new Map<string, { tag: string; body: string; htmlUrl: string }>()
  const generateNotesCalls: Array<{ tag_name: string; previous_tag_name?: string }> = []
  const mergeMethodsByPr = new Map<number, string>()

  const resolveBareSha = (branch: string): string | null => {
    try {
      return execFileSync('git', ['rev-parse', `refs/heads/${branch}`], {
        cwd: bareRemote,
        env: gitEnv,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore']
      }).trim()
    } catch {
      return null
    }
  }

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const method = (req.method || 'GET').toUpperCase()
    const url = req.url || '/'
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(Buffer.from(chunk))
    const rawText = Buffer.concat(chunks).toString('utf8')
    const body = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {}

    if (url === '/rate_limit') return sendJson(res, 200, { resources: {} })
    if (url === '/user') {
      return sendJson(res, 200, {
        id: 101,
        node_id: 'U_101',
        login: 'mnrendra',
        name: 'Rendra',
        email: 'maintainer@example.com',
        type: 'User'
      })
    }

    if (url === '/graphql' && method === 'POST') {
      const q = String(body.query || '')
      const vars = (body.variables || {}) as {
        input?: { issueId: string; oid: string; name: string }
        pullRequestId?: string
      }
      if (q.includes('viewer')) {
        return sendJson(res, 200, { data: { viewer: { login: 'mnrendra' } } })
      }
      if (q.includes('createLinkedBranch') && vars.input) {
        execFileSync('git', ['update-ref', `refs/heads/${vars.input.name}`, vars.input.oid], {
          cwd: bareRemote,
          env: gitEnv
        })
        return sendJson(res, 200, {
          data: { createLinkedBranch: { linkedBranch: { ref: { name: vars.input.name } } } }
        })
      }
      if (q.includes('markPullRequestReadyForReview') && vars.pullRequestId) {
        const found = prs.find((p) => p.nodeId === vars.pullRequestId)
        if (found) found.draft = false
        return sendJson(res, 200, {
          data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } }
        })
      }
      if (q.includes('repository(owner:')) {
        return sendJson(res, 200, {
          data: { repository: { id: 'R_501', pullRequest: { reviewThreads: { nodes: [] } } } }
        })
      }
      return sendJson(res, 200, { data: {} })
    }

    if (url.startsWith('/repos/mnrendra/rel-demo/rulesets') && method === 'GET') {
      return sendJson(res, 200, [
        { id: 1, name: 'Eggy main Protection', target: 'branch', enforcement: 'active' },
        { id: 2, name: 'Eggy dev Protection', target: 'branch', enforcement: 'active' },
        { id: 3, name: 'Eggy release Protection', target: 'branch', enforcement: 'active' }
      ])
    }
    if (url.startsWith('/repos/mnrendra/rel-demo/branches?per_page=100') && method === 'GET') {
      return sendJson(res, 200, [{ name: 'main' }, { name: 'dev' }])
    }
    if (
      (url === '/repos/mnrendra/rel-demo/branches/main' ||
        url === '/repos/mnrendra/rel-demo/branches/dev') &&
      method === 'GET'
    ) {
      return sendJson(res, 200, { name: url.endsWith('/main') ? 'main' : 'dev', protected: true })
    }

    if (url.startsWith('/repos/mnrendra/rel-demo/tags') && method === 'GET') {
      return sendJson(
        res,
        200,
        [...tagRefs.entries()].map(([name, info]) => ({
          name,
          commit: { sha: info.commitSha }
        }))
      )
    }

    const refGet = url.match(/^\/repos\/mnrendra\/rel-demo\/git\/ref\/heads\/(.+)$/)
    if (refGet && method === 'GET') {
      const branch = decodeURIComponent(refGet[1]!)
      const sha = resolveBareSha(branch)
      if (!sha) return sendJson(res, 404, { message: 'Not Found' })
      return sendJson(res, 200, { ref: `refs/heads/${branch}`, object: { sha, type: 'commit' } })
    }

    const refPatch = url.match(/^\/repos\/mnrendra\/rel-demo\/git\/refs\/heads\/(.+)$/)
    if (refPatch && method === 'PATCH') {
      const branch = decodeURIComponent(refPatch[1]!)
      const sha = String(body.sha || '')
      execFileSync('git', ['update-ref', `refs/heads/${branch}`, sha], {
        cwd: bareRemote,
        env: gitEnv
      })
      return sendJson(res, 200, { ref: `refs/heads/${branch}`, object: { sha } })
    }
    if (refPatch && method === 'DELETE') {
      const branch = decodeURIComponent(refPatch[1]!)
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

    const tagRefGet = url.match(/^\/repos\/mnrendra\/rel-demo\/git\/ref\/tags\/(.+)$/)
    if (tagRefGet && method === 'GET') {
      const tagName = decodeURIComponent(tagRefGet[1]!)
      const info = tagRefs.get(tagName)
      if (!info) return sendJson(res, 404, { message: 'Not Found' })
      return sendJson(res, 200, {
        ref: `refs/tags/${tagName}`,
        object: { sha: info.sha, type: info.type }
      })
    }

    if (url === '/repos/mnrendra/rel-demo/git/tags' && method === 'POST') {
      const tagName = String(body.tag || '')
      const commitSha = String(body.object || '')
      const tagObjSha = `${tagObjects.size + 1}`.padStart(40, 'e')
      tagObjects.set(tagObjSha, { tag: tagName, commitSha, verified: true })
      return sendJson(res, 201, {
        sha: tagObjSha,
        object: { sha: commitSha, type: 'commit' },
        verification: { verified: true, reason: 'valid' }
      })
    }

    const tagObjGet = url.match(/^\/repos\/mnrendra\/rel-demo\/git\/tags\/([0-9a-f]{40})$/)
    if (tagObjGet && method === 'GET') {
      const info = tagObjects.get(tagObjGet[1]!)
      if (!info) return sendJson(res, 404, { message: 'Not Found' })
      return sendJson(res, 200, {
        sha: tagObjGet[1],
        tag: info.tag,
        object: { sha: info.commitSha, type: 'commit' },
        verification: { verified: info.verified }
      })
    }

    if (url === '/repos/mnrendra/rel-demo/git/refs' && method === 'POST') {
      const refStr = String(body.ref || '')
      const sha = String(body.sha || '')
      if (refStr.startsWith('refs/tags/')) {
        const tagName = refStr.slice('refs/tags/'.length)
        const tagObj = tagObjects.get(sha)
        const targetCommit = tagObj ? tagObj.commitSha : sha
        tagRefs.set(tagName, {
          sha,
          type: tagObj ? 'tag' : 'commit',
          commitSha: targetCommit
        })
        execFileSync('git', ['update-ref', refStr, targetCommit], {
          cwd: bareRemote,
          env: gitEnv
        })
      } else if (refStr.startsWith('refs/heads/')) {
        execFileSync('git', ['update-ref', refStr, sha], { cwd: bareRemote, env: gitEnv })
      }
      return sendJson(res, 201, { ref: refStr, object: { sha } })
    }

    const cmpMatch = url.match(/^\/repos\/mnrendra\/rel-demo\/compare\/([^?]+)$/)
    if (cmpMatch && method === 'GET') {
      const [rawBase = '', rawHead = ''] = cmpMatch[1]!.split('...')
      const baseRef = decodeURIComponent(rawBase)
      const headRef = decodeURIComponent(rawHead)
      const baseSha = /^[0-9a-f]{40}$/i.test(baseRef) ? baseRef : resolveBareSha(baseRef)!
      const headSha = /^[0-9a-f]{40}$/i.test(headRef) ? headRef : resolveBareSha(headRef)!
      const ahead = Number(
        execFileSync('git', ['rev-list', '--count', `${baseSha}..${headSha}`], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8'
        }).trim()
      )
      const behind = Number(
        execFileSync('git', ['rev-list', '--count', `${headSha}..${baseSha}`], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8'
        }).trim()
      )
      const rawCommits = execFileSync(
        'git',
        ['log', '--reverse', '--format=%H%x1f%P%x1f%B%x1e', `${baseSha}..${headSha}`],
        { cwd: bareRemote, env: gitEnv, encoding: 'utf8' }
      )
      const commits = rawCommits
        .split('\x1e')
        .map((r) => r.trim())
        .filter(Boolean)
        .map((rec) => {
          const [cSha = '', parentsStr = '', msg = ''] = rec.split('\x1f')
          const parents = parentsStr
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map((p) => ({ sha: p }))
          return { sha: cSha.trim(), parents, commit: { message: msg.trim() } }
        })
      return sendJson(res, 200, { ahead_by: ahead, behind_by: behind, commits })
    }

    if (url === '/repos/mnrendra/rel-demo/issues' && method === 'POST') {
      const num = issues.length + 1
      const it = {
        number: num,
        nodeId: `I_${num}`,
        title: String(body.title || ''),
        body: String(body.body || ''),
        state: 'open'
      }
      issues.push(it)
      return sendJson(res, 201, {
        number: it.number,
        node_id: it.nodeId,
        title: it.title,
        body: it.body,
        state: it.state,
        html_url: `https://github.com/mnrendra/rel-demo/issues/${it.number}`
      })
    }

    if (url.startsWith('/repos/mnrendra/rel-demo/issues?state=open') && method === 'GET') {
      return sendJson(
        res,
        200,
        issues
          .filter((i) => i.state === 'open')
          .map((i) => ({
            number: i.number,
            node_id: i.nodeId,
            title: i.title,
            body: i.body,
            state: i.state,
            html_url: `https://github.com/mnrendra/rel-demo/issues/${i.number}`
          }))
      )
    }

    const issuePatch = url.match(/^\/repos\/mnrendra\/rel-demo\/issues\/(\d+)$/)
    if (issuePatch && method === 'PATCH') {
      const found = issues.find((i) => i.number === Number(issuePatch[1]))
      if (found && typeof body.state === 'string') found.state = body.state
      return sendJson(res, 200, found ?? {})
    }

    if (/^\/repos\/mnrendra\/rel-demo\/issues\/\d+\/assignees$/.test(url) && method === 'POST') {
      return sendJson(res, 201, { assignees: [{ login: 'mnrendra' }] })
    }

    if (url.startsWith('/repos/mnrendra/rel-demo/pulls?state=open') && method === 'GET') {
      const parsedUrl = new URL(url, 'http://127.0.0.1')
      const baseFilter = parsedUrl.searchParams.get('base')
      const headFilter = parsedUrl.searchParams.get('head')
      const openList = prs
        .filter((p) => !p.merged)
        .filter((p) => (!baseFilter ? true : p.base === baseFilter))
        .filter((p) => (!headFilter ? true : `mnrendra:${p.head}` === headFilter))
        .map((p) => ({
          number: p.number,
          node_id: p.nodeId,
          title: p.title,
          body: p.body,
          draft: p.draft,
          html_url: `https://github.com/mnrendra/rel-demo/pull/${p.number}`,
          head: {
            ref: p.head,
            sha: resolveBareSha(p.head) || '',
            repo: { full_name: 'mnrendra/rel-demo' }
          },
          base: { ref: p.base }
        }))
      return sendJson(res, 200, openList)
    }

    if (url === '/repos/mnrendra/rel-demo/pulls' && method === 'POST') {
      const num = prs.length + 20
      const created: MockPr = {
        number: num,
        nodeId: `PR_${num}`,
        title: String(body.title || ''),
        body: String(body.body || ''),
        head: String(body.head || ''),
        base: String(body.base || ''),
        draft: Boolean(body.draft),
        merged: false
      }
      prs.push(created)
      return sendJson(res, 201, {
        number: created.number,
        node_id: created.nodeId,
        title: created.title,
        body: created.body,
        draft: created.draft,
        html_url: `https://github.com/mnrendra/rel-demo/pull/${created.number}`,
        head: { ref: created.head, sha: resolveBareSha(created.head) || '' },
        base: { ref: created.base }
      })
    }

    const prMatch = url.match(/^\/repos\/mnrendra\/rel-demo\/pulls\/(\d+)$/)
    if (prMatch && (method === 'GET' || method === 'PATCH')) {
      const found = prs.find((p) => p.number === Number(prMatch[1]))
      if (!found) return sendJson(res, 404, { message: 'Not Found' })
      if (method === 'PATCH') {
        if (typeof body.title === 'string') found.title = body.title
        if (typeof body.body === 'string') found.body = body.body
        if (typeof body.draft === 'boolean') found.draft = body.draft
      }
      return sendJson(res, 200, {
        number: found.number,
        node_id: found.nodeId,
        state: found.merged ? 'closed' : 'open',
        title: found.title,
        body: found.body,
        draft: found.draft,
        mergeable: true,
        mergeable_state: 'clean',
        html_url: `https://github.com/mnrendra/rel-demo/pull/${found.number}`,
        head: { ref: found.head, sha: resolveBareSha(found.head) || '' },
        base: { ref: found.base }
      })
    }

    const prMerge = url.match(/^\/repos\/mnrendra\/rel-demo\/pulls\/(\d+)\/merge$/)
    if (prMerge && method === 'PUT') {
      const found = prs.find((p) => p.number === Number(prMerge[1]))
      if (!found) return sendJson(res, 404, { message: 'Not Found' })
      const methodUsed = String(body.merge_method || 'merge') as 'merge' | 'squash'
      // Enforce `main` ONLY accepts `merge` (never `squash` or `rebase`)!
      if (found.base === 'main' && methodUsed !== 'merge') {
        return sendJson(res, 405, { message: 'Main branch only allows merge commits!' })
      }
      mergeMethodsByPr.set(found.number, methodUsed)
      const mergedSha = mergeBareBranch({
        bareRepoPath: bareRemote,
        baseBranch: found.base,
        headBranch: found.head,
        mergeMethod: methodUsed,
        commitTitle: String(body.commit_title || found.title),
        commitBody: String(body.commit_message || '')
      })
      found.merged = true
      found.mergeMethodUsed = methodUsed
      return sendJson(res, 200, { merged: true, sha: mergedSha })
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
    if (/^\/repos\/mnrendra\/rel-demo\/pulls\/\d+\/reviews/.test(url) && method === 'GET') {
      return sendJson(res, 200, [
        {
          id: 701,
          state: 'APPROVED',
          body: 'LGTM!',
          submitted_at: new Date().toISOString(),
          user: { login: 'coderabbitai[bot]', type: 'Bot' }
        }
      ])
    }
    if (/^\/repos\/mnrendra\/rel-demo\/issues\/\d+\/comments/.test(url)) {
      return method === 'POST' ? sendJson(res, 201, { id: 801 }) : sendJson(res, 200, [])
    }
    if (/^\/repos\/mnrendra\/rel-demo\/pulls\/\d+\/comments/.test(url)) {
      return sendJson(res, 200, [])
    }

    const commitGet = url.match(/^\/repos\/mnrendra\/rel-demo\/commits\/([0-9a-f]{40})$/)
    if (commitGet && method === 'GET') {
      return sendJson(res, 200, {
        sha: commitGet[1],
        commit: { verification: { verified: true, reason: 'valid' } }
      })
    }

    const relByTag = url.match(/^\/repos\/mnrendra\/rel-demo\/releases\/tags\/(.+)$/)
    if (relByTag && method === 'GET') {
      const rel = releases.get(decodeURIComponent(relByTag[1]!))
      if (!rel) return sendJson(res, 404, { message: 'Not Found' })
      return sendJson(res, 200, { tag_name: rel.tag, body: rel.body, html_url: rel.htmlUrl })
    }

    if (url === '/repos/mnrendra/rel-demo/releases/generate-notes' && method === 'POST') {
      const tagName = String(body.tag_name || '')
      const prevTag = typeof body.previous_tag_name === 'string' ? body.previous_tag_name : undefined
      generateNotesCalls.push({ tag_name: tagName, previous_tag_name: prevTag })
      return sendJson(res, 200, {
        name: tagName,
        body: `## What's Changed\n* Auto-generated release notes for ${tagName}\n\n**Full Changelog**: https://github.com/mnrendra/rel-demo/commits/${tagName}`
      })
    }

    if (url === '/repos/mnrendra/rel-demo/releases' && method === 'POST') {
      const tagName = String(body.tag_name || '')
      const relBody = String(body.body || '')
      const htmlUrl = `https://github.com/mnrendra/rel-demo/releases/tag/${tagName}`
      releases.set(tagName, { tag: tagName, body: relBody, htmlUrl })
      return sendJson(res, 201, { tag_name: tagName, body: relBody, html_url: htmlUrl })
    }

    return sendJson(res, 404, { message: 'Not Found' })
  })

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const port = (server.address() as { port: number }).port
  const apiOrigin = `http://127.0.0.1:${port}`
  const testEnv: NodeJS.ProcessEnv = {
    ...gitEnv,
    GITHUB_API_URL: apiOrigin,
    GITHUB_GRAPHQL_URL: `${apiOrigin}/graphql`,
    GITHUB_STATUS_URL: ''
  }

  try {
    // Bootstrap bare remote (`main` + `dev`) and local clone
    execFileSync('git', ['init', '--bare', '--initial-branch=main', bareRemote], {
      env: gitEnv,
      stdio: 'ignore'
    })
    execFileSync('git', ['clone', bareRemote, seedWork], { env: gitEnv, stdio: 'ignore' })
    mkdirSync(join(seedWork, '.github/workflows'), { recursive: true })
    writeFileSync(
      join(seedWork, '.github/eggy.json'),
      JSON.stringify(
        {
          mainBranch: 'main',
          devBranch: 'dev',
          hotfixBranch: 'hotfix',
          domains: {
            production: 'reldemo.app',
            staging: 'stg.reldemo.app',
            development: 'dev.reldemo.app'
          },
          reviewer: { provider: 'coderabbit', plan: 'free', autoReviewDrafts: false },
          tester: { provider: 'codecov', plan: 'free' }
        },
        null,
        2
      ),
      'utf8'
    )
    writeFileSync(join(seedWork, '.github/workflows/package.yml'), 'name: Package\n', 'utf8')
    writeFileSync(
      join(seedWork, 'package.json'),
      JSON.stringify({ name: '@mnrendra/rel-demo', version: '0.0.0-development' }, null, 2),
      'utf8'
    )
    writeFileSync(join(seedWork, 'README.md'), '# Release Demo\n', 'utf8')
    execFileSync('git', ['add', '.'], { cwd: seedWork, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'chore: init commit'], { cwd: seedWork, env: gitEnv })
    execFileSync('git', ['push', 'origin', 'main'], { cwd: seedWork, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['checkout', '-b', 'dev'], { cwd: seedWork, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', 'origin', 'dev'], { cwd: seedWork, env: gitEnv, stdio: 'ignore' })

    execFileSync('git', ['clone', '--branch', 'dev', bareRemote, localRepo], {
      env: gitEnv,
      stdio: 'ignore'
    })

    // 1. Advance `dev` with a feature commit -> `v0.1.0`
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'dev',
      filePath: 'feature.ts',
      content: 'export const v1 = true\n',
      message: 'feat: add initial feature'
    })

    // 2. Wrong interactive confirmation MUST fail closed without creating Issue or Branch!
    const badPrompter = createStaticPrompter({
      'Type "mnrendra/rel-demo v0.1.0" to confirm release': 'mnrendra/wrong-repo v0.1.0'
    })
    const badConfirmErr: string[] = []
    const badConfirmCode = await runCli(['release', '--repo', 'mnrendra/rel-demo'], {
      cwd: localRepo,
      env: testEnv,
      exec: realGitExec,
      prompter: badPrompter,
      readGhCliToken: () => TOKEN,
      stdout: () => {},
      stderr: (l) => badConfirmErr.push(l)
    })
    assert.equal(badConfirmCode, 1)
    assert.match(badConfirmErr.join('\n'), /Release cancelled/)
    assert.equal(issues.length, 0)

    // 3. Stage `v0.1.0` on `release/v0.1.0` via interactive typed confirmation (`--stage`) for UAT testing!
    const okPrompter = createStaticPrompter({
      'Type "mnrendra/rel-demo v0.1.0" to confirm release': 'mnrendra/rel-demo v0.1.0'
    })
    const stageOut: string[] = []
    const stageErr: string[] = []
    const stageCode = await runCli(
      ['release', '--repo', 'mnrendra/rel-demo', '--stage', '--poll-interval-ms', '25', '--json'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        prompter: okPrompter,
        readGhCliToken: () => TOKEN,
        stdout: (l) => stageOut.push(l),
        stderr: (l) => stageErr.push(l)
      }
    )
    assert.equal(stageCode, 0, stageErr.join('\n'))
    const stageRes = JSON.parse(stageOut.join('\n')) as {
      status: string
      releaseBranch: string
      pullRequest: { number: number; title: string; body: string; draft: boolean }
    }
    assert.equal(stageRes.status, 'staged-for-uat')
    assert.equal(stageRes.releaseBranch, 'release/v0.1.0')
    assert.equal(stageRes.pullRequest.title, 'release: v0.1.0')
    assert.equal(stageRes.pullRequest.draft, true)
    assert.match(
      stageRes.pullRequest.body,
      /^issues:\n- release: v0\.1\.0 \(#1\)\n\ncommits:\n- feat: add initial feature \([0-9a-f]{7}\)$/
    )

    // 4. `eggy task feat "..." --release` MUST be rejected (only `fix/...` branches allowed from `release/v*` or `hotfix`!)
    const badFeatOnRelErr: string[] = []
    const badFeatOnRelCode = await runCli(
      ['task', 'feat', 'sneak feature', '--release', '--repo', 'mnrendra/rel-demo'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => badFeatOnRelErr.push(l)
      }
    )
    assert.equal(badFeatOnRelCode, 1)
    assert.match(badFeatOnRelErr.join('\n'), /must be a 'fix\/\.\.\.' branch/)

    // 5. UAT Bugfix: `eggy task fix "fix uat checkout bug" --release` auto-detects `release/v0.1.0`, creates `fix/fix-uat-checkout-bug`, and `eggy push` squash-merges it into `release/v0.1.0`!
    const uatFixOut: string[] = []
    const uatFixCode = await runCli(
      ['task', 'fix', 'fix uat checkout bug', '--release', '--repo', 'mnrendra/rel-demo', '--json'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => uatFixOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(uatFixCode, 0)
    const uatFixRes = JSON.parse(uatFixOut.join('\n')) as {
      baseBranch: string
      baseSource: string
      branchName: string
    }
    assert.equal(uatFixRes.baseSource, 'release')
    assert.equal(uatFixRes.baseBranch, 'release/v0.1.0')
    assert.equal(uatFixRes.branchName, 'fix/fix-uat-checkout-bug')

    writeFileSync(join(localRepo, 'uat-fix.ts'), 'export const uatFixed = true\n', 'utf8')
    const uatPushCode = await runCli(
      ['push', '--repo', 'mnrendra/rel-demo', '--poll-interval-ms', '25', '--json'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: () => {}
      }
    )
    assert.equal(uatPushCode, 0)

    // 6a. `eggy release` prepares & gates `release/v0.1.0` on Staging (`stg`) and stops at `ready-for-production` (NEVER merging into `main` before `eggy production`!)
    const rel1StageOut: string[] = []
    const rel1StageErr: string[] = []
    const rel1StageCode = await runCli(
      [
        'release',
        '--repo',
        'mnrendra/rel-demo',
        '--confirm',
        'mnrendra/rel-demo@v0.1.0',
        '--poll-interval-ms',
        '25',
        '--json'
      ],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => rel1StageOut.push(l),
        stderr: (l) => rel1StageErr.push(l)
      }
    )
    assert.equal(rel1StageCode, 0, rel1StageErr.join('\n'))
    const rel1Staged = JSON.parse(rel1StageOut.join('\n')) as {
      status: string
      stagingUrl: string
      productionUrl: string
      resumedExistingReleasePr: boolean
      pullRequest: { number: number; draft: boolean; merged: boolean }
    }
    assert.equal(rel1Staged.status, 'ready-for-production')
    assert.equal(rel1Staged.stagingUrl, 'https://stg.reldemo.app')
    assert.equal(rel1Staged.productionUrl, 'https://reldemo.app')
    assert.equal(rel1Staged.resumedExistingReleasePr, true)
    assert.equal(rel1Staged.pullRequest.draft, false)
    assert.equal(rel1Staged.pullRequest.merged, false)

    // 6b. `eggy production --yes` promotes the staged `release/v0.1.0 -> main` PR via Signed Merge Commit (`merge_method: 'merge'`),
    //     deletes ephemeral `release/v0.1.0`, publishes Signed Tag & Auto-Generated Release Notes, and syncs `main -> dev`!
    const rel1Out: string[] = []
    const rel1Err: string[] = []
    const rel1Code = await runCli(
      [
        'production',
        '--repo',
        'mnrendra/rel-demo',
        '--yes',
        '--poll-interval-ms',
        '25',
        '--json'
      ],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => rel1Out.push(l),
        stderr: (l) => rel1Err.push(l)
      }
    )
    assert.equal(rel1Code, 0, rel1Err.join('\n'))
    const rel1 = JSON.parse(rel1Out.join('\n')) as {
      status: string
      productionUrl: string
      resumedExistingReleasePr: boolean
      pullRequest: { number: number; merged: boolean; mergedSha: string }
      verification: {
        mergeCommitVerified: boolean
        tagExists: boolean
        tagPointsToMergeCommit: boolean
        tagVerified: boolean
        releasePublished: boolean
        releaseNotesSource: string
        packagePublishConfigured: boolean
        packageWorkflowPresent: boolean
      }
      devSyncStatus: string
    }
    assert.equal(rel1.status, 'released')
    assert.equal(rel1.productionUrl, 'https://reldemo.app')
    assert.equal(rel1.resumedExistingReleasePr, true)
    assert.equal(rel1.pullRequest.merged, true)
    assert.equal(mergeMethodsByPr.get(rel1.pullRequest.number), 'merge')
    assert.equal(rel1.verification.mergeCommitVerified, true)
    assert.equal(rel1.verification.tagExists, true)
    assert.equal(rel1.verification.tagPointsToMergeCommit, true)
    assert.equal(rel1.verification.tagVerified, true)
    assert.equal(rel1.verification.releasePublished, true)
    assert.equal(rel1.verification.releaseNotesSource, 'github-auto-generated')
    assert.equal(rel1.verification.packagePublishConfigured, true)
    assert.equal(rel1.verification.packageWorkflowPresent, true)
    assert.equal(rel1.devSyncStatus, 'fast-forwarded')
    assert.equal(resolveBareSha('release/v0.1.0'), null, 'Merged release/v0.1.0 branch must be deleted')
    assert.equal(
      resolveBareSha('dev'),
      resolveBareSha('main'),
      'dev must have 100% identical commit hash as main after release'
    )

    // 7. Commit ONLY `docs: update readme` onto `dev` -> `eggy release` stages patch `v0.1.1` on `stg`, then `eggy production` ships `v0.1.1`!
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'dev',
      filePath: 'README.md',
      content: '# Release Demo (updated docs)\n',
      message: 'docs: update readme'
    })
    const rel2StageOut: string[] = []
    const rel2StageCode = await runCli(
      [
        'release',
        '--repo',
        'mnrendra/rel-demo',
        '--confirm',
        'mnrendra/rel-demo@v0.1.1',
        '--poll-interval-ms',
        '25',
        '--json'
      ],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => rel2StageOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(rel2StageCode, 0)
    const rel2Staged = JSON.parse(rel2StageOut.join('\n')) as {
      status: string
      versionPlan: { nextTag: string; bump: string }
    }
    assert.equal(rel2Staged.status, 'ready-for-production')
    assert.equal(rel2Staged.versionPlan.nextTag, 'v0.1.1')
    assert.equal(rel2Staged.versionPlan.bump, 'patch')

    const rel2Out: string[] = []
    const rel2Code = await runCli(
      [
        'production',
        '--repo',
        'mnrendra/rel-demo',
        '--confirm',
        'mnrendra/rel-demo@v0.1.1',
        '--poll-interval-ms',
        '25',
        '--json'
      ],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => rel2Out.push(l),
        stderr: () => {}
      }
    )
    assert.equal(rel2Code, 0)
    const rel2 = JSON.parse(rel2Out.join('\n')) as {
      status: string
      versionPlan: { nextTag: string; bump: string }
    }
    assert.equal(rel2.status, 'released')
    assert.equal(rel2.versionPlan.nextTag, 'v0.1.1')

    // 8. Commit `chore: drop old config` + `--breaking --merge` -> jumps to Major `v1.0.0` with `BREAKING CHANGE:` at top of PR & Release Notes!
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'dev',
      filePath: 'v1.ts',
      content: 'export const major = 1\n',
      message: 'chore: drop old config'
    })
    const rel3Out: string[] = []
    const rel3Code = await runCli(
      [
        'release',
        '--breaking',
        '--merge',
        '--repo',
        'mnrendra/rel-demo',
        '--confirm',
        'mnrendra/rel-demo@v1.0.0',
        '--poll-interval-ms',
        '25',
        '--json'
      ],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => rel3Out.push(l),
        stderr: () => {}
      }
    )
    assert.equal(rel3Code, 0)
    const rel3 = JSON.parse(rel3Out.join('\n')) as {
      status: string
      versionPlan: { nextTag: string }
      pullRequest: { body: string }
    }
    assert.equal(rel3.status, 'released')
    assert.equal(rel3.versionPlan.nextTag, 'v1.0.0')
    assert.match(rel3.pullRequest.body, /^BREAKING CHANGE: /)
    assert.match(releases.get('v1.0.0')?.body || '', /^### ⚠ BREAKING CHANGES/)

    // 9. Hotfix flow: `eggy hotfix urgent-auth-patch` (strictly from `main`) -> `eggy push` (Squash to `hotfix`) -> `eggy production --hotfix`
    //    (Signed Merge Commit `hotfix -> main`, ephemeral `hotfix` branch auto-deleted, `v1.0.1` Signed Tag/Release, `main -> dev` hash sync!)
    const hfInitOut: string[] = []
    const hfInitErr: string[] = []
    const hfInitCode = await runCli(
      ['hotfix', 'urgent-auth-patch', '--repo', 'mnrendra/rel-demo', '--json'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => hfInitOut.push(l),
        stderr: (l) => hfInitErr.push(l)
      }
    )
    assert.equal(hfInitCode, 0, hfInitErr.join('\n'))

    writeFileSync(join(localRepo, 'hotfix-auth.ts'), 'export const hotfixPatched = true\n', 'utf8')
    const hfPushErr: string[] = []
    const hfPushCode = await runCli(
      ['push', '--repo', 'mnrendra/rel-demo', '--poll-interval-ms', '25', '--json'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => hfPushErr.push(l)
      }
    )
    assert.equal(hfPushCode, 0, hfPushErr.join('\n'))
    assert.notEqual(
      resolveBareSha('hotfix/v1.0.1'),
      null,
      'hotfix/v1.0.1 branch exists prior to eggy production'
    )

    // Simulate standing on local `hotfix/v1.0.1` when running `eggy production --hotfix` -> MUST switch local HEAD back to `dev` and prune local `hotfix/v1.0.1`!
    execFileSync('git', ['fetch', 'origin', '+refs/heads/hotfix/v1.0.1:refs/remotes/origin/hotfix/v1.0.1'], {
      cwd: localRepo,
      env: testEnv,
      stdio: 'ignore'
    })
    execFileSync('git', ['checkout', '-B', 'hotfix/v1.0.1', '--track', 'origin/hotfix/v1.0.1'], {
      cwd: localRepo,
      env: testEnv,
      stdio: 'ignore'
    })

    const hfProdOut: string[] = []
    const hfProdErr: string[] = []
    const hfProdCode = await runCli(
      [
        'production',
        '--hotfix',
        '--repo',
        'mnrendra/rel-demo',
        '--confirm',
        'mnrendra/rel-demo@v1.0.1',
        '--poll-interval-ms',
        '25',
        '--json'
      ],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => hfProdOut.push(l),
        stderr: (l) => hfProdErr.push(l)
      }
    )
    assert.equal(hfProdCode, 0, hfProdErr.join('\n'))
    assert.equal(
      execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], {
        cwd: localRepo,
        env: testEnv,
        encoding: 'utf8'
      }).trim(),
      'dev',
      'eggy production --hotfix must switch local HEAD back to dev'
    )
    const postHfLocalBranches = execFileSync(
      'git',
      ['for-each-ref', '--format=%(refname:short)', 'refs/heads'],
      { cwd: localRepo, env: testEnv, encoding: 'utf8' }
    )
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
    assert.equal(
      postHfLocalBranches.includes('hotfix/v1.0.1'),
      false,
      'eggy production --hotfix must prune local ephemeral hotfix/v1.0.1'
    )
    const hfProd = JSON.parse(hfProdOut.join('\n')) as {
      status: string
      releaseBranch: string
      versionPlan: { nextTag: string }
      pullRequest: { number: number; merged: boolean }
    }
    assert.equal(hfProd.status, 'released')
    assert.equal(hfProd.releaseBranch, 'hotfix/v1.0.1')
    assert.equal(hfProd.versionPlan.nextTag, 'v1.0.1')
    assert.equal(hfProd.pullRequest.merged, true)
    assert.equal(mergeMethodsByPr.get(hfProd.pullRequest.number), 'merge')
    assert.equal(
      resolveBareSha('hotfix/v1.0.1'),
      null,
      'Ephemeral hotfix/v1.0.1 branch must be auto-deleted upon merge to main'
    )
    assert.equal(resolveBareSha('dev'), resolveBareSha('main'))

    assert.deepEqual(
      generateNotesCalls.map((c) => c.tag_name),
      ['v0.1.0', 'v0.1.1', 'v1.0.0', 'v1.0.1']
    )

    // 10. Hotfix Commit Purity Guard: contaminating `hotfix/v1.0.2` with a `feat:` commit MUST fail closed on `eggy production --hotfix`!
    const mainAfterHfSha = resolveBareSha('main')!
    execFileSync('git', ['update-ref', 'refs/heads/hotfix/v1.0.2', mainAfterHfSha], {
      cwd: bareRemote,
      env: testEnv
    })
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'hotfix/v1.0.2',
      filePath: 'sneaky-feature.ts',
      content: 'export const sneaky = true\n',
      message: 'feat: sneak unverified feature into hotfix'
    })
    const dirtyHfErr: string[] = []
    const dirtyHfCode = await runCli(
      ['production', '--hotfix', '--repo', 'mnrendra/rel-demo', '--yes'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => dirtyHfErr.push(l)
      }
    )
    assert.equal(dirtyHfCode, 1)
    assert.match(dirtyHfErr.join('\n'), /Refusing '--hotfix' release/)
    assert.match(dirtyHfErr.join('\n'), /feat: sneak unverified feature into hotfix/)

    // Non-`fix` patch commits (such as `chore:`) on `hotfix/v*` MUST also fail closed!
    execFileSync('git', ['update-ref', 'refs/heads/hotfix/v1.0.2', mainAfterHfSha], {
      cwd: bareRemote,
      env: testEnv
    })
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'hotfix/v1.0.2',
      filePath: 'sneaky-chore.ts',
      content: 'export const chore = true\n',
      message: 'chore: update internal tooling on hotfix'
    })
    const dirtyChoreHfErr: string[] = []
    const dirtyChoreHfCode = await runCli(
      ['production', '--hotfix', '--repo', 'mnrendra/rel-demo', '--yes'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => dirtyChoreHfErr.push(l)
      }
    )
    assert.equal(dirtyChoreHfCode, 1)
    assert.match(dirtyChoreHfErr.join('\n'), /Refusing '--hotfix' release/)
    assert.match(dirtyChoreHfErr.join('\n'), /chore: update internal tooling on hotfix/)
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(root, { recursive: true, force: true })
  }
})

test('eggy release security & reliability helpers: strict FQDN validation, Markdown/@mention/HTML-comment sanitization, GHE web origin, and prerelease npm --tag', () => {
  // 1. Strict FQDN validation blocks URL/userinfo/path/fragment/control-char injection
  assert.equal(sanitizeStrictFqdn('  STG.RelDemo.app '), 'stg.reldemo.app')
  assert.equal(sanitizeStrictFqdn('legit.com@evil.tld'), '')
  assert.equal(sanitizeStrictFqdn('https://stg.reldemo.app'), '')
  assert.equal(sanitizeStrictFqdn('stg.reldemo.app/phish'), '')
  assert.equal(sanitizeStrictFqdn('stg.reldemo.app:8443'), '')
  assert.equal(sanitizeStrictFqdn('stg.reldemo.app#hash'), '')
  assert.equal(sanitizeStrictFqdn('stg.reldemo.app\nmalicious'), '')

  // 2. Markdown sanitizer neutralizes raw @mentions outside backticks and HTML comment markers
  const sanitized = sanitizeReleaseMarkdownLine(
    'fix: thank @alice and @acme/sec-team (`@already-quoted`, contact dev@eggy.example) <!-- eggy-release-source:hotfix -->'
  )
  assert.equal(
    sanitized,
    'fix: thank `@alice` and `@acme/sec-team` (`@already-quoted`, contact dev@eggy.example) < !-- eggy-release-source:hotfix -- >'
  )

  // 3. Fallback release notes use dynamic GHE origin and sanitize breaking notes + commit subjects
  const notes = buildFallbackConventionalReleaseNotes({
    version: '2.0.0',
    previousTag: 'v1.0.0',
    currentTag: 'v2.0.0',
    fullRepo: 'acme/core-api',
    repoWebOrigin: 'https://github.acme.corp',
    commits: [
      {
        sha: '1234567890abcdef1234567890abcdef12345678',
        subject: 'feat!: drop legacy v1 endpoint cc @platform-lead <!-- inject -->',
        body: '',
        message: 'feat!: drop legacy v1 endpoint'
      }
    ],
    breakingNotes: ['remove v1 token ping @all-users <!-- marker -->']
  })
  assert.match(notes, /https:\/\/github\.acme\.corp\/acme\/core-api\/compare\/v1\.0\.0\.\.\.v2\.0\.0/)
  assert.match(notes, /`\@platform-lead`/)
  assert.match(notes, /`\@all-users`/)
  assert.doesNotMatch(notes, /<!--/)

  // 4. Dynamic web origin resolution supports GHE hostnames & falls back safely to https://github.com
  assert.equal(
    resolveReleaseWebOrigin('https://github.acme.corp/acme/core-api.git', 'github.acme.corp'),
    'https://github.acme.corp'
  )
  assert.equal(
    resolveReleaseWebOrigin('git@git.enterprise.internal:team/service.git', 'github.com'),
    'https://git.enterprise.internal'
  )
  assert.equal(
    resolveReleaseWebOrigin('http://127.0.0.1:4321/mnrendra/rel-demo.git', 'github.com'),
    'https://github.com'
  )

  // 5. Generated `.github/workflows/package.yml` includes prerelease dist-tag detection (`--tag "$NPM_DIST_TAG"`)
  const tmpScaffold = mkdtempSync(join(tmpdir(), 'eggy-rel-pkgyml-'))
  try {
    writeCommonScaffoldingFiles({
      localPath: tmpScaffold,
      owner: 'mnrendra',
      repoName: 'demo-cli',
      description: 'Demo CLI',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'cli'
    })
    const pkgYml = readFileSync(join(tmpScaffold, '.github/workflows/package.yml'), 'utf8')
    assert.match(pkgYml, /\*-alpha\.\*\)\s+NPM_DIST_TAG="alpha"/)
    assert.match(pkgYml, /\*-beta\.\*\)\s+NPM_DIST_TAG="beta"/)
    assert.match(pkgYml, /\*-rc\.\*\)\s+NPM_DIST_TAG="rc"/)
    assert.match(
      pkgYml,
      /npm publish "\$TARBALL_PATH" --provenance --access public --tag "\$NPM_DIST_TAG"/
    )
  } finally {
    rmSync(tmpScaffold, { recursive: true, force: true })
  }
})

test('End-to-end eggy release 15-point hardening: token isolation, failing source CI guard, non-web CLI UX, orphan branch reset, -y/--yes, requiredChecks race, CodeRabbit bot-spoofing defense, --sync-dev, UAT PR merge block, Org peer-review handoff, and >250-commit compare recovery', async () => {
  const root = mkdtempSync(join(tmpdir(), 'eggy-release-hardening-'))
  const bareRemote = join(root, 'remote.git')
  const seedWork = join(root, 'seed')
  const localRepo = join(root, 'local')

  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Rendra',
    GIT_AUTHOR_EMAIL: 'maintainer@example.com',
    GIT_COMMITTER_NAME: 'Rendra',
    GIT_COMMITTER_EMAIL: 'maintainer@example.com'
  }
  delete gitEnv.GH_TOKEN
  delete gitEnv.GITHUB_TOKEN

  const gitTokenVisibilityLog: Array<{ subcmd: string; hasGhToken: boolean }> = []
  const trackedGitExec = (
    cmd: string,
    args: string[],
    opts?: { cwd?: string; env?: NodeJS.ProcessEnv }
  ) => {
    if (cmd === 'git') {
      const idx = args.findIndex((a, i) => !a.startsWith('-') && (i === 0 || args[i - 1] !== '-c'))
      const subcmd = idx >= 0 ? args[idx]! : args[0] || ''
      gitTokenVisibilityLog.push({
        subcmd,
        hasGhToken: Boolean(opts?.env?.GH_TOKEN || opts?.env?.GITHUB_TOKEN)
      })
    }
    return execFileSync(cmd, args, {
      cwd: opts?.cwd,
      env: opts?.env ?? gitEnv,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    })
  }

  interface HardeningPr {
    number: number
    nodeId: string
    title: string
    body: string
    head: string
    base: string
    draft: boolean
    merged: boolean
  }

  const issues: Array<{ number: number; nodeId: string; title: string; body: string; state: string }> = []
  const prs: HardeningPr[] = []
  let sourceCiFailing = true
  let checkRunPollCount = 0
  let reviewPollCount = 0
  let orgMergeBlocksPeerReview = false
  let simulateOver250Commits = false

  const resolveBareSha = (branch: string): string | null => {
    try {
      return execFileSync('git', ['rev-parse', `refs/heads/${branch}`], {
        cwd: bareRemote,
        env: gitEnv,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore']
      }).trim()
    } catch {
      return null
    }
  }

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const method = (req.method || 'GET').toUpperCase()
    const url = req.url || '/'
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(Buffer.from(chunk))
    const rawText = Buffer.concat(chunks).toString('utf8')
    const body = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {}

    if (url === '/rate_limit') return sendJson(res, 200, { resources: {} })
    if (url === '/user') {
      return sendJson(res, 200, {
        id: 101,
        node_id: 'U_101',
        login: 'mnrendra',
        name: 'Rendra',
        email: 'maintainer@example.com',
        type: 'User'
      })
    }
    if (url === '/graphql' && method === 'POST') {
      const q = String(body.query || '')
      const vars = (body.variables || {}) as {
        input?: { issueId: string; oid: string; name: string }
        pullRequestId?: string
      }
      if (q.includes('viewer')) {
        return sendJson(res, 200, { data: { viewer: { login: 'mnrendra' } } })
      }
      if (q.includes('createLinkedBranch') && vars.input) {
        execFileSync('git', ['update-ref', `refs/heads/${vars.input.name}`, vars.input.oid], {
          cwd: bareRemote,
          env: gitEnv
        })
        return sendJson(res, 200, {
          data: { createLinkedBranch: { linkedBranch: { ref: { name: vars.input.name } } } }
        })
      }
      if (q.includes('markPullRequestReadyForReview') && vars.pullRequestId) {
        const found = prs.find((p) => p.nodeId === vars.pullRequestId)
        if (found) found.draft = false
        return sendJson(res, 200, {
          data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } }
        })
      }
      return sendJson(res, 200, {
        data: { repository: { id: 'R_1', pullRequest: { reviewThreads: { nodes: [] } } } }
      })
    }

    if (url.startsWith('/repos/mnrendra/cli-tool/rulesets') && method === 'GET') {
      return sendJson(res, 200, [
        { id: 1, name: 'Eggy main Protection', target: 'branch', enforcement: 'active' },
        { id: 2, name: 'Eggy dev Protection', target: 'branch', enforcement: 'active' },
        { id: 3, name: 'Eggy release Protection', target: 'branch', enforcement: 'active' }
      ])
    }
    if (url.startsWith('/repos/mnrendra/cli-tool/branches?per_page=100') && method === 'GET') {
      return sendJson(res, 200, [{ name: 'main' }, { name: 'dev' }])
    }
    if (
      (url === '/repos/mnrendra/cli-tool/branches/main' ||
        url === '/repos/mnrendra/cli-tool/branches/dev') &&
      method === 'GET'
    ) {
      return sendJson(res, 200, { name: url.endsWith('/main') ? 'main' : 'dev', protected: true })
    }

    if (url.startsWith('/repos/mnrendra/cli-tool/tags') && method === 'GET') {
      return sendJson(
        res,
        200,
        simulateOver250Commits ? [{ name: 'v1.0.0', commit: { sha: 'a'.repeat(40) } }] : []
      )
    }

    const refGet = url.match(/^\/repos\/mnrendra\/cli-tool\/git\/ref\/heads\/(.+)$/)
    if (refGet && method === 'GET') {
      const branch = decodeURIComponent(refGet[1]!)
      const sha = resolveBareSha(branch)
      if (!sha) return sendJson(res, 404, { message: 'Not Found' })
      return sendJson(res, 200, { ref: `refs/heads/${branch}`, object: { sha, type: 'commit' } })
    }

    const refPatch = url.match(/^\/repos\/mnrendra\/cli-tool\/git\/refs\/heads\/(.+)$/)
    if (refPatch && method === 'PATCH') {
      const branch = decodeURIComponent(refPatch[1]!)
      const sha = String(body.sha || '')
      execFileSync('git', ['update-ref', `refs/heads/${branch}`, sha], {
        cwd: bareRemote,
        env: gitEnv
      })
      return sendJson(res, 200, { ref: `refs/heads/${branch}`, object: { sha } })
    }
    if (refPatch && method === 'DELETE') {
      const branch = decodeURIComponent(refPatch[1]!)
      try {
        execFileSync('git', ['branch', '-D', branch], {
          cwd: bareRemote,
          env: gitEnv,
          stdio: 'ignore'
        })
      } catch {
        // Ignore
      }
      return sendJson(res, 204, null)
    }

    const cmpMatch = url.match(/^\/repos\/mnrendra\/cli-tool\/compare\/([^?]+)$/)
    if (cmpMatch && method === 'GET') {
      const [rawBase = '', rawHead = ''] = cmpMatch[1]!.split('...')
      const baseRef = decodeURIComponent(rawBase)
      const headRef = decodeURIComponent(rawHead)
      if (simulateOver250Commits && baseRef === 'main' && headRef === 'dev') {
        const capped250 = Array.from({ length: 250 }, (_, i) => ({
          sha: `${i + 1}`.padStart(40, '0'),
          parents: [{ sha: 'f'.repeat(40) }],
          commit: { message: `fix: routine patch ${i + 1}` }
        }))
        return sendJson(res, 200, {
          ahead_by: 252,
          behind_by: 0,
          merge_base_commit: { sha: resolveBareSha('main') },
          commits: capped250
        })
      }
      const baseSha = /^[0-9a-f]{40}$/i.test(baseRef) ? baseRef : resolveBareSha(baseRef)!
      const headSha = /^[0-9a-f]{40}$/i.test(headRef) ? headRef : resolveBareSha(headRef)!
      const ahead = Number(
        execFileSync('git', ['rev-list', '--count', `${baseSha}..${headSha}`], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8'
        }).trim()
      )
      const behind = Number(
        execFileSync('git', ['rev-list', '--count', `${headSha}..${baseSha}`], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8'
        }).trim()
      )
      const rawCommits = execFileSync(
        'git',
        ['log', '--reverse', '--format=%H%x1f%P%x1f%B%x1e', `${baseSha}..${headSha}`],
        { cwd: bareRemote, env: gitEnv, encoding: 'utf8' }
      )
      const commits = rawCommits
        .split('\x1e')
        .map((r) => r.trim())
        .filter(Boolean)
        .map((rec) => {
          const [cSha = '', parentsStr = '', msg = ''] = rec.split('\x1f')
          const parents = parentsStr
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map((p) => ({ sha: p }))
          return { sha: cSha.trim(), parents, commit: { message: msg.trim() } }
        })
      return sendJson(res, 200, { ahead_by: ahead, behind_by: behind, commits })
    }

    if (url.startsWith('/repos/mnrendra/cli-tool/commits?sha=dev') && method === 'GET') {
      const parsed = new URL(url, 'http://127.0.0.1')
      const page = Number(parsed.searchParams.get('page') || '1')
      if (page === 1) {
        const latest100 = [
          {
            sha: 'b'.repeat(40),
            parents: [{ sha: 'c'.repeat(40) }],
            commit: { message: 'feat!: major breaking upgrade beyond 250 compare cap' }
          },
          {
            sha: 'c'.repeat(40),
            parents: [{ sha: 'd'.repeat(40) }],
            commit: { message: 'feat: commit 251' }
          },
          ...Array.from({ length: 98 }, (_, i) => ({
            sha: `${250 - i}`.padStart(40, '0'),
            parents: [{ sha: 'f'.repeat(40) }],
            commit: { message: `fix: routine patch ${250 - i}` }
          }))
        ]
        return sendJson(res, 200, latest100)
      }
      return sendJson(res, 200, [{ sha: resolveBareSha('main') }])
    }

    if (url === '/repos/mnrendra/cli-tool/issues' && method === 'POST') {
      const num = issues.length + 1
      const it = {
        number: num,
        nodeId: `I_${num}`,
        title: String(body.title || ''),
        body: String(body.body || ''),
        state: 'open'
      }
      issues.push(it)
      return sendJson(res, 201, {
        number: it.number,
        node_id: it.nodeId,
        title: it.title,
        body: it.body,
        state: it.state,
        html_url: `https://github.com/mnrendra/cli-tool/issues/${it.number}`
      })
    }
    if (url.startsWith('/repos/mnrendra/cli-tool/issues?state=open') && method === 'GET') {
      return sendJson(
        res,
        200,
        issues.filter((i) => i.state === 'open').map((i) => ({
          number: i.number,
          node_id: i.nodeId,
          title: i.title,
          body: i.body,
          state: i.state,
          html_url: `https://github.com/mnrendra/cli-tool/issues/${i.number}`
        }))
      )
    }
    if (/^\/repos\/mnrendra\/cli-tool\/issues\/\d+\/assignees$/.test(url) && method === 'POST') {
      return sendJson(res, 201, { assignees: [{ login: 'mnrendra' }] })
    }

    if (url.startsWith('/repos/mnrendra/cli-tool/pulls?state=open') && method === 'GET') {
      const parsed = new URL(url, 'http://127.0.0.1')
      const baseFilter = parsed.searchParams.get('base')
      const headFilter = parsed.searchParams.get('head')
      const list = prs
        .filter((p) => !p.merged)
        .filter((p) => (!baseFilter ? true : p.base === baseFilter))
        .filter((p) => (!headFilter ? true : `mnrendra:${p.head}` === headFilter))
        .map((p) => ({
          number: p.number,
          node_id: p.nodeId,
          title: p.title,
          body: p.body,
          draft: p.draft,
          html_url: `https://github.com/mnrendra/cli-tool/pull/${p.number}`,
          head: { ref: p.head, sha: resolveBareSha(p.head) || '' },
          base: { ref: p.base }
        }))
      return sendJson(res, 200, list)
    }
    if (url === '/repos/mnrendra/cli-tool/pulls' && method === 'POST') {
      const num = prs.length + 10
      const created: HardeningPr = {
        number: num,
        nodeId: `PR_${num}`,
        title: String(body.title || ''),
        body: String(body.body || ''),
        head: String(body.head || ''),
        base: String(body.base || ''),
        draft: Boolean(body.draft),
        merged: false
      }
      prs.push(created)
      return sendJson(res, 201, {
        number: created.number,
        node_id: created.nodeId,
        title: created.title,
        body: created.body,
        draft: created.draft,
        html_url: `https://github.com/mnrendra/cli-tool/pull/${created.number}`,
        head: { ref: created.head, sha: resolveBareSha(created.head) || '' },
        base: { ref: created.base }
      })
    }
    const prSingle = url.match(/^\/repos\/mnrendra\/cli-tool\/pulls\/(\d+)$/)
    if (prSingle && (method === 'GET' || method === 'PATCH')) {
      const found = prs.find((p) => p.number === Number(prSingle[1]))
      if (!found) return sendJson(res, 404, { message: 'Not Found' })
      if (method === 'PATCH') {
        if (typeof body.title === 'string') found.title = body.title
        if (typeof body.body === 'string') found.body = body.body
        if (typeof body.draft === 'boolean') found.draft = body.draft
      }
      return sendJson(res, 200, {
        number: found.number,
        node_id: found.nodeId,
        state: found.merged ? 'closed' : 'open',
        merged: found.merged,
        title: found.title,
        body: found.body,
        draft: found.draft,
        html_url: `https://github.com/mnrendra/cli-tool/pull/${found.number}`,
        head: { ref: found.head, sha: resolveBareSha(found.head) || '' },
        base: { ref: found.base }
      })
    }
    const prMerge = url.match(/^\/repos\/mnrendra\/cli-tool\/pulls\/(\d+)\/merge$/)
    if (prMerge && method === 'PUT') {
      if (orgMergeBlocksPeerReview) {
        return sendJson(res, 405, { message: 'At least 1 approving review is required by reviewers with write access.' })
      }
      return sendJson(res, 405, { message: 'Not merging in this sub-step' })
    }

    if (url.includes('/check-runs') && method === 'GET') {
      if (sourceCiFailing) {
        return sendJson(res, 200, {
          check_runs: [
            { name: 'test', status: 'completed', conclusion: 'failure', app: { slug: 'github-actions' } }
          ]
        })
      }
      checkRunPollCount += 1
      // Poll #1 after preflight returns ONLY fast `validate` check (simulating GitHub Actions `test` cold-start!)
      if (checkRunPollCount === 2) {
        return sendJson(res, 200, {
          check_runs: [
            { name: 'validate', status: 'completed', conclusion: 'success', app: { slug: 'eggysh' } }
          ]
        })
      }
      return sendJson(res, 200, {
        check_runs: [
          { name: 'validate', status: 'completed', conclusion: 'success', app: { slug: 'eggysh' } },
          { name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } }
        ]
      })
    }
    if (url.includes('/status') && method === 'GET') {
      return sendJson(res, 200, { statuses: [] })
    }

    if (/^\/repos\/mnrendra\/cli-tool\/pulls\/\d+\/reviews/.test(url) && method === 'GET') {
      reviewPollCount += 1
      if (reviewPollCount === 1) {
        // Human attacker named `coderabbit-impostor` tries to spoof CodeRabbit approval!
        return sendJson(res, 200, [
          {
            id: 1,
            state: 'APPROVED',
            body: 'Spoofed LGTM!',
            user: { login: 'coderabbit-impostor', type: 'User' }
          }
        ])
      }
      return sendJson(res, 200, [
        {
          id: 1,
          state: 'APPROVED',
          body: 'Spoofed LGTM!',
          user: { login: 'coderabbit-impostor', type: 'User' }
        },
        {
          id: 2,
          state: 'APPROVED',
          body: 'Verified Bot LGTM!',
          user: { login: 'coderabbitai[bot]', type: 'Bot' }
        }
      ])
    }
    if (/^\/repos\/mnrendra\/cli-tool\/issues\/\d+\/comments/.test(url)) {
      if (method === 'POST') return sendJson(res, 201, { id: 901 })
      // Untrusted outsider comment + human `coderabbit-fake` comment MUST be ignored!
      const relSha = resolveBareSha('release/v0.1.0') || ''
      return sendJson(res, 200, [
        {
          id: 10,
          body: `<!-- eggy-release-review:${relSha} -->`,
          author_association: 'NONE',
          user: { login: 'random-outsider', type: 'User' }
        },
        {
          id: 11,
          body: 'Walkthrough complete!',
          author_association: 'NONE',
          user: { login: 'coderabbit-fake', type: 'User' }
        }
      ])
    }

    return sendJson(res, 404, { message: 'Not Found' })
  })

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const port = (server.address() as { port: number }).port
  const apiOrigin = `http://127.0.0.1:${port}`
  const testEnv: NodeJS.ProcessEnv = {
    ...gitEnv,
    GH_TOKEN: TOKEN,
    GITHUB_API_URL: apiOrigin,
    GITHUB_GRAPHQL_URL: `${apiOrigin}/graphql`,
    GITHUB_STATUS_URL: ''
  }

  try {
    execFileSync('git', ['init', '--bare', '--initial-branch=main', bareRemote], {
      env: gitEnv,
      stdio: 'ignore'
    })
    execFileSync('git', ['clone', bareRemote, seedWork], { env: gitEnv, stdio: 'ignore' })
    mkdirSync(join(seedWork, '.github/workflows'), { recursive: true })
    writeFileSync(
      join(seedWork, '.github/eggy.json'),
      JSON.stringify(
        {
          accountType: 'organization',
          mainBranch: 'main',
          devBranch: 'dev',
          hotfixBranch: 'hotfix',
          projectType: 'cli',
          publishPackage: true,
          npmRegistry: 'npmjs',
          requiredChecks: ['test'],
          reviewer: { provider: 'coderabbit', plan: 'free', autoReviewDrafts: false },
          tester: { provider: 'codecov', plan: 'free' }
        },
        null,
        2
      ),
      'utf8'
    )
    writeFileSync(
      join(seedWork, 'package.json'),
      JSON.stringify({ name: '@mnrendra/cli-tool', version: '0.1.0' }, null, 2),
      'utf8'
    )
    execFileSync('git', ['add', '.'], { cwd: seedWork, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'chore: init cli'], { cwd: seedWork, env: gitEnv })
    execFileSync('git', ['push', 'origin', 'main'], { cwd: seedWork, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['checkout', '-b', 'dev'], { cwd: seedWork, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', 'origin', 'dev'], { cwd: seedWork, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['clone', '--branch', 'dev', bareRemote, localRepo], {
      env: gitEnv,
      stdio: 'ignore'
    })

    // Seed an old stale commit, save its SHA as an orphaned `release/v0.1.0` branch, then advance `dev` further!
    const staleSha = advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'dev',
      filePath: 'cmd.ts',
      content: 'export const step = 1\n',
      message: 'feat: initial cli command'
    })
    execFileSync('git', ['update-ref', 'refs/heads/release/v0.1.0', staleSha], {
      cwd: bareRemote,
      env: gitEnv
    })
    const latestDevSha = advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'dev',
      filePath: 'cmd.ts',
      content: 'export const step = 2\n',
      message: 'fix: critical fix after orphan release branch'
    })

    // A. Pre-flight Failing Source CI Guard: blocks BEFORE creating Release Issue!
    const failSourceErr: string[] = []
    const failSourceCode = await runCli(['release', '--repo', 'mnrendra/cli-tool', '-y'], {
      cwd: localRepo,
      env: testEnv,
      exec: trackedGitExec,
      readGhCliToken: () => TOKEN,
      stdout: () => {},
      stderr: (l) => failSourceErr.push(l)
    })
    assert.equal(failSourceCode, 1)
    assert.match(failSourceErr.join('\n'), /while HEAD has failing CI check\(s\): test \[failure\]/)
    assert.equal(issues.length, 0, 'Must fail fast before creating Release Issue')

    // B. Non-Web CLI UX + `-y` flag + Orphaned `release/v0.1.0` Reset + `requiredChecks` Cold-Start Wait + CodeRabbit Spoofing Defense!
    sourceCiFailing = false
    const stageOut: string[] = []
    const stageCode = await runCli(
      ['release', '--repo', 'mnrendra/cli-tool', '-y', '--poll-interval-ms', '25', '--json'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: trackedGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => stageOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(stageCode, 0)
    const stageRes = JSON.parse(stageOut.join('\n')) as {
      status: string
      hasWebDeployment: boolean
      stagingUrl: string
      productionUrl: string
    }
    assert.equal(stageRes.status, 'ready-for-production')
    assert.equal(stageRes.hasWebDeployment, false)
    assert.equal(stageRes.stagingUrl, '')
    assert.equal(stageRes.productionUrl, 'https://www.npmjs.com/package/@mnrendra/cli-tool')
    assert.equal(
      resolveBareSha('release/v0.1.0'),
      latestDevSha,
      'Orphaned release/v0.1.0 branch MUST be reset to latest dev SHA instead of shipping stale code'
    )
    assert.ok(
      checkRunPollCount >= 3,
      'Draft CI gate must wait for required check "test" rather than exiting on fast "validate" alone'
    )
    assert.equal(
      reviewPollCount,
      2,
      'Review gate must ignore human "coderabbit-impostor" on poll 1 and wait for authentic Bot on poll 2'
    )

    // Verify local Git commands NEVER received GH_TOKEN (only `fetch`/`pull`/`push` may see GH_TOKEN)
    for (const entry of gitTokenVisibilityLog) {
      if (entry.subcmd !== 'fetch' && entry.subcmd !== 'pull' && entry.subcmd !== 'push') {
        assert.equal(
          entry.hasGhToken,
          false,
          `Local git subcommand '${entry.subcmd}' must not receive GH_TOKEN`
        )
      }
    }

    // C. Advance `dev` after staging:
    //    - First verify `--sync-dev` REJECTS `feat:` (or any non-`fix`) delta commits on `dev`!
    //    - Then verify `eggy release --dry-run` warns, and `eggy release -y --sync-dev` ALLOWS & fast-forwards `fix:` delta commits!
    const devShaAtStage = resolveBareSha('dev')!
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'dev',
      filePath: 'sneak-feat.ts',
      content: 'export const sneakFeat = true\n',
      message: 'feat: add billing page after release cut'
    })
    const syncDevFeatErr: string[] = []
    const syncDevFeatCode = await runCli(
      ['release', '--repo', 'mnrendra/cli-tool', '-y', '--sync-dev', '--poll-interval-ms', '25'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: trackedGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => syncDevFeatErr.push(l)
      }
    )
    assert.equal(syncDevFeatCode, 1)
    assert.match(
      syncDevFeatErr.join('\n'),
      /Refusing '--sync-dev' into staged release branch 'release\/v0\.1\.0'[\s\S]*feat: add billing page after release cut/
    )
    execFileSync('git', ['update-ref', 'refs/heads/dev', devShaAtStage], {
      cwd: bareRemote,
      env: gitEnv
    })

    const newerDevSha = advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'dev',
      filePath: 'extra.ts',
      content: 'export const synced = true\n',
      message: 'fix: late patch on dev'
    })
    const warnDryOut: string[] = []
    await runCli(['release', '--repo', 'mnrendra/cli-tool', '--dry-run', '--json'], {
      cwd: localRepo,
      env: testEnv,
      exec: trackedGitExec,
      readGhCliToken: () => TOKEN,
      stdout: (l) => warnDryOut.push(l),
      stderr: () => {}
    })
    const warnDryRes = JSON.parse(warnDryOut.join('\n')) as { warnings: string[] }
    assert.ok(
      warnDryRes.warnings.some((w) => w.includes("has 1 newer commit(s) pushed after 'release/v0.1.0'")),
      'Must warn when dev advances ahead of an open staged release branch'
    )

    // Default non-dry-run `eggy release` MUST HARD-BLOCK when `dev` has newer commits ahead of frozen `release/v0.1.0`!
    const freezeBlockErr: string[] = []
    const freezeBlockCode = await runCli(
      ['release', '--repo', 'mnrendra/cli-tool', '-y', '--poll-interval-ms', '25'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: trackedGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => freezeBlockErr.push(l)
      }
    )
    assert.equal(freezeBlockCode, 1)
    assert.match(freezeBlockErr.join('\n'), /Release freeze active: 'release\/v0\.1\.0'/)

    // `eggy release --resume` MUST advance frozen `release/v0.1.0` WITHOUT pulling `newerDevSha`!
    const resumeOut: string[] = []
    const resumeCode = await runCli(
      ['release', '--repo', 'mnrendra/cli-tool', '-y', '--resume', '--poll-interval-ms', '25', '--json'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: trackedGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => resumeOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(resumeCode, 0)
    const resumeRes = JSON.parse(resumeOut.join('\n')) as { warnings: string[] }
    assert.equal(
      resolveBareSha('release/v0.1.0'),
      devShaAtStage,
      '--resume must keep release/v0.1.0 frozen without pulling newer dev commits'
    )
    assert.ok(
      resumeRes.warnings.some((w) => w.includes("via '--resume'") && w.includes('strictly excluded'))
    )

    const syncDevOut: string[] = []
    const syncDevCode = await runCli(
      ['release', '--repo', 'mnrendra/cli-tool', '-y', '--sync-dev', '--poll-interval-ms', '25', '--json'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: trackedGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => syncDevOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(syncDevCode, 0)
    const syncDevRes = JSON.parse(syncDevOut.join('\n')) as { warnings: string[] }
    assert.ok(
      syncDevRes.warnings.some((w) => w.includes('NOT RECOMMENDED')),
      '--sync-dev must emit explicit NOT RECOMMENDED freeze-break warning'
    )
    assert.equal(
      resolveBareSha('release/v0.1.0'),
      newerDevSha,
      '--sync-dev must fast-forward release/v0.1.0 to include new compatible dev commits'
    )

    // D. Unmerged UAT `fix/* -> release/v0.1.0` PR MUST block merging `release/v0.1.0 -> main`!
    prs.push({
      number: 99,
      nodeId: 'PR_99',
      title: 'fix: uat regression',
      body: 'issues:\n- fix: uat regression (#2)',
      head: 'fix/uat-regression',
      base: 'release/v0.1.0',
      draft: false,
      merged: false
    })
    const blockedUatErr: string[] = []
    const blockedUatCode = await runCli(
      ['production', '--repo', 'mnrendra/cli-tool', '--yes'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: trackedGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => blockedUatErr.push(l)
      }
    )
    assert.equal(blockedUatCode, 1)
    assert.match(blockedUatErr.join('\n'), /open UAT fix Pull Request\(s\) targeting 'release\/v0\.1\.0' remain unmerged/)
    prs.find((p) => p.number === 99)!.merged = true

    // E. Organization Peer-Review Handoff: `eggy release --merge -y` returns graceful `awaitingHumanReview: true` (exit 0),
    //    whereas `eggy production -y` fails closed (exit 1) pointing accurately to `eggy production --confirm ...`!
    orgMergeBlocksPeerReview = true
    const orgRelOut: string[] = []
    const orgRelCode = await runCli(
      ['release', '--repo', 'mnrendra/cli-tool', '--merge', '-y', '--poll-interval-ms', '25', '--json'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: trackedGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => orgRelOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(orgRelCode, 0)
    const orgRelRes = JSON.parse(orgRelOut.join('\n')) as {
      status: string
      awaitingHumanReview: boolean
      warnings: string[]
    }
    assert.equal(orgRelRes.status, 'ready-for-production')
    assert.equal(orgRelRes.awaitingHumanReview, true)
    assert.ok(
      orgRelRes.warnings.some((w) => w.includes('eggy production --confirm mnrendra/cli-tool@v0.1.0'))
    )

    const orgProdErr: string[] = []
    const orgProdCode = await runCli(
      ['production', '--repo', 'mnrendra/cli-tool', '--yes', '--poll-interval-ms', '25'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: trackedGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => orgProdErr.push(l)
      }
    )
    assert.equal(orgProdCode, 1)
    assert.match(orgProdErr.join('\n'), /eggy production --confirm mnrendra\/cli-tool@v0\.1\.0/)

    // F. >250-Commit Compare Truncation Recovery: close staged PR, simulate 252 commits where commit #252 is `feat!: ...` -> computes Major `v2.0.0`!
    for (const p of prs) p.merged = true
    simulateOver250Commits = true
    const bigDryOut: string[] = []
    const bigDryCode = await runCli(
      ['release', '--repo', 'mnrendra/cli-tool', '--dry-run', '--json'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: trackedGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => bigDryOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(bigDryCode, 0)
    const bigDryRes = JSON.parse(bigDryOut.join('\n')) as {
      versionPlan: { nextTag: string; bump: string }
    }
    assert.equal(bigDryRes.versionPlan.nextTag, 'v2.0.0')
    assert.equal(bigDryRes.versionPlan.bump, 'major')
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(root, { recursive: true, force: true })
  }
})

test('eggy production security & SSRF helpers: isSameRepoPullRequestHead, validateSafeProductionHealthUrl, and probeProductionHealthEndpoint', async () => {
  // 1. Fork & cross-repo PR head defense
  assert.equal(
    isSameRepoPullRequestHead(
      { ref: 'release/v1.0.0', label: 'mnrendra:release/v1.0.0', repo: { full_name: 'mnrendra/prod-app', fork: false } },
      'mnrendra/prod-app',
      'mnrendra'
    ),
    true
  )
  assert.equal(
    isSameRepoPullRequestHead(
      { ref: 'release/v9.9.9', label: 'attacker:release/v9.9.9', repo: { full_name: 'attacker/prod-app', fork: true } },
      'mnrendra/prod-app',
      'mnrendra'
    ),
    false
  )
  assert.equal(
    isSameRepoPullRequestHead(
      { ref: 'release/v9.9.9', repo: null },
      'mnrendra/prod-app',
      'mnrendra'
    ),
    false
  )
  assert.equal(
    isSameRepoPullRequestHead(
      { ref: 'hotfix', label: 'evil:hotfix' },
      'mnrendra/prod-app',
      'mnrendra'
    ),
    false
  )

  // 2. Anti-SSRF HTTPS Production health-check URL validator
  assert.equal(
    validateSafeProductionHealthUrl('https://prodapp.io', '/api/health'),
    'https://prodapp.io/api/health'
  )
  assert.equal(
    validateSafeProductionHealthUrl('https://prodapp.io', '/healthz'),
    'https://prodapp.io/healthz'
  )
  for (const badBase of [
    'http://prodapp.io',
    'https://169.254.169.254',
    'https://127.0.0.1',
    'https://localhost',
    'https://metadata.google.internal',
    'https://svc.internal',
    'https://user:pass@prodapp.io',
    'https://prodapp.io:8443'
  ]) {
    assert.throws(() => validateSafeProductionHealthUrl(badBase, '/api/health'), CliError)
  }
  for (const badPath of ['//evil.com/p', '/api/../secret', 'api/health', '/api\\health']) {
    assert.throws(() => validateSafeProductionHealthUrl('https://prodapp.io', badPath), CliError)
  }

  // 3. Health probe enforces `redirect: 'error'` and retries transient 503 -> 200
  let fetchCalls = 0
  let seenRedirectMode: RequestRedirect | undefined
  const okProbe = await probeProductionHealthEndpoint({
    url: 'https://prodapp.io/api/health',
    maxAttempts: 3,
    intervalMs: 10,
    fetchFn: (async (_input: string | URL | Request, init?: RequestInit) => {
      fetchCalls += 1
      seenRedirectMode = init?.redirect
      return new Response(fetchCalls === 1 ? 'warming' : '{"ok":true}', {
        status: fetchCalls === 1 ? 503 : 200
      })
    }) as typeof globalThis.fetch
  })
  assert.equal(okProbe.statusCode, 200)
  assert.equal(okProbe.attempts, 2)
  assert.equal(seenRedirectMode, 'error')

  await assert.rejects(
    () =>
      probeProductionHealthEndpoint({
        url: 'https://prodapp.io/api/health',
        maxAttempts: 2,
        intervalMs: 10,
        fetchFn: (async () => new Response('down', { status: 502 })) as typeof globalThis.fetch
      }),
    /eggy rollback/
  )
})

test('End-to-end eggy production 14-point audit hardening: fork PR block, Draft staging bypass block, multi-PR ambiguity, --sync-main, dirty local feature-branch tolerance, local main/dev sync, release.yml race wait, Draft Release promotion, floating tags, --wait-deploy, --health-check, & open hotfix child-PR block', async () => {
  const root = mkdtempSync(join(tmpdir(), 'eggy-production-hardening-'))
  const bareRemote = join(root, 'remote.git')
  const seedWork = join(root, 'seed')
  const localRepo = join(root, 'local')

  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Rendra',
    GIT_AUTHOR_EMAIL: 'maintainer@example.com',
    GIT_COMMITTER_NAME: 'Rendra',
    GIT_COMMITTER_EMAIL: 'maintainer@example.com'
  }
  delete gitEnv.GH_TOKEN
  delete gitEnv.GITHUB_TOKEN

  const realGitExec = (
    cmd: string,
    args: string[],
    opts?: { cwd?: string; env?: NodeJS.ProcessEnv }
  ) =>
    execFileSync(cmd, args, {
      cwd: opts?.cwd,
      env: opts?.env ?? gitEnv,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    })

  interface ProdMockPr {
    number: number
    nodeId: string
    title: string
    body: string
    head: string
    base: string
    draft: boolean
    merged: boolean
    fork?: boolean
    repoFullName?: string
    label?: string
  }

  const issues: Array<{ number: number; nodeId: string; title: string; body: string; state: string }> = []
  const prs: ProdMockPr[] = []
  const tagObjects = new Map<string, { tag: string; commitSha: string; verified: boolean }>()
  const tagRefs = new Map<string, { sha: string; type: 'tag' | 'commit'; commitSha: string }>()
  const releasesById = new Map<
    number,
    { id: number; tag: string; draft: boolean; body: string; htmlUrl: string }
  >()
  let actionsRunsPollCount = 0
  let deployPollCount = 0
  let prPatchCalls = 0

  const resolveBareSha = (branch: string): string | null => {
    try {
      return execFileSync('git', ['rev-parse', `refs/heads/${branch}`], {
        cwd: bareRemote,
        env: gitEnv,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore']
      }).trim()
    } catch {
      return null
    }
  }

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const method = (req.method || 'GET').toUpperCase()
    const url = req.url || '/'
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(Buffer.from(chunk))
    const rawText = Buffer.concat(chunks).toString('utf8')
    const body = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {}

    if (url === '/rate_limit') return sendJson(res, 200, { resources: {} })
    if (url === '/user') {
      return sendJson(res, 200, {
        id: 101,
        node_id: 'U_101',
        login: 'mnrendra',
        name: 'Rendra',
        email: 'maintainer@example.com',
        type: 'User'
      })
    }
    if (url === '/graphql' && method === 'POST') {
      const q = String(body.query || '')
      const vars = (body.variables || {}) as {
        input?: { issueId: string; oid: string; name: string }
        pullRequestId?: string
      }
      if (q.includes('viewer')) {
        return sendJson(res, 200, { data: { viewer: { login: 'mnrendra' } } })
      }
      if (q.includes('createLinkedBranch') && vars.input) {
        execFileSync('git', ['update-ref', `refs/heads/${vars.input.name}`, vars.input.oid], {
          cwd: bareRemote,
          env: gitEnv
        })
        return sendJson(res, 200, {
          data: { createLinkedBranch: { linkedBranch: { ref: { name: vars.input.name } } } }
        })
      }
      if (q.includes('markPullRequestReadyForReview') && vars.pullRequestId) {
        const found = prs.find((p) => p.nodeId === vars.pullRequestId)
        if (found) found.draft = false
        return sendJson(res, 200, {
          data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } }
        })
      }
      return sendJson(res, 200, {
        data: { repository: { id: 'R_1', pullRequest: { reviewThreads: { nodes: [] } } } }
      })
    }

    if (url.startsWith('/repos/mnrendra/prod-app/rulesets') && method === 'GET') {
      return sendJson(res, 200, [
        { id: 1, name: 'Eggy main Protection', target: 'branch', enforcement: 'active' },
        { id: 2, name: 'Eggy dev Protection', target: 'branch', enforcement: 'active' },
        { id: 3, name: 'Eggy release Protection', target: 'branch', enforcement: 'active' }
      ])
    }
    if (url.startsWith('/repos/mnrendra/prod-app/branches?per_page=100') && method === 'GET') {
      return sendJson(res, 200, [{ name: 'main' }, { name: 'dev' }])
    }
    if (
      (url === '/repos/mnrendra/prod-app/branches/main' ||
        url === '/repos/mnrendra/prod-app/branches/dev') &&
      method === 'GET'
    ) {
      return sendJson(res, 200, { name: url.endsWith('/main') ? 'main' : 'dev', protected: true })
    }

    if (url.startsWith('/repos/mnrendra/prod-app/tags') && method === 'GET') {
      return sendJson(
        res,
        200,
        [...tagRefs.entries()].map(([name, info]) => ({
          name,
          commit: { sha: info.commitSha }
        }))
      )
    }

    const refGet = url.match(/^\/repos\/mnrendra\/prod-app\/git\/ref\/heads\/(.+)$/)
    if (refGet && method === 'GET') {
      const branch = decodeURIComponent(refGet[1]!)
      const sha = resolveBareSha(branch)
      if (!sha) return sendJson(res, 404, { message: 'Not Found' })
      return sendJson(res, 200, { ref: `refs/heads/${branch}`, object: { sha, type: 'commit' } })
    }

    const refPatch = url.match(/^\/repos\/mnrendra\/prod-app\/git\/refs\/heads\/(.+)$/)
    if (refPatch && method === 'PATCH') {
      const branch = decodeURIComponent(refPatch[1]!)
      const sha = String(body.sha || '')
      execFileSync('git', ['update-ref', `refs/heads/${branch}`, sha], {
        cwd: bareRemote,
        env: gitEnv
      })
      return sendJson(res, 200, { ref: `refs/heads/${branch}`, object: { sha } })
    }
    if (refPatch && method === 'DELETE') {
      const branch = decodeURIComponent(refPatch[1]!)
      try {
        execFileSync('git', ['branch', '-D', branch], {
          cwd: bareRemote,
          env: gitEnv,
          stdio: 'ignore'
        })
      } catch {
        // Ignore
      }
      return sendJson(res, 204, null)
    }

    const tagRefGet = url.match(/^\/repos\/mnrendra\/prod-app\/git\/ref\/tags\/(.+)$/)
    if (tagRefGet && method === 'GET') {
      const tagName = decodeURIComponent(tagRefGet[1]!)
      const info = tagRefs.get(tagName)
      if (!info) return sendJson(res, 404, { message: 'Not Found' })
      return sendJson(res, 200, {
        ref: `refs/tags/${tagName}`,
        object: { sha: info.sha, type: info.type }
      })
    }
    const tagRefPatch = url.match(/^\/repos\/mnrendra\/prod-app\/git\/refs\/tags\/(.+)$/)
    if (tagRefPatch && method === 'PATCH') {
      const tagName = decodeURIComponent(tagRefPatch[1]!)
      if (!tagRefs.has(tagName)) return sendJson(res, 404, { message: 'Not Found' })
      const sha = String(body.sha || '')
      const tagObj = tagObjects.get(sha)
      const targetCommit = tagObj ? tagObj.commitSha : sha
      tagRefs.set(tagName, {
        sha,
        type: tagObj ? 'tag' : 'commit',
        commitSha: targetCommit
      })
      execFileSync('git', ['update-ref', `refs/tags/${tagName}`, targetCommit], {
        cwd: bareRemote,
        env: gitEnv
      })
      return sendJson(res, 200, {
        ref: `refs/tags/${tagName}`,
        object: { sha, type: tagObj ? 'tag' : 'commit' }
      })
    }

    if (url === '/repos/mnrendra/prod-app/git/tags' && method === 'POST') {
      const tagName = String(body.tag || '')
      const commitSha = String(body.object || '')
      const tagObjSha = `${tagObjects.size + 1}`.padStart(40, 'd')
      tagObjects.set(tagObjSha, { tag: tagName, commitSha, verified: true })
      return sendJson(res, 201, {
        sha: tagObjSha,
        object: { sha: commitSha, type: 'commit' },
        verification: { verified: true, reason: 'valid' }
      })
    }
    const tagObjGet = url.match(/^\/repos\/mnrendra\/prod-app\/git\/tags\/([0-9a-f]{40})$/)
    if (tagObjGet && method === 'GET') {
      const info = tagObjects.get(tagObjGet[1]!)
      if (!info) return sendJson(res, 404, { message: 'Not Found' })
      return sendJson(res, 200, {
        sha: tagObjGet[1],
        tag: info.tag,
        object: { sha: info.commitSha, type: 'commit' },
        verification: { verified: info.verified }
      })
    }

    if (url === '/repos/mnrendra/prod-app/git/refs' && method === 'POST') {
      const refStr = String(body.ref || '')
      const sha = String(body.sha || '')
      if (refStr.startsWith('refs/tags/')) {
        const tagName = refStr.slice('refs/tags/'.length)
        const tagObj = tagObjects.get(sha)
        const targetCommit = tagObj ? tagObj.commitSha : sha
        tagRefs.set(tagName, {
          sha,
          type: tagObj ? 'tag' : 'commit',
          commitSha: targetCommit
        })
        execFileSync('git', ['update-ref', refStr, targetCommit], {
          cwd: bareRemote,
          env: gitEnv
        })
      } else if (refStr.startsWith('refs/heads/')) {
        execFileSync('git', ['update-ref', refStr, sha], {
          cwd: bareRemote,
          env: gitEnv
        })
      }
      return sendJson(res, 201, { ref: refStr, object: { sha } })
    }

    const gitCommitGetMatch = url.match(
      /^\/repos\/mnrendra\/prod-app\/git\/commits\/([0-9a-f]{40})$/i
    )
    if (gitCommitGetMatch && method === 'GET') {
      const lookupSha = gitCommitGetMatch[1]!
      try {
        const treeSha = execFileSync('git', ['rev-parse', `${lookupSha}^{tree}`], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8'
        }).trim()
        return sendJson(res, 200, {
          sha: lookupSha,
          tree: { sha: treeSha },
          verification: { verified: true, reason: 'valid' }
        })
      } catch {
        return sendJson(res, 404, { message: 'Not Found' })
      }
    }

    if (url === '/repos/mnrendra/prod-app/git/commits' && method === 'POST') {
      const treeSha = String(body.tree || '')
      const parents = Array.isArray(body.parents) ? (body.parents as string[]) : []
      const msg = String(body.message || 'chore: linear replay')
      const parentArgs = parents.flatMap((p) => ['-p', String(p)])
      const mintedSha = execFileSync(
        'git',
        ['commit-tree', treeSha, ...parentArgs, '-m', msg],
        { cwd: bareRemote, env: gitEnv, encoding: 'utf8' }
      ).trim()
      return sendJson(res, 201, {
        sha: mintedSha,
        tree: { sha: treeSha },
        verification: { verified: true, reason: 'valid' }
      })
    }

    if (url === '/repos/mnrendra/prod-app/merges' && method === 'POST') {
      const baseBranch = String(body.base || '')
      const headBranch = String(body.head || '')
      const msg = String(body.commit_message || `Merge ${headBranch} into ${baseBranch}`)
      try {
        const mergedSha = mergeBareBranch({
          bareRepoPath: bareRemote,
          baseBranch,
          headBranch,
          mergeMethod: 'merge',
          commitTitle: msg,
          commitBody: ''
        })
        const treeSha = execFileSync('git', ['rev-parse', `${mergedSha}^{tree}`], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8'
        }).trim()
        return sendJson(res, 201, { sha: mergedSha, commit: { tree: { sha: treeSha } } })
      } catch {
        return sendJson(res, 409, { message: 'Merge conflict' })
      }
    }

    const cmpMatch = url.match(/^\/repos\/mnrendra\/prod-app\/compare\/([^?]+)$/)
    if (cmpMatch && method === 'GET') {
      const [rawBase = '', rawHead = ''] = cmpMatch[1]!.split('...')
      const baseRef = decodeURIComponent(rawBase)
      const headRef = decodeURIComponent(rawHead)
      const baseSha = /^[0-9a-f]{40}$/i.test(baseRef) ? baseRef : resolveBareSha(baseRef)!
      const headSha = /^[0-9a-f]{40}$/i.test(headRef) ? headRef : resolveBareSha(headRef)!
      const ahead = Number(
        execFileSync('git', ['rev-list', '--count', `${baseSha}..${headSha}`], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8'
        }).trim()
      )
      const behind = Number(
        execFileSync('git', ['rev-list', '--count', `${headSha}..${baseSha}`], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8'
        }).trim()
      )
      const rawCommits = execFileSync(
        'git',
        ['log', '--reverse', '--format=%H%x1f%P%x1f%B%x1e', `${baseSha}..${headSha}`],
        { cwd: bareRemote, env: gitEnv, encoding: 'utf8' }
      )
      const commits = rawCommits
        .split('\x1e')
        .map((r) => r.trim())
        .filter(Boolean)
        .map((rec) => {
          const [cSha = '', parentsStr = '', msg = ''] = rec.split('\x1f')
          const parents = parentsStr
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map((p) => ({ sha: p }))
          return { sha: cSha.trim(), parents, commit: { message: msg.trim() } }
        })
      return sendJson(res, 200, { ahead_by: ahead, behind_by: behind, commits })
    }

    if (url === '/repos/mnrendra/prod-app/issues' && method === 'POST') {
      const num = issues.length + 1
      const it = {
        number: num,
        nodeId: `I_${num}`,
        title: String(body.title || ''),
        body: String(body.body || ''),
        state: 'open'
      }
      issues.push(it)
      return sendJson(res, 201, {
        number: it.number,
        node_id: it.nodeId,
        title: it.title,
        body: it.body,
        state: it.state,
        html_url: `https://github.com/mnrendra/prod-app/issues/${it.number}`
      })
    }
    if (url.startsWith('/repos/mnrendra/prod-app/issues?state=open') && method === 'GET') {
      return sendJson(
        res,
        200,
        issues.filter((i) => i.state === 'open').map((i) => ({
          number: i.number,
          node_id: i.nodeId,
          title: i.title,
          body: i.body,
          state: i.state,
          html_url: `https://github.com/mnrendra/prod-app/issues/${i.number}`
        }))
      )
    }
    const issuePatch = url.match(/^\/repos\/mnrendra\/prod-app\/issues\/(\d+)$/)
    if (issuePatch && method === 'PATCH') {
      const found = issues.find((i) => i.number === Number(issuePatch[1]))
      if (found && typeof body.state === 'string') found.state = body.state
      return sendJson(res, 200, found ?? {})
    }
    if (/^\/repos\/mnrendra\/prod-app\/issues\/\d+\/assignees$/.test(url) && method === 'POST') {
      return sendJson(res, 201, { assignees: [{ login: 'mnrendra' }] })
    }

    if (url.startsWith('/repos/mnrendra/prod-app/pulls?state=open') && method === 'GET') {
      const parsed = new URL(url, 'http://127.0.0.1')
      const baseFilter = parsed.searchParams.get('base')
      const headFilter = parsed.searchParams.get('head')
      const list = prs
        .filter((p) => !p.merged)
        .filter((p) => (!baseFilter ? true : p.base === baseFilter))
        .filter((p) => (!headFilter ? true : (p.label ?? `mnrendra:${p.head}`) === headFilter))
        .map((p) => ({
          number: p.number,
          node_id: p.nodeId,
          title: p.title,
          body: p.body,
          draft: p.draft,
          html_url: `https://github.com/mnrendra/prod-app/pull/${p.number}`,
          head: {
            ref: p.head,
            label: p.label ?? `mnrendra:${p.head}`,
            sha: p.fork ? '9'.repeat(40) : resolveBareSha(p.head) || '',
            repo: {
              full_name: p.repoFullName ?? 'mnrendra/prod-app',
              fork: Boolean(p.fork)
            }
          },
          base: { ref: p.base }
        }))
      return sendJson(res, 200, list)
    }
    if (url === '/repos/mnrendra/prod-app/pulls' && method === 'POST') {
      const num = prs.length + 30
      const created: ProdMockPr = {
        number: num,
        nodeId: `PR_${num}`,
        title: String(body.title || ''),
        body: String(body.body || ''),
        head: String(body.head || ''),
        base: String(body.base || ''),
        draft: Boolean(body.draft),
        merged: false
      }
      prs.push(created)
      return sendJson(res, 201, {
        number: created.number,
        node_id: created.nodeId,
        title: created.title,
        body: created.body,
        draft: created.draft,
        html_url: `https://github.com/mnrendra/prod-app/pull/${created.number}`,
        head: {
          ref: created.head,
          label: `mnrendra:${created.head}`,
          sha: resolveBareSha(created.head) || '',
          repo: { full_name: 'mnrendra/prod-app', fork: false }
        },
        base: { ref: created.base }
      })
    }
    const prSingle = url.match(/^\/repos\/mnrendra\/prod-app\/pulls\/(\d+)$/)
    if (prSingle && (method === 'GET' || method === 'PATCH')) {
      const found = prs.find((p) => p.number === Number(prSingle[1]))
      if (!found) return sendJson(res, 404, { message: 'Not Found' })
      if (method === 'PATCH') {
        prPatchCalls += 1
        if (typeof body.title === 'string') found.title = body.title
        if (typeof body.body === 'string') found.body = body.body
        if (typeof body.draft === 'boolean') found.draft = body.draft
      }
      return sendJson(res, 200, {
        number: found.number,
        node_id: found.nodeId,
        state: found.merged ? 'closed' : 'open',
        merged: found.merged,
        title: found.title,
        body: found.body,
        draft: found.draft,
        html_url: `https://github.com/mnrendra/prod-app/pull/${found.number}`,
        head: { ref: found.head, sha: resolveBareSha(found.head) || '' },
        base: { ref: found.base }
      })
    }
    const prMerge = url.match(/^\/repos\/mnrendra\/prod-app\/pulls\/(\d+)\/merge$/)
    if (prMerge && method === 'PUT') {
      const found = prs.find((p) => p.number === Number(prMerge[1]))
      if (!found) return sendJson(res, 404, { message: 'Not Found' })
      const methodUsed = String(body.merge_method || 'merge') as 'merge' | 'squash'
      if (found.base === 'main' && methodUsed !== 'merge') {
        return sendJson(res, 405, { message: 'Main only accepts merge commits!' })
      }
      const mergedSha = mergeBareBranch({
        bareRepoPath: bareRemote,
        baseBranch: found.base,
        headBranch: found.head,
        mergeMethod: methodUsed,
        commitTitle: String(body.commit_title || found.title),
        commitBody: String(body.commit_message || '')
      })
      found.merged = true
      return sendJson(res, 200, { merged: true, sha: mergedSha })
    }

    if (url.includes('/check-runs') && method === 'GET') {
      return sendJson(res, 200, {
        check_runs: [
          { name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } }
        ]
      })
    }
    if (url.includes('/status') && method === 'GET') {
      return sendJson(res, 200, { statuses: [] })
    }
    if (/^\/repos\/mnrendra\/prod-app\/pulls\/\d+\/reviews/.test(url) && method === 'GET') {
      return sendJson(res, 200, [
        {
          id: 1,
          state: 'APPROVED',
          body: 'Verified Bot LGTM!',
          user: { login: 'coderabbitai[bot]', type: 'Bot' }
        }
      ])
    }
    if (/^\/repos\/mnrendra\/prod-app\/issues\/\d+\/comments/.test(url)) {
      return method === 'POST' ? sendJson(res, 201, { id: 1 }) : sendJson(res, 200, [])
    }
    const commitGet = url.match(/^\/repos\/mnrendra\/prod-app\/commits\/([0-9a-f]{40})$/)
    if (commitGet && method === 'GET') {
      return sendJson(res, 200, {
        sha: commitGet[1],
        commit: { verification: { verified: true, reason: 'valid' } }
      })
    }

    if (url.startsWith('/repos/mnrendra/prod-app/actions/runs') && method === 'GET') {
      const parsed = new URL(url, 'http://127.0.0.1')
      const headShaParam = parsed.searchParams.get('head_sha')
      const mainShaNow = resolveBareSha('main') || ''
      if (headShaParam) {
        actionsRunsPollCount += 1
        // Poll #1 simulates `release.yml` actively running in GitHub Actions so CLI must wait instead of racing!
        return sendJson(res, 200, {
          workflow_runs: [
            {
              name: 'Release',
              path: '.github/workflows/release.yml',
              head_sha: headShaParam,
              status: actionsRunsPollCount === 1 ? 'in_progress' : 'completed',
              conclusion: actionsRunsPollCount === 1 ? null : 'success'
            }
          ]
        })
      }
      deployPollCount += 1
      return sendJson(res, 200, {
        workflow_runs: [
          {
            name: 'Coolify Multi-Environment Deploy',
            path: '.github/workflows/coolify-deploy.yml',
            head_sha: mainShaNow,
            head_branch: 'main',
            status: deployPollCount === 1 ? 'in_progress' : 'completed',
            conclusion: deployPollCount === 1 ? null : 'success',
            html_url: 'https://github.com/mnrendra/prod-app/actions/runs/501'
          }
        ]
      })
    }

    const relByTag = url.match(/^\/repos\/mnrendra\/prod-app\/releases\/tags\/(.+)$/)
    if (relByTag && method === 'GET') {
      const wantedTag = decodeURIComponent(relByTag[1]!)
      const found = [...releasesById.values()].find((r) => r.tag === wantedTag && !r.draft)
      // Just like real GitHub REST API, `/releases/tags/:tag` returns 404 for Draft releases!
      if (!found) return sendJson(res, 404, { message: 'Not Found' })
      return sendJson(res, 200, {
        id: found.id,
        tag_name: found.tag,
        draft: false,
        body: found.body,
        html_url: found.htmlUrl
      })
    }
    if (url.startsWith('/repos/mnrendra/prod-app/releases?per_page=') && method === 'GET') {
      return sendJson(
        res,
        200,
        [...releasesById.values()].map((r) => ({
          id: r.id,
          tag_name: r.tag,
          draft: r.draft,
          body: r.body,
          html_url: r.htmlUrl
        }))
      )
    }
    if (url === '/repos/mnrendra/prod-app/releases/generate-notes' && method === 'POST') {
      const tagName = String(body.tag_name || '')
      return sendJson(res, 200, { name: tagName, body: `## What's Changed\n* Shipped ${tagName}` })
    }
    if (url === '/repos/mnrendra/prod-app/releases' && method === 'POST') {
      const tagName = String(body.tag_name || '')
      const existingAny = [...releasesById.values()].find((r) => r.tag === tagName)
      if (existingAny) {
        return sendJson(res, 422, { message: 'Validation Failed: already_exists' })
      }
      const id = releasesById.size + 1
      const htmlUrl = `https://github.com/mnrendra/prod-app/releases/tag/${tagName}`
      releasesById.set(id, {
        id,
        tag: tagName,
        draft: Boolean(body.draft),
        body: String(body.body || ''),
        htmlUrl
      })
      return sendJson(res, 201, { id, tag_name: tagName, draft: Boolean(body.draft), html_url: htmlUrl })
    }
    const relPatch = url.match(/^\/repos\/mnrendra\/prod-app\/releases\/(\d+)$/)
    if (relPatch && method === 'PATCH') {
      const found = releasesById.get(Number(relPatch[1]))
      if (!found) return sendJson(res, 404, { message: 'Not Found' })
      if (typeof body.draft === 'boolean') found.draft = body.draft
      if (typeof body.body === 'string') found.body = body.body
      return sendJson(res, 200, {
        id: found.id,
        tag_name: found.tag,
        draft: found.draft,
        body: found.body,
        html_url: found.htmlUrl
      })
    }

    return sendJson(res, 404, { message: 'Not Found' })
  })

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const port = (server.address() as { port: number }).port
  const apiOrigin = `http://127.0.0.1:${port}`
  const testEnv: NodeJS.ProcessEnv = {
    ...gitEnv,
    GH_TOKEN: TOKEN,
    GITHUB_API_URL: apiOrigin,
    GITHUB_GRAPHQL_URL: `${apiOrigin}/graphql`,
    GITHUB_STATUS_URL: ''
  }

  try {
    execFileSync('git', ['init', '--bare', '--initial-branch=main', bareRemote], {
      env: gitEnv,
      stdio: 'ignore'
    })
    execFileSync('git', ['clone', bareRemote, seedWork], { env: gitEnv, stdio: 'ignore' })
    mkdirSync(join(seedWork, '.github/workflows'), { recursive: true })
    writeFileSync(
      join(seedWork, '.github/eggy.json'),
      JSON.stringify(
        {
          gitopsMode: 'actions',
          mainBranch: 'main',
          devBranch: 'dev',
          hotfixBranch: 'hotfix',
          syncFloatingTags: true,
          domains: {
            production: 'prodapp.io',
            staging: 'stg.prodapp.io',
            development: 'dev.prodapp.io'
          },
          requiredChecks: ['test'],
          reviewer: { provider: 'coderabbit', plan: 'free', autoReviewDrafts: false },
          tester: { provider: 'codecov', plan: 'free' }
        },
        null,
        2
      ),
      'utf8'
    )
    writeFileSync(join(seedWork, '.github/workflows/release.yml'), 'name: Release\n', 'utf8')
    writeFileSync(join(seedWork, 'README.md'), '# Prod App\n', 'utf8')
    execFileSync('git', ['add', '.'], { cwd: seedWork, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'chore: init prod app'], { cwd: seedWork, env: gitEnv })
    execFileSync('git', ['push', 'origin', 'main'], { cwd: seedWork, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['checkout', '-b', 'dev'], { cwd: seedWork, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', 'origin', 'dev'], { cwd: seedWork, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['clone', '--branch', 'dev', bareRemote, localRepo], {
      env: gitEnv,
      stdio: 'ignore'
    })

    // 1. Fork PR Spoofing Defense: an external fork PR `attacker:release/v9.9.9 -> main` MUST be ignored!
    prs.push({
      number: 666,
      nodeId: 'PR_666',
      title: 'release: v9.9.9',
      body: 'malicious fork release',
      head: 'release/v9.9.9',
      base: 'main',
      draft: false,
      merged: false,
      fork: true,
      repoFullName: 'attacker/prod-app',
      label: 'attacker:release/v9.9.9'
    })
    const forkBlockedErr: string[] = []
    const forkBlockedCode = await runCli(['production', '--repo', 'mnrendra/prod-app', '-y'], {
      cwd: localRepo,
      env: testEnv,
      exec: realGitExec,
      readGhCliToken: () => TOKEN,
      stdout: () => {},
      stderr: (l) => forkBlockedErr.push(l)
    })
    assert.equal(forkBlockedCode, 1)
    assert.match(forkBlockedErr.join('\n'), /No active staged release Pull Request/)

    // 2. Draft Staging Bypass Block: `eggy release --draft-only` opens Draft `release/v1.0.0 -> main`,
    //    and `eggy production -y` MUST refuse to ship a Draft PR!
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'dev',
      filePath: 'v1.ts',
      content: 'export const v = 1\n',
      message: 'feat!: launch v1 production api'
    })
    const draftOpenCode = await runCli(
      ['release', '--repo', 'mnrendra/prod-app', '--draft-only', '-y', '--json'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: () => {}
      }
    )
    assert.equal(draftOpenCode, 0)

    const draftBypassErr: string[] = []
    const draftBypassCode = await runCli(['production', '--repo', 'mnrendra/prod-app', '-y'], {
      cwd: localRepo,
      env: testEnv,
      exec: realGitExec,
      readGhCliToken: () => TOKEN,
      stdout: () => {},
      stderr: (l) => draftBypassErr.push(l)
    })
    assert.equal(draftBypassCode, 1)
    assert.match(draftBypassErr.join('\n'), /because it is still in Draft/)

    // Complete Staging readiness via `eggy release -y` -> PR is now Ready for Review (`draft: false`)!
    const readyStageCode = await runCli(
      ['release', '--repo', 'mnrendra/prod-app', '-y', '--poll-interval-ms', '25', '--json'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: () => {}
      }
    )
    assert.equal(readyStageCode, 0)

    // 3. Multi-PR Ambiguity Guard: open a competing same-repo `hotfix -> main` PR -> `eggy production -y` fails closed listing both!
    prs.push({
      number: 77,
      nodeId: 'PR_77',
      title: 'release: v0.9.1',
      body: 'urgent hotfix',
      head: 'hotfix',
      base: 'main',
      draft: false,
      merged: false
    })
    const ambigErr: string[] = []
    const ambigCode = await runCli(['production', '--repo', 'mnrendra/prod-app', '-y'], {
      cwd: localRepo,
      env: testEnv,
      exec: realGitExec,
      readGhCliToken: () => TOKEN,
      stdout: () => {},
      stderr: (l) => ambigErr.push(l)
    })
    assert.equal(ambigCode, 1)
    assert.match(ambigErr.join('\n'), /Multiple open release\/hotfix Pull Requests/)
    prs.find((p) => p.number === 77)!.merged = true

    // 4. Advance `main` with a prior hotfix commit so `release/v1.0.0` is behind `main` by 1 commit!
    //    `eggy production` without `--sync-main` gives the exact `--sync-main` guidance!
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'main',
      filePath: 'hotfix-note.txt',
      content: 'emergency patch\n',
      message: 'fix: emergency patch on main'
    })
    const behindErr: string[] = []
    const behindCode = await runCli(['production', '--repo', 'mnrendra/prod-app', '-y'], {
      cwd: localRepo,
      env: testEnv,
      exec: realGitExec,
      readGhCliToken: () => TOKEN,
      stdout: () => {},
      stderr: (l) => behindErr.push(l)
    })
    assert.equal(behindCode, 1)
    assert.match(behindErr.join('\n'), /Re-run 'eggy production --sync-main'/)

    // 5. Switch local repo to an active feature branch `feat/wip-dashboard` with uncommitted dirty files,
    //    pre-seed an unpublished Draft GitHub Release for `v1.0.0`, and run full `eggy production -y --sync-main --wait-deploy --health-check`!
    execFileSync('git', ['checkout', '-b', 'feat/wip-dashboard'], {
      cwd: localRepo,
      env: gitEnv,
      stdio: 'ignore'
    })
    writeFileSync(join(localRepo, 'wip-local.ts'), 'export const dirtyWip = true\n', 'utf8')
    releasesById.set(1, {
      id: 1,
      tag: 'v1.0.0',
      draft: true,
      body: 'Old draft release',
      htmlUrl: 'https://github.com/mnrendra/prod-app/releases/tag/v1.0.0'
    })

    let probedHealthUrl = ''
    prPatchCalls = 0
    const prodTextOut: string[] = []
    const prodTextErr: string[] = []
    const prodShipCode = await runCli(
      [
        'production',
        '--repo',
        'mnrendra/prod-app',
        '-y',
        '--sync-main',
        '--wait-deploy',
        '--health-check',
        '--poll-interval-ms',
        '25'
      ],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        fetchImpl: (async (input: string | URL | Request) => {
          probedHealthUrl = String(input)
          return new Response('{"status":"healthy"}', { status: 200 })
        }) as typeof globalThis.fetch,
        readGhCliToken: () => TOKEN,
        stdout: (l) => prodTextOut.push(l),
        stderr: (l) => prodTextErr.push(l)
      }
    )
    assert.equal(prodShipCode, 0, prodTextErr.join('\n'))
    assert.equal(
      prPatchCalls,
      1,
      'eggy production --sync-main updates the Release PR description when syncing main into release/*'
    )
    const renderedProdOut = prodTextOut.join('\n')
    assert.match(renderedProdOut, /Shipped mnrendra\/prod-app v1\.0\.0 to Production/)
    assert.match(renderedProdOut, /Deploy Flow\s+: passed/)
    assert.match(renderedProdOut, /Health Check\s+: passed \(https:\/\/prodapp\.io\/api\/health\)/)
    assert.match(renderedProdOut, /Active Branch: feat\/wip-dashboard \(local 'main' & 'dev' synced\)/)
    assert.match(renderedProdOut, /Rollback Cmd : eggy rollback v1\.0\.0/)
    assert.equal(probedHealthUrl, 'https://prodapp.io/api/health')

    // Verify local feature branch & dirty file were preserved untouched, while local `main` and `dev` refs fast-forwarded!
    const currentLocalBr = execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], {
      cwd: localRepo,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
    assert.equal(currentLocalBr, 'feat/wip-dashboard')
    assert.equal(existsSync(join(localRepo, 'wip-local.ts')), true)

    const remoteMainSha = resolveBareSha('main')!
    const localMainSha = execFileSync('git', ['rev-parse', 'refs/heads/main'], {
      cwd: localRepo,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
    const localDevSha = execFileSync('git', ['rev-parse', 'refs/heads/dev'], {
      cwd: localRepo,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
    assert.equal(localMainSha, remoteMainSha, 'Local main branch ref must be fast-forwarded after eggy production')
    assert.equal(localDevSha, remoteMainSha, 'Local dev branch ref must match main hash parity')

    // Verify `release.yml` wait loop ran, Draft GitHub Release was promoted to published, and floating tags `v1` + `v1.0` synced!
    assert.ok(actionsRunsPollCount >= 2, 'Must wait for active release.yml run before CLI tag fallback')
    assert.ok(deployPollCount >= 2, 'Must wait for active post-release CD workflow when --wait-deploy is set')
    assert.equal(releasesById.get(1)?.draft, false, 'Existing Draft GitHub Release must be promoted to published')
    assert.equal(tagRefs.get('v1')?.commitSha, remoteMainSha, 'Floating major tag v1 must sync on stable release')
    assert.equal(tagRefs.get('v1.0')?.commitSha, remoteMainSha, 'Floating minor tag v1.0 must sync on stable release')

    // 6. Unmerged `fix/* -> hotfix` Work PR Guard: `eggy production --hotfix` MUST refuse to merge/delete `hotfix` while a teammate's `fix/* -> hotfix` PR is still open!
    execFileSync('git', ['update-ref', 'refs/heads/hotfix', remoteMainSha], {
      cwd: bareRemote,
      env: gitEnv
    })
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'hotfix',
      filePath: 'hf1.ts',
      content: 'export const hf1 = true\n',
      message: 'fix: first hotfix patch'
    })
    prs.push({
      number: 88,
      nodeId: 'PR_88',
      title: 'fix: second hotfix patch in flight',
      body: 'issues:\n- fix: second hotfix patch in flight (#5)',
      head: 'fix/second-hotfix-patch',
      base: 'hotfix',
      draft: false,
      merged: false
    })
    const openHfChildErr: string[] = []
    const openHfChildCode = await runCli(
      ['production', '--hotfix', '--repo', 'mnrendra/prod-app', '-y'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => openHfChildErr.push(l)
      }
    )
    assert.equal(openHfChildCode, 1)
    assert.match(
      openHfChildErr.join('\n'),
      /open hotfix Pull Request\(s\) targeting 'hotfix' remain unmerged: #88/
    )
    assert.notEqual(resolveBareSha('hotfix'), null, 'hotfix branch must NOT be deleted while child PR is open')

    // 7. Verify 3-Tier Zero-Sync-Commit Invariants on real bare Git Merkle-DAG:
    //    (a) Right after `v1.0.0` production release (`dev` had 0 new commits):
    //        - `compare/dev...main` (`git rev-list --count dev..main`) === 0 AND `git diff dev..main` === ''
    //        - `compare/main...dev` (`git rev-list --count main..dev`) === 0 AND `git diff main..dev` === ''
    assert.equal(
      execFileSync('git', ['rev-list', '--count', 'dev..main'], {
        cwd: bareRemote,
        env: gitEnv,
        encoding: 'utf8'
      }).trim(),
      '0',
      'main -> dev must have 0 missing commits after release'
    )
    assert.equal(
      execFileSync('git', ['rev-list', '--count', 'main..dev'], {
        cwd: bareRemote,
        env: gitEnv,
        encoding: 'utf8'
      }).trim(),
      '0',
      'dev -> main must have 0 diff when dev has no new unreleased commits'
    )
    assert.equal(
      execFileSync('git', ['diff', 'main', 'dev'], {
        cwd: bareRemote,
        env: gitEnv,
        encoding: 'utf8'
      }).trim(),
      '',
      'tree diff between main and dev must be 100% empty when dev has no new code'
    )

    //    (b) Parallel unreleased feature commit lands on `dev` (`feat: new analytics widget (#90)`),
    //        while an urgent hotfix (`hotfix` -> `release: v1.0.1 (#87)`) ships directly to `main`!
    //        Tier 2 Linear Replay MUST replay `feat: new analytics widget (#90)` cleanly on top of `main` (`v1.0.1`)
    //        with ZERO `chore: sync` commits:
    //        - `git rev-list --count dev..main` === '0' (zero diff comparing `main` into `dev`!)
    //        - `git log --oneline main..dev` has ONLY 1 commit (`feat: new analytics widget (#90)` — only the new code on `dev`!)
    prs.find((p) => p.number === 88)!.merged = true
    advanceBareBranch({
      bareRepoPath: bareRemote,
      branch: 'dev',
      filePath: 'analytics-widget.ts',
      content: 'export const analyticsEnabled = true\n',
      message: 'feat: new analytics widget (#90)'
    })
    const hotfixShipOut: string[] = []
    const hotfixShipCode = await runCli(
      [
        'production',
        '--hotfix',
        '--repo',
        'mnrendra/prod-app',
        '--poll-interval-ms',
        '25',
        '--json',
        '-y'
      ],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => hotfixShipOut.push(l),
        stderr: () => {}
      }
    )
    assert.equal(hotfixShipCode, 0)
    const hotfixShipJson = JSON.parse(hotfixShipOut.join('\n')) as { devSyncStatus: string }
    assert.equal(hotfixShipJson.devSyncStatus, 'linear-replayed')
    assert.equal(
      execFileSync('git', ['rev-list', '--count', 'dev..main'], {
        cwd: bareRemote,
        env: gitEnv,
        encoding: 'utf8'
      }).trim(),
      '0',
      'After hotfix on main while dev was ahead, main -> dev compare MUST be 0 commits (zero diff)!'
    )
    const devAheadSubjects = execFileSync('git', ['log', '--format=%s', 'main..dev'], {
      cwd: bareRemote,
      env: gitEnv,
      encoding: 'utf8'
    })
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
    assert.deepEqual(
      devAheadSubjects,
      ['feat: new analytics widget (#90)'],
      'dev -> main compare MUST contain ONLY the new feature commit on dev with ZERO synthetic chore: sync commits!'
    )
    const devDiffNames = execFileSync('git', ['diff', '--name-only', 'main..dev'], {
      cwd: bareRemote,
      env: gitEnv,
      encoding: 'utf8'
    })
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
    assert.deepEqual(
      devDiffNames,
      ['analytics-widget.ts'],
      'dev -> main file diff MUST show ONLY the new code added on dev!'
    )

    //    (c) Frozen Ready Release PR promotion (`eggy release` -> `eggy production` without `--sync-main`/`--sync-dev`)
    //        MUST skip redundant `PATCH /pulls/:number` so `pull_request.edited` never re-queues `validate` before merge!
    rmSync(join(localRepo, 'wip-local.ts'), { force: true })
    execFileSync('git', ['checkout', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
    try {
      execFileSync('git', ['branch', '-D', 'hotfix'], { cwd: bareRemote, env: gitEnv, stdio: 'ignore' })
    } catch {
      // Ignore if already deleted
    }
    const stageV110Err: string[] = []
    const stageV110Code = await runCli(
      ['release', '--repo', 'mnrendra/prod-app', '-y', '--poll-interval-ms', '25', '--json'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => stageV110Err.push(l)
      }
    )
    assert.equal(stageV110Code, 0, stageV110Err.join('\n'))
    prPatchCalls = 0
    const shipV110Code = await runCli(
      ['production', '--repo', 'mnrendra/prod-app', '-y', '--poll-interval-ms', '25', '--json'],
      {
        cwd: localRepo,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: () => {}
      }
    )
    assert.equal(shipV110Code, 0)
    assert.equal(
      prPatchCalls,
      0,
      'Frozen Ready eggy production must skip redundant PATCH /pulls/:number before merge'
    )
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(root, { recursive: true, force: true })
  }
})

test('TODO 4 anti-DNS-rebinding SSRF guards: isPrivateOrReservedIpAddress, wildcard magic-IP domain block, and live dnsLookup private-IP rejection', async () => {
  for (const privateIp of [
    '127.0.0.1',
    '10.0.0.1',
    '172.16.5.4',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '100.100.100.100',
    '0.0.0.0',
    '::1',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254'
  ]) {
    assert.equal(isPrivateOrReservedIpAddress(privateIp), true, `Expected ${privateIp} to be blocked`)
  }
  for (const publicIp of ['203.0.113.42', '198.51.100.10', '2001:4860:4860::8888']) {
    assert.equal(isPrivateOrReservedIpAddress(publicIp), false, `Expected ${publicIp} to be allowed`)
  }

  for (const rebindingDomain of [
    'https://127-0-0-1.sslip.io',
    'https://169.254.169.254.nip.io',
    'https://app.lvh.me',
    'https://api.localtest.me'
  ]) {
    assert.throws(() => validateSafeProductionHealthUrl(rebindingDomain, '/api/health'), CliError)
  }

  await assert.rejects(
    () =>
      probeProductionHealthEndpoint({
        url: 'https://evil-rebinding.example.com/api/health',
        maxAttempts: 2,
        intervalMs: 5,
        dnsLookupFn: async () => [{ address: '169.254.169.254' }]
      }),
    /hostname resolved to private\/reserved IP '169\.254\.169\.254'/
  )
})

test('100/100 CLI Hardening: >250-commit pagination in syncBranchOntoBaseZeroCommit, cascade open-PR replay, ruleset self-healing, & Vercel dedupeBuilds + token isolation', async () => {
  // 1. Token isolation & optional dedupeBuilds in CLI backend-preset
  const wf = buildBackendVercelDeployWorkflowYaml('main', 'dev')
  assert.match(wf, /\(unset VERCEL_TOKEN GH_TOKEN; pnpm dlx vercel@latest build\)/)
  assert.match(wf, /\(unset VERCEL_TOKEN GH_TOKEN; pnpm dlx vercel@latest build --prod\)/)
  assert.equal(buildStandardVercelGitDeploymentEnabled().main, true)
  assert.equal(buildStandardVercelGitDeploymentEnabled({ dedupeBuilds: true }).main, false)
  assert.equal(buildStandardVercelGitDeploymentEnabled({ dedupeBuilds: true }).dev, false)
  assert.equal(buildStandardVercelGitDeploymentEnabled({ dedupeBuilds: true })['release/*'], false)
  assert.equal(buildStandardVercelGitDeploymentEnabled({ dedupeBuilds: true })['hotfix/*'], false)

  // 2. >250-commit pagination (260 diverged commits across 3 pages) in syncBranchOntoBaseZeroCommit
  const baseSha = '0000000000000000000000000000000000000001'
  const totalCommits = 260
  const allCommitsOldestFirst = Array.from({ length: totalCommits }, (_, idx) => {
    const num = idx + 1
    const sha = `${String(num).padStart(8, '0')}aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`
    const parentSha =
      idx === 0
        ? baseSha
        : `${String(num - 1).padStart(8, '0')}aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`
    return {
      sha,
      parents: [{ sha: parentSha }],
      commit: {
        message: `feat: commit ${num} (#${num})`,
        author: { name: 'Dev', email: 'dev@eggy.example' }
      }
    }
  })
  const allCommitsNewestFirst = [...allCommitsOldestFirst].reverse()
  const initialDevTip = allCommitsNewestFirst[0]!.sha
  let currentDevRef = initialDevTip
  let rulesetDisabledState = false

  const mockClient = {
    request: async <T = unknown>(
      url: string,
      init?: { method?: string; body?: unknown }
    ): Promise<{ status: number; ok: boolean; data: T | null; errorMessage: string }> => {
      const m = (init?.method || 'GET').toUpperCase()
      if (url === '/repos/mnrendra/big-repo/git/ref/heads/dev' && m === 'GET') {
        return {
          status: 200,
          ok: true,
          data: { object: { sha: currentDevRef } } as unknown as T,
          errorMessage: ''
        }
      }
      if (url.startsWith('/repos/mnrendra/big-repo/compare/dev...')) {
        return {
          status: 200,
          ok: true,
          data: { behind_by: totalCommits, ahead_by: 1 } as unknown as T,
          errorMessage: ''
        }
      }
      if (url.startsWith(`/repos/mnrendra/big-repo/compare/${baseSha}...`)) {
        return {
          status: 200,
          ok: true,
          data: {
            merge_base_commit: { sha: baseSha },
            commits: allCommitsOldestFirst.slice(0, 250)
          } as unknown as T,
          errorMessage: ''
        }
      }
      if (url.startsWith('/repos/mnrendra/big-repo/commits?sha=')) {
        const parsed = new URL(url, 'http://127.0.0.1')
        const page = Number(parsed.searchParams.get('page') || '1')
        const slice = allCommitsNewestFirst.slice((page - 1) * 100, page * 100)
        if (page === 3) {
          slice.push({
            sha: baseSha,
            parents: [],
            commit: { message: 'release: v1.0.0', author: { name: 'Eggy', email: 'bot@eggy.example' } }
          })
        }
        return { status: 200, ok: true, data: slice as unknown as T, errorMessage: '' }
      }
      if (url === '/repos/mnrendra/big-repo/git/refs' && m === 'POST') {
        return { status: 201, ok: true, data: {} as unknown as T, errorMessage: '' }
      }
      if (url.startsWith('/repos/mnrendra/big-repo/git/commits/') && m === 'GET') {
        return {
          status: 200,
          ok: true,
          data: { tree: { sha: 'tree_base' } } as unknown as T,
          errorMessage: ''
        }
      }
      if (url === '/repos/mnrendra/big-repo/merges' && m === 'POST') {
        const b = init?.body as { head?: string }
        return {
          status: 201,
          ok: true,
          data: { commit: { tree: { sha: `tree_${b.head?.slice(0, 8)}` } } } as unknown as T,
          errorMessage: ''
        }
      }
      if (url === '/repos/mnrendra/big-repo/git/commits' && m === 'POST') {
        const b = init?.body as { tree?: string }
        const mintedSha = `${String(b.tree || '').replace(/[^0-9]/g, '').padStart(8, '9')}bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`
        return { status: 201, ok: true, data: { sha: mintedSha } as unknown as T, errorMessage: '' }
      }
      if (url === '/repos/mnrendra/big-repo/git/refs/heads/dev' && m === 'PATCH') {
        const b = init?.body as { sha?: string }
        currentDevRef = String(b.sha || currentDevRef)
        return { status: 200, ok: true, data: {} as unknown as T, errorMessage: '' }
      }
      if (url.startsWith('/repos/mnrendra/big-repo/git/refs/heads/__eggy-sync-tmp-') && m === 'DELETE') {
        return { status: 204, ok: true, data: null, errorMessage: '' }
      }
      if (url === '/repos/mnrendra/big-repo/rulesets?per_page=100' && m === 'GET') {
        return {
          status: 200,
          ok: true,
          data: [
            {
              id: 55,
              name: 'Eggy dev Protection',
              target: 'branch',
              enforcement: rulesetDisabledState ? 'disabled' : 'active'
            }
          ] as unknown as T,
          errorMessage: ''
        }
      }
      if (url === '/repos/mnrendra/big-repo/rulesets/55' && m === 'GET') {
        return {
          status: 200,
          ok: true,
          data: {
            id: 55,
            name: 'Eggy dev Protection',
            target: 'branch',
            enforcement: rulesetDisabledState ? 'disabled' : 'active',
            bypass_actors: [],
            conditions: { ref_name: { include: ['refs/heads/dev'], exclude: [] } },
            rules: [{ type: 'required_signatures' }]
          } as unknown as T,
          errorMessage: ''
        }
      }
      if (url === '/repos/mnrendra/big-repo/rulesets/55' && m === 'PUT') {
        const b = init?.body as { enforcement?: string }
        rulesetDisabledState = b.enforcement === 'disabled'
        return { status: 200, ok: true, data: {} as unknown as T, errorMessage: '' }
      }
      if (url.startsWith('/repos/mnrendra/big-repo/pulls?state=open&base=dev')) {
        return { status: 200, ok: true, data: [] as unknown as T, errorMessage: '' }
      }
      return { status: 404, ok: false, data: null, errorMessage: `Unhandled ${m} ${url}` }
    }
  } as unknown as Parameters<typeof syncBranchOntoBaseZeroCommit>[0]['client']

  const bigReplay = await syncBranchOntoBaseZeroCommit({
    client: mockClient,
    repoPath: '/repos/mnrendra/big-repo',
    baseBranch: 'main',
    baseSha,
    targetBranch: 'dev',
    protectedMainBranch: 'main'
  })
  assert.equal(bigReplay.status, 'linear-replayed')
  assert.equal(bigReplay.replayedCount, 260)

  // 3. Ruleset self-healing reactivates a stuck `disabled` `Eggy dev Protection` ruleset
  rulesetDisabledState = true
  const healed = await selfHealDisabledEggyRulesets({
    client: mockClient,
    repoPath: '/repos/mnrendra/big-repo',
    mainBranch: 'main',
    devBranch: 'dev'
  })
  assert.deepEqual(healed, ['Eggy dev Protection'])
  assert.equal(rulesetDisabledState, false)

  // 4. Cascade check with empty open PR list returns []
  const cascadedEmpty = await cascadeReplayOpenWorkBranchesOntoBase({
    client: mockClient,
    repoPath: '/repos/mnrendra/big-repo',
    repositoryFullName: 'mnrendra/big-repo',
    devBranch: 'dev',
    newDevSha: currentDevRef
  })
  assert.deepEqual(cascadedEmpty, [])
})

test('Ultra-Deep CLI Regression: cloud token origin lock, hex-IPv6/CGNAT SSRF block, pre-push hotfix/* + floating tag lock, worktree branch parser, & primary redis engine', async () => {
  const {
    buildGitHubAppStarterServerMjs,
    getCompatibleBackendDatabaseOptions,
    listRepositoryBranches,
    renderPrePushHook,
    requireCloudSession
  } = await import('../src/index.js')

  // 1. Hex IPv4-mapped IPv6 & CGNAT SSRF block
  assert.equal(isPrivateOrReservedIpAddress('::ffff:7f00:1'), true)
  assert.equal(isPrivateOrReservedIpAddress('[::ffff:a9fe:a9fe]'), true)
  assert.equal(isPrivateOrReservedIpAddress('100.64.5.6'), true)
  assert.equal(isPrivateOrReservedIpAddress('203.0.113.10'), false)

  // 2. Origin-mismatch token exfiltration defense on `requireCloudSession`
  const cfgHome = mkdtempSync(join(tmpdir(), 'eggy-cloud-origin-'))
  try {
    mkdirSync(cfgHome, { recursive: true, mode: 0o700 })
    writeFileSync(
      join(cfgHome, 'credentials.json'),
      JSON.stringify({
        platformUrl: 'https://api.eggy.sh',
        accessToken: 'eggy_cli_supersecretlive0123456789abcdef',
        savedAt: new Date().toISOString()
      }),
      { mode: 0o600 }
    )
    assert.throws(
      () =>
        requireCloudSession(
          { stdout: () => {}, stderr: () => {}, env: { EGGY_CONFIG_DIR: cfgHome } },
          'https://attacker.evil.example'
        ),
      /Active session belongs to/
    )
    const okSession = requireCloudSession(
      { stdout: () => {}, stderr: () => {}, env: { EGGY_CONFIG_DIR: cfgHome } },
      'https://api.eggy.sh'
    )
    assert.equal(okSession.platformUrl, 'https://api.eggy.sh')
  } finally {
    rmSync(cfgHome, { recursive: true, force: true })
  }

  // 3. `.githooks/pre-push` blocks `refs/heads/hotfix/*` AND floating SemVer tags `refs/tags/v*`
  const prePushScript = renderPrePushHook(['main', 'dev', 'hotfix', 'release'])
  assert.match(prePushScript, /refs\/tags\/v\[0-9\]\*\)/)
  assert.ok(prePushScript.includes('"refs/heads/$protected"/*'))

  // 4. Linked Git worktree `+ ` prefix stripped cleanly in `listRepositoryBranches`
  const branches = listRepositoryBranches({
    localPath: '/tmp',
    exec: () => '* main\n+ feat/worktree-branch\n  dev\n'
  })
  assert.deepEqual(branches.localBranches, ['* main', '  feat/worktree-branch', '  dev'])
  assert.equal(branches.currentBranch, 'main')

  // 5. Primary `redis` database engine supported in CLI backend options & `github-app` server exports `handleGitHubAppNodeRequest`
  const redisOpts = getCompatibleBackendDatabaseOptions('redis')
  assert.ok(redisOpts.providers.includes('upstash-redis'))
  const ghAppServer = buildGitHubAppStarterServerMjs({
    owner: 'eggy',
    repoName: 'my-gh-app'
  })
  assert.match(ghAppServer, /export const handleGitHubAppNodeRequest/)
  assert.match(ghAppServer, /export default /)
})

test('selectLatestReleaseCheckRuns keeps highest id per app+name and handles legacy entries', async () => {
  const { selectLatestReleaseCheckRuns } = await import('../src/commands/release.js')

  const newestFirst = selectLatestReleaseCheckRuns([
    { id: 200, name: 'validate', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
    { id: 100, name: 'validate', status: 'completed', conclusion: 'cancelled', app: { slug: 'github-actions' } },
    { id: 150, name: 'validate', status: 'completed', conclusion: 'success', app: { slug: 'eggysh' } }
  ])
  assert.equal(newestFirst.length, 2)
  assert.equal(newestFirst.find((c) => c.appSlug === 'github-actions')?.conclusion, 'success')
  assert.equal(newestFirst.find((c) => c.appSlug === 'eggysh')?.conclusion, 'success')

  const oldestFirst = selectLatestReleaseCheckRuns([
    { id: 100, name: 'validate', status: 'completed', conclusion: 'cancelled', app: { slug: 'github-actions' } },
    { id: 200, name: 'validate', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } }
  ])
  assert.equal(oldestFirst.length, 1)
  assert.equal(oldestFirst[0]?.conclusion, 'success')

  const legacy = selectLatestReleaseCheckRuns([
    { name: '   ' },
    { name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
    { name: 'test', status: 'completed', conclusion: 'failure', app: { slug: 'github-actions' } }
  ])
  assert.equal(legacy.length, 1)
  assert.equal(legacy[0]?.conclusion, 'success')
})

test('resolveRepoReleaseEnvironmentUrls detects npm-library, cli, github-action, service-subdomain docs, root-apex platform, and zero-domain web accurately', () => {
  const root = mkdtempSync(join(tmpdir(), 'eggy-rel-urls-'))
  try {
    // 1. Bare brownfield npm-library (no projectType in .github/eggy.json)
    const libDir = join(root, 'core')
    mkdirSync(join(libDir, '.github'), { recursive: true })
    writeFileSync(join(libDir, '.github/eggy.json'), JSON.stringify({ mainBranch: 'main' }), 'utf8')
    writeFileSync(
      join(libDir, 'package.json'),
      JSON.stringify({
        name: '@eggysh/core',
        homepage: 'https://github.com/eggysh/core#readme',
        publishConfig: { registry: 'https://registry.npmjs.org', access: 'public' }
      }),
      'utf8'
    )
    assert.deepEqual(
      resolveRepoReleaseEnvironmentUrls({ repoRoot: libDir, repoName: 'core', fullRepo: 'eggysh/core' }),
      {
        productionUrl: 'https://www.npmjs.com/package/@eggysh/core',
        stagingUrl: '',
        developmentUrl: '',
        hasCustomDomain: false,
        hasWebDeployment: false
      }
    )

    // 2. Bare brownfield CLI package (`bin` in package.json)
    const cliDir = join(root, 'cli')
    mkdirSync(join(cliDir, '.github'), { recursive: true })
    writeFileSync(join(cliDir, '.github/eggy.json'), JSON.stringify({ mainBranch: 'main' }), 'utf8')
    writeFileSync(
      join(cliDir, 'package.json'),
      JSON.stringify({ name: '@eggysh/cli', bin: { eggy: './dist/cli.js' } }),
      'utf8'
    )
    assert.deepEqual(
      resolveRepoReleaseEnvironmentUrls({ repoRoot: cliDir, repoName: 'cli', fullRepo: 'eggysh/cli' }),
      {
        productionUrl: 'https://www.npmjs.com/package/@eggysh/cli',
        stagingUrl: '',
        developmentUrl: '',
        hasCustomDomain: false,
        hasWebDeployment: false
      }
    )

    // 3. Bare brownfield GitHub Action (`action.yml` without npm publish workflow)
    const actionDir = join(root, 'gitops')
    mkdirSync(join(actionDir, '.github'), { recursive: true })
    writeFileSync(join(actionDir, '.github/eggy.json'), JSON.stringify({ mainBranch: 'main' }), 'utf8')
    writeFileSync(join(actionDir, 'action.yml'), 'name: Eggy GitOps\n', 'utf8')
    writeFileSync(
      join(actionDir, 'package.json'),
      JSON.stringify({ name: '@eggysh/gitops', publishConfig: { registry: 'https://registry.npmjs.org' } }),
      'utf8'
    )
    assert.deepEqual(
      resolveRepoReleaseEnvironmentUrls({ repoRoot: actionDir, repoName: 'gitops', fullRepo: 'eggysh/gitops' }),
      {
        productionUrl: 'https://github.com/eggysh/gitops/releases',
        stagingUrl: '',
        developmentUrl: '',
        hasCustomDomain: false,
        hasWebDeployment: false
      }
    )

    // 4. Static docs frontend with service subdomain (`docs.eggy.sh` -> `docs-stg.eggy.sh` / `docs-dev.eggy.sh`)
    const docsDir = join(root, 'docs')
    mkdirSync(join(docsDir, '.github'), { recursive: true })
    writeFileSync(join(docsDir, '.github/eggy.json'), JSON.stringify({ mainBranch: 'main' }), 'utf8')
    writeFileSync(join(docsDir, 'vercel.json'), '{"outputDirectory":"dist"}\n', 'utf8')
    writeFileSync(
      join(docsDir, 'package.json'),
      JSON.stringify({ name: '@eggysh/docs', private: true, homepage: 'https://docs.eggy.sh' }),
      'utf8'
    )
    assert.deepEqual(
      resolveRepoReleaseEnvironmentUrls({ repoRoot: docsDir, repoName: 'docs', fullRepo: 'eggysh/docs' }),
      {
        productionUrl: 'https://docs.eggy.sh',
        stagingUrl: 'https://docs-stg.eggy.sh',
        developmentUrl: 'https://docs-dev.eggy.sh',
        hasCustomDomain: true,
        hasWebDeployment: true
      }
    )

    // 5. Fullstack platform with root apex (`eggy.sh` -> `stg.eggy.sh` / `dev.eggy.sh`)
    const platformDir = join(root, 'platform')
    mkdirSync(join(platformDir, '.github'), { recursive: true })
    mkdirSync(join(platformDir, 'apps/web'), { recursive: true })
    writeFileSync(
      join(platformDir, '.github/eggy.json'),
      JSON.stringify({
        projectType: 'fullstack',
        publishPackage: false,
        domains: {
          production: 'eggy.sh',
          staging: 'stg.eggy.sh',
          hotfix: 'hot.eggy.sh',
          development: 'dev.eggy.sh'
        }
      }),
      'utf8'
    )
    assert.deepEqual(
      resolveRepoReleaseEnvironmentUrls({ repoRoot: platformDir, repoName: 'platform', fullRepo: 'eggysh/platform' }),
      {
        productionUrl: 'https://eggy.sh',
        stagingUrl: 'https://stg.eggy.sh',
        developmentUrl: 'https://dev.eggy.sh',
        hasCustomDomain: true,
        hasWebDeployment: true
      }
    )

    // 6. Zero-domain web app still uses deterministic `<slug>.vercel.app` fallback
    const zeroWebDir = join(root, 'landing')
    mkdirSync(join(zeroWebDir, '.github'), { recursive: true })
    writeFileSync(join(zeroWebDir, '.github/eggy.json'), JSON.stringify({ projectType: 'frontend' }), 'utf8')
    writeFileSync(join(zeroWebDir, 'vercel.json'), '{}', 'utf8')
    assert.deepEqual(
      resolveRepoReleaseEnvironmentUrls({ repoRoot: zeroWebDir, repoName: 'landing', fullRepo: 'acme/landing' }),
      {
        productionUrl: 'https://landing.vercel.app',
        stagingUrl: 'https://landing-stg.vercel.app',
        developmentUrl: 'https://landing-dev.vercel.app',
        hasCustomDomain: false,
        hasWebDeployment: true
      }
    )

    // 7. Saved production Vercel project slug ending in `-dev` is preserved verbatim
    const portalDevDir = join(root, 'portal-dev')
    mkdirSync(join(portalDevDir, '.github'), { recursive: true })
    writeFileSync(
      join(portalDevDir, '.github/eggy.json'),
      JSON.stringify({
        projectType: 'frontend',
        deployment: { provider: 'vercel', domain: 'portal-dev.vercel.app' }
      }),
      'utf8'
    )
    assert.deepEqual(
      resolveRepoReleaseEnvironmentUrls({
        repoRoot: portalDevDir,
        repoName: 'portal-dev',
        fullRepo: 'acme/portal-dev'
      }),
      {
        productionUrl: 'https://portal-dev.vercel.app',
        stagingUrl: 'https://portal-dev-stg.vercel.app',
        developmentUrl: 'https://portal-dev-dev.vercel.app',
        hasCustomDomain: false,
        hasWebDeployment: true
      }
    )

    // 8. Explicit non-web `npm-library` with `vite.config.ts` stays non-web npm package
    const viteLibDir = join(root, 'widgets')
    mkdirSync(join(viteLibDir, '.github'), { recursive: true })
    writeFileSync(
      join(viteLibDir, '.github/eggy.json'),
      JSON.stringify({ projectType: 'npm-library', publishPackage: true, domains: null }),
      'utf8'
    )
    writeFileSync(join(viteLibDir, 'vite.config.ts'), 'export default {}\n', 'utf8')
    writeFileSync(
      join(viteLibDir, 'package.json'),
      JSON.stringify({ name: '@acme/widgets', version: '0.1.0' }),
      'utf8'
    )
    assert.deepEqual(
      resolveRepoReleaseEnvironmentUrls({
        repoRoot: viteLibDir,
        repoName: 'widgets',
        fullRepo: 'acme/widgets'
      }),
      {
        productionUrl: 'https://www.npmjs.com/package/@acme/widgets',
        stagingUrl: '',
        developmentUrl: '',
        hasCustomDomain: false,
        hasWebDeployment: false
      }
    )

    // 9. Explicit `backend` without framework files stays web/backend (not overridden by package name)
    const bareBackendDir = join(root, 'bare-api')
    mkdirSync(join(bareBackendDir, '.github'), { recursive: true })
    writeFileSync(
      join(bareBackendDir, '.github/eggy.json'),
      JSON.stringify({ projectType: 'backend' }),
      'utf8'
    )
    writeFileSync(join(bareBackendDir, 'package.json'), JSON.stringify({ name: 'api' }), 'utf8')
    assert.deepEqual(
      resolveRepoReleaseEnvironmentUrls({
        repoRoot: bareBackendDir,
        repoName: 'bare-api',
        fullRepo: 'acme/bare-api'
      }),
      {
        productionUrl: 'https://bare-api.vercel.app',
        stagingUrl: 'https://bare-api-stg.vercel.app',
        developmentUrl: 'https://bare-api-dev.vercel.app',
        hasCustomDomain: false,
        hasWebDeployment: true
      }
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('eggy release & production allow proceeding with persistent warning when remote branches lack GitHub Rulesets or branch protection', async () => {
  const root = mkdtempSync(join(tmpdir(), 'eggy-unprotected-rel-'))
  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Rendra',
    GIT_AUTHOR_EMAIL: 'maintainer@example.com',
    GIT_COMMITTER_NAME: 'Rendra',
    GIT_COMMITTER_EMAIL: 'maintainer@example.com'
  }
  const mainSha = 'a'.repeat(40)
  const devSha = 'b'.repeat(40)
  const mergedSha = 'c'.repeat(40)
  let rulesetMode: 'empty' | '403' | 'misconfigured-name' = 'empty'
  let isPrivateRepo = false
  let stagePrOpen = false
  let mergeCalledCount = 0
  let createPrCalledCount = 0
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const method = (req.method || 'GET').toUpperCase()
    const url = req.url || '/'
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(Buffer.from(c))
    const rawBody = Buffer.concat(chunks).toString('utf8')
    if (url === '/rate_limit') return sendJson(res, 200, { resources: {} })
    if (url === '/user') return sendJson(res, 200, { id: 101, login: 'mnrendra', type: 'User' })
    if (url === '/graphql' && method === 'POST') {
      if (rawBody.includes('markPullRequestReadyForReview')) {
        return sendJson(res, 200, {
          data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } }
        })
      }
      if (rawBody.includes('reviewThreads')) {
        return sendJson(res, 200, {
          data: { repository: { pullRequest: { reviewThreads: { nodes: [] } } } }
        })
      }
      if (rawBody.includes('createLinkedBranch')) {
        return sendJson(res, 200, {
          data: { createLinkedBranch: { linkedBranch: { ref: { name: 'release/v0.1.0' } } } }
        })
      }
      if (rawBody.includes('repository(owner:')) {
        return sendJson(res, 200, {
          data: { repository: { id: 'R_501', pullRequest: { reviewThreads: { nodes: [] } } } }
        })
      }
      return sendJson(res, 200, { data: { viewer: { login: 'mnrendra' } } })
    }
    if (url === '/repos/mnrendra/unprotected-demo' && method === 'GET') {
      return sendJson(res, 200, {
        full_name: 'mnrendra/unprotected-demo',
        private: isPrivateRepo,
        delete_branch_on_merge: false,
        owner: { login: 'mnrendra', type: 'User' }
      })
    }
    if (url.startsWith('/repos/mnrendra/unprotected-demo/rulesets') && method === 'GET') {
      if (rulesetMode === '403') {
        return sendJson(res, 403, {
          message: 'Upgrade to GitHub Pro or make this repository public to enable this feature.'
        })
      }
      if (rulesetMode === 'misconfigured-name') {
        return sendJson(res, 200, [
          { id: 1, name: 'Eggy main Protection', target: 'branch', enforcement: 'active' },
          { id: 2, name: 'Eggy dev Protection', target: 'branch', enforcement: 'active' }
        ])
      }
      return sendJson(res, 200, [])
    }
    if (url === '/repos/mnrendra/unprotected-demo/branches/main' && method === 'GET') {
      return sendJson(res, 200, { name: 'main', protected: false, commit: { sha: mainSha } })
    }
    if (url === '/repos/mnrendra/unprotected-demo/branches/dev' && method === 'GET') {
      return sendJson(res, 200, { name: 'dev', protected: false, commit: { sha: devSha } })
    }
    if (url.startsWith('/repos/mnrendra/unprotected-demo/branches?per_page=100') && method === 'GET') {
      return sendJson(res, 200, [{ name: 'main' }, { name: 'dev' }])
    }
    if (url.startsWith('/repos/mnrendra/unprotected-demo/tags') && method === 'GET') {
      return sendJson(res, 200, [])
    }
    if (url === '/repos/mnrendra/unprotected-demo/git/ref/heads/main' && method === 'GET') {
      return sendJson(res, 200, { ref: 'refs/heads/main', object: { sha: mainSha } })
    }
    if (url === '/repos/mnrendra/unprotected-demo/git/ref/heads/dev' && method === 'GET') {
      return sendJson(res, 200, { ref: 'refs/heads/dev', object: { sha: devSha } })
    }
    if (url === '/repos/mnrendra/unprotected-demo/git/ref/heads/release/v0.1.0' && method === 'GET') {
      if (stagePrOpen) {
        return sendJson(res, 200, { ref: 'refs/heads/release/v0.1.0', object: { sha: devSha } })
      }
      return sendJson(res, 404, { message: 'Not Found' })
    }
    if (url === '/repos/mnrendra/unprotected-demo/git/refs' && method === 'POST') {
      return sendJson(res, 201, { ref: 'refs/heads/release/v0.1.0', object: { sha: devSha } })
    }
    if (url.startsWith('/repos/mnrendra/unprotected-demo/compare/') && method === 'GET') {
      return sendJson(res, 200, {
        status: 'ahead',
        ahead_by: 1,
        behind_by: 0,
        commits: [{ sha: devSha, commit: { message: 'feat: initial unprotected demo' } }]
      })
    }
    if (url.startsWith('/repos/mnrendra/unprotected-demo/issues?state=open') && method === 'GET') {
      return sendJson(
        res,
        200,
        stagePrOpen
          ? [{ number: 10, node_id: 'I_10', title: 'release: v0.1.0', html_url: 'https://github.com/mnrendra/unprotected-demo/issues/10' }]
          : []
      )
    }
    if (url === '/repos/mnrendra/unprotected-demo/issues' && method === 'POST') {
      return sendJson(res, 201, {
        number: 10,
        node_id: 'I_10',
        title: 'release: v0.1.0',
        html_url: 'https://github.com/mnrendra/unprotected-demo/issues/10'
      })
    }
    if (url.startsWith('/repos/mnrendra/unprotected-demo/pulls?state=open') && method === 'GET') {
      if (url.includes('base=main') && stagePrOpen) {
        return sendJson(res, 200, [
          {
            number: 11,
            node_id: 'PR_11',
            title: 'release: v0.1.0',
            draft: false,
            html_url: 'https://github.com/mnrendra/unprotected-demo/pull/11',
            head: { ref: 'release/v0.1.0', sha: devSha, repo: { full_name: 'mnrendra/unprotected-demo', fork: false } },
            base: { ref: 'main' }
          }
        ])
      }
      return sendJson(res, 200, [])
    }
    if (url === '/repos/mnrendra/unprotected-demo/pulls' && method === 'POST') {
      createPrCalledCount += 1
      return sendJson(res, 201, {
        number: 11,
        node_id: 'PR_11',
        title: 'release: v0.1.0',
        draft: true,
        html_url: 'https://github.com/mnrendra/unprotected-demo/pull/11',
        head: { ref: 'release/v0.1.0', sha: devSha }
      })
    }
    if (url === '/repos/mnrendra/unprotected-demo/pulls/11' && method === 'PATCH') {
      return sendJson(res, 200, { number: 11, draft: false })
    }
    if (url === '/repos/mnrendra/unprotected-demo/pulls/11' && method === 'GET') {
      return sendJson(res, 200, {
        number: 11,
        node_id: 'PR_11',
        title: 'release: v0.1.0',
        draft: false,
        merged: false,
        html_url: 'https://github.com/mnrendra/unprotected-demo/pull/11',
        head: { ref: 'release/v0.1.0', sha: devSha }
      })
    }
    if (url.includes('/check-runs') && method === 'GET') {
      return sendJson(res, 200, {
        check_runs: [
          { id: 1, name: 'validate', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
          { id: 2, name: 'test', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } }
        ]
      })
    }
    if (url.includes('/status') && method === 'GET') {
      return sendJson(res, 200, { state: 'success', statuses: [] })
    }
    if (url.includes('/pulls/11/reviews') && method === 'GET') {
      return sendJson(res, 200, [])
    }
    if (url.includes('/issues/11/comments') && method === 'GET') {
      return sendJson(res, 200, [])
    }
    if (url === '/repos/mnrendra/unprotected-demo/pulls/11/merge' && method === 'PUT') {
      mergeCalledCount += 1
      return sendJson(res, 200, { merged: true, sha: mergedSha })
    }
    if (url.startsWith('/repos/mnrendra/unprotected-demo/git/commits/') && method === 'GET') {
      return sendJson(res, 200, {
        sha: mergedSha,
        verification: { verified: true, reason: 'valid' }
      })
    }
    if (url.startsWith('/repos/mnrendra/unprotected-demo/releases') && method === 'GET') {
      return sendJson(res, 200, {
        id: 1,
        tag_name: 'v0.1.0',
        html_url: 'https://github.com/mnrendra/unprotected-demo/releases/tag/v0.1.0'
      })
    }
    if (url.includes('/git/refs/heads/dev') && method === 'PATCH') {
      return sendJson(res, 200, { ref: 'refs/heads/dev', object: { sha: mergedSha } })
    }
    if (url.includes('/git/refs/heads/release/v0.1.0') && method === 'DELETE') {
      return sendJson(res, 204, {})
    }
    return sendJson(res, 404, { message: `Not Found: ${method} ${url}` })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const port = (server.address() as { port: number }).port
  const apiOrigin = `http://127.0.0.1:${port}`
  try {
    execFileSync('git', ['init', '-b', 'main', root], { env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/mnrendra/unprotected-demo.git'], {
      cwd: root,
      env: gitEnv
    })
    mkdirSync(join(root, '.github'), { recursive: true })
    writeFileSync(
      join(root, '.github', 'eggy.json'),
      JSON.stringify({ reviewer: { provider: 'none' }, requiredChecks: ['validate', 'test'] }),
      'utf8'
    )
    writeFileSync(join(root, 'README.md'), '# demo\n', 'utf8')
    execFileSync('git', ['add', '.'], { cwd: root, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: root, env: gitEnv })

    const outLogs: string[] = []
    const errLogs: string[] = []
    const runEnv: NodeJS.ProcessEnv = {
      ...gitEnv,
      GH_TOKEN: TOKEN,
      GITHUB_API_URL: apiOrigin,
      GITHUB_GRAPHQL_URL: `${apiOrigin}/graphql`,
      GITHUB_STATUS_URL: `${apiOrigin}/rate_limit`
    }

    rulesetMode = 'empty'
    isPrivateRepo = false
    stagePrOpen = false
    const codeEmpty = await runCli(
      ['release', '--confirm', 'mnrendra/unprotected-demo@v0.1.0', '--poll-interval-ms', '25'],
      {
        cwd: root,
        env: runEnv,
        stdout: (s: string) => outLogs.push(s),
        stderr: (s: string) => errLogs.push(s)
      }
    )
    const combinedEmpty = `${outLogs.join('\n')}\n${errLogs.join('\n')}`
    assert.equal(codeEmpty, 0, combinedEmpty)
    assert.equal(createPrCalledCount, 1)
    assert.match(combinedEmpty, /UNPROTECTED REPOSITORY WARNING/i)
    assert.doesNotMatch(combinedEmpty, /Cannot proceed with eggy|Refusing to release/i)

    // Matching ruleset names alone must still emit warning AND proceed cleanly when per-branch effective protection is false
    outLogs.length = 0
    errLogs.length = 0
    rulesetMode = 'misconfigured-name'
    isPrivateRepo = false
    stagePrOpen = false
    const codeMisconfigured = await runCli(
      ['release', '--confirm', 'mnrendra/unprotected-demo@v0.1.0', '--poll-interval-ms', '25'],
      {
        cwd: root,
        env: runEnv,
        stdout: (s: string) => outLogs.push(s),
        stderr: (s: string) => errLogs.push(s)
      }
    )
    const combinedMisconfigured = `${outLogs.join('\n')}\n${errLogs.join('\n')}`
    assert.equal(codeMisconfigured, 0, combinedMisconfigured)
    assert.equal(createPrCalledCount, 2)
    assert.match(combinedMisconfigured, /UNPROTECTED REPOSITORY WARNING/i)
    assert.doesNotMatch(combinedMisconfigured, /Cannot proceed with eggy|Refusing to release/i)

    // GitHub Free Private repo 403 must warn with GitHub Pro upgrade guidance AND proceed to merge into production
    outLogs.length = 0
    errLogs.length = 0
    rulesetMode = '403'
    isPrivateRepo = true
    stagePrOpen = true
    const codeFreePlan = await runCli(
      ['production', '--confirm', 'mnrendra/unprotected-demo@v0.1.0', '--poll-interval-ms', '25'],
      {
        cwd: root,
        env: runEnv,
        stdout: (s: string) => outLogs.push(s),
        stderr: (s: string) => errLogs.push(s)
      }
    )
    const combinedFreePlan = `${outLogs.join('\n')}\n${errLogs.join('\n')}`
    assert.equal(codeFreePlan, 0, combinedFreePlan)
    assert.equal(mergeCalledCount, 1)
    assert.match(combinedFreePlan, /UNPROTECTED PRIVATE REPOSITORY WARNING/i)
    assert.match(combinedFreePlan, /GitHub Pro|make.*public/i)
    assert.doesNotMatch(combinedFreePlan, /Cannot proceed with eggy|Refusing to release/i)
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(root, { recursive: true, force: true })
  }
})

test('Strict Release Freeze: active hotfix priority lock, pre-flight main->dev sync conflict PR block, --hotfix --sync-dev ban, & frozen eggy production independence from newer dev commits', async () => {
  const root = mkdtempSync(join(tmpdir(), 'eggy-release-freeze-'))
  const bareRemote = join(root, 'remote.git')
  const localRepo = join(root, 'local')
  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Rendra',
    GIT_AUTHOR_EMAIL: 'maintainer@example.com',
    GIT_COMMITTER_NAME: 'Rendra',
    GIT_COMMITTER_EMAIL: 'maintainer@example.com'
  }
  execFileSync('git', ['init', '--bare', bareRemote], { env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['init', '-b', 'main', localRepo], { env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['remote', 'add', 'origin', bareRemote], { cwd: localRepo, env: gitEnv })
  mkdirSync(join(localRepo, '.github'), { recursive: true })
  writeFileSync(
    join(localRepo, '.github', 'eggy.json'),
    JSON.stringify({
      mainBranch: 'main',
      devBranch: 'dev',
      releaseBranch: 'release/v*',
      hotfixBranch: 'hotfix/v*',
      reviewer: { provider: 'none' },
      tester: { provider: 'none' }
    }),
    'utf8'
  )
  writeFileSync(join(localRepo, 'README.md'), '# freeze-demo\n', 'utf8')
  execFileSync('git', ['add', '.'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  writeFileSync(join(localRepo, 'feat1.txt'), 'v1\n', 'utf8')
  execFileSync('git', ['add', '.'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'feat: initial feature'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', '-u', 'origin', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  const devAtCutSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: localRepo,
    env: gitEnv,
    encoding: 'utf8'
  }).trim()
  execFileSync('git', ['update-ref', 'refs/heads/release/v0.1.0', devAtCutSha], {
    cwd: bareRemote,
    env: gitEnv
  })
  // Advance `dev` with a newer non-fix commit after `release/v0.1.0` was cut
  writeFileSync(join(localRepo, 'next-sprint.txt'), 'next\n', 'utf8')
  execFileSync('git', ['add', '.'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'feat: next sprint work'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', 'origin', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  // Create an emergency hotfix/v0.1.1 branch from main with 1 fix commit
  const mainSha = execFileSync('git', ['rev-parse', 'main'], {
    cwd: localRepo,
    env: gitEnv,
    encoding: 'utf8'
  }).trim()
  execFileSync('git', ['update-ref', 'refs/heads/hotfix/v0.1.1', mainSha], {
    cwd: bareRemote,
    env: gitEnv
  })
  const hotfixSha = advanceBareBranch({
    bareRepoPath: bareRemote,
    branch: 'hotfix/v0.1.1',
    filePath: 'hotfix.txt',
    content: 'urgent\n',
    message: 'fix: urgent production crash'
  })

  const resolveBare = (ref: string): string | null => {
    try {
      return execFileSync('git', ['rev-parse', '--verify', `refs/heads/${ref}`], {
        cwd: bareRemote,
        env: gitEnv,
        encoding: 'utf8'
      }).trim()
    } catch {
      return null
    }
  }

  let hasOpenHotfixPr = true
  let hasOpenReleasePr = true
  let hasOpenSyncConflictPr = false

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const method = (req.method || 'GET').toUpperCase()
    const url = req.url || '/'
    if (url === '/rate_limit') return sendJson(res, 200, { resources: {} })
    if (url === '/user') return sendJson(res, 200, { id: 101, login: 'mnrendra', type: 'User' })
    if (url === '/graphql' && method === 'POST') {
      return sendJson(res, 200, { data: { viewer: { login: 'mnrendra' } } })
    }
    if (url.startsWith('/repos/mnrendra/freeze-demo/rulesets')) {
      return sendJson(res, 200, [{ id: 1, name: 'Eggy main Protection', target: 'branch', enforcement: 'active' }])
    }
    if (url === '/repos/mnrendra/freeze-demo/branches/main' || url === '/repos/mnrendra/freeze-demo/branches/dev') {
      return sendJson(res, 200, { name: url.endsWith('/main') ? 'main' : 'dev', protected: true })
    }
    if (url.startsWith('/repos/mnrendra/freeze-demo/tags')) {
      return sendJson(res, 200, [])
    }
    if (url.startsWith('/repos/mnrendra/freeze-demo/pulls?state=open&base=main')) {
      const list: Array<Record<string, unknown>> = []
      if (hasOpenReleasePr) {
        list.push({
          number: 10,
          node_id: 'PR_10',
          title: 'release: v0.1.0',
          body: 'release: v0.1.0',
          html_url: 'https://github.com/mnrendra/freeze-demo/pull/10',
          draft: false,
          head: {
            ref: 'release/v0.1.0',
            sha: devAtCutSha,
            label: 'mnrendra:release/v0.1.0',
            repo: { full_name: 'mnrendra/freeze-demo', fork: false }
          }
        })
      }
      if (hasOpenHotfixPr) {
        list.push({
          number: 11,
          node_id: 'PR_11',
          title: 'release: v0.1.1',
          body: 'release: v0.1.1',
          html_url: 'https://github.com/mnrendra/freeze-demo/pull/11',
          draft: false,
          head: {
            ref: 'hotfix/v0.1.1',
            sha: hotfixSha,
            label: 'mnrendra:hotfix/v0.1.1',
            repo: { full_name: 'mnrendra/freeze-demo', fork: false }
          }
        })
      }
      return sendJson(res, 200, list)
    }
    if (url.startsWith('/repos/mnrendra/freeze-demo/pulls?state=open&base=dev')) {
      return sendJson(
        res,
        200,
        hasOpenSyncConflictPr
          ? [
              {
                number: 12,
                title: 'chore: sync main v0.1.0',
                head: {
                  ref: 'chore/sync-main-v0-1-0',
                  label: 'mnrendra:chore/sync-main-v0-1-0',
                  repo: { full_name: 'mnrendra/freeze-demo', fork: false }
                }
              }
            ]
          : []
      )
    }
    if (url.startsWith('/repos/mnrendra/freeze-demo/pulls?state=open&base=release')) {
      return sendJson(res, 200, [])
    }
    if (url.startsWith('/repos/mnrendra/freeze-demo/git/matching-refs/heads/hotfix/v')) {
      return sendJson(
        res,
        200,
        hasOpenHotfixPr ? [{ ref: 'refs/heads/hotfix/v0.1.1', object: { sha: hotfixSha } }] : []
      )
    }
    const refMatch = url.match(/^\/repos\/mnrendra\/freeze-demo\/git\/ref\/heads\/(.+)$/)
    if (refMatch && method === 'GET') {
      const br = decodeURIComponent(refMatch[1]!)
      const sha = resolveBare(br)
      if (!sha) return sendJson(res, 404, { message: 'Not Found' })
      return sendJson(res, 200, { ref: `refs/heads/${br}`, object: { sha } })
    }
    const cmpMatch = url.match(/^\/repos\/mnrendra\/freeze-demo\/compare\/([^?]+)$/)
    if (cmpMatch && method === 'GET') {
      const [rawBase = '', rawHead = ''] = cmpMatch[1]!.split('...')
      const b = decodeURIComponent(rawBase)
      const h = decodeURIComponent(rawHead)
      const bSha = /^[0-9a-f]{40}$/i.test(b) ? b : resolveBare(b)!
      const hSha = /^[0-9a-f]{40}$/i.test(h) ? h : resolveBare(h)!
      const ahead = Number(
        execFileSync('git', ['rev-list', '--count', `${bSha}..${hSha}`], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8'
        }).trim()
      )
      const behind = Number(
        execFileSync('git', ['rev-list', '--count', `${hSha}..${bSha}`], {
          cwd: bareRemote,
          env: gitEnv,
          encoding: 'utf8'
        }).trim()
      )
      return sendJson(res, 200, { ahead_by: ahead, behind_by: behind, commits: [] })
    }
    return sendJson(res, 404, { message: 'Not Found' })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const port = (server.address() as { port: number }).port
  const apiOrigin = `http://127.0.0.1:${port}`
  const runEnv: NodeJS.ProcessEnv = {
    ...gitEnv,
    GH_TOKEN: TOKEN,
    GITHUB_API_URL: apiOrigin,
    GITHUB_GRAPHQL_URL: `${apiOrigin}/graphql`,
    GITHUB_STATUS_URL: `${apiOrigin}/rate_limit`
  }

  try {
    // 1. `--hotfix --sync-dev` is strictly forbidden with actionable cherry-pick hint
    const hfSyncErr: string[] = []
    assert.equal(
      await runCli(['release', '--hotfix', '--sync-dev', '--repo', 'mnrendra/freeze-demo'], {
        cwd: localRepo,
        env: runEnv,
        stdout: () => {},
        stderr: (l) => hfSyncErr.push(l)
      }),
      1
    )
    assert.match(hfSyncErr.join('\n'), /Refusing '--sync-dev' with '--hotfix'[\s\S]*--cherry-pick/)

    // 2. Active `hotfix/v0.1.1` PR blocks both `eggy release` and non-hotfix `eggy production`!
    const hfBlockRelErr: string[] = []
    assert.equal(
      await runCli(['release', '--repo', 'mnrendra/freeze-demo', '-y'], {
        cwd: localRepo,
        env: runEnv,
        stdout: () => {},
        stderr: (l) => hfBlockRelErr.push(l)
      }),
      1
    )
    assert.match(hfBlockRelErr.join('\n'), /blocked by active emergency hotfix 'hotfix\/v0\.1\.1'/)

    const hfBlockProdErr: string[] = []
    assert.equal(
      await runCli(
        ['production', '--repo', 'mnrendra/freeze-demo', '--confirm', 'mnrendra/freeze-demo@v0.1.0'],
        {
          cwd: localRepo,
          env: runEnv,
          stdout: () => {},
          stderr: (l) => hfBlockProdErr.push(l)
        }
      ),
      1
    )
    assert.match(hfBlockProdErr.join('\n'), /blocked by active emergency hotfix 'hotfix\/v0\.1\.1'/)

    // 3. Once hotfix & release PRs are closed, an open `chore/sync-main-*` conflict PR on `dev` MUST block cutting a new release!
    hasOpenHotfixPr = false
    hasOpenReleasePr = false
    hasOpenSyncConflictPr = true
    execFileSync('git', ['branch', '-D', 'hotfix/v0.1.1'], { cwd: bareRemote, env: gitEnv })
    const syncPrBlockErr: string[] = []
    assert.equal(
      await runCli(['release', '--repo', 'mnrendra/freeze-demo', '-y'], {
        cwd: localRepo,
        env: runEnv,
        stdout: () => {},
        stderr: (l) => syncPrBlockErr.push(l)
      }),
      1
    )
    assert.match(syncPrBlockErr.join('\n'), /unresolved 'main -> dev' sync conflict PR #12/)
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(root, { recursive: true, force: true })
  }
})

test('eggy release pre-flight clean-remote gate blocks when non-standing remote branches remain', async () => {
  const { runCli } = await import('../src/cli.js')
  const root = mkdtempSync(join(tmpdir(), 'eggy-clean-gate-'))
  const bareRemote = join(root, 'remote.git')
  const localRepo = join(root, 'local')
  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Rendra',
    GIT_AUTHOR_EMAIL: 'maintainer@example.com',
    GIT_COMMITTER_NAME: 'Rendra',
    GIT_COMMITTER_EMAIL: 'maintainer@example.com'
  }
  execFileSync('git', ['init', '--bare', bareRemote], { env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['init', '-b', 'main', localRepo], { env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['remote', 'add', 'origin', bareRemote], { cwd: localRepo, env: gitEnv })
  mkdirSync(join(localRepo, '.github'), { recursive: true })
  writeFileSync(
    join(localRepo, '.github', 'eggy.json'),
    JSON.stringify({
      mainBranch: 'main',
      devBranch: 'dev',
      releaseBranch: 'release/v*',
      hotfixBranch: 'hotfix/v*',
      dependabotMode: 'branch-pool',
      dependabotPoolBranch: 'chore/dependabot',
      reviewer: { provider: 'none' },
      tester: { provider: 'none' }
    }),
    'utf8'
  )
  writeFileSync(join(localRepo, 'README.md'), '# clean-gate-demo\n', 'utf8')
  execFileSync('git', ['add', '.'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })
  writeFileSync(join(localRepo, 'feat.txt'), 'v1\n', 'utf8')
  execFileSync('git', ['add', '.'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'feat: initial'], { cwd: localRepo, env: gitEnv })
  execFileSync('git', ['push', '-u', 'origin', 'dev'], { cwd: localRepo, env: gitEnv, stdio: 'ignore' })

  const mainSha = execFileSync('git', ['rev-parse', 'main'], { cwd: localRepo, env: gitEnv, encoding: 'utf8' }).trim()
  const devSha = execFileSync('git', ['rev-parse', 'dev'], { cwd: localRepo, env: gitEnv, encoding: 'utf8' }).trim()

  const server = createServer((req, res) => {
    const url = req.url || '/'
    res.setHeader('Content-Type', 'application/json')
    if (url === '/rate_limit') {
      res.end(JSON.stringify({ resources: {} }))
      return
    }
    if (url === '/user') {
      res.end(JSON.stringify({ login: 'mnrendra', id: 1, type: 'User' }))
      return
    }
    if (url === '/graphql') {
      res.end(JSON.stringify({ data: { viewer: { login: 'mnrendra' } } }))
      return
    }
    if (url === '/repos/mnrendra/clean-gate-demo') {
      res.end(JSON.stringify({ full_name: 'mnrendra/clean-gate-demo', private: false, owner: { type: 'User' } }))
      return
    }
    if (url.startsWith('/repos/mnrendra/clean-gate-demo/rulesets')) {
      res.end(JSON.stringify([]))
      return
    }
    if (url.startsWith('/repos/mnrendra/clean-gate-demo/branches/')) {
      res.end(JSON.stringify({ name: 'main', protected: true, commit: { sha: mainSha } }))
      return
    }
    if (url.startsWith('/repos/mnrendra/clean-gate-demo/branches?')) {
      res.end(
        JSON.stringify([
          { name: 'main' },
          { name: 'dev' },
          { name: 'chore/dependabot' },
          { name: 'feat/leftover-unmerged-branch' }
        ])
      )
      return
    }
    if (url.includes('/git/ref/heads/main')) {
      res.end(JSON.stringify({ object: { sha: mainSha } }))
      return
    }
    if (url.includes('/git/ref/heads/dev')) {
      res.end(JSON.stringify({ object: { sha: devSha } }))
      return
    }
    if (url.includes('/pulls?') || url.includes('/issues?') || url.includes('/tags?')) {
      res.end(JSON.stringify([]))
      return
    }
    if (url.includes('/check-runs')) {
      res.end(JSON.stringify({ check_runs: [] }))
      return
    }
    if (url.endsWith('/status')) {
      res.end(JSON.stringify({ statuses: [] }))
      return
    }
    res.statusCode = 404
    res.end(JSON.stringify({ message: `unhandled ${url}` }))
  })

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const addr = server.address() as { port: number }
  const apiUrl = `http://127.0.0.1:${addr.port}`

  try {
    const runEnv: NodeJS.ProcessEnv = {
      ...gitEnv,
      GH_TOKEN: 'gho_test_token',
      GITHUB_API_URL: apiUrl,
      GITHUB_GRAPHQL_URL: `${apiUrl}/graphql`,
      GITHUB_STATUS_URL: `${apiUrl}/status`
    }
    const errLines: string[] = []
    const code = await runCli(['release', '--repo', 'mnrendra/clean-gate-demo', '-y', '-C', localRepo], {
      env: runEnv,
      stdout: () => {},
      stderr: (l) => errLines.push(l)
    })
    assert.equal(code, 1)
    assert.match(errLines.join('\n'), /Pre-flight clean-remote gate blocked/)
    assert.match(errLines.join('\n'), /feat\/leftover-unmerged-branch/)
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(root, { recursive: true, force: true })
  }
})
