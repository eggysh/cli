/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { runCli, type ExecRunner } from '../src/index.js'
import {
  assertSafeStagedFilesBeforeCommit,
  runCommandSyncWithDiagnosticCapture,
  runFastUncommittedFileChecks,
  runStagedIndexSyntaxChecks,
  selectCherryRebaseLowerBound
} from '../src/commands/commit.js'

function createSandboxRepo(prefix: string): {
  sandbox: string
  repoDir: string
  gitEnv: NodeJS.ProcessEnv
  exec: ExecRunner
} {
  const sandbox = mkdtempSync(join(tmpdir(), prefix))
  const repoDir = join(sandbox, 'repo')
  mkdirSync(repoDir, { recursive: true })
  writeFileSync(
    join(sandbox, 'gitconfig'),
    '[user]\n\tname = Test\n\temail = test@example.com\n[commit]\n\tgpgsign = false\n',
    'utf8'
  )
  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(sandbox, 'gitconfig'),
    GIT_TERMINAL_PROMPT: '0'
  }
  delete gitEnv.GH_TOKEN
  delete gitEnv.GITHUB_TOKEN
  execFileSync('git', ['init', '--initial-branch=main'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
  const exec: ExecRunner = (cmd, args, opts) => {
    if (cmd === 'gh' && args[0] === '--version') return 'gh version 2.65.0'
    return execFileSync(cmd, args, {
      cwd: opts?.cwd,
      env: opts?.env ?? gitEnv,
      encoding: 'utf8',
      maxBuffer: opts?.maxBuffer ?? 64 * 1024 * 1024,
      ...(opts?.input !== undefined
        ? { input: opts.input, stdio: ['pipe', 'pipe', 'pipe'] as const }
        : { stdio: ['ignore', 'pipe', 'pipe'] as const })
    })
  }
  return { sandbox, repoDir, gitEnv, exec }
}

test('runCommandSyncWithDiagnosticCapture escalates to SIGKILL and settles when SIGTERM is ignored', async () => {
  const started = Date.now()
  await assert.rejects(
    runCommandSyncWithDiagnosticCapture(
      process.execPath,
      ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"],
      { cwd: tmpdir(), timeoutMs: 300, killGraceMs: 200 }
    ),
    /ETIMEDOUT after 300ms/
  )
  assert.ok(Date.now() - started < 5000, 'must settle within a bounded time')
})

test('runCommandSyncWithDiagnosticCapture settles even when a descendant keeps stdio pipes open', async () => {
  const started = Date.now()
  const script = [
    "const { spawn } = require('node:child_process')",
    "const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 4000)'], { stdio: 'inherit', detached: true })",
    'c.unref()',
    "process.on('SIGTERM', () => {})",
    'setInterval(() => {}, 1000)'
  ].join('; ')
  await assert.rejects(
    runCommandSyncWithDiagnosticCapture(process.execPath, ['-e', script], {
      cwd: tmpdir(),
      timeoutMs: 300,
      killGraceMs: 200
    }),
    /ETIMEDOUT/
  )
  assert.ok(Date.now() - started < 3000, 'must not wait for the descendant to close the pipes')
})

test('runCommandSyncWithDiagnosticCapture still resolves normal successful commands', async () => {
  const out = await runCommandSyncWithDiagnosticCapture(process.execPath, ['-e', "process.stdout.write('ok')"], {
    cwd: tmpdir(),
    timeoutMs: 10_000
  })
  assert.equal(out, 'ok')
})

test('secret scan fallback reads the staged index blob, never the working copy', () => {
  const { sandbox, repoDir, gitEnv, exec } = createSandboxRepo('eggy-commit-r2-scan-')
  try {
    const dummySecret = ['sk', 'live', '0123456789abcdefghij'].join('_')
    writeFileSync(join(repoDir, 'config.ts'), `export const key = "${dummySecret}"\n`, 'utf8')
    execFileSync('git', ['add', 'config.ts'], { cwd: repoDir, env: gitEnv })
    // Replace the working copy with harmless content without staging it
    writeFileSync(join(repoDir, 'config.ts'), 'export const key = ""\n', 'utf8')

    // Simulate the unified diff exceeding maxBuffer (both combined and per-file attempts fail)
    const diffFailingExec: ExecRunner = (cmd, args, opts) => {
      if (cmd === 'git' && args.includes('diff') && args.includes('-U0')) {
        throw new Error('ENOBUFS: maxBuffer exceeded')
      }
      return exec(cmd, args, opts)
    }
    assert.throws(
      () => assertSafeStagedFilesBeforeCommit({ repoRoot: repoDir, exec: diffFailingExec, env: gitEnv }),
      /config\.ts \(potential hardcoded secret/
    )

    // Unreadable staged blob fails closed instead of trusting the working copy
    execFileSync('git', ['add', 'config.ts'], { cwd: repoDir, env: gitEnv })
    const blobFailingExec: ExecRunner = (cmd, args, opts) => {
      if (cmd === 'git' && args[0] === 'cat-file') throw new Error('cat-file failed')
      return diffFailingExec(cmd, args, opts)
    }
    assert.throws(
      () => assertSafeStagedFilesBeforeCommit({ repoRoot: repoDir, exec: blobFailingExec, env: gitEnv }),
      /config\.ts \(unable to scan staged file content safely \(fail-closed\)\)/
    )

    // Harmless staged content passes through the bounded index fallback
    assertSafeStagedFilesBeforeCommit({ repoRoot: repoDir, exec: diffFailingExec, env: gitEnv })
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('--staged syntax checks validate the index snapshot instead of the working copy', async () => {
  const { sandbox, repoDir, gitEnv, exec } = createSandboxRepo('eggy-commit-r2-syntax-')
  try {
    // Broken staged JSON with a repaired (unstaged) working copy must fail
    writeFileSync(join(repoDir, 'data.json'), '{broken}\n', 'utf8')
    execFileSync('git', ['add', 'data.json'], { cwd: repoDir, env: gitEnv })
    writeFileSync(join(repoDir, 'data.json'), '{"ok":true}\n', 'utf8')
    await assert.rejects(
      runFastUncommittedFileChecks({
        repoRoot: repoDir,
        candidateRelPaths: ['data.json'],
        stagedIndex: true,
        env: gitEnv
      }),
      /Staged JSON syntax check failed in 'data\.json'/
    )
    // Working-copy mode keeps validating the working copy
    await runFastUncommittedFileChecks({ repoRoot: repoDir, candidateRelPaths: ['data.json'], env: gitEnv })

    // Valid staged JSON with a broken unstaged working copy passes in index mode
    execFileSync('git', ['add', 'data.json'], { cwd: repoDir, env: gitEnv })
    writeFileSync(join(repoDir, 'data.json'), '{broken}\n', 'utf8')
    await runFastUncommittedFileChecks({
      repoRoot: repoDir,
      candidateRelPaths: ['data.json'],
      stagedIndex: true,
      env: gitEnv
    })

    // Broken staged JavaScript with a repaired working copy must fail
    writeFileSync(join(repoDir, 'broken.js'), 'const a = {\n', 'utf8')
    execFileSync('git', ['add', 'broken.js'], { cwd: repoDir, env: gitEnv })
    writeFileSync(join(repoDir, 'broken.js'), 'const a = {}\n', 'utf8')
    assert.throws(
      () => runStagedIndexSyntaxChecks({ repoRoot: repoDir, candidateRelPaths: ['broken.js'], env: gitEnv, exec }),
      /Staged syntax check failed in 'broken\.js'/
    )

    // ESM syntax: `.mjs` explicit, `.js` via detection, `.js` under a staged `"type": "module"` package
    writeFileSync(join(repoDir, 'esm.mjs'), 'import x from "y"\nexport const a = x\n', 'utf8')
    writeFileSync(join(repoDir, 'detect.js'), 'export const b = await Promise.resolve(1)\n', 'utf8')
    mkdirSync(join(repoDir, 'pkg'), { recursive: true })
    writeFileSync(join(repoDir, 'pkg/package.json'), '{"type":"module"}\n', 'utf8')
    writeFileSync(join(repoDir, 'pkg/mod.js'), 'export default 1\n', 'utf8')
    writeFileSync(join(repoDir, 'cjs.cjs'), 'module.exports = 1\n', 'utf8')
    execFileSync('git', ['add', 'esm.mjs', 'detect.js', 'pkg', 'cjs.cjs'], { cwd: repoDir, env: gitEnv })
    runStagedIndexSyntaxChecks({
      repoRoot: repoDir,
      candidateRelPaths: ['esm.mjs', 'detect.js', 'pkg/mod.js', 'pkg/package.json', 'cjs.cjs'],
      env: gitEnv,
      exec
    })

    // ESM syntax in a `.cjs` file is rejected
    writeFileSync(join(repoDir, 'bad.cjs'), 'export const c = 1\n', 'utf8')
    execFileSync('git', ['add', 'bad.cjs'], { cwd: repoDir, env: gitEnv })
    assert.throws(
      () => runStagedIndexSyntaxChecks({ repoRoot: repoDir, candidateRelPaths: ['bad.cjs'], env: gitEnv, exec }),
      /Staged syntax check failed in 'bad\.cjs'/
    )
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('selectCherryRebaseLowerBound never drops unique commits preceding an equivalent one', () => {
  assert.equal(selectCherryRebaseLowerBound([]), '')
  assert.equal(
    selectCherryRebaseLowerBound([
      { sign: '+', sha: 'aaa' },
      { sign: '-', sha: 'bbb' }
    ]),
    ''
  )
  assert.equal(
    selectCherryRebaseLowerBound([
      { sign: '-', sha: 'aaa' },
      { sign: '-', sha: 'bbb' },
      { sign: '+', sha: 'ccc' },
      { sign: '-', sha: 'ddd' }
    ]),
    'bbb'
  )
  assert.equal(
    selectCherryRebaseLowerBound([
      { sign: '-', sha: 'aaa' },
      { sign: '+', sha: 'bbb' }
    ]),
    'aaa'
  )
})

function initGovernedRepo(repoDir: string, gitEnv: NodeJS.ProcessEnv, branch: string): void {
  mkdirSync(join(repoDir, '.github'), { recursive: true })
  writeFileSync(
    join(repoDir, '.github/eggy.json'),
    JSON.stringify({ mainBranch: 'main', devBranch: 'dev', accountType: 'personal', gitopsMode: 'app' }),
    'utf8'
  )
  writeFileSync(join(repoDir, 'README.md'), 'init\n', 'utf8')
  execFileSync('git', ['add', '-A'], { cwd: repoDir, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', 'dev'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['checkout', '-b', branch], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
}

test('fix/* commits targeting release/hotfix staging bases reject breaking changes', async () => {
  const { sandbox, repoDir, gitEnv, exec } = createSandboxRepo('eggy-commit-r2-breaking-')
  try {
    initGovernedRepo(repoDir, gitEnv, 'fix/patch')
    writeFileSync(join(repoDir, 'fix.ts'), 'export const fixed = true\n', 'utf8')
    const runCommit = async (args: string[]): Promise<{ code: number; err: string }> => {
      const errLines: string[] = []
      const code = await runCli(['commit', '--base', 'release/v0.1.0', '--no-sync', '--dry-run', ...args], {
        cwd: repoDir,
        env: gitEnv,
        exec,
        stdout: () => {},
        stderr: (l) => errLines.push(l)
      })
      return { code, err: errLines.join('\n') }
    }

    const flagged = await runCommit(['--breaking'])
    assert.equal(flagged.code, 1)
    assert.match(flagged.err, /Breaking changes are not allowed on 'fix\/patch' targeting staging branch 'release\/v0\.1\.0'/)

    const bangTitle = await runCommit(['-m', 'fix!: drop legacy api'])
    assert.equal(bangTitle.code, 1)
    assert.match(bangTitle.err, /Breaking changes are not allowed/)

    const footer = await runCommit(['-m', 'fix: patch', '-d', 'BREAKING CHANGE: removes api'])
    assert.equal(footer.code, 1)
    assert.match(footer.err, /Breaking changes are not allowed/)

    const ordinary = await runCommit(['-m', 'fix: patch null guard'])
    assert.equal(ordinary.code, 0, ordinary.err)

    // Strict SOP: non-`fix` commit messages (`feat:`, `chore:`, `docs:`) on a `fix/*` branch targeting `release/v*` or `hotfix/v*` MUST be rejected!
    const featOnRelease = await runCommit(['-m', 'feat: add billing page during uat'])
    assert.equal(featOnRelease.code, 1)
    assert.match(featOnRelease.err, /Non-fix commit 'feat: add billing page during uat'/)
    assert.match(
      featOnRelease.err,
      /eggy task feat "add billing page during uat" --carry/
    )

    const choreOnHotfixErr: string[] = []
    const choreOnHotfixCode = await runCli(
      ['commit', '--base', 'hotfix/v0.2.1', '--no-sync', '--dry-run', '-m', 'chore: bump deps'],
      {
        cwd: repoDir,
        env: gitEnv,
        exec,
        stdout: () => {},
        stderr: (l) => choreOnHotfixErr.push(l)
      }
    )
    assert.equal(choreOnHotfixCode, 1)
    assert.match(choreOnHotfixErr.join('\n'), /Non-fix commit 'chore: bump deps'/)
    assert.match(choreOnHotfixErr.join('\n'), /eggy task chore "bump deps" --carry/)

    // Malformed non-`v<semver>` release/hotfix base targets (`release/0.2.0`, `release/foo`, `hotfix/0.2.1`, `hotfix/foo`) MUST fail closed!
    for (const badBase of ['release/0.2.0', 'release/foo', 'hotfix/0.2.1', 'hotfix/foo']) {
      const badBaseErr: string[] = []
      const badBaseCode = await runCli(
        ['commit', '--base', badBase, '--no-sync', '--dry-run', '-m', 'fix: patch'],
        {
          cwd: repoDir,
          env: gitEnv,
          exec,
          stdout: () => {},
          stderr: (l) => badBaseErr.push(l)
        }
      )
      assert.equal(badBaseCode, 1, `Expected malformed base '${badBase}' to be rejected`)
      assert.match(
        badBaseErr.join('\n'),
        /Invalid (?:release staging|hotfix) target branch/,
        `Unexpected error for '${badBase}': ${badBaseErr.join('\n')}`
      )
    }

    // Non-`fix/*` branch (`feat/sneak` or `fix-breaking/drop`) targeting `release/v0.2.0` or custom `rel/v0.2.0` MUST fail closed!
    writeFileSync(
      join(repoDir, '.github/eggy.json'),
      JSON.stringify({
        mainBranch: 'main',
        devBranch: 'dev',
        releaseBranch: 'rel/v*',
        hotfixBranch: 'hotfix/v*'
      }),
      'utf8'
    )
    execFileSync('git', ['checkout', '-b', 'feat/sneak'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    const sneakErr: string[] = []
    const sneakCode = await runCli(
      ['commit', '--base', 'rel/v0.2.0', '--no-sync', '--dry-run', '-m', 'feat: sneak'],
      {
        cwd: repoDir,
        env: gitEnv,
        exec,
        stdout: () => {},
        stderr: (l) => sneakErr.push(l)
      }
    )
    assert.equal(sneakCode, 1)
    assert.match(sneakErr.join('\n'), /must originate from a 'fix\/\.\.\.' branch/)
    assert.match(sneakErr.join('\n'), /eggy task feat "<summary>" --carry/)
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('untrusted repositories never silently disable explicitly configured custom hooks', async () => {
  const { sandbox, repoDir, gitEnv, exec } = createSandboxRepo('eggy-commit-r2-hooks-')
  try {
    initGovernedRepo(repoDir, gitEnv, 'feat/hooks')
    mkdirSync(join(repoDir, '.husky/_'), { recursive: true })
    const marker = join(sandbox, 'hook-ran')
    writeFileSync(join(repoDir, '.husky/_/pre-commit'), `#!/bin/sh\ntouch '${marker}'\n`, { mode: 0o755 })
    execFileSync('git', ['config', '--local', 'core.hooksPath', '.husky/_'], { cwd: repoDir, env: gitEnv })
    writeFileSync(join(repoDir, 'feature.ts'), 'export const feature = 1\n', 'utf8')
    const headBefore = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoDir, env: gitEnv, encoding: 'utf8' }).trim()

    const errLines: string[] = []
    const blocked = await runCli(['commit', '--no-sync', '-m', 'feat: add feature'], {
      cwd: repoDir,
      env: gitEnv,
      exec,
      stdout: () => {},
      stderr: (l) => errLines.push(l)
    })
    assert.equal(blocked, 1)
    const errText = errLines.join('\n')
    assert.match(errText, /Refusing to silently disable the Git hooks configured at core\.hooksPath='\.husky\/_'/)
    assert.match(errText, /eggy\.hooksTrusted true/)
    assert.match(errText, /eggy commit --skip-verify/)
    assert.equal(
      execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoDir, env: gitEnv, encoding: 'utf8' }).trim(),
      headBefore
    )

    // Explicit --skip-verify approval commits without executing the untrusted hook scripts
    const skipErr: string[] = []
    const approved = await runCli(['commit', '--no-sync', '--skip-verify', '-m', 'feat: add feature'], {
      cwd: repoDir,
      env: gitEnv,
      exec,
      stdout: () => {},
      stderr: (l) => skipErr.push(l)
    })
    assert.equal(approved, 0, skipErr.join('\n'))
    assert.notEqual(
      execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoDir, env: gitEnv, encoding: 'utf8' }).trim(),
      headBefore
    )
    assert.equal(existsSync(marker), false, 'untrusted hook scripts must never execute')
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('eggy commit --check executes workspace unit/integration/component/E2E suites, ESLint (flat & legacy), security checks, & requireTaskTests gate', async () => {
  const { sandbox, repoDir, gitEnv, exec } = createSandboxRepo('eggy-commit-r2-strict-rules-')
  try {
    initGovernedRepo(repoDir, gitEnv, 'feat/strict-task-checks')
    execFileSync('git', ['config', '--local', 'eggy.hooksTrusted', 'true'], {
      cwd: repoDir,
      env: gitEnv
    })

    // 1. Configure package.json with unit, integration, component, e2e, and check:security scripts + legacy .eslintrc.json + stub local eslint binary
    const suiteLogPath = join(sandbox, 'suite-invocations.log')
    mkdirSync(join(repoDir, 'node_modules/eslint/bin'), { recursive: true })
    mkdirSync(join(repoDir, 'scripts'), { recursive: true })
    mkdirSync(join(repoDir, 'src'), { recursive: true })
    mkdirSync(join(repoDir, 'test'), { recursive: true })

    writeFileSync(join(repoDir, '.eslintrc.json'), '{"root":true}\n', 'utf8')
    writeFileSync(
      join(repoDir, 'node_modules/eslint/bin/eslint.js'),
      `#!/usr/bin/env node
import { appendFileSync } from 'node:fs'
appendFileSync(${JSON.stringify(suiteLogPath)}, 'eslint:' + process.argv.slice(2).join(' ') + '\\n')
if (process.argv.some((a) => a.includes('bad-lint.mjs'))) {
  console.error('ESLint violation in bad-lint.mjs')
  process.exit(1)
}
`,
      { mode: 0o755 }
    )
    writeFileSync(
      join(repoDir, 'scripts/verify-production-readiness.mjs'),
      `import { appendFileSync } from 'node:fs'
appendFileSync(${JSON.stringify(suiteLogPath)}, 'verify-production-readiness\\n')
`,
      'utf8'
    )
    writeFileSync(
      join(repoDir, 'scripts/run-suite.mjs'),
      `import { appendFileSync } from 'node:fs'
appendFileSync(${JSON.stringify(suiteLogPath)}, 'suite:' + (process.argv[2] || 'unknown') + '\\n')
`,
      'utf8'
    )
    writeFileSync(
      join(repoDir, 'package.json'),
      `${JSON.stringify(
        {
          name: 'strict-rules-fixture',
          type: 'module',
          scripts: {
            'test:unit': 'node scripts/run-suite.mjs unit',
            'test:integration': 'node scripts/run-suite.mjs integration',
            'test:component': 'node scripts/run-suite.mjs component',
            'test:e2e': 'node scripts/run-suite.mjs e2e',
            'check:security': 'node scripts/run-suite.mjs security'
          }
        },
        null,
        2
      )}\n`,
      'utf8'
    )
    writeFileSync(
      join(repoDir, '.github/eggy.json'),
      `${JSON.stringify({ mainBranch: 'main', devBranch: 'dev', requireTaskTests: true }, null, 2)}\n`,
      'utf8'
    )
    execFileSync('git', ['add', '-A'], { cwd: repoDir, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'chore: setup strict task suites'], {
      cwd: repoDir,
      env: gitEnv
    })

    // 2. Modifying production source without adding/updating a test fails closed when `requireTaskTests: true`
    writeFileSync(join(repoDir, 'src/widget.mjs'), 'export const widget = () => "ok"\n', 'utf8')
    const missingTestErr: string[] = []
    const blockedNoTest = await runCli(['commit', '--check', '--no-sync', '-m', 'feat: add widget'], {
      cwd: repoDir,
      env: gitEnv,
      exec,
      stdout: () => {},
      stderr: (l) => missingTestErr.push(l)
    })
    assert.equal(blockedNoTest, 1)
    assert.match(missingTestErr.join('\n'), /Eggy Strict Task Rule #1/)

    // 3. Adding a unit test file satisfies Rule #1 and runs ESLint + security check + unit/integration/component/e2e suites
    writeFileSync(join(repoDir, 'test/widget.test.mjs'), 'export const ok = true\n', 'utf8')
    writeFileSync(suiteLogPath, '', 'utf8')
    const passErr: string[] = []
    const passed = await runCli(['commit', '--check', '--no-sync', '-m', 'feat: add widget with tests'], {
      cwd: repoDir,
      env: gitEnv,
      exec,
      stdout: () => {},
      stderr: (l) => passErr.push(l)
    })
    assert.equal(passed, 0, passErr.join('\n'))
    const logText = readFileSync(suiteLogPath, 'utf8')
    assert.match(logText, /^eslint:/m)
    assert.match(logText, /^suite:security$/m)
    assert.match(logText, /^suite:unit$/m)
    assert.match(logText, /^suite:integration$/m)
    assert.match(logText, /^suite:component$/m)
    assert.match(logText, /^suite:e2e$/m)
    assert.match(logText, /^verify-production-readiness$/m)

    // 4. Failing ESLint blocks `eggy commit --check`
    writeFileSync(join(repoDir, 'src/bad-lint.mjs'), 'export const bad = 1\n', 'utf8')
    const lintFailErr: string[] = []
    const blockedLint = await runCli(['commit', '--check', '--no-sync', '-m', 'feat: bad lint'], {
      cwd: repoDir,
      env: gitEnv,
      exec,
      stdout: () => {},
      stderr: (l) => lintFailErr.push(l)
    })
    assert.equal(blockedLint, 1)
    assert.match(lintFailErr.join('\n'), /Incremental ESLint check failed/)
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})
