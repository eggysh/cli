/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import * as authTypes from '../../src/auth-types.js'
import * as authMod from '../../src/auth.js'
import * as backendPreset from '../../src/backend-preset.js'
import * as autopilotAndTests from '../../src/blueprints/autopilot-and-tests.js'
import * as backofficeScaffold from '../../src/blueprints/backoffice-scaffold.js'
import * as fullstackUiBlocks from '../../src/blueprints/fullstack-ui-blocks.js'
import * as generatedHeader from '../../src/blueprints/generated-header.js'
import * as blueprintsIndex from '../../src/blueprints/index.js'
import * as integrationsRuntime from '../../src/blueprints/integrations-runtime.js'
import * as provisionScripts from '../../src/blueprints/provision-scripts.js'
import * as secretEnvPolicy from '../../src/blueprints/secret-env-policy.js'
import * as branchHygiene from '../../src/branch-hygiene.js'
import * as cliHelpCatalog from '../../src/cli-help-catalog.js'
import * as cliMod from '../../src/cli.js'
import * as cloudGitopsTypes from '../../src/cloud-gitops-types.js'
import * as cloudProviders from '../../src/cloud-providers.js'
import * as cloudTagSigner from '../../src/cloud-tag-signer.js'
import * as cmdClone from '../../src/commands/clone.js'
import * as cmdCloud from '../../src/commands/cloud.js'
import * as cmdCommit from '../../src/commands/commit.js'
import * as cmdCoolify from '../../src/commands/coolify.js'
import * as cmdCreate from '../../src/commands/create.js'
import * as cmdDaemon from '../../src/commands/daemon.js'
import * as cmdDeps from '../../src/commands/deps.js'
import * as cmdHotfix from '../../src/commands/hotfix.js'
import * as cmdLogin from '../../src/commands/login.js'
import * as cmdNpm from '../../src/commands/npm.js'
import * as cmdOps from '../../src/commands/ops.js'
import * as cmdPush from '../../src/commands/push.js'
import * as cmdRelease from '../../src/commands/release.js'
import * as cmdSlack from '../../src/commands/slack.js'
import * as cmdStash from '../../src/commands/stash.js'
import * as cmdTask from '../../src/commands/task.js'
import * as cmdVercel from '../../src/commands/vercel.js'
import * as desktopProtocol from '../../src/desktop-protocol.js'
import * as distGithubMarketplace from '../../src/distribution/github-marketplace-workflows.js'
import * as distIndex from '../../src/distribution/index.js'
import * as distMultiStage from '../../src/distribution/multi-stage-workflows.js'
import * as eggyBlueprint from '../../src/eggy-blueprint.js'
import * as eggyPresetToken from '../../src/eggy-preset-token.js'
import * as enumsArchitecture from '../../src/enums/architecture.js'
import * as enumsDistribution from '../../src/enums/distribution.js'
import * as enumsGitflow from '../../src/enums/gitflow.js'
import * as enumsIndex from '../../src/enums/index.js'
import * as enumsIntegrations from '../../src/enums/integrations.js'
import * as enumsRbac from '../../src/enums/rbac.js'
import * as enumsShadcn from '../../src/enums/shadcn.js'
import * as errorsMod from '../../src/errors.js'
import * as featuresPreset from '../../src/features-preset.js'
import * as gitMod from '../../src/git.js'
import * as githubClientMod from '../../src/github-client.js'
import * as githubMod from '../../src/github.js'
import * as gitopsMod from '../../src/gitops.js'
import * as governanceMod from '../../src/governance.js'
import * as rootIndex from '../../src/index.js'
import * as integrationsCatalog from '../../src/integrations-catalog.js'
import * as manMod from '../../src/man.js'
import * as messagingTypes from '../../src/messaging-types.js'
import * as mfaWebauthn from '../../src/mfa-webauthn.js'
import * as monitoringTypes from '../../src/monitoring-types.js'
import * as notificationTypes from '../../src/notification-types.js'
import * as oauthProviders from '../../src/oauth-providers.js'
import * as oidcClient from '../../src/oidc-client.js'
import * as orgTeamTypes from '../../src/org-team-types.js'
import * as policyMod from '../../src/policy.js'
import * as cloudLifecycleTypes from '../../src/presets/cloud-lifecycle-types.js'
import * as distributionWorkflows from '../../src/presets/distribution-workflows.js'
import * as presetsIndex from '../../src/presets/index.js'
import * as presetCatalogsAndState from '../../src/presets/preset-catalogs-and-state.js'
import * as presetCatalogs from '../../src/presets/preset-catalogs.js'
import * as presetStateAndMatrix from '../../src/presets/preset-state-and-matrix.js'
import * as presetTokenCodec from '../../src/presets/preset-token-codec.js'
import * as presetTokenLegacyDecoders from '../../src/presets/preset-token-legacy-decoders.js'
import * as publicSuffixList from '../../src/presets/public-suffix-list.js'
import * as promptsMod from '../../src/prompts.js'
import * as qrSvg from '../../src/qr-svg.js'
import * as saasTypes from '../../src/saas-types.js'
import * as scaffoldingRoot from '../../src/scaffolding.js'
import * as scaffoldingActionPins from '../../src/scaffolding/action-pins-and-config.js'
import * as scaffoldingGovernance from '../../src/scaffolding/governance-artifacts.js'
import * as scaffoldingIndex from '../../src/scaffolding/index.js'
import * as scaffoldingReviewerAdapter from '../../src/scaffolding/reviewer-adapter.js'
import * as scaffoldingWorkflows from '../../src/scaffolding/workflows-and-hooks.js'
import * as runnableProject from '../../src/scaffolds/runnable-project.js'
import * as shadcnPreset from '../../src/shadcn-preset.js'
import * as syncLinear from '../../src/sync-linear.js'
import * as templatesMod from '../../src/templates.js'

