/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { runCommitWorkflow } from '../../src/commands/commit.js'
import { runDepsWorkflow } from '../../src/commands/deps.js'
import {
  fetchUniversalPrGateSnapshot,
  runWatchPrReviewWorkflow
} from '../../src/commands/push.js'
import { runReleaseWorkflow } from '../../src/commands/release.js'
import { runVercelWorkflow } from '../../src/commands/vercel.js'
import type { ExecRunner } from '../../src/git.js'
import { createGitHubClient } from '../../src/github.js'
import {
  classifyReviewerFindingSeverity,
  evaluateUniversalPrReviewGate
} from '../../src/scaffolding/reviewer-adapter.js'
import { writeRunnableProjectFiles } from '../../src/scaffolds/runnable-project.js'

const FAKE_GH_TOK = ['ghp', 'B'.repeat(38)].join('_')

test('Release v0.9.0 fixes: dry-run --ai blocks .env before AI call, vercel decodes escaped scrypt\\$ & fails closed, and runnable-project renderQrCodeSvg accepts { pixelSize: 176 }', async () => {
  const root = mkdtempSync(join(tmpdir(), 'eggy-rel090-fix1-'))
  try {
    // 1) `commit --dry-run --ai` / `push --ai` preflight rejects staged `.env` with ZERO AI provider requests (CWE-201)
    const repoDir = join(root, 'repo')
    mkdirSync(join(repoDir, '.github'), { recursive: true })
    const gitEnv: NodeJS.ProcessEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: 'Acme',
      GIT_AUTHOR_EMAIL: 'acme@acme.example',
      GIT_COMMITTER_NAME: 'Acme',
      GIT_COMMITTER_EMAIL: 'acme@acme.example',
      GEMINI_API_KEY: 'gem_test_key_000'
    }
    execFileSync('git', ['init', '-b', 'dev'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['config', 'user.name', 'Acme'], { cwd: repoDir, env: gitEnv })
    execFileSync('git', ['config', 'user.email', 'acme@acme.example'], { cwd: repoDir, env: gitEnv })
    writeFileSync(join(repoDir, 'README.md'), '# Demo\n', 'utf8')
    execFileSync('git', ['add', 'README.md'], { cwd: repoDir, env: gitEnv })
    execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    execFileSync('git', ['checkout', '-b', 'feat/ai-secret-guard'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
    writeFileSync(join(repoDir, '.env'), 'DB_PASSWORD=synthetic_secret_marker_99\n', 'utf8')
    execFileSync('git', ['add', '-f', '.env'], { cwd: repoDir, env: gitEnv })

    let aiCalls = 0
    const spyFetch: typeof fetch = async () => {
      aiCalls += 1
      return new Response('{}', { status: 200 })
    }
    await assert.rejects(
      () =>
        runCommitWorkflow({
          cwd: repoDir,
          dryRun: true,
          ai: true,
          noSync: true,
          env: gitEnv,
          fetchImpl: spyFetch
        }),
      /Refusing to send unsafe or secret-bearing candidate files/
    )
    assert.equal(aiCalls, 0, 'AI provider must receive zero requests when .env is present')

    // 2) `eggy vercel` decodes bootstrap-escaped `\$` in `.env.backoffice-owner.local` (preserving passkeys/recovery codes) and fails closed on invalid stored hash
    const vDir = join(root, 'vercel-owner')
    mkdirSync(join(vDir, 'apps', 'backoffice'), { recursive: true })
    const validSalt = 'aa'.repeat(16)
    const validDerived = 'bb'.repeat(64)
    const escapedHashLine = `BACKOFFICE_OWNER_PASSWORD_HASH='scrypt\\$16384\\$8\\$1\\$${validSalt}\\$${validDerived}'`
    writeFileSync(join(vDir, '.env.backoffice-owner.local'), `${escapedHashLine}\n`, 'utf8')
    writeFileSync(
      join(vDir, '.eggy-backoffice-staff.json'),
      JSON.stringify(
        {
          staff: [
            {
              id: 'bo_owner_01',
              email: 'owner@acme.example',
              passwordHash: `scrypt$16384$8$1$${validSalt}$${validDerived}`,
              passkeys: [{ credentialId: 'pk_existing_1' }],
              recoveryCodeHashes: ['rc_hash_1']
            }
          ]
        },
        null,
        2
      ),
      'utf8'
    )
    const syncedValues = new Map<string, string>()
    const vercelMockFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url === 'https://api.vercel.com/v2/user') {
        return new Response(JSON.stringify({ user: { username: 'acme' } }), { status: 200 })
      }
      if (url.includes('/projects/') && url.includes('/env')) {
        if (method === 'POST') {
          const b = JSON.parse(String(init?.body ?? '{}')) as { key: string; value: string }
          syncedValues.set(b.key, b.value)
        }
        return new Response(JSON.stringify({ envs: [] }), { status: 200 })
      }
      if (url.startsWith('https://api.vercel.com/v9/projects/')) {
        return new Response(JSON.stringify({ id: 'prj_1', accountId: 'team_1' }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }
    await runVercelWorkflow({
      cwd: vDir,
      repo: 'acme/acme-saas',
      projectName: 'acme-saas',
      dbProvider: 'none',
      yes: true,
      openBrowser: false,
      fetchFn: vercelMockFetch,
      exec: (() => '') as ExecRunner,
      env: { VERCEL_TOKEN: 'vtok_test', BACKOFFICE_OWNER_EMAIL: 'owner@acme.example' }
    })
    assert.equal(
      syncedValues.get('BACKOFFICE_OWNER_PASSWORD_HASH'),
      `scrypt$16384$8$1$${validSalt}$${validDerived}`
    )
    const preservedStore = JSON.parse(readFileSync(join(vDir, '.eggy-backoffice-staff.json'), 'utf8')) as {
      staff: Array<{ passkeys: unknown[]; recoveryCodeHashes: unknown[] }>
    }
    assert.equal(preservedStore.staff[0]?.passkeys.length, 1, 'Existing passkeys must be preserved')
    assert.equal(preservedStore.staff[0]?.recoveryCodeHashes.length, 1, 'Existing recovery codes must be preserved')

    // Invalid or duplicate/empty-leading stored hash fails closed instead of wiping owner credentials
    writeFileSync(join(vDir, '.env.backoffice-owner.local'), "BACKOFFICE_OWNER_PASSWORD_HASH='corrupted_hash'\n", 'utf8')
    await assert.rejects(
      () =>
        runVercelWorkflow({
          cwd: vDir,
          repo: 'acme/acme-saas',
          projectName: 'acme-saas',
          dbProvider: 'none',
          yes: true,
          openBrowser: false,
          fetchFn: vercelMockFetch,
          exec: (() => '') as ExecRunner,
          env: { VERCEL_TOKEN: 'vtok_test', BACKOFFICE_OWNER_EMAIL: 'owner@acme.example' }
        }),
      /Invalid stored BACKOFFICE_OWNER_PASSWORD_HASH/
    )
    writeFileSync(
      join(vDir, '.env.backoffice-owner.local'),
      `BACKOFFICE_OWNER_PASSWORD_HASH=\n${escapedHashLine}\n`,
      'utf8'
    )
    await assert.rejects(
      () =>
        runVercelWorkflow({
          cwd: vDir,
          repo: 'acme/acme-saas',
          projectName: 'acme-saas',
          dbProvider: 'none',
          yes: true,
          openBrowser: false,
          fetchFn: vercelMockFetch,
          exec: (() => '') as ExecRunner,
          env: { VERCEL_TOKEN: 'vtok_test', BACKOFFICE_OWNER_EMAIL: 'owner@acme.example' }
        }),
      /Duplicate credential assignment/
    )

    // 3) `writeRunnableProjectFiles` emits `@workspace/core` `renderQrCodeSvg(uri, { pixelSize: 176 })` matching `SecurityTab` & passing `tsc --noEmit`
    const scafDir = join(root, 'scaf')
    mkdirSync(scafDir, { recursive: true })
    writeRunnableProjectFiles({
      localPath: scafDir,
      owner: 'acme',
      repoName: 'qr-demo',
      description: 'QR demo',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'fullstack',
      useShadcn: true,
      useEggyTemplate: true
    })
    const emittedCorePath = join(scafDir, 'packages', 'core', 'src', 'index.ts')
    const emittedCore = readFileSync(emittedCorePath, 'utf8')
    assert.match(emittedCore, /export interface QrSvgRenderOptions/)
    assert.match(emittedCore, /sizeOrOptions: number \| QrSvgRenderOptions = 192/)
    const callerProbePath = join(scafDir, 'packages', 'core', 'src', 'qr-caller-probe.ts')
    writeFileSync(
      callerProbePath,
      `import { renderQrCodeSvg } from './index.ts'\nexport const svgA = renderQrCodeSvg('otpauth://totp/Acme', { pixelSize: 176, marginModules: 2, darkColor: '#09090b', lightColor: '#ffffff' })\nexport const svgB = renderQrCodeSvg('otpauth://totp/Acme', 192)\n`,
      'utf8'
    )
    symlinkSync(join(process.cwd(), 'node_modules'), join(scafDir, 'node_modules'), 'dir')
    const probeTsconfigPath = join(scafDir, 'packages', 'core', 'qr-probe.tsconfig.json')
    writeFileSync(
      probeTsconfigPath,
      JSON.stringify({
        compilerOptions: {
          noEmit: true,
          target: 'ES2023',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          allowImportingTsExtensions: true,
          strict: true,
          skipLibCheck: true,
          types: ['node']
        },
        files: [callerProbePath]
      }),
      'utf8'
    )
    const tscBin = join(process.cwd(), 'node_modules', '.bin', 'tsc')
    execFileSync(tscBin, ['-p', probeTsconfigPath], { stdio: 'pipe' })
    const loadedMod = (await import(`file://${callerProbePath}`)) as { svgA: string; svgB: string }
    assert.match(loadedMod.svgA, /width="176" height="176"/)
    assert.match(loadedMod.svgB, /width="192" height="192"/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('Release v0.9.0 fixes: snapshot apiError fail-closed, Gemini progress comment activity, HTML severity markers, Draft skipped boundary, head-bound comments, Greptile deps promote & release gate', async () => {
  // 1) Reviewer adapter synced parity assertions in CLI
  assert.equal(
    classifyReviewerFindingSeverity('coderabbit', '<img alt="Major" src="https://x.test/m.svg"> Bug').blocking,
    true
  )
  assert.equal(
    evaluateUniversalPrReviewGate({
      providers: ['coderabbit'],
      headSha: 'c'.repeat(40),
      readyAfterIso: '2026-12-31T05:00:00Z',
      checkRuns: [
        {
          id: 7,
          name: 'CodeRabbit',
          appSlug: 'coderabbitai',
          headSha: 'c'.repeat(40),
          completedAt: '2026-12-31T04:55:00Z',
          status: 'completed',
          conclusion: 'skipped'
        }
      ]
    }).outcome,
    'pending'
  )

  const workRoot = mkdtempSync(join(tmpdir(), 'eggy-rel090-fix2-'))
  const bareDir = join(workRoot, 'remote.git')
  const repoDir = join(workRoot, 'work')
  mkdirSync(bareDir, { recursive: true })
  mkdirSync(repoDir, { recursive: true })
  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Acme',
    GIT_AUTHOR_EMAIL: 'acme@acme.example',
    GIT_COMMITTER_NAME: 'Acme',
    GIT_COMMITTER_EMAIL: 'acme@acme.example'
  }
  execFileSync('git', ['init', '--bare', '-b', 'main'], { cwd: bareDir, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['config', 'user.name', 'Acme'], { cwd: repoDir, env: gitEnv })
  execFileSync('git', ['config', 'user.email', 'acme@acme.example'], { cwd: repoDir, env: gitEnv })
  execFileSync('git', ['remote', 'add', 'origin', bareDir], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
  mkdirSync(join(repoDir, '.github'), { recursive: true })
  writeFileSync(join(repoDir, 'package.json'), '{"name":"greptile-rel","version":"0.1.0"}\n', 'utf8')
  writeFileSync(
    join(repoDir, '.github/eggy.json'),
    JSON.stringify(
      {
        mainBranch: 'main',
        devBranch: 'dev',
        dependabotMode: 'branch-pool',
        reviewerProvider: 'greptile',
        requiredChecks: ['validate']
      },
      null,
      2
    ),
    'utf8'
  )
  execFileSync('git', ['add', '-A'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['commit', '-m', 'chore: initial v0.1.0'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
  execFileSync('git', ['tag', '-a', 'v0.1.0', '-m', 'v0.1.0'], { cwd: repoDir, env: gitEnv })
  execFileSync('git', ['push', 'origin', 'HEAD:main', 'HEAD:dev', 'refs/tags/v0.1.0'], {
    cwd: repoDir,
    env: gitEnv,
    stdio: 'ignore'
  })
  execFileSync('git', ['checkout', 'dev'], { cwd: repoDir, env: gitEnv, stdio: 'ignore' })
  writeFileSync(join(repoDir, 'feature.mjs'), 'export const x = 1\n', 'utf8')
  execFileSync('git', ['add', 'feature.mjs'], { cwd: repoDir, env: gitEnv })
  execFileSync('git', ['commit', '-m', 'feat: add greptile gated feature (#1)'], {
    cwd: repoDir,
    env: gitEnv,
    stdio: 'ignore'
  })
  const devSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoDir }).toString().trim()
  execFileSync('git', ['push', 'origin', 'dev:dev', 'dev:chore/dependabot'], {
    cwd: repoDir,
    env: gitEnv,
    stdio: 'ignore'
  })

  let simulateGql403 = true
  let greptileCheckDone = false
  let greptilePolls = 0
  let poolPrMerged = false
  let greptileBlockingCommentedReview = false
  let releasePrCreated = false
  let releasePrDraft = true
  const postedReleaseComments: string[] = []

  const server = createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1')
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(Buffer.from(c)))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
      const send = (code: number, payload: unknown, extraHeaders?: Record<string, string>) => {
        res.writeHead(code, { 'content-type': 'application/json', ...extraHeaders })
        res.end(JSON.stringify(payload))
      }

      if (reqUrl.pathname === '/api/v2/status.json') return send(200, { status: { indicator: 'none' } })
      if (reqUrl.pathname === '/user/emails') {
        return send(200, [{ email: 'acme@acme.example', primary: true, verified: true }])
      }
      if (reqUrl.pathname === '/rate_limit' || reqUrl.pathname === '/user') {
        return send(
          200,
          { login: 'acme', id: 1, name: 'Acme', email: 'acme@acme.example', type: 'User', resources: {} },
          { 'x-oauth-scopes': 'repo, read:org, workflow' }
        )
      }
      if (reqUrl.pathname === '/graphql') {
        if (simulateGql403) return send(403, { message: 'Resource not accessible by integration' })
        if (raw.includes('createLinkedBranch')) {
          execFileSync('git', ['update-ref', 'refs/heads/release/v0.2.0', devSha], { cwd: bareDir, env: gitEnv })
          return send(200, {
            data: { createLinkedBranch: { linkedBranch: { id: 'LB_88', ref: { name: 'release/v0.2.0' } } } }
          })
        }
        if (raw.includes('markPullRequestReadyForReview')) {
          releasePrDraft = false
          return send(200, {
            data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false, updatedAt: '2026-12-31T06:00:00Z' } } }
          })
        }
        return send(200, {
          data: {
            repository: {
              id: 'R_1',
              pullRequest: {
                reviewDecision: null,
                reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] }
              }
            }
          }
        })
      }
      if (reqUrl.pathname === '/repos/acme/greptile-rel') {
        return send(200, {
          id: 11,
          node_id: 'R_1',
          name: 'greptile-rel',
          full_name: 'acme/greptile-rel',
          private: false,
          default_branch: 'main',
          owner: { login: 'acme', type: 'User' }
        })
      }
      if (reqUrl.pathname.endsWith('/tags')) {
        const mainSha = execFileSync('git', ['rev-parse', 'refs/heads/main'], { cwd: bareDir }).toString().trim()
        return send(200, reqUrl.searchParams.get('page') === '2' ? [] : [{ name: 'v0.1.0', commit: { sha: mainSha } }])
      }
      if (reqUrl.pathname.includes('/git/matching-refs/')) {
        return send(200, [])
      }
      if (reqUrl.pathname.endsWith('/git/refs') && req.method === 'POST') {
        if (typeof body.ref === 'string' && typeof body.sha === 'string') {
          execFileSync('git', ['update-ref', body.ref, body.sha], { cwd: bareDir, env: gitEnv })
        }
        return send(201, { ref: body.ref, object: { sha: body.sha } })
      }
      if (reqUrl.pathname.endsWith('/rulesets')) {
        return send(200, [
          {
            id: 1,
            name: 'eggy-branches',
            target: 'branch',
            enforcement: 'active',
            conditions: { ref_name: { include: ['refs/heads/main', 'refs/heads/dev'] } },
            rules: [{ type: 'pull_request' }]
          }
        ])
      }
      if (reqUrl.pathname.includes('/rules/branches/')) {
        return send(200, [{ type: 'pull_request' }])
      }
      if (reqUrl.pathname.endsWith('/branches')) {
        return send(
          200,
          reqUrl.searchParams.get('page') === '2'
            ? []
            : [{ name: 'main' }, { name: 'dev' }, { name: 'chore/dependabot' }]
        )
      }
      if (reqUrl.pathname.includes('/branches/')) {
        return send(200, { protected: true })
      }
      if (reqUrl.pathname.includes('/git/ref/heads/main')) {
        const mainSha = execFileSync('git', ['rev-parse', 'refs/heads/main'], { cwd: bareDir }).toString().trim()
        return send(200, { object: { sha: mainSha } })
      }
      if (reqUrl.pathname.includes('/git/ref/heads/dev')) {
        return send(200, { object: { sha: devSha } })
      }
      if (reqUrl.pathname.includes('/git/ref/heads/chore%2Fdependabot') || reqUrl.pathname.includes('/git/ref/heads/chore/dependabot')) {
        return send(200, { object: { sha: devSha } })
      }
      if (reqUrl.pathname.includes('/git/ref/heads/release')) {
        return releasePrCreated ? send(200, { object: { sha: devSha } }) : send(404, { message: 'Not Found' })
      }
      if (reqUrl.pathname.includes('/git/ref/heads/hotfix')) {
        return send(404, { message: 'Not Found' })
      }
      if (reqUrl.pathname.includes('/compare/')) {
        const spec = decodeURIComponent(reqUrl.pathname.split('/compare/')[1] || '')
        if (spec.startsWith('dev...') || spec.startsWith(`${devSha}...`)) {
          return send(200, { status: 'ahead', ahead_by: 1, behind_by: 0, commits: [] })
        }
        return send(200, {
          status: 'ahead',
          ahead_by: 1,
          behind_by: 0,
          commits: [{ sha: devSha, commit: { message: 'feat: add greptile gated feature (#1)' } }]
        })
      }
      if (reqUrl.pathname.includes('/check-runs')) {
        greptilePolls += 1
        if (greptilePolls >= 2) greptileCheckDone = true
        const runs: Array<Record<string, unknown>> = [
          {
            id: 1,
            name: 'validate',
            status: 'completed',
            conclusion: 'success',
            completed_at: '2026-12-31T06:01:00Z',
            app: { slug: 'github-actions' }
          }
        ]
        if (greptileCheckDone) {
          runs.push({
            id: 2,
            name: 'Greptile Review',
            status: 'completed',
            conclusion: 'success',
            completed_at: '2026-12-31T06:02:00Z',
            app: { slug: 'greptile-apps' }
          })
        }
        return send(200, { check_runs: runs })
      }
      if (reqUrl.pathname.includes('/status')) {
        return send(200, { statuses: [] })
      }
      if (reqUrl.pathname === '/repos/acme/greptile-rel/issues') {
        if (req.method === 'POST') {
          return send(201, { number: 77, node_id: 'I_77', title: body.title, html_url: 'https://github.com/acme/greptile-rel/issues/77' })
        }
        return send(200, [{ number: 70, node_id: 'I_70', title: 'chore: dependabot', state: 'open' }])
      }
      if (reqUrl.pathname === '/repos/acme/greptile-rel/pulls') {
        if (req.method === 'POST') {
          releasePrCreated = true
          releasePrDraft = Boolean(body.draft)
          execFileSync('git', ['update-ref', 'refs/heads/release/v0.2.0', devSha], { cwd: bareDir, env: gitEnv })
          return send(201, {
            number: 88,
            node_id: 'PR_88',
            title: body.title,
            html_url: 'https://github.com/acme/greptile-rel/pull/88',
            draft: releasePrDraft,
            state: 'open',
            head: { ref: 'release/v0.2.0', sha: devSha, repo: { full_name: 'acme/greptile-rel' } },
            base: { ref: 'main' }
          })
        }
        const base = reqUrl.searchParams.get('base')
        if (base === 'dev' && !poolPrMerged) {
          return send(200, [
            {
              number: 50,
              node_id: 'PR_50',
              title: 'chore: dependabot',
              html_url: 'https://github.com/acme/greptile-rel/pull/50',
              draft: false,
              state: 'open',
              mergeable: true,
              mergeable_state: 'clean',
              user: { login: 'acme', type: 'User' },
              head: { ref: 'chore/dependabot', sha: devSha, repo: { full_name: 'acme/greptile-rel' } },
              base: { ref: 'dev' }
            }
          ])
        }
        if (base === 'main' && releasePrCreated) {
          return send(200, [
            {
              number: 88,
              node_id: 'PR_88',
              title: 'release: v0.2.0',
              html_url: 'https://github.com/acme/greptile-rel/pull/88',
              draft: releasePrDraft,
              state: 'open',
              head: { ref: 'release/v0.2.0', sha: devSha, repo: { full_name: 'acme/greptile-rel' } },
              base: { ref: 'main' }
            }
          ])
        }
        return send(200, [])
      }
      if (reqUrl.pathname === '/repos/acme/greptile-rel/pulls/50') {
        return send(200, {
          number: 50,
          node_id: 'PR_50',
          title: 'chore: dependabot',
          html_url: 'https://github.com/acme/greptile-rel/pull/50',
          draft: false,
          merged: poolPrMerged,
          state: poolPrMerged ? 'closed' : 'open',
          mergeable: true,
          mergeable_state: 'clean',
          head: { ref: 'chore/dependabot', sha: devSha, repo: { full_name: 'acme/greptile-rel' } },
          base: { ref: 'dev' }
        })
      }
      if (reqUrl.pathname === '/repos/acme/greptile-rel/pulls/50/merge' && req.method === 'PUT') {
        poolPrMerged = true
        return send(200, { merged: true, sha: devSha })
      }
      if (reqUrl.pathname === '/repos/acme/greptile-rel/pulls/88') {
        return send(200, {
          number: 88,
          node_id: 'PR_88',
          title: 'release: v0.2.0',
          html_url: 'https://github.com/acme/greptile-rel/pull/88',
          draft: releasePrDraft,
          merged: false,
          state: 'open',
          mergeable: true,
          head: { ref: 'release/v0.2.0', sha: devSha, repo: { full_name: 'acme/greptile-rel' } },
          base: { ref: 'main' }
        })
      }
      if (reqUrl.pathname.endsWith('/reviews')) {
        return send(
          200,
          greptileBlockingCommentedReview
            ? [
                {
                  state: 'COMMENTED',
                  commit_id: devSha,
                  submitted_at: '2026-12-31T06:03:00Z',
                  body: '[P1] Blocking issue outside diff even though check passed',
                  user: { login: 'greptile-apps[bot]', type: 'Bot' }
                }
              ]
            : []
        )
      }
      if (reqUrl.pathname.endsWith('/comments')) {
        if (req.method === 'POST') {
          postedReleaseComments.push(String(body.body || ''))
          return send(201, { id: postedReleaseComments.length })
        }
        return send(200, [
          {
            body: 'Review in progress, please wait...',
            created_at: '2026-12-31T06:00:30Z',
            user: { login: 'gemini-code-assist[bot]', type: 'Bot' }
          }
        ])
      }
      return send(200, { ok: true })
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  const apiOrigin = `http://127.0.0.1:${port}`
  const testEnv: NodeJS.ProcessEnv = {
    ...gitEnv,
    GH_TOKEN: FAKE_GH_TOK,
    GITHUB_API_URL: apiOrigin,
    GITHUB_GRAPHQL_URL: `${apiOrigin}/graphql`,
    GITHUB_STATUS_URL: `${apiOrigin}/api/v2/status.json`
  }

  try {
    // 2) GraphQL 403 sets `apiError: true` in `fetchUniversalPrGateSnapshot` AND fails closed in `runWatchPrReviewWorkflow` (never APPROVED!)
    const client = createGitHubClient({
      token: FAKE_GH_TOK,
      apiUrl: apiOrigin,
      graphqlUrl: `${apiOrigin}/graphql`
    })
    const errSnap = await fetchUniversalPrGateSnapshot({
      client,
      owner: 'acme',
      repo: 'greptile-rel',
      prNumber: 88,
      headSha: devSha,
      providers: ['gemini']
    })
    assert.equal(errSnap.apiError, true, 'GraphQL 403 must flag apiError: true')
    await assert.rejects(
      () =>
        runWatchPrReviewWorkflow({
          repo: 'acme/greptile-rel',
          prNumber: 88,
          reviewers: 'greptile',
          intervalSec: 1,
          timeoutSec: 1,
          sleep: async () => new Promise((r) => setTimeout(r, 15)),
          env: testEnv
        }),
      /GitHub API error/
    )

    // 3) Verified Gemini progress comment sets `providerActivitySeen: true` while keeping `evalGate.outcome === 'pending'`
    simulateGql403 = false
    const geminiProgressSnap = await fetchUniversalPrGateSnapshot({
      client,
      owner: 'acme',
      repo: 'greptile-rel',
      prNumber: 88,
      headSha: devSha,
      providers: ['gemini']
    })
    assert.equal(geminiProgressSnap.apiError, false)
    assert.equal(geminiProgressSnap.evalGate.outcome, 'pending')
    assert.equal(geminiProgressSnap.providerActivitySeen, true)

    // 4) `eggy deps promote --pool` inspects review findings even when Greptile check run passed, blocking on `[P1]` COMMENTED review and merging once clean
    greptileCheckDone = true
    greptileBlockingCommentedReview = true
    await assert.rejects(
      () =>
        runDepsWorkflow({
          action: 'promote',
          pool: true,
          noLocalVerify: true,
          cwd: repoDir,
          repo: 'acme/greptile-rel',
          pollTimeoutMs: 5_000,
          env: testEnv
        }),
      /has CHANGES_REQUESTED or blocking findings from \[greptile\]/
    )
    assert.equal(poolPrMerged, false)

    greptileBlockingCommentedReview = false
    greptileCheckDone = false
    greptilePolls = 0
    const depsRes = await runDepsWorkflow({
      action: 'promote',
      pool: true,
      noLocalVerify: true,
      cwd: repoDir,
      repo: 'acme/greptile-rel',
      pollTimeoutMs: 5_000,
      env: testEnv
    })
    assert.equal(depsRes.processed[0]?.action, 'merged')
    assert.equal(poolPrMerged, true)

    // 5) `eggy release` with `reviewerProvider: "greptile"` triggers `@greptileai` and waits until Greptile check completes before returning `ready-for-review`
    greptileCheckDone = false
    greptilePolls = 0
    const relRes = await runReleaseWorkflow({
      cwd: repoDir,
      repo: 'acme/greptile-rel',
      autoConfirmWhenYes: true,
      readyOnly: true,
      pollIntervalMs: 10,
      waitTimeoutMs: 5_000,
      sleep: async () => {},
      env: testEnv
    })
    assert.equal(relRes.status, 'ready-for-review')
    assert.ok(
      postedReleaseComments.some((c) => c.includes('@greptileai') && c.includes('eggy-release-review:')),
      'Release gate must trigger and await configured Greptile reviewer'
    )
    assert.equal(greptileCheckDone, true, 'Release gate must wait until Greptile check run completes')
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(workRoot, { recursive: true, force: true })
  }
})

test('Round 1 review hardening: watcher github-actions[bot] auto-trigger identity, Copilot requested_reviewers in deps promote, >100 paginated review history, and mixed coderabbit+greptile cancelled check detection', async () => {
  let copilotRequested = 0
  const comments: Array<{ id: number; body: string; created_at: string; user: { login: string; type: string } }> = []
  const page1Reviews = Array.from({ length: 100 }, (_, i) => ({
    state: 'COMMENTED',
    commit_id: 'd'.repeat(40),
    submitted_at: `2026-12-31T01:${String(i % 60).padStart(2, '0')}:00Z`,
    body: 'Note',
    user: { login: 'peer', type: 'User' }
  }))
  const page2Reviews = [
    {
      state: 'CHANGES_REQUESTED',
      commit_id: 'd'.repeat(40),
      submitted_at: '2026-12-31T02:05:00Z',
      body: 'Blocking issue on review #101',
      user: { login: 'maintainer2', type: 'User' }
    }
  ]
  let use101Reviews = true

  const srv = createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1')
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(Buffer.from(c)))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
      const send = (code: number, data: unknown) => {
        res.writeHead(code, { 'content-type': 'application/json' })
        res.end(JSON.stringify(data))
      }
      if (u.pathname === '/graphql') {
        return send(200, {
          data: { repository: { pullRequest: { reviewDecision: null, reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] } } } }
        })
      }
      if (u.pathname === '/repos/acme/demo/pulls/7') {
        return send(200, { state: 'open', merged: false, head: { sha: 'd'.repeat(40) } })
      }
      if (u.pathname.includes('/check-runs')) {
        return send(200, {
          check_runs: [{ id: 1, name: 'validate', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } }]
        })
      }
      if (u.pathname.includes('/status')) return send(200, { statuses: [] })
      if (u.pathname.endsWith('/requested_reviewers') && req.method === 'POST') {
        copilotRequested += 1
        return send(201, { ok: true })
      }
      if (u.pathname === '/repos/acme/demo/pulls/7/reviews') {
        if (!use101Reviews) {
          return send(
            200,
            copilotRequested > 0
              ? [{ state: 'COMMENTED', commit_id: 'd'.repeat(40), submitted_at: '2026-12-31T03:00:00Z', body: 'Clean', user: { login: 'copilot-pull-request-reviewer[bot]', type: 'Bot' } }]
              : []
          )
        }
        return send(200, u.searchParams.get('page') === '2' ? page2Reviews : page1Reviews)
      }
      if (u.pathname === '/repos/acme/demo/issues/7/comments') {
        if (req.method === 'POST') {
          const nextId = comments.length + 500
          comments.push({
            id: nextId,
            body: String(body.body || ''),
            created_at: '2026-12-31T03:01:00Z',
            user: { login: 'github-actions[bot]', type: 'Bot' }
          })
          // Simulate Gemini replying right after watcher's github-actions[bot] trigger without repeating the SHA
          comments.push({
            id: nextId + 1,
            body: 'Review complete: no issues found.',
            created_at: '2026-12-31T03:01:05Z',
            user: { login: 'gemini-code-assist[bot]', type: 'Bot' }
          })
          return send(201, { id: nextId })
        }
        return send(200, comments)
      }
      return send(200, [])
    })
  })
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))
  const apiOrigin = `http://127.0.0.1:${(srv.address() as { port: number }).port}`
  const env = { GH_TOKEN: FAKE_GH_TOK, GITHUB_API_URL: apiOrigin, GITHUB_GRAPHQL_URL: `${apiOrigin}/graphql` }

  try {
    // 1) >100 paginated reviews: human CHANGES_REQUESTED at position 101 is detected (`changes_requested`)
    const client = createGitHubClient({ token: FAKE_GH_TOK, apiUrl: apiOrigin, graphqlUrl: `${apiOrigin}/graphql` })
    const snap101 = await fetchUniversalPrGateSnapshot({
      client,
      owner: 'acme',
      repo: 'demo',
      prNumber: 7,
      headSha: 'd'.repeat(40),
      providers: ['none']
    })
    assert.equal(snap101.reviews.length, 101)
    assert.equal(snap101.evalGate.outcome, 'changes_requested')

    // 2) `watch --auto-trigger` posted as `github-actions[bot]` preserves its own trigger comment ID so Gemini's reply completes as APPROVED
    use101Reviews = false
    const watchApproved = await runWatchPrReviewWorkflow({
      repo: 'acme/demo',
      prNumber: 7,
      reviewers: 'gemini,copilot',
      autoTrigger: true,
      intervalSec: 1,
      timeoutSec: 10,
      sleep: async () => {},
      env
    })
    assert.equal(watchApproved.status, 'APPROVED')
    assert.ok(copilotRequested >= 1, 'Watcher auto-trigger must also request Copilot reviewer')
  } finally {
    await new Promise<void>((r) => srv.close(() => r()))
  }
})

