/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import test from 'node:test'

import { runCli } from '../src/cli.js'
import {
  createDefaultEggyCreatePresetState,
  decodeEggyCreatePresetToken,
  DEFAULT_EGGY_PRESET_TOKEN,
  encodeEggyCreatePresetToken,
  isRegistryBackedEggyPresetToken
} from '../src/eggy-preset-token.js'
import { buildGitHubAppProvisionScriptMjs } from '../src/presets/distribution-workflows.js'
import { writeRunnableProjectFiles } from '../src/scaffolds/runnable-project.js'
import { writeCommonScaffoldingFiles } from '../src/templates.js'

test('preset codec keeps nondefault Coolify regions out of the inline V6 layout', () => {
  const base = createDefaultEggyCreatePresetState()
  assert.equal(encodeEggyCreatePresetToken(base), DEFAULT_EGGY_PRESET_TOKEN)

  const explicitDefault = createDefaultEggyCreatePresetState()
  explicitDefault.deployment.coolifyRegion = 'us-west1'
  assert.equal(encodeEggyCreatePresetToken(explicitDefault), DEFAULT_EGGY_PRESET_TOKEN)

  const regional = createDefaultEggyCreatePresetState()
  regional.deployment.coolifyRegion = 'europe-west1'
  const token = encodeEggyCreatePresetToken(regional)
  assert.notEqual(token, DEFAULT_EGGY_PRESET_TOKEN)
  assert.equal(isRegistryBackedEggyPresetToken(token), true)
  assert.equal(decodeEggyCreatePresetToken(token).deployment.coolifyRegion, 'europe-west1')
})

test('nine-character legacy V5 tokens still decode through the legacy path', () => {
  // `e1dceIwKV` is a saved legacy V5 grouped payload whose V6 checksum fails.
  assert.equal(isRegistryBackedEggyPresetToken('e1dceIwKV'), false)
  const decoded = decodeEggyCreatePresetToken('e1dceIwKV')
  // The legacy grouped payload restores its nondefault surface selection.
  assert.equal(decoded.surfaces.backoffice, true)
  assert.equal(createDefaultEggyCreatePresetState().surfaces.backoffice, true)
  assert.equal(createDefaultEggyCreatePresetState().domainConfig.enableBackoffice, true)
  // A corrupted nine-character token that matches neither V6 nor legacy still fails closed.
  assert.throws(
    () => decodeEggyCreatePresetToken('e00000000'),
    /Invalid Eggy preset token checksum|Invalid or unrecognized/
  )
})

