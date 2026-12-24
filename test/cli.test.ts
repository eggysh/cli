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
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { runCli } from '../src/cli.js'
import {
  buildFeaturesGuideMarkdown,
  createDefaultAuthFeatureConfiguration,
  createDefaultEmailFeatureConfiguration,
  createDefaultMonitoringFeatureConfiguration,
  createDefaultStackFeatureConfiguration
} from '../src/features-preset.js'
import { resolveFourStageCustomDomains } from '../src/presets/preset-catalogs-and-state.js'
import { createStaticPrompter } from '../src/prompts.js'
import { writeRunnableProjectFiles } from '../src/scaffolds/runnable-project.js'
import { writeCommonScaffoldingFiles } from '../src/templates.js'

const TOKEN = 'gho_mockCliToken0123456789abcdef'

async function withMockGitHub(
  handler: (req: IncomingMessage, res: ServerResponse, body: unknown) => void,
  run: (
    origin: string,
    requests: Array<{ method: string; url: string; auth: string; body: unknown }>
  ) => Promise<void>
): Promise<void> {
  const requests: Array<{ method: string; url: string; auth: string; body: unknown }> = []
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => (raw += chunk))
    req.on('end', () => {
      const parsed = raw ? (JSON.parse(raw) as unknown) : null
      requests.push({
        method: req.method || 'GET',
        url: req.url || '/',
        auth: String(req.headers.authorization || ''),
        body: parsed
      })
      handler(req, res, parsed)
    })
  })
  server.keepAliveTimeout = 60_000
  server.headersTimeout = 65_000

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  const origin = `http://127.0.0.1:${port}`

  try {
    await run(origin, requests)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

function sendJson(
  res: ServerResponse,
  status: number,
  data: unknown,
  headers: Record<string, string> = {}
): void {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
  res.end(JSON.stringify(data))
}

/**
 * Simulate GitHub's `PUT /repos/:owner/:repo/contents/:path` on a real bare Git remote
 * so `git fetch` sees the GitHub-committed `README.md` with zero client `git push`!
 */
function commitFileOnBareRemote(options: {
  bareRepoPath: string
  branch: string
  filePath: string
  content: string
  message: string
}): string {
  const stagingDir = mkdtempSync(join(tmpdir(), 'eggy-remote-commit-'))
  try {
    execFileSync('git', ['init', `--initial-branch=${options.branch}`], { cwd: stagingDir })
    execFileSync('git', ['config', 'user.name', 'GitHub Web Flow'], { cwd: stagingDir })
    execFileSync('git', ['config', 'user.email', 'noreply@github.com'], { cwd: stagingDir })
    writeFileSync(join(stagingDir, options.filePath), options.content, 'utf8')
    execFileSync('git', ['add', options.filePath], { cwd: stagingDir })
    execFileSync('git', ['commit', '-m', options.message], { cwd: stagingDir })
    execFileSync('git', ['push', options.bareRepoPath, `HEAD:refs/heads/${options.branch}`], {
      cwd: stagingDir
    })
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: stagingDir,
      encoding: 'utf8'
    }).trim()
  } finally {
    rmSync(stagingDir, { recursive: true, force: true })
  }
}

test('CLI handles --dry-run, offline errors, API 503 outages, unauthenticated login instructions, missing scopes, and taken repo names', async () => {
  const stubExec = (cmd: string) => `${cmd} version 2.0.0`

  // 1. --dry-run makes zero network requests and enforces empty repo defaults
  await withMockGitHub(
    (_req, res) => sendJson(res, 500, {}),
    async (origin, requests) => {
      const out: string[] = []
      const err: string[] = []
      const code = await runCli(['create', 'my-empty-repo', '--dry-run'], {
        stdout: (l) => out.push(l),
        stderr: (l) => err.push(l),
        env: { GITHUB_API_URL: origin },
        exec: stubExec,
        readGhCliToken: () => null
      })
      assert.equal(code, 0, err.join('\n'))
      assert.equal(requests.length, 0)
      assert.match(out.join('\n'), /"auto_init": false/)
      assert.match(out.join('\n'), /"description": "Created by Eggy\."/)
      assert.match(out.join('\n'), /"private": false/)

      // Empty repo name on `--dry-run` defaults to current directory name
      const outCwd: string[] = []
      const codeCwd = await runCli(['create', '--dry-run'], {
        stdout: (l) => outCwd.push(l),
        stderr: (l) => err.push(l),
        cwd: '/tmp/my-cwd-project',
        env: { GITHUB_API_URL: origin },
        exec: stubExec,
        readGhCliToken: () => null
      })
      assert.equal(codeCwd, 0, err.join('\n'))
      assert.equal(requests.length, 0)
      assert.match(outCwd.join('\n'), /"name": "my-cwd-project"/)
    }
  )

  // 2. Offline error when GitHub API port is unreachable
  {
    const err: string[] = []
    const code = await runCli(['create', 'offline-repo', '--yes'], {
      stdout: () => {},
      stderr: (l) => err.push(l),
      env: { GITHUB_API_URL: 'http://127.0.0.1:1' },
      exec: stubExec,
      readGhCliToken: () => TOKEN
    })
    assert.equal(code, 1)
    assert.match(err.join('\n'), /Offline: unable to connect to GitHub/i)
  }

  // 3. GitHub API 503 outage, 401 unauthenticated, missing repo OAuth scope, and already-taken repo name
  let mode: 'outage' | 'unauth' | 'noscope' | 'taken' = 'outage'
  await withMockGitHub(
    (req, res) => {
      if (req.url === '/rate_limit') {
        return mode === 'outage' ? sendJson(res, 503, {}) : sendJson(res, 200, {})
      }
      if (req.url === '/graphql') {
        return sendJson(res, 200, { data: { viewer: { login: 'mnrendra' } } })
      }
      if (req.url === '/user') {
        if (mode === 'unauth') return sendJson(res, 401, { message: 'Bad credentials' })
        if (mode === 'noscope') {
          return sendJson(
            res,
            200,
            { id: 7, login: 'mnrendra', name: 'Rendra', email: 'dev@example.com', type: 'User' },
            { 'X-OAuth-Scopes': 'read:user, gist' }
          )
        }
        return sendJson(
          res,
          200,
          { id: 7, login: 'mnrendra', name: 'Rendra', email: 'dev@example.com', type: 'User' },
          { 'X-OAuth-Scopes': 'repo, read:org' }
        )
      }
      if (req.url === '/users/mnrendra') {
        return sendJson(res, 200, { login: 'mnrendra', type: 'User' })
      }
      if (req.url === '/repos/mnrendra/taken-repo') {
        return sendJson(res, 200, { id: 99, full_name: 'mnrendra/taken-repo' })
      }
      sendJson(res, 404, { message: 'Not Found' })
    },
    async (origin) => {
      const errOutage: string[] = []
      assert.equal(
        await runCli(['create', 'x', '--yes'], {
          stdout: () => {},
          stderr: (l) => errOutage.push(l),
          env: { GITHUB_API_URL: origin },
          exec: stubExec,
          readGhCliToken: () => TOKEN
        }),
        1
      )
      assert.match(errOutage.join('\n'), /REST API is currently unavailable/i)

      mode = 'unauth'
      const errUnauth: string[] = []
      assert.equal(
        await runCli(['create', 'x', '--yes'], {
          stdout: () => {},
          stderr: (l) => errUnauth.push(l),
          env: { GITHUB_API_URL: origin },
          exec: stubExec,
          readGhCliToken: () => TOKEN
        }),
        1
      )
      assert.match(errUnauth.join('\n'), /gh auth login --scopes repo,read:org,workflow/)

      mode = 'noscope'
      const errScope: string[] = []
      assert.equal(
        await runCli(['create', 'x', '--yes'], {
          stdout: () => {},
          stderr: (l) => errScope.push(l),
          env: { GITHUB_API_URL: origin },
          exec: stubExec,
          readGhCliToken: () => TOKEN
        }),
        1
      )
      assert.match(errScope.join('\n'), /not authorized with required 'repo' scope/)

      mode = 'taken'
      const errTaken: string[] = []
      assert.equal(
        await runCli(['create', 'taken-repo', '--yes'], {
          stdout: () => {},
          stderr: (l) => errTaken.push(l),
          env: { GITHUB_API_URL: origin },
          exec: stubExec,
          readGhCliToken: () => TOKEN
        }),
        1
      )
      assert.match(errTaken.join('\n'), /already exists on GitHub/)
    }
  )
})