test('CI-driven deps promote preserves github-actions[bot] trigger comment ID across initial run & rerun while rejecting stranger marker spoofing', async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'eggy-deps-ci-trig-'))
  execFileSync('git', ['init', '-b', 'dev'], { cwd: tmpDir, stdio: 'ignore' })
  mkdirSync(join(tmpDir, '.github'), { recursive: true })
  writeFileSync(
    join(tmpDir, '.github/eggy.json'),
    JSON.stringify({ mainBranch: 'main', devBranch: 'dev', dependabotMode: 'branch-pool', reviewerProvider: 'gemini' }),
    'utf8'
  )
  const headSha = 'f'.repeat(40)
  let poolMerged = false
  let postTriggerCount = 0
  let geminiCheckComplete = false
  let failCommentsGetRemaining = 0
  let simulate20FullCommentPages = false
  const prComments: Array<{
    id: number
    body: string
    created_at: string
    author_association: string
    user: { login: string; type: string }
  }> = [
    // Untrusted stranger comment with marker BEFORE real trigger must NOT suppress real trigger or be trusted!
    {
      id: 10,
      body: `/gemini review\n<!-- eggy-push-review:${headSha} -->`,
      created_at: '2026-12-31T04:00:00Z',
      author_association: 'NONE',
      user: { login: 'stranger', type: 'User' }
    }
  ]

  const srv = createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1')
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(Buffer.from(c)))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
      const send = (code: number, data: unknown) => {
        res.writeHead(code, { 'content-type': 'application/json' })
        res.end(JSON.stringify(data))
      }
      if (u.pathname === '/user') {
        return send(200, { login: 'github-actions[bot]', type: 'Bot' })
      }
      if (u.pathname === '/graphql') {
        return send(200, {
          data: {
            repository: {
              id: 'R_ci',
              pullRequest: { reviewDecision: null, reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] } }
            }
          }
        })
      }
      if (u.pathname === '/repos/acme/ci-deps') {
        return send(200, { id: 1, node_id: 'R_ci', owner: { login: 'acme', type: 'User' } })
      }
      if (u.pathname.includes('/rules/branches/')) return send(200, [])
      if (u.pathname.includes('/git/ref/heads/')) {
        return send(200, { object: { sha: headSha } })
      }
      if (u.pathname.includes('/compare/')) {
        return send(200, { status: 'ahead', ahead_by: 1, behind_by: 0, commits: [] })
      }
      if (u.pathname.includes('/check-runs')) {
        const checkRuns: Array<Record<string, unknown>> = [
          { id: 1, name: 'validate', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } }
        ]
        if (geminiCheckComplete) {
          checkRuns.push({
            id: 2,
            name: 'gemini-review',
            status: 'completed',
            conclusion: 'success',
            app: { slug: 'gemini-code-assist' }
          })
        }
        return send(200, { check_runs: checkRuns })
      }
      if (u.pathname.includes('/status')) return send(200, { statuses: [] })
      if (u.pathname === '/repos/acme/ci-deps/issues') {
        return send(200, [{ number: 1, node_id: 'I_1', title: 'chore: dependabot', state: 'open' }])
      }
      if (u.pathname === '/repos/acme/ci-deps/pulls') {
        const base = u.searchParams.get('base')
        if (base === 'dev') {
          return send(200, [
            {
              number: 9,
              node_id: 'PR_9',
              title: 'chore: dependabot',
              html_url: 'https://github.com/acme/ci-deps/pull/9',
              draft: false,
              state: 'open',
              mergeable: true,
              mergeable_state: 'clean',
              user: { login: 'github-actions[bot]', type: 'Bot' },
              head: { ref: 'chore/dependabot', sha: headSha, repo: { full_name: 'acme/ci-deps' } },
              base: { ref: 'dev' }
            }
          ])
        }
        return send(200, [])
      }
      if (u.pathname === '/repos/acme/ci-deps/pulls/9') {
        return send(200, {
          number: 9,
          node_id: 'PR_9',
          title: 'chore: dependabot',
          html_url: 'https://github.com/acme/ci-deps/pull/9',
          draft: false,
          merged: poolMerged,
          state: poolMerged ? 'closed' : 'open',
          mergeable: true,
          mergeable_state: 'clean',
          head: { ref: 'chore/dependabot', sha: headSha, repo: { full_name: 'acme/ci-deps' } },
          base: { ref: 'dev' }
        })
      }
      if (u.pathname === '/repos/acme/ci-deps/pulls/9/reviews') return send(200, [])
      if (u.pathname === '/repos/acme/ci-deps/issues/9/comments') {
        if (req.method === 'GET' && failCommentsGetRemaining > 0) {
          failCommentsGetRemaining -= 1
          return send(503, { message: 'Service Unavailable' })
        }
        if (req.method === 'GET' && simulate20FullCommentPages) {
          return send(
            200,
            Array.from({ length: 100 }, (_, i) => ({
              id: 2000 + i,
              body: 'filler',
              created_at: '2026-12-31T04:00:00Z',
              author_association: 'NONE',
              user: { login: 'bot', type: 'User' }
            }))
          )
        }
        if (req.method === 'POST') {
          postTriggerCount += 1
          const trigId = 900 + postTriggerCount
          prComments.push({
            id: trigId,
            body: String(body.body || ''),
            created_at: '2026-12-31T04:01:00Z',
            author_association: 'NONE',
            user: { login: 'github-actions[bot]', type: 'Bot' }
          })
          prComments.push({
            id: trigId + 50,
            body: 'Review complete: no issues found.',
            created_at: '2026-12-31T04:01:05Z',
            author_association: 'NONE',
            user: { login: 'gemini-code-assist[bot]', type: 'Bot' }
          })
          return send(201, { id: trigId })
        }
        return send(200, prComments)
      }
      if (u.pathname === '/repos/acme/ci-deps/pulls/9/merge' && req.method === 'PUT') {
        poolMerged = true
        return send(200, { merged: true, sha: headSha })
      }
      return send(200, { ok: true })
    })
  })
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))
  const apiOrigin = `http://127.0.0.1:${(srv.address() as { port: number }).port}`
  const env = { GH_TOKEN: FAKE_GH_TOK, GITHUB_API_URL: apiOrigin, GITHUB_GRAPHQL_URL: `${apiOrigin}/graphql` }

  try {
    // Run 1 (--no-wait): ignores stranger marker, posts github-actions[bot] trigger (id 901), Gemini replies without SHA
    const run1 = await runDepsWorkflow({
      action: 'promote',
      pool: true,
      noWait: true,
      noLocalVerify: true,
      cwd: tmpDir,
      repo: 'acme/ci-deps',
      env
    })
    assert.equal(run1.processed[0]?.action, 'marked-ready')
    assert.equal(postTriggerCount, 1, 'Stranger marker must not suppress real authenticated trigger')

    // Run 2 (rerun with green reviewer check AND a blocking [P1] issue comment without head SHA): recovers trigger ID 901 before early return and REJECTS promotion!
    geminiCheckComplete = true
    prComments[prComments.length - 1] = {
      id: 951,
      body: 'Review summary: [P1] SQL injection found in pooled dependency.',
      created_at: '2026-12-31T04:01:05Z',
      author_association: 'NONE',
      user: { login: 'gemini-code-assist[bot]', type: 'Bot' }
    }
    await assert.rejects(
      () =>
        runDepsWorkflow({
          action: 'promote',
          pool: true,
          noLocalVerify: true,
          cwd: tmpDir,
          repo: 'acme/ci-deps',
          pollTimeoutMs: 5_000,
          env
        }),
      /has CHANGES_REQUESTED or blocking findings from \[gemini\]/
    )
    assert.equal(postTriggerCount, 1, 'Rerun with completed reviewer check must not post a new trigger')
    assert.equal(poolMerged, false)

    // Run 2b (initial recovery GET fails with 503 while reviewer check is green and [P1] comment exists): retries recovery in merge gate and STILL rejects promotion!
    failCommentsGetRemaining = 4 // exhausts createGitHubClient's 3x retry on initial recovery read
    await assert.rejects(
      () =>
        runDepsWorkflow({
          action: 'promote',
          pool: true,
          noLocalVerify: true,
          cwd: tmpDir,
          repo: 'acme/ci-deps',
          pollTimeoutMs: 5_000,
          env
        }),
      /has CHANGES_REQUESTED or blocking findings from \[gemini\]/
    )
    assert.equal(poolMerged, false)

    // Run 2c (20-page limit exhaustion fails closed as incomplete trigger comment recovery instead of passing!)
    simulate20FullCommentPages = true
    await assert.rejects(
      () =>
        runDepsWorkflow({
          action: 'promote',
          pool: true,
          noLocalVerify: true,
          cwd: tmpDir,
          repo: 'acme/ci-deps',
          pollTimeoutMs: 1_000,
          env
        }),
      /incomplete trigger comment recovery/
    )
    assert.equal(poolMerged, false)
    simulate20FullCommentPages = false

    // Run 3 (rerun once reviewer comment is clean): recovers own trigger ID 901 without reposting, and merges cleanly!
    geminiCheckComplete = false
    prComments[prComments.length - 1] = {
      id: 951,
      body: 'Review complete: no issues found.',
      created_at: '2026-12-31T04:01:10Z',
      author_association: 'NONE',
      user: { login: 'gemini-code-assist[bot]', type: 'Bot' }
    }
    const run3 = await runDepsWorkflow({
      action: 'promote',
      pool: true,
      noLocalVerify: true,
      cwd: tmpDir,
      repo: 'acme/ci-deps',
      pollTimeoutMs: 5_000,
      env
    })
    assert.equal(postTriggerCount, 1, 'Rerun must recover own trigger ID without duplicate posting')
    assert.equal(run3.processed[0]?.action, 'merged')
    assert.equal(poolMerged, true)
  } finally {
    await new Promise<void>((r) => srv.close(() => r()))
    rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('Release v0.9.1 fix: direct bot-authored Dependabot PR promotion accepts verified bot-seat/path-filter skip while rejecting Draft skip', async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'eggy-deps-botskip-'))
  execFileSync('git', ['init', '-b', 'dev'], { cwd: tmpDir, stdio: 'ignore' })
  mkdirSync(join(tmpDir, '.github'), { recursive: true })
  writeFileSync(
    join(tmpDir, '.github/eggy.json'),
    JSON.stringify({ mainBranch: 'main', devBranch: 'dev', dependabotMode: 'draft-pool', reviewerProvider: 'coderabbit' }),
    'utf8'
  )
  const headSha = '3'.repeat(40)
  let skipReasonBody = '## Review skipped\n\nReview skipped: Draft detected.'
  let botPrMerged = false

  const srv = createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1')
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const send = (code: number, payload: unknown) => {
        res.writeHead(code, { 'content-type': 'application/json' })
        res.end(JSON.stringify(payload))
      }
      if (u.pathname === '/graphql') {
        return send(200, {
          data: {
            repository: {
              pullRequest: {
                reviewDecision: null,
                reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] }
              }
            }
          }
        })
      }
      if (u.pathname === '/user') {
        return send(200, { login: 'acme-admin', type: 'User' })
      }
      if (u.pathname === '/repos/acme/botskip') {
        return send(200, { default_branch: 'main', full_name: 'acme/botskip' })
      }
      if (u.pathname === '/repos/acme/botskip/pulls' && req.method === 'GET') {
        return send(
          200,
          botPrMerged
            ? []
            : [
                {
                  number: 227,
                  node_id: 'PR_227',
                  title: 'chore(deps): bump minimatch from 11.0.21 to 11.0.31',
                  html_url: 'https://github.com/acme/botskip/pull/227',
                  draft: false,
                  state: 'open',
                  mergeable: true,
                  mergeable_state: 'clean',
                  user: { login: 'dependabot[bot]', type: 'Bot' },
                  head: {
                    ref: 'dependabot/npm_and_yarn/minimatch-11.0.31',
                    sha: headSha,
                    repo: { full_name: 'acme/botskip' }
                  },
                  base: { ref: 'dev' }
                }
              ]
        )
      }
      if (u.pathname === '/repos/acme/botskip/pulls/227' && req.method === 'GET') {
        return send(200, {
          number: 227,
          node_id: 'PR_227',
          title: 'chore(deps): bump minimatch from 11.0.21 to 11.0.31',
          html_url: 'https://github.com/acme/botskip/pull/227',
          draft: false,
          merged: botPrMerged,
          state: botPrMerged ? 'closed' : 'open',
          mergeable: true,
          mergeable_state: 'clean',
          user: { login: 'dependabot[bot]', type: 'Bot' },
          head: {
            ref: 'dependabot/npm_and_yarn/minimatch-11.0.31',
            sha: headSha,
            repo: { full_name: 'acme/botskip' }
          },
          base: { ref: 'dev' }
        })
      }
      if (u.pathname === '/repos/acme/botskip/pulls/227/files') {
        return send(200, [{ filename: 'pnpm-lock.yaml', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' }])
      }
      if (u.pathname === '/repos/acme/botskip/pulls/227/reviews') {
        return send(200, [])
      }
      if (u.pathname === '/repos/acme/botskip/issues/227/comments') {
        if (req.method === 'POST') return send(201, { id: 501 })
        return send(200, [
          {
            id: 398,
            body: 'human note',
            created_at: '2027-01-01T11:40:00Z',
            author_association: 'MEMBER',
            user: { login: 'acme-admin', type: 'User' }
          },
          {
            id: 399,
            body: '',
            created_at: '',
            author_association: 'NONE',
            user: { login: 'coderabbitai[bot]', type: 'Bot' }
          },
          {
            id: 400,
            body: skipReasonBody,
            created_at: '2027-01-01T11:55:00Z',
            updated_at: '2027-01-01T12:00:00Z',
            author_association: 'NONE',
            user: { login: 'coderabbitai[bot]', type: 'Bot' }
          }
        ])
      }
      if (u.pathname.includes('/check-runs')) {
        return send(200, {
          check_runs: [
            {
              name: '',
              status: 'completed',
              conclusion: 'skipped'
            },
            {
              id: 11,
              name: 'CodeRabbit',
              status: 'completed',
              conclusion: 'skipped',
              app: { slug: 'coderabbitai' }
            },
            {
              id: 9,
              name: 'CodeRabbit',
              status: 'completed',
              conclusion: 'skipped',
              app: { slug: 'coderabbitai' }
            },
            {
              id: 10,
              name: 'validate',
              status: 'completed',
              conclusion: 'success',
              app: { slug: 'github-actions' }
            }
          ]
        })
      }
      if (u.pathname.includes('/status')) {
        return send(200, { statuses: [] })
      }
      if (u.pathname === '/repos/acme/botskip/pulls/227/merge' && req.method === 'PUT') {
        botPrMerged = true
        return send(200, { merged: true, sha: headSha })
      }
      return send(200, {})
    })
  })
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()))
  const addr = srv.address() as { port: number }
  const origin = `http://127.0.0.1:${addr.port}`
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GH_TOKEN: FAKE_GH_TOK,
    GITHUB_API_URL: origin,
    GITHUB_GRAPHQL_URL: `${origin}/graphql`
  }

  try {
    // 1) Draft-skip comment STILL fails closed (never treated as completed review)
    await assert.rejects(
      () =>
        runDepsWorkflow({
          action: 'promote',
          prNumbers: [227],
          cwd: tmpDir,
          repo: 'acme/botskip',
          timeoutMs: 3_000,
          pollTimeoutMs: 1_000,
          env
        }),
      /pending \[coderabbit\] review/
    )
    assert.equal(botPrMerged, false)

    // 2) Verified bot-seat / path-filter skip comment on trusted bot PR completes cleanly using pollTimeoutMs
    skipReasonBody =
      '## Review skipped\n\nThis PR was authored by a bot without an assigned CodeRabbit review seat.'
    const promoted = await runDepsWorkflow({
      action: 'promote',
      prNumbers: [227],
      cwd: tmpDir,
      repo: 'acme/botskip',
      timeoutMs: 3_000,
      pollTimeoutMs: 5_000,
      env
    })
    assert.equal(promoted.processed[0]?.action, 'merged')
    assert.equal(botPrMerged, true)
  } finally {
    await new Promise<void>((r) => srv.close(() => r()))
    rmSync(tmpDir, { recursive: true, force: true })
  }
})
