/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { parseCloneRepoInput, runCli } from '../src/index.js'

test('parseCloneRepoInput: supports owner/repo shorthand, HTTPS, SSH, file://, and rejects flag injection / unsafe transports', () => {
  const shorthand = parseCloneRepoInput('mnrendra/eggy-saas')
  assert.equal(shorthand.owner, 'mnrendra')
  assert.equal(shorthand.repo, 'eggy-saas')
  assert.equal(shorthand.remoteUrl, 'https://github.com/mnrendra/eggy-saas.git')

  const sshShorthand = parseCloneRepoInput('mnrendra/eggy-saas', { ssh: true })
  assert.equal(sshShorthand.remoteUrl, 'git@github.com:mnrendra/eggy-saas.git')

  const httpsUrl = parseCloneRepoInput('https://github.com/eggysh/cloud-starter')
  assert.equal(httpsUrl.owner, 'eggysh')
  assert.equal(httpsUrl.repo, 'cloud-starter')
  assert.equal(httpsUrl.remoteUrl, 'https://github.com/eggysh/cloud-starter.git')

  const scpUrl = parseCloneRepoInput('git@github.com:eggysh/cloud-starter.git')
  assert.equal(scpUrl.owner, 'eggysh')
  assert.equal(scpUrl.repo, 'cloud-starter')
  assert.equal(scpUrl.remoteUrl, 'git@github.com:eggysh/cloud-starter.git')

  // Security guards
  assert.throws(() => parseCloneRepoInput('--upload-pack=evil'), /Invalid repository target/)
  assert.throws(() => parseCloneRepoInput('ext::evil'), /forbidden/i)
  assert.throws(() => parseCloneRepoInput('ext::sh -c evil'), /Invalid repository target|forbidden/i)
  assert.throws(() => parseCloneRepoInput('http://github.com/mnrendra/app.git'), /Cleartext HTTP/i)
  assert.throws(() => parseCloneRepoInput('https://tok@github.com/mnrendra/app.git'), /plaintext credentials/i)
  assert.throws(() => parseCloneRepoInput('mnrendra/..'), /Invalid repository name/)
})

