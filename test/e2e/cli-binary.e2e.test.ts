/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  buildVerifySecurityScriptMjs,
  writeCommonScaffoldingFiles,
  writeInitialRepositoryFiles
} from '../../src/index.js'

const CANARY_GH_TOKEN = ['ghp', 'E2ECanarySecretToken0123456789ABCDEFGH'].join('_')
const CANARY_EGGY_TOKEN = ['eggy', 'cli', 'E2ECanarySecretToken0123456789'].join('_')

function resolveCliRepoRoot(): string {
  const thisDir = dirname(fileURLToPath(import.meta.url))
  for (const candidate of [
    resolve(thisDir, '../..'),
    resolve(thisDir, '../../..'),
    resolve(thisDir, '../../../..')
  ]) {
    if (existsSync(join(candidate, 'package.json')) && existsSync(join(candidate, 'dist/cli.js'))) {
      return candidate
    }
  }
  throw new Error(
    `Compiled 'dist/cli.js' not found from '${thisDir}'. Run 'pnpm build' before E2E binary tests.`
  )
}

function runCompiledCli(
  distCliPath: string,
  args: readonly string[],
  options?: { cwd?: string; env?: NodeJS.ProcessEnv }
): { status: number | null; stdout: string; stderr: string } {
  const res = spawnSync(process.execPath, [distCliPath, ...args], {
    cwd: options?.cwd,
    env: {
      ...process.env,
      NO_COLOR: '1',
      GH_TOKEN: CANARY_GH_TOKEN,
      EGGY_TOKEN: CANARY_EGGY_TOKEN,
      ...options?.env
    },
    encoding: 'utf8',
    timeout: 30_000
  })
  assert.equal(
    res.stdout.includes(CANARY_GH_TOKEN) || res.stderr.includes(CANARY_GH_TOKEN),
    false,
    `Leaked GH_TOKEN in output of 'eggy ${args.join(' ')}'`
  )
  assert.equal(
    res.stdout.includes(CANARY_EGGY_TOKEN) || res.stderr.includes(CANARY_EGGY_TOKEN),
    false,
    `Leaked EGGY_TOKEN in output of 'eggy ${args.join(' ')}'`
  )
  return {
    status: res.status,
    stdout: res.stdout,
    stderr: res.stderr
  }
}

test('E2E: Compiled dist/cli.js binary executes --version, --help, man, and create --dry-run with zero token leakage', () => {
  const repoRoot = resolveCliRepoRoot()
  const distCliPath = join(repoRoot, 'dist/cli.js')

  // 1. --version & version --json
  const ver = runCompiledCli(distCliPath, ['--version'])
  assert.equal(ver.status, 0)
  assert.match(ver.stdout.trim(), /^\d+\.\d+\.\d+/)

  const verJson = runCompiledCli(distCliPath, ['version', '--json'])
  assert.equal(verJson.status, 0)
  const parsedVer = JSON.parse(verJson.stdout) as {
    version: string
    node: string
    nodeCompatible: boolean
  }
  assert.match(parsedVer.version, /^\d+\.\d+\.\d+/)
  assert.match(parsedVer.node, /^v?2[4-9]\./)
  assert.equal(parsedVer.nodeCompatible, true)

  // 2. --help & help --json
  const help = runCompiledCli(distCliPath, ['--help'])
  assert.equal(help.status, 0)
  assert.match(help.stdout, /Usage:\s+eggy <command>/)

  const helpJson = runCompiledCli(distCliPath, ['help', '--json'])
  assert.equal(helpJson.status, 0)
  const parsedCatalog = JSON.parse(helpJson.stdout) as { commands: unknown[] }
  assert.equal(parsedCatalog.commands.length, 39)

  // 3. man --plain & man --json
  const manPlain = runCompiledCli(distCliPath, ['man', '--plain'])
  assert.equal(manPlain.status, 0)
  assert.match(manPlain.stdout, /EGGY\(1\)/)

  // 4. create --dry-run --yes --json
  const createDry = runCompiledCli(distCliPath, [
    'create',
    'acme/e2e-demo',
    '--project-type',
    'fullstack',
    '--dry-run',
    '--yes',
    '--json'
  ])
  assert.equal(createDry.status, 0)
  const parsedCreate = JSON.parse(createDry.stdout) as {
    dry_run: boolean
    plan: { project_type: string; eggy_preset_token: string }
  }
  assert.equal(parsedCreate.dry_run, true)
  assert.equal(parsedCreate.plan.project_type, 'fullstack')
  assert.equal(parsedCreate.plan.eggy_preset_token.length, 9)
})

