/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { CliError } from '../src/auth.js'
import { runCli } from '../src/cli.js'
import { createGitHubClient } from '../src/github.js'
import { inspectRemoteTagSignature, syncBranchOntoBaseZeroCommit } from '../src/commands/release.js'
import {
  buildFourStageDesktopReleaseWorkflowYaml,
  buildFourStageDockerPublishWorkflowYaml,
  buildFourStageGitHubMarketplaceReleaseWorkflowYaml,
  buildFourStageMobileReleaseWorkflowYaml,
  buildFourStageNpmStagesWorkflowYaml,
  createDefaultDistributionConfig
} from '../src/eggy-preset-token.js'

const TOKEN = 'gho_mockStep019Token0123456789abcdef'

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const raw = payload === null ? '' : JSON.stringify(payload)
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(raw)
}

test('STEP-019 (C-03): all 5 distribution workflows omit hardcoded pnpm v12 and omit registry-url on npmjs.com OIDC publish', () => {
  const dist = createDefaultDistributionConfig()
  const npmYaml = buildFourStageNpmStagesWorkflowYaml({
    owner: 'acme',
    devBranch: 'dev',
    npmConfig: dist.npm
  })
  const dockerYaml = buildFourStageDockerPublishWorkflowYaml({
    owner: 'acme',
    repoName: 'demo',
    mainBranch: 'main',
    devBranch: 'dev',
    dockerConfig: dist.docker
  })
  const desktopYaml = buildFourStageDesktopReleaseWorkflowYaml({
    owner: 'acme',
    repoName: 'demo',
    devBranch: 'dev',
    desktopConfig: dist.desktop
  })
  const mobileYaml = buildFourStageMobileReleaseWorkflowYaml({
    devBranch: 'dev',
    mobilePlatforms: 'both',
    mobileConfig: dist.mobile
  })
  const mktYaml = buildFourStageGitHubMarketplaceReleaseWorkflowYaml({
    hasGitHubApp: true,
    hasGitHubAction: true,
    owner: 'acme',
    repoName: 'demo',
    mainBranch: 'main',
    devBranch: 'dev',
    marketplaceConfig: dist.githubMarketplace
  })

  for (const [label, yaml] of [
    ['npm-stages.yml', npmYaml],
    ['docker-publish.yml', dockerYaml],
    ['desktop-release.yml', desktopYaml],
    ['mobile-release.yml', mobileYaml],
    ['github-marketplace-release.yml', mktYaml]
  ] as const) {
    assert.doesNotMatch(
      yaml,
      /pnpm\/action-setup[\s\S]{0,120}version:\s*12\b/,
      `${label} must not conflict with packageManager by hardcoding pnpm version: 12`
    )
  }

  // Verify `npm-stage-pipeline` job omits `registry-url` on `actions/setup-node` and places `--if-present` before script name
  assert.match(npmYaml, /npm-stage-pipeline:/, 'npm-stages.yml must define npm-stage-pipeline job')
  assert.match(npmYaml, /pnpm run --if-present build/, 'npm-stages.yml must place --if-present before build')
  assert.doesNotMatch(npmYaml, /pnpm run build --if-present/)
  assert.doesNotMatch(mktYaml, /pnpm run build --if-present/)
  assert.doesNotMatch(
    npmYaml,
    /registry-url:/,
    'npm-stages.yml must omit registry-url on actions/setup-node so tokenless npm OIDC Trusted Publishing works'
  )
})