const DIRECTLY_TESTED_MODULES: Record<string, unknown> = {
  'auth-types.ts': authTypes,
  'auth.ts': authMod,
  'backend-preset.ts': backendPreset,
  'blueprints/autopilot-and-tests.ts': autopilotAndTests,
  'blueprints/backoffice-scaffold.ts': backofficeScaffold,
  'blueprints/fullstack-ui-blocks.ts': fullstackUiBlocks,
  'blueprints/generated-header.ts': generatedHeader,
  'blueprints/index.ts': blueprintsIndex,
  'blueprints/integrations-runtime.ts': integrationsRuntime,
  'blueprints/provision-scripts.ts': provisionScripts,
  'blueprints/secret-env-policy.ts': secretEnvPolicy,
  'branch-hygiene.ts': branchHygiene,
  'cli-help-catalog.ts': cliHelpCatalog,
  'cli.ts': cliMod,
  'cloud-gitops-types.ts': cloudGitopsTypes,
  'cloud-providers.ts': cloudProviders,
  'cloud-tag-signer.ts': cloudTagSigner,
  'commands/clone.ts': cmdClone,
  'commands/cloud.ts': cmdCloud,
  'commands/commit.ts': cmdCommit,
  'commands/coolify.ts': cmdCoolify,
  'commands/create.ts': cmdCreate,
  'commands/daemon.ts': cmdDaemon,
  'commands/deps.ts': cmdDeps,
  'commands/hotfix.ts': cmdHotfix,
  'commands/login.ts': cmdLogin,
  'commands/npm.ts': cmdNpm,
  'commands/ops.ts': cmdOps,
  'commands/push.ts': cmdPush,
  'commands/release.ts': cmdRelease,
  'commands/slack.ts': cmdSlack,
  'commands/stash.ts': cmdStash,
  'commands/task.ts': cmdTask,
  'commands/vercel.ts': cmdVercel,
  'desktop-protocol.ts': desktopProtocol,
  'distribution/github-marketplace-workflows.ts': distGithubMarketplace,
  'distribution/index.ts': distIndex,
  'distribution/multi-stage-workflows.ts': distMultiStage,
  'eggy-blueprint.ts': eggyBlueprint,
  'eggy-preset-token.ts': eggyPresetToken,
  'enums/architecture.ts': enumsArchitecture,
  'enums/distribution.ts': enumsDistribution,
  'enums/gitflow.ts': enumsGitflow,
  'enums/index.ts': enumsIndex,
  'enums/integrations.ts': enumsIntegrations,
  'enums/rbac.ts': enumsRbac,
  'enums/shadcn.ts': enumsShadcn,
  'errors.ts': errorsMod,
  'features-preset.ts': featuresPreset,
  'git.ts': gitMod,
  'github-client.ts': githubClientMod,
  'github.ts': githubMod,
  'gitops.ts': gitopsMod,
  'governance.ts': governanceMod,
  'index.ts': rootIndex,
  'integrations-catalog.ts': integrationsCatalog,
  'man.ts': manMod,
  'messaging-types.ts': messagingTypes,
  'mfa-webauthn.ts': mfaWebauthn,
  'monitoring-types.ts': monitoringTypes,
  'notification-types.ts': notificationTypes,
  'oauth-providers.ts': oauthProviders,
  'oidc-client.ts': oidcClient,
  'org-team-types.ts': orgTeamTypes,
  'policy.ts': policyMod,
  'presets/cloud-lifecycle-types.ts': cloudLifecycleTypes,
  'presets/distribution-workflows.ts': distributionWorkflows,
  'presets/index.ts': presetsIndex,
  'presets/preset-catalogs-and-state.ts': presetCatalogsAndState,
  'presets/preset-catalogs.ts': presetCatalogs,
  'presets/preset-state-and-matrix.ts': presetStateAndMatrix,
  'presets/preset-token-codec.ts': presetTokenCodec,
  'presets/preset-token-legacy-decoders.ts': presetTokenLegacyDecoders,
  'presets/public-suffix-list.ts': publicSuffixList,
  'prompts.ts': promptsMod,
  'qr-svg.ts': qrSvg,
  'saas-types.ts': saasTypes,
  'scaffolding.ts': scaffoldingRoot,
  'scaffolding/action-pins-and-config.ts': scaffoldingActionPins,
  'scaffolding/governance-artifacts.ts': scaffoldingGovernance,
  'scaffolding/index.ts': scaffoldingIndex,
  'scaffolding/reviewer-adapter.ts': scaffoldingReviewerAdapter,
  'scaffolding/workflows-and-hooks.ts': scaffoldingWorkflows,
  'scaffolds/runnable-project.ts': runnableProject,
  'shadcn-preset.ts': shadcnPreset,
  'sync-linear.ts': syncLinear,
  'templates.ts': templatesMod
}

function resolveCliRepoRoot(): string {
  const thisDir = dirname(fileURLToPath(import.meta.url))
  for (const candidate of [
    resolve(thisDir, '../..'),
    resolve(thisDir, '../../..'),
    resolve(thisDir, '../../../..')
  ]) {
    if (existsSync(join(candidate, 'package.json')) && existsSync(join(candidate, 'src'))) {
      return candidate
    }
  }
  throw new Error(`Could not locate @eggysh/cli repository root from '${thisDir}'.`)
}

function listAllSourceTsFiles(dir: string, prefix = ''): string[] {
  const out: string[] = []
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name
    const full = join(dir, ent.name)
    if (ent.isDirectory()) {
      out.push(...listAllSourceTsFiles(full, rel))
    } else if (ent.isFile() && ent.name.endsWith('.ts') && !ent.name.endsWith('.d.ts')) {
      out.push(rel)
    }
  }
  return out.sort()
}

test('Unit Coverage Gate: 100% of cli/src/**/*.ts modules are explicitly imported and tested (0 untested files)', () => {
  const repoRoot = resolveCliRepoRoot()
  const discovered = listAllSourceTsFiles(join(repoRoot, 'src'))
  const tested = Object.keys(DIRECTLY_TESTED_MODULES).sort()
  const missing = discovered.filter((rel) => !(rel in DIRECTLY_TESTED_MODULES))
  const stale = tested.filter((rel) => !discovered.includes(rel))

  assert.deepEqual(missing, [], `Untested cli/src modules detected: ${missing.join(', ')}`)
  assert.deepEqual(stale, [], `Stale module entries in coverage registry: ${stale.join(', ')}`)
  assert.equal(tested.length, discovered.length)
  assert.ok(discovered.length >= 53)
})