test('E2E: Compiled dist/cli.js binary executes task --dry-run and commit --dry-run enforcing 5 Strict Mandatory Rules', () => {
  const repoRoot = resolveCliRepoRoot()
  const distCliPath = join(repoRoot, 'dist/cli.js')
  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-e2e-bin-'))
  const bareRemote = join(sandbox, 'origin.git')
  const localRepo = join(sandbox, 'repo')
  const fakeBin = join(sandbox, 'bin')
  mkdirSync(fakeBin, { recursive: true })

  writeFileSync(
    join(fakeBin, 'gh'),
    `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "gh version 2.65.0"; exit 0; fi\nexit 0\n`,
    { encoding: 'utf8', mode: 0o755 }
  )

  const gitEnv: NodeJS.ProcessEnv = {
    PATH: `${fakeBin}:${process.env.PATH ?? ''}`,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(sandbox, 'global.gitconfig'),
    GIT_AUTHOR_NAME: 'E2E Binary Runner',
    GIT_AUTHOR_EMAIL: 'e2e@eggy.example',
    GIT_COMMITTER_NAME: 'E2E Binary Runner',
    GIT_COMMITTER_EMAIL: 'e2e@eggy.example'
  }
  writeFileSync(
    join(sandbox, 'global.gitconfig'),
    `[user]\n\tname = E2E Binary Runner\n\temail = e2e@eggy.example\n[commit]\n\tgpgsign = false\n`,
    'utf8'
  )

  try {
    execFileSync('git', ['init', '--bare', '-b', 'main', bareRemote], {
      env: { ...process.env, ...gitEnv },
      stdio: 'ignore'
    })
    execFileSync('git', ['clone', bareRemote, localRepo], {
      env: { ...process.env, ...gitEnv },
      stdio: 'ignore'
    })
    execFileSync('git', ['checkout', '-b', 'main'], {
      cwd: localRepo,
      env: { ...process.env, ...gitEnv },
      stdio: 'ignore'
    })

    writeInitialRepositoryFiles({
      localPath: localRepo,
      repoName: 'e2e-governed-cli',
      description: 'E2E binary test repo',
      license: 'MIT',
      copyrightHolder: 'acme'
    })
    writeCommonScaffoldingFiles({
      localPath: localRepo,
      owner: 'acme',
      repoName: 'e2e-governed-cli',
      description: 'E2E binary test repo',
      mainBranch: 'main',
      devBranch: 'dev',
      mode: 'app',
      projectType: 'cli'
    })
    writeFileSync(
      join(localRepo, 'scripts/verify-security.mjs'),
      buildVerifySecurityScriptMjs('e2e-governed-cli'),
      'utf8'
    )
    mkdirSync(join(localRepo, 'src'), { recursive: true })
    mkdirSync(join(localRepo, 'test'), { recursive: true })
    writeFileSync(
      join(localRepo, 'package.json'),
      `${JSON.stringify(
        {
          name: 'e2e-governed-cli',
          version: '0.0.1',
          private: true,
          type: 'module',
          scripts: {
            lint: 'node --check src/index.mjs && node --check test/index.test.mjs',
            'check:security':
              'node scripts/verify-security.mjs && node scripts/verify-production-readiness.mjs',
            'test:unit': 'node --test test/index.test.mjs',
            'test:integration': 'node --test test/index.test.mjs',
            'test:e2e': 'node --test test/index.test.mjs',
            test: 'node --test test/index.test.mjs'
          }
        },
        null,
        2
      )}\n`,
      'utf8'
    )
    writeFileSync(join(localRepo, 'src/index.mjs'), 'export const sum = (a, b) => a + b\n', 'utf8')
    writeFileSync(
      join(localRepo, 'test/index.test.mjs'),
      "import assert from 'node:assert/strict'\nimport test from 'node:test'\nimport { sum } from '../src/index.mjs'\n\ntest('sum adds numbers', () => {\n  assert.equal(sum(1, 2), 3)\n})\n",
      'utf8'
    )

    execFileSync('git', ['add', '-A'], { cwd: localRepo, env: { ...process.env, ...gitEnv } })
    execFileSync('git', ['commit', '-m', 'chore: init commit'], {
      cwd: localRepo,
      env: { ...process.env, ...gitEnv }
    })
    execFileSync('git', ['push', 'origin', 'main:main', 'main:dev'], {
      cwd: localRepo,
      env: { ...process.env, ...gitEnv },
      stdio: 'ignore'
    })
    execFileSync('git', ['checkout', '-b', 'dev', 'origin/dev'], {
      cwd: localRepo,
      env: { ...process.env, ...gitEnv },
      stdio: 'ignore'
    })

    // 1. `eggy task feat "add strict coverage gate" --dry-run` prints all 5 Strict Mandatory Rules
    const taskHuman = runCompiledCli(
      distCliPath,
      [
        'task',
        'feat',
        'add strict coverage gate',
        '--repo',
        'acme/e2e-governed-cli',
        '--dry-run'
      ],
      { cwd: localRepo, env: gitEnv }
    )
    assert.equal(taskHuman.status, 0, `task --dry-run stderr: ${taskHuman.stderr}`)
    assert.match(taskHuman.stdout, /Task Dry-Run/)
    assert.match(taskHuman.stdout, /feat\/add-strict-coverage-gate/)
    assert.match(taskHuman.stdout, /Strict Rules :/)
    assert.match(taskHuman.stdout, /Real Behavioral Automated Tests Added\/Updated/)
    assert.match(taskHuman.stdout, /Code Lint & Strict Unused-Vars Executed \(ESLint Default, Zero Warnings\)/)
    assert.match(taskHuman.stdout, /Zero-Risk Security Check Executed/)

    // 2. Check out work branch & test `eggy commit --dry-run` via compiled binary
    execFileSync('git', ['checkout', '-b', 'feat/add-strict-coverage-gate'], {
      cwd: localRepo,
      env: { ...process.env, ...gitEnv },
      stdio: 'ignore'
    })
    writeFileSync(
      join(localRepo, 'src/index.mjs'),
      'export const sum = (a, b) => a + b\nexport const multiply = (a, b) => a * b\n',
      'utf8'
    )
    writeFileSync(
      join(localRepo, 'test/index.test.mjs'),
      "import assert from 'node:assert/strict'\nimport test from 'node:test'\nimport { multiply, sum } from '../src/index.mjs'\n\ntest('sum and multiply', () => {\n  assert.equal(sum(1, 2), 3)\n  assert.equal(multiply(3, 4), 12)\n})\n",
      'utf8'
    )

    const commitDry = runCompiledCli(
      distCliPath,
      ['commit', '--repo', 'acme/e2e-governed-cli', '--no-sync', '--dry-run'],
      { cwd: localRepo, env: gitEnv }
    )
    assert.equal(commitDry.status, 0, `commit --dry-run stderr: ${commitDry.stderr}`)
    assert.match(commitDry.stdout, /Commit Dry-Run/)
    assert.match(commitDry.stdout, /feat\/add-strict-coverage-gate/)

    // Verify zero tokens leaked into .git/config
    const gitConfigTxt = readFileSync(join(localRepo, '.git/config'), 'utf8')
    assert.equal(gitConfigTxt.includes(CANARY_GH_TOKEN), false)
    assert.equal(gitConfigTxt.includes(CANARY_EGGY_TOKEN), false)
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('E2E: Compiled dist/cli.js vercel --help exposes turnkey --[no-]backoffice Tailscale provisioning option', () => {
  const repoRoot = resolveCliRepoRoot()
  const distCliPath = join(repoRoot, 'dist/cli.js')
  const helpOut = runCompiledCli(distCliPath, ['vercel', '--help'])
  assert.equal(helpOut.status, 0)
  assert.match(helpOut.stdout, /--\[no-\]backoffice/)
  assert.match(helpOut.stdout, /devices:core:read/)
})