test('Full E2E: GitHub-signed initial commit (zero local push), Rulesets (signed + merge/squash), pre-commit secret/branch guard, & SaaS app mode', async () => {
  const sandboxDir = mkdtempSync(join(tmpdir(), 'eggy-e2e-full-'))
  const emptySshDir = join(sandboxDir, 'empty-ssh')
  const sshDirWithKey = join(sandboxDir, 'ssh-with-key')
  const homeDir = join(sandboxDir, 'home')
  const workspacePersonal = join(sandboxDir, 'workspace-personal')
  const workspaceOrgDot = join(sandboxDir, 'workspace-org-dot')
  const workspaceAutoMaster = join(sandboxDir, 'auto-cwd-repo')
  const workspaceWeb = join(sandboxDir, 'workspace-web')
  const barePersonalRemote = join(sandboxDir, 'remote-personal.git')
  const bareOrgRemote = join(sandboxDir, 'remote-org.git')
  const bareMasterRemote = join(sandboxDir, 'remote-master.git')
  const bareWebRemote = join(sandboxDir, 'remote-web.git')

  mkdirSync(emptySshDir, { recursive: true })
  mkdirSync(sshDirWithKey, { recursive: true })
  mkdirSync(homeDir, { recursive: true })
  mkdirSync(workspacePersonal, { recursive: true })
  mkdirSync(workspaceOrgDot, { recursive: true })
  mkdirSync(workspaceAutoMaster, { recursive: true })
  mkdirSync(workspaceWeb, { recursive: true })

  // Generate an Ed25519 SSH signing key for Run B (while Run A runs WITHOUT any local signing key!)
  const keyPath = join(sshDirWithKey, 'id_ed25519')
  execFileSync('ssh-keygen', ['-t', 'ed25519', '-N', '', '-f', keyPath, '-q'])
  const pubKeyContent = readFileSync(`${keyPath}.pub`, 'utf8').trim()

  execFileSync('git', ['init', '--bare', barePersonalRemote])
  execFileSync('git', ['init', '--bare', bareOrgRemote])
  execFileSync('git', ['init', '--bare', bareMasterRemote])
  execFileSync('git', ['init', '--bare', bareWebRemote])

  const gitTestEnv: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: homeDir,
    GIT_CONFIG_NOSYSTEM: '1'
  }

  const realGitExec = (
    file: string,
    args: string[],
    opts?: { cwd?: string; env?: NodeJS.ProcessEnv }
  ): string => {
    if (file === 'gh' && args[0] === '--version') {
      return 'gh version 2.65.0'
    }
    return execFileSync(file, args, {
      cwd: opts?.cwd,
      env: opts?.env ?? gitTestEnv,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    })
  }

  const rulesetCalls: Array<{ url: string; body: unknown }> = []
  const contentsCommits: Array<{ url: string; body: unknown }> = []

  try {
    await withMockGitHub(
      (req, res, body) => {
        const url = req.url || '/'

        if (url === '/rate_limit') return sendJson(res, 200, {})
        if (url === '/user') {
          return sendJson(
            res,
            200,
            {
              id: 1001,
              node_id: 'U_1001',
              login: 'mnrendra',
              name: 'Muhammad Rendra',
              email: null,
              type: 'User'
            },
            { 'X-OAuth-Scopes': 'repo, read:org, workflow' }
          )
        }
        if (url === '/user/emails') {
          return sendJson(res, 200, [
            { email: 'maintainer@example.com', primary: true, verified: true }
          ])
        }
        if (url === '/user/ssh_signing_keys') {
          return sendJson(res, 200, [{ key: pubKeyContent }])
        }
        if (url === '/users/mnrendra') {
          return sendJson(res, 200, { id: 1001, login: 'mnrendra', type: 'User' })
        }
        if (url === '/users/eggysh') {
          return sendJson(res, 200, { id: 2002, login: 'eggysh', type: 'Organization' })
        }
        if (url.startsWith('/user/installations?') && req.method === 'GET') {
          return sendJson(res, 200, {
            installations: [
              {
                id: 901,
                app_slug: 'eggysh',
                repository_selection: 'selected',
                account: { login: 'mnrendra' }
              },
              {
                id: 902,
                app_slug: 'eggysh',
                repository_selection: 'all',
                account: { login: 'eggysh' }
              },
              {
                id: 903,
                app_slug: 'coderabbitai',
                repository_selection: 'selected',
                account: { login: 'mnrendra' }
              },
              {
                id: 904,
                app_slug: 'coderabbitai',
                repository_selection: 'all',
                account: { login: 'eggysh' }
              },
              {
                id: 905,
                app_slug: 'codecov',
                repository_selection: 'selected',
                account: { login: 'mnrendra' }
              },
              {
                id: 906,
                app_slug: 'codecov',
                repository_selection: 'all',
                account: { login: 'eggysh' }
              }
            ]
          })
        }
        if (
          /^\/user\/installations\/(901|903|905)\/repositories\/(501|503|504)$/.test(url) &&
          req.method === 'PUT'
        ) {
          res.writeHead(204)
          res.end()
          return
        }
        const resolveBareRemote = (repoSlug: string): string => {
          if (repoSlug === 'mnrendra/my-app') return barePersonalRemote
          if (repoSlug === 'mnrendra/auto-cwd-repo') return bareMasterRemote
          if (repoSlug === 'mnrendra/web-ui') return bareWebRemote
          return bareOrgRemote
        }

        if (url === '/repos/mnrendra/my-app' && req.method === 'GET') {
          return sendJson(res, 404, { message: 'Not Found' })
        }
        if (url === '/repos/mnrendra/auto-cwd-repo' && req.method === 'GET') {
          return sendJson(res, 404, { message: 'Not Found' })
        }
        if (url === '/repos/mnrendra/web-ui' && req.method === 'GET') {
          return sendJson(res, 404, { message: 'Not Found' })
        }
        if (url === '/repos/eggysh/org-service' && req.method === 'GET') {
          return sendJson(res, 404, { message: 'Not Found' })
        }
        if (url === '/user/repos' && req.method === 'POST') {
          const requestedName = (body as { name?: string })?.name || 'my-app'
          const isAutoCwd = requestedName === 'auto-cwd-repo'
          const isWeb = requestedName === 'web-ui'
          const remotePath = isAutoCwd
            ? bareMasterRemote
            : isWeb
              ? bareWebRemote
              : barePersonalRemote
          return sendJson(res, 201, {
            id: isAutoCwd ? 503 : isWeb ? 504 : 501,
            node_id: isAutoCwd ? 'R_503' : isWeb ? 'R_504' : 'R_501',
            name: requestedName,
            full_name: `mnrendra/${requestedName}`,
            private: false,
            html_url: `https://github.com/mnrendra/${requestedName}`,
            ssh_url: remotePath,
            clone_url: remotePath,
            default_branch: 'main'
          })
        }
        if (url === '/orgs/eggysh/repos' && req.method === 'POST') {
          return sendJson(res, 201, {
            id: 502,
            node_id: 'R_502',
            name: 'org-service',
            full_name: 'eggysh/org-service',
            private: true,
            html_url: 'https://github.com/eggysh/org-service',
            ssh_url: bareOrgRemote,
            clone_url: bareOrgRemote,
            default_branch: 'main'
          })
        }

        // GitHub Contents API (`PUT /repos/:owner/:repo/contents/README.md`) creates initial Verified commit on bare remote!
        const contentsMatch = url.match(
          /^\/repos\/(mnrendra\/my-app|mnrendra\/auto-cwd-repo|mnrendra\/web-ui|eggysh\/org-service)\/contents\/(.+)$/
        )
        if (contentsMatch && req.method === 'PUT') {
          contentsCommits.push({ url, body })
          const barePath = resolveBareRemote(contentsMatch[1]!)
          const payload = body as { message: string; content: string; branch: string }
          const decoded = Buffer.from(payload.content, 'base64').toString('utf8')
          const sha = commitFileOnBareRemote({
            bareRepoPath: barePath,
            branch: payload.branch,
            filePath: decodeURIComponent(contentsMatch[2]!),
            content: decoded,
            message: payload.message
          })
          return sendJson(res, 201, {
            commit: { sha, verification: { verified: true } }
          })
        }

        if (
          (url === '/repos/mnrendra/my-app' ||
            url === '/repos/mnrendra/auto-cwd-repo' ||
            url === '/repos/mnrendra/web-ui' ||
            url === '/repos/eggysh/org-service') &&
          req.method === 'PATCH'
        ) {
          return sendJson(res, 200, {})
        }

        if (
          url.endsWith('/actions/permissions') ||
          url.endsWith('/actions/permissions/workflow') ||
          url.endsWith('/private-vulnerability-reporting') ||
          url.endsWith('/vulnerability-alerts') ||
          url.endsWith('/automated-security-fixes')
        ) {
          return sendJson(res, 204, null)
        }

        const refMatch = url.match(
          /^\/repos\/(mnrendra\/my-app|mnrendra\/auto-cwd-repo|mnrendra\/web-ui|eggysh\/org-service)\/git\/ref\/heads\/(.+)$/
        )
        if (refMatch && req.method === 'GET') {
          const barePath = resolveBareRemote(refMatch[1]!)
          const branch = decodeURIComponent(refMatch[2]!)
          const sha = execFileSync('git', ['rev-parse', `refs/heads/${branch}`], {
            cwd: barePath,
            encoding: 'utf8'
          }).trim()
          return sendJson(res, 200, { object: { sha } })
        }

        const createRefMatch = url.match(
          /^\/repos\/(mnrendra\/my-app|mnrendra\/auto-cwd-repo|mnrendra\/web-ui|eggysh\/org-service)\/git\/refs$/
        )
        if (createRefMatch && req.method === 'POST') {
          const barePath = resolveBareRemote(createRefMatch[1]!)
          const { ref, sha } = body as { ref: string; sha: string }
          execFileSync('git', ['update-ref', ref, sha], { cwd: barePath })
          return sendJson(res, 201, { ref, object: { sha } })
        }

        if (url.endsWith('/rulesets') && req.method === 'POST') {
          rulesetCalls.push({ url, body })
          return sendJson(res, 201, { id: rulesetCalls.length })
        }

        if (url.endsWith('/issues') && req.method === 'POST') {
          const { title } = body as { title: string }
          return sendJson(res, 201, {
            number: 1,
            node_id: 'I_1',
            title,
            html_url: 'https://github.com/mnrendra/my-app/issues/1'
          })
        }

        if (url === '/graphql' && req.method === 'POST') {
          const gql = body as {
            query: string
            variables?: { input?: { repositoryId?: string; oid: string; name: string } }
          }
          if (gql.query.includes('createLinkedBranch') && gql.variables?.input) {
            const repoId = gql.variables.input.repositoryId
            const barePath =
              repoId === 'R_501'
                ? barePersonalRemote
                : repoId === 'R_503'
                  ? bareMasterRemote
                  : repoId === 'R_504'
                    ? bareWebRemote
                    : bareOrgRemote
            execFileSync(
              'git',
              ['update-ref', `refs/heads/${gql.variables.input.name}`, gql.variables.input.oid],
              { cwd: barePath }
            )
            return sendJson(res, 200, {
              data: {
                createLinkedBranch: {
                  linkedBranch: { ref: { name: gql.variables.input.name } }
                }
              }
            })
          }
          return sendJson(res, 200, { data: { viewer: { login: 'mnrendra' } } })
        }

        sendJson(res, 404, { message: `Unhandled ${req.method} ${url}` })
      },
      async (origin, requests) => {
        // === RUN A: Personal interactive `eggy create` WITHOUT any local SSH/GPG key (succeeds via GitHub API commit!) ===
        const outA: string[] = []
        const errA: string[] = []
        const prompterA = createStaticPrompter({
          'Repository name (max 100 chars, empty = current directory)': 'my-app'
        })

        const codeA = await runCli(['create'], {
          stdout: (l) => outA.push(l),
          stderr: (l) => errA.push(l),
          cwd: workspacePersonal,
          homeDirectory: homeDir,
          sshDir: emptySshDir,
          env: { ...gitTestEnv, GITHUB_API_URL: origin },
          exec: realGitExec,
          prompter: prompterA,
          readGhCliToken: () => TOKEN
        })

        assert.equal(codeA, 0, errA.join('\n'))
        const localPersonalRepo = join(workspacePersonal, 'my-app')

        // Verify repository security & tag rulesets ran IMMEDIATELY after repo creation BEFORE initial `README.md` commit!
        const createRepoIdx = requests.findIndex(
          (r) => r.method === 'POST' && r.url === '/user/repos'
        )
        const hardenPatchIdx = requests.findIndex(
          (r) => r.method === 'PATCH' && r.url === '/repos/mnrendra/my-app'
        )
        const shaPinIdx = requests.findIndex(
          (r) => r.method === 'PUT' && r.url === '/repos/mnrendra/my-app/actions/permissions'
        )
        const workflowPermIdx = requests.findIndex(
          (r) =>
            r.method === 'PUT' && r.url === '/repos/mnrendra/my-app/actions/permissions/workflow'
        )
        const firstTagRulesetIdx = requests.findIndex(
          (r) =>
            r.method === 'POST' &&
            r.url === '/repos/mnrendra/my-app/rulesets' &&
            (r.body as { target?: string })?.target === 'tag'
        )
        const readmeCommitIdx = requests.findIndex(
          (r) => r.method === 'PUT' && r.url === '/repos/mnrendra/my-app/contents/README.md'
        )
        const createDevRefIdx = requests.findIndex(
          (r) => r.method === 'POST' && r.url === '/repos/mnrendra/my-app/git/refs'
        )
        const firstBranchRulesetIdx = requests.findIndex(
          (r) =>
            r.method === 'POST' &&
            r.url === '/repos/mnrendra/my-app/rulesets' &&
            (r.body as { target?: string })?.target === 'branch'
        )
        const appInstallPutIdx = requests.findIndex(
          (r) => r.method === 'PUT' && r.url === '/user/installations/901/repositories/501'
        )
        const createIssueIdx = requests.findIndex(
          (r) => r.method === 'POST' && r.url === '/repos/mnrendra/my-app/issues'
        )

        assert.ok(createRepoIdx >= 0 && createRepoIdx < hardenPatchIdx)
        assert.ok(hardenPatchIdx < readmeCommitIdx)
        assert.ok(shaPinIdx > createRepoIdx && shaPinIdx < readmeCommitIdx)
        assert.ok(workflowPermIdx > createRepoIdx && workflowPermIdx < readmeCommitIdx)
        assert.ok(firstTagRulesetIdx > createRepoIdx && firstTagRulesetIdx < readmeCommitIdx)
        assert.ok(readmeCommitIdx < createDevRefIdx)
        assert.ok(createDevRefIdx < firstBranchRulesetIdx)
        assert.ok(firstBranchRulesetIdx < appInstallPutIdx)
        assert.ok(appInstallPutIdx < createIssueIdx)

        // Verify strictly 1 commit on `main` and `dev`, coming from GitHub Contents API (`README.md`)
        assert.equal(
          execFileSync('git', ['rev-list', '--count', 'main'], {
            cwd: localPersonalRepo,
            encoding: 'utf8'
          }).trim(),
          '1'
        )
        assert.equal(
          execFileSync('git', ['rev-list', '--count', 'dev'], {
            cwd: localPersonalRepo,
            encoding: 'utf8'
          }).trim(),
          '1'
        )

        // Verify `main` commit came from GitHub Contents API (`chore: init commit\n\nInitial commit.`) with non-empty `README.md`
        assert.equal(contentsCommits.length, 1)
        assert.equal(
          (contentsCommits[0]?.body as { message: string }).message,
          'chore: init commit\n\nInitial commit.'
        )
        const decodedInitialReadme = Buffer.from(
          (contentsCommits[0]?.body as { content: string }).content,
          'base64'
        ).toString('utf8')
        assert.match(decodedInitialReadme, /^# my-app/)
        const mainLog = execFileSync('git', ['log', '-1', '--pretty=%B', 'main'], {
          cwd: localPersonalRepo,
          encoding: 'utf8'
        }).trim()
        assert.equal(mainLog, 'chore: init commit\n\nInitial commit.')
        assert.throws(() =>
          execFileSync('git', ['cat-file', '-e', 'main:LICENSE'], {
            cwd: localPersonalRepo,
            stdio: 'ignore'
          })
        )

        // Verify 5 Rulesets: 2 Tag Rulesets first (`phase: 'tags-only'`), then 3 Branch Rulesets (`main` merge-only + signed, `dev/hotfix` squash-only + signed, `release/*` squash-only + signed)
        assert.equal(rulesetCalls.length, 6)
        const semverTagRules = rulesetCalls[0]?.body as {
          target: string
          rules: Array<{ type: string }>
        }
        const floatingTagRules = rulesetCalls[1]?.body as {
          target: string
          rules: Array<{ type: string }>
        }
        const mainRules = (
          rulesetCalls[2]?.body as { rules: Array<{ type: string; parameters?: Record<string, unknown> }> }
        ).rules
        const devRules = (
          rulesetCalls[3]?.body as { rules: Array<{ type: string; parameters?: Record<string, unknown> }> }
        ).rules
        const releaseRules = (
          rulesetCalls[4]?.body as { rules: Array<{ type: string; parameters?: Record<string, unknown> }> }
        ).rules
        assert.ok(releaseRules.some((r) => r.type === 'required_signatures'))
        assert.equal(semverTagRules.target, 'tag')
        assert.ok(semverTagRules.rules.some((r) => r.type === 'non_fast_forward'))
        assert.equal(floatingTagRules.target, 'tag')
        assert.ok(mainRules.some((r) => r.type === 'required_signatures'))
        assert.deepEqual(
          mainRules.find((r) => r.type === 'pull_request')?.parameters?.allowed_merge_methods,
          ['merge']
        )
        assert.ok(devRules.some((r) => r.type === 'required_signatures'))
        assert.equal(devRules.some((r) => r.type === 'required_linear_history'), false)
        assert.deepEqual(
          devRules.find((r) => r.type === 'pull_request')?.parameters?.allowed_merge_methods,
          ['squash']
        )

        // Verify `feat/init-feat` is checked out and contains `README.md` (from main) + single-engine `'app'` mode scaffolding (no duplicate GitOps workflow YAMLs when Eggy App is active!)
        for (const expectedRel of [
          'README.md',
          '.gitignore',
          '.editorconfig',
          '.gitattributes',
          '.coderabbit.yaml',
          'codecov.yml',
          'LICENSE',
          'AGENTS.md',
          'CLAUDE.md',
          'GEMINI.md',
          'CODE_OF_CONDUCT.md',
          'CONTRIBUTING.md',
          'SECURITY.md',
          'SUPPORT.md',
          'eggy/README.md',
          'eggy/AI_AUTOPILOT.md',
          'eggy/PRODUCTION_READINESS.md',
          'eggy/THIRD_PARTY_STACK.md',
          'eggy/FEATURES_SETUP.md',
          'eggy/scaffolding/integrations-blueprint.ts',
          'eggy/scaffolding/unit-and-ui.test.ts',
          'eggy/scaffolding/e2e.spec.ts',
          'eggy/scaffolding/playwright.config.ts',
          'scripts/verify-production-readiness.mjs',
          '.githooks/pre-commit',
          '.githooks/pre-merge-commit',
          '.githooks/reference-transaction',
          '.github/CODEOWNERS',
          '.github/ISSUE_TEMPLATE.md',
          '.github/PULL_REQUEST_TEMPLATE.md',
          '.github/copilot-instructions.md',
          '.github/dependabot.yml',
          '.github/eggy.json',
          '.github/workflows/ci.yml',
          '.github/workflows/codeql.yml'
        ]) {
          assert.equal(
            existsSync(join(localPersonalRepo, expectedRel)),
            true,
            `missing scaffolding file ${expectedRel}`
          )
        }
        assert.equal(
          existsSync(join(localPersonalRepo, '.github/workflows/issue.yml')),
          false,
          'default --eggy eggy uses single-engine app mode without duplicate issue.yml'
        )
        assert.equal(
          (
            JSON.parse(readFileSync(join(localPersonalRepo, '.github/eggy.json'), 'utf8')) as {
              gitopsMode?: string
              projectType?: string
              auth?: {
                googleOAuth?: boolean
                appleOAuth?: boolean
                microsoftOAuth?: boolean
                githubOAuth?: boolean
                passkeys?: boolean
                mfaTotp?: boolean
              }
            }
          ).gitopsMode,
          'app'
        )
        const parsedPersonalEggy = JSON.parse(
          readFileSync(join(localPersonalRepo, '.github/eggy.json'), 'utf8')
        ) as {
          projectType?: string
          auth?: {
            googleOAuth?: boolean
            appleOAuth?: boolean
            microsoftOAuth?: boolean
            githubOAuth?: boolean
            passkeys?: boolean
            mfaTotp?: boolean
          }
        }
        assert.equal(parsedPersonalEggy.projectType, 'fullstack')
        assert.equal(parsedPersonalEggy.auth?.googleOAuth, true)
        assert.equal(parsedPersonalEggy.auth?.appleOAuth, true)
        assert.equal(parsedPersonalEggy.auth?.microsoftOAuth, true)
        assert.equal(parsedPersonalEggy.auth?.githubOAuth, false)
        assert.equal(parsedPersonalEggy.auth?.passkeys, true)
        assert.equal(parsedPersonalEggy.auth?.mfaTotp, true)
        assert.equal(
          existsSync(join(localPersonalRepo, 'eggy/FULLSTACK_APP_BLUEPRINT.md')),
          true
        )
        assert.equal(
          existsSync(join(localPersonalRepo, 'eggy/scaffolding/fullstack-ui-blocks.tsx')),
          true
        )
        assert.match(
          readFileSync(join(localPersonalRepo, 'apps/api/prisma/schema.prisma'), 'utf8'),
          /model UserPasskey/
        )

        const joinedOutA = outA.join('\n')
        assert.match(joinedOutA, /Happy coding on your initial feature \(feat\/init-feat\)/)
        assert.match(joinedOutA, /Signed commits enforced \(main=merge-only, dev\/hotfix=squash-only\)/)
        assert.match(joinedOutA, /Eggy App\s+: eggysh \(installed\)/)
        assert.match(joinedOutA, /CodeRabbit\s+: coderabbitai \[free\] \(installed\)/)
        assert.match(joinedOutA, /Codecov\s+: codecov \[free\] \(installed\)/)
        assert.match(joinedOutA, /Muhammad Rendra \(@mnrendra\) <maintainer@example\.com>/)

        // === RUN B: Organization `--dir .` (preserving pre-existing user files!) + `--gitops-mode app` + SSH signing key + LIVE `.githooks/pre-commit` ===
        writeFileSync(join(workspaceOrgDot, 'README.md'), '# Existing Org Service\n', 'utf8')
        writeFileSync(join(workspaceOrgDot, '.gitignore'), 'custom-dist/\n', 'utf8')
        rulesetCalls.length = 0
        const outB: string[] = []
        const errB: string[] = []
        const codeB = await runCli(
          [
            'create',
            'eggysh/org-service',
            '--dir',
            '.',
            '--private',
            '--dev-branch',
            'development',
            '--bot-reviewer',
            'coderabbit',
            '--gitops-mode',
            'app',
            '--yes',
            '--json'
          ],
          {
            stdout: (l) => outB.push(l),
            stderr: (l) => errB.push(l),
            cwd: workspaceOrgDot,
            homeDirectory: homeDir,
            sshDir: sshDirWithKey,
            env: { ...gitTestEnv, GITHUB_API_URL: origin },
            exec: realGitExec,
            readGhCliToken: () => TOKEN
          }
        )

        assert.equal(codeB, 0, errB.join('\n'))
        const jsonB = JSON.parse(outB.join('\n')) as {
          local_path: string
          gitops_mode: string
          signing_configured: boolean
          branches: { local: string[]; remote: string[]; current: string }
        }
        assert.equal(jsonB.local_path, workspaceOrgDot)
        assert.equal(jsonB.gitops_mode, 'app')
        assert.equal(jsonB.signing_configured, true)
        assert.equal(jsonB.branches.current, 'feat/init-feat')
        assert.ok(jsonB.branches.local.includes('main'))
        assert.ok(jsonB.branches.local.includes('development'))
        assert.equal(existsSync(join(workspaceOrgDot, '.github/workflows/issue.yml')), false)
        assert.equal(existsSync(join(workspaceOrgDot, '.github/CODEOWNERS')), true)
        assert.equal(existsSync(join(workspaceOrgDot, '.gitattributes')), true)
        assert.equal(readFileSync(join(workspaceOrgDot, 'README.md'), 'utf8'), '# Existing Org Service\n')
        assert.equal(readFileSync(join(workspaceOrgDot, '.gitignore'), 'utf8'), 'custom-dist/\n')

        // Test `.githooks/pre-commit` live:
        // 1. Direct commit on `main` MUST be blocked by `.githooks/pre-commit`!
        execFileSync('git', ['checkout', 'main'], { cwd: workspaceOrgDot, env: gitTestEnv })
        writeFileSync(join(workspaceOrgDot, 'bad.txt'), 'direct on main')
        execFileSync('git', ['add', 'bad.txt'], { cwd: workspaceOrgDot, env: gitTestEnv })
        assert.throws(
          () =>
            execFileSync('git', ['commit', '-m', 'chore: bad direct commit'], {
              cwd: workspaceOrgDot,
              env: gitTestEnv,
              stdio: 'pipe'
            }),
          /direct commits to 'main' are blocked/
        )
        execFileSync('git', ['reset', '--hard'], { cwd: workspaceOrgDot, env: gitTestEnv })
        execFileSync('git', ['checkout', 'feat/init-feat'], {
          cwd: workspaceOrgDot,
          env: gitTestEnv
        })

        // 2. Staged secret AND Trojan Source Unicode BiDi characters on `feat/init-feat` MUST be blocked by `.githooks/pre-commit`!
        const fakeSecretFile = join(workspaceOrgDot, 'leak.ts')
        const fakeToken = `ghp_${'a'.repeat(38)}`
        writeFileSync(fakeSecretFile, `export const t = "${fakeToken}"\n`)
        execFileSync('git', ['add', 'leak.ts'], { cwd: workspaceOrgDot, env: gitTestEnv })
        assert.throws(
          () =>
            execFileSync('git', ['commit', '-m', 'feat: accidental leak'], {
              cwd: workspaceOrgDot,
              env: gitTestEnv,
              stdio: 'pipe'
            }),
          /potential secret or credential detected/
        )
        execFileSync('git', ['reset', 'HEAD', 'leak.ts'], { cwd: workspaceOrgDot, env: gitTestEnv })
        unlinkSync(fakeSecretFile)

        const trojanFile = join(workspaceOrgDot, 'bidi.ts')
        writeFileSync(trojanFile, `const access = "user\u202E" // hidden bidi\n`, 'utf8')
        execFileSync('git', ['add', 'bidi.ts'], { cwd: workspaceOrgDot, env: gitTestEnv })
        assert.throws(
          () =>
            execFileSync('git', ['commit', '-m', 'feat: trojan source'], {
              cwd: workspaceOrgDot,
              env: gitTestEnv,
              stdio: 'pipe'
            }),
          /Trojan Source/
        )
        execFileSync('git', ['reset', 'HEAD', 'bidi.ts'], { cwd: workspaceOrgDot, env: gitTestEnv })
        unlinkSync(trojanFile)

        // 3. Clean commit on `feat/init-feat` SUCCEEDS and is automatically SSH-signed (`commit.gpgsign = true`)!
        execFileSync('git', ['add', '-A'], { cwd: workspaceOrgDot, env: gitTestEnv })
        execFileSync('git', ['commit', '-m', 'feat: init feat'], {
          cwd: workspaceOrgDot,
          env: gitTestEnv
        })
        const signedFeatureCommit = execFileSync('git', ['cat-file', '-p', 'HEAD'], {
          cwd: workspaceOrgDot,
          encoding: 'utf8'
        })
        assert.match(signedFeatureCommit, /-----BEGIN SSH SIGNATURE-----/)

        // 4. Local `<devBranch>` (`development`) is locked against ALL local merges (`git merge`, `--ff`, `--ff-only`, `--no-ff`, `--squash`, `main`)!
        execFileSync('git', ['checkout', 'development'], { cwd: workspaceOrgDot, env: gitTestEnv })
        const lockedDevSha = execFileSync('git', ['rev-parse', 'HEAD'], {
          cwd: workspaceOrgDot,
          env: gitTestEnv,
          encoding: 'utf8'
        }).trim()
        for (const forbiddenMergeArgs of [
          ['merge', 'feat/init-feat'],
          ['merge', '--ff', 'feat/init-feat'],
          ['merge', '--ff-only', 'feat/init-feat'],
          ['merge', '--no-ff', 'feat/init-feat'],
          ['merge', '--squash', 'feat/init-feat']
        ]) {
          assert.throws(
            () =>
              execFileSync('git', forbiddenMergeArgs, {
                cwd: workspaceOrgDot,
                env: gitTestEnv,
                stdio: 'pipe'
              }),
            new RegExp('locked|cannot be used together|aborted by hook', 'i'),
            `Expected 'git ${forbiddenMergeArgs.join(' ')}' on development to be rejected`
          )
          try {
            execFileSync('git', ['reset', '--merge'], {
              cwd: workspaceOrgDot,
              env: gitTestEnv,
              stdio: 'ignore'
            })
          } catch {
            // Clean up if index touched
          }
          assert.equal(
            execFileSync('git', ['rev-parse', 'HEAD'], {
              cwd: workspaceOrgDot,
              env: gitTestEnv,
              encoding: 'utf8'
            }).trim(),
            lockedDevSha
          )
        }
        execFileSync('git', ['checkout', 'feat/init-feat'], {
          cwd: workspaceOrgDot,
          env: gitTestEnv
        })

        // === RUN C: Empty repository name defaults to current directory name (`auto-cwd-repo`) + `--eggy none` auto-selects `actions` mode + custom `--main-branch master` ===
        rulesetCalls.length = 0
        const outC: string[] = []
        const errC: string[] = []
        const codeC = await runCli(
          ['create', '--main-branch', 'master', '--eggy', 'none', '--yes', '--json'],
          {
            stdout: (l) => outC.push(l),
            stderr: (l) => errC.push(l),
            cwd: workspaceAutoMaster,
            homeDirectory: homeDir,
            sshDir: emptySshDir,
            env: { ...gitTestEnv, GITHUB_API_URL: origin },
            exec: realGitExec,
            readGhCliToken: () => TOKEN
          }
        )
        assert.equal(codeC, 0, errC.join('\n'))
        const jsonC = JSON.parse(outC.join('\n')) as {
          repository: { name: string; full_name: string }
          local_path: string
          gitops_mode: string
          branches: { local: string[]; remote: string[]; current: string }
        }
        assert.equal(jsonC.repository.name, 'auto-cwd-repo')
        assert.equal(jsonC.repository.full_name, 'mnrendra/auto-cwd-repo')
        assert.equal(jsonC.gitops_mode, 'actions')
        assert.equal(existsSync(join(workspaceAutoMaster, '.github/workflows/issue.yml')), true)
        assert.equal(existsSync(join(workspaceAutoMaster, '.github/workflows/pr.yml')), true)
        assert.equal(existsSync(join(workspaceAutoMaster, '.github/workflows/release.yml')), true)
        assert.equal(existsSync(join(workspaceAutoMaster, '.github/eggy-token-policy.json')), true)
        assert.equal(jsonC.local_path, workspaceAutoMaster)
        assert.equal(jsonC.branches.current, 'feat/init-feat')
        assert.ok(jsonC.branches.local.includes('master'))
        assert.ok(jsonC.branches.local.includes('dev'))
        const masterBranchRuleset = rulesetCalls[2]?.body as {
          conditions: { ref_name: { include: string[] } }
        }
        assert.deepEqual(masterBranchRuleset.conditions.ref_name.include, ['refs/heads/master'])
        assert.match(
          readFileSync(join(workspaceAutoMaster, '.githooks/pre-commit'), 'utf8'),
          /for protected in master dev hotfix release/
        )

        // === RUN D: Invalid `--shadcn-preset` fails fast with zero GitHub mutations; valid `web-frontend` scaffolds & enforces UI Design System in `.githooks/pre-commit` ===
        const beforeInvalidReqCount = requests.length
        const errInvalidPreset: string[] = []
        const invalidCode = await runCli(
          ['create', 'web-ui', '--project-type', 'web-frontend', '--shadcn-preset', 'bzzzzzzzzz', '--yes'],
          {
            stdout: () => {},
            stderr: (l) => errInvalidPreset.push(l),
            cwd: workspaceWeb,
            homeDirectory: homeDir,
            sshDir: emptySshDir,
            env: { ...gitTestEnv, GITHUB_API_URL: origin },
            exec: realGitExec,
            readGhCliToken: () => TOKEN
          }
        )
        assert.equal(invalidCode, 1)
        assert.equal(requests.length, beforeInvalidReqCount)
        assert.match(errInvalidPreset.join('\n'), /Invalid shadcn preset token/)

        const outD: string[] = []
        const errD: string[] = []
        const codeD = await runCli(
          [
            'create',
            'web-ui',
            '--project-type',
            'fullstack',
            '--shadcn-preset',
            'b44FiwNyC',
            '--yes',
            '--json'
          ],
          {
            stdout: (l) => outD.push(l),
            stderr: (l) => errD.push(l),
            cwd: workspaceWeb,
            homeDirectory: homeDir,
            sshDir: sshDirWithKey,
            env: { ...gitTestEnv, GITHUB_API_URL: origin },
            exec: realGitExec,
            readGhCliToken: () => TOKEN
          }
        )
        assert.equal(codeD, 0, errD.join('\n'))
        const jsonD = JSON.parse(outD.join('\n')) as {
          project_type: string
          shadcn: { presetCode: string; rtl: boolean; pointer: boolean; monorepo: boolean }
          shadcn_init_command: string
          backend: {
            framework: string
            packageManager: string
            monorepo: boolean
            database: string
            orm: string
            databaseProvider: string
            deployment: string
          }
          nestjs_init_command: string
        }
        assert.equal(jsonD.project_type, 'fullstack')
        assert.equal(jsonD.shadcn.presetCode, 'b44FiwNyC')
        assert.equal(jsonD.shadcn.rtl, false)
        assert.equal(jsonD.shadcn.pointer, true)
        assert.equal(jsonD.shadcn.monorepo, true)
        assert.equal(
          jsonD.shadcn_init_command,
          'pnpm dlx shadcn@latest init --preset b44FiwNyC --template next --monorepo --pointer'
        )
        assert.equal(jsonD.backend.framework, 'nestjs')
        assert.equal(jsonD.backend.packageManager, 'pnpm')
        assert.equal(jsonD.backend.monorepo, true)
        assert.equal(jsonD.backend.database, 'postgres')
        assert.equal(jsonD.backend.orm, 'prisma')
        assert.equal(jsonD.backend.databaseProvider, 'supabase')
        assert.equal(jsonD.backend.deployment, 'vercel')
        assert.equal(
          jsonD.nestjs_init_command,
          'pnpm dlx @nestjs/cli@latest new apps/api --package-manager pnpm --strict --skip-git'
        )

        const localWebRepo = join(workspaceWeb, 'web-ui')
        for (const webFile of [
          'eggy/README.md',
          'eggy/AI_AUTOPILOT.md',
          'eggy/THIRD_PARTY_STACK.md',
          'eggy/FEATURES_SETUP.md',
          'eggy/DESIGN_SYSTEM.md',
          'eggy/NEXTJS_BEST_PRACTICES.md',
          'eggy/BACKEND_ARCHITECTURE.md',
          'eggy/PRODUCTION_READINESS.md',
          'eggy/scaffolding/integrations-blueprint.ts',
          'eggy/scaffolding/unit-and-ui.test.ts',
          'eggy/scaffolding/e2e.spec.ts',
          'eggy/scaffolding/playwright.config.ts',
          'pnpm-workspace.yaml',
          'nest-cli.json',
          'scripts/verify-design-system.mjs',
          'scripts/verify-nextjs-best-practices.mjs',
          'scripts/verify-backend-architecture.mjs',
          'scripts/verify-production-readiness.mjs',
          'apps/web/AGENTS.md',
          'apps/api/AGENTS.md',
          'apps/api/prisma/schema.prisma',
          'apps/api/prisma.config.ts',
          'apps/api/vercel.json',
          'packages/ui/AGENTS.md'
        ]) {
          assert.equal(existsSync(join(localWebRepo, webFile)), true, `missing ${webFile}`)
        }

        // Verify `.githooks/pre-commit` blocks committing `package-lock.json` (pnpm-only backend/UI enforcement)!
        writeFileSync(join(localWebRepo, 'package-lock.json'), '{}\n', 'utf8')
        execFileSync('git', ['add', 'package-lock.json'], {
          cwd: localWebRepo,
          env: gitTestEnv
        })
        assert.throws(
          () =>
            execFileSync('git', ['commit', '-m', 'chore: forbidden npm lockfile'], {
              cwd: localWebRepo,
              env: gitTestEnv,
              stdio: 'pipe'
            }),
          /forbidden lockfile(?: detected)?; use pnpm exclusively/i
        )
        execFileSync('git', ['reset', 'HEAD', 'package-lock.json'], {
          cwd: localWebRepo,
          env: gitTestEnv
        })
        unlinkSync(join(localWebRepo, 'package-lock.json'))

        // Verify `.githooks/pre-commit` blocks committing a non-compliant raw `<button>` UI component!
        mkdirSync(join(localWebRepo, 'apps/web/components'), { recursive: true })
        const badUiComponent = join(localWebRepo, 'apps/web/components/Rogue.tsx')
        writeFileSync(badUiComponent, 'export const Rogue = () => <button>Click</button>\n', 'utf8')
        execFileSync('git', ['add', 'apps/web/components/Rogue.tsx'], {
          cwd: localWebRepo,
          env: gitTestEnv
        })
        assert.throws(
          () =>
            execFileSync('git', ['commit', '-m', 'feat: rogue button'], {
              cwd: localWebRepo,
              env: gitTestEnv,
              stdio: 'pipe'
            }),
          /raw HTML control '<button>' is forbidden/
        )
        execFileSync('git', ['reset', 'HEAD', 'apps/web/components/Rogue.tsx'], {
          cwd: localWebRepo,
          env: gitTestEnv
        })
        unlinkSync(badUiComponent)

        // Clean commit on `feat/init-feat` passes `.githooks/pre-commit` (including `verify-design-system.mjs`)!
        execFileSync('git', ['add', '-A'], { cwd: localWebRepo, env: gitTestEnv })
        execFileSync('git', ['commit', '-m', 'feat: init feat'], {
          cwd: localWebRepo,
          env: gitTestEnv
        })
      }
    )
  } finally {
    rmSync(sandboxDir, { recursive: true, force: true })
  }
})

