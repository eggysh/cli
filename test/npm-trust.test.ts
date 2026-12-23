/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  detectNpmPublishWorkflowFile,
  isNpmTrustSupportedVersion,
  parseNpmStageListJson,
  parseNpmTrustListJson,
  runCli,
  runNpmApproveWorkflow,
  runNpmStatusWorkflow,
  runNpmTrustWorkflow,
  type ExecRunner,
  type InteractiveExecRunner
} from '../src/index.js'

function createTempPkgRepo(opts?: {
  name?: string
  version?: string
  privatePkg?: boolean
  hasBuildScript?: boolean
  workflows?: Record<string, string>
}): string {
  const dir = mkdtempSync(join(tmpdir(), 'eggy-npm-trust-'))
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify(
      {
        name: opts?.name ?? '@acme/widget',
        version: opts?.version ?? '0.0.1',
        ...(opts?.privatePkg ? { private: true } : {}),
        ...(opts?.hasBuildScript ? { scripts: { build: 'tsc' } } : {})
      },
      null,
      2
    )
  )
  const wfDir = join(dir, '.github', 'workflows')
  mkdirSync(wfDir, { recursive: true })
  const workflows = opts?.workflows ?? {
    'release.yml': 'name: Release\njobs:\n  publish-npmjs:\n    steps:\n      - run: npm publish --provenance\n'
  }
  for (const [name, content] of Object.entries(workflows)) {
    writeFileSync(join(wfDir, name), content)
  }
  return dir
}

test('parseNpmTrustListJson handles empty, single object, array, and concatenated npm 11 JSON objects', () => {
  assert.deepEqual(parseNpmTrustListJson(''), [])

  const single = parseNpmTrustListJson(
    JSON.stringify({
      id: 'trust-1',
      type: 'github',
      repository: 'eggysh/core',
      file: 'release.yml',
      permissions: ['createPackage', 'createStagedPackage']
    })
  )
  assert.equal(single.length, 1)
  assert.equal(single[0]?.id, 'trust-1')
  assert.equal(single[0]?.repository, 'eggysh/core')
  assert.equal(single[0]?.file, 'release.yml')
  assert.equal(single[0]?.allowPublish, true)
  assert.equal(single[0]?.allowStagePublish, true)

  const multi = parseNpmTrustListJson(
    [
      JSON.stringify({
        id: 'trust-a',
        type: 'github',
        repository: 'eggysh/core',
        file: 'release.yml',
        permissions: ['createStagedPackage']
      }),
      JSON.stringify({
        id: 'trust-b',
        type: 'github',
        repository: 'eggysh/cli',
        file: 'package-publish.yml',
        environment: 'npm-prod',
        permissions: ['createPackage']
      })
    ].join('\n\n')
  )
  assert.equal(multi.length, 2)
  assert.equal(multi[0]?.allowPublish, false)
  assert.equal(multi[0]?.allowStagePublish, true)
  assert.equal(multi[1]?.environment, 'npm-prod')
  assert.equal(multi[1]?.allowPublish, true)
})

