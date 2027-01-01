/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

import {
  buildBackendCoolifyDockerfile,
  buildBackendVercelDeployWorkflowYaml,
  buildBackendVercelJsonContent,
  createDefaultBackendConfiguration
} from '../../src/backend-preset.js'
import { buildBackofficeProvisionScriptMjs } from '../../src/blueprints/backoffice-scaffold.js'
import { buildFullstackUiBlocksTsx } from '../../src/blueprints/fullstack-ui-blocks.js'
import { buildIntegrationsBlueprintTs } from '../../src/blueprints/integrations-runtime.js'
import { upsertVercelEnvVarPrivate } from '../../src/blueprints/secret-env-policy.js'
import { buildDesktopDownloadRouteTsContent } from '../../src/distribution/github-marketplace-workflows.js'
import {
  buildCodeInvariantsMarkdown,
  buildCursorBugbotMarkdownContent,
  buildGeminiConfigYamlContent,
  buildGeminiStyleguideMarkdownContent,
  buildGreptileJsonContent,
  DEFAULT_COMMIT_AI_MODELS,
  resolveConfiguredActiveReviewers,
  resolveReviewerGitHubAppSlug,
  resolveReviewerProviderFromInput,
  REVIEWER_PROVIDERS,
  validateReviewerFeatureConfiguration
} from '../../src/features-preset.js'
import { createGitopsGitHubClient } from '../../src/github-client.js'
import { maskIntegrationFieldValue } from '../../src/integrations-catalog.js'
import {
  createDefaultEggyCreatePresetState,
  decodeEggyCreatePresetToken,
  deriveRegistrableRootDomain,
  encodeEggyCreatePresetToken,
  getRegisteredEggyPresetTokenPayload
} from '../../src/presets/index.js'
import { renderQrCodeSvg } from '../../src/qr-svg.js'
import {
  createDefaultUserConfiguration,
  generateAllConfigurationArtifacts
} from '../../src/scaffolding.js'
import {
  classifyReviewerFindingSeverity,
  evaluateUniversalPrReviewGate,
  getReviewerTriggerCommand,
  hasReviewerConfigPathInChangedFiles,
  isVerifiedReviewerBotActor,
  matchVerifiedReviewerBotProvider,
  parseReviewerProvidersInput
} from '../../src/scaffolding/reviewer-adapter.js'

const execFileAsync = promisify(execFile)