test('STEP-019 (C-17): eggy rollback restores target <tag> tree by default, picks prior tag when HEAD===latestTag, and supports --revert-commit', async () => {
  const sb = mkdtempSync(join(tmpdir(), 'eggy-step019-rollback-'))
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
  const realGitExec = (file: string, args: string[], opts?: { cwd?: string; env?: NodeJS.ProcessEnv }) =>
    execFileSync(file, args, {
      cwd: opts?.cwd,
      env: opts?.env ?? gitEnv,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    })

  const resolveBareSha = (ref: string): string | null => {
    try {
      return execFileSync('git', ['rev-parse', '--verify', ref], {
        cwd: bare,
        env: gitEnv,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore']
      }).trim()
    } catch {
      return null
    }
  }

  let nextIssueNum = 1
  const issues: Array<{ number: number; title: string; body: string }> = []
  const server = createServer((req, res) => {
    const url = req.url ?? '/'
    const method = req.method ?? 'GET'
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const body = chunks.length > 0 ? (JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>) : {}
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
        const query = String(body.query ?? '')
        if (query.includes('createLinkedBranch')) {
          const vars = (body.variables ?? {}) as { input?: { name?: string; oid?: string } }
          const brName = String(vars.input?.name ?? '')
          const oid = String(vars.input?.oid ?? '')
          execFileSync('git', ['update-ref', `refs/heads/${brName}`, oid], { cwd: bare, env: gitEnv })
          return sendJson(res, 200, {
            data: { createLinkedBranch: { linkedBranch: { id: 'LB_1', ref: { name: brName } } } }
          })
        }
        return sendJson(res, 200, { data: {} })
      }
      const refGet = url.match(/^\/repos\/mnrendra\/rb-demo\/git\/ref\/heads\/(.+)$/)
      if (refGet && method === 'GET') {
        const br = decodeURIComponent(refGet[1]!)
        const sha = resolveBareSha(`refs/heads/${br}`)
        if (!sha) return sendJson(res, 404, { message: 'Not Found' })
        return sendJson(res, 200, { ref: `refs/heads/${br}`, object: { sha, type: 'commit' } })
      }
      if (url === '/repos/mnrendra/rb-demo/git/refs' && method === 'POST') {
        const refStr = String(body.ref ?? '')
        const sha = String(body.sha ?? '')
        execFileSync('git', ['update-ref', refStr, sha], { cwd: bare, env: gitEnv })
        return sendJson(res, 201, { ref: refStr, object: { sha } })
      }
      const refPatch = url.match(/^\/repos\/mnrendra\/rb-demo\/git\/refs\/heads\/(.+)$/)
      if (refPatch && (method === 'PATCH' || method === 'DELETE')) {
        const br = decodeURIComponent(refPatch[1]!)
        if (method === 'DELETE') {
          execFileSync('git', ['update-ref', '-d', `refs/heads/${br}`], { cwd: bare, env: gitEnv })
          return sendJson(res, 204, null)
        }
        const sha = String(body.sha ?? '')
        execFileSync('git', ['update-ref', `refs/heads/${br}`, sha], { cwd: bare, env: gitEnv })
        return sendJson(res, 200, { ref: `refs/heads/${br}`, object: { sha } })
      }
      if (url.startsWith('/repos/mnrendra/rb-demo/issues?state=open') && method === 'GET') {
        return sendJson(
          res,
          200,
          issues.map((i) => ({
            number: i.number,
            node_id: `I_${i.number}`,
            title: i.title,
            body: i.body,
            html_url: `https://github.com/mnrendra/rb-demo/issues/${i.number}`
          }))
        )
      }
      if (url === '/repos/mnrendra/rb-demo/issues' && method === 'POST') {
        const num = nextIssueNum++
        const rec = { number: num, title: String(body.title ?? ''), body: String(body.body ?? '') }
        issues.push(rec)
        return sendJson(res, 201, {
          number: num,
          node_id: `I_${num}`,
          title: rec.title,
          body: rec.body,
          html_url: `https://github.com/mnrendra/rb-demo/issues/${num}`
        })
      }
      if (/^\/repos\/mnrendra\/rb-demo\/issues\/\d+\/assignees$/.test(url) && method === 'POST') {
        return sendJson(res, 201, {})
      }
      return sendJson(res, 404, { message: 'Not Found' })
    })
  })

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const port = (server.address() as { port: number }).port
  const testEnv: NodeJS.ProcessEnv = {
    ...gitEnv,
    GITHUB_API_URL: `http://127.0.0.1:${port}`,
    GITHUB_GRAPHQL_URL: `http://127.0.0.1:${port}/graphql`,
    GITHUB_STATUS_URL: ''
  }

  try {
    execFileSync('git', ['init', '--bare', '--initial-branch=main', bare], { env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['clone', bare, work], { env: gitEnv, stdio: 'ignore' })
    mkdirSync(join(work, '.github'), { recursive: true })
    writeFileSync(
      join(work, '.github/eggy.json'),
      JSON.stringify({ mainBranch: 'main', devBranch: 'dev', hotfixBranch: null }, null, 2),
      'utf8'
    )

    // v1.0.0 tracks local.db, 'cache /old.txt' (trailing-space dir), and 'nested/local.db'
    writeFileSync(join(work, 'app.ts'), 'export const version = "1.0.0"\n', 'utf8')
    writeFileSync(join(work, 'local.db'), 'historical-v1-db\n', 'utf8')
    mkdirSync(join(work, 'cache '), { recursive: true })
    writeFileSync(join(work, 'cache /old.txt'), 'historical-cache-file\n', 'utf8')
    mkdirSync(join(work, 'nested'), { recursive: true })
    writeFileSync(join(work, 'nested/local.db'), 'historical-nested-db\n', 'utf8')
    execFileSync('git', ['add', '.'], { cwd: work, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'feat!: launch v1.0.0'], { cwd: work, env: gitEnv })
    execFileSync('git', ['tag', 'v1.0.0'], { cwd: work, env: gitEnv })

    // v1.1.0 untrack + gitignore local.db, 'cache ', and 'nested/', add extra.ts, and modify app.ts
    execFileSync('git', ['rm', '-r', '--cached', 'local.db', 'cache ', 'nested'], { cwd: work, env: gitEnv })
    rmSync(join(work, 'local.db'), { force: true })
    rmSync(join(work, 'cache '), { recursive: true, force: true })
    rmSync(join(work, 'nested'), { recursive: true, force: true })
    writeFileSync(join(work, '.gitignore'), 'local.db\ncache\\ \nnested/\n', 'utf8')
    writeFileSync(join(work, 'app.ts'), 'export const version = "1.1.0"\n', 'utf8')
    writeFileSync(join(work, 'extra.ts'), 'export const broken = true\n', 'utf8')
    execFileSync('git', ['add', '.'], { cwd: work, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'feat: ship v1.1.0'], { cwd: work, env: gitEnv })
    execFileSync('git', ['tag', 'v1.1.0'], { cwd: work, env: gitEnv })

    // v1.2.0 modifies app.ts again
    writeFileSync(join(work, 'app.ts'), 'export const version = "1.2.0"\n', 'utf8')
    execFileSync('git', ['add', '.'], { cwd: work, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'feat: ship v1.2.0'], { cwd: work, env: gitEnv })
    execFileSync('git', ['tag', 'v1.2.0'], { cwd: work, env: gitEnv })

    execFileSync('git', ['push', 'origin', 'main', '--tags'], { cwd: work, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['checkout', '-b', 'dev'], { cwd: work, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['push', 'origin', 'dev'], { cwd: work, env: gitEnv, stdio: 'ignore' })

    // 1. Default dry-run when main === v1.2.0 automatically selects prior tag v1.1.0
    const dryDefaultOut: string[] = []
    assert.equal(
      await runCli(['rollback', '--dry-run', '--repo', 'mnrendra/rb-demo', '--json'], {
        cwd: work,
        env: testEnv,
        exec: realGitExec,
        stdout: (l) => dryDefaultOut.push(l),
        stderr: () => {}
      }),
      0
    )
    assert.equal((JSON.parse(dryDefaultOut.join('\n')) as { targetTag: string }).targetTag, 'v1.1.0')

    // 1b. If an untracked gitignored file ('local.db') exists locally and v1.0.0 tracked 'local.db', refuse tree reset before overwriting!
    writeFileSync(join(work, 'local.db'), 'precious-untracked-local-sqlite-data\n', 'utf8')
    const collideErr: string[] = []
    assert.equal(
      await runCli(['rollback', 'v1.0.0', '--repo', 'mnrendra/rb-demo', '--json'], {
        cwd: work,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => collideErr.push(l)
      }),
      1
    )
    assert.match(collideErr.join('\n'), /gitignored local file\(s\) would be overwritten.*local\.db/)
    assert.equal(readFileSync(join(work, 'local.db'), 'utf8'), 'precious-untracked-local-sqlite-data\n')
    rmSync(join(work, 'local.db'), { force: true })
    execFileSync('git', ['checkout', 'dev'], { cwd: work, env: gitEnv, stdio: 'ignore' })

    // 1c. Trailing-whitespace NUL-delimited gitignored file ('cache ') collides with target 'cache /old.txt'
    writeFileSync(join(work, 'cache '), 'precious-trailing-space-file\n', 'utf8')
    const spaceCollideErr: string[] = []
    assert.equal(
      await runCli(['rollback', 'v1.0.0', '--repo', 'mnrendra/rb-demo', '--json'], {
        cwd: work,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => spaceCollideErr.push(l)
      }),
      1
    )
    assert.match(spaceCollideErr.join('\n'), /gitignored local file\(s\) would be overwritten/)
    assert.equal(readFileSync(join(work, 'cache '), 'utf8'), 'precious-trailing-space-file\n')
    rmSync(join(work, 'cache '), { force: true })
    execFileSync('git', ['checkout', 'dev'], { cwd: work, env: gitEnv, stdio: 'ignore' })

    // 1d. Gitignored nested Git repository ('nested/') emits directory record in `git ls-files -z` and collides with target 'nested/local.db'
    mkdirSync(join(work, 'nested'), { recursive: true })
    execFileSync('git', ['init', join(work, 'nested')], { env: gitEnv, stdio: 'ignore' })
    writeFileSync(join(work, 'nested/local.db'), 'precious-nested-repo-db\n', 'utf8')
    const nestedCollideErr: string[] = []
    assert.equal(
      await runCli(['rollback', 'v1.0.0', '--repo', 'mnrendra/rb-demo', '--json'], {
        cwd: work,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: () => {},
        stderr: (l) => nestedCollideErr.push(l)
      }),
      1
    )
    assert.match(nestedCollideErr.join('\n'), /gitignored local file\(s\) would be overwritten.*nested/)
    assert.equal(readFileSync(join(work, 'nested/local.db'), 'utf8'), 'precious-nested-repo-db\n')
    rmSync(join(work, 'nested'), { recursive: true, force: true })
    execFileSync('git', ['checkout', 'dev'], { cwd: work, env: gitEnv, stdio: 'ignore' })

    // 2. Explicit `eggy rollback v1.0.0` restores the exact v1.0.0 tree (NOT `git revert v1.0.0`!)
    const rbOut: string[] = []
    const rbErr: string[] = []
    assert.equal(
      await runCli(['rollback', 'v1.0.0', '--repo', 'mnrendra/rb-demo', '--json'], {
        cwd: work,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => rbOut.push(l),
        stderr: (l) => rbErr.push(l)
      }),
      0,
      rbErr.join('\n')
    )
    const rbRes = JSON.parse(rbOut.join('\n')) as {
      targetTag: string
      rollbackBranch: string
      nextRollbackTag: string
    }
    assert.equal(rbRes.targetTag, 'v1.0.0')
    assert.equal(rbRes.rollbackBranch, 'fix/rollback-to-v1-0-0')
    assert.equal(rbRes.nextRollbackTag, 'v1.2.1')
    assert.equal(readFileSync(join(work, 'app.ts'), 'utf8'), 'export const version = "1.0.0"\n')
    assert.equal(existsSync(join(work, 'extra.ts')), false, 'Files added after v1.0.0 must be removed')

    // 3. `--revert-commit` explicitly reverts a single release commit (`v1.2.0` -> back to `1.1.0` while keeping `extra.ts`)
    execFileSync('git', ['checkout', 'dev'], { cwd: work, env: gitEnv, stdio: 'ignore' })
    const revOut: string[] = []
    assert.equal(
      await runCli(['rollback', 'v1.2.0', '--revert-commit', '--repo', 'mnrendra/rb-demo', '--json'], {
        cwd: work,
        env: testEnv,
        exec: realGitExec,
        readGhCliToken: () => TOKEN,
        stdout: (l) => revOut.push(l),
        stderr: () => {}
      }),
      0
    )
    const revRes = JSON.parse(revOut.join('\n')) as { rollbackBranch: string }
    assert.equal(revRes.rollbackBranch, 'fix/revert-release-v1-2-0')
    assert.equal(readFileSync(join(work, 'app.ts'), 'utf8'), 'export const version = "1.1.0"\n')
    assert.equal(existsSync(join(work, 'extra.ts')), true)
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(sb, { recursive: true, force: true })
  }
})

test('STEP-019 (C-10 & P1-10): lightweight tag never inherits mergeCommitVerified and failed Ruleset restore throws fail-closed CliError', async () => {
  // 1. Fail-closed Ruleset restore in syncBranchOntoBaseZeroCommit
  let putCount = 0
  let emitSigtermOnRestore = false
  const rulesetServer = createServer((req, res) => {
    const url = req.url ?? '/'
    const method = req.method ?? 'GET'
    req.resume()
    req.on('end', () => {
      if (url === '/repos/acme/demo/git/ref/heads/dev' && method === 'GET') {
        return sendJson(res, 200, { object: { sha: '1'.repeat(40) } })
      }
      if (url.startsWith('/repos/acme/demo/compare/') && method === 'GET') {
        return sendJson(res, 200, { ahead_by: 1, behind_by: 0, commits: [] })
      }
      if (url === '/repos/acme/demo/git/refs/heads/dev' && method === 'PATCH') {
        return sendJson(res, 422, { message: 'Repository rule violations found' })
      }
      if (url === '/repos/acme/demo/rulesets?per_page=100' && method === 'GET') {
        return sendJson(res, 200, [{ id: 99, name: 'Eggy dev Protection', target: 'branch' }])
      }
      if (url === '/repos/acme/demo/rulesets/99' && method === 'GET') {
        return sendJson(res, 200, {
          id: 99,
          name: 'Eggy dev Protection',
          target: 'branch',
          enforcement: 'active',
          bypass_actors: [],
          conditions: {},
          rules: []
        })
      }
      if (url === '/repos/acme/demo/rulesets/99' && method === 'PUT') {
        putCount += 1
        // First PUT disables ruleset; all 3 restore PUTs fail with 500
        if (putCount === 1) return sendJson(res, 200, { id: 99, enforcement: 'disabled' })
        if (emitSigtermOnRestore && putCount === 2) {
          process.emit('SIGTERM', 'SIGTERM')
        }
        return sendJson(res, 500, { message: 'Internal Server Error' })
      }
      if (url === '/repos/acme/demo/git/ref/tags/v1.0.0' && method === 'GET') {
        // Lightweight tag pointing directly to commit ('type: commit')
        return sendJson(res, 200, {
          ref: 'refs/tags/v1.0.0',
          object: { type: 'commit', sha: 'a'.repeat(40) }
        })
      }
      if (url === '/repos/acme/demo/git/ref/tags/v1.0.1' && method === 'GET') {
        // Annotated tag object ('type: tag')
        return sendJson(res, 200, {
          ref: 'refs/tags/v1.0.1',
          object: { type: 'tag', sha: 'b'.repeat(40) }
        })
      }
      if (url === '/repos/acme/demo/git/tags/' + 'b'.repeat(40) && method === 'GET') {
        return sendJson(res, 200, {
          sha: 'b'.repeat(40),
          object: { type: 'commit', sha: 'a'.repeat(40) },
          verification: { verified: true }
        })
      }
      return sendJson(res, 404, { message: 'Not Found' })
    })
  })

  await new Promise<void>((r) => rulesetServer.listen(0, '127.0.0.1', () => r()))
  const rsPort = (rulesetServer.address() as { port: number }).port
  try {
    const client = createGitHubClient({
      token: TOKEN,
      apiUrl: `http://127.0.0.1:${rsPort}`,
      graphqlUrl: `http://127.0.0.1:${rsPort}/graphql`
    })
    const loggedConsoleErrors: string[] = []
    const origConsoleError = console.error
    console.error = (...args: unknown[]) => {
      loggedConsoleErrors.push(args.map((a) => String(a)).join(' '))
    }
    try {
      await assert.rejects(
        () =>
          syncBranchOntoBaseZeroCommit({
            client,
            repoPath: '/repos/acme/demo',
            baseBranch: 'main',
            baseSha: '2'.repeat(40),
            targetBranch: 'dev',
            allowScopedRulesetWindow: true
          }),
        (err: unknown) =>
          err instanceof CliError &&
          /CRITICAL: Failed to restore GitHub Ruleset\(s\) #99/.test(err.message)
      )
    } finally {
      console.error = origConsoleError
    }
    assert.ok(
      loggedConsoleErrors.some((m) => /CRITICAL: Failed to restore GitHub Ruleset\(s\) #99/.test(m)),
      'Must emit direct console.error diagnostic so best-effort callers never silence Ruleset restoration failures'
    )

    // 1b. Deferred SIGTERM during failed ruleset restoration MUST emit CRITICAL console.error BEFORE process.kill!
    putCount = 0
    emitSigtermOnRestore = true
    const sigErrors: string[] = []
    let errorsSnapshotAtKill: string[] = []
    let killCalled = false
    const origKill = process.kill
    console.error = (...args: unknown[]) => {
      sigErrors.push(args.map((a) => String(a)).join(' '))
    }
    process.kill = ((_pid: number, _sig?: string | number) => {
      killCalled = true
      errorsSnapshotAtKill = [...sigErrors]
      return true
    }) as typeof process.kill
    try {
      await assert.rejects(() =>
        syncBranchOntoBaseZeroCommit({
          client,
          repoPath: '/repos/acme/demo',
          baseBranch: 'main',
          baseSha: '2'.repeat(40),
          targetBranch: 'dev',
          allowScopedRulesetWindow: true
        })
      )
    } finally {
      emitSigtermOnRestore = false
      process.kill = origKill
      console.error = origConsoleError
    }
    assert.equal(killCalled, true, 'Deferred SIGTERM must trigger process.kill in finally')
    assert.ok(
      errorsSnapshotAtKill.some((m) => /CRITICAL: Failed to restore GitHub Ruleset\(s\) #99/.test(m)),
      'CRITICAL restoration alert must be emitted before re-sending deferred SIGTERM via process.kill'
    )

    // 2. C-10: Lightweight tag (`object.type === 'commit'`) reports `tagVerified === false`
    const lightweight = await inspectRemoteTagSignature({
      client,
      repoPath: '/repos/acme/demo',
      tagName: 'v1.0.0',
      expectedCommitSha: 'a'.repeat(40)
    })
    assert.deepEqual(lightweight, {
      tagExists: true,
      tagPointsToMergeCommit: true,
      tagVerified: false
    })

    // Annotated signed tag (`object.type === 'tag'` + `verification.verified === true`) reports `tagVerified === true`
    const annotated = await inspectRemoteTagSignature({
      client,
      repoPath: '/repos/acme/demo',
      tagName: 'v1.0.1',
      expectedCommitSha: 'a'.repeat(40)
    })
    assert.deepEqual(annotated, {
      tagExists: true,
      tagPointsToMergeCommit: true,
      tagVerified: true
    })
  } finally {
    await new Promise<void>((r) => rulesetServer.close(() => r()))
  }
})