test('isNpmTrustSupportedVersion and detectNpmPublishWorkflowFile enforce minimum npm 11.15.0 and workflow detection', () => {
  assert.equal(isNpmTrustSupportedVersion('11.15.0'), true)
  assert.equal(isNpmTrustSupportedVersion('11.20.0'), true)
  assert.equal(isNpmTrustSupportedVersion('12.0.0'), true)
  assert.equal(isNpmTrustSupportedVersion('11.14.9'), false)
  assert.equal(isNpmTrustSupportedVersion('10.9.2'), false)

  const dir = createTempPkgRepo({
    workflows: {
      'release.yml': 'name: Release\njobs:\n  release:\n    steps: []\n',
      'package-publish.yml': 'name: Package\njobs:\n  pub:\n    steps:\n      - run: npm publish --provenance\n'
    }
  })
  try {
    assert.equal(detectNpmPublishWorkflowFile(dir), 'package-publish.yml')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('runNpmTrustWorkflow bootstraps 404 package once then links --allow-publish --allow-stage-publish', async () => {
  const dir = createTempPkgRepo({ name: '@acme/fresh-cli', hasBuildScript: true })
  try {
    const interactiveCalls: Array<{ file: string; args: string[] }> = []
    const exec: ExecRunner = (file, args) => {
      if (file === 'git' && args[0] === 'rev-parse') return dir
      if (file === 'git' && args[0] === 'remote') return 'https://github.com/acme/fresh-cli.git'
      if (file === 'npm' && args[0] === '--version') return '11.20.0'
      if (file === 'npm' && args[0] === 'whoami') return 'acme-maintainer'
      if (file === 'npm' && args[0] === 'trust' && args[1] === 'list') return ''
      throw new Error(`Unexpected exec: ${file} ${args.join(' ')}`)
    }
    const interactiveExec: InteractiveExecRunner = (file, args) => {
      interactiveCalls.push({ file, args })
      return { status: 0 }
    }
    const fetchImpl: typeof fetch = async () => new Response('Not found', { status: 404 })

    const res = await runNpmTrustWorkflow({
      cwd: dir,
      exec,
      interactiveExec,
      fetchImpl,
      isInteractiveTty: true
    })

    assert.equal(res.status, 'configured')
    assert.equal(res.bootstrappedInitialPublish, true)
    assert.equal(res.allowPublish, true)
    assert.equal(res.allowStagePublish, true)
    assert.equal(interactiveCalls.length, 3)
    assert.deepEqual(interactiveCalls[0], { file: 'npm', args: ['run', 'build'] })
    assert.deepEqual(interactiveCalls[1], {
      file: 'npm',
      args: ['publish', '--access', 'public', '--registry', 'https://registry.npmjs.org']
    })
    assert.deepEqual(interactiveCalls[2], {
      file: 'npm',
      args: [
        'trust',
        'github',
        '@acme/fresh-cli',
        '--repo',
        'acme/fresh-cli',
        '--file',
        'release.yml',
        '--allow-publish',
        '--allow-stage-publish',
        '--registry',
        'https://registry.npmjs.org',
        '-y'
      ]
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('runNpmTrustWorkflow revokes stage-only trust config and upgrades to hands-free direct OIDC publish', async () => {
  const dir = createTempPkgRepo({ name: '@eggysh/core' })
  try {
    const interactiveCalls: Array<{ file: string; args: string[] }> = []
    const exec: ExecRunner = (file, args) => {
      if (file === 'git' && args[0] === 'rev-parse') return dir
      if (file === 'git' && args[0] === 'remote') return 'https://github.com/eggysh/core.git'
      if (file === 'npm' && args[0] === '--version') return '11.20.0'
      if (file === 'npm' && args[0] === 'whoami') return 'mnrendra'
      if (file === 'npm' && args[0] === 'trust' && args[1] === 'list') {
        return JSON.stringify({
          id: 'trust-stage-only-99',
          type: 'github',
          repository: 'eggysh/core',
          file: 'release.yml',
          permissions: ['createStagedPackage']
        })
      }
      throw new Error(`Unexpected exec: ${file} ${args.join(' ')}`)
    }
    const interactiveExec: InteractiveExecRunner = (file, args) => {
      interactiveCalls.push({ file, args })
      return { status: 0 }
    }
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ 'dist-tags': { latest: '0.0.1' } }), { status: 200 })

    const res = await runNpmTrustWorkflow({
      cwd: dir,
      exec,
      interactiveExec,
      fetchImpl,
      isInteractiveTty: true
    })

    assert.equal(res.status, 'upgraded')
    assert.equal(res.bootstrappedInitialPublish, false)
    assert.deepEqual(res.revokedTrustIds, ['trust-stage-only-99'])
    assert.equal(interactiveCalls.length, 2)
    assert.deepEqual(interactiveCalls[0], {
      file: 'npm',
      args: [
        'trust',
        'revoke',
        '@eggysh/core',
        '--id=trust-stage-only-99',
        '--registry',
        'https://registry.npmjs.org'
      ]
    })
    assert.equal(interactiveCalls[1]?.args[0], 'trust')
    assert.equal(interactiveCalls[1]?.args[1], 'github')
    assert.ok(interactiveCalls[1]?.args.includes('--allow-publish'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('runNpmTrustWorkflow is an idempotent 0-mutation no-op when already configured with direct OIDC publish', async () => {
  const dir = createTempPkgRepo({ name: '@eggysh/cli' })
  try {
    let interactiveCount = 0
    const exec: ExecRunner = (file, args) => {
      if (file === 'git' && args[0] === 'rev-parse') return dir
      if (file === 'git' && args[0] === 'remote') return 'https://github.com/eggysh/cli.git'
      if (file === 'npm' && args[0] === '--version') return '11.20.0'
      if (file === 'npm' && args[0] === 'whoami') return 'mnrendra'
      if (file === 'npm' && args[0] === 'trust' && args[1] === 'list') {
        return JSON.stringify({
          id: 'trust-direct-1',
          type: 'github',
          repository: 'eggysh/cli',
          file: 'release.yml',
          permissions: ['createPackage', 'createStagedPackage']
        })
      }
      throw new Error(`Unexpected exec: ${file} ${args.join(' ')}`)
    }
    const interactiveExec: InteractiveExecRunner = () => {
      interactiveCount += 1
      return { status: 0 }
    }
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ 'dist-tags': { latest: '0.1.3' } }), { status: 200 })

    const res = await runNpmTrustWorkflow({
      cwd: dir,
      exec,
      interactiveExec,
      fetchImpl,
      isInteractiveTty: false
    })

    assert.equal(res.status, 'already-trusted')
    assert.equal(interactiveCount, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('eggy npm CLI subcommands (trust --dry-run --json, status --json, approve) work cleanly', async () => {
  const dir = createTempPkgRepo({ name: '@eggysh/cli', version: '0.1.2' })
  try {
    const exec: ExecRunner = (file, args) => {
      if (file === 'git' && args[0] === 'rev-parse') return dir
      if (file === 'git' && args[0] === 'remote') return 'https://github.com/eggysh/cli.git'
      if (file === 'npm' && args[0] === '--version') return '11.20.0'
      if (file === 'npm' && args[0] === 'whoami') return 'mnrendra'
      if (file === 'npm' && args[0] === 'trust' && args[1] === 'list') return ''
      if (file === 'npm' && args[0] === 'stage' && args[1] === 'list') {
        return JSON.stringify([{ id: 'stg-42', package: '@eggysh/cli', version: '0.1.3' }])
      }
      throw new Error(`Unexpected exec: ${file} ${args.join(' ')}`)
    }
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ 'dist-tags': { latest: '0.0.1' } }), { status: 200 })

    // 1. eggy npm trust --dry-run --json
    const trustOut: string[] = []
    const trustCode = await runCli(['npm', 'trust', '--dry-run', '--json'], {
      cwd: dir,
      exec,
      fetchImpl,
      stdout: (l) => trustOut.push(l),
      stderr: () => {}
    })
    assert.equal(trustCode, 0)
    const trustJson = JSON.parse(trustOut.join('\n')) as { status: string; allowPublish: boolean }
    assert.equal(trustJson.status, 'dry-run')
    assert.equal(trustJson.allowPublish, true)

    // 2. eggy npm status --json
    const statusRes = await runNpmStatusWorkflow({ cwd: dir, exec, fetchImpl })
    assert.equal(statusRes.latestPublishedVersion, '0.0.1')
    assert.equal(statusRes.stagedEntries.length, 1)
    assert.equal(parseNpmStageListJson(JSON.stringify([{ id: 'stg-42' }]))[0]?.id, 'stg-42')

    // 3. eggy npm approve
    const approvedCalls: string[][] = []
    const approveRes = await runNpmApproveWorkflow({
      cwd: dir,
      exec,
      interactiveExec: (_f, args) => {
        approvedCalls.push(args)
        return { status: 0 }
      }
    })
    assert.equal(approveRes.status, 'approved')
    assert.deepEqual(approveRes.approvedStageIds, ['stg-42'])
    assert.deepEqual(approvedCalls[0], [
      'stage',
      'approve',
      'stg-42',
      '--registry',
      'https://registry.npmjs.org'
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('runNpmTrustWorkflow elevates cold EOTP session on trust list and auto-recovers on 409 conflict', async () => {
  const dir = createTempPkgRepo({ name: '@eggysh/core' })
  try {
    // Case 1: Cold session EOTP on piped `npm trust list --json` -> interactive `npm trust list` elevation -> revoke -> trust github
    let elevated = false
    const calls1: Array<{ file: string; args: string[] }> = []
    const exec1: ExecRunner = (file, args) => {
      if (file === 'git' && args[0] === 'rev-parse') return dir
      if (file === 'git' && args[0] === 'remote') return 'https://github.com/eggysh/core.git'
      if (file === 'npm' && args[0] === '--version') return '11.20.0'
      if (file === 'npm' && args[0] === 'whoami') return 'mnrendra'
      if (file === 'npm' && args[0] === 'trust' && args[1] === 'list') {
        if (!elevated) {
          throw new Error('npm error code EOTP: This operation requires a one-time password.')
        }
        return JSON.stringify({
          id: 'trust-cold-stage-1',
          type: 'github',
          repository: 'eggysh/core',
          file: 'release.yml',
          permissions: ['createStagedPackage']
        })
      }
      throw new Error(`Unexpected exec1: ${file} ${args.join(' ')}`)
    }
    const interactive1: InteractiveExecRunner = (file, args) => {
      calls1.push({ file, args })
      if (file === 'npm' && args[0] === 'trust' && args[1] === 'list') {
        elevated = true
      }
      return { status: 0 }
    }
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ 'dist-tags': { latest: '0.0.1' } }), { status: 200 })

    const res1 = await runNpmTrustWorkflow({
      cwd: dir,
      exec: exec1,
      interactiveExec: interactive1,
      fetchImpl,
      isInteractiveTty: true
    })
    assert.equal(res1.status, 'upgraded')
    assert.deepEqual(res1.revokedTrustIds, ['trust-cold-stage-1'])
    assert.equal(calls1.length, 3)
    assert.equal(calls1[0]?.args[1], 'list')
    assert.equal(calls1[1]?.args[1], 'revoke')
    assert.equal(calls1[2]?.args[1], 'github')

    // Case 2: Initial `npm trust list` returns empty, then `npm trust github` hits 409 Conflict -> post-2FA re-list discovers conflict, revokes, and retries cleanly
    let githubAttempts = 0
    const calls2: Array<{ file: string; args: string[] }> = []
    const exec2: ExecRunner = (file, args) => {
      if (file === 'git' && args[0] === 'rev-parse') return dir
      if (file === 'git' && args[0] === 'remote') return 'https://github.com/eggysh/core.git'
      if (file === 'npm' && args[0] === '--version') return '11.20.0'
      if (file === 'npm' && args[0] === 'whoami') return 'mnrendra'
      if (file === 'npm' && args[0] === 'trust' && args[1] === 'list') {
        if (githubAttempts === 0) return ''
        return JSON.stringify({
          id: 'trust-409-conflict-2',
          type: 'github',
          repository: 'eggysh/core',
          file: 'release.yml',
          permissions: ['createStagedPackage']
        })
      }
      throw new Error(`Unexpected exec2: ${file} ${args.join(' ')}`)
    }
    const interactive2: InteractiveExecRunner = (file, args) => {
      calls2.push({ file, args })
      if (file === 'npm' && args[0] === 'trust' && args[1] === 'github') {
        githubAttempts += 1
        return { status: githubAttempts === 1 ? 1 : 0 }
      }
      return { status: 0 }
    }

    const res2 = await runNpmTrustWorkflow({
      cwd: dir,
      exec: exec2,
      interactiveExec: interactive2,
      fetchImpl,
      isInteractiveTty: true
    })
    assert.equal(res2.status, 'upgraded')
    assert.deepEqual(res2.revokedTrustIds, ['trust-409-conflict-2'])
    assert.equal(calls2.length, 3)
    assert.equal(calls2[0]?.args[1], 'github')
    assert.equal(calls2[1]?.args[1], 'revoke')
    assert.equal(calls2[2]?.args[1], 'github')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Wave 3A hardening: npm trust rejects leading-dash package names, SSRF registries, dirty-tree 404 bootstrap, and restores 0.0.0-development after 0.0.1 bootstrap stamp', async () => {
  // 1. Leading-dash package name argument-injection defense
  const badPkgDir = createTempPkgRepo({ name: '--registry=https://evil.example', version: '0.1.0' })
  try {
    await assert.rejects(
      () =>
        runNpmTrustWorkflow({
          cwd: badPkgDir,
          exec: (file, args) => {
            if (file === 'git' && args[0] === 'rev-parse') return badPkgDir
            if (file === 'git' && args[0] === 'remote') return 'https://github.com/eggysh/demo.git'
            if (file === 'npm' && args[0] === '--version') return '11.20.0'
            return ''
          },
          fetchImpl: async () => new Response('{}', { status: 200 }),
          isInteractiveTty: false
        }),
      /must not start with|Invalid npm package name/i
    )
  } finally {
    rmSync(badPkgDir, { recursive: true, force: true })
  }

  // 2. Private/SSRF registry URL rejection
  const ssrfDir = createTempPkgRepo({ name: '@acme/ssrf-test', version: '0.1.0' })
  try {
    await assert.rejects(
      () =>
        runNpmTrustWorkflow({
          cwd: ssrfDir,
          registry: 'https://169.254.169.254/latest',
          exec: (file, args) => {
            if (file === 'git' && args[0] === 'rev-parse') return ssrfDir
            if (file === 'git' && args[0] === 'remote') return 'https://github.com/eggysh/demo.git'
            if (file === 'npm' && args[0] === '--version') return '11.20.0'
            return ''
          },
          fetchImpl: async () => new Response('{}', { status: 200 }),
          isInteractiveTty: false
        }),
      /private|reserved|disallowed|registry/i
    )
  } finally {
    rmSync(ssrfDir, { recursive: true, force: true })
  }

  // 3. 404 bootstrap refuses dirty git working tree
  const dirtyDir = createTempPkgRepo({ name: '@acme/dirty-bootstrap', version: '0.0.0-development' })
  try {
    await assert.rejects(
      () =>
        runNpmTrustWorkflow({
          cwd: dirtyDir,
          exec: (file, args) => {
            if (file === 'git' && args[0] === 'rev-parse') return dirtyDir
            if (file === 'git' && args[0] === 'remote') return 'https://github.com/eggysh/demo.git'
            if (file === 'git' && args[0] === 'status') return ' M src/index.ts\n'
            if (file === 'npm' && args[0] === '--version') return '11.20.0'
            if (file === 'npm' && args[0] === 'whoami') return 'mnrendra'
            return ''
          },
          interactiveExec: () => ({ status: 0 }),
          fetchImpl: async () => new Response('Not Found', { status: 404 }),
          isInteractiveTty: true
        }),
      /uncommitted|dirty|clean/i
    )
  } finally {
    rmSync(dirtyDir, { recursive: true, force: true })
  }

  // 4. Clean 404 bootstrap with "0.0.0-development" temporarily stamps "0.0.1" during npm publish and restores "0.0.0-development" in finally
  const devVerDir = createTempPkgRepo({ name: '@acme/day0-bootstrap', version: '0.0.0-development' })
  try {
    let versionDuringPublish = ''
    const res = await runNpmTrustWorkflow({
      cwd: devVerDir,
      exec: (file, args) => {
        if (file === 'git' && args[0] === 'rev-parse') return devVerDir
        if (file === 'git' && args[0] === 'remote') return 'https://github.com/eggysh/demo.git'
        if (file === 'git' && args[0] === 'status') return ''
        if (file === 'npm' && args[0] === '--version') return '11.20.0'
        if (file === 'npm' && args[0] === 'whoami') return 'mnrendra'
        if (file === 'npm' && args[0] === 'trust' && args[1] === 'list') return ''
        return ''
      },
      interactiveExec: (file, args) => {
        if (file === 'npm' && args[0] === 'publish') {
          const pkgNow = JSON.parse(readFileSync(join(devVerDir, 'package.json'), 'utf8')) as {
            version: string
          }
          versionDuringPublish = pkgNow.version
        }
        return { status: 0 }
      },
      fetchImpl: async () => new Response('Not Found', { status: 404 }),
      isInteractiveTty: true
    })
    assert.equal(res.bootstrappedInitialPublish, true)
    assert.equal(versionDuringPublish, '0.0.1')
    const restoredPkg = JSON.parse(readFileSync(join(devVerDir, 'package.json'), 'utf8')) as {
      version: string
    }
    assert.equal(restoredPkg.version, '0.0.0-development')
  } finally {
    rmSync(devVerDir, { recursive: true, force: true })
  }
})