test('UniversalReviewerAdapter 3-signal evaluation covers COMMENTED bots, anti-spoofing, minor filtering, reruns, and human CHANGES_REQUESTED', () => {
  assert.deepEqual(parseReviewerProvidersInput('coderabbit,cursor'), ['coderabbit', 'cursor'])
  assert.deepEqual(parseReviewerProvidersInput(null), ['coderabbit'])
  assert.deepEqual(parseReviewerProvidersInput(''), ['coderabbit'])
  assert.throws(() => parseReviewerProvidersInput(['coderabbit', 'none']), /cannot be combined/)

  assert.equal(getReviewerTriggerCommand('gemini'), '/gemini review')
  assert.equal(getReviewerTriggerCommand('none'), '')
  assert.equal(isVerifiedReviewerBotActor(null), false)
  assert.equal(isVerifiedReviewerBotActor({ login: 'coderabbitai[bot]', type: 'Bot' }), true)
  assert.equal(isVerifiedReviewerBotActor({ login: 'coderabbitai[bot]', type: 'User' }), false)
  assert.equal(isVerifiedReviewerBotActor({ login: 'github-actions[bot]', type: 'Bot' }), false)
  assert.equal(
    matchVerifiedReviewerBotProvider({ login: 'cursor', typename: 'Bot' }, ['cursor']),
    'cursor'
  )
  assert.equal(hasReviewerConfigPathInChangedFiles(['src/index.ts', 'greptile.json']), true)
  assert.equal(hasReviewerConfigPathInChangedFiles(['src/index.ts']), false)

  const cleanCursor = evaluateUniversalPrReviewGate({
    providers: ['cursor'],
    headSha: 'abc1234',
    readyAfterIso: '2026-12-31T00:00:00Z',
    checkRuns: [
      { name: 'Cursor Bugbot', appSlug: 'cursor', status: 'completed', conclusion: 'success' }
    ],
    reviews: [
      {
        author: { login: 'cursor[bot]', type: 'Bot' },
        state: 'COMMENTED',
        submittedAt: '2026-12-31T00:01:00Z',
        commitId: 'abc1234'
      }
    ],
    threads: [
      {
        id: 't_res',
        path: 'src/auth.ts',
        line: 42,
        isResolved: true,
        author: { login: 'cursor[bot]', type: 'Bot' },
        body: 'Fixed check'
      }
    ]
  })
  assert.equal(cleanCursor.outcome, 'passed')
  assert.equal(cleanCursor.resolvedFileMemory[0]?.path, 'src/auth.ts')

  const geminiBlocked = evaluateUniversalPrReviewGate({
    providers: ['gemini'],
    readyAfterIso: '2026-12-31T00:00:00Z',
    reviews: [
      {
        author: { login: 'gemini-code-assist[bot]', type: 'Bot' },
        state: 'COMMENTED',
        submittedAt: '2026-12-31T00:02:00Z'
      }
    ],
    threads: [
      {
        id: 't_med',
        path: 'src/ui.tsx',
        line: 10,
        isResolved: false,
        author: { login: 'gemini-code-assist[bot]', type: 'Bot' },
        body: '![medium](https://www.gstatic.com/m.svg) Rename variable.'
      },
      {
        id: 't_high',
        path: 'src/db.ts',
        line: 88,
        isResolved: false,
        author: { login: 'gemini-code-assist[bot]', type: 'Bot' },
        body: '![high](https://www.gstatic.com/h.svg) Missing tenant WHERE clause.'
      }
    ]
  })
  assert.equal(geminiBlocked.outcome, 'changes_requested')
  assert.equal(geminiBlocked.ignoredMinorCount, 1)
  assert.equal(geminiBlocked.blockingFindings[0]?.threadId, 't_high')

  const humanBlocked = evaluateUniversalPrReviewGate({
    providers: ['none'],
    reviews: [
      {
        author: { login: 'maintainer', type: 'User' },
        state: 'CHANGES_REQUESTED',
        submittedAt: '2026-12-31T00:03:00Z'
      }
    ]
  })
  assert.equal(humanBlocked.outcome, 'changes_requested')
  assert.deepEqual(humanBlocked.changesRequestedBy, ['maintainer'])

  const pendingGreptile = evaluateUniversalPrReviewGate({
    providers: ['greptile'],
    readyAfterIso: '2026-12-31T00:05:00Z',
    checkRuns: [{ name: 'Greptile Review', status: 'in_progress', conclusion: null }]
  })
  assert.equal(pendingGreptile.outcome, 'pending')

  const claudeCommentDone = evaluateUniversalPrReviewGate({
    providers: ['claude'],
    readyAfterIso: '2026-12-31T00:00:00Z',
    comments: [
      {
        author: { login: 'claude', typename: 'Bot' },
        createdAt: '2026-12-31T00:04:00Z',
        body: 'Review summary: No issues found.'
      }
    ],
    threads: [
      {
        id: 't_out',
        path: 'src/a.ts',
        isResolved: false,
        isOutdated: true,
        author: { login: 'claude[bot]', type: 'Bot' },
        body: '[P0] outdated'
      },
      {
        id: 't_bot_skip',
        path: 'src/a.ts',
        isResolved: false,
        author: { login: 'codecov[bot]', type: 'Bot' },
        body: 'coverage'
      },
      {
        id: 't_other_prov',
        path: 'src/a.ts',
        isResolved: false,
        author: { login: 'cursor[bot]', type: 'Bot' },
        body: 'bug'
      },
      {
        id: 't_nit',
        path: 'src/a.ts',
        isResolved: false,
        author: { login: 'claude[bot]', type: 'Bot' },
        body: '<!-- meta --> 🧹 Nitpick: style'
      }
    ]
  })
  assert.equal(claudeCommentDone.outcome, 'passed')
  assert.equal(claudeCommentDone.ignoredMinorCount, 1)

  const rerunAndGuards = evaluateUniversalPrReviewGate({
    providers: ['coderabbit'],
    headSha: 'head2',
    checkRuns: [
      {
        name: 'CodeRabbit',
        appSlug: 'github-actions',
        headSha: 'head2',
        status: 'completed',
        conclusion: 'success'
      },
      {
        name: 'CodeRabbit',
        appSlug: 'coderabbitai',
        headSha: 'head1',
        status: 'completed',
        conclusion: 'failure'
      }
    ],
    reviews: [
      {
        author: { login: 'coderabbitai[bot]', type: 'Bot' },
        state: 'PENDING',
        commitId: 'head2',
        submittedAt: null
      }
    ],
    comments: [
      {
        author: { login: 'coderabbitai[bot]', type: 'Bot' },
        createdAt: '2026-12-31T00:05:00Z',
        body: 'Review in progress. Please wait.'
      }
    ]
  })
  assert.equal(rerunAndGuards.outcome, 'pending')

  const rerunPassed = evaluateUniversalPrReviewGate({
    providers: ['coderabbit'],
    headSha: 'head2',
    checkRuns: [
      {
        id: 20,
        name: 'CodeRabbit',
        appSlug: 'coderabbitai',
        headSha: 'head2',
        startedAt: '2026-12-31T00:02:00Z',
        status: 'completed',
        conclusion: 'success'
      },
      {
        id: 10,
        name: 'CodeRabbit',
        appSlug: 'coderabbitai',
        headSha: 'head2',
        startedAt: '2026-12-31T00:01:00Z',
        status: 'completed',
        conclusion: 'failure'
      }
    ]
  })
  assert.equal(rerunPassed.outcome, 'passed')
  assert.equal(
    evaluateUniversalPrReviewGate({
      providers: ['coderabbit'],
      checkRuns: [
        { id: '2', name: 'CodeRabbit', appSlug: 'coderabbitai', status: 'completed', conclusion: 'success' },
        { id: '1', name: 'CodeRabbit', appSlug: 'coderabbitai', status: 'completed', conclusion: 'failure' }
      ]
    }).outcome,
    'passed'
  )
  assert.equal(
    evaluateUniversalPrReviewGate({
      providers: ['coderabbit'],
      checkRuns: [
        { name: 'CodeRabbit', appSlug: 'coderabbitai', status: 'in_progress', conclusion: null },
        { name: 'CodeRabbit', appSlug: 'coderabbitai', status: 'completed', conclusion: 'success' }
      ]
    }).outcome,
    'pending'
  )
  assert.equal(
    evaluateUniversalPrReviewGate({
      providers: ['coderabbit'],
      checkRuns: [
        { name: 'CodeRabbit', appSlug: 'coderabbitai', status: 'completed', conclusion: 'failure' },
        { name: 'CodeRabbit', appSlug: 'coderabbitai', status: 'completed', conclusion: 'success' }
      ]
    }).outcome,
    'changes_requested'
  )

  const bodyMajorBlocked = evaluateUniversalPrReviewGate({
    providers: ['coderabbit'],
    headSha: 'head2',
    reviews: [
      {
        author: { login: 'coderabbitai[bot]', type: 'Bot' },
        state: 'COMMENTED',
        commitId: 'head2',
        submittedAt: '2026-12-31T00:06:00Z',
        body: '🔴 Critical: SQLi outside diff'
      }
    ],
    comments: [
      {
        author: { login: 'maintainer', type: 'User' },
        authorAssociation: 'OWNER',
        createdAt: '2026-12-31T00:05:30Z',
        body: '@coderabbitai review\n<!-- eggy-push-review:head2 -->'
      },
      {
        author: { login: 'coderabbitai[bot]', type: 'Bot' },
        createdAt: '2026-12-31T00:06:00Z',
        body: 'Review summary: 🟠 Major issue outside diff'
      }
    ]
  })
  assert.equal(bodyMajorBlocked.outcome, 'changes_requested')
  assert.equal(bodyMajorBlocked.blockingFindings[0]?.severity, 'critical')
  assert.equal(bodyMajorBlocked.blockingFindings[1]?.threadId, 'comment-body:coderabbit:1')

  // Fail-closed trigger trust (core v0.9.1 parity): third-party NONE bots or missing authorAssociation without isTrustedTrigger===true never count as triggers
  assert.equal(
    evaluateUniversalPrReviewGate({
      providers: ['gemini'],
      headSha: 'head2',
      comments: [
        {
          author: { login: 'random-bot[bot]', type: 'Bot' },
          authorAssociation: 'NONE',
          createdAt: '2026-12-31T00:07:00Z',
          body: '/gemini review\n<!-- eggy-push-review:head2 -->'
        },
        {
          author: { login: 'gemini-code-assist[bot]', type: 'Bot' },
          createdAt: '2026-12-31T00:08:00Z',
          body: 'Review complete: no issues found.'
        }
      ]
    }).outcome,
    'pending'
  )
  assert.equal(
    evaluateUniversalPrReviewGate({
      providers: ['gemini'],
      headSha: 'head2',
      comments: [
        {
          author: { login: 'unknown-actor', type: 'User' },
          createdAt: '2026-12-31T00:07:00Z',
          body: '/gemini review\n<!-- eggy-push-review:head2 -->'
        },
        {
          author: { login: 'gemini-code-assist[bot]', type: 'Bot' },
          createdAt: '2026-12-31T00:08:00Z',
          body: 'Review complete: no issues found.'
        }
      ]
    }).outcome,
    'pending'
  )
  assert.equal(
    evaluateUniversalPrReviewGate({
      providers: ['gemini'],
      headSha: 'head2',
      checkRuns: [
        {
          name: 'Gemini Code Assist',
          appSlug: 'gemini-code-assist',
          headSha: 'head2',
          status: 'completed',
          conclusion: 'success'
        }
      ],
      comments: [
        {
          author: { login: 'maintainer', type: 'User' },
          authorAssociation: 'OWNER',
          createdAt: '2026-12-31T00:01:00Z',
          body: '/gemini review\n<!-- eggy-push-review:head2 -->'
        },
        {
          author: { login: 'gemini-code-assist[bot]', type: 'Bot' },
          createdAt: '2026-12-31T00:02:00Z',
          body: 'Review summary: 🟠 Major issue found'
        },
        {
          author: { login: 'spoof-bot[bot]', type: 'Bot' },
          authorAssociation: 'NONE',
          createdAt: '2026-12-31T00:03:00Z',
          body: '<!-- eggy-push-review:head2 -->'
        }
      ]
    }).outcome,
    'changes_requested'
  )

  const failedCheckAndCrit = evaluateUniversalPrReviewGate({
    providers: ['coderabbit'],
    checkRuns: [{ name: 'CodeRabbit', status: 'completed', conclusion: 'failure' }],
    reviews: [
      { author: { login: 'reviewer1', type: 'User' }, state: 'CHANGES_REQUESTED' },
      { author: { login: 'reviewer1', type: 'User' }, state: 'COMMENTED' }
    ],
    threads: [
      {
        id: 't_crit',
        path: 'src/x.ts',
        isResolved: false,
        author: { login: 'coderabbitai[bot]', type: 'Bot' },
        body: `🔴 Critical <!-- c --> ${'x'.repeat(240)} <!-- unclosed`
      },
      {
        id: 't_human',
        path: 'src/y.ts',
        isResolved: false,
        author: { login: 'alice', type: 'User' },
        body: 'Please guard null'
      }
    ]
  })
  assert.equal(failedCheckAndCrit.outcome, 'changes_requested')
  assert.equal(failedCheckAndCrit.blockingFindings.length, 2)

  assert.equal(classifyReviewerFindingSeverity('coderabbit', '🟡 Minor').blocking, false)
  assert.equal(classifyReviewerFindingSeverity('coderabbit', '🟠 Major').blocking, true)
  assert.equal(
    classifyReviewerFindingSeverity('claude', 'Potential SQL injection here').blocking,
    true
  )
  assert.equal(classifyReviewerFindingSeverity('claude', 'Looks clean overall').blocking, false)
})

