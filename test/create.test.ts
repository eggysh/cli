/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { CliError } from '../src/auth.js'
import { runCli } from '../src/cli.js'
import { readPackageVersion } from '../src/cli-help-catalog.js'
import {
  createDefaultAuthFeatureConfiguration,
  createDefaultEmailFeatureConfiguration,
  createDefaultMonitoringFeatureConfiguration,
  createDefaultStackFeatureConfiguration,
  resolveDefaultSmsGatewayForRegion
} from '../src/features-preset.js'
import {
  createEmptyRepository,
  MAX_OWNER_NAME_LENGTH,
  MAX_REPO_NAME_LENGTH,
  normalizeOptionalPhoneE164,
  parseRepoTarget,
  resolveDefaultRepoNameFromCwd,
  resolveMultiEnvDomains,
  validateBotAssigneeInput,
  validateBotReviewerInput,
  validateBranchNameInput,
  validateEggyAppInput,
  validateGitopsModeInput,
  validateHomepageUrl,
  validateInitialCommitTitle,
  validateLicenseInput,
  validateRepoName
} from '../src/commands/create.js'
import { normalizeEggyPlatformUrl } from '../src/commands/login.js'
import {
  checkRequiredCommands,
  findLocalSshPublicKeyCandidate,
  prepareLocalDirectory,
  validateGitRemoteUrl,
  validateHashAlgorithm,
  validateLocalDirectoryTarget
} from '../src/git.js'
import {
  buildRulesetPayloads,
  createGitHubClient,
  GITHUB_ACTIONS_INTEGRATION_ID,
  type GitHubClient,
  type GitHubResponse
} from '../src/github.js'
import {
  buildNestJsInitCommand,
  createDefaultBackendConfiguration,
  validateBackendConfiguration
} from '../src/backend-preset.js'
import { readRawManPage, renderPlainManPage } from '../src/man.js'
import {
  buildShadcnInitCommand,
  createDefaultShadcnConfiguration,
  decodeShadcnPresetToken,
  DEFAULT_SHADCN_PRESET_CODE,
  EGGY_PRIMARY_PROJECT_TYPES,
  encodeShadcnPresetToken,
  projectHasBackend,
  projectHasWebFrontend,
  projectPublishesNpmPackage,
  validateProjectTypeInput,
  validateShadcnConfiguration
} from '../src/shadcn-preset.js'
import { writeRunnableProjectFiles } from '../src/scaffolds/runnable-project.js'
import {
  getScaffoldingPaths,
  writeCommonScaffoldingFiles,
  writeInitialRepositoryFiles
} from '../src/templates.js'

test('parseRepoTarget, repo/dir naming rules (max 100 chars + cwd fallback), branch, reviewer, license, gitops-mode, and hash validators enforce strict bounds', () => {
  assert.equal(MAX_OWNER_NAME_LENGTH, 39)
  assert.equal(MAX_REPO_NAME_LENGTH, 100)

  assert.deepEqual(parseRepoTarget('my-repo'), { owner: null, name: 'my-repo' })
  assert.deepEqual(parseRepoTarget('eggysh/eggy-cli'), { owner: 'eggysh', name: 'eggy-cli' })
  assert.deepEqual(parseRepoTarget('alice_emu/eggy-cli'), { owner: 'alice_emu', name: 'eggy-cli' })
  assert.equal(validateRepoName('a'), 'a')
  assert.equal(validateRepoName('r'.repeat(MAX_REPO_NAME_LENGTH)), 'r'.repeat(MAX_REPO_NAME_LENGTH))
  assert.equal(validateRepoName('my.repo_v1-alpha_'), 'my.repo_v1-alpha_')

  for (const invalid of [
    '',
    '.',
    '..',
    'a..b',
    'a/b/c',
    '-bad-owner/repo',
    '_bad/repo',
    'owner/..',
    'owner/repo name',
    'r'.repeat(MAX_REPO_NAME_LENGTH + 1),
    'repo.git',
    'REPO.GIT',
    'repo.lock',
    'trailing-dot.',
    'trailing-dash-',
    '.leading-dot',
    '-leading-dash',
    '_leading-underscore',
    'CON',
    'nul',
    'com1',
    'lpt9',
    'aux.txt',
    'bad:dir'
  ]) {
    assert.throws(() => parseRepoTarget(invalid), CliError, invalid)
  }

  assert.equal(resolveDefaultRepoNameFromCwd('/tmp/my-cool-app'), 'my-cool-app')
  assert.equal(resolveDefaultRepoNameFromCwd('/tmp/bad.git'), '')
  assert.equal(resolveDefaultRepoNameFromCwd('/tmp/CON'), '')

  assert.equal(validateBranchNameInput('main'), 'main')
  assert.equal(validateBranchNameInput('master', 'main branch'), 'master')
  assert.equal(validateBranchNameInput('development'), 'development')
  for (const badBranch of [
    '',
    '-f',
    '--orphan',
    'feat/-bad',
    'feat/.hidden',
    'feat/a.lock/b',
    '@',
    'dev@{0}',
    '/dev',
    'dev/',
    'a..b',
    'a//b',
    '.hidden',
    'ref.lock'
  ]) {
    assert.throws(() => validateBranchNameInput(badBranch), CliError, badBranch)
  }

  assert.equal(validateBotReviewerInput(''), '')
  assert.equal(validateBotReviewerInput('coderabbit'), 'coderabbit')
  assert.equal(validateBotReviewerInput('coderabbitai[bot]'), 'coderabbitai[bot]')
  assert.throws(() => validateBotReviewerInput('bad reviewer!'), CliError)

  assert.equal(validateEggyAppInput(''), 'eggysh')
  assert.equal(validateEggyAppInput('eggysh'), 'eggysh')
  assert.equal(validateEggyAppInput('eggysh[bot]'), 'eggysh')
  assert.equal(validateEggyAppInput('eggysh-dev'), 'eggysh-dev')
  assert.equal(validateEggyAppInput('NONE'), 'none')
  assert.throws(() => validateEggyAppInput('bad app!'), CliError)

  assert.equal(normalizeEggyPlatformUrl('https://eggy.sh'), 'https://api.eggy.sh')
  assert.equal(normalizeEggyPlatformUrl('https://stg.eggy.sh'), 'https://api-stg.eggy.sh')
  assert.equal(normalizeEggyPlatformUrl('https://hot.eggy.sh'), 'https://api-hot.eggy.sh')
  assert.equal(normalizeEggyPlatformUrl('https://rc.eggy.sh'), 'https://rc.eggy.sh')
  assert.equal(normalizeEggyPlatformUrl('https://dev.eggy.sh'), 'https://api-dev.eggy.sh')
  assert.equal(normalizeEggyPlatformUrl('http://localhost:3000'), 'http://localhost:3000')
  assert.equal(normalizeEggyPlatformUrl('http://localhost:3001'), 'http://localhost:3001')

  assert.equal(validateLicenseInput('mit'), 'MIT')
  assert.equal(validateLicenseInput('apache-2.0'), 'Apache-2.0')
  assert.equal(validateLicenseInput('bsd-3-clause'), 'BSD-3-Clause')
  assert.equal(validateLicenseInput('mpl-2.0'), 'MPL-2.0')
  assert.equal(validateLicenseInput('gpl-3.0'), 'GPL-3.0')
  assert.equal(validateLicenseInput('none'), 'none')
  assert.throws(() => validateLicenseInput('proprietary'), CliError)

  assert.equal(validateGitopsModeInput('actions'), 'actions')
  assert.equal(validateGitopsModeInput('APP'), 'app')
  assert.throws(() => validateGitopsModeInput('invalid'), CliError)

  assert.equal(validateHashAlgorithm('sha-1'), 'sha-1')
  assert.equal(validateHashAlgorithm('sha-256'), 'sha-256')
  assert.throws(() => validateHashAlgorithm('md5'), CliError)

  assert.equal(validateHomepageUrl('https://eggy.sh'), 'https://eggy.sh/')
  assert.equal(validateHomepageUrl(''), '')
  assert.throws(() => validateHomepageUrl('javascript:alert(1)'), CliError)
  assert.throws(() => validateHomepageUrl('https://u:p@example.com'), CliError)

  assert.equal(
    validateGitRemoteUrl('https://github.com/mnrendra/eggy-cli.git'),
    'https://github.com/mnrendra/eggy-cli.git'
  )
  assert.throws(() => validateGitRemoteUrl('--upload-pack=evil'), CliError)
  assert.throws(() => validateGitRemoteUrl('ext::sh -c id'), CliError)
  assert.throws(() => validateGitRemoteUrl('https://github.com/bad\nurl'), CliError)
})

test('checkRequiredCommands reports clear errors when git or gh is missing', () => {
  assert.throws(
    () =>
      checkRequiredCommands({
        exec: (cmd) => {
          if (cmd === 'git') throw new Error('ENOENT')
          return 'ok'
        }
      }),
    (err: unknown) => err instanceof CliError && /'git' is not installed/.test(err.message)
  )

  assert.throws(
    () =>
      checkRequiredCommands({
        exec: (cmd) => {
          if (cmd === 'gh') throw new Error('ENOENT')
          return 'git version 2.45.0'
        }
      }),
    (err: unknown) =>
      err instanceof CliError && /'gh' \(GitHub CLI\) is not installed/.test(err.message)
  )
})

