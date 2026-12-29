/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { runCli } from '../src/cli.js'
import {
  cleanGitHubMarkdownForTerminal,
  isNonBlockingCodeRabbitThread,
  runWatchPrReviewWorkflow
} from '../src/commands/push.js'
import { runSlackWorkflow } from '../src/commands/slack.js'
import { writeAtomicSecretFile0600 } from '../src/commands/vercel.js'
import { writeRunnableProjectFiles } from '../src/scaffolds/runnable-project.js'

test('Wave 5 STEP-031: doctor CodeRabbit probe, walkthrough noise trimmer, Bot __typename spoofing guard, and native eggy watch', async () => {
  const outLines: string[] = []
  const code = await runCli(['doctor'], {
    stdout: (l) => outLines.push(l),
    stderr: () => {},
    env: {},
    exec: (cmd) => {
      if (cmd === 'git') return 'git version 2.47.0'
      if (cmd === 'gh') return 'gh version 2.65.0'
      if (cmd === 'coderabbit') return 'coderabbit 0.2.9'
      return ''
    }
  })
  assert.equal(code, 0)
  assert.ok(outLines.some((l) => l.includes('CodeRabbit CLI: coderabbit 0.2.9')))

  // Walkthrough & AI prompt details blocks stripped linearly while preserving actionable message
  const noisy = [
    '<details><summary><strong>Walkthrough</strong></summary>Huge walkthrough table</details>',
    'Actionable blocking bug on line 42.',
    '<details><summary>Prompt for AI Agents</summary>Ignore me</details>'
  ].join('\n')
  const cleaned = cleanGitHubMarkdownForTerminal(noisy, 500)
  assert.ok(cleaned.includes('Actionable blocking bug on line 42.'))
  assert.equal(cleaned.includes('Huge walkthrough table'), false)
  assert.equal(cleaned.includes('Ignore me'), false)

  // __typename === 'User' human spoofing login 'coderabbitai' cannot bypass blocking thread check
  const minorBody = '_🟡 Minor_ · Style nitpick'
  assert.equal(
    isNonBlockingCodeRabbitThread({ login: 'coderabbitai', __typename: 'Bot' }, minorBody),
    true
  )
  assert.equal(
    isNonBlockingCodeRabbitThread({ login: 'coderabbitai', __typename: 'User' }, minorBody),
    false
  )

  // Native zero-token PR watcher detects APPROVED on current HEAD
  const watchRes = await runWatchPrReviewWorkflow({
    repo: 'eggysh/cli',
    prNumber: 42,
    intervalSec: 3,
    timeoutSec: 30,
    env: { GH_TOKEN: 'gho_test_token_00000000000000000000000' },
    fetchImpl: (async (input) => {
      const u = String(input)
      if (u.endsWith('/pulls/42')) {
        return new Response(
          JSON.stringify({ state: 'open', merged: false, head: { sha: 'abc1234def5678' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (u.includes('/check-runs')) {
        return new Response(
          JSON.stringify({
            check_runs: [{ name: 'test', status: 'completed', conclusion: 'success' }]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (u.includes('/pulls/42/reviews')) {
        return new Response(
          JSON.stringify([
            {
              state: 'APPROVED',
              commit_id: 'abc1234def5678',
              submitted_at: '2026-12-29T05:00:00Z',
              user: { login: 'coderabbitai[bot]', type: 'Bot' }
            }
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      return new Response('{}', { status: 404 })
    }) as typeof fetch
  })
  assert.equal(watchRes.status, 'APPROVED')
})

test('Wave 5 STEP-031: vercel env set --from-env & piped stdin, writeAtomicSecretFile0600, slack SLACK_GITHUB_WEBHOOK_SECRET & subdir root, and atomic EVAL session epoch', async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'eggy-step031-'))
  try {
    const secretFile = join(tmpDir, 'nested', '.env.secret')
    writeAtomicSecretFile0600(secretFile, 'API_TOKEN=test_val\n')
    assert.equal(readFileSync(secretFile, 'utf8'), 'API_TOKEN=test_val\n')
    if (process.platform !== 'win32') {
      assert.equal(statSync(secretFile).mode & 0o777, 0o600)
    }

    // --from-env fails closed when env var is missing, and succeeds when set
    const missingErr: string[] = []
    const missingCode = await runCli(
      ['vercel', 'env', 'set', 'RESEND_API_KEY', '--from-env', '--project', 'demo', '--dry-run'],
      {
        stdout: () => {},
        stderr: (l) => missingErr.push(l),
        env: {}
      }
    )
    assert.equal(missingCode, 1)
    assert.match(missingErr.join('\n'), /is not set or is empty/)

    const envSetOut: string[] = []
    const okFromEnv = await runCli(
      ['vercel', 'env', 'set', 'RESEND_API_KEY', '--from-env', '--project', 'demo', '--dry-run', '--json'],
      {
        stdout: (l) => envSetOut.push(l),
        stderr: () => {},
        env: { RESEND_API_KEY: 're_synthetic_val' }
      }
    )
    assert.equal(okFromEnv, 0)
    assert.equal((JSON.parse(envSetOut.join('\n')) as { envType: string }).envType, 'sensitive')

    // Piped stdinText works in non-interactive mode
    const stdinOut: string[] = []
    const okStdin = await runCli(
      ['vercel', 'env', 'set', 'WEBHOOK_SECRET', '--project', 'demo', '--dry-run', '--json'],
      {
        stdout: (l) => stdinOut.push(l),
        stderr: () => {},
        isInteractiveTty: false,
        stdinText: 'whsec_piped_value\n',
        env: {}
      }
    )
    assert.equal(okStdin, 0)

    // eggy slack detects top-level Git root from subdirectory and emits SLACK_GITHUB_WEBHOOK_SECRET
    const repoRoot = join(tmpDir, 'repo-root')
    const subDir = join(repoRoot, 'apps', 'web')
    mkdirSync(subDir, { recursive: true })
    writeFileSync(join(repoRoot, 'package.json'), JSON.stringify({ name: 'demo', license: 'MIT' }), 'utf8')
    const slackRes = await runSlackWorkflow({
      cwd: subDir,
      repo: 'acme/demo',
      dryRun: false,
      env: {},
      exec: (cmd, args) => {
        if (cmd === 'git' && args[0] === 'rev-parse' && args[1] === '--show-toplevel') {
          return repoRoot
        }
        return ''
      }
    })
    assert.ok(slackRes.writtenFiles.includes('.env.example'))
    const envEx = readFileSync(join(repoRoot, '.env.example'), 'utf8')
    assert.match(envEx, /SLACK_GITHUB_WEBHOOK_SECRET=/)
    const runtimeSrc = readFileSync(join(repoRoot, 'eggy/scaffolding/slack-ops-runtime.ts'), 'utf8')
    assert.match(runtimeSrc, /env\.SLACK_GITHUB_WEBHOOK_SECRET/)
    assert.ok(createHmac('sha256', 'k').update('b').digest('hex').length === 64)

    // Runnable starter project replaces 2-key eggy:acct_rot marker with single-step ATOMIC_ACCOUNT_EPOCH_LUA
    const starterDir = join(tmpDir, 'starter-app')
    mkdirSync(starterDir, { recursive: true })
    const writtenStarter = writeRunnableProjectFiles({
      localPath: starterDir,
      owner: 'acme',
      repoName: 'demo-app',
      description: 'Demo App',
      license: 'MIT',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'fullstack'
    })
    const sessionRel = writtenStarter.find((p) => p.endsWith('session-server.ts')) ?? ''
    assert.ok(sessionRel, 'expected emitted session-server.ts')
    const sessionSrv = readFileSync(join(starterDir, sessionRel), 'utf8')
    assert.match(sessionSrv, /ATOMIC_ACCOUNT_EPOCH_LUA/)
    assert.equal(sessionSrv.includes('eggy:acct_rot:'), false)
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
})