test('Multi-reviewer feature presets, governance artifact generators, and preset-token round-trips work across all providers', () => {
  assert.deepEqual(REVIEWER_PROVIDERS, [
    'coderabbit',
    'greptile',
    'cursor',
    'copilot',
    'gemini',
    'claude',
    'none'
  ])
  assert.equal(DEFAULT_COMMIT_AI_MODELS.gemini, 'gemini-3.5-flash-lite')
  assert.equal(DEFAULT_COMMIT_AI_MODELS.geminiFallback, 'gemini-4-hydrogen')
  assert.equal(resolveReviewerGitHubAppSlug('greptile'), 'greptile-apps')
  assert.equal(resolveReviewerGitHubAppSlug('cursor'), 'cursor')
  assert.equal(resolveReviewerGitHubAppSlug('copilot'), 'copilot-pull-request-reviewer')
  assert.equal(resolveReviewerGitHubAppSlug('gemini'), 'gemini-code-assist')
  assert.equal(resolveReviewerGitHubAppSlug('claude'), 'claude')
  assert.equal(resolveReviewerGitHubAppSlug('none'), '')
  assert.equal(resolveReviewerProviderFromInput('gemini-code-assist[bot]'), 'gemini')
  assert.equal(resolveReviewerProviderFromInput('greptile-apps'), 'greptile')
  assert.equal(resolveReviewerProviderFromInput('cursor[bot]'), 'cursor')
  assert.equal(resolveReviewerProviderFromInput('copilot'), 'copilot')
  assert.equal(resolveReviewerProviderFromInput('claude[bot]'), 'claude')
  assert.equal(resolveReviewerProviderFromInput('none'), 'none')
  assert.deepEqual(
    resolveConfiguredActiveReviewers({ provider: 'coderabbit', providers: ['cursor', 'gemini'] }),
    ['cursor', 'gemini']
  )
  assert.throws(
    () =>
      validateReviewerFeatureConfiguration({
        provider: 'coderabbit',
        providers: ['coderabbit', 'none']
      }),
    /cannot be combined/
  )

  assert.match(
    buildGreptileJsonContent({ provider: 'greptile', plan: 'free', reviewDrafts: false }),
    /"triggerOnDrafts": false/
  )
  assert.match(buildCursorBugbotMarkdownContent('acme-repo'), /fail-closed preflight validation/i)
  assert.match(
    buildGeminiConfigYamlContent({ provider: 'gemini', plan: 'free', reviewDrafts: false }),
    /comment_severity_threshold: HIGH/
  )
  assert.match(buildGeminiStyleguideMarkdownContent('acme-repo'), /fail-closed validation/i)
  assert.match(buildCodeInvariantsMarkdown('acme-repo'), /Zero Over-Engineering/)

  const baseCfg = createDefaultUserConfiguration('cli')
  for (const prov of ['coderabbit', 'greptile', 'cursor', 'copilot', 'gemini', 'claude', 'none'] as const) {
    const artifacts = generateAllConfigurationArtifacts({
      ...baseCfg,
      reviewer: { provider: prov, plan: 'free', reviewDrafts: false }
    })
    assert.ok(artifacts.some((f) => f.path === 'AGENTS.md'))
    assert.ok(artifacts.some((f) => f.path === '.github/eggy.json'))
    if (prov === 'greptile') assert.ok(artifacts.some((f) => f.path === 'greptile.json'))
    if (prov === 'cursor') assert.ok(artifacts.some((f) => f.path === '.cursor/BUGBOT.md'))
    if (prov === 'gemini') {
      assert.ok(artifacts.some((f) => f.path === '.gemini/config.yaml'))
      assert.ok(artifacts.some((f) => f.path === '.gemini/styleguide.md'))
    }
    if (prov !== 'none' && prov !== 'coderabbit') {
      const st = createDefaultEggyCreatePresetState()
      st.thirdParties = {
        ...st.thirdParties!,
        coderabbit: false,
        reviewerProvider: prov
      }
      const tok = encodeEggyCreatePresetToken(st)
      assert.equal(decodeEggyCreatePresetToken(tok).thirdParties?.reviewerProvider, prov)
      const regPayload = getRegisteredEggyPresetTokenPayload(tok)
      assert.ok(regPayload)
      assert.equal(encodeEggyCreatePresetToken(decodeEggyCreatePresetToken(regPayload)), tok)
    }
  }

  const multiOut = generateAllConfigurationArtifacts({
    ...baseCfg,
    reviewer: { provider: 'cursor', providers: ['cursor', 'gemini', 'claude'], plan: 'free', reviewDrafts: false }
  })
  assert.ok(multiOut.some((f) => f.path === '.cursor/BUGBOT.md'))
  assert.ok(multiOut.some((f) => f.path === '.gemini/config.yaml'))
  assert.ok(multiOut.some((f) => f.path === 'CLAUDE.md'))

  const huge = createDefaultEggyCreatePresetState()
  huge.governance = {
    ...huge.governance!,
    commitMessage: `feat: ${'a'.repeat(130)}`,
    commitDescription: 'x'.repeat(500),
    mainBranch: `prod-${'m'.repeat(45)}`,
    devBranch: `dev-${'d'.repeat(45)}`,
    releaseBranch: `rel-${'r'.repeat(40)}/v*`,
    hotfixBranch: `hot-${'h'.repeat(40)}/v*`
  }
  huge.customLayers = {
    ...huge.customLayers,
    customProgrammingLanguages: Array.from({ length: 8 }, (_, i) => `Lang${i}_${'L'.repeat(20)}`)
  }
  huge.domainConfig = {
    ...huge.domainConfig,
    additionalSubdomains: Array.from({ length: 8 }, (_, i) => `sub${i}-${'s'.repeat(20)}`)
  }
  assert.throws(() => encodeEggyCreatePresetToken(huge), /exceeds maximum 1023-byte payload/)
})