test('Full Governed eggy create E2E: Issue #1 chore: init commit -> Issue #2 feat: init scaff -> runnable app + local tests -> Draft PR -> CI & CodeRabbit -> Signed Squash Merge -> Issue #3 feat: init feat -> branch prune & 0 daemon', async () => {
  const sandboxDir = mkdtempSync(join(tmpdir(), 'eggy-governed-create-'))
  const bareRemote = join(sandboxDir, 'remote.git')
  const workspaceDir = join(sandboxDir, 'workspace')
  const homeDir = join(sandboxDir, 'home')
  const sshDir = join(sandboxDir, 'ssh')
  mkdirSync(workspaceDir, { recursive: true })
  mkdirSync(homeDir, { recursive: true })
  mkdirSync(sshDir, { recursive: true })
  execFileSync('git', ['init', '--bare', '--initial-branch=main', bareRemote])

  const gitTestEnv: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: homeDir,
    GIT_CONFIG_NOSYSTEM: '1',
    GITHUB_STATUS_URL: ''
  }

  const realGitExec = (
    cmd: string,
    args: string[],
    opts?: { cwd?: string; env?: NodeJS.ProcessEnv }
  ): string => {
    if (cmd === 'gh' && args[0] === '--version') return 'gh version 2.60.0'
    if (cmd === 'pnpm' && args[0] === '--version') return '12.26.0'
    if (cmd === 'node' && args[0] === '--version') return process.version
    return execFileSync(cmd, args, {
      cwd: opts?.cwd,
      env: opts?.env ?? gitTestEnv,
      encoding: 'utf8'
    })
  }

  const createdIssues: Array<{ number: number; title: string; state: string; assignees: string[] }> = []
  const createdPrs: Array<{
    number: number
    nodeId: string
    title: string
    head: string
    base: string
    draft: boolean
    merged: boolean
    mergeMethod?: string
    commitTitle?: string
  }> = []

  const resolveBareSha = (branch: string): string | null => {
    try {
      return execFileSync('git', ['rev-parse', '--verify', `refs/heads/${branch}`], {
        cwd: bareRemote,
        env: gitTestEnv,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore']
      }).trim()
    } catch {
      return null
    }
  }

  const squashMergeBare = (headBranch: string, baseBranch: string, commitTitle: string): string => {
    const tmpMerge = mkdtempSync(join(tmpdir(), 'eggy-gov-squash-'))
    try {
      execFileSync('git', ['clone', '--branch', baseBranch, bareRemote, tmpMerge], {
        env: gitTestEnv,
        stdio: 'ignore'
      })
      execFileSync('git', ['config', 'user.name', 'GitHub Web Flow'], {
        cwd: tmpMerge,
        env: gitTestEnv
      })
      execFileSync('git', ['config', 'user.email', 'noreply@github.com'], {
        cwd: tmpMerge,
        env: gitTestEnv
      })
      execFileSync('git', ['fetch', 'origin', headBranch], {
        cwd: tmpMerge,
        env: gitTestEnv,
        stdio: 'ignore'
      })
      execFileSync('git', ['merge', '--squash', 'FETCH_HEAD'], {
        cwd: tmpMerge,
        env: gitTestEnv,
        stdio: 'ignore'
      })
      execFileSync('git', ['commit', '-m', commitTitle], {
        cwd: tmpMerge,
        env: gitTestEnv,
        stdio: 'ignore'
      })
      const sha = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: tmpMerge,
        env: gitTestEnv,
        encoding: 'utf8'
      }).trim()
      execFileSync('git', ['push', 'origin', `HEAD:${baseBranch}`], {
        cwd: tmpMerge,
        env: gitTestEnv,
        stdio: 'ignore'
      })
      return sha
    } finally {
      rmSync(tmpMerge, { recursive: true, force: true })
    }
  }

  try {
    await withMockGitHub(
      (req, res, rawBody) => {
        const url = req.url || '/'
        const method = req.method || 'GET'
        const body = (rawBody ?? {}) as Record<string, unknown>

        if (url === '/rate_limit') {
          return sendJson(res, 200, { resources: {} }, { 'x-oauth-scopes': 'repo, read:org, workflow' })
        }
        if (url === '/user') {
          return sendJson(
            res,
            200,
            { login: 'mnrendra', id: 7, name: 'Muhammad Rendra', email: 'maintainer@example.com', type: 'User' },
            { 'x-oauth-scopes': 'repo, read:org, workflow' }
          )
        }
        if (url === '/user/emails') {
          return sendJson(res, 200, [{ email: 'maintainer@example.com', primary: true, verified: true }])
        }
        if (url === '/users/mnrendra') {
          return sendJson(res, 200, { login: 'mnrendra', id: 7, type: 'User' })
        }
        if (url === '/user/keys' && method === 'GET') {
          return sendJson(res, 200, [])
        }
        if (url === '/user/ssh_signing_keys') {
          return method === 'GET' ? sendJson(res, 200, []) : sendJson(res, 201, { id: 1 })
        }
        if (url === '/repos/mnrendra/gov-app' && method === 'GET') {
          return sendJson(res, 404, { message: 'Not Found' })
        }
        if (url === '/user/repos' && method === 'POST') {
          return sendJson(res, 201, {
            id: 777,
            node_id: 'R_777',
            name: 'gov-app',
            full_name: 'mnrendra/gov-app',
            private: false,
            html_url: 'https://github.com/mnrendra/gov-app',
            ssh_url: bareRemote,
            clone_url: bareRemote,
            default_branch: 'main'
          })
        }
        if (url === '/repos/mnrendra/gov-app' && method === 'PATCH') {
          return sendJson(res, 200, { ok: true })
        }
        if (
          url.startsWith('/repos/mnrendra/gov-app/actions/permissions') ||
          url.endsWith('/vulnerability-alerts') ||
          url.endsWith('/automated-security-fixes') ||
          url.endsWith('/private-vulnerability-reporting')
        ) {
          return sendJson(res, 200, { ok: true })
        }
        if (url === '/repos/mnrendra/gov-app/rulesets') {
          return method === 'GET' ? sendJson(res, 200, []) : sendJson(res, 201, { id: 1 })
        }
        if (url.startsWith('/apps/')) {
          return sendJson(res, 200, { id: 99, slug: url.slice('/apps/'.length) })
        }
        if (url.startsWith('/user/installations')) {
          return method === 'GET'
            ? sendJson(res, 200, { installations: [] })
            : sendJson(res, 204, {})
        }
        if (url === '/repos/mnrendra/gov-app/contents/README.md' && method === 'PUT') {
          const decoded = Buffer.from(String(body.content || ''), 'base64').toString('utf8')
          const sha = commitFileOnBareRemote({
            bareRepoPath: bareRemote,
            branch: String(body.branch || 'main'),
            filePath: 'README.md',
            content: decoded,
            message: String(body.message || 'chore: init commit')
          })
          return sendJson(res, 201, {
            commit: { sha, verification: { verified: true } }
          })
        }
        const refGet = url.match(/^\/repos\/mnrendra\/gov-app\/git\/ref\/heads\/(.+)$/)
        if (refGet && method === 'GET') {
          const br = decodeURIComponent(refGet[1]!)
          const sha = resolveBareSha(br)
          if (!sha) return sendJson(res, 404, { message: 'Not Found' })
          return sendJson(res, 200, { ref: `refs/heads/${br}`, object: { sha } })
        }
        if (url === '/repos/mnrendra/gov-app/git/refs' && method === 'POST') {
          const refStr = String(body.ref || '')
          const sha = String(body.sha || '')
          execFileSync('git', ['update-ref', refStr, sha], { cwd: bareRemote, env: gitTestEnv })
          return sendJson(res, 201, { ref: refStr, object: { sha } })
        }
        const refPatch = url.match(/^\/repos\/mnrendra\/gov-app\/git\/refs\/heads\/(.+)$/)
        if (refPatch && method === 'PATCH') {
          const br = decodeURIComponent(refPatch[1]!)
          const sha = String(body.sha || '')
          execFileSync('git', ['update-ref', `refs/heads/${br}`, sha], {
            cwd: bareRemote,
            env: gitTestEnv
          })
          return sendJson(res, 200, { ref: `refs/heads/${br}`, object: { sha } })
        }
        if (url === '/repos/mnrendra/gov-app/releases' && method === 'POST') {
          return sendJson(res, 201, {
            id: 1,
            tag_name: String(body.tag_name || 'v0.0.1'),
            html_url: `https://github.com/mnrendra/gov-app/releases/tag/${String(body.tag_name || 'v0.0.1')}`
          })
        }
        const refDel = url.match(/^\/repos\/mnrendra\/gov-app\/git\/refs\/heads\/(.+)$/)
        if (refDel && method === 'DELETE') {
          const br = decodeURIComponent(refDel[1]!)
          try {
            execFileSync('git', ['branch', '-D', br], {
              cwd: bareRemote,
              env: gitTestEnv,
              stdio: 'ignore'
            })
          } catch {
            // already deleted
          }
          return sendJson(res, 204, {})
        }
        if (url === '/repos/mnrendra/gov-app/issues' && method === 'POST') {
          const num = createdIssues.length + 1
          const assignees = Array.isArray(body.assignees) ? (body.assignees as string[]) : []
          createdIssues.push({
            number: num,
            title: String(body.title || ''),
            state: 'open',
            assignees
          })
          return sendJson(res, 201, {
            number: num,
            node_id: `I_${num}`,
            title: String(body.title || ''),
            html_url: `https://github.com/mnrendra/gov-app/issues/${num}`
          })
        }
        const issuePatch = url.match(/^\/repos\/mnrendra\/gov-app\/issues\/(\d+)$/)
        if (issuePatch && method === 'PATCH') {
          const found = createdIssues.find((i) => i.number === Number(issuePatch[1]))
          if (found && typeof body.state === 'string') found.state = body.state
          return sendJson(res, 200, found ?? {})
        }
        if (/^\/repos\/mnrendra\/gov-app\/issues\/\d+\/assignees$/.test(url) && method === 'POST') {
          return sendJson(res, 201, { ok: true })
        }
        if (url.startsWith('/repos/mnrendra/gov-app/pulls') && method === 'GET') {
          const openList = createdPrs
            .filter((p) => !p.merged)
            .map((p) => ({
              number: p.number,
              node_id: p.nodeId,
              title: p.title,
              draft: p.draft,
              html_url: `https://github.com/mnrendra/gov-app/pull/${p.number}`,
              head: { ref: p.head, sha: resolveBareSha(p.head) || '' },
              base: { ref: p.base }
            }))
          return sendJson(res, 200, openList)
        }
        if (url === '/repos/mnrendra/gov-app/pulls' && method === 'POST') {
          const num = createdPrs.length + 10
          const pr = {
            number: num,
            nodeId: `PR_${num}`,
            title: String(body.title || ''),
            head: String(body.head || ''),
            base: String(body.base || ''),
            draft: Boolean(body.draft),
            merged: false
          }
          createdPrs.push(pr)
          return sendJson(res, 201, {
            number: pr.number,
            node_id: pr.nodeId,
            title: pr.title,
            draft: pr.draft,
            html_url: `https://github.com/mnrendra/gov-app/pull/${pr.number}`,
            head: { ref: pr.head, sha: resolveBareSha(pr.head) || '' },
            base: { ref: pr.base }
          })
        }
        const prPatch = url.match(/^\/repos\/mnrendra\/gov-app\/pulls\/(\d+)$/)
        if (prPatch && (method === 'PATCH' || method === 'GET')) {
          const found = createdPrs.find((p) => p.number === Number(prPatch[1]))
          if (found && method === 'PATCH' && typeof body.draft === 'boolean') {
            found.draft = body.draft
          }
          return sendJson(res, 200, {
            number: found?.number ?? 10,
            draft: found?.draft ?? false,
            mergeable: true,
            mergeable_state: 'clean'
          })
        }
        const prMerge = url.match(/^\/repos\/mnrendra\/gov-app\/pulls\/(\d+)\/merge$/)
        if (prMerge && method === 'PUT') {
          const found = createdPrs.find((p) => p.number === Number(prMerge[1]))!
          found.mergeMethod = String(body.merge_method || '')
          found.commitTitle = String(body.commit_title || '')
          const sha = squashMergeBare(found.head, found.base, found.commitTitle)
          found.merged = true
          return sendJson(res, 200, { merged: true, sha })
        }
        if (url.includes('/check-runs')) {
          return sendJson(res, 200, {
            check_runs: [
              { name: 'validate', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
              { name: 'codecov/patch', status: 'completed', conclusion: 'success', app: { slug: 'codecov' } }
            ]
          })
        }
        if (url.includes('/status')) {
          return sendJson(res, 200, { statuses: [] })
        }
        if (/^\/repos\/mnrendra\/gov-app\/pulls\/\d+\/reviews/.test(url)) {
          return sendJson(res, 200, [
            { state: 'APPROVED', body: 'LGTM', user: { login: 'coderabbitai[bot]', type: 'Bot' } }
          ])
        }
        if (/^\/repos\/mnrendra\/gov-app\/issues\/\d+\/comments/.test(url)) {
          return method === 'POST' ? sendJson(res, 201, { id: 1 }) : sendJson(res, 200, [])
        }
        if (url === '/graphql' && method === 'POST') {
          const gql = body as {
            query: string
            variables?: {
              pullRequestId?: string
              input?: { oid: string; name: string }
            }
          }
          if (gql.query.includes('createLinkedBranch') && gql.variables?.input) {
            execFileSync(
              'git',
              ['update-ref', `refs/heads/${gql.variables.input.name}`, gql.variables.input.oid],
              { cwd: bareRemote, env: gitTestEnv }
            )
            return sendJson(res, 200, {
              data: {
                createLinkedBranch: {
                  linkedBranch: { ref: { name: gql.variables.input.name } }
                }
              }
            })
          }
          if (gql.query.includes('markPullRequestReadyForReview')) {
            const pr = createdPrs.find((p) => p.nodeId === gql.variables?.pullRequestId)
            if (pr) pr.draft = false
            return sendJson(res, 200, {
              data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } }
            })
          }
          return sendJson(res, 200, {
            data: { repository: { id: 'R_777', pullRequest: { reviewThreads: { nodes: [] } } } }
          })
        }

        return sendJson(res, 404, { message: `Unhandled ${method} ${url}` })
      },
      async (origin) => {
        const out: string[] = []
        const err: string[] = []
        const exitCode = await runCli(
          [
            'create',
            'mnrendra/gov-app',
            '--domain',
            'govapp.io',
            '--phone',
            '0812 3456 7890',
            '--yes',
            '--json'
          ],
          {
            stdout: (l) => out.push(l),
            stderr: (l) => err.push(l),
            cwd: workspaceDir,
            homeDirectory: homeDir,
            sshDir,
            env: { ...gitTestEnv, GITHUB_API_URL: origin, GITHUB_GRAPHQL_URL: `${origin}/graphql` },
            exec: realGitExec,
            readGhCliToken: () => TOKEN
          }
        )

        assert.equal(exitCode, 0, err.join('\n'))
        const parsed = JSON.parse(out.join('\n')) as {
          project_type: string
          local_tests_verified: boolean
          domains: { production: string; staging: string; development: string }
          init_project_pull_request: { number: number; merged: boolean }
          branches: { local: string[]; current: string }
        }

        assert.equal(parsed.project_type, 'fullstack')
        assert.equal(parsed.local_tests_verified, true)
        assert.deepEqual(parsed.domains, {
          production: 'govapp.io',
          staging: 'stg.govapp.io',
          development: 'dev.govapp.io'
        })
        assert.equal(parsed.init_project_pull_request.merged, true)

        // Verify all 5 governed Day-0 Issues: #1 `chore: init commit` (closed), #2 `feat: init scaff` (closed), #3 `release: v0.0.1` (closed), #4 `feat: init feat` (open & assigned to user), #5 `chore: dependabot` (open pool issue)
        assert.equal(createdIssues.length, 5)
        assert.equal(createdIssues[0]?.title, 'chore: init commit')
        assert.equal(createdIssues[0]?.state, 'closed')
        assert.equal(createdIssues[1]?.title, 'feat: init scaff')
        assert.equal(createdIssues[1]?.state, 'closed')
        assert.equal(createdIssues[2]?.title, 'release: v0.0.1')
        assert.equal(createdIssues[2]?.state, 'closed')
        assert.equal(createdIssues[3]?.title, 'feat: init feat')
        assert.equal(createdIssues[3]?.state, 'open')
        assert.equal(createdIssues[4]?.title, 'chore: dependabot')
        assert.equal(createdIssues[4]?.state, 'open')

        // Verify PR #1 `feat/init-scaff -> dev` was Squash-Merged AND PR #2 `release/v0.0.1 -> main` was Merge-Committed (Option B Day-0 prod + dev live)!
        assert.equal(createdPrs.length, 2)
        assert.equal(createdPrs[0]?.head, 'feat/init-scaff')
        assert.equal(createdPrs[0]?.base, 'dev')
        assert.equal(createdPrs[0]?.mergeMethod, 'squash')
        assert.equal(createdPrs[0]?.commitTitle, `feat: init scaff (#${createdPrs[0]?.number})`)
        assert.equal(createdPrs[1]?.head, 'release/v0.0.1')
        assert.equal(createdPrs[1]?.base, 'main')
        assert.equal(createdPrs[1]?.mergeMethod, 'merge')
        assert.equal(createdPrs[1]?.commitTitle, `release: v0.0.1 (#${createdPrs[1]?.number})`)

        // Verify merged local `feat/init-scaff` branch was pruned and current branch is `feat/init-feat`!
        assert.equal(parsed.branches.current, 'feat/init-feat')
        assert.equal(
          parsed.branches.local.includes('feat/init-scaff'),
          false,
          'Merged local feat/init-scaff branch must be pruned after sync'
        )

        // Verify `.env` was auto-bootstrapped with a 64-hex cryptographic `AUTH_SECRET` AND excluded via `.git/info/exclude` so working tree stays 100% clean!
        const createdLocalDir = join(workspaceDir, 'gov-app')
        assert.equal(existsSync(join(createdLocalDir, '.env')), true)
        const envText = readFileSync(join(createdLocalDir, '.env'), 'utf8')
        assert.match(envText, /^AUTH_SECRET=[0-9a-f]{64}$/m)
        const porcelainAfterCreate = execFileSync('git', ['status', '--porcelain'], {
          cwd: createdLocalDir,
          env: gitTestEnv,
          encoding: 'utf8'
        }).trim()
        assert.equal(porcelainAfterCreate, '', 'Auto-bootstrapped .env must never dirty git status')

        // Verify Option B aligned local `main`, local `dev`, `feat/init-feat`, and tag `v0.0.1` to the exact baseline commit
        const tagV001Sha = execFileSync('git', ['rev-list', '-n', '1', 'v0.0.1'], {
          cwd: createdLocalDir,
          env: gitTestEnv,
          encoding: 'utf8'
        }).trim()
        const localMainSha = execFileSync('git', ['rev-parse', 'main'], {
          cwd: createdLocalDir,
          env: gitTestEnv,
          encoding: 'utf8'
        }).trim()
        const localDevSha = execFileSync('git', ['rev-parse', 'dev'], {
          cwd: createdLocalDir,
          env: gitTestEnv,
          encoding: 'utf8'
        }).trim()
        assert.equal(localMainSha, tagV001Sha)
        assert.equal(localDevSha, tagV001Sha)

        // Verify `.githooks/pre-push` blocks direct developer pushes of new commits to protected `main` / `dev` branches & SemVer tags
        execFileSync('git', ['commit', '--allow-empty', '-m', 'feat: attempt direct push to main'], {
          cwd: createdLocalDir,
          env: gitTestEnv,
          encoding: 'utf8'
        })
        assert.throws(
          () =>
            execFileSync('git', ['push', 'origin', 'HEAD:main'], {
              cwd: createdLocalDir,
              env: gitTestEnv,
              encoding: 'utf8'
            }),
          /direct push to protected branch 'main' is blocked/
        )

        // Verify `--hash sha-256` fails fast before touching GitHub API
        const sha256Err: string[] = []
        const sha256Code = await runCli(['create', 'bad-sha256-repo', '--hash', 'sha-256', '--yes'], {
          stdout: () => {},
          stderr: (l) => sha256Err.push(l),
          cwd: workspaceDir,
          env: { ...gitTestEnv, GITHUB_API_URL: origin, GITHUB_GRAPHQL_URL: `${origin}/graphql` },
          exec: realGitExec,
          readGhCliToken: () => TOKEN
        })
        assert.equal(sha256Code, 1)
        assert.match(sha256Err.join('\n'), /support 'sha-1' Git object format only/)
      }
    )
  } finally {
    rmSync(sandboxDir, { recursive: true, force: true })
  }
})