test('prepareLocalDirectory blocks /, $HOME, symlinks, existing .git, nested Git repos, and non-empty folders', () => {
  const root = mkdtempSync(join(tmpdir(), 'eggy-dir-unit-'))
  try {
    // 1. Blocks filesystem root
    assert.throws(() => prepareLocalDirectory('/', root), /filesystem root/)

    // 2. Blocks $HOME directly
    const fakeHome = join(root, 'fake-home')
    mkdirSync(fakeHome, { recursive: true })
    assert.throws(
      () => prepareLocalDirectory('.', fakeHome, { homeDirectory: fakeHome }),
      /home directory/
    )

    // 3. validateLocalDirectoryTarget does NOT create folder on disk until ensureLocalDirectoryExists runs
    const cleanWork = join(root, 'clean-work')
    mkdirSync(cleanWork, { recursive: true })
    const deferredCheck = validateLocalDirectoryTarget('deferred-folder', cleanWork, {
      homeDirectory: fakeHome
    })
    assert.equal(existsSync(deferredCheck.localPath), false)

    const dotRes = prepareLocalDirectory('.', cleanWork, { homeDirectory: fakeHome })
    assert.equal(dotRes.localPath, cleanWork)
    assert.equal(dotRes.isCurrentDir, true)

    const subRes = prepareLocalDirectory('new-service', cleanWork, { homeDirectory: fakeHome })
    assert.equal(subRes.localPath, join(cleanWork, 'new-service'))
    assert.equal(subRes.isCurrentDir, false)
    assert.equal(existsSync(subRes.localPath), true)

    // 4. Blocks symlink targets
    const symPath = join(cleanWork, 'sym-target')
    symlinkSync(subRes.localPath, symPath)
    assert.throws(
      () => prepareLocalDirectory('sym-target', cleanWork, { homeDirectory: fakeHome }),
      /symbolic link/
    )

    // 5. Blocks non-empty target folder
    writeFileSync(join(subRes.localPath, 'existing.txt'), 'hello')
    assert.throws(
      () => prepareLocalDirectory('new-service', cleanWork, { homeDirectory: fakeHome }),
      /not empty/
    )

    // 6. Blocks existing .git in "." AND nested subdirectories inside a parent .git repo
    mkdirSync(join(cleanWork, '.git'))
    assert.throws(
      () => prepareLocalDirectory('.', cleanWork, { homeDirectory: fakeHome }),
      /already a Git repository/
    )
    const nestedChild = join(cleanWork, 'packages', 'nested-app')
    mkdirSync(nestedChild, { recursive: true })
    assert.throws(
      () => prepareLocalDirectory('.', nestedChild, { homeDirectory: fakeHome }),
      /nested inside an existing Git repository/
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('writeInitialRepositoryFiles and writeCommonScaffoldingFiles support actions & SaaS app modes plus executable pre-commit hook', () => {
  const rootActions = mkdtempSync(join(tmpdir(), 'eggy-tpl-actions-'))
  const rootApp = mkdtempSync(join(tmpdir(), 'eggy-tpl-app-'))
  try {
    const initialNoReadme = writeInitialRepositoryFiles({
      localPath: rootActions,
      repoName: 'demo-app',
      description: 'Created by Eggy.',
      license: 'MIT',
      copyrightHolder: 'Muhammad Rendra',
      year: 2026,
      includeReadme: false
    })
    assert.deepEqual(initialNoReadme, ['.gitignore', 'LICENSE'])
    assert.equal(existsSync(join(rootActions, 'README.md')), false)
    assert.match(
      readFileSync(join(rootActions, 'LICENSE'), 'utf8'),
      /Copyright \(c\) 2026 Muhammad Rendra/
    )
    assert.equal(
      readFileSync(join(rootActions, 'LICENSE'), 'utf8').includes('Eggy (https://eggy.sh)'),
      false,
      'Customer LICENSE file must remain pure SPDX without appended Eggy copyright ownership'
    )
    assert.match(
      readFileSync(join(rootActions, '.gitignore'), 'utf8'),
      /Blueprint engine Copyright \(c\) 2026 Eggy \(https:\/\/eggy\.sh\) \(MIT License\)\./
    )

    const scaffoldedActions = writeCommonScaffoldingFiles({
      localPath: rootActions,
      owner: 'mnrendra',
      repoName: 'demo-app',
      description: 'Created by Eggy.',
      mainBranch: 'main',
      devBranch: 'development',
      botReviewer: 'coderabbit',
      mode: 'actions'
    })
    assert.equal(scaffoldedActions.length, 45)
    assert.match(
      readFileSync(join(rootActions, '.github/workflows/ci.yml'), 'utf8'),
      /Copyright \(c\) \d{4} Eggy \(https:\/\/eggy\.sh\)/
    )
    assert.match(
      readFileSync(join(rootActions, '.githooks/pre-commit'), 'utf8'),
      /Copyright \(c\) \d{4} Eggy \(https:\/\/eggy\.sh\)/
    )
    assert.match(
      readFileSync(join(rootActions, 'eggy/GITFLOW_STRICT.md'), 'utf8'),
      /Copyright \(c\) \d{4} Eggy \(https:\/\/eggy\.sh\)/
    )
    assert.deepEqual(scaffoldedActions, getScaffoldingPaths('actions'))
    assert.equal(existsSync(join(rootActions, 'eggy/GITFLOW_STRICT.md')), true)
    assert.equal(existsSync(join(rootActions, '.github/release.yml')), true)
    assert.equal(existsSync(join(rootActions, '.github/workflows/package.yml')), true)
    assert.equal(existsSync(join(rootActions, '.coderabbit.yaml')), true)
    assert.equal(existsSync(join(rootActions, 'codecov.yml')), true)
    assert.equal(existsSync(join(rootActions, '.githooks/pre-push')), true)
    assert.equal(existsSync(join(rootActions, '.githooks/pre-merge-commit')), true)
    assert.equal(existsSync(join(rootActions, '.githooks/reference-transaction')), true)
    assert.equal(existsSync(join(rootActions, '.githooks/post-checkout')), true)
    assert.equal(existsSync(join(rootActions, '.githooks/post-merge')), true)
    assert.ok(
      (statSync(join(rootActions, '.githooks/pre-push')).mode & 0o111) !== 0,
      'pre-push hook must be executable'
    )
    assert.ok(
      (statSync(join(rootActions, '.githooks/pre-merge-commit')).mode & 0o111) !== 0,
      'pre-merge-commit hook must be executable'
    )
    assert.ok(
      (statSync(join(rootActions, '.githooks/reference-transaction')).mode & 0o111) !== 0,
      'reference-transaction hook must be executable'
    )
    assert.ok(
      (statSync(join(rootActions, '.githooks/post-checkout')).mode & 0o111) !== 0,
      'post-checkout hook must be executable'
    )
    assert.ok(
      (statSync(join(rootActions, '.githooks/post-merge')).mode & 0o111) !== 0,
      'post-merge hook must be executable'
    )
    assert.equal(existsSync(join(rootActions, '.editorconfig')), true)
    assert.equal(existsSync(join(rootActions, '.gitattributes')), true)
    assert.equal(existsSync(join(rootActions, 'eggy/README.md')), true)
    assert.equal(existsSync(join(rootActions, 'eggy/AI_AUTOPILOT.md')), true)
    assert.equal(existsSync(join(rootActions, 'eggy/PRODUCTION_READINESS.md')), true)
    assert.equal(existsSync(join(rootActions, 'eggy/SECRET_ENV_POLICY.md')), true)
    assert.equal(existsSync(join(rootActions, 'eggy/THIRD_PARTY_STACK.md')), true)
    assert.equal(existsSync(join(rootActions, 'eggy/FEATURES_SETUP.md')), true)
    assert.equal(existsSync(join(rootActions, 'eggy/scaffolding/integrations-blueprint.ts')), true)
    assert.equal(existsSync(join(rootActions, 'eggy/scaffolding/secret-env-policy.ts')), true)
    assert.match(
      readFileSync(join(rootActions, 'scripts/verify-security.mjs'), 'utf8'),
      /CLIENT_EXPOSED_SECRET_RE/
    )
    assert.equal(existsSync(join(rootActions, 'eggy/scaffolding/unit-and-ui.test.ts')), true)
    assert.equal(existsSync(join(rootActions, 'eggy/scaffolding/e2e.spec.ts')), true)
    assert.equal(existsSync(join(rootActions, 'eggy/scaffolding/playwright.config.ts')), true)
    assert.equal(existsSync(join(rootActions, '.github/workflows/codeql.yml')), true)
    assert.equal(existsSync(join(rootActions, '.github/eggy.json')), true)
    const prodReadyOut = execFileSync(
      process.execPath,
      [join(rootActions, 'scripts/verify-production-readiness.mjs')],
      { cwd: rootActions, encoding: 'utf8' }
    )
    assert.match(prodReadyOut, /verified cleanly/)
    assert.match(
      readFileSync(join(rootActions, '.github/dependabot.yml'), 'utf8'),
      /package-ecosystem: npm/
    )
    assert.match(
      readFileSync(join(rootActions, 'eggy/PRODUCTION_READINESS.md'), 'utf8'),
      /updates with a 7-day supply-chain cooldown targeting `development` active\./
    )
    const parsedEggyJson = JSON.parse(
      readFileSync(join(rootActions, '.github/eggy.json'), 'utf8')
    ) as { mainBranch: string; devBranch: string; botReviewer: string }
    assert.equal(parsedEggyJson.mainBranch, 'main')
    assert.equal(parsedEggyJson.devBranch, 'development')
    assert.equal(parsedEggyJson.botReviewer, 'coderabbitai')
    assert.match(
      readFileSync(join(rootActions, '.github/CODEOWNERS'), 'utf8'),
      /\/\.github\/ @mnrendra/
    )
    assert.match(
      readFileSync(join(rootActions, 'AGENTS.md'), 'utf8'),
      /Mandatory Per-Prompt Remote-First Base Sync, Conflict Resolution, Fast Uncommitted Re-Check, & Local Auto-Commit \(`1 Prompt Completed = 1 New Commit` via `eggy commit`\)/
    )
    assert.match(
      readFileSync(join(rootActions, '.github/copilot-instructions.md'), 'utf8'),
      /Per-Prompt Base-Branch Sync, Fast Uncommitted Re-Check, & Local Auto-Commit \(`1 Prompt Completed = 1 New Commit` via `eggy commit`\)/
    )
    const hookStat = statSync(join(rootActions, '.githooks/pre-commit'))
    assert.ok((hookStat.mode & 0o111) !== 0, 'pre-commit hook must be executable')
    assert.match(
      readFileSync(join(rootActions, '.githooks/pre-commit'), 'utf8'),
      /for protected in main development hotfix release/
    )

    // SaaS `app` mode omits the 4 in-repo GitOps workflow/policy files + preserveExisting skips existing files
    writeFileSync(join(rootApp, 'AGENTS.md'), '# Custom User Agents\n', 'utf8')
    const scaffoldedApp = writeCommonScaffoldingFiles({
      localPath: rootApp,
      owner: 'eggysh',
      repoName: 'saas-repo',
      description: 'Created by Eggy.',
      mainBranch: 'main',
      devBranch: 'dev',
      mode: 'app',
      preserveExisting: true
    })
    assert.equal(scaffoldedApp.length, 40)
    assert.equal(existsSync(join(rootApp, '.github/release.yml')), true)
    assert.equal(existsSync(join(rootApp, '.github/workflows/package.yml')), true)
    assert.equal(readFileSync(join(rootApp, 'AGENTS.md'), 'utf8'), '# Custom User Agents\n')
    assert.equal(existsSync(join(rootApp, '.github/eggy.json')), true)
    assert.equal(existsSync(join(rootApp, '.github/workflows/ci.yml')), true)
    assert.equal(existsSync(join(rootApp, '.github/workflows/codeql.yml')), true)
    assert.equal(existsSync(join(rootApp, '.github/workflows/issue.yml')), false)
    assert.equal(existsSync(join(rootApp, '.github/eggy-token-policy.json')), false)
    assert.match(
      readFileSync(join(rootApp, '.github/dependabot.yml'), 'utf8'),
      /target-branch: "chore\/dependabot"/
    )
    assert.match(
      readFileSync(join(rootApp, '.github/dependabot.yml'), 'utf8'),
      /cooldown:\n\s+default-days: 7\n\s+exclude:\n\s+- "eggysh\/\*"/
    )
    assert.match(
      readFileSync(join(rootApp, '.github/dependabot.yml'), 'utf8'),
      /cooldown:\n\s+default-days: 7\n\s+exclude:\n\s+- "@eggysh\/\*"/
    )
    assert.match(
      readFileSync(join(rootApp, '.github/dependabot.yml'), 'utf8'),
      /groups:\n\s+eggysh:\n\s+patterns:\n\s+- "eggysh\/\*"/
    )
    assert.match(
      readFileSync(join(rootApp, '.github/dependabot.yml'), 'utf8'),
      /groups:\n\s+eggysh:\n\s+patterns:\n\s+- "@eggysh\/\*"/
    )
    assert.match(
      readFileSync(join(rootApp, '.github/copilot-instructions.md'), 'utf8'),
      /npx --yes @eggysh\/cli@latest commit --check/
    )
    assert.match(
      readFileSync(join(rootApp, 'eggy/PRODUCTION_READINESS.md'), 'utf8'),
      /updates with a 7-day supply-chain cooldown targeting `chore\/dependabot` active\./
    )
    const appEggyJson = JSON.parse(
      readFileSync(join(rootApp, '.github/eggy.json'), 'utf8')
    ) as { dependabotPromote?: { mode?: string; schedule?: string; day?: string } }
    assert.deepEqual(appEggyJson.dependabotPromote, {
      mode: 'rolling-pr',
      schedule: 'weekly',
      day: 'wednesday'
    })
  } finally {
    rmSync(rootActions, { recursive: true, force: true })
    rmSync(rootApp, { recursive: true, force: true })
  }
})

test('buildRulesetPayloads & hardenRepositorySettings enforce branch+tag rulesets, integration_id, SHA pinning, & Free-plan safety rollback', async () => {
  // 1. Personal without bot reviewer -> 5 rulesets (main, dev/hotfix, release/*, semver tags, floating tags)
  const rulesets = buildRulesetPayloads({
    mode: 'personal',
    botReviewer: '',
    mainBranch: 'main',
    devBranch: 'dev'
  }) as Array<{
    target: string
    conditions: { ref_name: { include: string[]; exclude: string[] } }
    rules: Array<{ type: string; parameters?: Record<string, unknown> }>
  }>
  assert.equal(rulesets.length, 5)
  const [personalMain, personalDev, personalRelease, semverTag, floatingTag] = rulesets

  assert.deepEqual(personalMain!.conditions.ref_name.include, ['refs/heads/main'])
  assert.ok(personalMain!.rules.some((r) => r.type === 'required_signatures'))
  const mainPrRule = personalMain!.rules.find((r) => r.type === 'pull_request')!
  assert.deepEqual(mainPrRule.parameters?.allowed_merge_methods, ['merge'])
  assert.equal(mainPrRule.parameters?.required_approving_review_count, 0)
  assert.equal(mainPrRule.parameters?.require_code_owner_review, false)
  const mainStatusRule = personalMain!.rules.find((r) => r.type === 'required_status_checks')!
  assert.deepEqual(mainStatusRule.parameters?.required_status_checks, [
    { context: 'validate', integration_id: GITHUB_ACTIONS_INTEGRATION_ID }
  ])

  assert.deepEqual(personalDev!.conditions.ref_name.include, ['refs/heads/dev'])
  assert.deepEqual(personalRelease!.conditions.ref_name.include, [
    'refs/heads/release/v*',
    'refs/heads/release/*',
    'refs/heads/hotfix/v*',
    'refs/heads/hotfix/*',
    'refs/heads/hotfix'
  ])
  assert.equal(
    personalRelease!.rules.some((r) => r.type === 'deletion'),
    false,
    'release/* and hotfix must not carry deletion lock so merged ephemeral branches auto-delete'
  )
  assert.ok(personalRelease!.rules.some((r) => r.type === 'required_signatures'))
  assert.ok(personalDev!.rules.some((r) => r.type === 'required_signatures'))
  assert.equal(personalDev!.rules.some((r) => r.type === 'required_linear_history'), false)
  const devPrRule = personalDev!.rules.find((r) => r.type === 'pull_request')!
  assert.deepEqual(devPrRule.parameters?.allowed_merge_methods, ['squash'])

  const withAppBypass = buildRulesetPayloads({
    mode: 'personal',
    mainBranch: 'main',
    devBranch: 'dev',
    eggyAppId: 4242
  }) as Array<{ bypass_actors?: unknown[] }>
  assert.deepEqual(withAppBypass[0]?.bypass_actors, [])
  assert.deepEqual(withAppBypass[1]?.bypass_actors, [
    { actor_id: 4242, actor_type: 'Integration', bypass_mode: 'always' }
  ])

  // Tag rulesets: immutable v*.*.* vs signed movable v*
  assert.equal(semverTag!.target, 'tag')
  assert.deepEqual(semverTag!.conditions.ref_name.include, ['refs/tags/v*.*.*'])
  assert.ok(semverTag!.rules.some((r) => r.type === 'non_fast_forward'))
  assert.ok(semverTag!.rules.some((r) => r.type === 'required_signatures'))

  assert.equal(floatingTag!.target, 'tag')
  assert.deepEqual(floatingTag!.conditions.ref_name.exclude, ['refs/tags/v*.*.*'])
  assert.ok(!floatingTag!.rules.some((r) => r.type === 'non_fast_forward'))
  assert.ok(floatingTag!.rules.some((r) => r.type === 'required_signatures'))

  // 2. Organization strict 2-member rule + CODEOWNERS required; Personal + CodeRabbit uses 0 human approvals + thread resolution
  const [, soloBotDev] = buildRulesetPayloads({
    mode: 'personal',
    botReviewer: 'coderabbit',
    mainBranch: 'main',
    devBranch: 'dev'
  }) as typeof rulesets
  const soloBotPrRule = soloBotDev!.rules.find((r) => r.type === 'pull_request')!
  assert.equal(soloBotPrRule.parameters?.required_approving_review_count, 0)
  assert.equal(soloBotPrRule.parameters?.required_review_thread_resolution, true)

  const [orgMain] = buildRulesetPayloads({
    mode: 'organization',
    botReviewer: 'coderabbit',
    mainBranch: 'main',
    devBranch: 'development'
  }) as typeof rulesets
  const orgPrRule = orgMain!.rules.find((r) => r.type === 'pull_request')!
  assert.equal(orgPrRule.parameters?.required_approving_review_count, 1)
  assert.equal(orgPrRule.parameters?.require_last_push_approval, true)
  assert.equal(orgPrRule.parameters?.require_code_owner_review, true)

  // 3. hardenRepositorySettings + Free-plan private ruleset 403 rollback (`delete_branch_on_merge: false`)
  const calls: Array<{ method: string; url: string; body: unknown }> = []
  let rulesetStatus = 201
  const prevFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = String(input)
    calls.push({
      method: init?.method || 'GET',
      url,
      body: init?.body ? JSON.parse(String(init.body)) : null
    })
    if (url.endsWith('/rulesets') && rulesetStatus === 403) {
      return Response.json(
        { message: 'Upgrade to GitHub Pro or make this repository public to enable this feature.' },
        { status: 403 }
      )
    }
    return new Response(JSON.stringify({}), { status: 200 })
  }

  try {
    const client = createGitHubClient({ token: 'ghp_0123456789abcdefghijABCDEFGHIJ' })
    await client.hardenRepositorySettings!('mnrendra', 'secure-repo', { isPublic: true })

    const patchRepo = calls.find(
      (c) => c.method === 'PATCH' && c.url.endsWith('/repos/mnrendra/secure-repo')
    )
    assert.equal((patchRepo?.body as { allow_rebase_merge: boolean }).allow_rebase_merge, false)

    const shaPinCall = calls.find((c) => c.url.endsWith('/actions/permissions'))
    assert.equal(
      (shaPinCall?.body as { sha_pinning_required: boolean }).sha_pinning_required,
      true
    )

    // Enforce non-empty initial commit file (at least 1 non-empty file such as README.md)
    await assert.rejects(
      () =>
        client.createVerifiedInitialCommit!({
          owner: 'mnrendra',
          repo: 'secure-repo',
          branch: 'main',
          path: 'README.md',
          content: '   \n  ',
          commitTitle: 'chore: init commit'
        }),
      /at least one non-empty file/
    )
    await assert.rejects(
      () =>
        client.createVerifiedInitialCommit!({
          owner: 'mnrendra',
          repo: 'secure-repo',
          branch: 'main',
          path: '   ',
          content: '# secure-repo\n',
          commitTitle: 'chore: init commit'
        }),
      /at least one non-empty file/
    )

    // Phased ruleset application: `tags-only` before first commit, `branches-only` right after
    calls.length = 0
    await client.applyRepositoryRulesets!('mnrendra', 'secure-repo', {
      mode: 'personal',
      mainBranch: 'master',
      devBranch: 'dev',
      phase: 'tags-only'
    })
    assert.equal(calls.length, 2)
    assert.ok(calls.every((c) => (c.body as { target: string }).target === 'tag'))

    calls.length = 0
    await client.applyRepositoryRulesets!('mnrendra', 'secure-repo', {
      mode: 'personal',
      mainBranch: 'master',
      devBranch: 'dev',
      phase: 'branches-only'
    })
    assert.equal(calls.length, 3)
    assert.ok(calls.every((c) => (c.body as { target: string }).target === 'branch'))
    assert.deepEqual(
      (
        calls[0]?.body as {
          conditions: { ref_name: { include: string[] } }
        }
      ).conditions.ref_name.include,
      ['refs/heads/master']
    )

    // Simulate Free-plan private repo 403 on `/rulesets` -> must roll back delete_branch_on_merge: false AND warn without throwing!
    calls.length = 0
    rulesetStatus = 403
    const personalFreeRes = await client.applyRepositoryRulesets!('mnrendra', 'secure-repo', {
      mode: 'personal',
      mainBranch: 'main',
      devBranch: 'dev'
    })
    assert.equal(personalFreeRes.applied, false)
    assert.ok(
      personalFreeRes.warnings.some((w) => /GitHub Pro|make.*public/i.test(w)),
      `Expected GitHub Pro upgrade warning, got: ${JSON.stringify(personalFreeRes.warnings)}`
    )
    const rollbackPatch = calls.find(
      (c) => c.method === 'PATCH' && c.url.endsWith('/repos/mnrendra/secure-repo')
    )
    assert.deepEqual(rollbackPatch?.body, { delete_branch_on_merge: false })
    const orgFreeRes = await client.applyRepositoryRulesets!('eggysh', 'platform', {
      mode: 'organization',
      mainBranch: 'main',
      devBranch: 'dev'
    })
    assert.equal(orgFreeRes.applied, false)
    assert.ok(
      orgFreeRes.warnings.some((w) => /GitHub Team\/Enterprise/i.test(w)),
      `Expected GitHub Team/Enterprise upgrade warning, got: ${JSON.stringify(orgFreeRes.warnings)}`
    )

    // Verify `ensureGitHubAppInstalled`: selected -> PUT attach, all -> already active, missing -> pre-filled install URL
    let installationsPayload: unknown[] = [
      {
        id: 777,
        app_id: 98765,
        app_slug: 'eggy',
        repository_selection: 'selected',
        account: { login: 'mnrendra' }
      }
    ]
    globalThis.fetch = async (input, init) => {
      const url = String(input)
      calls.push({
        method: init?.method || 'GET',
        url,
        body: init?.body ? JSON.parse(String(init.body)) : null
      })
      if (url.includes('/user/installations?')) {
        return Response.json({ installations: installationsPayload }, { status: 200 })
      }
      if (url.endsWith('/user/installations/777/repositories/501') && init?.method === 'PUT') {
        return new Response(null, { status: 204 })
      }
      if (url.endsWith('/repos/mnrendra/secure-repo/rulesets/2') && init?.method === 'PUT') {
        return Response.json({ id: 2 }, { status: 200 })
      }
      return Response.json({}, { status: 200 })
    }

    const attached = await client.ensureGitHubAppInstalled!({
      appSlug: 'eggy',
      ownerLogin: 'mnrendra',
      ownerId: 1001,
      repositoryId: 501,
      repositoryName: 'secure-repo'
    })
    assert.equal(attached.installed, true)
    assert.equal(attached.status, 'added-to-installation')
    assert.equal(attached.appId, 98765)

    calls.length = 0
    const upgradedDevBypass = await client.updateDevRulesetAppBypass!(
      'mnrendra',
      'secure-repo',
      2,
      {
        mode: 'personal',
        mainBranch: 'main',
        devBranch: 'dev',
        eggyAppId: attached.appId
      }
    )
    assert.equal(upgradedDevBypass, true)
    const putDevCall = calls.find(
      (c) => c.method === 'PUT' && c.url.endsWith('/repos/mnrendra/secure-repo/rulesets/2')
    )
    assert.deepEqual((putDevCall?.body as { bypass_actors?: unknown })?.bypass_actors, [
      { actor_id: 98765, actor_type: 'Integration', bypass_mode: 'always' }
    ])

    installationsPayload = [
      {
        id: 778,
        app_slug: 'eggy',
        repository_selection: 'all',
        account: { login: 'mnrendra' }
      }
    ]
    const allActive = await client.ensureGitHubAppInstalled!({
      appSlug: 'eggy',
      ownerLogin: 'mnrendra',
      ownerId: 1001,
      repositoryId: 501,
      repositoryName: 'secure-repo'
    })
    assert.equal(allActive.installed, true)
    assert.equal(allActive.status, 'already-installed-all')

    installationsPayload = []
    const manualNeeded = await client.ensureGitHubAppInstalled!({
      appSlug: 'eggy',
      ownerLogin: 'mnrendra',
      ownerId: 1001,
      repositoryId: 501,
      repositoryName: 'secure-repo'
    })
    assert.equal(manualNeeded.installed, false)
    assert.equal(manualNeeded.status, 'manual-install-required')
    assert.equal(
      manualNeeded.installUrl,
      'https://github.com/apps/eggy/installations/new/permissions?target_id=1001&repository_ids[]=501'
    )
  } finally {
    globalThis.fetch = prevFetch
  }
})

test('createEmptyRepository enforces auto_init: false and routes user vs org endpoints', async () => {
  const calls: Array<{ path: string; method?: string; body?: unknown }> = []

  const mockClient: GitHubClient = {
    apiUrl: 'https://api.github.com',
    getAuthenticatedUser: async () => ({ login: 'mnrendra' }),
    request: async <T>(
      path: string,
      init?: { method?: string; body?: unknown }
    ): Promise<GitHubResponse<T>> => {
      calls.push({ path, method: init?.method, body: init?.body })
      return {
        status: 201,
        ok: true,
        errorMessage: '',
        data: {
          id: 101,
          name: 'new-repo',
          full_name: path.startsWith('/orgs/') ? 'eggysh/new-repo' : 'mnrendra/new-repo',
          private: false,
          html_url: 'https://github.com/mnrendra/new-repo',
          ssh_url: 'git@github.com:mnrendra/new-repo.git',
          clone_url: 'https://github.com/mnrendra/new-repo.git',
          default_branch: 'main'
        } as T
      }
    }
  }

  await createEmptyRepository(mockClient, { target: 'new-repo' })
  assert.deepEqual(calls[0], {
    path: '/user/repos',
    method: 'POST',
    body: { name: 'new-repo', auto_init: false }
  })

  await createEmptyRepository(mockClient, { target: 'mnrendra/new-repo' })
  assert.equal(calls[1]?.path, '/user/repos')

  await createEmptyRepository(mockClient, {
    target: 'eggysh/new-repo',
    visibility: 'private',
    description: 'CLI created repo'
  })
  assert.deepEqual(calls[2], {
    path: '/orgs/eggysh/repos',
    method: 'POST',
    body: {
      name: 'new-repo',
      auto_init: false,
      private: true,
      description: 'CLI created repo'
    }
  })
})

test('CLI supports version, help topics, and man page rendering without network', async () => {
  const out: string[] = []
  const err: string[] = []
  const io = {
    stdout: (line: string) => out.push(line),
    stderr: (line: string) => err.push(line),
    isInteractiveTty: false
  }

  assert.equal(await runCli(['version'], io), 0)
  assert.equal(out.at(-1), readPackageVersion())

  out.length = 0
  assert.equal(await runCli(['version', '--json'], io), 0)
  assert.equal(JSON.parse(out.join('\n')).version, readPackageVersion())

  out.length = 0
  assert.equal(await runCli(['help', 'create'], io), 0)
  assert.match(out.join('\n'), /--gitops-mode/)
  assert.match(out.join('\n'), /--eggy <slug\|none>/)
  assert.doesNotMatch(out.join('\n'), /--eggy-app/)

  out.length = 0
  assert.equal(await runCli(['help', 'push'], io), 0)
  assert.match(out.join('\n'), /eggy push \[options\]/)

  out.length = 0
  assert.equal(await runCli(['help', 'hotfix'], io), 0)
  assert.match(out.join('\n'), /eggy hotfix <slug\|fix\/slug> \[options\]/)

  out.length = 0
  assert.equal(await runCli(['man'], io), 0)
  assert.match(out.join('\n'), /EGGY\(1\)/)
  assert.match(renderPlainManPage(), /feat\/init-feat/)

  out.length = 0
  assert.equal(await runCli(['man', '--raw'], io), 0)
  assert.match(out.join('\n'), /^\.TH EGGY 1/)
  assert.match(readRawManPage(), /\.SH COMMANDS/)
})

test('Official shadcn preset codec & web-frontend scaffolding generate executable verify-design-system.mjs enforcing b44FiwNyC and custom presets', () => {
  assert.equal(validateProjectTypeInput('general'), 'general')
  assert.equal(validateProjectTypeInput('web-frontend'), 'web-frontend')
  assert.equal(validateProjectTypeInput('backend'), 'backend')
  assert.equal(validateProjectTypeInput('fullstack'), 'fullstack')
  assert.throws(() => validateProjectTypeInput('mobile-ios'), CliError)

  const defaults = createDefaultShadcnConfiguration()
  assert.equal(defaults.presetCode, DEFAULT_SHADCN_PRESET_CODE)
  assert.equal(defaults.rtl, false)
  assert.equal(defaults.pointer, true)
  assert.equal(defaults.monorepo, true)
  assert.equal(
    buildShadcnInitCommand(defaults),
    'pnpm dlx shadcn@latest init --preset b44FiwNyC --template next --monorepo --pointer'
  )

  const decoded = decodeShadcnPresetToken('b44FiwNyC')
  assert.equal(decoded.style, 'maia')
  assert.equal(decoded.theme, 'pink')
  assert.equal(decoded.chartColor, 'pink')
  assert.equal(decoded.font, 'outfit')
  assert.equal(decoded.resolvedHeading, 'outfit')
  assert.equal(
    encodeShadcnPresetToken({
      style: decoded.style,
      baseColor: decoded.baseColor,
      theme: decoded.theme,
      chartColor: decoded.chartColor,
      iconLibrary: decoded.iconLibrary,
      font: decoded.font,
      heading: decoded.resolvedHeading,
      radius: decoded.radius,
      menuAccent: decoded.menuAccent,
      menuColor: decoded.menuColor
    }),
    'b44FiwNyC'
  )

  assert.throws(() => decodeShadcnPresetToken('bzzzzzzzzz'), CliError)
  assert.throws(() => decodeShadcnPresetToken('a7'), CliError)
  assert.throws(() => validateShadcnConfiguration({ theme: 'neon' as never }), CliError)

  const webRoot = mkdtempSync(join(tmpdir(), 'eggy-tpl-web-'))
  try {
    const written = writeCommonScaffoldingFiles({
      localPath: webRoot,
      owner: 'mnrendra',
      repoName: 'studio-web',
      description: 'Web frontend repo.',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'web-frontend'
    })
    assert.equal(written.length, 58)
    assert.deepEqual(
      written,
      getScaffoldingPaths('actions', { projectType: 'web-frontend', monorepo: true })
    )
    assert.equal(existsSync(join(webRoot, 'eggy/FULLSTACK_APP_BLUEPRINT.md')), true)
    assert.equal(existsSync(join(webRoot, 'eggy/scaffolding/fullstack-ui-blocks.tsx')), true)
    assert.match(readFileSync(join(webRoot, 'CLAUDE.md'), 'utf8'), /@eggy\/DESIGN_SYSTEM\.md/)
    assert.match(readFileSync(join(webRoot, 'CLAUDE.md'), 'utf8'), /@eggy\/NEXTJS_BEST_PRACTICES\.md/)
    assert.match(readFileSync(join(webRoot, 'CLAUDE.md'), 'utf8'), /@eggy\/PRODUCTION_READINESS\.md/)
    assert.match(readFileSync(join(webRoot, 'GEMINI.md'), 'utf8'), /@eggy\/DESIGN_SYSTEM\.md/)
    assert.match(readFileSync(join(webRoot, 'AGENTS.md'), 'utf8'), /@eggy\/DESIGN_SYSTEM\.md/)

    // Execute all generated verifiers on clean scaffolding -> exits 0!
    const cleanProdOut = execFileSync(
      process.execPath,
      [join(webRoot, 'scripts/verify-production-readiness.mjs')],
      { cwd: webRoot, encoding: 'utf8' }
    )
    assert.match(cleanProdOut, /verified cleanly/)
    const cleanOut = execFileSync(
      process.execPath,
      [join(webRoot, 'scripts/verify-design-system.mjs')],
      { cwd: webRoot, encoding: 'utf8' }
    )
    assert.match(cleanOut, /verified cleanly/)
    const cleanNextOut = execFileSync(
      process.execPath,
      [join(webRoot, 'scripts/verify-nextjs-best-practices.mjs')],
      { cwd: webRoot, encoding: 'utf8' }
    )
    assert.match(cleanNextOut, /verified cleanly/)

    // Placing `"use client"` on `apps/web/app/page.tsx` MUST fail `verify-nextjs-best-practices.mjs`!
    mkdirSync(join(webRoot, 'apps/web/app'), { recursive: true })
    writeFileSync(
      join(webRoot, 'apps/web/app/page.tsx'),
      '"use client"\nexport default function BadClientPage() { return null }\n',
      'utf8'
    )
    assert.throws(
      () =>
        execFileSync(process.execPath, [join(webRoot, 'scripts/verify-nextjs-best-practices.mjs')], {
          cwd: webRoot,
          stdio: 'pipe'
        }),
      /Command failed/
    )

    // Introducing a forbidden raw `<button>`, hardcoded palette, or RTL class MUST fail verification!
    mkdirSync(join(webRoot, 'apps/web/components'), { recursive: true })
    writeFileSync(
      join(webRoot, 'apps/web/components/BadView.tsx'),
      'export function BadView() { return <button className="bg-pink-500 ps-4">Bad</button> }\n',
      'utf8'
    )
    assert.throws(
      () =>
        execFileSync(process.execPath, [join(webRoot, 'scripts/verify-design-system.mjs')], {
          cwd: webRoot,
          stdio: 'pipe'
        }),
      /Command failed/
    )
  } finally {
    rmSync(webRoot, { recursive: true, force: true })
  }

  // Test `backend` and `fullstack` scaffolding + executable `verify-backend-architecture.mjs`
  const backendDefaults = createDefaultBackendConfiguration()
  assert.equal(backendDefaults.framework, 'nestjs')
  assert.equal(backendDefaults.packageManager, 'pnpm')
  assert.equal(backendDefaults.monorepo, true)
  assert.equal(backendDefaults.database, 'postgres')
  assert.equal(backendDefaults.orm, 'prisma')
  assert.equal(backendDefaults.databaseProvider, 'supabase')
  assert.equal(backendDefaults.deployment, 'vercel')
  assert.equal(
    buildNestJsInitCommand(backendDefaults),
    'pnpm dlx @nestjs/cli@latest new apps/api --package-manager pnpm --strict --skip-git'
  )
  assert.throws(
    () => validateBackendConfiguration({ deployment: 'self-hosted' as never }),
    /currently provided deployment target: vercel, coolify/
  )

  const fullstackRoot = mkdtempSync(join(tmpdir(), 'eggy-tpl-fullstack-'))
  try {
    const writtenFullstack = writeCommonScaffoldingFiles({
      localPath: fullstackRoot,
      owner: 'mnrendra',
      repoName: 'studio-fullstack',
      description: 'Fullstack monorepo.',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'fullstack'
    })
    assert.deepEqual(
      writtenFullstack,
      getScaffoldingPaths('actions', { projectType: 'fullstack', monorepo: true })
    )
    const uiCheckOut = execFileSync(
      process.execPath,
      [join(fullstackRoot, 'scripts/verify-design-system.mjs')],
      { cwd: fullstackRoot, encoding: 'utf8' }
    )
    assert.match(uiCheckOut, /verified cleanly/)
    const backendCheckOut = execFileSync(
      process.execPath,
      [join(fullstackRoot, 'scripts/verify-backend-architecture.mjs')],
      { cwd: fullstackRoot, encoding: 'utf8' }
    )
    assert.match(backendCheckOut, /verified cleanly/)

    // Dropping a `package-lock.json` MUST fail `verify-backend-architecture.mjs` (pnpm-only enforcement)!
    writeFileSync(join(fullstackRoot, 'package-lock.json'), '{}\n', 'utf8')
    assert.throws(
      () =>
        execFileSync(
          process.execPath,
          [join(fullstackRoot, 'scripts/verify-backend-architecture.mjs')],
          { cwd: fullstackRoot, stdio: 'pipe' }
        ),
      /Command failed/
    )
  } finally {
    rmSync(fullstackRoot, { recursive: true, force: true })
  }
})

test('validateGitRemoteUrl enforces strict transport allowlist and runCli emits partial-progress recovery guidance on mid-workflow error', async () => {
  assert.equal(
    validateGitRemoteUrl('https://github.com/mnrendra/demo.git'),
    'https://github.com/mnrendra/demo.git'
  )
  assert.equal(
    validateGitRemoteUrl('git@github.com:mnrendra/demo.git'),
    'git@github.com:mnrendra/demo.git'
  )
  assert.equal(
    validateGitRemoteUrl('ssh://git@github.com/mnrendra/demo.git'),
    'ssh://git@github.com/mnrendra/demo.git'
  )
  assert.equal(
    validateGitRemoteUrl('http://127.0.0.1:4321/mnrendra/demo.git'),
    'http://127.0.0.1:4321/mnrendra/demo.git'
  )
  assert.equal(validateGitRemoteUrl('/tmp/local-bare-remote.git'), '/tmp/local-bare-remote.git')
  assert.equal(validateGitRemoteUrl('file:///tmp/local-bare-remote.git'), 'file:///tmp/local-bare-remote.git')

  for (const unsafeUrl of [
    'ext::sh -c touch% /tmp/pwn',
    'fd::12',
    'git://github.com/mnrendra/demo.git',
    'ftp://example.com/demo.git',
    'http://github.com/mnrendra/demo.git',
    'https://ghp_secretToken@github.com/mnrendra/demo.git'
  ]) {
    assert.throws(() => validateGitRemoteUrl(unsafeUrl), CliError, `Expected ${unsafeUrl} to throw`)
  }

  // Simulate partial remote failure AFTER repository creation (`POST /user/repos` succeeds, `PUT /contents/README.md` fails)
  const prevFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = String(input)
    const method = (init?.method || 'GET').toUpperCase()
    if (url.endsWith('/rate_limit')) {
      return Response.json({}, { status: 200 })
    }
    if (url.endsWith('/graphql')) {
      return Response.json({ data: { viewer: { login: 'mnrendra' } } }, { status: 200 })
    }
    if (url.endsWith('/user')) {
      return Response.json(
        { id: 1, node_id: 'U_1', login: 'mnrendra', name: 'Rendra', type: 'User' },
        { status: 200, headers: { 'x-oauth-scopes': 'repo, read:org, workflow' } }
      )
    }
    if (url.endsWith('/users/mnrendra')) {
      return Response.json({ id: 1, login: 'mnrendra', type: 'User' }, { status: 200 })
    }
    if (url.endsWith('/repos/mnrendra/partial-fail-repo') && method === 'GET') {
      return Response.json({ message: 'Not Found' }, { status: 404 })
    }
    if (url.endsWith('/user/repos') && method === 'POST') {
      return Response.json(
        {
          id: 777,
          node_id: 'R_777',
          name: 'partial-fail-repo',
          full_name: 'mnrendra/partial-fail-repo',
          private: false,
          html_url: 'https://github.com/mnrendra/partial-fail-repo',
          clone_url: 'https://github.com/mnrendra/partial-fail-repo.git',
          ssh_url: 'git@github.com:mnrendra/partial-fail-repo.git'
        },
        { status: 201 }
      )
    }
    if (url.includes('/contents/README.md') && method === 'PUT') {
      return Response.json({ message: 'Simulated GitHub Contents API 500' }, { status: 500 })
    }
    return Response.json({}, { status: 200 })
  }

  const workRoot = mkdtempSync(join(tmpdir(), 'eggy-partial-recovery-'))
  try {
    const stderrLines: string[] = []
    const code = await runCli(['create', 'partial-fail-repo', '--yes', '--eggy', 'none'], {
      cwd: workRoot,
      stdout: () => {},
      stderr: (line) => stderrLines.push(line),
      env: {
        GITHUB_API_URL: 'https://api.github.com',
        GITHUB_STATUS_URL: ''
      },
      exec: (cmd) => `${cmd} version 2.40.0`,
      readGhCliToken: () => 'gho_mockRecoveryToken0123456789abcdef'
    })
    assert.equal(code, 1)
    const combinedErr = stderrLines.join('\n')
    assert.match(combinedErr, /Partial progress notice: GitHub repository 'mnrendra\/partial-fail-repo'/)
    assert.match(combinedErr, /Completed stages: repository-created -> security-settings -> tag-rulesets/)
    assert.match(combinedErr, /git clone https:\/\/github\.com\/mnrendra\/partial-fail-repo\.git/)
  } finally {
    globalThis.fetch = prevFetch
    rmSync(workRoot, { recursive: true, force: true })
  }
})

test('eggy create supports International (Meta + Telnyx/Twilio/Vonage/AWS) and Indonesian (+62 Zenziva) WhatsApp & SMS Gateway scaffolding presets', () => {
  const intlRoot = mkdtempSync(join(tmpdir(), 'eggy-msg-intl-'))
  const idRoot = mkdtempSync(join(tmpdir(), 'eggy-msg-id-'))
  try {
    // 1. International US/EU SaaS preset: Meta WhatsApp Cloud + Telnyx SMS + geo-smart routing
    writeCommonScaffoldingFiles({
      localPath: intlRoot,
      owner: 'eggysh',
      repoName: 'global-saas',
      description: 'International SaaS.',
      mainBranch: 'main',
      devBranch: 'development',
      botReviewer: 'coderabbit',
      mode: 'app',
      projectType: 'fullstack',
      stack: {
        botProtection: 'turnstile',
        uptime: 'betterstack',
        analytics: 'posthog',
        cache: 'upstash-redis',
        queue: 'inngest',
        billing: 'polar',
        storage: 'cloudflare-r2',
        e2e: 'playwright',
        whatsappGateway: 'meta-cloud',
        smsGateway: 'telnyx',
        messagingRouting: 'geo-smart'
      }
    })
    const intlEnv = readFileSync(join(intlRoot, '.env.example'), 'utf8')
    assert.ok(intlEnv.includes('MESSAGING_ROUTING_STRATEGY=geo-smart'))
    assert.ok(intlEnv.includes('WHATSAPP_PHONE_NUMBER_ID='))
    assert.ok(intlEnv.includes('TELNYX_API_KEY='))

    const intlBlueprint = readFileSync(
      join(intlRoot, 'eggy/scaffolding/integrations-blueprint.ts'),
      'utf8'
    )
    assert.ok(intlBlueprint.includes('validateInternationalPhoneE164'))
    assert.ok(intlBlueprint.includes('resolveGeoSmartChannelCascade'))
    assert.ok(intlBlueprint.includes('verifyPhoneOtpHmac'))

    const intlUnitTest = readFileSync(
      join(intlRoot, 'eggy/scaffolding/unit-and-ui.test.ts'),
      'utf8'
    )
    assert.ok(
      intlUnitTest.includes(
        'Global + Regional 3-channel (WhatsApp + Telegram + SMS) E.164 smart validation'
      )
    )

    // 2. Indonesian (+62) preset: Meta WhatsApp Cloud + Zenziva Direct-Bind + whatsapp-first routing
    writeCommonScaffoldingFiles({
      localPath: idRoot,
      owner: 'eggysh',
      repoName: 'indo-saas',
      description: 'Indonesian SaaS.',
      mainBranch: 'main',
      devBranch: 'development',
      botReviewer: 'coderabbit',
      mode: 'app',
      projectType: 'fullstack',
      stack: {
        botProtection: 'turnstile',
        uptime: 'betterstack',
        analytics: 'posthog',
        cache: 'upstash-redis',
        queue: 'inngest',
        billing: 'polar',
        storage: 'cloudflare-r2',
        e2e: 'playwright',
        whatsappGateway: 'meta-cloud',
        smsGateway: 'zenziva',
        messagingRouting: 'whatsapp-first'
      }
    })
    const idEnv = readFileSync(join(idRoot, '.env.example'), 'utf8')
    assert.ok(idEnv.includes('MESSAGING_ROUTING_STRATEGY=whatsapp-first'))
    assert.ok(idEnv.includes('WHATSAPP_PHONE_NUMBER_ID='))
    assert.ok(idEnv.includes('SMS_PROVIDER=zenziva'))
    assert.ok(idEnv.includes('ZENZIVA_USERKEY='))
    assert.ok(idEnv.includes('ZENZIVA_MASKING=false'))

    // 3. Custom BYO SMS Provider (`custom-webhook`) & regional default resolver (Indonesia -> zenziva, Non-Indonesia -> twilio)
    assert.equal(
      resolveDefaultSmsGatewayForRegion('fullstack', { timeZone: 'Asia/Jakarta' }),
      'zenziva'
    )
    assert.equal(
      resolveDefaultSmsGatewayForRegion('fullstack', { timeZone: 'America/New_York' }),
      'twilio'
    )

    const customRoot = join(idRoot, 'custom-sms')
    writeCommonScaffoldingFiles({
      localPath: customRoot,
      owner: 'eggysh',
      repoName: 'custom-sms-saas',
      description: 'Custom SMS SaaS.',
      mainBranch: 'main',
      devBranch: 'development',
      botReviewer: 'coderabbit',
      mode: 'app',
      projectType: 'fullstack',
      stack: {
        botProtection: 'turnstile',
        uptime: 'betterstack',
        analytics: 'posthog',
        cache: 'upstash-redis',
        queue: 'inngest',
        billing: 'polar',
        storage: 'cloudflare-r2',
        e2e: 'playwright',
        whatsappGateway: 'meta-cloud',
        smsGateway: 'custom-webhook',
        messagingRouting: 'geo-smart'
      }
    })
    const customEnv = readFileSync(join(customRoot, '.env.example'), 'utf8')
    assert.ok(customEnv.includes('SMS_PROVIDER=custom-webhook'))
    assert.ok(customEnv.includes('MESSAGING_WEBHOOK_URL='))
    assert.ok(customEnv.includes('MESSAGING_WEBHOOK_SECRET='))
    assert.equal(
      customEnv.includes('TELEGRAM_PROVIDER=telegram-bot'),
      false,
      'Telegram defaults to none for general user scaffolding unless opted in'
    )
    const customFeaturesMd = readFileSync(join(customRoot, 'eggy/FEATURES_SETUP.md'), 'utf8')
    assert.ok(customFeaturesMd.includes('Custom SMS Provider'))

    // 4. Official Telegram Gateway API option (`telegramGateway: 'telegram-gateway'`)
    const tgGwRoot = join(idRoot, 'telegram-gateway-app')
    writeCommonScaffoldingFiles({
      localPath: tgGwRoot,
      owner: 'eggysh',
      repoName: 'tg-gateway-saas',
      description: 'Telegram Gateway SaaS.',
      mainBranch: 'main',
      devBranch: 'development',
      botReviewer: 'coderabbit',
      mode: 'app',
      projectType: 'fullstack',
      stack: {
        botProtection: 'turnstile',
        uptime: 'betterstack',
        analytics: 'posthog',
        cache: 'upstash-redis',
        queue: 'inngest',
        billing: 'polar',
        storage: 'cloudflare-r2',
        e2e: 'playwright',
        whatsappGateway: 'meta-cloud',
        telegramGateway: 'telegram-gateway',
        smsGateway: 'twilio',
        messagingRouting: 'geo-smart'
      }
    })
    const tgGwEnv = readFileSync(join(tgGwRoot, '.env.example'), 'utf8')
    assert.ok(tgGwEnv.includes('TELEGRAM_PROVIDER=telegram-gateway'))
    assert.ok(tgGwEnv.includes('TELEGRAM_GATEWAY_TOKEN='))
  } finally {
    rmSync(intlRoot, { recursive: true, force: true })
    rmSync(idRoot, { recursive: true, force: true })
  }
})

test('All 7 Primary Project Types generate 100% runnable apps passing all verifiers + unit/UI tests, optional multi-env domains, smart phone normalizer, Cookie Dialog, and npmjs.com SLSA provenance', () => {
  // 1. Multi-env domain & smart E.164 phone helpers
  assert.deepEqual(resolveMultiEnvDomains('https://eggy.app/'), {
    production: 'eggy.app',
    staging: 'stg.eggy.app',
    development: 'dev.eggy.app'
  })
  assert.deepEqual(resolveMultiEnvDomains('https://docs.eggy.sh/'), {
    production: 'docs.eggy.sh',
    staging: 'docs-stg.eggy.sh',
    development: 'docs-dev.eggy.sh'
  })
  assert.deepEqual(resolveMultiEnvDomains('https://api.startupku.co.id'), {
    production: 'api.startupku.co.id',
    staging: 'api-stg.startupku.co.id',
    development: 'api-dev.startupku.co.id'
  })
  assert.equal(resolveMultiEnvDomains(''), null)
  assert.equal(normalizeOptionalPhoneE164('0812 3456 7890', true), '+6281234567890')
  assert.equal(normalizeOptionalPhoneE164('0812-3456-7890', true), '+6281234567890')
  assert.equal(normalizeOptionalPhoneE164('+1 415 555 2671', false), '+14155552671')
  assert.equal(normalizeOptionalPhoneE164('', true), '')

  assert.deepEqual(EGGY_PRIMARY_PROJECT_TYPES, [
    'fullstack',
    'frontend',
    'backend',
    'mobile',
    'desktop',
    'cli',
    'npm-library',
    'docker',
    'github-app',
    'github-action'
  ])

  const cleanChildTestEnv: NodeJS.ProcessEnv = { ...process.env }
  delete cleanChildTestEnv.NODE_TEST_CONTEXT
  const root = mkdtempSync(join(tmpdir(), 'eggy-7-types-'))
  try {
    for (const pt of EGGY_PRIMARY_PROJECT_TYPES) {
      const projDir = join(root, pt)
      mkdirSync(projDir, { recursive: true })
      const hasWeb = projectHasWebFrontend(pt)
      const hasApi = projectHasBackend(pt)
      const shadcn = hasWeb ? createDefaultShadcnConfiguration() : undefined
      const backend = hasApi ? createDefaultBackendConfiguration() : undefined
      const auth = createDefaultAuthFeatureConfiguration(pt)
      const email = createDefaultEmailFeatureConfiguration(pt)
      const monitoring = createDefaultMonitoringFeatureConfiguration(pt)
      const stack = createDefaultStackFeatureConfiguration(pt, { timeZone: 'Asia/Jakarta' })

      writeCommonScaffoldingFiles({
        localPath: projDir,
        owner: 'mnrendra',
        repoName: `app-${pt}`,
        description: `Runnable ${pt} project`,
        mainBranch: 'main',
        devBranch: 'dev',
        mode: 'app',
        projectType: pt,
        shadcn,
        backend,
        auth,
        email,
        monitoring,
        stack,
        domains: {
          production: 'demo.app',
          staging: 'stg.demo.app',
          development: 'dev.demo.app'
        }
      })

      const runnableFiles = writeRunnableProjectFiles({
        localPath: projDir,
        owner: 'mnrendra',
        repoName: `app-${pt}`,
        description: `Runnable ${pt} project`,
        mainBranch: 'main',
        devBranch: 'dev',
        projectType: pt,
        shadcn,
        backend,
        auth,
        email,
        monitoring,
        stack,
        isIndonesianRegion: true,
        defaultPhoneE164: '+6281234567890',
        domains: {
          production: 'demo.app',
          staging: 'stg.demo.app',
          development: 'dev.demo.app'
        }
      })
      assert.ok(runnableFiles.length > 0, `Expected runnable files for ${pt}`)

      // Every project type MUST pass verify-production-readiness.mjs
      const prodOut = execFileSync(
        process.execPath,
        [join(projDir, 'scripts/verify-production-readiness.mjs')],
        { cwd: projDir, encoding: 'utf8' }
      )
      assert.match(prodOut, /verified cleanly/)

      if (hasWeb) {
        const uiOut = execFileSync(
          process.execPath,
          [join(projDir, 'scripts/verify-design-system.mjs')],
          { cwd: projDir, encoding: 'utf8' }
        )
        assert.match(uiOut, /verified cleanly/)

        const nextOut = execFileSync(
          process.execPath,
          [join(projDir, 'scripts/verify-nextjs-best-practices.mjs')],
          { cwd: projDir, encoding: 'utf8' }
        )
        assert.match(nextOut, /verified cleanly/)

        // Verify optional non-blocking bottom-right Cookie Confirmation Dialog + general-purpose Profile (no GitHub/Telegram default, 3 switches OFF)
        const cookieComp = readFileSync(
          join(projDir, 'apps/web/components/cookie-consent-dialog.tsx'),
          'utf8'
        )
        assert.ok(cookieComp.includes('eggy_cookie_consent'))
        assert.ok(cookieComp.includes('modal={false}'))
        assert.ok(cookieComp.includes('eggy:cookie-consent-open'))
        assert.ok(cookieComp.includes('fallbackOnly'))

        const siteLegalFooterComp = readFileSync(
          join(projDir, 'apps/web/components/site-legal-footer.tsx'),
          'utf8'
        )
        assert.ok(siteLegalFooterComp.includes('openCookieConsentPreferencesDialog'))
        assert.ok(siteLegalFooterComp.includes('aria-label="Cookie preferences"'))
        assert.match(siteLegalFooterComp, />\s*Cookie\s*<\/a>/)
        assert.match(siteLegalFooterComp, />\s*Docs\s*<\/a>/)
        assert.match(siteLegalFooterComp, />\s*Support\s*<\/a>/)
        assert.match(siteLegalFooterComp, />\s*Status\s*<\/a>/)
        assert.ok(siteLegalFooterComp.includes('FeedbackActionLink'))
        assert.equal(siteLegalFooterComp.includes('Cookie Preferences'), false)
        assert.equal(siteLegalFooterComp.includes('>Studio<'), false)

        const legalFooterComp = readFileSync(
          join(projDir, 'apps/web/components/legal-footer.tsx'),
          'utf8'
        )
        assert.ok(legalFooterComp.includes('SiteLegalFooter'))

        const profileView = readFileSync(
          join(projDir, 'apps/web/components/profile-view.tsx'),
          'utf8'
        )
        assert.ok(profileView.includes('Google'))
        assert.equal(profileView.includes('Connect @eggyshbot'), false)

        const webTestOut = execFileSync(
          process.execPath,
          [
            '--test',
            join(projDir, 'packages/core/test/core.test.mjs'),
            join(projDir, 'apps/web/test/ui-surface.test.mjs')
          ],
          { cwd: projDir, env: cleanChildTestEnv, encoding: 'utf8' }
        )
        assert.ok(webTestOut.length > 0)
      }

      if (hasApi) {
        const apiOut = execFileSync(
          process.execPath,
          [join(projDir, 'scripts/verify-backend-architecture.mjs')],
          { cwd: projDir, encoding: 'utf8' }
        )
        assert.match(apiOut, /verified cleanly/)
        const apiTestPath = existsSync(join(projDir, 'apps/api/test/api.test.mjs'))
          ? join(projDir, 'apps/api/test/api.test.mjs')
          : join(projDir, 'test/api.test.mjs')
        const apiTestOut = execFileSync(process.execPath, ['--test', apiTestPath], {
          cwd: projDir,
          env: cleanChildTestEnv,
          encoding: 'utf8'
        })
        assert.ok(apiTestOut.length > 0)
      }

      if (projectPublishesNpmPackage(pt)) {
        const pkgYml = readFileSync(join(projDir, '.github/workflows/package.yml'), 'utf8')
        assert.doesNotMatch(pkgYml, /registry-url:\s*["']?https:\/\/registry\.npmjs\.org/)
        assert.match(pkgYml, /\/\/registry\.npmjs\.org\/:_/)
        assert.match(pkgYml, /npm publish "\$TARBALL_PATH" --provenance --access public/)
        const libTestOut = execFileSync(
          process.execPath,
          ['--test', join(projDir, 'test/index.test.mjs')],
          { cwd: projDir, env: cleanChildTestEnv, encoding: 'utf8' }
        )
        assert.ok(libTestOut.length > 0)
      }

      if (pt === 'github-action' || pt === 'github-app') {
        const mktOut = execFileSync(
          process.execPath,
          [join(projDir, 'scripts/verify-marketplace-readiness.mjs')],
          { cwd: projDir, encoding: 'utf8' }
        )
        assert.match(mktOut, /Verified 100% GitHub Marketplace readiness/i)
        const ghTestFile =
          pt === 'github-action' ? 'test/action.test.mjs' : 'test/github-app.test.mjs'
        const ghTestOut = execFileSync(
          process.execPath,
          ['--test', join(projDir, ghTestFile)],
          { cwd: projDir, env: cleanChildTestEnv, encoding: 'utf8' }
        )
        assert.ok(ghTestOut.length > 0)
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('Audit Regression: Starter App HMAC session/2FA/CSRF/rate-limit hardening, lowercase npm-library name, Mobile WebView origin lock, Tauri v2 scaffold, SSH symlink rejection, Conventional Commit initial title, & Ruleset specs', () => {
  // 1. Initial commit title governance guard
  assert.equal(validateInitialCommitTitle('chore: init commit'), 'chore: init commit')
  assert.equal(validateInitialCommitTitle('feat(core): bootstrap sdk'), 'feat(core): bootstrap sdk')
  assert.throws(() => validateInitialCommitTitle('Initial commit'), CliError)

  // 2. SSH public/private key symlink guard
  const sshTmp = mkdtempSync(join(tmpdir(), 'eggy-ssh-symlink-'))
  try {
    const outsidePub = join(sshTmp, 'outside.pub')
    const outsidePriv = join(sshTmp, 'outside')
    writeFileSync(outsidePub, 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMockKey test@eggy.example\n', 'utf8')
    writeFileSync(outsidePriv, 'PRIVATE\n', 'utf8')
    const sshSub = join(sshTmp, 'dot-ssh')
    mkdirSync(sshSub, { recursive: true })

    // Orphaned .pub without companion private key -> rejected
    writeFileSync(
      join(sshSub, 'id_ed25519.pub'),
      'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMockKey test@eggy.example\n',
      'utf8'
    )
    assert.equal(findLocalSshPublicKeyCandidate(sshSub), null)

    // Symlinked private key -> rejected
    symlinkSync(outsidePriv, join(sshSub, 'id_ed25519'))
    assert.equal(findLocalSshPublicKeyCandidate(sshSub), null)
    rmSync(join(sshSub, 'id_ed25519'))
    rmSync(join(sshSub, 'id_ed25519.pub'))

    // Symlinked .pub key -> rejected
    writeFileSync(join(sshSub, 'id_ed25519'), 'PRIVATE\n', 'utf8')
    symlinkSync(outsidePub, join(sshSub, 'id_ed25519.pub'))
    assert.equal(findLocalSshPublicKeyCandidate(sshSub), null)
    rmSync(join(sshSub, 'id_ed25519.pub'))

    // Regular keypair -> accepted
    writeFileSync(
      join(sshSub, 'id_ed25519.pub'),
      'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMockKey test@eggy.example\n',
      'utf8'
    )
    assert.equal(
      findLocalSshPublicKeyCandidate(sshSub)?.pubPath,
      join(sshSub, 'id_ed25519.pub')
    )
  } finally {
    rmSync(sshTmp, { recursive: true, force: true })
  }

  // 3. Per-check integration specs & Organization bootstrap 0-approval override on `dev`
  const bootstrapRules = buildRulesetPayloads({
    mode: 'organization',
    botReviewer: 'coderabbit',
    mainBranch: 'main',
    devBranch: 'dev',
    eggyAppId: 6149935,
    devRequiredApprovalsOverride: 0,
    requiredStatusCheckSpecs: [
      { context: 'test', integrationId: GITHUB_ACTIONS_INTEGRATION_ID },
      { context: 'validate', integrationId: 6149935 }
    ]
  }) as Array<{
    rules: Array<{ type: string; parameters?: Record<string, unknown> }>
  }>
  const [orgMainRule, orgDevBootstrapRule] = bootstrapRules
  assert.equal(
    orgMainRule?.rules.find((r) => r.type === 'pull_request')?.parameters
      ?.required_approving_review_count,
    1
  )
  assert.equal(
    orgDevBootstrapRule?.rules.find((r) => r.type === 'pull_request')?.parameters
      ?.required_approving_review_count,
    0,
    'Organization dev ruleset temporarily allows 0 human approvals during PR #1 bootstrap'
  )
  assert.deepEqual(
    orgDevBootstrapRule?.rules.find((r) => r.type === 'required_status_checks')?.parameters
      ?.required_status_checks,
    [
      { context: 'test', integration_id: GITHUB_ACTIONS_INTEGRATION_ID },
      { context: 'validate', integration_id: 6149935 }
    ]
  )

  // 4. Verify Starter App security hardening, uppercase npm-library lowercase normalization, Mobile WebView lock, & complete Tauri v2 scaffold
  const auditDir = mkdtempSync(join(tmpdir(), 'eggy-starter-sec-audit-'))
  try {
    const fsDir = join(auditDir, 'fullstack')
    writeRunnableProjectFiles({
      localPath: fsDir,
      owner: 'MuhammadRendra',
      repoName: 'SecureApp',
      description: 'Audited fullstack app',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'fullstack',
      domains: {
        production: 'secure.app',
        staging: 'stg.secure.app',
        development: 'dev.secure.app'
      }
    })
    const sessionSrv = readFileSync(join(fsDir, 'apps/web/lib/session-server.ts'), 'utf8')
    assert.ok(sessionSrv.includes('verifyHmacSessionToken'))
    assert.ok(sessionSrv.includes('PENDING_2FA_COOKIE_NAME'))
    assert.equal(sessionSrv.includes('starter_session_active'), false)

    const coreIndex = readFileSync(join(fsDir, 'packages/core/src/index.ts'), 'utf8')
    assert.ok(coreIndex.includes('function decodeTotpBase32(rawSecret: string): Buffer | null'))
    assert.ok(coreIndex.includes('if (idx < 0) return null'))
    assert.ok(coreIndex.includes('if (!keyBuf || keyBuf.length === 0)'))
    assert.ok(coreIndex.includes('timingSafeEqual(candidateBuf, cleanBuf)'))

    const authRoute = readFileSync(join(fsDir, 'apps/web/app/api/auth/[action]/route.ts'), 'utf8')
    assert.ok(authRoute.includes('issuePendingTwoFactorCookie'))
    assert.ok(authRoute.includes('verifyTotpCode'))
    assert.ok(authRoute.includes('isSameOriginRequest'))
    assert.equal(authRoute.includes('starter_session_active'), false)

    const profileRoute = readFileSync(
      join(fsDir, 'apps/web/app/api/profile/[action]/route.ts'),
      'utf8'
    )
    assert.ok(profileRoute.includes('requireAuthenticatedSession'))
    assert.ok(profileRoute.includes("action === 'totp-disable'"))
    assert.equal(profileRoute.includes('Object.assign('), false)
    assert.equal(profileRoute.includes('sandboxCode'), false)

    const webPkg = JSON.parse(readFileSync(join(fsDir, 'apps/web/package.json'), 'utf8')) as {
      dependencies: Record<string, string>
      devDependencies: Record<string, string>
    }
    assert.equal(webPkg.dependencies.next, '^16.4.6')
    assert.equal(webPkg.dependencies.react, '^19.3.1')
    assert.ok(webPkg.devDependencies['@types/react'])
    assert.ok(webPkg.devDependencies['@types/node'])

    const apiFactory = readFileSync(join(fsDir, 'apps/api/src/app.factory.ts'), 'utf8')
    assert.ok(apiFactory.includes('SAFE_REQUEST_ID_RE'))
    assert.ok(apiFactory.includes('MAX_BODY_BYTES'))

    // Verify 100% lowercase workspace name, concurrent dev runner, & zero-manual-copy OAuth PKCE callback route
    const rootWsPkg = JSON.parse(readFileSync(join(fsDir, 'package.json'), 'utf8')) as {
      name: string
      scripts: Record<string, string>
    }
    assert.equal(rootWsPkg.name, 'secureapp-workspace')
    assert.equal(rootWsPkg.scripts.dev, 'node scripts/dev-fullstack.mjs')
    assert.equal(existsSync(join(fsDir, 'scripts/dev-fullstack.mjs')), true)
    assert.equal(
      existsSync(join(fsDir, 'apps/web/app/api/auth/callback/[provider]/route.ts')),
      true
    )

    // Verify Tailwind v4 @source and Next.js 16 Turbopack dev cache guards prevent HMR reload loops
    const fsGlobalsCss = readFileSync(join(fsDir, 'packages/ui/src/styles/globals.css'), 'utf8')
    assert.ok(fsGlobalsCss.includes('@source "../../../../apps/*/app/**/*.{ts,tsx}";'))
    assert.ok(fsGlobalsCss.includes('@source "../../../../apps/*/components/**/*.{ts,tsx}";'))
    assert.ok(fsGlobalsCss.includes('[data-slot="table-container"]'))
    assert.ok(fsGlobalsCss.includes('[data-slot="card-content"]:where(.grid)'))
    assert.equal(fsGlobalsCss.includes('apps/web/**/*.{ts,tsx}'), false)
    assert.equal(fsGlobalsCss.includes('apps/**/*.{ts,tsx}'), false)
    const fsNextCfg = readFileSync(join(fsDir, 'apps/web/next.config.ts'), 'utf8')
    assert.ok(fsNextCfg.includes('turbopackFileSystemCacheForDev: false'))

    // Standalone backend uppercase repoName -> strict lowercase package name
    const beStandaloneDir = join(auditDir, 'backend-standalone')
    writeRunnableProjectFiles({
      localPath: beStandaloneDir,
      owner: 'MuhammadRendra',
      repoName: 'EnterpriseAPI',
      description: 'Standalone API',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'backend',
      backend: { monorepo: false },
      shadcn: { monorepo: false }
    })
    const bePkg = JSON.parse(readFileSync(join(beStandaloneDir, 'package.json'), 'utf8')) as {
      name: string
    }
    assert.equal(bePkg.name, 'enterpriseapi')

    // Uppercase owner/repo for `npm-library` -> strict lowercase `@owner/repo` + OIDC `.npmrc` token cleanup
    const libDir = join(auditDir, 'npm-lib')
    writeCommonScaffoldingFiles({
      localPath: libDir,
      owner: 'MuhammadRendra',
      repoName: 'MyAwesomeSDK',
      description: 'SDK',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'npm-library'
    })
    writeRunnableProjectFiles({
      localPath: libDir,
      owner: 'MuhammadRendra',
      repoName: 'MyAwesomeSDK',
      description: 'SDK',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'npm-library'
    })
    const libPkg = JSON.parse(readFileSync(join(libDir, 'package.json'), 'utf8')) as {
      name: string
    }
    assert.equal(libPkg.name, '@muhammadrendra/myawesomesdk')
    const pkgWorkflow = readFileSync(join(libDir, '.github/workflows/package.yml'), 'utf8')
    assert.ok(pkgWorkflow.includes('unset NODE_AUTH_TOKEN'))

    // Mobile WebView strict single-origin whitelist
    const mobDir = join(auditDir, 'mobile')
    writeRunnableProjectFiles({
      localPath: mobDir,
      owner: 'mnrendra',
      repoName: 'mob-app',
      description: 'Mobile',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'mobile',
      domains: { production: 'mob.app' }
    })
    const mobApp = readFileSync(join(mobDir, 'apps/mobile/App.tsx'), 'utf8')
    assert.ok(mobApp.includes('originWhitelist={[ALLOWED_ORIGIN]}'))
    assert.ok(mobApp.includes('Linking.openURL'))
    assert.equal(mobApp.includes('https://*'), false)

    // Desktop Tauri v2 complete Cargo + capability + local frontendDist + doctor script
    const deskDir = join(auditDir, 'desktop')
    writeRunnableProjectFiles({
      localPath: deskDir,
      owner: 'mnrendra',
      repoName: 'desk-app',
      description: 'Desktop',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'desktop',
      domains: { production: 'desk.app' }
    })
    assert.equal(existsSync(join(deskDir, 'apps/desktop/src-tauri/Cargo.toml')), true)
    assert.equal(existsSync(join(deskDir, 'apps/desktop/src-tauri/src/main.rs')), true)
    assert.equal(existsSync(join(deskDir, 'apps/desktop/src-tauri/capabilities/default.json')), true)
    assert.equal(existsSync(join(deskDir, 'apps/desktop/scripts/doctor.mjs')), true)
    assert.equal(existsSync(join(mobDir, 'apps/mobile/scripts/doctor.mjs')), true)
    const tauriConf = JSON.parse(
      readFileSync(join(deskDir, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8')
    ) as { build: { frontendDist: string } }
    assert.equal(tauriConf.build.frontendDist, '../dist')
  } finally {
    rmSync(auditDir, { recursive: true, force: true })
  }
})

test('TODO 1, TODO 7, & TODO 8 hardening: create eager validation & enriched dry-run plan, version --verbose/--doctor/strict args, and help --all/--json/typo suggestions/safe logout --help', async () => {
  // 1. TODO 1: validateBotAssigneeInput + enriched `eggy create --dry-run` plan + eager pre-network validation
  assert.equal(validateBotAssigneeInput(''), '')
  assert.equal(validateBotAssigneeInput('none'), 'none')
  assert.equal(validateBotAssigneeInput('eggy-bot[bot]'), 'eggy-bot[bot]')
  assert.throws(() => validateBotAssigneeInput('evil;rm -rf /'), CliError)

  const dryOut: string[] = []
  const dryErr: string[] = []
  const dryCode = await runCli(
    [
      'create',
      'mnrendra/plan-preview',
      '--project-type',
      'fullstack',
      '--domain',
      'acme.io',
      '--dry-run',
      '--json'
    ],
    {
      stdout: (l) => dryOut.push(l),
      stderr: (l) => dryErr.push(l)
    }
  )
  assert.equal(dryCode, 0, dryErr.join('\n'))
  const dryJson = JSON.parse(dryOut.join('\n')) as {
    dry_run: boolean
    payload: { auto_init: boolean }
    plan: {
      project_type: string
      main_branch: string
      dev_branch: string
      domains: { production: string; staging: string; development: string }
    }
  }
  assert.equal(dryJson.dry_run, true)
  assert.equal(dryJson.payload.auto_init, false)
  assert.equal(dryJson.plan.project_type, 'fullstack')
  assert.equal(dryJson.plan.main_branch, 'main')
  assert.equal(dryJson.plan.dev_branch, 'dev')
  assert.equal(dryJson.plan.domains.production, 'acme.io')
  assert.equal(dryJson.plan.domains.staging, 'stg.acme.io')

  const badBotErr: string[] = []
  assert.equal(
    await runCli(['create', 'bad-bot', '--bot-assignee', 'bad actor!', '--dry-run'], {
      stdout: () => {},
      stderr: (l) => badBotErr.push(l)
    }),
    1
  )
  assert.match(badBotErr.join('\n'), /Invalid --bot-assignee/)

  // 2. TODO 7: `eggy version` strict flags, `--verbose`, and `--doctor`
  const vBogusErr: string[] = []
  assert.equal(
    await runCli(['version', '--unknown-flag'], {
      stdout: () => {},
      stderr: (l) => vBogusErr.push(l)
    }),
    1
  )
  assert.match(vBogusErr.join('\n'), /Unknown option/)

  const vDocOut: string[] = []
  const vDocCode = await runCli(['version', '--doctor', '--json'], {
    exec: (bin) => `${bin} version 2.50.0\n`,
    stdout: (l) => vDocOut.push(l),
    stderr: () => {}
  })
  assert.equal(vDocCode, 0)
  const vDocJson = JSON.parse(vDocOut.join('\n')) as {
    healthy: boolean
    nodeCompatible: boolean
    tools: { git: string; gh: string }
  }
  assert.equal(vDocJson.healthy, true)
  assert.equal(vDocJson.nodeCompatible, true)
  assert.match(vDocJson.tools.git, /git version/)
  assert.match(vDocJson.tools.gh, /gh version/)

  const vFailErr: string[] = []
  assert.equal(
    await runCli(['version', '--doctor'], {
      exec: (bin) => {
        if (bin === 'gh') throw new Error('ENOENT')
        return 'git version 2.50.0\n'
      },
      stdout: () => {},
      stderr: (l) => vFailErr.push(l)
    }),
    1
  )
  assert.match(vFailErr.join('\n'), /Required binary 'gh'/)

  // 3. TODO 8: `eggy help` rich docs for all 19 commands, `--all`, `--json`, typo suggestions, & non-destructive `eggy logout --help`
  for (const cmdTopic of ['init', 'status', 'sync', 'rollback', 'login', 'whoami', 'logout', 'daemon', 'prod']) {
    const topicOut: string[] = []
    assert.equal(
      await runCli(['help', cmdTopic], { stdout: (l) => topicOut.push(l), stderr: () => {} }),
      0
    )
    assert.match(topicOut.join('\n'), /Description:/)
    assert.match(topicOut.join('\n'), /Examples:/)
  }

  const allHelpOut: string[] = []
  assert.equal(
    await runCli(['help', '--all'], { stdout: (l) => allHelpOut.push(l), stderr: () => {} }),
    0
  )
  assert.match(allHelpOut.join('\n'), /COMMAND: eggy create/)
  assert.match(allHelpOut.join('\n'), /COMMAND: eggy production/)
  assert.match(allHelpOut.join('\n'), /COMMAND: eggy coolify/)

  const jsonHelpOut: string[] = []
  assert.equal(
    await runCli(['help', '--json'], { stdout: (l) => jsonHelpOut.push(l), stderr: () => {} }),
    0
  )
  const jsonHelp = JSON.parse(jsonHelpOut.join('\n')) as {
    cli: string
    topic: string
    commands: Array<{ command: string }>
  }
  assert.equal(jsonHelp.cli, 'eggy')
  assert.equal(jsonHelp.topic, 'root')
  assert.ok(jsonHelp.commands.length >= 19)

  const typoHelpErr: string[] = []
  assert.equal(
    await runCli(['help', 'relase'], { stdout: () => {}, stderr: (l) => typoHelpErr.push(l) }),
    1
  )
  assert.match(typoHelpErr.join('\n'), /Did you mean 'release'\?/)

  const typoCmdErr: string[] = []
  assert.equal(
    await runCli(['relase'], { stdout: () => {}, stderr: (l) => typoCmdErr.push(l) }),
    1
  )
  assert.match(typoCmdErr.join('\n'), /Did you mean 'eggy release'\?/)

  // `eggy logout --help` MUST display help and NEVER delete existing `~/.config/eggy/credentials.json`!
  const fakeHome = mkdtempSync(join(tmpdir(), 'eggy-logout-help-'))
  try {
    const cfgDir = join(fakeHome, '.config', 'eggy')
    mkdirSync(cfgDir, { recursive: true })
    const credsFile = join(cfgDir, 'credentials.json')
    writeFileSync(credsFile, '{"token":"keep-me"}\n', { mode: 0o600 })
    const loOut: string[] = []
    assert.equal(
      await runCli(['logout', '--help'], {
        homeDirectory: fakeHome,
        stdout: (l) => loOut.push(l),
        stderr: () => {}
      }),
      0
    )
    assert.match(loOut.join('\n'), /eggy logout \[options\]/)
    assert.equal(existsSync(credsFile), true, 'logout --help must not delete credentials.json')
  } finally {
    rmSync(fakeHome, { recursive: true, force: true })
  }
})

test('CLI 4-Stage Multi-Target Distribution Parity: Docker Image projectType, custom docker layer, distribution CLI flags, & v5 Eggy Preset-Token round-trip', async () => {
  const {
    buildFourStageDesktopReleaseWorkflowYaml,
    buildFourStageDockerPublishWorkflowYaml,
    buildFourStageMobileReleaseWorkflowYaml,
    buildFourStageNpmStagesWorkflowYaml,
    buildHardenedOciDockerfile,
    createDefaultCustomProjectLayers,
    createDefaultDistributionConfig,
    createDefaultEggyCreatePresetState,
    decodeEggyCreatePresetToken,
    encodeEggyCreatePresetToken,
  } = await import('../src/eggy-preset-token.js')

  const defaultCustomProj = createDefaultCustomProjectLayers()
  assert.equal(defaultCustomProj.webFrontend, true)
  assert.equal(defaultCustomProj.backendApi, true)
  assert.equal(defaultCustomProj.mobileApp, true)
  assert.equal(defaultCustomProj.desktopApp, true)
  assert.equal(defaultCustomProj.publishPackage, false)
  assert.equal(defaultCustomProj.dockerImage, false)
  assert.equal(defaultCustomProj.customStack, false)

  // 1. Consistent 9-char default token (+ legacy 'e09m' decode) & v6 Docker / Custom multi-target distribution round-trip
  const defState = createDefaultEggyCreatePresetState()
  const defTok = encodeEggyCreatePresetToken(defState)
  assert.equal(defTok.length, 9)
  assert.match(defTok, /^e[0-9A-Za-z]{8}$/)
  assert.equal(decodeEggyCreatePresetToken('e09m').architecture, 'fullstack')

  const customState = createDefaultEggyCreatePresetState()
  customState.architecture = 'custom'
  customState.customLayers.mobileApp = true
  customState.customLayers.desktopApp = true
  customState.customLayers.publishPackage = true
  customState.customLayers.dockerImage = true
  const dist = createDefaultDistributionConfig()
  dist.mobile.appBundleId = 'com.eggysh.cliapp'
  dist.mobile.appleTeamId = 'A1B2C3D4E5'
  dist.desktop.macAppStore = true
  dist.desktop.homebrewTap = true
  dist.npm.packageName = '@eggysh/cli-pkg'
  dist.docker.baseRuntime = 'go-distroless'
  dist.docker.registryTarget = 'ghcr'
  customState.distribution = dist

  const tok = encodeEggyCreatePresetToken(customState)
  const decoded = decodeEggyCreatePresetToken(tok)
  assert.equal(decoded.customLayers.dockerImage, true)
  assert.equal(decoded.distribution?.mobile.appBundleId, 'com.eggysh.cliapp')
  assert.equal(decoded.distribution?.mobile.appleTeamId, 'A1B2C3D4E5')
  assert.equal(decoded.distribution?.desktop.macAppStore, true)
  assert.equal(decoded.distribution?.desktop.homebrewTap, true)
  assert.equal(decoded.distribution?.npm.packageName, '@eggysh/cli-pkg')
  assert.equal(decoded.distribution?.docker.baseRuntime, 'go-distroless')
  assert.equal(decoded.distribution?.docker.registryTarget, 'ghcr')

  // 2. Hardened 4-stage workflow builders use 40-char commit SHAs & non-root UID 65532
  const dockerfile = buildHardenedOciDockerfile({ repoName: 'oci-demo', baseRuntime: 'go-distroless' })
  assert.match(dockerfile, /USER 65532:65532/)
  for (const yaml of [
    buildFourStageDockerPublishWorkflowYaml({
      owner: 'mnrendra',
      repoName: 'oci-demo',
      mainBranch: 'main',
      devBranch: 'dev',
      dockerConfig: dist.docker,
    }),
    buildFourStageNpmStagesWorkflowYaml({
      owner: 'mnrendra',
      devBranch: 'dev',
      npmConfig: dist.npm,
    }),
    buildFourStageMobileReleaseWorkflowYaml({
      devBranch: 'dev',
      mobilePlatforms: 'both',
      mobileConfig: dist.mobile,
    }),
    buildFourStageDesktopReleaseWorkflowYaml({
      owner: 'mnrendra',
      repoName: 'desktop-demo',
      devBranch: 'dev',
      desktopConfig: dist.desktop,
    }),
  ]) {
    assert.match(yaml, /^permissions:\n {2}contents: read/m)
    const uses = [...yaml.matchAll(/uses:\s+([^\s#]+)/g)]
    assert.ok(uses.length > 0)
    for (const u of uses) {
      assert.match(u[1]!, /@[0-9a-f]{40}$/)
    }
  }

  // 3. `eggy create --help` documents --project-type docker & distribution flags
  const helpLines: string[] = []
  assert.equal(
    await runCli(['create', '--help'], { stdout: (l) => helpLines.push(l), stderr: () => {} }),
    0
  )
  const helpTxt = helpLines.join('\n')
  assert.match(helpTxt, /docker/)
  assert.match(helpTxt, /--bundle-id/)
  assert.match(helpTxt, /--desktop-app-id/)
  assert.match(helpTxt, /--docker-runtime/)
  assert.match(helpTxt, /--hotfix-subdomain/)
})

test('CLI parity & audit hardening: --hotfix-subdomain, --no-hotfix-subdomain, argv secret block, single-quoted Ruby Cask, & /download self-redirect guard', async () => {
  const { runCli } = await import('../src/cli.js')
  const {
    buildDesktopDownloadRouteTsContent,
    buildFourStageNpmStagesWorkflowYaml,
    buildHomebrewCaskFormulaRb,
    createDefaultDistributionConfig,
    decodeEggyCreatePresetToken,
    escapeRubySingleQuotedString
  } = await import('../src/eggy-preset-token.js')

  // 1. --hotfix-subdomain and --no-hotfix-subdomain encode cleanly in --print-preset
  // Registry-backed tokens are published by --print-preset; stub the registry offline.
  const registryFetch = (async () =>
    new Response(JSON.stringify({ ok: true }), { status: 201 })) as unknown as typeof fetch
  const hotCustomOut: string[] = []
  assert.equal(
    await runCli(
      ['create', '--hotfix-subdomain', 'emergency', '--print-preset'],
      { stdout: (l) => hotCustomOut.push(l), stderr: () => {}, fetchImpl: registryFetch }
    ),
    0
  )
  const decodedHotCustom = decodeEggyCreatePresetToken(hotCustomOut.join('').trim())
  assert.equal(decodedHotCustom.domainConfig.enableHotfix, true)
  assert.equal(decodedHotCustom.domainConfig.hotfixSubdomain, 'emergency')

  const noHotOut: string[] = []
  assert.equal(
    await runCli(
      ['create', '--no-hotfix-subdomain', '--print-preset'],
      { stdout: (l) => noHotOut.push(l), stderr: () => {}, fetchImpl: registryFetch }
    ),
    0
  )
  const decodedNoHot = decodeEggyCreatePresetToken(noHotOut.join('').trim())
  assert.equal(decodedNoHot.domainConfig.enableHotfix, false)

  // Conflicting --hotfix-subdomain + --no-hotfix-subdomain fails closed
  const conflictErr: string[] = []
  assert.notEqual(
    await runCli(
      ['create', '--hotfix-subdomain', 'hot2', '--no-hotfix-subdomain', '--print-preset'],
      { stdout: () => {}, stderr: (l) => conflictErr.push(l), fetchImpl: registryFetch }
    ),
    0
  )
  assert.match(conflictErr.join('\n'), /Cannot specify both --hotfix-subdomain and --no-hotfix-subdomain/)

  // 2. Passing --tailscale-auth-key on argv fails closed to protect ps/history secrets
  const secretFlagErr: string[] = []
  assert.notEqual(
    await runCli(
      ['create', 'my-coolify-app', '--deployment', 'coolify', '--tailscale-auth-key', 'tskey-auth-secret123'],
      { stdout: () => {}, stderr: (l) => secretFlagErr.push(l) }
    ),
    0
  )
  assert.match(secretFlagErr.join('\n'), /strictly forbidden on the command line/)
  assert.match(secretFlagErr.join('\n'), /TAILSCALE_AUTH_KEY/)

  // 3. Single-quoted Ruby Cask escaping, /download self-redirect protection, & ephemeral .npmrc.ghpkg
  const rubyEsc = escapeRubySingleQuotedString(`MyApp #{system("id")} 'pro'`)
  assert.equal(rubyEsc, `'MyApp #{system("id")} \\'pro\\''`)
  const cask = buildHomebrewCaskFormulaRb({
    caskToken: 'cli-desk',
    owner: 'mnrendra',
    repoName: 'cli-desk',
    appDisplayName: `Desk #{` + '`whoami`' + `}`,
    description: `Desc #{system("id")}`,
    homepageUrl: 'https://mydomain.com/download',
    autoUpdater: true
  })
  assert.equal(/^\s*desc\s+"/m.test(cask), false)
  assert.match(cask, /^ {2}desc 'Desc #\{system\("id"\)\}'/m)

  const dlRoute = buildDesktopDownloadRouteTsContent({
    desktopAppId: 'com.mnrendra.clidesk.desktop',
    targetOs: 'all',
    stableDownloadUrl: 'https://mydomain.com/download',
    repoUrl: 'https://github.com/mnrendra/cli-desk'
  })
  assert.match(dlRoute, /resolveSafeRedirectTarget/)
  assert.match(dlRoute, /return GITHUB_RELEASES_LATEST_URL/)

  const npmYaml = buildFourStageNpmStagesWorkflowYaml({
    owner: 'mnrendra',
    devBranch: 'dev',
    npmConfig: createDefaultDistributionConfig().npm
  })
  assert.equal(npmYaml.includes('npm config set "//npm.pkg.github.com/:_authToken"'), false)
  assert.match(npmYaml, /GH_PKG_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/)
  assert.match(npmYaml, /NPM_CONFIG_USERCONFIG="\$GHPKG_NPMRC" npm publish/)
})

test('github-app scaffolding emits 5-stage GitHub App manifests (1 Public + 4 Private) & provisioner', async () => {
  const { existsSync, mkdtempSync, readFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { writeRunnableProjectFiles } = await import('../src/scaffolds/runnable-project.js')

  const tempDir = mkdtempSync(join(tmpdir(), 'eggy-cli-ghapp-'))
  try {
    writeRunnableProjectFiles({
      localPath: tempDir,
      projectType: 'github-app',
      owner: 'acme',
      repoName: 'acme-bot',
      description: '5-stage GitHub App bot',
      mainBranch: 'main',
      devBranch: 'dev',
      domains: {
        production: 'bot.acme.dev',
        hotfix: 'hot.bot.acme.dev',
        staging: 'stg.bot.acme.dev',
        development: 'dev.bot.acme.dev',
      },
    })

    assert.equal(existsSync(join(tempDir, 'app-manifest.json')), true)
    assert.equal(existsSync(join(tempDir, 'scripts/provision-github-apps.mjs')), true)
    for (const [stage, expectedPublic] of [
      ['prod', true],
      ['hot', false],
      ['stg', false],
      ['dev', false],
      ['local', false],
    ] as const) {
      const manifestPath = join(tempDir, `github-apps/app-manifest.${stage}.json`)
      assert.equal(existsSync(manifestPath), true, `Missing ${stage} manifest`)
      const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as { public: boolean }
      assert.equal(parsed.public, expectedPublic)
    }
    const pkg = JSON.parse(readFileSync(join(tempDir, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>
    }
    assert.equal(pkg.scripts['github-apps:provision'], 'node scripts/provision-github-apps.mjs')
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
})

test('stage-aware Eggy docs URL helpers and 3-pane Docs UI design system spec', async () => {
  const {
    EGGY_DOCS_DOMAINS,
    EGGY_LOCAL_DOCS_ORIGIN,
    resolveEggyDocsStage,
    resolveEggyDocsOrigin,
    buildEggyDocsUrl,
    buildDesignSystemMarkdown,
    createDefaultShadcnConfiguration
  } = await import('../src/index.js')

  assert.deepEqual(EGGY_DOCS_DOMAINS, {
    production: 'docs.eggy.sh',
    staging: 'docs-stg.eggy.sh',
    hotfix: 'docs-hot.eggy.sh',
    development: 'docs-dev.eggy.sh'
  })
  assert.equal(resolveEggyDocsStage('https://api-stg.eggy.sh'), 'STG')
  assert.equal(resolveEggyDocsStage('hotfix/v0.1.2'), 'HOT')
  assert.equal(resolveEggyDocsStage('dev.eggy.sh'), 'DEV')
  assert.equal(EGGY_LOCAL_DOCS_ORIGIN, 'http://localhost:3002')
  assert.equal(resolveEggyDocsOrigin('localhost', {}), 'http://localhost:3002')
  assert.equal(resolveEggyDocsOrigin(undefined, { EGGY_API_URL: 'https://api-dev.eggy.sh' }), 'https://docs-dev.eggy.sh')
  assert.equal(resolveEggyDocsOrigin(undefined, { EGGY_API_URL: 'https://api-stg.eggy.sh' }), 'https://docs-stg.eggy.sh')
  assert.equal(resolveEggyDocsOrigin(undefined, { EGGY_API_URL: 'https://api-hot.eggy.sh' }), 'https://docs-hot.eggy.sh')
  assert.equal(resolveEggyDocsOrigin(undefined, {}), 'https://docs.eggy.sh')
  assert.equal(buildEggyDocsUrl('/cli/deps#promote', 'STG'), 'https://docs-stg.eggy.sh/cli/deps#promote')

  const designMd = buildDesignSystemMarkdown(createDefaultShadcnConfiguration())
  assert.match(designMd, /3-Pane Documentation Surface Architecture/)
  assert.match(designMd, /Right Nav \(Sub-Navigation & Smooth Scroll Up \/ Down\)/)
})

test('unprotected private repo helpers, pre-push hotfix guard, and private-repo deploy/attestation workflow guards', async () => {
  const {
    isGitHubRulesetPlanRestrictionError,
    isGitHubDraftPrPlanRestrictionError,
    formatUnprotectedRepositoryWarning,
    inspectRemoteRepositoryProtection,
    createGitHubClient,
    renderPrePushHook,
    buildBackendCoolifyDeployWorkflowYaml,
    buildBackendVercelDeployWorkflowYaml,
    buildBackendMauDeployWorkflowYaml,
    createDefaultBackendConfiguration
  } = await import('../src/index.js')

  assert.equal(
    isGitHubRulesetPlanRestrictionError(
      403,
      'Upgrade to GitHub Pro or make this repository public to enable this feature.'
    ),
    true
  )
  assert.equal(isGitHubRulesetPlanRestrictionError(403, 'Resource not accessible by integration'), false)

  assert.equal(
    isGitHubDraftPrPlanRestrictionError(
      422,
      'Draft pull requests are not supported on private repositories on your current plan.'
    ),
    true
  )
  assert.equal(isGitHubDraftPrPlanRestrictionError(403, 'Resource not accessible by integration'), false)

  const privWarn = formatUnprotectedRepositoryWarning({
    repository: 'mnrendra/private-app',
    mode: 'personal',
    mainBranch: 'main',
    devBranch: 'dev',
    isPrivate: true,
    unprotectedBranches: ['main', 'dev'],
    planRestricted: true
  })
  assert.match(privWarn, /UNPROTECTED PRIVATE REPOSITORY WARNING/i)
  assert.match(privWarn, /GitHub Pro/i)

  const orgWarn = formatUnprotectedRepositoryWarning({
    repository: 'acme/private-app',
    mode: 'organization',
    mainBranch: 'main',
    devBranch: 'dev',
    isPrivate: true,
    unprotectedBranches: ['main'],
    planRestricted: true
  })
  assert.match(orgWarn, /GitHub Team\/Enterprise/i)

  const pubWarn = formatUnprotectedRepositoryWarning({
    repository: 'mnrendra/public-app',
    mode: 'personal',
    mainBranch: 'main',
    devBranch: 'dev',
    isPrivate: false,
    unprotectedBranches: ['main']
  })
  assert.match(pubWarn, /UNPROTECTED REPOSITORY WARNING/i)
  assert.match(pubWarn, /\$0/i)

  // Inspect unprotected private Free repo via mock fetch
  const mockFetch = (async (input: string | URL | Request) => {
    const url = String(input)
    if (url.endsWith('/repos/mnrendra/free-priv')) {
      return new Response(
        JSON.stringify({ private: true, owner: { login: 'mnrendra', type: 'User' } }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }
    if (url.includes('/rulesets')) {
      return new Response(
        JSON.stringify({
          message: 'Upgrade to GitHub Pro or make this repository public to enable this feature.'
        }),
        { status: 403, headers: { 'content-type': 'application/json' } }
      )
    }
    if (url.includes('/branches/')) {
      return new Response(JSON.stringify({ name: 'main', protected: false }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    }
    return new Response(JSON.stringify({ message: 'Not Found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' }
    })
  }) as typeof fetch

  const ghClient = createGitHubClient({
    token: 'ghp_testtoken1234567890',
    apiUrl: 'https://api.github.com',
    fetch: mockFetch
  })
  const status = await inspectRemoteRepositoryProtection(ghClient, {
    owner: 'mnrendra',
    repo: 'free-priv',
    mainBranch: 'main',
    devBranch: 'dev',
    checkRulesetsEndpoint: true
  })
  assert.equal(status.planRestricted, true)
  assert.equal(status.isPrivate, true)
  assert.deepEqual(status.unprotectedBranches, ['main', 'dev'])
  assert.ok(status.warning && /GitHub Pro/i.test(status.warning))

  // Pre-push hook blocks direct push to hotfix/* as well as release/*
  const hook = renderPrePushHook(['main', 'dev'])
  assert.match(hook, /refs\/heads\/hotfix\/\*/)
  assert.match(hook, /refs\/heads\/release\/\*/)

  // Deploy workflows include Warn When Deploying Unprotected GitHub Repository without node -e scripts
  const coolifyYaml = buildBackendCoolifyDeployWorkflowYaml('main', 'dev')
  const vercelYaml = buildBackendVercelDeployWorkflowYaml('main', 'dev')
  const mauYaml = buildBackendMauDeployWorkflowYaml(createDefaultBackendConfiguration(), 'main')
  for (const yaml of [coolifyYaml, vercelYaml, mauYaml]) {
    assert.match(yaml, /Warn When Deploying Unprotected GitHub Repository/)
    assert.match(yaml, /::warning title=Unprotected GitHub Repository \(Deploy Proceeding\)::/)
    assert.match(yaml, /GITHUB_STEP_SUMMARY/)
  }

  // Scaffolded .gitignore, package.json, and security verifier include Vercel Labs Deepsec guards
  const tempRoot = mkdtempSync(join(tmpdir(), 'eggy-cli-deepsec-scaffold-'))
  try {
    writeInitialRepositoryFiles({
      localPath: tempRoot,
      repoName: 'acme-deepsec-app',
      copyrightHolder: 'mnrendra',
      description: 'Test app',
      projectType: 'fullstack',
      license: 'MIT'
    })
    const written = writeRunnableProjectFiles({
      localPath: tempRoot,
      owner: 'mnrendra',
      repoName: 'acme-deepsec-app',
      description: 'Test app',
      mainBranch: 'main',
      devBranch: 'dev',
      projectType: 'fullstack',
      includeDocker: true
    })
    assert.ok(written.includes('package.json'))
    assert.match(readFileSync(join(tempRoot, '.gitignore'), 'utf8'), /\.deepsec\//)
    const dockerIgnore = readFileSync(join(tempRoot, '.dockerignore'), 'utf8')
    assert.match(dockerIgnore, /^\.deepsec$/m)
    assert.match(dockerIgnore, /^\.eggy-backoffice-staff\.json$/m)
    assert.match(dockerIgnore, /^\.eggy-backoffice-staff\.json\.\*$/m)
    assert.match(dockerIgnore, /^\.eggy-local-session\.enc$/m)
    assert.match(dockerIgnore, /^\.eggy-platform-telemetry\.json$/m)
    const pkg = JSON.parse(readFileSync(join(tempRoot, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>
    }
    assert.equal(
      pkg.scripts?.['security:deepsec'],
      'pnpm dlx deepsec init --max-cost-usd 10 --max-duration 30m'
    )

    // Literal quoted BACKOFFICE_STAFF_STORE_PATH containing spaces and '#' must NOT truncate to 'package.json'
    const coolifyTmp = mkdtempSync(join(tmpdir(), 'eggy-cli-coolify-literal-'))
    try {
      writeFileSync(
        join(coolifyTmp, '.env'),
        'BACKOFFICE_STAFF_STORE_PATH="package.json #staff"\n',
        'utf8'
      )
      writeCommonScaffoldingFiles({
        localPath: coolifyTmp,
        owner: 'mnrendra',
        repoName: 'acme-deepsec-app',
        description: 'Test app',
        mainBranch: 'main',
        devBranch: 'dev',
        botReviewer: 'coderabbit',
        mode: 'actions',
        projectType: 'fullstack',
        backend: {
          ...createDefaultBackendConfiguration(),
          deployment: 'coolify'
        }
      })
      const literalDockerIgnore = readFileSync(join(coolifyTmp, '.dockerignore'), 'utf8')
      assert.match(literalDockerIgnore, /^package\.json #staff$/m)
      assert.match(literalDockerIgnore, /^package\.json #staff\.\*$/m)
      assert.doesNotMatch(literalDockerIgnore, /^package\.json$/m)

      // Unquoted '#' comment without preceding whitespace must truncate at first '#' (matching Node .env loader)
      writeFileSync(
        join(coolifyTmp, '.env'),
        'BACKOFFICE_STAFF_STORE_PATH=private/staff.db#production\n',
        'utf8'
      )
      writeCommonScaffoldingFiles({
        localPath: coolifyTmp,
        owner: 'mnrendra',
        repoName: 'acme-deepsec-app',
        description: 'Test app',
        mainBranch: 'main',
        devBranch: 'dev',
        botReviewer: 'coderabbit',
        mode: 'actions',
        projectType: 'fullstack',
        backend: {
          ...createDefaultBackendConfiguration(),
          deployment: 'coolify'
        }
      })
      const unquotedHashDockerIgnore = readFileSync(join(coolifyTmp, '.dockerignore'), 'utf8')
      assert.match(unquotedHashDockerIgnore, /^private\/staff\.db$/m)
      assert.match(unquotedHashDockerIgnore, /^private\/staff\.db\.\*$/m)
      assert.doesNotMatch(unquotedHashDockerIgnore, /#production/)

      // Runnable project writer with preserveExisting=false and includeDocker=true must preserve custom BACKOFFICE_STAFF_STORE_PATH exclusions in .dockerignore
      writeFileSync(
        join(coolifyTmp, '.env'),
        'BACKOFFICE_STAFF_STORE_PATH=secrets/custom-bo.json\n',
        'utf8'
      )
      writeCommonScaffoldingFiles({
        localPath: coolifyTmp,
        owner: 'mnrendra',
        repoName: 'acme-deepsec-app',
        description: 'Test app',
        mainBranch: 'main',
        devBranch: 'dev',
        botReviewer: 'coderabbit',
        mode: 'actions',
        projectType: 'fullstack',
        backend: {
          ...createDefaultBackendConfiguration(),
          deployment: 'coolify'
        }
      })
      writeRunnableProjectFiles({
        localPath: coolifyTmp,
        owner: 'mnrendra',
        repoName: 'acme-deepsec-app',
        description: 'Test app',
        mainBranch: 'main',
        devBranch: 'dev',
        projectType: 'fullstack',
        includeDocker: true,
        preserveExisting: false
      })
      const runnableDockerIgnore = readFileSync(join(coolifyTmp, '.dockerignore'), 'utf8')
      assert.match(runnableDockerIgnore, /^secrets\/custom-bo\.json$/m)
      assert.match(runnableDockerIgnore, /^secrets\/custom-bo\.json\.\*$/m)

      // Existing .dockerignore with .env.* / !.env.local / .env.* must preserve rule ordering and append mandatory secret exclusions last
      writeFileSync(join(coolifyTmp, '.dockerignore'), '.env.*\n!.env.local\n.env.*\n', 'utf8')
      writeRunnableProjectFiles({
        localPath: coolifyTmp,
        owner: 'mnrendra',
        repoName: 'acme-deepsec-app',
        description: 'Test app',
        mainBranch: 'main',
        devBranch: 'dev',
        projectType: 'fullstack',
        includeDocker: true,
        preserveExisting: false
      })
      const orderedLines = readFileSync(join(coolifyTmp, '.dockerignore'), 'utf8')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      assert.ok(
        orderedLines.lastIndexOf('.env.*') > orderedLines.lastIndexOf('!.env.local'),
        'mandatory .env.* exclusion must appear after earlier !.env.local exception'
      )

      // Unescaped $VAR interpolation in .env BACKOFFICE_STAFF_STORE_PATH must fail closed
      writeFileSync(
        join(coolifyTmp, '.env'),
        'STORE_DIR=private\nBACKOFFICE_STAFF_STORE_PATH=$STORE_DIR/staff.json\n',
        'utf8'
      )
      assert.throws(
        () =>
          writeCommonScaffoldingFiles({
            localPath: coolifyTmp,
            owner: 'mnrendra',
            repoName: 'acme-deepsec-app',
            description: 'Test app',
            mainBranch: 'main',
            devBranch: 'dev',
            botReviewer: 'coderabbit',
            mode: 'actions',
            projectType: 'fullstack',
            backend: {
              ...createDefaultBackendConfiguration(),
              deployment: 'coolify'
            }
          }),
        /must not contain unescaped '\$' variable expansion/
      )
    } finally {
      rmSync(coolifyTmp, { recursive: true, force: true })
    }
  } finally {
    rmSync(tempRoot, { recursive: true, force: true })
  }
})