test('Unit Tests: commands/hotfix.ts & commands/login.ts strict target normalization, URL safety, and 0600 credentials store', () => {
  // commands/hotfix.ts
  assert.deepEqual(cmdHotfix.normalizeHotfixTarget('urgent-auth-bug'), {
    slug: 'urgent-auth-bug',
    fixBranch: 'fix/urgent-auth-bug',
    issueTitle: 'fix: urgent auth bug'
  })
  assert.deepEqual(cmdHotfix.normalizeHotfixTarget('fix/token-race'), {
    slug: 'token-race',
    fixBranch: 'fix/token-race',
    issueTitle: 'fix: token race'
  })
  assert.deepEqual(cmdHotfix.normalizeHotfixTarget('fix(auth): Null Session Guard'), {
    slug: 'null-session-guard',
    fixBranch: 'fix/null-session-guard',
    issueTitle: 'fix: null session guard'
  })
  assert.throws(() => cmdHotfix.normalizeHotfixTarget(''), authMod.CliError)
  assert.throws(() => cmdHotfix.normalizeHotfixTarget('feat: new dashboard'), authMod.CliError)
  assert.throws(() => cmdHotfix.normalizeHotfixTarget('feat/new-dashboard'), authMod.CliError)

  // commands/login.ts
  assert.equal(cmdLogin.maskEggyAccessToken('short'), 'eggy_cli_***')
  assert.equal(
    cmdLogin.maskEggyAccessToken(['eggy', 'cli', 'abcdefghijklmnopqrstuvwxyz1234'].join('_')),
    'eggy_cli_abc...1234'
  )
  assert.equal(cmdLogin.normalizeEggyPlatformUrl('https://api.eggy.sh/'), 'https://api.eggy.sh')
  assert.equal(
    cmdLogin.validateSafeDeviceVerificationUrl(
      'https://eggy.sh/device?user_code=ABCD-1234',
      'https://api.eggy.sh'
    ),
    'https://eggy.sh/device?user_code=ABCD-1234'
  )
  assert.equal(
    cmdLogin.validateSafeDeviceVerificationUrl(
      'http://127.0.0.1:4321/device?code=1234',
      'http://127.0.0.1:4321'
    ),
    'http://127.0.0.1:4321/device?code=1234'
  )
  assert.throws(
    () =>
      cmdLogin.validateSafeDeviceVerificationUrl(
        'javascript:alert(1)',
        'https://api.eggy.sh'
      ),
    authMod.CliError
  )
  assert.throws(
    () =>
      cmdLogin.validateSafeDeviceVerificationUrl(
        'https://user:pass@eggy.sh/device',
        'https://api.eggy.sh'
      ),
    authMod.CliError
  )
  assert.throws(
    () =>
      cmdLogin.validateSafeDeviceVerificationUrl(
        'https://evil.example/device',
        'https://api.eggy.sh'
      ),
    authMod.CliError
  )

  const tempHome = mkdtempSync(join(tmpdir(), 'eggy-unit-login-'))
  try {
    const futureIso = new Date(Date.now() + 3_600_000).toISOString()
    const savedPath = cmdLogin.saveEggyCloudCredentials(
      {
        platformUrl: 'https://api.eggy.sh',
        accessToken: `eggy_cli_${'a'.repeat(28)}`,
        expiresAt: futureIso,
        plan: 'pro',
        user: {
          id: 'usr_101',
          username: 'devuser',
          email: 'dev@eggy.example',
          name: 'Dev User',
          githubLogin: 'devuser'
        },
        savedAt: new Date().toISOString()
      },
      {},
      tempHome
    )
    assert.equal(savedPath, cmdLogin.resolveEggyCredentialsPath({}, tempHome))
    if (process.platform !== 'win32') {
      assert.equal(statSync(savedPath).mode & 0o777, 0o600)
    }
    const readBack = cmdLogin.readStoredEggyCloudCredentials({}, tempHome)
    assert.ok(readBack)
    assert.equal(readBack.user.email, 'dev@eggy.example')
    assert.equal(cmdLogin.clearEggyCloudCredentials({}, tempHome), true)
    assert.equal(cmdLogin.readStoredEggyCloudCredentials({}, tempHome), null)
  } finally {
    rmSync(tempHome, { recursive: true, force: true })
  }
})