test('eggy create --async delegates Draft PR #1 CI & Auto-Merge to background cloud and checks out feat/init-feat immediately', async () => {
  const sandboxDir = mkdtempSync(join(tmpdir(), 'eggy-cli-async-create-'))
  const homeDir = join(sandboxDir, 'home')
  const sshDir = join(sandboxDir, 'empty-ssh')
  const workspaceDir = join(homeDir, 'Projects')
  const bareRemote = join(sandboxDir, 'remote-async.git')
  mkdirSync(workspaceDir, { recursive: true })
  mkdirSync(sshDir, { recursive: true })
  mkdirSync(bareRemote, { recursive: true })
  execFileSync('git', ['init', '--bare', bareRemote])

  const gitTestEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null'
  }
  const realGitExec = (
    cmd: string,
    args: string[],
    opts?: { cwd?: string; env?: NodeJS.ProcessEnv }
  ): string => {
    if (cmd === 'gh' && args[0] === '--version') return 'gh version 2.60.0'
    if (cmd === 'pnpm' && args[0] === '--version') return '12.26.0'
    if (cmd === 'node' && args[0] === '--version') return process.version
    return execFileSync(cmd, args, {
      cwd: opts?.cwd,
      env: opts?.env ?? gitTestEnv,
      encoding: 'utf8'
    })
  }
  const resolveBareSha = (branch: string): string | null => {
    try {
      return execFileSync('git', ['rev-parse', '--verify', `refs/heads/${branch}`], {
        cwd: bareRemote,
        env: gitTestEnv,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore']
      }).trim()
    } catch {
      return null
    }
  }

  let checkRunsQueried = 0
  let mergeCalled = 0

  try {
    await withMockGitHub(
      (req, res, rawBody) => {
        const url = req.url || '/'
        const method = req.method || 'GET'
        const body = (rawBody ?? {}) as Record<string, unknown>

        if (url === '/rate_limit') {
          return sendJson(res, 200, { resources: {} }, { 'x-oauth-scopes': 'repo, read:org, workflow' })
        }
        if (url === '/user') {
          return sendJson(
            res,
            200,
            { login: 'mnrendra', id: 7, name: 'Muhammad Rendra', email: 'maintainer@example.com', type: 'User' },
            { 'x-oauth-scopes': 'repo, read:org, workflow' }
          )
        }
        if (url === '/user/emails') {
          return sendJson(res, 200, [{ email: 'maintainer@example.com', primary: true, verified: true }])
        }
        if (url === '/users/mnrendra') {
          return sendJson(res, 200, { login: 'mnrendra', id: 7, type: 'User' })
        }
        if (url === '/user/keys' || url === '/user/ssh_signing_keys') {
          return sendJson(res, 200, [])
        }
        if (url === '/repos/mnrendra/async-app' && method === 'GET') {
          return sendJson(res, 404, { message: 'Not Found' })
        }
        if (url === '/user/repos' && method === 'POST') {
          return sendJson(res, 201, {
            id: 888,
            node_id: 'R_888',
            name: 'async-app',
            full_name: 'mnrendra/async-app',
            private: false,
            html_url: 'https://github.com/mnrendra/async-app',
            ssh_url: bareRemote,
            clone_url: bareRemote,
            default_branch: 'main'
          })
        }
        if (
          url === '/repos/mnrendra/async-app' ||
          url.startsWith('/repos/mnrendra/async-app/actions/permissions') ||
          url.endsWith('/vulnerability-alerts') ||
          url.endsWith('/automated-security-fixes') ||
          url.endsWith('/private-vulnerability-reporting')
        ) {
          return sendJson(res, 200, { ok: true })
        }
        if (url === '/repos/mnrendra/async-app/rulesets') {
          return method === 'GET' ? sendJson(res, 200, []) : sendJson(res, 201, { id: 1 })
        }
        if (url.startsWith('/apps/')) {
          return sendJson(res, 200, { id: 99, slug: url.slice('/apps/'.length) })
        }
        if (url.startsWith('/user/installations')) {
          return method === 'GET'
            ? sendJson(res, 200, {
                installations: [
                  {
                    id: 901,
                    app_id: 99,
                    app_slug: 'eggysh',
                    repository_selection: 'all',
                    account: { login: 'mnrendra' }
                  }
                ]
              })
            : sendJson(res, 204, {})
        }
        if (url === '/repos/mnrendra/async-app/contents/README.md' && method === 'PUT') {
          const decoded = Buffer.from(String(body.content || ''), 'base64').toString('utf8')
          const sha = commitFileOnBareRemote({
            bareRepoPath: bareRemote,
            branch: String(body.branch || 'main'),
            filePath: 'README.md',
            content: decoded,
            message: String(body.message || 'chore: init commit')
          })
          return sendJson(res, 201, { commit: { sha, verification: { verified: true } } })
        }
        const refGet = url.match(/^\/repos\/mnrendra\/async-app\/git\/ref\/heads\/(.+)$/)
        if (refGet && method === 'GET') {
          const br = decodeURIComponent(refGet[1]!)
          const sha = resolveBareSha(br)
          if (!sha) return sendJson(res, 404, { message: 'Not Found' })
          return sendJson(res, 200, { ref: `refs/heads/${br}`, object: { sha } })
        }
        if (url === '/repos/mnrendra/async-app/git/refs' && method === 'POST') {
          const refStr = String(body.ref || '')
          const sha = String(body.sha || '')
          execFileSync('git', ['update-ref', refStr, sha], { cwd: bareRemote, env: gitTestEnv })
          return sendJson(res, 201, { ref: refStr, object: { sha } })
        }
        if (url === '/repos/mnrendra/async-app/issues' && method === 'POST') {
          return sendJson(res, 201, {
            number: 3,
            node_id: 'I_3',
            title: String(body.title || ''),
            html_url: 'https://github.com/mnrendra/async-app/issues/3'
          })
        }
        if (/^\/repos\/mnrendra\/async-app\/issues\/\d+/.test(url)) {
          return sendJson(res, 200, { ok: true })
        }
        if (url.startsWith('/repos/mnrendra/async-app/pulls') && method === 'GET') {
          return sendJson(res, 200, [])
        }
        if (url === '/repos/mnrendra/async-app/pulls' && method === 'POST') {
          return sendJson(res, 201, {
            number: 11,
            node_id: 'PR_11',
            title: String(body.title || ''),
            draft: true,
            html_url: 'https://github.com/mnrendra/async-app/pull/11'
          })
        }
        if (url.includes('/check-runs')) {
          checkRunsQueried += 1
          return sendJson(res, 200, { check_runs: [] })
        }
        if (url.endsWith('/merge')) {
          mergeCalled += 1
          return sendJson(res, 200, { merged: true, sha: 'abc' })
        }
        if (url === '/graphql' && method === 'POST') {
          const gql = body as {
            query: string
            variables?: { input?: { oid: string; name: string } }
          }
          if (gql.query.includes('createLinkedBranch') && gql.variables?.input) {
            execFileSync(
              'git',
              ['update-ref', `refs/heads/${gql.variables.input.name}`, gql.variables.input.oid],
              { cwd: bareRemote, env: gitTestEnv }
            )
            return sendJson(res, 200, {
              data: {
                createLinkedBranch: {
                  linkedBranch: { ref: { name: gql.variables.input.name } }
                }
              }
            })
          }
          return sendJson(res, 200, { data: { viewer: { login: 'mnrendra' } } })
        }
        return sendJson(res, 404, { message: `Unhandled ${method} ${url}` })
      },
      async (origin) => {
        const out: string[] = []
        const err: string[] = []
        const exitCode = await runCli(
          ['create', 'mnrendra/async-app', '--project-type', 'cli', '--async', '--yes', '--json'],
          {
            stdout: (l) => out.push(l),
            stderr: (l) => err.push(l),
            cwd: workspaceDir,
            homeDirectory: homeDir,
            sshDir,
            env: { ...gitTestEnv, GITHUB_API_URL: origin, GITHUB_GRAPHQL_URL: `${origin}/graphql` },
            exec: realGitExec,
            readGhCliToken: () => TOKEN
          }
        )
        assert.equal(exitCode, 0, err.join('\n'))
        assert.equal(checkRunsQueried, 0, '--async must not block waiting on CI check-runs')
        assert.equal(mergeCalled, 0, '--async must delegate squash-merge to background Eggy Cloud')
        const parsed = JSON.parse(out.join('\n')) as {
          init_project_pull_request: { number: number; merged: boolean }
          branches: { current: string; local: string[] }
        }
        assert.equal(parsed.init_project_pull_request.number, 11)
        assert.equal(parsed.init_project_pull_request.merged, false)
        assert.equal(parsed.branches.current, 'feat/init-feat')
        assert.equal(parsed.branches.local.includes('feat/init-scaff'), false)
        assert.equal(existsSync(join(workspaceDir, 'async-app', 'src/cli.mjs')), true)
      }
    )
  } finally {
    rmSync(sandboxDir, { recursive: true, force: true })
  }
})