test('eggy clone E2E: clones repository, tracks dev, checks out feat/init-feat, activates .githooks, and bootstraps 0600 .env cleanly', async () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-clone-e2e-'))
  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Eggy Bot',
    GIT_AUTHOR_EMAIL: 'bot@eggy.example',
    GIT_COMMITTER_NAME: 'Eggy Bot',
    GIT_COMMITTER_EMAIL: 'bot@eggy.example',
    GIT_CONFIG_NOSYSTEM: '1'
  }
  try {
    const bareRemote = join(sandbox, 'cloud-saas.git')
    const seedWork = join(sandbox, 'seed')
    const cloneWorkspace = join(sandbox, 'workspace')
    const fakeHome = join(sandbox, 'home')
    mkdirSync(bareRemote, { recursive: true })
    mkdirSync(seedWork, { recursive: true })
    mkdirSync(cloneWorkspace, { recursive: true })
    mkdirSync(fakeHome, { recursive: true })

    execFileSync('git', ['init', '--bare', '--initial-branch=main'], { cwd: bareRemote, env: gitEnv })
    execFileSync('git', ['init', '--initial-branch=main'], { cwd: seedWork, env: gitEnv })
    execFileSync('git', ['remote', 'add', 'origin', bareRemote], { cwd: seedWork, env: gitEnv })

    // 1. main: `chore: init commit`
    writeFileSync(join(seedWork, 'README.md'), '# Cloud SaaS\n', 'utf8')
    execFileSync('git', ['add', 'README.md'], { cwd: seedWork, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'chore: init commit'], { cwd: seedWork, env: gitEnv })
    execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: seedWork, env: gitEnv })

    // 2. dev: `feat: init scaff (#1)` (squash-merged scaffolding)
    execFileSync('git', ['checkout', '-b', 'dev'], { cwd: seedWork, env: gitEnv })
    mkdirSync(join(seedWork, '.githooks'), { recursive: true })
    writeFileSync(join(seedWork, '.githooks', 'pre-commit'), '#!/bin/sh\nexit 0\n', {
      encoding: 'utf8',
      mode: 0o755
    })
    writeFileSync(
      join(seedWork, '.env.example'),
      ['APP_URL=', 'AUTH_SECRET=replace-me', 'ENCRYPTION_MASTER_KEY=replace-me', ''].join('\n'),
      'utf8'
    )
    execFileSync('git', ['add', '-A'], { cwd: seedWork, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'feat: init scaff (#1)'], { cwd: seedWork, env: gitEnv })
    execFileSync('git', ['push', '-u', 'origin', 'dev'], { cwd: seedWork, env: gitEnv })

    // 3. feat/init-feat created from dev
    execFileSync('git', ['checkout', '-b', 'feat/init-feat'], { cwd: seedWork, env: gitEnv })
    execFileSync('git', ['push', '-u', 'origin', 'feat/init-feat'], { cwd: seedWork, env: gitEnv })

    const out: string[] = []
    const err: string[] = []
    const bareFileUrl = pathToFileURL(bareRemote).href
    const code = await runCli(['clone', bareFileUrl, '--skip-install', '--json'], {
      cwd: cloneWorkspace,
      homeDirectory: fakeHome,
      allowNestedGit: true,
      env: gitEnv,
      stdout: (l) => out.push(l),
      stderr: (l) => err.push(l)
    })

    assert.equal(code, 0, err.join('\n'))
    const parsed = JSON.parse(out.join('\n')) as {
      repository: string
      localPath: string
      checkedOutBranch: string
      trackedRemoteBranch: string | null
      hooksActivated: boolean
      envBootstrapped: boolean
      branches: { current: string; local: string[] }
    }

    assert.equal(parsed.repository, 'cloud-saas')
    assert.equal(parsed.checkedOutBranch, 'feat/init-feat')
    assert.equal(parsed.trackedRemoteBranch, 'origin/feat/init-feat')
    assert.equal(parsed.branches.current, 'feat/init-feat')
    assert.equal(parsed.branches.local.includes('dev'), true)
    assert.equal(parsed.hooksActivated, true)
    assert.equal(parsed.envBootstrapped, true)

    const clonedDir = join(cloneWorkspace, 'cloud-saas')
    assert.equal(existsSync(join(clonedDir, '.env')), true)
    const envBody = readFileSync(join(clonedDir, '.env'), 'utf8')
    assert.match(envBody, /^AUTH_SECRET=[0-9a-f]{64}$/m)
    assert.match(envBody, /^ENCRYPTION_MASTER_KEY=[0-9a-f]{64}$/m)
    assert.match(envBody, /^APP_URL=http:\/\/localhost:3000$/m)

    if (process.platform !== 'win32') {
      const mode = statSync(join(clonedDir, '.env')).mode & 0o777
      assert.equal(mode, 0o600)
    }

    const statusPorcelain = execFileSync('git', ['status', '--porcelain'], {
      cwd: clonedDir,
      env: gitEnv,
      encoding: 'utf8'
    }).trim()
    assert.equal(statusPorcelain, '', 'Bootstrapped .env must be excluded from git status')

    // Also verify `eggy help clone` and `eggy help --json` include `clone`
    const helpOut: string[] = []
    const helpCode = await runCli(['help', 'clone', '--json'], {
      stdout: (l) => helpOut.push(l),
      stderr: () => {}
    })
    assert.equal(helpCode, 0)
    const helpJson = JSON.parse(helpOut.join('\n')) as { topic: string; commands: Array<{ command: string }> }
    assert.equal(helpJson.topic, 'clone')
    assert.equal(helpJson.commands[0]?.command, 'clone')
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})