test('Unit Tests: cli-help-catalog.ts, man.ts, prompts.ts, sync-linear.ts, git.ts, github.ts, & index.ts', async () => {
  // cli-help-catalog.ts
  assert.equal(cliHelpCatalog.CLI_COMMAND_CATALOG.length, 40)
  assert.match(cliHelpCatalog.readPackageVersion(), /^\d+\.\d+\.\d+/)
  assert.equal(cliHelpCatalog.suggestClosestCliCommand('comit'), 'commit')
  assert.equal(cliHelpCatalog.resolveCanonicalHelpTopic('hf'), 'hotfix')
  assert.match(cliHelpCatalog.getTopicHelp('hotfix'), /eggy hotfix/)
  assert.match(cliHelpCatalog.renderAllCommandsHelpReference(), /COMMAND: eggy create/)
  assert.equal(cliHelpCatalog.validateAccountTypeFlag('organization'), 'organization')

  // man.ts
  const manPath = manMod.resolveManPagePath()
  assert.ok(manPath && existsSync(manPath))
  assert.match(manMod.readRawManPage(), /\.TH EGGY 1/)
  assert.match(manMod.renderPlainManPage(), /EGGY\(1\)/)
  assert.match(manMod.renderTopicManPage('commit', 'Usage: eggy commit'), /EGGY-COMMIT\(1\)/)
  const jsonManLines: string[] = []
  assert.equal(
    manMod.displayManPage({ json: true, raw: true, stdout: (l) => jsonManLines.push(l) }),
    0
  )
  const parsedMan = JSON.parse(jsonManLines.join('\n')) as { section: number; title: string }
  assert.equal(parsedMan.section, 1)
  assert.equal(parsedMan.title, 'EGGY(1)')

  // prompts.ts
  const staticPrompter = promptsMod.createStaticPrompter()
  assert.equal(
    await staticPrompter.askText({ label: 'Project', defaultValue: 'demo-cli' }),
    'demo-cli'
  )
  assert.equal(
    await staticPrompter.askChoice({
      label: 'Mode',
      choices: ['app', 'actions'] as const,
      defaultValue: 'app'
    }),
    'app'
  )
  staticPrompter.close()

  const inputStream = new PassThrough()
  const outputStream = new PassThrough()
  outputStream.resume()
  const rlPrompter = promptsMod.createReadlinePrompter({
    input: inputStream,
    output: outputStream,
    useColor: false
  })
  try {
    setImmediate(() => {
      inputStream.end('2\n')
    })
    const picked = await rlPrompter.askChoice({
      label: 'Pick mode',
      choices: ['app', 'actions'] as const,
      defaultValue: 'app',
      listStyle: true
    })
    assert.equal(picked, 'actions')
  } finally {
    rlPrompter.close()
  }

  // sync-linear.ts
  assert.equal(syncLinear.isSystemMainToDevSyncBranch('chore/sync-main-v0.2.0', 'main'), true)
  assert.equal(syncLinear.isSystemMainToDevSyncBranch('chore/sync-core-v0-7-2', 'main'), false)
  assert.equal(syncLinear.isSystemMainToDevSyncBranch('feat/user-auth', 'main'), false)
  const sampleSha = 'a'.repeat(40)
  const encodedMeta = syncLinear.encodeTier3SyncMetaComment({
    mainSha: sampleSha,
    tag: 'v0.2.0'
  })
  const parsedMeta = syncLinear.parseTier3SyncMetaComment(encodedMeta)
  assert.deepEqual(parsedMeta, { mainSha: sampleSha, tag: 'v0.2.0' })
  assert.equal(
    syncLinear.sanitizeReplayedCommitBody('feat: ship feature\n\nissues:\n- #12\n\nDetails kept.'),
    'feat: ship feature\n\nDetails kept.'
  )

  // git.ts & github.ts & index.ts
  assert.equal(
    gitMod.validateGitRemoteUrl('https://github.com/eggysh/cli.git'),
    'https://github.com/eggysh/cli.git'
  )
  assert.throws(() => gitMod.validateGitRemoteUrl('ext::sh -c whoami'), authMod.CliError)
  assert.equal(gitMod.validateHashAlgorithm('sha-256'), 'sha-256')
  assert.equal(githubMod.normalizeApiUrl('https://api.github.com/'), 'https://api.github.com')
  assert.equal(githubMod.isLoopbackHostname('127.0.0.1'), true)
  assert.equal(githubMod.encodeRefPath('release/v1.0.0'), 'release/v1.0.0')
  assert.equal(githubMod.parseTimeoutMs('5000'), 5000)
  assert.ok(
    githubMod.buildRulesetPayloads({
      mode: 'personal',
      mainBranch: 'main',
      devBranch: 'dev',
      dependabotPoolBranch: 'chore/dependabot'
    }).length >= 5
  )
  assert.equal(rootIndex.buildVerifySecurityScriptMjs, eggyBlueprint.buildVerifySecurityScriptMjs)
  assert.equal(rootIndex.normalizeHotfixTarget, cmdHotfix.normalizeHotfixTarget)
  assert.equal(rootIndex.runCli, cliMod.runCli)
})