test('eggy create automatically runs eggy vercel (live provisioned when VERCEL_TOKEN provided) and eggy coolify immediately after deployment method selection', async () => {
  const sandboxDir = mkdtempSync(join(tmpdir(), 'eggy-cli-auto-deploy-create-'))
  const homeDir = join(sandboxDir, 'home')
  const sshDir = join(sandboxDir, 'empty-ssh')
  const workspaceDir = join(homeDir, 'Projects')
  const bareVercelRemote = join(sandboxDir, 'remote-vercel-app.git')
  const bareCoolifyRemote = join(sandboxDir, 'remote-coolify-app.git')
  mkdirSync(workspaceDir, { recursive: true })
  mkdirSync(sshDir, { recursive: true })
  mkdirSync(bareVercelRemote, { recursive: true })
  mkdirSync(bareCoolifyRemote, { recursive: true })
  execFileSync('git', ['init', '--bare', bareVercelRemote])
  execFileSync('git', ['init', '--bare', bareCoolifyRemote])

  const gitTestEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null'
  }
  const syncedSecrets: Array<{ repo: string; name: string; value: string }> = []
  const realGitExec = (
    cmd: string,
    args: string[],
    opts?: { cwd?: string; env?: NodeJS.ProcessEnv; input?: string }
  ): string => {
    if (cmd === 'gh' && args[0] === '--version') return 'gh version 2.60.0'
    if (cmd === 'gh' && args[0] === 'secret' && args[1] === 'set') {
      const repoIdx = args.indexOf('--repo')
      syncedSecrets.push({
        repo: repoIdx >= 0 ? String(args[repoIdx + 1] || '') : '',
        name: String(args[2] || ''),
        value: String(opts?.input || '')
      })
      return ''
    }
    if (cmd === 'pnpm' && args[0] === '--version') return '12.26.0'
    if (cmd === 'node' && args[0] === '--version') return process.version
    return execFileSync(cmd, args, {
      cwd: opts?.cwd,
      env: opts?.env ?? gitTestEnv,
      encoding: 'utf8'
    })
  }
  const pickBare = (repoSlug: string): string =>
    repoSlug.includes('coolify-saas') ? bareCoolifyRemote : bareVercelRemote
  const resolveBareSha = (barePath: string, branch: string): string | null => {
    try {
      return execFileSync('git', ['rev-parse', '--verify', `refs/heads/${branch}`], {
        cwd: barePath,
        env: gitTestEnv,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore']
      }).trim()
    } catch {
      return null
    }
  }

  let vercelProjectsCreated = 0
  let vercelEnvUpserts = 0
  const mockVercelFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = (init?.method || 'GET').toUpperCase()
    if (url === 'https://api.vercel.com/v2/user') {
      return new Response(JSON.stringify({ user: { id: 'team_eggy_99', username: 'mnrendra' } }), {
        status: 200
      })
    }
    if (url.startsWith('https://api.vercel.com/v9/projects/')) {
      return new Response(JSON.stringify({ error: { code: 'not_found' } }), { status: 404 })
    }
    if (
      url.startsWith('https://api.vercel.com/v10/projects') &&
      !url.includes('/env') &&
      !url.includes('/domains') &&
      method === 'POST'
    ) {
      vercelProjectsCreated += 1
      return new Response(JSON.stringify({ id: 'prj_vercel_saas_1', name: 'vercel-saas' }), {
        status: 200
      })
    }
    if (url.includes('/v10/projects/prj_vercel_saas_1/env?upsert=true') && method === 'POST') {
      vercelEnvUpserts += 1
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }
    if (url.includes('/v10/projects/prj_vercel_saas_1/domains') && method === 'POST') {
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  }

  try {
    await withMockGitHub(
      (req, res, rawBody) => {
        const url = req.url || '/'
        const method = req.method || 'GET'
        const body = (rawBody ?? {}) as Record<string, unknown>

        if (url === '/rate_limit') {
          return sendJson(res, 200, { resources: {} }, { 'x-oauth-scopes': 'repo, read:org, workflow' })
        }
        if (url === '/user') {
          return sendJson(
            res,
            200,
            { login: 'mnrendra', id: 7, name: 'Muhammad Rendra', email: 'maintainer@example.com', type: 'User' },
            { 'x-oauth-scopes': 'repo, read:org, workflow' }
          )
        }
        if (url === '/user/emails') {
          return sendJson(res, 200, [{ email: 'maintainer@example.com', primary: true, verified: true }])
        }
        if (url === '/users/mnrendra') {
          return sendJson(res, 200, { login: 'mnrendra', id: 7, type: 'User' })
        }
        if (url === '/user/keys' || url === '/user/ssh_signing_keys') {
          return sendJson(res, 200, [])
        }
        if (
          (url === '/repos/mnrendra/vercel-saas' || url === '/repos/mnrendra/coolify-saas') &&
          method === 'GET'
        ) {
          return sendJson(res, 404, { message: 'Not Found' })
        }
        if (url === '/user/repos' && method === 'POST') {
          const name = String(body.name || 'vercel-saas')
          const bare = pickBare(name)
          return sendJson(res, 201, {
            id: name === 'coolify-saas' ? 902 : 901,
            node_id: name === 'coolify-saas' ? 'R_902' : 'R_901',
            name,
            full_name: `mnrendra/${name}`,
            private: false,
            html_url: `https://github.com/mnrendra/${name}`,
            ssh_url: bare,
            clone_url: bare,
            default_branch: 'main'
          })
        }
        if (
          /^\/repos\/mnrendra\/(?:vercel-saas|coolify-saas)$/.test(url) ||
          url.includes('/actions/permissions') ||
          url.endsWith('/vulnerability-alerts') ||
          url.endsWith('/automated-security-fixes') ||
          url.endsWith('/private-vulnerability-reporting')
        ) {
          return sendJson(res, 200, { ok: true })
        }
        if (url.endsWith('/rulesets')) {
          return method === 'GET' ? sendJson(res, 200, []) : sendJson(res, 201, { id: 1 })
        }
        if (url.startsWith('/apps/')) {
          return sendJson(res, 200, { id: 99, slug: url.slice('/apps/'.length) })
        }
        if (url.startsWith('/user/installations')) {
          return method === 'GET'
            ? sendJson(res, 200, {
                installations: [
                  {
                    id: 901,
                    app_id: 99,
                    app_slug: 'eggysh',
                    repository_selection: 'all',
                    account: { login: 'mnrendra' }
                  }
                ]
              })
            : sendJson(res, 204, {})
        }
        const readmeMatch = url.match(/^\/repos\/mnrendra\/(vercel-saas|coolify-saas)\/contents\/README\.md$/)
        if (readmeMatch && method === 'PUT') {
          const decoded = Buffer.from(String(body.content || ''), 'base64').toString('utf8')
          const sha = commitFileOnBareRemote({
            bareRepoPath: pickBare(readmeMatch[1]!),
            branch: String(body.branch || 'main'),
            filePath: 'README.md',
            content: decoded,
            message: String(body.message || 'chore: init commit')
          })
          return sendJson(res, 201, { commit: { sha, verification: { verified: true } } })
        }
        const refGet = url.match(/^\/repos\/mnrendra\/(vercel-saas|coolify-saas)\/git\/ref\/heads\/(.+)$/)
        if (refGet && method === 'GET') {
          const bare = pickBare(refGet[1]!)
          const br = decodeURIComponent(refGet[2]!)
          const sha = resolveBareSha(bare, br)
          if (!sha) return sendJson(res, 404, { message: 'Not Found' })
          return sendJson(res, 200, { ref: `refs/heads/${br}`, object: { sha } })
        }
        const refPost = url.match(/^\/repos\/mnrendra\/(vercel-saas|coolify-saas)\/git\/refs$/)
        if (refPost && method === 'POST') {
          const bare = pickBare(refPost[1]!)
          const refStr = String(body.ref || '')
          const sha = String(body.sha || '')
          execFileSync('git', ['update-ref', refStr, sha], { cwd: bare, env: gitTestEnv })
          return sendJson(res, 201, { ref: refStr, object: { sha } })
        }
        if (url.endsWith('/issues') && method === 'POST') {
          return sendJson(res, 201, {
            number: 1,
            node_id: 'I_AUTO_1',
            title: String(body.title || ''),
            html_url: 'https://github.com/mnrendra/vercel-saas/issues/1'
          })
        }
        if (/\/issues\/\d+/.test(url)) {
          return sendJson(res, 200, { ok: true })
        }
        if (url.includes('/pulls') && method === 'GET') {
          return sendJson(res, 200, [])
        }
        if (url.endsWith('/pulls') && method === 'POST') {
          return sendJson(res, 201, {
            number: 2,
            node_id: 'PR_AUTO_2',
            title: String(body.title || ''),
            draft: true,
            html_url: 'https://github.com/mnrendra/vercel-saas/pull/2'
          })
        }
        if (url === '/graphql' && method === 'POST') {
          const gql = body as {
            query: string
            variables?: { input?: { repositoryId?: string; oid: string; name: string } }
          }
          if (gql.query.includes('createLinkedBranch') && gql.variables?.input) {
            const bare = gql.variables.input.repositoryId === 'R_902' ? bareCoolifyRemote : bareVercelRemote
            execFileSync(
              'git',
              ['update-ref', `refs/heads/${gql.variables.input.name}`, gql.variables.input.oid],
              { cwd: bare, env: gitTestEnv }
            )
            return sendJson(res, 200, {
              data: {
                createLinkedBranch: {
                  linkedBranch: { ref: { name: gql.variables.input.name } }
                }
              }
            })
          }
          return sendJson(res, 200, { data: { viewer: { login: 'mnrendra' } } })
        }
        return sendJson(res, 404, { message: `Unhandled ${method} ${url}` })
      },
      async (origin) => {
        // Case A: `eggy create` with `--deployment vercel` + `VERCEL_TOKEN` runs live `runVercelWorkflow` automatically!
        const outVercel: string[] = []
        const errVercel: string[] = []
        const codeVercel = await runCli(
          [
            'create',
            'mnrendra/vercel-saas',
            '--deployment',
            'vercel',
            '--domain',
            'app.eggy.sh',
            '--async',
            '--yes',
            '--json'
          ],
          {
            stdout: (l) => outVercel.push(l),
            stderr: (l) => errVercel.push(l),
            cwd: workspaceDir,
            homeDirectory: homeDir,
            sshDir,
            env: {
              ...gitTestEnv,
              GITHUB_API_URL: origin,
              GITHUB_GRAPHQL_URL: `${origin}/graphql`,
              VERCEL_TOKEN: 'vcp_auto_create_live_token_123456'
            },
            exec: realGitExec,
            fetchImpl: mockVercelFetch,
            readGhCliToken: () => TOKEN
          }
        )
        assert.equal(codeVercel, 0, errVercel.join('\n'))
        assert.equal(vercelProjectsCreated, 1, 'eggy vercel must auto-create Vercel project during eggy create')
        assert.ok(vercelEnvUpserts >= 3, 'eggy vercel must auto-sync runtime env vars during eggy create')
        assert.ok(
          syncedSecrets.some((s) => s.repo === 'mnrendra/vercel-saas' && s.name === 'VERCEL_TOKEN'),
          'VERCEL_TOKEN GitHub secret must be synced during eggy create'
        )
        const parsedVercel = JSON.parse(outVercel.join('\n')) as {
          deployment_provisioning: {
            provider: string
            executed: boolean
            mode: string
            deploymentUrl: string
          }
        }
        assert.equal(parsedVercel.deployment_provisioning.provider, 'vercel')
        assert.equal(parsedVercel.deployment_provisioning.executed, true)
        assert.equal(parsedVercel.deployment_provisioning.mode, 'provisioned')
        assert.equal(parsedVercel.deployment_provisioning.deploymentUrl, 'https://app.eggy.sh')
        assert.equal(
          existsSync(join(workspaceDir, 'vercel-saas', '.github/workflows/vercel-deploy.yml')),
          true
        )

        // Case B: Interactive `eggy create` where user selects `Deployment method: 'coolify'` -> auto-runs `eggy coolify`!
        const outCoolify: string[] = []
        const errCoolify: string[] = []
        const coolifyPrompter = createStaticPrompter({
          'Repository name (max 100 chars, empty = current directory)': 'mnrendra/coolify-saas',
          'Deployment method': 'coolify'
        })
        const codeCoolify = await runCli(['create', '--async', '--json'], {
          stdout: (l) => outCoolify.push(l),
          stderr: (l) => errCoolify.push(l),
          cwd: workspaceDir,
          homeDirectory: homeDir,
          sshDir,
          prompter: coolifyPrompter,
          isInteractiveTty: false,
          env: {
            ...gitTestEnv,
            GITHUB_API_URL: origin,
            GITHUB_GRAPHQL_URL: `${origin}/graphql`
          },
          exec: realGitExec,
          readGhCliToken: () => TOKEN
        })
        assert.equal(codeCoolify, 0, errCoolify.join('\n'))
        const parsedCoolify = JSON.parse(outCoolify.join('\n')) as {
          backend: { deployment: string }
          deployment_provisioning: {
            provider: string
            executed: boolean
            mode: string
          }
        }
        assert.equal(parsedCoolify.backend.deployment, 'coolify')
        assert.equal(parsedCoolify.deployment_provisioning.provider, 'coolify')
        assert.equal(parsedCoolify.deployment_provisioning.executed, true)
        assert.equal(parsedCoolify.deployment_provisioning.mode, 'scaffold-only')
        const coolifyRepoPath = join(workspaceDir, 'coolify-saas')
        assert.equal(existsSync(join(coolifyRepoPath, 'Dockerfile')), true)
        assert.equal(existsSync(join(coolifyRepoPath, 'coolify.compose.yaml')), true)
        assert.equal(existsSync(join(coolifyRepoPath, '.github/workflows/coolify-deploy.yml')), true)
        assert.equal(existsSync(join(coolifyRepoPath, 'eggy/COOLIFY_SELF_HOSTING.md')), true)
      }
    )
  } finally {
    rmSync(sandboxDir, { recursive: true, force: true })
  }
})