test('create --print-preset publishes registry-backed tokens and handles publication failure', async () => {
  const configDir = mkdtempSync(join(tmpdir(), 'eggy-r2-presets-'))
  const prevConfig = process.env.EGGY_CONFIG_DIR
  process.env.EGGY_CONFIG_DIR = configDir
  try {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const okFetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), init })
      return new Response(JSON.stringify({ ok: true }), { status: 201 })
    }) as unknown as typeof fetch
    const out: string[] = []
    const err: string[] = []
    assert.equal(
      await runCli(['create', '--hotfix-subdomain', 'emergency', '--print-preset', '--json'], {
        stdout: (l) => out.push(l),
        stderr: (l) => err.push(l),
        fetchImpl: okFetch,
        env: { ...process.env, EGGY_PLATFORM_URL: 'https://registry.example.test' }
      }),
      0
    )
    const okJson = JSON.parse(out.join('\n')) as {
      eggy_preset_token: string
      registry_published?: boolean
      eggy_preset_payload?: string
    }
    assert.equal(isRegistryBackedEggyPresetToken(okJson.eggy_preset_token), true)
    assert.equal(okJson.registry_published, true)
    assert.equal(okJson.eggy_preset_payload, undefined)
    assert.equal(calls.length, 1)
    assert.equal(calls[0]!.url, 'https://registry.example.test/presets/tokens')
    assert.equal(calls[0]!.init?.method, 'POST')
    assert.equal(calls[0]!.init?.redirect, 'error')
    const body = JSON.parse(String(calls[0]!.init?.body)) as { code: string; payload: string }
    assert.equal(body.code, okJson.eggy_preset_token)
    assert.equal(err.join('\n'), '')

    const failFetch = (async () =>
      new Response('unavailable', { status: 503 })) as unknown as typeof fetch
    const failOut: string[] = []
    const failErr: string[] = []
    assert.equal(
      await runCli(['create', '--hotfix-subdomain', 'emergency', '--print-preset', '--json'], {
        stdout: (l) => failOut.push(l),
        stderr: (l) => failErr.push(l),
        fetchImpl: failFetch
      }),
      0
    )
    const failJson = JSON.parse(failOut.join('\n')) as {
      eggy_preset_token: string
      registry_published?: boolean
      eggy_preset_payload?: string
    }
    assert.equal(failJson.registry_published, false)
    assert.ok(failJson.eggy_preset_payload)
    assert.match(failErr.join('\n'), /could not be published to the Eggy Preset Registry/)
    // The self-contained payload stays usable without the registry.
    assert.equal(
      decodeEggyCreatePresetToken(failJson.eggy_preset_payload!).domainConfig.hotfixSubdomain,
      'emergency'
    )

    // Inline tokens never touch the registry.
    let defaultCalls = 0
    const defaultOut: string[] = []
    assert.equal(
      await runCli(['create', '--print-preset'], {
        stdout: (l) => defaultOut.push(l),
        stderr: () => {},
        fetchImpl: (async () => {
          defaultCalls += 1
          return new Response('{}', { status: 200 })
        }) as unknown as typeof fetch
      }),
      0
    )
    assert.equal(defaultOut.join('').trim(), DEFAULT_EGGY_PRESET_TOKEN)
    assert.equal(defaultCalls, 0)
  } finally {
    if (prevConfig === undefined) delete process.env.EGGY_CONFIG_DIR
    else process.env.EGGY_CONFIG_DIR = prevConfig
    rmSync(configDir, { recursive: true, force: true })
  }
})

