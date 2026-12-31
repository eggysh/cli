/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import {
  COMMON_GITIGNORE,
  runCli,
  runInitWorkflow,
  writeCommonScaffoldingFiles,
  writeInitialRepositoryFiles
} from '../../src/index.js'
import { runCoolifyWorkflow } from '../../src/commands/coolify.js'
import { writeRunnableProjectFiles } from '../../src/scaffolds/runnable-project.js'

const TOKEN = 'gho_0123456789abcdefghijABCDEFGHIJ'

test('[D-01, REFORM-MD-1..4] writeInitialRepositoryFiles, writeCommonScaffoldingFiles, & writeRunnableProjectFiles emit .nvmrc, 2-layer progressive .md, api/index.ts, 0.0.0.0 bind, contained telemetry path, and renderQrCodeSvg', async () => {
  for (const pat of ['.next/', '.turbo/', '.expo/', 'target/', 'playwright-report/', 'test-results/', '*.tsbuildinfo']) {
    assert.ok(COMMON_GITIGNORE.includes(pat), `COMMON_GITIGNORE missing ${pat}`)
  }

  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-w15-s6-scaffold-'))
  try {
    const initWritten = writeInitialRepositoryFiles({
      localPath: sandbox,
      repoName: 'acme-saas',
      description: 'Brand neutral customer starter',
      license: 'MIT',
      copyrightHolder: 'Acme Corp'
    })
    assert.ok(initWritten.includes('.nvmrc'))
    assert.ok(initWritten.includes('.node-version'))
    assert.equal(readFileSync(join(sandbox, '.nvmrc'), 'utf8'), '24\n')
    assert.equal(readFileSync(join(sandbox, '.node-version'), 'utf8'), '24\n')

    writeCommonScaffoldingFiles({
      localPath: sandbox,
      owner: 'acme',
      repoName: 'acme-saas',
      description: 'Brand neutral customer starter',
      mainBranch: 'main',
      devBranch: 'dev',
      mode: 'app',
      projectType: 'fullstack',
      surfaces: {
        landingPage: true,
        authPages: true,
        dashboard: true,
        profile: true,
        cookieDialog: true,
        backoffice: true
      }
    })

    // 2-Layer Progressive Disclosure: zero `@eggy/` or `@../../` eager double-expansion in AGENTS/CLAUDE/GEMINI
    for (const mdRel of [
      'AGENTS.md',
      'CLAUDE.md',
      'GEMINI.md',
      'apps/web/AGENTS.md',
      'packages/ui/AGENTS.md',
      'apps/api/AGENTS.md'
    ]) {
      const txt = readFileSync(join(sandbox, mdRel), 'utf8')
      assert.ok(!txt.includes('@eggy/'), `${mdRel} must not eagerly expand @eggy/*`)
      assert.ok(!txt.includes('@../../'), `${mdRel} must not eagerly expand @../../`)
    }
    assert.match(readFileSync(join(sandbox, 'CLAUDE.md'), 'utf8'), /^@AGENTS\.md\n/)
    assert.match(readFileSync(join(sandbox, 'GEMINI.md'), 'utf8'), /^@AGENTS\.md\n/)
    assert.match(readFileSync(join(sandbox, 'AGENTS.md'), 'utf8'), /zero fake import-scanner tests/i)

    writeRunnableProjectFiles({
      localPath: sandbox,
      owner: 'acme',
      repoName: 'acme-saas',
      description: 'Brand neutral customer starter',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'fullstack',
      surfaces: {
        landingPage: true,
        authPages: true,
        dashboard: true,
        profile: true,
        cookieDialog: true,
        backoffice: true
      },
      preserveExisting: true
    })

    // Backend serverless api/index.ts & 0.0.0.0 container bind
    assert.ok(existsSync(join(sandbox, 'apps/api/api/index.ts')))
    assert.match(readFileSync(join(sandbox, 'apps/api/api/index.ts'), 'utf8'), /\.\.\/src\/serverless\.ts/)
    const apiMainTxt = readFileSync(join(sandbox, 'apps/api/src/main.ts'), 'utf8')
    assert.match(apiMainTxt, /process\.env\.HOST \|\| '0\.0\.0\.0'/)
    assert.doesNotMatch(apiMainTxt, /listen\(port, '127\.0\.0\.1'/)

    // Contained SHARED_TELEMETRY_STORE_FILE guard in apps/web
    const authStoreTxt = readFileSync(join(sandbox, 'apps/web/lib/session-server.ts'), 'utf8')
    assert.match(authStoreTxt, /existsSync\(join\(process\.cwd\(\), '\.\.', '\.\.', 'pnpm-workspace\.yaml'\)\)/)

    // Execute emitted `renderQrCodeSvg` in customer `@workspace/core` under Node 24
    const coreModuleUrl = pathToFileURL(join(sandbox, 'packages/core/src/index.ts')).href
    const coreMod = (await import(coreModuleUrl)) as {
      renderQrCodeSvg: (payload: string, size?: number) => string
    }
    assert.equal(typeof coreMod.renderQrCodeSvg, 'function')
    const qrSvg = coreMod.renderQrCodeSvg('otpauth://totp/Acme:alice@acme.io?secret=JBSWY3DPEHPK3PXP', 180)
    assert.match(qrSvg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
    assert.match(qrSvg, /<rect /)

    // Execute all 4 emitted verifier scripts on the scaffolded project to guarantee 100% compatibility
    for (const scriptRel of [
      'scripts/verify-security.mjs',
      'scripts/verify-production-readiness.mjs',
      'scripts/verify-design-system.mjs',
      'scripts/verify-nextjs-best-practices.mjs',
      'scripts/verify-backend-architecture.mjs'
    ]) {
      execFileSync(process.execPath, [join(sandbox, scriptRel)], { cwd: sandbox, stdio: 'pipe' })
    }
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('[D-01, REFORM-MD-1..4] Coolify backend startCmd fallback, pre-push floating tag block, init 2-layer .md, and create --surfaces none --async minimal baseline without GPG prompt', async () => {
  // 1. Coolify backend Dockerfile supports both dist/main.js and Node 24 src/main.ts across package managers
  const coolifyDir = mkdtempSync(join(tmpdir(), 'eggy-w15-s6-coolify-'))
  try {
    writeFileSync(
      join(coolifyDir, 'package.json'),
      JSON.stringify({ name: 'api-svc', version: '0.1.0', scripts: { build: 'node --check src/main.ts', start: 'node src/main.ts' } }),
      'utf8'
    )
    mkdirSync(join(coolifyDir, '.github'), { recursive: true })
    writeFileSync(join(coolifyDir, '.github/eggy.json'), JSON.stringify({ projectType: 'backend', mainBranch: 'main', devBranch: 'dev' }), 'utf8')
    await runCoolifyWorkflow({
      cwd: coolifyDir,
      repo: 'acme/api-svc',
      scaffoldOnly: true,
      overwriteDockerfile: true,
      yes: true
    })
    const dockerfile = readFileSync(join(coolifyDir, 'Dockerfile'), 'utf8')
    assert.match(dockerfile, /if \[ -f dist\/main\.js \]; then exec node dist\/main\.js; else exec node src\/main\.ts; fi/)
  } finally {
    rmSync(coolifyDir, { recursive: true, force: true })
  }

  // 2. `.githooks/pre-push` blocks both SemVer (`v0.9.0`) and floating (`v0`, `v0.9`) tags
  const prePushHook = resolve(process.cwd(), '.githooks/pre-push')
  for (const tagRef of ['refs/tags/v0', 'refs/tags/v0.9', 'refs/tags/v0.9.0']) {
    const hookRun = spawnSync('sh', [prePushHook], {
      input: `HEAD ${'a'.repeat(40)} ${tagRef} ${'0'.repeat(40)}\n`,
      encoding: 'utf8'
    })
    assert.notEqual(hookRun.status, 0, `Expected pre-push to block ${tagRef}`)
    assert.match(hookRun.stderr, /direct push or overwrite of release tag/)
  }

  // 3. `eggy init` emits 2-layer progressive-disclosure `.md` without `@eggy/` double-expansion
  const initRoot = mkdtempSync(join(tmpdir(), 'eggy-w15-s6-init-'))
  const initBare = join(initRoot, 'bare.git')
  const initWork = join(initRoot, 'work')
  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Test Dev',
    GIT_AUTHOR_EMAIL: 'dev@eggy.example',
    GIT_COMMITTER_NAME: 'Test Dev',
    GIT_COMMITTER_EMAIL: 'dev@eggy.example',
    GIT_TERMINAL_PROMPT: '0'
  }
  execFileSync('git', ['init', '--bare', '--initial-branch=main', initBare], { env: gitEnv })
  execFileSync('git', ['clone', initBare, initWork], { env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['config', 'user.name', 'Test Dev'], { cwd: initWork, env: gitEnv })
  execFileSync('git', ['config', 'user.email', 'dev@eggy.example'], { cwd: initWork, env: gitEnv })
  execFileSync('git', ['checkout', '-B', 'main'], { cwd: initWork, env: gitEnv, stdio: 'ignore' })
  writeFileSync(join(initWork, 'package.json'), '{"name":"init-md","version":"0.1.0"}\n', 'utf8')
  execFileSync('git', ['add', '-A'], { cwd: initWork, env: gitEnv })
  execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-m', 'chore: init'], { cwd: initWork, env: gitEnv })
  execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: initWork, env: gitEnv, stdio: 'ignore' })

  // 4. `eggy create --surfaces none --async --yes` emits minimal runnable baseline & omits local GPG prompt
  const createRoot = mkdtempSync(join(tmpdir(), 'eggy-w15-s6-create-'))
  const createBare = join(createRoot, 'remote.git')
  const createTargetDir = join(createRoot, 'min-app')
  execFileSync('git', ['init', '--bare', '--initial-branch=main', createBare], { env: gitEnv })

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('X-OAuth-Scopes', 'repo, read:org, workflow')
    if (url.pathname === '/api/v2/status.json') {
      res.end(JSON.stringify({ status: { indicator: 'none' } }))
      return
    }
    if (url.pathname === '/graphql') {
      let raw = ''
      req.on('data', (c) => (raw += c))
      req.on('end', () => {
        const parsed = JSON.parse(raw || '{}') as {
          variables?: { input?: { name?: string; oid?: string } }
        }
        const brName = parsed.variables?.input?.name ?? 'feat/init-feat'
        const oid = parsed.variables?.input?.oid
        if (brName && oid) {
          try {
            execFileSync('git', ['branch', '-f', brName, oid], { cwd: createBare, env: gitEnv })
          } catch {
            // ignore if oid belongs to initBare
          }
        }
        res.end(
          JSON.stringify({
            data: {
              viewer: { login: 'acme' },
              createLinkedBranch: { linkedBranch: { ref: { name: brName } } }
            }
          })
        )
      })
      return
    }
    if (url.pathname === '/user') {
      res.end(JSON.stringify({ id: 1, node_id: 'U_1', login: 'acme', name: 'Acme', email: 'dev@acme.io', type: 'User' }))
      return
    }
    if (url.pathname === '/user/ssh_signing_keys') {
      res.end(JSON.stringify([]))
      return
    }
    if (url.pathname === '/repos/acme/init-md') {
      res.end(JSON.stringify({ id: 10, node_id: 'R_10', full_name: 'acme/init-md', private: false, default_branch: 'main', owner: { login: 'acme', type: 'User' } }))
      return
    }
    if (url.pathname === '/repos/acme/min-app' && req.method === 'GET') {
      res.statusCode = 404
      res.end(JSON.stringify({ message: 'Not Found' }))
      return
    }
    if (url.pathname === '/user/repos' && req.method === 'POST') {
      res.statusCode = 201
      res.end(
        JSON.stringify({
          id: 20,
          node_id: 'R_20',
          name: 'min-app',
          full_name: 'acme/min-app',
          private: false,
          html_url: 'https://github.com/acme/min-app',
          clone_url: createBare,
          ssh_url: createBare,
          default_branch: 'main'
        })
      )
      return
    }
    if (url.pathname.includes('/contents/README.md') && req.method === 'PUT') {
      const seed = mkdtempSync(join(tmpdir(), 'eggy-seed-'))
      execFileSync('git', ['clone', createBare, seed], { env: gitEnv, stdio: 'ignore' })
      execFileSync('git', ['config', 'user.name', 'GitHub'], { cwd: seed, env: gitEnv })
      execFileSync('git', ['config', 'user.email', 'noreply@github.com'], { cwd: seed, env: gitEnv })
      execFileSync('git', ['checkout', '-B', 'main'], { cwd: seed, env: gitEnv, stdio: 'ignore' })
      writeFileSync(join(seed, 'README.md'), '# min-app\n', 'utf8')
      execFileSync('git', ['add', 'README.md'], { cwd: seed, env: gitEnv })
      execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-m', 'chore: init commit'], { cwd: seed, env: gitEnv })
      execFileSync('git', ['push', 'origin', 'main'], { cwd: seed, env: gitEnv, stdio: 'ignore' })
      const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: seed, env: gitEnv, encoding: 'utf8' }).trim()
      rmSync(seed, { recursive: true, force: true })
      res.statusCode = 201
      res.end(JSON.stringify({ commit: { sha, verification: { verified: true } } }))
      return
    }
    if (url.pathname.endsWith('/git/refs') && req.method === 'POST') {
      let raw = ''
      req.on('data', (c) => (raw += c))
      req.on('end', () => {
        const body = JSON.parse(raw || '{}') as { ref?: string; sha?: string }
        const branch = String(body.ref ?? '').replace(/^refs\/heads\//, '')
        if (branch && body.sha && url.pathname.includes('/min-app/')) {
          execFileSync('git', ['branch', '-f', branch, body.sha], { cwd: createBare, env: gitEnv })
        }
        res.statusCode = 201
        res.end(JSON.stringify({ ref: body.ref, object: { sha: body.sha ?? 'a'.repeat(40) } }))
      })
      return
    }
    if (url.pathname.includes('/git/ref/heads/')) {
      const br = decodeURIComponent(url.pathname.split('/git/ref/heads/')[1] ?? 'main')
      const targetRepo = url.pathname.includes('/min-app/') ? createBare : initBare
      try {
        const sha = execFileSync('git', ['rev-parse', `refs/heads/${br}`], { cwd: targetRepo, env: gitEnv, encoding: 'utf8' }).trim()
        res.end(JSON.stringify({ object: { sha } }))
      } catch {
        res.statusCode = 404
        res.end(JSON.stringify({ message: 'Not Found' }))
      }
      return
    }
    if (url.pathname.endsWith('/issues') && req.method === 'POST') {
      let raw = ''
      req.on('data', (c) => (raw += c))
      req.on('end', () => {
        const body = JSON.parse(raw || '{}') as { title?: string }
        if (body.title === 'feat: init scaff') {
          const sha = execFileSync('git', ['rev-parse', 'refs/heads/dev'], { cwd: createBare, env: gitEnv, encoding: 'utf8' }).trim()
          execFileSync('git', ['branch', '-f', 'feat/init-scaff', sha], { cwd: createBare, env: gitEnv })
        } else if (body.title === 'feat: init feat') {
          const sha = execFileSync('git', ['rev-parse', 'refs/heads/feat/init-scaff'], { cwd: createBare, env: gitEnv, encoding: 'utf8' }).trim()
          execFileSync('git', ['branch', '-f', 'feat/init-feat', sha], { cwd: createBare, env: gitEnv })
        }
        res.statusCode = 201
        res.end(JSON.stringify({ number: 1, node_id: 'I_1', title: body.title ?? 'feat: init', html_url: 'https://github.com/acme/min-app/issues/1' }))
      })
      return
    }
    if (url.pathname.endsWith('/issues') && req.method === 'GET') {
      res.end(JSON.stringify([]))
      return
    }
    if (url.pathname.endsWith('/pulls') && req.method === 'GET') {
      res.end(JSON.stringify([]))
      return
    }
    if (url.pathname.endsWith('/pulls') && req.method === 'POST') {
      res.statusCode = 201
      res.end(JSON.stringify({ number: 2, node_id: 'PR_2', html_url: 'https://github.com/acme/min-app/pull/2' }))
      return
    }
    if (url.pathname.endsWith('/rulesets')) {
      res.end(JSON.stringify([]))
      return
    }
    if (url.pathname.includes('/installations')) {
      res.end(JSON.stringify({ total_count: 0, installations: [] }))
      return
    }
    res.end(JSON.stringify({ ok: true }))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const port = (server.address() as { port: number }).port
  const apiEnv: NodeJS.ProcessEnv = {
    ...gitEnv,
    GH_TOKEN: TOKEN,
    GITHUB_API_URL: `http://127.0.0.1:${port}`,
    GITHUB_GRAPHQL_URL: `http://127.0.0.1:${port}/graphql`,
    GITHUB_STATUS_URL: `http://127.0.0.1:${port}/api/v2/status.json`,
    NPM_REGISTRY_PING_URL: `http://127.0.0.1:${port}/api/v2/status.json`
  }

  try {
    await runInitWorkflow({
      cwd: initWork,
      repo: 'acme/init-md',
      overwrite: true,
      env: apiEnv
    })
    assert.ok(!readFileSync(join(initWork, 'AGENTS.md'), 'utf8').includes('@eggy/'))
    assert.ok(!readFileSync(join(initWork, 'CLAUDE.md'), 'utf8').includes('@eggy/'))
    assert.match(readFileSync(join(initWork, 'AGENTS.md'), 'utf8'), /zero fake import-scanner tests/i)

    const createOut: string[] = []
    const createErr: string[] = []
    const createCode = await runCli(
      [
        'create',
        'acme/min-app',
        '--dir',
        createTargetDir,
        '--surfaces',
        'none',
        '--deployment',
        'none',
        '--eggy',
        'none',
        '--reviewer',
        'none',
        '--tester',
        'none',
        '--skip-install',
        '--async',
        '--yes'
      ],
      {
        cwd: createRoot,
        env: apiEnv,
        sshDir: join(createRoot, 'empty-ssh'),
        stdout: (l) => createOut.push(l),
        stderr: (l) => createErr.push(l)
      }
    )
    assert.equal(createCode, 0, createErr.join('\n'))
    assert.ok(existsSync(join(createTargetDir, 'package.json')))
    assert.ok(existsSync(join(createTargetDir, 'test/baseline.test.mjs')))
    assert.doesNotMatch(createOut.join('\n'), /commit\.gpgsign true/)
    assert.match(createErr.join('\n'), /Async handoff: 'feat\/init-feat' is branched ahead of Pull Request #2/)
  } finally {
    server.close()
    rmSync(initRoot, { recursive: true, force: true })
    rmSync(createRoot, { recursive: true, force: true })
  }
})