test('Synced SSoT security helpers enforce secret URL redaction, non-destructive Vercel PATCH, Turnstile/Sec-GPC, and customer brand-neutrality', async () => {
  assert.equal(
    maskIntegrationFieldValue('postgresql://:s3cr3tPass@db.internal:5432/app', true),
    'postgresql://:••••••••@db.internal:5432/app'
  )
  assert.equal(
    maskIntegrationFieldValue('redis://:s3cr3tPass@cache.internal:6379?tls=true&password=extra', true),
    'redis://:••••••••@cache.internal:6379?tls=true&password=••••••••'
  )
  assert.equal(
    maskIntegrationFieldValue('https://api.example.com/v1/connect?sslmode=require&api_key=s3cr3tKey', true),
    'https://api.example.com/••••••••?sslmode=require&api_key=••••••••'
  )
  assert.equal(
    maskIntegrationFieldValue('https://username-token:s3cr3tPass@api.example.com/connect', true),
    'https://••••••••:••••••••@api.example.com/••••••••'
  )
  assert.equal(
    maskIntegrationFieldValue('https://:s3cr3tPass@api.example.com/connect', true),
    'https://:••••••••@api.example.com/••••••••'
  )
  assert.equal(
    maskIntegrationFieldValue('https://tokenonly@api.example.com/connect', true),
    'https://••••••••@api.example.com/••••••••'
  )
  assert.equal(
    maskIntegrationFieldValue('https://api.example.com/connect?api_key=hidden#access_token=frag-cred', true),
    'https://api.example.com/••••••••?api_key=••••••••#••••••••'
  )
  assert.equal(
    maskIntegrationFieldValue('https://api.example.com/connect#access_token=SECRET123456?flag', true),
    'https://api.example.com/••••••••#••••••••'
  )
  assert.equal(
    maskIntegrationFieldValue('https://api.example.com/connect?c2VjcmV0dG9rZW4=#status', true),
    'https://api.example.com/••••••••?••••••••#••••••••'
  )
  assert.equal(
    maskIntegrationFieldValue('https://api.example.com/connect?YWJjZA==&sslmode=require', true),
    'https://api.example.com/••••••••?••••••••&sslmode=require'
  )
  assert.equal(
    maskIntegrationFieldValue('https://api.example.com/connect?#frag', true),
    'https://api.example.com/••••••••?#••••••••'
  )
  assert.equal(
    maskIntegrationFieldValue('postgresql://admin:s3cr3tPass@db.internal:5432/app?bareflag#sect', true),
    'postgresql://admin:••••••••@db.internal:5432/app?bareflag#sect'
  )
  assert.equal(
    maskIntegrationFieldValue('https://api.example.com/connect?abcdef123456&sslmode=require', true),
    'https://api.example.com/••••••••?••••••••&sslmode=require'
  )

  // Non-destructive in-place PATCH on pre-reconcile & HTTP-200 body.failed ENV_CONFLICT
  const preCalls: Array<{ method: string; url: string }> = []
  const inPlace = await upsertVercelEnvVarPrivate({
    apiBase: 'http://127.0.0.1:4322',
    token: 'tok_test',
    projectRef: 'prj_demo',
    key: 'WEBHOOK_SIGNING_SECRET',
    value: 'super-secret-value-1234',
    targets: ['production'],
    reconcileExisting: true,
    fetchFn: (async (input, init) => {
      const method = (init?.method ?? 'GET').toUpperCase()
      preCalls.push({ method, url: String(input) })
      if (method === 'GET') {
        return new Response(
          JSON.stringify({
            envs: [{ id: 'env_exact_1', key: 'WEBHOOK_SIGNING_SECRET', type: 'plain', target: ['production'] }]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      }
      return new Response(JSON.stringify({ id: 'env_exact_1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    }) as typeof fetch
  })
  assert.equal(inPlace.ok, true)
  assert.equal(preCalls.some((c) => c.method === 'DELETE'), false)
  assert.equal(preCalls.some((c) => c.method === 'PATCH'), true)

  let getCount = 0
  const postConflict = await upsertVercelEnvVarPrivate({
    apiBase: 'http://127.0.0.1:4323',
    token: 'tok_test',
    projectRef: 'prj_demo',
    key: 'WEBHOOK_SIGNING_SECRET',
    value: 'super-secret-value-5678',
    targets: ['production'],
    reconcileExisting: true,
    fetchFn: (async (_input, init) => {
      const method = (init?.method ?? 'GET').toUpperCase()
      if (method === 'GET') {
        getCount += 1
        return new Response(
          JSON.stringify({
            envs:
              getCount === 1
                ? []
                : [{ id: 'env_race_1', key: 'WEBHOOK_SIGNING_SECRET', type: 'plain', target: ['production'] }]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      }
      if (method === 'POST') {
        return new Response(
          JSON.stringify({ created: [], failed: [{ error: { code: 'ENV_CONFLICT' } }] }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      }
      return new Response(JSON.stringify({ id: 'env_race_1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    }) as typeof fetch
  })
  assert.equal(postConflict.ok, true)

  // Customer backend/UI brand-neutrality, PSL bare-suffix guard, Turnstile & Planet49/Sec-GPC, bot comment guard
  const monoVercel = buildBackendVercelJsonContent({ ...createDefaultBackendConfiguration(), monorepo: true })
  assert.match(monoVercel, /"api\/index\.ts"/)
  assert.doesNotMatch(monoVercel, /turbo/)
  const vercelWf = buildBackendVercelDeployWorkflowYaml('main', 'dev')
  assert.match(vercelWf, /github-actions\[bot\]/)
  const singleDocker = buildBackendCoolifyDockerfile({ ...createDefaultBackendConfiguration(), monorepo: false })
  assert.doesNotMatch(singleDocker, /COPY packages/)
  assert.match(singleDocker, /\["node", "dist\/main\.js"\]/)

  assert.equal(deriveRegistrableRootDomain('co.uk'), '')
  assert.equal(deriveRegistrableRootDomain('app.acme.co.uk'), 'acme.co.uk')
  assert.match(
    buildDesktopDownloadRouteTsContent({
      repoUrl: 'https://github.com/acme/desktop',
      desktopAppId: 'com.acme.desktop',
      targetOs: 'all',
      stableDownloadUrl: ''
    }),
    /if \(!rawStable\) return GITHUB_RELEASES_LATEST_URL/
  )
  assert.match(
    renderQrCodeSvg('otpauth://totp/Eggy:owner@acme.example?secret=JBSWY3DPEHPK3PXP', {
      pixelSize: 160,
      marginModules: 2
    }),
    /width="160" height="160"/
  )

  const fsCfg = createDefaultUserConfiguration('fullstack')
  const fsFiles = generateAllConfigurationArtifacts(fsCfg)
  const fsEnv = fsFiles.find((f) => f.path === '.env.example')?.content ?? ''
  assert.doesNotMatch(fsEnv, /OIDC_AUDIENCE=/)
  const fsUi = buildFullstackUiBlocksTsx({
    repoName: 'acme-web',
    owner: 'acme',
    mainBranch: 'main',
    devBranch: 'dev',
    projectType: 'fullstack',
    hasShadcn: true,
    hasNextJs: true,
    hasBackend: true,
    auth: fsCfg.auth!,
    email: fsCfg.email!,
    monitoring: fsCfg.monitoring!,
    stack: fsCfg.stack!
  })
  assert.match(fsUi, /landingHref = "\/"/)
  assert.match(fsUi, /Sec-GPC Honored/)

  const tmpDir = mkdtempSync(join(tmpdir(), 'eggy-cli-ssot-15-'))
  const origFetch = globalThis.fetch
  try {
    const bpPath = join(tmpDir, 'integrations-bp.mts')
    writeFileSync(bpPath, buildIntegrationsBlueprintTs(), 'utf8')
    const bpMod = (await import(pathToFileURL(bpPath).href)) as {
      verifyTurnstileChallenge: (
        token: string | null | undefined,
        remoteIp?: string,
        expectedAction?: string,
        env?: NodeJS.ProcessEnv
      ) => Promise<boolean>
      createCookieConsentPreferences: (input?: {
        preferences?: boolean
        analytics?: boolean
        headers?: Record<string, string | undefined> | null
      }) => { preferences: boolean; analytics: boolean }
    }
    const defConsent = bpMod.createCookieConsentPreferences()
    assert.equal(defConsent.preferences, false)
    assert.equal(defConsent.analytics, false)
    assert.equal(
      bpMod.createCookieConsentPreferences({
        preferences: true,
        analytics: true,
        headers: { 'Sec-GPC': '1' }
      }).analytics,
      false
    )

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })) as typeof fetch
    assert.equal(
      await bpMod.verifyTurnstileChallenge('tok_123', undefined, 'login', {
        NODE_ENV: 'production',
        TURNSTILE_SECRET_KEY: 'secret_key_for_unit_test'
      }),
      false
    )

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify([
          { id: 51, user: { type: 'Bot', login: '' }, body: '<!-- eggy-gitops:pr-check -->\nspoof' },
          { id: 52, user: { type: 'Bot', login: 'eggyshbot[bot]' }, body: '<!-- eggy-gitops:pr-check -->\nvalid' }
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )) as typeof fetch
    const gh = createGitopsGitHubClient({ token: 'ghs_test', repository: 'acme/demo' })
    assert.equal((await gh.findCommentWithMarker(1, '<!-- eggy-gitops:pr-check -->'))?.id, 52)

    mkdirSync(join(tmpDir, 'scripts'), { recursive: true })
    const provPath = join(tmpDir, 'scripts', 'provision-backoffice.mjs')
    writeFileSync(
      provPath,
      buildBackofficeProvisionScriptMjs({
        brandName: 'Acme',
        repoName: 'acme-ops',
        backofficeOrigin: 'https://ops.acme.example'
      }),
      'utf8'
    )
    writeFileSync(join(tmpDir, '.env.local'), 'NEXT_PUBLIC_BACKOFFICE_URL=http://localhost:3005\n', 'utf8')
    const prodOut = await execFileAsync(
      process.execPath,
      [provPath, '--production', '--no-vercel', '--no-bootstrap-owner', '--email', 'owner@acme.example', '--json'],
      {
        cwd: tmpDir,
        encoding: 'utf8',
        env: {
          ...process.env,
          BACKOFFICE_OWNER_PASSWORD_HASH: 'scrypt$16384$8$1$salthex$hashhex',
          UPSTASH_REDIS_REST_URL: '',
          UPSTASH_REDIS_REST_TOKEN: ''
        }
      }
    )
    assert.equal((JSON.parse(prodOut.stdout) as { backofficeUrl: string }).backofficeUrl, 'https://ops.acme.example')
  } finally {
    globalThis.fetch = origFetch
    rmSync(tmpDir, { recursive: true, force: true })
  }
})