test('CLI scaffolding, init, and domain helpers preserve distinct service labels, custom publish layers, and canonical apex SEO', async () => {
  // 1. 33-char service subdomains remain distinct (no 32-char truncation) and >59-char labels return null
  const labelA = 'abcdefghijklmnopqrstuvwxyzabcdefx'
  const labelB = 'abcdefghijklmnopqrstuvwxyzabcdefy'
  const resA = resolveFourStageCustomDomains(`${labelA}.eggy.sh`)
  const resB = resolveFourStageCustomDomains(`${labelB}.eggy.sh`)
  assert.equal(resA?.staging, `${labelA}-stg.eggy.sh`)
  assert.equal(resB?.staging, `${labelB}-stg.eggy.sh`)
  assert.notEqual(resA?.staging, resB?.staging)
  assert.equal(resolveFourStageCustomDomains(`${'a'.repeat(60)}.eggy.sh`), null)

  // 2. Backend workspace with customLayers.publishPackage does not force publishPackage: true on private root
  const scaffoldDir = mkdtempSync(join(tmpdir(), 'eggy-scaff-pkg-'))
  try {
    writeCommonScaffoldingFiles({
      localPath: scaffoldDir,
      owner: 'acme',
      repoName: 'api-pkg',
      description: 'Backend workspace with custom package layer',
      accountType: 'personal',
      mainBranch: 'main',
      devBranch: 'dev',
      releaseBranch: 'release/v*',
      hotfixBranch: 'hotfix/v*',
      mode: 'app',
      projectType: 'backend',
      customLayers: {
        webFrontend: false,
        backendApi: true,
        mobileApp: false,
        desktopApp: false,
        publishPackage: true,
        useShadcn: false,
        useTailwind: false,
        webFramework: 'next',
        useNestJs: true,
        mobileFramework: 'expo',
        mobilePlatforms: 'both',
        desktopFramework: 'tauri',
        shellMode: 'webview'
      }
    })
    const eggyJson = JSON.parse(
      readFileSync(join(scaffoldDir, '.github/eggy.json'), 'utf8')
    ) as Record<string, unknown>
    assert.equal(eggyJson.publishPackage, undefined)
    const pkgYml = readFileSync(join(scaffoldDir, '.github/workflows/package.yml'), 'utf8')
    assert.ok(pkgYml.includes('pkg.private !== true && (publishOverride === true || Boolean(pkg.name))'))
  } finally {
    rmSync(scaffoldDir, { recursive: true, force: true })
  }

  // 3. CLI with explicit stack integration preserves Upstash setup instructions; bare CLI references package.yml
  const cliWithCache = buildFeaturesGuideMarkdown({
    repoName: 'cached-cli',
    auth: createDefaultAuthFeatureConfiguration('cli'),
    email: createDefaultEmailFeatureConfiguration('cli'),
    monitoring: createDefaultMonitoringFeatureConfiguration('cli'),
    stack: { ...createDefaultStackFeatureConfiguration('cli'), cache: 'upstash-redis' },
    projectType: 'cli'
  })
  assert.ok(cliWithCache.includes('Upstash Serverless Redis'))

  const bareCli = buildFeaturesGuideMarkdown({
    repoName: 'bare-cli',
    auth: createDefaultAuthFeatureConfiguration('cli'),
    email: createDefaultEmailFeatureConfiguration('cli'),
    monitoring: createDefaultMonitoringFeatureConfiguration('cli'),
    stack: createDefaultStackFeatureConfiguration('cli'),
    projectType: 'cli'
  })
  assert.ok(bareCli.includes('.github/workflows/package.yml'))

  // 4. Runnable scaffold SEO helper uses linear subdomain detection (does not force noindex on company-dev.com)
  const runnableDir = mkdtempSync(join(tmpdir(), 'eggy-runnable-seo-'))
  try {
    const written = writeRunnableProjectFiles({
      localPath: runnableDir,
      owner: 'acme',
      repoName: 'studio-app',
      description: 'Frontend SEO regression check',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'frontend'
    })
    const seoRel = written.find((p) => p.includes('seo'))
    assert.ok(seoRel, 'expected generated SEO helper file')
    const seoFile = readFileSync(join(runnableDir, seoRel), 'utf8')
    assert.ok(seoFile.includes('isHyphenatedStageSubdomain'))
    assert.ok(!seoFile.includes('/^[a-z0-9-]+-(?:dev|stg|staging|hot|hotfix|preview)'))
  } finally {
    rmSync(runnableDir, { recursive: true, force: true })
  }

  // 5. `eggy init` detects publishPackage independently of web/backend projectType (vite.config.ts + public package.json)
  const initDir = mkdtempSync(join(tmpdir(), 'eggy-init-pub-'))
  try {
    execFileSync('git', ['init', '-b', 'main', initDir], { stdio: 'ignore' })
    execFileSync(
      'git',
      ['remote', 'add', 'origin', 'https://github.com/mnrendra/vite-ui-pkg.git'],
      { cwd: initDir }
    )
    writeFileSync(join(initDir, 'vite.config.ts'), 'export default {}\n', 'utf8')
    writeFileSync(
      join(initDir, 'package.json'),
      JSON.stringify({ name: '@acme/ui', version: '0.1.0', private: false }),
      'utf8'
    )
    await withMockGitHub(
      (req, res) => {
        const url = req.url || '/'
        if (url === '/rate_limit') {
          return sendJson(res, 200, { resources: {} }, { 'x-oauth-scopes': 'repo, read:org, workflow' })
        }
        if (url === '/user') {
          return sendJson(
            res,
            200,
            { id: 1, login: 'mnrendra', name: 'Rendra', email: 'maintainer@example.com', type: 'User' },
            { 'x-oauth-scopes': 'repo, read:org, workflow' }
          )
        }
        if (url === '/repos/mnrendra/vite-ui-pkg') {
          return sendJson(res, 200, { id: 101, private: false, owner: { id: 1, type: 'User' } })
        }
        if (
          url === '/repos/mnrendra/vite-ui-pkg/git/ref/heads/main' ||
          url === '/repos/mnrendra/vite-ui-pkg/git/ref/heads/dev'
        ) {
          return sendJson(res, 200, { object: { sha: '1'.repeat(40) } })
        }
        if (url.includes('/rulesets')) {
          return sendJson(res, 200, [])
        }
        return sendJson(res, 200, {})
      },
      async (origin) => {
        const out: string[] = []
        const err: string[] = []
        const code = await runCli(['init', '--eggy', 'none', '--json'], {
          cwd: initDir,
          stdout: (l) => out.push(l),
          stderr: (l) => err.push(l),
          readGhCliToken: () => TOKEN,
          env: {
            ...process.env,
            GITHUB_API_URL: origin,
            GITHUB_GRAPHQL_URL: `${origin}/graphql`,
            GITHUB_STATUS_URL: `${origin}/status`
          }
        })
        assert.equal(code, 0, err.join('\n'))
      }
    )
    const initEggy = JSON.parse(
      readFileSync(join(initDir, '.github/eggy.json'), 'utf8')
    ) as Record<string, unknown>
    assert.equal(initEggy.projectType, 'frontend')
    assert.equal(initEggy.publishPackage, true)
    assert.equal(initEggy.npmRegistry, 'npmjs')
  } finally {
    rmSync(initDir, { recursive: true, force: true })
  }
})