test('GitHub App scaffolds ship stage manifests in Docker and the provision script in combined packages', () => {
  const root = mkdtempSync(join(tmpdir(), 'eggy-r2-scaffold-'))
  try {
    const appDir = join(root, 'app')
    mkdirSync(appDir, { recursive: true })
    const appFiles = writeRunnableProjectFiles({
      localPath: appDir,
      owner: 'mnrendra',
      repoName: 'demo-app',
      description: 'Demo GitHub App',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'github-app',
      deploymentMethod: 'coolify'
    })
    assert.ok(appFiles.some((f) => f.startsWith('github-apps/')))
    assert.match(readFileSync(join(appDir, 'Dockerfile'), 'utf8'), /^COPY github-apps \.\/github-apps$/m)

    const fsDir = join(root, 'fullstack')
    mkdirSync(fsDir, { recursive: true })
    const fsFiles = writeRunnableProjectFiles({
      localPath: fsDir,
      owner: 'mnrendra',
      repoName: 'demo-fs',
      description: 'Demo fullstack',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'fullstack',
      includeGitHubApp: true
    })
    assert.ok(fsFiles.includes('scripts/provision-github-apps.mjs'))
    const pkg = JSON.parse(readFileSync(join(fsDir, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>
    }
    assert.equal(pkg.scripts['github-apps:provision'], 'node scripts/provision-github-apps.mjs')

    const plainDir = join(root, 'plain')
    mkdirSync(plainDir, { recursive: true })
    writeRunnableProjectFiles({
      localPath: plainDir,
      owner: 'mnrendra',
      repoName: 'demo-plain',
      description: 'Demo fullstack without App',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'fullstack'
    })
    const plainPkg = JSON.parse(readFileSync(join(plainDir, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>
    }
    assert.equal(plainPkg.scripts['github-apps:provision'], undefined)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('generated per-prompt sync guidance targets the task base branch', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eggy-r2-templates-'))
  try {
    writeCommonScaffoldingFiles({
      localPath: dir,
      owner: 'mnrendra',
      repoName: 'demo',
      description: 'Demo repo',
      mainBranch: 'main',
      devBranch: 'development',
      mode: 'app'
    })
    const agents = readFileSync(join(dir, 'AGENTS.md'), 'utf8')
    assert.match(agents, /sync\/pull from the task's actual base branch first/)
    assert.match(agents, /remote `origin\/<baseBranch>` \(falling back to local `<baseBranch>` only when offline\), e\.g\. `origin\/development` for ordinary development tasks/)
    assert.match(agents, /release-fix tasks sync from their `release\/v\*` base and hotfix tasks from their `hotfix\/v\*` base/)
    assert.match(agents, /preserving both upstream `origin\/<baseBranch>` changes/)
    const copilot = readFileSync(join(dir, '.github/copilot-instructions.md'), 'utf8')
    assert.match(copilot, /always sync from the task's actual base branch first — `origin\/<baseBranch>`/)
    assert.match(copilot, /e\.g\. `origin\/development` for ordinary development tasks/)
    assert.match(copilot, /release-fix tasks use their `release\/v\*` base and hotfix tasks their `hotfix\/v\*` base/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('init --dry-run previews AI guidance files with the writer markers and size limit', async () => {
  const repoDir = mkdtempSync(join(tmpdir(), 'eggy-r2-init-dry-'))
  try {
    execFileSync('git', ['init', '-b', 'main', repoDir], { stdio: 'ignore' })
    execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/eggysh/r2-dry.git'], {
      cwd: repoDir
    })
    mkdirSync(join(repoDir, '.github'), { recursive: true })
    // AGENTS writer marker is `eggy commit`; a GITFLOW link alone still gets guidance appended.
    writeFileSync(join(repoDir, 'AGENTS.md'), '# Agents\nSee eggy/GITFLOW_STRICT.md\n', 'utf8')
    // CLAUDE writer marker is `eggy/GITFLOW_STRICT.md`; `eggy commit` alone still gets guidance.
    writeFileSync(join(repoDir, 'CLAUDE.md'), '# Claude\nRun eggy commit.\n', 'utf8')
    // GEMINI already contains its marker: init skips it.
    writeFileSync(join(repoDir, 'GEMINI.md'), '@eggy/GITFLOW_STRICT.md\n', 'utf8')
    // Copilot file exceeds the 512 KiB writer limit: init skips it even without a marker.
    writeFileSync(
      join(repoDir, '.github/copilot-instructions.md'),
      'x'.repeat(512 * 1024 + 1),
      'utf8'
    )
    const out: string[] = []
    assert.equal(
      await runCli(['init', '--dry-run', '--json'], {
        cwd: repoDir,
        stdout: (l) => out.push(l),
        stderr: () => {}
      }),
      0
    )
    const json = JSON.parse(out.join('\n')) as { dryRun: boolean; writtenFiles: string[] }
    assert.equal(json.dryRun, true)
    assert.ok(json.writtenFiles.includes('AGENTS.md'))
    assert.ok(json.writtenFiles.includes('CLAUDE.md'))
    assert.ok(!json.writtenFiles.includes('GEMINI.md'))
    assert.ok(!json.writtenFiles.includes('.github/copilot-instructions.md'))
  } finally {
    rmSync(repoDir, { recursive: true, force: true })
  }
})

test('create --preset forwards custom env.EGGY_PLATFORM_URL and io.fetchImpl when resolving uncached tokens', async () => {
  const configDir = mkdtempSync(join(tmpdir(), 'eggy-r2-resolve-env-'))
  const childConfigDir = mkdtempSync(join(tmpdir(), 'eggy-r2-child-'))
  const prevConfig = process.env.EGGY_CONFIG_DIR
  process.env.EGGY_CONFIG_DIR = configDir
  try {
    // Compute a fresh registry-backed token in a child process so it is not in this process's cache
    const { code: childToken, payload: childPayload } = JSON.parse(
      execFileSync(
        process.execPath,
        [
          '-e',
          `import { createDefaultEggyCreatePresetState, encodeEggyCreatePresetToken, getRegisteredEggyPresetTokenPayload } from './.test-build/src/eggy-preset-token.js'; const s = createDefaultEggyCreatePresetState(); s.deployment.coolifyRegion = 'eu-central-2'; const code = encodeEggyCreatePresetToken(s); console.log(JSON.stringify({ code, payload: getRegisteredEggyPresetTokenPayload(code) }));`
        ],
        { cwd: process.cwd(), env: { ...process.env, EGGY_CONFIG_DIR: childConfigDir }, encoding: 'utf8' }
      ).trim()
    ) as { code: string; payload: string }
    assert.equal(isRegistryBackedEggyPresetToken(childToken), true)

    const requestedUrls: string[] = []
    const out: string[] = []
    const err: string[] = []
    const resolveAndPrintFetch = (async (url: string, init?: RequestInit) => {
      requestedUrls.push(`${init?.method ?? 'GET'} ${String(url)}`)
      if ((init?.method ?? 'GET') === 'GET') {
        return new Response(JSON.stringify({ code: childToken, payload: childPayload }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 201 })
    }) as unknown as typeof fetch

    const exitCode = await runCli(['create', '--preset', childToken, '--print-preset', '--json'], {
      stdout: (l) => out.push(l),
      stderr: (l) => err.push(l),
      fetchImpl: resolveAndPrintFetch,
      env: { ...process.env, EGGY_PLATFORM_URL: 'https://custom-env.example.test' }
    })
    assert.equal(exitCode, 0, err.join('\n'))
    assert.ok(
      requestedUrls.some((u) => u === `GET https://custom-env.example.test/presets/tokens/${childToken}`),
      `Expected custom env.EGGY_PLATFORM_URL GET lookup, saw: ${requestedUrls.join(', ')}`
    )
  } finally {
    if (prevConfig === undefined) delete process.env.EGGY_CONFIG_DIR
    else process.env.EGGY_CONFIG_DIR = prevConfig
    rmSync(configDir, { recursive: true, force: true })
    rmSync(childConfigDir, { recursive: true, force: true })
  }
})

test('GitHub App provision script uses permitted GH_* secret names, handles launcher errors, and preserves progress on sync failure', () => {
  const script = buildGitHubAppProvisionScriptMjs({
    defaultOrg: 'eggysh',
    defaultRepoName: 'demo-app'
  })
  // Never calls gh secret set with a reserved GITHUB_* name (maps GITHUB_* -> GH_* per SECRET_ENV_POLICY.md)
  assert.match(script, /GITHUB_APP_ID:\s*'GH_APP_ID'/)
  assert.match(script, /GITHUB_APP_PRIVATE_KEY_BASE64:\s*'GH_APP_PRIVATE_KEY_BASE64'/)
  assert.match(script, /GITHUB_WEBHOOK_SECRET:\s*'GH_WEBHOOK_SECRET'/)
  assert.match(script, /execFileSync\('gh', \['secret', 'set', secretName, '--env', githubEnv\]/)
  // Handles asynchronous spawn error events on every platform
  assert.match(script, /child\.on\('error',/)
  // Records provisioned app before attempting secret sync and offers token-protected retry via POST /retry-secret-sync/<stage>
  const setIdx = script.indexOf('provisioned.set(stageId, {')
  const syncIdx = script.indexOf('attemptSecretSync(stageId, stageEntry, updates)')
  assert.ok(setIdx > 0 && syncIdx > setIdx, 'provisioned.set must precede attemptSecretSync')
  assert.ok(script.includes('const retryMatch = /^\\/retry-secret-sync\\/([a-z]+)$/.exec(parsed.pathname)'))
  assert.match(script, /Retry secret sync/)
  assert.match(script, /form-action 'self' https:\/\/github\.com/)
})