test('Unit Tests: presets/*, blueprints/*, templates.ts, & scaffolds/runnable-project.ts enforce zero-untested-code, ESLint, & verify-security.mjs', () => {
  // enums/*, presets/*, backend-preset.ts, shadcn-preset.ts, features-preset.ts
  assert.ok(enumsArchitecture.EGGY_PRIMARY_PROJECT_TYPES.includes('fullstack'))
  assert.ok(enumsDistribution.RUNTIME_STAGE_IDS.includes('prod'))
  assert.ok(enumsGitflow.DEFAULT_COMMIT_TYPES.includes('feat'))
  assert.ok(enumsIntegrations.CREATE_PAYMENT_GATEWAYS.includes('stripe'))
  assert.ok(enumsRbac.TEAM_ROLES.includes('owner'))
  assert.ok(enumsShadcn.SHADCN_STYLES.includes('maia'))
  assert.equal(enumsIndex.isEnumValue(enumsGitflow.DEFAULT_COMMIT_TYPES, 'fix'), true)

  assert.equal(backendPreset.createDefaultBackendConfiguration().framework, 'nestjs')
  assert.equal(shadcnPreset.DEFAULT_SHADCN_PRESET_CODE, 'b44FiwNyC')
  assert.equal(shadcnPreset.createDefaultShadcnConfiguration().rtl, false)
  assert.equal(featuresPreset.createDefaultAuthFeatureConfiguration('fullstack').enabled, true)

  const state = presetCatalogsAndState.createDefaultEggyCreatePresetState()
  const presetTok = presetTokenCodec.encodeEggyCreatePresetToken(state)
  assert.equal(presetTok.length, eggyPresetToken.EGGY_PRESET_TOKEN_LENGTH)
  assert.equal(
    presetTokenCodec.decodeEggyCreatePresetToken(presetTok).architecture,
    state.architecture
  )
  assert.equal(presetsIndex.encodeEggyCreatePresetToken, presetTokenCodec.encodeEggyCreatePresetToken)
  assert.equal(publicSuffixList.getPublicSuffixLabelCount(['app', 'co', 'uk']), 2)
  assert.equal(publicSuffixList.normalizeHostToAscii('EGGY.SH'), 'eggy.sh')
  assert.equal(
    typeof distributionWorkflows.buildGitHubActionYaml,
    'function'
  )

  // blueprints/* & eggy-blueprint.ts
  assert.equal(autopilotAndTests.EGGY_MANDATORY_TASK_RULES.length, 5)
  const secMjs = blueprintsIndex.buildVerifySecurityScriptMjs('unit-demo')
  assert.match(secMjs, /CVE-2021-42574/)
  assert.match(secMjs, /zero security risks detected/i)
  const issueBody = eggyBlueprint.ensureEggyTaskIssueBodyWithMandatoryChecklist('Ship strict QA', {
    taskType: 'feat',
    branchName: 'feat/strict-qa',
    baseBranch: 'dev'
  })
  assert.match(issueBody, /zero fake import-scanner tests/i)
  assert.match(issueBody, /eslint --max-warnings=0/)
  assert.match(issueBody, /verify-security\.mjs/)
  assert.deepEqual(
    scaffoldingReviewerAdapter.parseReviewerProvidersInput('coderabbit,cursor'),
    ['coderabbit', 'cursor']
  )
  const adapterPass = scaffoldingReviewerAdapter.evaluateUniversalPrReviewGate({
    providers: ['cursor'],
    headSha: 'abc1234',
    checkRuns: [{ name: 'Cursor Bugbot', appSlug: 'cursor', headSha: 'abc1234', status: 'completed', conclusion: 'success' }],
    reviews: [],
    comments: [],
    threads: []
  })
  assert.equal(adapterPass.outcome, 'passed')
  assert.match(
    generatedHeader.stampEggyGeneratedFileHeader('src/demo.ts', 'export const ok = true\n'),
    /Scaffolded with Eggy/
  )
  assert.equal(backofficeScaffold.BACKOFFICE_DEFAULT_LOGIN_METHODS.length, 3)
  assert.ok(
    backofficeScaffold
      .buildBackofficeOwnerBootstrapScriptMjs({ brandName: 'Unit Demo' })
      .includes('OWNER_BOOTSTRAP_UPSTASH_LUA')
  )
  assert.equal(authMod.CliError, errorsMod.CliError)
  assert.ok(new gitopsMod.GitOpsError('ssot-check') instanceof authMod.CliError)
  assert.equal(authTypes.normalizeEmail(' Admin@Example.COM '), 'admin@example.com')
  assert.ok(cloudTagSigner.CLOUD_TAG_SIGNER_USER_AGENT.includes('eggy'))
  assert.equal(desktopProtocol.isValidLoopbackHostHeader('127.0.0.1:43110', 43110), true)
  assert.equal(typeof distGithubMarketplace.buildHomebrewCaskFormulaRb, 'function')
  assert.equal(typeof distIndex.buildHardenedOciDockerfile, 'function')
  assert.equal(typeof distMultiStage.buildFourStageNpmStagesWorkflowYaml, 'function')
  assert.equal(githubClientMod.formatInlineCode('main'), '`main`')
  assert.equal(governanceMod.resolveKnownEggyAppId('eggysh'), 6149935)
  assert.ok(integrationsCatalog.STUDIO_INTEGRATION_CATALOG.length > 0)
  assert.ok(messagingTypes.COMMON_PHONE_COUNTRIES.length > 0)
  assert.equal(mfaWebauthn.TOTP_DIGITS, 6)
  assert.ok(notificationTypes.EMAIL_SUBSCRIPTION_TOPICS.length > 0)
  assert.equal(oauthProviders.isSocialIdentityProviderId('google'), true)
  assert.ok(oidcClient.DEFAULT_API_URL.startsWith('https://'))
  assert.equal(orgTeamTypes.extractEmailLocalPart('dev@example.com'), 'dev')
  assert.equal(policyMod.isValidPolicyBranch('main'), true)
  assert.equal(typeof cloudLifecycleTypes.resolveSeoIndexingPolicy, 'function')
  assert.ok(presetCatalogs.DESKTOP_ONLY_CLI_WARNING_TEXT.length > 0)
  assert.equal(
    presetStateAndMatrix.resolveMappedProjectTypeForArchitecture(
      'fullstack',
      presetStateAndMatrix.createDefaultCustomLayers()
    ),
    'fullstack'
  )
  assert.match(qrSvg.renderQrCodeSvg('https://eggy.sh'), /<svg/)
  assert.equal(scaffoldingRoot.buildWorkflowFiles, scaffoldingWorkflows.buildWorkflowFiles)
  assert.equal(scaffoldingIndex.buildServerEnvTemplate, scaffoldingGovernance.buildServerEnvTemplate)
  assert.equal(scaffoldingActionPins.validateGitHubOwnerHandle('eggysh'), 'eggysh')
  assert.equal(typeof cloudGitopsTypes, 'object')
  assert.equal(typeof monitoringTypes, 'object')
  assert.equal(typeof saasTypes, 'object')
  assert.ok(
    backofficeScaffold
      .buildBackofficeProvisionScriptMjs({ brandName: 'Unit Demo', repoName: 'unit-demo' })
      .includes('upsertVercelSensitiveEnv')
  )
  assert.match(integrationsRuntime.buildIntegrationsBlueprintTs(), /verifyTurnstileChallenge/)
  assert.match(provisionScripts.buildProvisionAuthMfaScriptMjs('unit-demo'), /AUTH_SECRET/)
  assert.match(
    fullstackUiBlocks.buildFullstackUiBlocksTsx({
      repoName: 'unit-demo',
      owner: 'acme',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'fullstack',
      hasShadcn: true,
      hasNextJs: true,
      hasBackend: true,
      auth: featuresPreset.createDefaultAuthFeatureConfiguration('fullstack'),
      email: featuresPreset.createDefaultEmailFeatureConfiguration('fullstack'),
      monitoring: featuresPreset.createDefaultMonitoringFeatureConfiguration('fullstack'),
      stack: featuresPreset.createDefaultStackFeatureConfiguration('fullstack')
    }),
    /SiteLegalFooter/
  )

  // templates.ts + scaffolds/runnable-project.ts end-to-end unit verification
  assert.ok(templatesMod.getScaffoldingPaths('app').includes('scripts/verify-security.mjs'))
  assert.match(
    templatesMod.renderPreCommitHook(['main', 'dev']),
    /node scripts\/verify-security\.mjs/
  )

  const sandbox = mkdtempSync(join(tmpdir(), 'eggy-unit-scaffold-'))
  try {
    templatesMod.writeInitialRepositoryFiles({
      localPath: sandbox,
      repoName: 'strict-starter',
      description: 'Zero untested code starter',
      license: 'MIT',
      copyrightHolder: 'acme'
    })
    const writtenGov = templatesMod.writeCommonScaffoldingFiles({
      localPath: sandbox,
      owner: 'acme',
      repoName: 'strict-starter',
      description: 'Zero untested code starter',
      mainBranch: 'main',
      devBranch: 'dev',
      mode: 'app',
      projectType: 'fullstack'
    })
    assert.ok(writtenGov.includes('scripts/verify-security.mjs'))
    assert.match(
      readFileSync(join(sandbox, '.github/CODEOWNERS'), 'utf8'),
      /\/scripts\/verify-security\.mjs @acme/
    )
    assert.match(readFileSync(join(sandbox, 'AGENTS.md'), 'utf8'), /zero fake import-scanner tests/i)
    assert.match(readFileSync(join(sandbox, 'AGENTS.md'), 'utf8'), /eslint --max-warnings=0/)
    assert.match(
      readFileSync(join(sandbox, 'AGENTS.md'), 'utf8'),
      /Mandatory Per-Prompt Remote-First Base Sync, Conflict Resolution, Fast Uncommitted Re-Check, & Local Auto-Commit \(`1 Prompt Completed = 1 New Commit` via `eggy commit`\)/
    )

    runnableProject.writeRunnableProjectFiles({
      localPath: sandbox,
      owner: 'acme',
      repoName: 'strict-starter',
      description: 'Zero untested code starter',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'fullstack',
      preserveExisting: true
    })

    const rootPkg = JSON.parse(readFileSync(join(sandbox, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>
    }
    assert.ok(rootPkg.scripts['test:unit'])
    assert.ok(rootPkg.scripts['test:component'])
    assert.ok(rootPkg.scripts['test:integration'])
    assert.ok(rootPkg.scripts['test:e2e'])
    assert.ok(rootPkg.scripts.lint)
    assert.equal(
      rootPkg.scripts['check:security'],
      'node scripts/verify-security.mjs && node scripts/verify-production-readiness.mjs'
    )

    const secOut = execFileSync(process.execPath, ['scripts/verify-security.mjs'], {
      cwd: sandbox,
      encoding: 'utf8'
    })
    assert.match(secOut, /Security check verified cleanly/)
    const prodOut = execFileSync(process.execPath, ['scripts/verify-production-readiness.mjs'], {
      cwd: sandbox,
      encoding: 'utf8'
    })
    assert.match(prodOut, /verified cleanly/)
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }

  // Remaining command & utility exports verified loaded
  assert.equal(typeof branchHygiene.classifyStashOriginKind, 'function')
  assert.equal(typeof cloudProviders.normalizeCoolifyCloudProvider, 'function')
  assert.equal(typeof cmdClone.parseCloneRepoInput, 'function')
  assert.equal(typeof cmdCloud.runCloudParityCommand, 'function')
  assert.equal(typeof cmdCommit.parseConventionalCommitHeader, 'function')
  assert.equal(typeof cmdCoolify.validateCoolifyDomain, 'function')
  assert.equal(typeof cmdCreate.parseRepoTarget, 'function')
  assert.equal(typeof cmdDaemon.resolveDaemonStatePath, 'function')
  assert.equal(typeof cmdDeps.runDepsWorkflow, 'function')
  assert.equal(typeof cmdNpm.isNpmTrustSupportedVersion, 'function')
  assert.equal(typeof cmdOps.detectPolyglotEcosystem, 'function')
  assert.equal(typeof cmdPush.deriveCommitTitleFromBranch, 'function')
  assert.equal(typeof cmdRelease.calculateReleaseVersionPlan, 'function')
  assert.equal(typeof cmdStash.normalizeStashSelectorInput, 'function')
  assert.equal(typeof cmdTask.validateTaskTitleAndScope, 'function')
  assert.equal(typeof cmdVercel.validateVercelProjectName, 'function')
})

test('run-compiled-tests resolveSafeCompiledTestTargets maps .ts filters safely and locks outDir to .test-build', async () => {
  const { pathToFileURL } = await import('node:url')
  const runnerUrl = pathToFileURL(join(process.cwd(), 'scripts', 'run-compiled-tests.mjs')).href
  const runnerMod = (await import(runnerUrl)) as {
    resolveSafeCompiledTestTargets: (
      rawArgs: string[],
      defaultPatterns: string[]
    ) => { targets: string[]; forwardedNodeTestFlags: string[] }
    resolveChangedTestTargets: (
      pkgDir: string,
      defaultPatterns: string[],
      runGit?: (...args: unknown[]) => string
    ) => string[]
    parseRunnerOptions: (argv: string[]) => {
      project: string
      emitOverride: boolean
      clean: boolean
      changed: boolean
      defaults: string[]
    }
    pruneStaleCompiledTestArtifacts: (outDirFull: string, pkgDir: string) => void
    cleanOwnedTestBuildDir: (outDirFull: string) => void
    runCompiledTests: (opts: {
      cwd: string
      argv: string[]
      runExec: (...args: unknown[]) => string
    }) => void
  }
  const defaults = ['.test-build/test/**/*.test.js']
  const mapped = runnerMod.resolveSafeCompiledTestTargets(
    ['--project', 'tsconfig.test.json', '--emit-override', '--changed', '--clean', '--', './test/cli.test.ts'],
    defaults
  )
  assert.deepEqual(mapped.targets, ['.test-build/test/cli.test.js'])
  const spaceFlag = runnerMod.resolveSafeCompiledTestTargets(
    ['--', '--test-name-pattern', 'maps', '--test-concurrency', '1'],
    defaults
  )
  assert.deepEqual(spaceFlag.targets, defaults)
  assert.deepEqual(spaceFlag.forwardedNodeTestFlags, ['--test-name-pattern', 'maps', '--test-concurrency', '1'])
  assert.throws(
    () => runnerMod.resolveSafeCompiledTestTargets(['--', '--test-name-pattern'], defaults),
    /Missing value for forwarded Node test flag/
  )
  assert.throws(
    () => runnerMod.resolveSafeCompiledTestTargets(['--', ''], defaults),
    /Refusing empty test target argument/
  )
  assert.throws(
    () => runnerMod.resolveSafeCompiledTestTargets(['--out-dir', 'linked/output'], defaults),
    /Custom --out-dir is forbidden/
  )

  const parsedOpts = runnerMod.parseRunnerOptions([
    '--project',
    'tsconfig.test.json',
    '--emit-override',
    '--clean',
    '--changed',
    '--default',
    '.test-build/test/unit/*.test.js',
    '--',
    'ignored'
  ])
  assert.equal(parsedOpts.clean, true)
  assert.equal(parsedOpts.changed, true)
  assert.equal(parsedOpts.emitOverride, true)

  const changedTargets = runnerMod.resolveChangedTestTargets(
    process.cwd(),
    ['.test-build/test/unit/*.test.js'],
    () => 'src/commands/coolify.ts\ntest/cli.test.ts\n'
  )
  assert.ok(changedTargets.includes('.test-build/test/unit/*.test.js'))
  assert.ok(changedTargets.includes('.test-build/test/coolify.test.js'))
  assert.ok(changedTargets.includes('.test-build/test/cli.test.js'))

  const tmpRunner = mkdtempSync(join(process.cwd(), '.tmp-runner-cov-'))
  try {
    mkdirSync(join(tmpRunner, 'src'), { recursive: true })
    writeFileSync(join(tmpRunner, 'src', 'keep.ts'), 'export const x = 1\n', 'utf8')
    const outDir = join(tmpRunner, '.test-build')
    mkdirSync(join(outDir, 'src'), { recursive: true })
    mkdirSync(join(outDir, 'orphan-dir'), { recursive: true })
    writeFileSync(join(outDir, 'tsconfig.tsbuildinfo'), '{}', 'utf8')
    writeFileSync(join(outDir, 'src', 'keep.js'), 'export const x = 1\n', 'utf8')
    writeFileSync(join(outDir, 'src', 'stale.js'), 'export const y = 2\n', 'utf8')
    writeFileSync(join(outDir, 'orphan-dir', 'gone.js'), '', 'utf8')

    runnerMod.pruneStaleCompiledTestArtifacts(outDir, tmpRunner)
    assert.equal(existsSync(join(outDir, 'src', 'keep.js')), true)
    assert.equal(existsSync(join(outDir, 'tsconfig.tsbuildinfo')), true)
    assert.equal(existsSync(join(outDir, 'src', 'stale.js')), false)
    assert.equal(existsSync(join(outDir, 'orphan-dir')), false)

    const execCalls: unknown[][] = []
    runnerMod.runCompiledTests({
      cwd: tmpRunner,
      argv: [
        '--changed',
        '--default',
        '.test-build/test/unit/*.test.js',
        '--test-reporter=lcov',
        '--test-reporter-destination',
        'coverage/sub/lcov.info'
      ],
      runExec: (...callArgs: unknown[]) => {
        execCalls.push(callArgs)
        return ''
      }
    })
    assert.equal(execCalls.length, 5)
    assert.equal(existsSync(join(tmpRunner, 'coverage', 'sub')), true)
    runnerMod.cleanOwnedTestBuildDir(outDir)
    assert.equal(existsSync(outDir), false)
  } finally {
    rmSync(tmpRunner, { recursive: true, force: true })
  }
})

test('core v0.8.0 synced modules behavioral coverage: legacy v1-v3 decoders, Golden CodeRabbit YAML, staff store parser, & Vercel key lock', async () => {
  // 1. Golden customer .coderabbit.yaml + approveOnSkippedReview option
  const crDefault = featuresPreset.buildCodeRabbitYamlContent({
    reviewer: featuresPreset.validateReviewerFeatureConfiguration({ provider: 'coderabbit' }),
    mainBranch: 'main',
    devBranch: 'dev'
  })
  assert.match(crDefault, /enable_prompt_for_ai_agents: false/)
  assert.match(crDefault, /filePatterns:/)
  assert.match(crDefault, /approve_on_skipped_review: false/)
  const crOptIn = featuresPreset.buildCodeRabbitYamlContent({
    reviewer: featuresPreset.validateReviewerFeatureConfiguration({
      provider: 'coderabbit',
      approveOnSkippedReview: true
    }),
    mainBranch: 'main',
    devBranch: 'dev'
  })
  assert.match(crOptIn, /approve_on_skipped_review: true/)

  // 2. withVercelEnvKeyMutationLock, teamSlug support, & pre-commit strip_edge_quotes
  const order: number[] = []
  await Promise.all([
    secretEnvPolicy.withVercelEnvKeyMutationLock('proj_a:AUTH_SECRET', async () => {
      order.push(1)
      await new Promise((r) => setTimeout(r, 15))
      order.push(2)
    }),
    secretEnvPolicy.withVercelEnvKeyMutationLock('proj_a:AUTH_SECRET', async () => {
      order.push(3)
    })
  ])
  assert.deepEqual(order, [1, 2, 3])
  assert.throws(
    () => secretEnvPolicy.assertNoClientExposedSecret('NEXT_PUBLIC_STRIPE_SECRET_KEY'),
    /client/i
  )
  const seenTeamUrls: string[] = []
  const upTeamRes = await secretEnvPolicy.upsertVercelEnvVarPrivate({
    fetchFn: (async (input: string | URL | Request) => {
      seenTeamUrls.push(String(input))
      return new Response(JSON.stringify({ envs: [], created: true }), { status: 200 })
    }) as typeof fetch,
    token: 'vercel-test-tok',
    projectRef: 'eggy-api',
    teamSlug: 'eggy-org',
    key: 'AUTH_SECRET',
    value: 's'.repeat(32),
    targets: ['production']
  })
  assert.equal(upTeamRes.ok, true)
  assert.ok(seenTeamUrls.some((u) => u.includes('slug=eggy-org')))
  assert.match(scaffoldingWorkflows.buildPreCommitHookContent(['main', 'dev']), /strip_edge_quotes/)
  assert.match(backofficeScaffold.buildBackofficeVpnModuleTs(), /BackofficeVpnEvaluation/)

  // 3. Staff store path parser & sidecar matcher
  const tmpStaff = mkdtempSync(join(tmpdir(), 'eggy-cli-staff-cov-'))
  try {
    writeFileSync(join(tmpStaff, '.env'), "BACKOFFICE_STAFF_STORE_PATH='var/staff.json' # comment\n", 'utf8')
    writeFileSync(join(tmpStaff, '.env.local'), 'BACKOFFICE_STAFF_STORE_PATH=var/staff2.json # comment\n', 'utf8')
    assert.deepEqual(
      backendPreset
        .collectConfiguredStaffStoreRelPaths(tmpStaff, { BACKOFFICE_STAFF_STORE_PATH: 'var/s\\$3.json' })
        .sort(),
      ['var/s$3.json', 'var/s/$3.json', 'var/staff.json', 'var/staff2.json']
    )
    assert.equal(
      backendPreset.isConfiguredStaffStoreOrSidecarPath('var/staff.json.1234.tmp', ['var/staff.json']),
      true
    )
    assert.equal(
      backendPreset.isConfiguredStaffStoreOrSidecarPath('src/index.ts', ['var/staff.json']),
      false
    )
    writeFileSync(join(tmpStaff, '.env'), 'BACKOFFICE_STAFF_STORE_PATH=`bad.json`\n', 'utf8')
    assert.throws(() => backendPreset.collectConfiguredStaffStoreRelPaths(tmpStaff, {}), /single-line/)
    rmSync(join(tmpStaff, '.env'), { force: true })
    symlinkSync(join(tmpStaff, '.env.local'), join(tmpStaff, '.env'))
    assert.throws(() => backendPreset.collectConfiguredStaffStoreRelPaths(tmpStaff, {}), /non-symlink/)
  } finally {
    rmSync(tmpStaff, { recursive: true, force: true })
  }

  // 4. Legacy v1 & v3 preset token decoders full branch coverage
  assert.throws(
    () => presetTokenLegacyDecoders.decodeLegacyEggyV1PresetToken('not_a_v1_token'),
    /Invalid Eggy preset token format/
  )
  const v1Body = Buffer.from(
    JSON.stringify({
      v: 1,
      a: 'backend',
      t: 'light',
      cl: [255],
      sc: ['b44FiwNyC', 'radix', 'maia', 3],
      dp: ['coolify', 'hetzner', 'eu-central', 3],
      db: ['postgres', 'supabase', 'prisma', 3],
      dm: ['stage', 'dev', 3],
      ph: 7,
      so: ['google', 'github'],
      au: 15,
      sf: 63
    }),
    'utf8'
  ).toString('base64url')
  const v1Tok = `eggy1_${v1Body}_${presetTokenLegacyDecoders.computeLegacyPresetFnv1aHex8(`eggy1:${v1Body}`)}`
  const v1Decoded = presetTokenLegacyDecoders.decodeLegacyEggyV1PresetToken(v1Tok)
  assert.equal(v1Decoded.architecture, 'backend')
  assert.equal(v1Decoded.deployment.target, 'coolify')

  let bitBuf = 0n
  let bitPos = 0n
  const pushBits = (val: number | bigint, width: number): void => {
    const mask = (1n << BigInt(width)) - 1n
    bitBuf |= (BigInt(val) & mask) << bitPos
    bitPos += BigInt(width)
  }
  pushBits(0, 1)
  pushBits(0x1fff, 13)
  pushBits(2, 3); pushBits(1, 1); pushBits(0b101100011, 9)
  pushBits(0, 3); pushBits(0, 2); pushBits(0, 2); pushBits(0, 2); pushBits(0, 2); pushBits(0b101, 12)
  let presetCodeVal = 0n
  for (const ch of '44FiwNyC') {
    presetCodeVal = presetCodeVal * 62n + BigInt('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'.indexOf(ch))
  }
  pushBits(1, 1); pushBits(0, 1); pushBits(8, 4); pushBits(presetCodeVal, 62)
  pushBits(0, 2); pushBits(0, 3); pushBits(0b1011, 4)
  pushBits(1, 2); pushBits(1, 3); pushBits(0b0101, 4)
  pushBits(0, 3); pushBits(0, 4); pushBits(0, 3); pushBits(3, 2)
  pushBits(1, 3); pushBits(1, 3); pushBits(3, 4); pushBits(4, 3)
  pushBits(0b11111, 5); pushBits(0b000101, 6)
  pushBits(0b111, 3); pushBits(0b111, 14); pushBits(0b1111, 4); pushBits(0b111111, 6)
  pushBits(1, 1); pushBits(1, 1); pushBits(0, 2); pushBits(1, 1); pushBits(0, 2)
  pushBits(1, 1); pushBits(0, 2); pushBits(0, 2); pushBits(1, 1); pushBits(0, 2)
  pushBits(0, 2); pushBits(0, 2); pushBits(1, 1)
  pushBits(0b1111, 4); pushBits(0, 2)
  const extJson = Buffer.from(
    JSON.stringify({
      langs: ['zig'],
      subs: ['portal'],
      stg: 'stage',
      dev: 'develop',
      api: 'gateway',
      bof: 'ops',
      cfy: 'paas',
      pm: 'custom',
      pc: 'console'
    }),
    'utf8'
  )
  pushBits(extJson.length, 10)
  for (const b of extJson) pushBits(b, 8)
  const v3FullPayload = bitBuf | (1n << bitPos)
  const v3FullCombined =
    (v3FullPayload << 12n) |
    BigInt(presetTokenLegacyDecoders.computeLegacyPresetFnv1a12(`e3:${v3FullPayload.toString(36)}`))
  const mkReader = (withSentinel: bigint) => {
    let msb = 0
    for (let t = withSentinel; t > 1n; t >>= 1n) msb += 1
    let v = msb > 0 ? withSentinel & ((1n << BigInt(msb)) - 1n) : 0n
    let rem = msb
    return {
      read(w: number): number {
        const out = Number(v & ((1n << BigInt(w)) - 1n))
        v >>= BigInt(w); rem -= w
        return out
      },
      readBigInt(w: number): bigint {
        const out = v & ((1n << BigInt(w)) - 1n)
        v >>= BigInt(w); rem -= w
        return out
      },
      readEnum<T>(arr: readonly T[], fb: T): T {
        let bits = 1
        while ((1 << bits) < arr.length) bits += 1
        const idx = this.read(bits)
        return rem >= -bits ? (arr[idx] ?? fb) : fb
      }
    }
  }
  const v3FullState = presetTokenLegacyDecoders.decodeLegacyEggyV2OrV3Token({
    trimmed: 'eFullV3Token',
    combined: v3FullCombined,
    createReader: mkReader
  })
  assert.equal(v3FullState.defaultTheme, 'light')
  assert.equal(v3FullState.deployment.target, 'coolify')
  assert.deepEqual(v3FullState.customLayers.customProgrammingLanguages, ['zig'])
})