test('runCli vercel env set & harden-secrets enforce flag safety and JSON output', async () => {
  const errLines: string[] = []
  const badCode = await runCli(['vercel', 'env', 'set', 'SLACK_BOT_TOKEN', '--value=secret123'], {
    stdout: () => {},
    stderr: (l) => errLines.push(l)
  })
  assert.equal(badCode, 1)
  assert.match(errLines.join('\n'), /strictly forbidden on the command line/)

  const out: string[] = []
  const code = await runCli(
    ['vercel', 'env', 'set', 'SLACK_BOT_TOKEN', '--project', 'eggy-web', '--dry-run', '--json'],
    {
      stdout: (l) => out.push(l),
      stderr: () => {},
      env: { ...process.env }
    }
  )
  assert.equal(code, 0)
  const parsed = JSON.parse(out.join('\n')) as { key: string; envType: string; targetGroups: string[][] }
  assert.equal(parsed.key, 'SLACK_BOT_TOKEN')
  assert.equal(parsed.envType, 'sensitive')
  assert.deepEqual(parsed.targetGroups, [['production'], ['preview', 'development']])

  const deepsecOut: string[] = []
  const deepsecCode = await runCli(
    [
      'vercel',
      'deepsec',
      '--max-cost-usd',
      '15',
      '--max-duration',
      '1h',
      '--diff',
      'staged',
      '--headless',
      '--dry-run',
      '--json'
    ],
    {
      stdout: (l) => deepsecOut.push(l),
      stderr: () => {},
      env: { ...process.env }
    }
  )
  assert.equal(deepsecCode, 0)
  const deepsecParsed = JSON.parse(deepsecOut.join('\n')) as {
    mode: string
    command: string
    args: string[]
    gitignoreHasDeepsec: boolean
  }
  assert.equal(deepsecParsed.mode, 'dry-run')
  assert.equal(deepsecParsed.command, 'pnpm')
  assert.deepEqual(deepsecParsed.args, [
    'dlx',
    'deepsec',
    'init',
    '--max-cost-usd',
    '15',
    '--max-duration',
    '1h',
    '--diff-staged',
    '--headless'
  ])
  assert.equal(deepsecParsed.gitignoreHasDeepsec, true)
})
