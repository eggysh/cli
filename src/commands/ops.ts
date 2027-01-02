/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { randomBytes } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { CliError, resolveGitHubToken } from '../auth.js'
import { stampEggyGeneratedFileHeader } from '../blueprints/generated-header.js'
import {
  EGGY_REPLAYED_COMMIT_TRAILER,
  EGGY_ZERO_DIFF_RESOLVED_TRAILER,
  extractReplayedCommitTrailers,
  hasZeroDiffResolvedTrailer,
  readLocalSyncReplayLedger,
  recordLocalSyncReplayShas,
  sanitizeReplayedCommitBody
} from '../sync-linear.js'
import {
  buildEggyGitflowStrictMarkdown,
  buildEggySecretEnvPolicyMarkdown,
  buildSecretEnvPolicyScaffoldTs
} from '../eggy-blueprint.js'
import { resolveFourStageCustomDomains } from '../eggy-preset-token.js'
import {
  buildCodeInvariantsMarkdown,
  buildCodeRabbitYamlContent,
  buildCursorBugbotMarkdownContent,
  buildGeminiConfigYamlContent,
  buildGeminiStyleguideMarkdownContent,
  buildGreptileJsonContent,
  CODERABBIT_GITHUB_APP_SLUG,
  CODECOV_GITHUB_APP_SLUG,
  validateReviewerFeatureConfiguration,
  type ReviewerFeatureConfiguration,
  type ReviewerPlan
} from '../features-preset.js'
import { parseReviewerProvidersInput } from '../scaffolding/reviewer-adapter.js'
import {
  checkRequiredCommands,
  defaultExecRunner,
  reinforceLocalBranchLocksAndTrustedHooks,
  validateGitRemoteUrl,
  type ExecRunner
} from '../git.js'
import {
  buildDependabotPoolIssueBody,
  checkOnlineAndApiAvailability,
  createGitHubClient,
  DEFAULT_DEPENDABOT_POOL_ISSUE_LABELS,
  DEFAULT_EGGY_APP_SLUG,
  encodeRefPath,
  ensureDependabotPoolLabels,
  listOpenRepositoryIssues,
  resolveEggyAppSlugForUrl,
  resolveEnvironmentBypassAppIds,
  resolveEnvironmentEggyAppId,
  resolveKnownEggyAppId,
  setIssuePriorityField,
  type AuthenticatedIdentity,
  type CreatedIssue,
  type GovernanceAccountMode
} from '../github.js'
import {
  renderPostCheckoutHook,
  renderPostMergeHook,
  renderPreCommitHook,
  renderPreMergeCommitHook,
  renderPrePushHook,
  renderReferenceTransactionHook,
  renderStandaloneGitopsActionWorkflows
} from '../templates.js'
import {
  parseRepoTarget,
  probeLocalCodeRabbitCli,
  validateBranchNameInput,
  validateEggyAppInput,
  type LocalCodeRabbitCliProbeResult
} from './create.js'
import { embedEggyTaskBaseMarker } from './task.js'
import {
  inspectRepositoryStashes,
  isLocalBranchSafelyMerged,
  pruneRedundantStashes,
  pruneRemoteGarbageBranches,
  pruneWorktreesAndReleaseCleanLocks,
  pushManagedEggyStash,
  restoreManagedEggyStash,
  summarizeRepositoryStashes
} from '../branch-hygiene.js'
import {
  detectInProgressGitOperation,
  detectLocalConflicts,
  loadRepoEggyPushConfig,
  parseGitHubRepoFromRemoteUrl
} from './push.js'
import { isParkedDraftTrustedBotPr } from './commit.js'
import {
  calculateReleaseVersionPlan,
  compareReleaseSemver,
  findLatestReleaseTag,
  isSameRepoPullRequestHead,
  parseReleaseSemver,
  resolveRemoteHotfixBranchTarget
} from './release.js'

export type PolyglotEcosystem =
  | 'node'
  | 'go'
  | 'rust'
  | 'python'
  | 'jvm'
  | 'dotnet'
  | 'ruby'
  | 'php'
  | 'general'

const CHECKOUT_SHA = '3d3c42e5aac5ba805825da76410c181273ba90b1' // actions/checkout v7.0.1
const STRICT_STABLE_RELEASE_TAG_RE = /^v\d+\.\d+\.\d+$/

function stripControlChars(raw: string): string {
  return raw.replace(/[\x00-\x1f\x7f]/g, '')
}

function buildLocalGitSubprocessEnv(baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {
    ...baseEnv,
    GIT_TERMINAL_PROMPT: '0',
    EGGY_INTERNAL_GIT_OP: '1'
  }
  for (const key of [
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'EGGY_TOKEN',
    'NPM_TOKEN',
    'VERCEL_TOKEN',
    'COOLIFY_API_TOKEN',
    'DIGITALOCEAN_ACCESS_TOKEN',
    'HCLOUD_TOKEN',
    'CLOUDFLARE_API_TOKEN'
  ]) {
    delete clean[key]
  }
  return clean
}

function isPathSymbolicLink(p: string): boolean {
  try {
    return lstatSync(p).isSymbolicLink()
  } catch {
    return false
  }
}

export function assertSafeRepoWriteTarget(repoRoot: string, absPath: string, relPath: string): void {
  const absRoot = resolve(repoRoot)
  const absTarget = resolve(absPath)
  if (isPathSymbolicLink(absRoot)) {
    throw new CliError(`Refusing to write inside symlinked repository root '${repoRoot}'.`)
  }
  const lexRel = relative(absRoot, absTarget)
  if (lexRel.startsWith('..') || isAbsolute(lexRel)) {
    throw new CliError(`Refusing to write '${relPath}' outside repository root '${repoRoot}'.`)
  }
  const realRoot = existsSync(absRoot) ? realpathSync(absRoot) : absRoot
  let cur = absTarget
  while (cur !== absRoot) {
    if (isPathSymbolicLink(cur)) {
      throw new CliError(`Refusing to write '${relPath}' through symbolic link '${cur}'.`)
    }
    const next = dirname(cur)
    if (next === cur) break
    cur = next
  }
  let probe = absTarget
  while (!existsSync(probe)) {
    const next = dirname(probe)
    if (next === probe) break
    probe = next
  }
  const existingReal = existsSync(probe) ? realpathSync(probe) : probe
  const existingRel = relative(realRoot, existingReal)
  if (existingRel.startsWith('..') || isAbsolute(existingRel)) {
    throw new CliError(`Refusing to write '${relPath}' outside repository root '${repoRoot}'.`)
  }
  const parent = dirname(absTarget)
  mkdirSync(parent, { recursive: true })
  const realParent = realpathSync(parent)
  if (realParent !== realRoot && !realParent.startsWith(`${realRoot}/`) && !realParent.startsWith(`${realRoot}\\`)) {
    throw new CliError(`Refusing to write '${relPath}' outside repository root '${repoRoot}'.`)
  }
}

function gitCredentialArgs(remoteUrl: string): string[] {
  if (/^https?:\/\//i.test(remoteUrl)) {
    return ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential']
  }
  return []
}

export function detectPolyglotEcosystem(repoRoot: string): PolyglotEcosystem {
  if (existsSync(join(repoRoot, 'package.json'))) return 'node'
  if (existsSync(join(repoRoot, 'go.mod'))) return 'go'
  if (existsSync(join(repoRoot, 'Cargo.toml'))) return 'rust'
  if (
    existsSync(join(repoRoot, 'pyproject.toml')) ||
    existsSync(join(repoRoot, 'requirements.txt')) ||
    existsSync(join(repoRoot, 'setup.py'))
  ) {
    return 'python'
  }
  if (
    existsSync(join(repoRoot, 'pom.xml')) ||
    existsSync(join(repoRoot, 'build.gradle')) ||
    existsSync(join(repoRoot, 'build.gradle.kts'))
  ) {
    return 'jvm'
  }
  if (
    existsSync(join(repoRoot, 'global.json')) ||
    existsSync(join(repoRoot, 'Directory.Build.props'))
  ) {
    return 'dotnet'
  }
  if (existsSync(join(repoRoot, 'Gemfile'))) return 'ruby'
  if (existsSync(join(repoRoot, 'composer.json'))) return 'php'
  return 'general'
}

export function renderPolyglotCiWorkflow(options: {
  ecosystem: PolyglotEcosystem
  mainBranch: string
  devBranch: string
  repoRoot?: string
}): string {
  const safeMain = validateBranchNameInput(options.mainBranch, 'main-branch')
  const safeDev = validateBranchNameInput(options.devBranch, 'dev-branch')
  const { ecosystem, repoRoot } = options
  let testStep = '      - run: echo "Verify build and test checks"'
  if (ecosystem === 'node') {
    if (repoRoot && existsSync(join(repoRoot, 'pnpm-lock.yaml'))) {
      testStep = '      - run: corepack enable && pnpm test --if-present'
    } else if (repoRoot && existsSync(join(repoRoot, 'yarn.lock'))) {
      testStep = '      - run: corepack enable && yarn test'
    } else {
      testStep = '      - run: npm test --if-present'
    }
  } else if (ecosystem === 'go') {
    testStep = '      - run: go test ./...'
  } else if (ecosystem === 'rust') {
    testStep = '      - run: cargo test --locked'
  } else if (ecosystem === 'python') {
    testStep = '      - run: python3 -m unittest discover -s . || pytest'
  } else if (ecosystem === 'jvm') {
    testStep = '      - run: ./mvnw test || ./gradlew test'
  } else if (ecosystem === 'dotnet') {
    testStep = '      - run: dotnet test --nologo'
  } else if (ecosystem === 'ruby') {
    testStep = '      - run: bundle exec rake test || bundle exec rspec'
  } else if (ecosystem === 'php') {
    testStep = '      - run: composer test || ./vendor/bin/phpunit'
  }

  return [
    'name: CI',
    '',
    'on:',
    '  pull_request:',
    `    branches: ["${safeMain}", "${safeDev}", "hotfix/**", "release/**"]`,
    '  push:',
    `    branches: ["${safeMain}", "${safeDev}"]`,
    '',
    'permissions:',
    '  contents: read',
    '',
    'jobs:',
    '  test:',
    '    runs-on: ubuntu-latest',
    '    timeout-minutes: 15',
    '    steps:',
    `      - uses: actions/checkout@${CHECKOUT_SHA}`,
    '        with:',
    '          persist-credentials: false',
    testStep,
    ''
  ].join('\n')
}

export interface InitWorkflowOptions {
  cwd?: string
  repo?: string
  mainBranch?: string
  devBranch?: string
  accountType?: GovernanceAccountMode
  eggyApp?: string
  reviewer?: string
  reviewerPlan?: ReviewerPlan
  reviewerDrafts?: boolean
  coderabbitCli?: boolean
  overwrite?: boolean
  dryRun?: boolean
  timeoutMs?: string | number
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  readGhCliToken?: (hostname: string) => string | null
  log?: (line: string) => void
}

export interface InitWorkflowResult {
  dryRun?: boolean
  repository: string
  ecosystem: PolyglotEcosystem
  mainBranch: string
  devBranch: string
  devBranchCreated: boolean
  rulesetsApplied: boolean
  eggyAppSlug: string
  coderabbitCli?: LocalCodeRabbitCliProbeResult
  writtenFiles: string[]
  warnings: string[]
  actor: AuthenticatedIdentity
}

/**
 * `eggy init` — Adopt any existing brownfield or polyglot GitHub repository (Node, Go, Rust,
 * Python, JVM, .NET, Ruby, PHP, or general) into Eggy governance without recreating the repository!
 */
export async function runInitWorkflow(options: InitWorkflowOptions = {}): Promise<InitWorkflowResult> {
  const env = options.env ?? process.env
  const localGitEnv = buildLocalGitSubprocessEnv(env)
  const baseCwd = resolve(options.cwd ?? process.cwd())
  const exec = options.exec ?? defaultExecRunner
  const log = options.log ?? (() => {})
  const warnings: string[] = []

  checkRequiredCommands({ exec, env: localGitEnv })

  let repoRoot: string
  try {
    repoRoot = resolve(
      exec('git', ['rev-parse', '--show-toplevel'], { cwd: baseCwd, env: localGitEnv }).trim()
    )
  } catch {
    throw new CliError(
      `Current directory '${baseCwd}' is not inside a Git repository. Clone or 'git init' your repository first.`
    )
  }

  const mainBranch = validateBranchNameInput(options.mainBranch || 'main', 'main-branch')
  const devBranch = validateBranchNameInput(options.devBranch || 'dev', 'dev-branch')
  if (mainBranch === devBranch) {
    throw new CliError('--main-branch and --dev-branch must be distinct branches.')
  }
  const defaultEnvAppSlug =
    env.EGGY_GITHUB_APP_SLUG?.trim() ||
    env.GITHUB_APP_SLUG?.trim() ||
    (env.EGGY_PLATFORM_URL?.trim()
      ? resolveEggyAppSlugForUrl(env.EGGY_PLATFORM_URL)
      : DEFAULT_EGGY_APP_SLUG)
  const eggyAppSlug = validateEggyAppInput(options.eggyApp ?? defaultEnvAppSlug)
  const ecosystem = detectPolyglotEcosystem(repoRoot)

  let originUrl = ''
  try {
    originUrl = exec('git', ['remote', 'get-url', 'origin'], {
      cwd: repoRoot,
      env: localGitEnv
    }).trim()
  } catch {
    if (!options.repo) {
      throw new CliError("Git remote 'origin' is not configured. Add an origin remote or pass '--repo <owner>/<repo>'.")
    }
  }
  const safeOriginUrl = originUrl ? validateGitRemoteUrl(originUrl) : ''
  const parsedRemote = options.repo
    ? (() => {
        const t = parseRepoTarget(options.repo)
        if (!t.owner) throw new CliError("Pass '--repo <owner>/<repo>'.")
        return { owner: t.owner, repo: t.name }
      })()
    : parseGitHubRepoFromRemoteUrl(safeOriginUrl)

  if (!parsedRemote) {
    throw new CliError('Could not determine GitHub <owner>/<repo> from origin remote. Pass --repo <owner>/<repo>.')
  }
  const fullRepo = `${parsedRemote.owner}/${parsedRemote.repo}`

  const parsedReviewerProviders = parseReviewerProvidersInput(options.reviewer)
  const resolvedReviewerConfig: ReviewerFeatureConfiguration = validateReviewerFeatureConfiguration({
    provider: parsedReviewerProviders[0] ?? 'coderabbit',
    providers: parsedReviewerProviders,
    plan: options.reviewerPlan ?? 'free',
    reviewDrafts: Boolean(options.reviewerDrafts)
  })
  const reviewerFilesForSelection: string[] = [
    ...(parsedReviewerProviders.includes('coderabbit') ? ['.coderabbit.yaml'] : []),
    ...(parsedReviewerProviders.includes('greptile') ? ['greptile.json'] : []),
    ...(parsedReviewerProviders.includes('cursor') ? ['.cursor/BUGBOT.md'] : []),
    ...(parsedReviewerProviders.includes('gemini')
      ? ['.gemini/config.yaml', '.gemini/styleguide.md']
      : []),
    ...(!parsedReviewerProviders.includes('none') ? ['eggy/CODE_INVARIANTS.md'] : [])
  ]

  const isNodeEcosystem = ecosystem === 'node'
  const dependabotTargetBranch = eggyAppSlug === 'none' ? devBranch : 'chore/dependabot'

  const plannedGovernanceFiles = [
    '.github/eggy.json',
    '.github/dependabot.yml',
    ...reviewerFilesForSelection,
    'codecov.yml',
    '.github/release.yml',
    '.github/workflows/ci.yml',
    ...(eggyAppSlug === 'none'
      ? ['.github/workflows/issue.yml', '.github/workflows/pr.yml', '.github/workflows/release.yml']
      : []),
    '.githooks/pre-commit',
    '.githooks/pre-push',
    '.githooks/pre-merge-commit',
    '.githooks/reference-transaction',
    '.githooks/post-checkout',
    '.githooks/post-merge',
    'eggy/GITFLOW_STRICT.md',
    'eggy/AI_AUTOPILOT.md',
    'eggy/SECRET_ENV_POLICY.md',
    ...(isNodeEcosystem ? ['eggy/scaffolding/secret-env-policy.ts'] : []),
    'AGENTS.md',
    'CLAUDE.md',
    'GEMINI.md',
    '.github/copilot-instructions.md'
  ]

  // Marker each AI guidance writer checks before appending Eggy guidance to an
  // existing file. Shared by dry-run and the real writer so previews match init.
  const aiDocAppendMarkers: Readonly<Record<string, string>> = {
    'AGENTS.md': 'eggy commit',
    'CLAUDE.md': 'eggy/GITFLOW_STRICT.md',
    'GEMINI.md': 'eggy/GITFLOW_STRICT.md',
    '.github/copilot-instructions.md': 'eggy commit'
  }
  const AI_DOC_APPEND_MAX_BYTES = 512 * 1024

  if (options.dryRun) {
    const wouldWrite = plannedGovernanceFiles.filter((rel) => {
      const abs = join(repoRoot, rel)
      if (options.overwrite || !existsSync(abs)) return true
      const marker = aiDocAppendMarkers[rel]
      if (marker) {
        try {
          const lst = lstatSync(abs)
          if (
            !lst.isSymbolicLink() &&
            lst.isFile() &&
            lst.size <= AI_DOC_APPEND_MAX_BYTES
          ) {
            const current = readFileSync(abs, 'utf8')
            return !current.includes(marker)
          }
        } catch {
          return false
        }
      }
      return false
    })
    return {
      dryRun: true,
      repository: fullRepo,
      ecosystem,
      mainBranch,
      devBranch,
      devBranchCreated: false,
      rulesetsApplied: false,
      eggyAppSlug,
      coderabbitCli: {
        enabled: options.coderabbitCli !== false,
        installed: false,
        authenticated: false,
        summary:
          options.coderabbitCli === false
            ? 'Skipped (--no-coderabbit-cli).'
            : 'Dry-run preview (probe skipped).'
      },
      writtenFiles: wouldWrite,
      warnings,
      actor: {
        login: 'dry-run',
        id: 0,
        nodeId: '',
        name: 'Dry Run',
        email: '',
        accountType: options.accountType ?? 'personal',
        scopes: []
      }
    }
  }

  await checkOnlineAndApiAvailability({ apiUrl: env.GITHUB_API_URL, timeoutMs: options.timeoutMs })
  const auth = resolveGitHubToken({ env, readGhCliToken: options.readGhCliToken })
  const client = createGitHubClient({
    token: auth.token,
    apiUrl: env.GITHUB_API_URL,
    graphqlUrl: env.GITHUB_GRAPHQL_URL,
    timeoutMs: options.timeoutMs
  })
  const identity = await client.verifyAuthAndIdentity!(auth.hostname)
  const repoPath = `/repos/${encodeURIComponent(parsedRemote.owner)}/${encodeURIComponent(parsedRemote.repo)}`

  const repoMeta = await client.request<{
    id?: unknown
    node_id?: unknown
    private?: unknown
    owner?: { id?: unknown; type?: unknown }
  }>(repoPath)
  if (!repoMeta.ok || !repoMeta.data) {
    throw new CliError(`Repository '${fullRepo}' was not found or is inaccessible (${repoMeta.errorMessage}).`)
  }

  const detectedAccountType: GovernanceAccountMode =
    options.accountType ??
    (String(repoMeta.data.owner?.type || '').toLowerCase() === 'organization'
      ? 'organization'
      : 'personal')

  log(`Detected '${ecosystem}' repository '${fullRepo}' (${detectedAccountType} governance mode)...`)

  const mainSha = await client.getBranchSha!(parsedRemote.owner, parsedRemote.repo, mainBranch)
  let devBranchCreated = false
  const devRef = await client.request(`${repoPath}/git/ref/heads/${encodeRefPath(devBranch)}`)
  if (devRef.status === 404) {
    log(`Creating integration branch '${devBranch}' from '${mainBranch}' (${mainSha.slice(0, 7)})...`)
    await client.createRemoteBranch!(parsedRemote.owner, parsedRemote.repo, devBranch, mainSha)
    devBranchCreated = true
  }

  const secRes = await client.hardenRepositorySettings!(parsedRemote.owner, parsedRemote.repo, {
    isPublic: !repoMeta.data.private
  })
  warnings.push(...secRes.warnings)

  const isAppMode = eggyAppSlug !== 'none'
  const selectedKnownAppId = isAppMode ? resolveKnownEggyAppId(eggyAppSlug) : null
  const envEggyAppId = isAppMode ? resolveEnvironmentEggyAppId(env) : null
  const resolvedEggyAppId = isAppMode ? (selectedKnownAppId ?? envEggyAppId) : null
  const resolvedBypassAppIds = isAppMode
    ? Array.from(
        new Set(
          [
            ...(selectedKnownAppId ? [selectedKnownAppId] : []),
            ...resolveEnvironmentBypassAppIds(env),
            ...(envEggyAppId ? [envEggyAppId] : [])
          ].filter((id): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0)
        )
      )
    : []
  const rulesetRes = await client.applyRepositoryRulesets!(parsedRemote.owner, parsedRemote.repo, {
    mode: detectedAccountType,
    mainBranch,
    devBranch,
    dependabotPoolBranch: isAppMode ? 'chore/dependabot' : null,
    statusCheckIntegrationId: eggyAppSlug === 'none' ? undefined : null,
    ...(resolvedEggyAppId ? { eggyAppId: resolvedEggyAppId } : {}),
    ...(resolvedBypassAppIds.length > 0 ? { eggyAppIds: resolvedBypassAppIds } : {})
  })
  warnings.push(...rulesetRes.warnings)
  if (!rulesetRes.applied) {
    const rbRes = await client
      .request(repoPath, {
        method: 'PATCH',
        body: { delete_branch_on_merge: false }
      })
      .catch((err) => ({
        ok: false,
        status: 0,
        data: null,
        errorMessage: err instanceof Error ? err.message : String(err)
      }))
    if (!rbRes.ok) {
      const rollbackMsg = `CRITICAL SAFETY WARNING: Failed to confirm 'delete_branch_on_merge: false' rollback on '${parsedRemote.owner}/${parsedRemote.repo}' (${rbRes.errorMessage || `HTTP ${rbRes.status}`}). Disable "Automatically delete head branches" in GitHub Settings -> General before merging into '${devBranch}'.`
      if (!warnings.some((w) => w.includes('delete_branch_on_merge'))) {
        warnings.push(rollbackMsg)
      }
    }
  }

  if (isAppMode) {
    let poolStep = "looking up the 'chore: dependabot' pool issue"
    const poolCompletedSteps: string[] = []
    try {
      const openIssues = await listOpenRepositoryIssues(client, repoPath, 5)
      const existingPoolIssue = openIssues.items.find((i) => i.title === 'chore: dependabot')
      let poolIssueNodeId =
        typeof (existingPoolIssue as { node_id?: unknown } | undefined)?.node_id === 'string'
          ? String((existingPoolIssue as { node_id?: string }).node_id)
          : ''

      if (existingPoolIssue) {
        poolCompletedSteps.push(`found pool issue #${existingPoolIssue.number}`)
      }
      if (!existingPoolIssue && client.createIssue) {
        poolStep = "creating the 'chore: dependabot' pool issue"
        await ensureDependabotPoolLabels(client, parsedRemote.owner, parsedRemote.repo).catch(
          () => undefined
        )
        const createdIssue = await client.createIssue(
          parsedRemote.owner,
          parsedRemote.repo,
          'chore: dependabot',
          buildDependabotPoolIssueBody({
            owner: parsedRemote.owner,
            repo: parsedRemote.repo,
            devBranch,
            poolBranch: 'chore/dependabot'
          }),
          {
            labels: [...DEFAULT_DEPENDABOT_POOL_ISSUE_LABELS],
            ...(identity?.login ? { assignees: [identity.login] } : {})
          }
        )
        poolIssueNodeId = createdIssue.nodeId
        poolCompletedSteps.push(`created pool issue #${createdIssue.number}`)
        await setIssuePriorityField(client, {
          owner: parsedRemote.owner,
          issueNodeId: poolIssueNodeId
        }).catch(() => false)
      }

      poolStep = "checking the 'chore/dependabot' pool branch"
      const poolRef = await client.request(`${repoPath}/git/ref/heads/${encodeRefPath('chore/dependabot')}`)
      if (!poolRef.ok && poolRef.status !== 404) {
        throw new CliError(poolRef.errorMessage || `HTTP ${poolRef.status}`)
      }
      if (poolRef.status === 404) {
        poolStep = "creating the 'chore/dependabot' pool branch"
        const devSha = await client.getBranchSha!(parsedRemote.owner, parsedRemote.repo, devBranch)
        const repoNodeId = typeof repoMeta.data.node_id === 'string' ? repoMeta.data.node_id : ''
        if (repoNodeId && poolIssueNodeId && client.createLinkedBranch) {
          await client
            .createLinkedBranch({
              owner: parsedRemote.owner,
              repo: parsedRemote.repo,
              repositoryNodeId: repoNodeId,
              issueNodeId: poolIssueNodeId,
              baseSha: devSha,
              branchName: 'chore/dependabot'
            })
            .catch(() =>
              client.createRemoteBranch!(parsedRemote.owner, parsedRemote.repo, 'chore/dependabot', devSha)
            )
        } else {
          await client.createRemoteBranch!(parsedRemote.owner, parsedRemote.repo, 'chore/dependabot', devSha)
        }
      }
    } catch (err) {
      // Pool initialization stays nonfatal during eggy init, but a partial setup is always reported.
      const detail = err instanceof Error ? err.message : String(err)
      const completedNote =
        poolCompletedSteps.length > 0 ? ` Completed: ${poolCompletedSteps.join(', ')}.` : ''
      warnings.push(
        `Dependabot pool setup failed while ${poolStep}: ${detail}.${completedNote} '.github/eggy.json' still selects the 'chore/dependabot' branch pool; fix the error, then re-run 'eggy init' or run 'eggy deps init-pool'.`
      )
    }
  }

  if (
    typeof repoMeta.data.id === 'number' &&
    typeof repoMeta.data.owner?.id === 'number' &&
    client.ensureGitHubAppInstalled
  ) {
    const appSlugsToEnsure = [
      ...(eggyAppSlug !== 'none' ? [eggyAppSlug] : []),
      CODERABBIT_GITHUB_APP_SLUG,
      CODECOV_GITHUB_APP_SLUG
    ]
    for (const slug of appSlugsToEnsure) {
      const appRes = await client.ensureGitHubAppInstalled({
        appSlug: slug,
        ownerLogin: parsedRemote.owner,
        ownerId: repoMeta.data.owner.id,
        ownerType: detectedAccountType,
        repositoryId: repoMeta.data.id,
        repositoryName: parsedRemote.repo
      })
      if (!appRes.installed && appRes.message) {
        warnings.push(appRes.message)
      }
    }
  }

  const writtenFiles: string[] = []
  const writeIfAllowed = (relPath: string, content: string, executable = false) => {
    const abs = join(repoRoot, relPath)
    let existingLst: ReturnType<typeof lstatSync> | null = null
    try {
      existingLst = lstatSync(abs)
    } catch {
      existingLst = null
    }
    if (existingLst?.isSymbolicLink()) {
      throw new CliError(`Refusing to overwrite symbolic link '${relPath}' inside '${repoRoot}'.`)
    }
    if (existingLst && !options.overwrite) {
      return
    }
    assertSafeRepoWriteTarget(repoRoot, abs, relPath)
    let detectedLicense = 'MIT'
    try {
      const pkgPath = join(repoRoot, 'package.json')
      if (existsSync(pkgPath)) {
        const parsedPkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { license?: unknown }
        if (typeof parsedPkg.license === 'string' && parsedPkg.license.trim()) {
          detectedLicense = parsedPkg.license.trim()
        }
      }
    } catch {
      // Fallback to MIT
    }
    const stamped = stampEggyGeneratedFileHeader(relPath, content, { license: detectedLicense })
    const tmpFile = `${abs}.eggy-tmp-${process.pid}-${randomBytes(6).toString('hex')}`
    try {
      writeFileSync(tmpFile, stamped, {
        encoding: 'utf8',
        ...(executable ? { mode: 0o755 } : {})
      })
      if (executable) {
        try {
          chmodSync(tmpFile, 0o755)
        } catch {
          // Ignore Windows chmod non-op
        }
      }
      renameSync(tmpFile, abs)
    } catch (err) {
      rmSync(tmpFile, { force: true })
      throw err
    }
    writtenFiles.push(relPath)
  }

  const detectedRepoMeta = (() => {
    const hasAction =
      existsSync(join(repoRoot, 'action.yml')) || existsSync(join(repoRoot, 'action.yaml'))
    const hasAppsWeb = existsSync(join(repoRoot, 'apps/web'))
    const hasAppsApi = existsSync(join(repoRoot, 'apps/api'))
    const hasVercel = existsSync(join(repoRoot, 'vercel.json'))
    const hasCoolify = existsSync(join(repoRoot, 'coolify.compose.yaml'))
    const hasNest = existsSync(join(repoRoot, 'nest-cli.json'))
    const hasWebFramework =
      hasAppsWeb ||
      hasVercel ||
      existsSync(join(repoRoot, 'next.config.js')) ||
      existsSync(join(repoRoot, 'next.config.mjs')) ||
      existsSync(join(repoRoot, 'next.config.ts')) ||
      existsSync(join(repoRoot, 'vite.config.ts')) ||
      existsSync(join(repoRoot, 'vite.config.js')) ||
      existsSync(join(repoRoot, 'astro.config.mjs'))
    type InitPkgMeta = {
      name?: unknown
      private?: unknown
      bin?: unknown
      homepage?: unknown
      publishConfig?: { registry?: unknown } | null
    }
    let pkg: InitPkgMeta | null = null
    const pkgPath = join(repoRoot, 'package.json')
    if (existsSync(pkgPath)) {
      try {
        pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as InitPkgMeta
      } catch {
        pkg = null
      }
    }
    const isWebOrBackend = hasWebFramework || hasAppsApi || hasNest || hasCoolify
    const hasPublishablePackage = Boolean(
      pkg && typeof pkg.name === 'string' && pkg.name.trim() && pkg.private !== true
    )
    const isGitHubPackagesRegistryUrl = (raw: unknown): boolean => {
      if (typeof raw !== 'string' || !raw.trim()) return false
      try {
        const parsed = new URL(raw.trim())
        return parsed.protocol === 'https:' && parsed.hostname.toLowerCase() === 'npm.pkg.github.com'
      } catch {
        return false
      }
    }
    let detectedProjectType: string = 'general'
    if (hasAppsWeb && hasAppsApi) {
      detectedProjectType = 'fullstack'
    } else if (hasWebFramework) {
      detectedProjectType = 'frontend'
    } else if (hasAppsApi || hasNest) {
      detectedProjectType = 'backend'
    } else if (hasAction) {
      detectedProjectType = 'github-action'
    } else if (hasPublishablePackage && pkg?.bin) {
      detectedProjectType = 'cli'
    } else if (hasPublishablePackage) {
      detectedProjectType = 'npm-library'
    }
    const detectedPublishPackage = hasPublishablePackage && detectedProjectType !== 'github-action'
    const detectedNpmRegistry: 'npmjs' | 'github' | undefined = detectedPublishPackage
      ? isGitHubPackagesRegistryUrl(pkg?.publishConfig?.registry)
        ? 'github'
        : 'npmjs'
      : undefined

    const extractSafeCustomHost = (raw: unknown): string => {
      if (typeof raw !== 'string' || !raw.trim()) return ''
      try {
        const u = new URL(raw.trim())
        if (u.protocol !== 'https:') return ''
        const h = u.hostname.toLowerCase().replace(/\.+$/, '')
        if (
          !h ||
          h === 'localhost' ||
          h === 'github.com' ||
          h.endsWith('.github.com') ||
          h === 'npmjs.com' ||
          h === 'www.npmjs.com' ||
          h === 'example.com' ||
          h.endsWith('.example.com') ||
          h.endsWith('.vercel.app')
        ) {
          return ''
        }
        return h
      } catch {
        return ''
      }
    }

    let detectedDomains:
      | { production: string; staging: string; hotfix: string; development: string }
      | null
      | undefined
    if (!isWebOrBackend && detectedProjectType !== 'general') {
      detectedDomains = null
    } else if (isWebOrBackend) {
      let hostCandidate = ''
      const prodManifestPath = join(repoRoot, 'github-apps/app-manifest.prod.json')
      if (existsSync(prodManifestPath)) {
        try {
          const m = JSON.parse(readFileSync(prodManifestPath, 'utf8')) as { url?: unknown }
          hostCandidate = extractSafeCustomHost(m.url)
        } catch {
          hostCandidate = ''
        }
      }
      if (!hostCandidate && pkg?.homepage) {
        hostCandidate = extractSafeCustomHost(pkg.homepage)
      }
      const four = hostCandidate ? resolveFourStageCustomDomains(hostCandidate) : null
      if (four) {
        detectedDomains = {
          production: four.production,
          staging: four.staging,
          hotfix: four.hotfix,
          development: four.development
        }
      }
    }

    return {
      projectType: detectedProjectType,
      publishPackage: detectedPublishPackage,
      npmRegistry: detectedNpmRegistry,
      domains: detectedDomains
    }
  })()

  writeIfAllowed(
    '.github/eggy.json',
    `${JSON.stringify(
      {
        ...(detectedRepoMeta.projectType !== 'general'
          ? { projectType: detectedRepoMeta.projectType }
          : {}),
        ...(detectedRepoMeta.publishPackage
          ? {
              publishPackage: true,
              ...(detectedRepoMeta.npmRegistry ? { npmRegistry: detectedRepoMeta.npmRegistry } : {})
            }
          : detectedRepoMeta.projectType !== 'general'
            ? { publishPackage: false }
            : {}),
        ...(detectedRepoMeta.domains !== undefined ? { domains: detectedRepoMeta.domains } : {}),
        mainBranch,
        devBranch,
        releaseBranch: 'release/v*',
        hotfixBranch: 'hotfix/v*',
        accountType: detectedAccountType,
        gitopsMode: eggyAppSlug === 'none' ? 'actions' : 'app',
        dependabotMode: eggyAppSlug === 'none' ? 'draft-pool' : 'branch-pool',
        ...(eggyAppSlug === 'none' ? {} : { dependabotPoolBranch: 'chore/dependabot' }),
        devQueueLock: detectedAccountType === 'organization' ? 'ready-only' : 'all',
        autoMerge: true,
        syncFloatingTags: true,
        requiredChecks: ['test'],
        ...(resolvedReviewerConfig.provider !== 'coderabbit' ||
        (resolvedReviewerConfig.providers?.length ?? 0) > 1 ||
        resolvedReviewerConfig.reviewDrafts
          ? { reviewer: resolvedReviewerConfig }
          : {})
      },
      null,
      2
    )}\n`
  )
  const dependabotPkgEcosystem =
    ecosystem === 'node'
      ? 'npm'
      : ecosystem === 'go'
        ? 'gomod'
        : ecosystem === 'rust'
          ? 'cargo'
          : ecosystem === 'python'
            ? 'pip'
            : ecosystem === 'ruby'
              ? 'bundler'
              : ecosystem === 'php'
                ? 'composer'
                : ecosystem === 'dotnet'
                  ? 'nuget'
                  : null
  const dependabotPkgSection =
    dependabotPkgEcosystem === 'npm'
      ? [
          '  - package-ecosystem: npm',
          '    directory: /',
          `    target-branch: ${JSON.stringify(dependabotTargetBranch)}`,
          '    open-pull-requests-limit: 5',
          '    commit-message:',
          '      prefix: "chore"',
          '    labels:',
          '      - "dependencies"',
          '    schedule:',
          '      interval: weekly',
          '      day: monday',
          '    cooldown:',
          '      default-days: 7',
          '      exclude:',
          '        - "@eggysh/*"',
          '    groups:',
          '      eggysh:',
          '        patterns:',
          '          - "@eggysh/*"',
          '      npm-minor-and-patch:',
          '        patterns:',
          '          - "*"',
          '        exclude-patterns:',
          '          - "@eggysh/*"',
          '        update-types:',
          '          - "minor"',
          '          - "patch"'
        ].join('\n')
      : dependabotPkgEcosystem
        ? [
            `  - package-ecosystem: ${dependabotPkgEcosystem}`,
            '    directory: /',
            `    target-branch: ${JSON.stringify(dependabotTargetBranch)}`,
            '    open-pull-requests-limit: 5',
            '    commit-message:',
            '      prefix: "chore"',
            '    labels:',
            '      - "dependencies"',
            '    schedule:',
            '      interval: weekly',
            '      day: monday',
            '    cooldown:',
            '      default-days: 7'
          ].join('\n')
        : ''
  writeIfAllowed(
    '.github/dependabot.yml',
    [
      'version: 2',
      'updates:',
      '  - package-ecosystem: github-actions',
      '    directory: /',
      `    target-branch: ${JSON.stringify(dependabotTargetBranch)}`,
      '    open-pull-requests-limit: 5',
      '    commit-message:',
      '      prefix: "chore"',
      '    labels:',
      '      - "dependencies"',
      '    schedule:',
      '      interval: weekly',
      '      day: monday',
      '    cooldown:',
      '      default-days: 7',
      '      exclude:',
      '        - "eggysh/*"',
      '    groups:',
      '      eggysh:',
      '        patterns:',
      '          - "eggysh/*"',
      '      codeql-action:',
      '        patterns:',
      '          - "github/codeql-action*"',
      '      github-actions:',
      '        patterns:',
      '          - "*"',
      '        exclude-patterns:',
      '          - "eggysh/*"',
      '        update-types:',
      '          - "minor"',
      '          - "patch"',
      ...(dependabotPkgSection ? [dependabotPkgSection] : []),
      ''
    ].join('\n')
  )
  if (parsedReviewerProviders.includes('coderabbit')) {
    writeIfAllowed(
      '.coderabbit.yaml',
      buildCodeRabbitYamlContent({
        reviewer: resolvedReviewerConfig,
        mainBranch,
        devBranch,
        releaseBranch: 'release/v*',
        hotfixBranch: 'hotfix/v*',
        isPublic: !repoMeta.data.private
      })
    )
  }
  if (parsedReviewerProviders.includes('greptile')) {
    writeIfAllowed('greptile.json', buildGreptileJsonContent(resolvedReviewerConfig))
  }
  if (parsedReviewerProviders.includes('cursor')) {
    writeIfAllowed('.cursor/BUGBOT.md', buildCursorBugbotMarkdownContent(parsedRemote.repo))
  }
  if (parsedReviewerProviders.includes('gemini')) {
    writeIfAllowed('.gemini/config.yaml', buildGeminiConfigYamlContent(resolvedReviewerConfig))
    writeIfAllowed('.gemini/styleguide.md', buildGeminiStyleguideMarkdownContent(parsedRemote.repo))
  }
  if (!parsedReviewerProviders.includes('none')) {
    writeIfAllowed('eggy/CODE_INVARIANTS.md', buildCodeInvariantsMarkdown(parsedRemote.repo))
  }
  writeIfAllowed(
    'codecov.yml',
    [
      'coverage:',
      '  status:',
      '    project:',
      '      default:',
      '        target: auto',
      '        threshold: 1%',
      '    patch:',
      '      default:',
      '        target: auto',
      ''
    ].join('\n')
  )
  writeIfAllowed(
    '.github/release.yml',
    [
      'changelog:',
      '  categories:',
      '    - title: "🚀 Features"',
      '      labels: ["feat", "enhancement"]',
      '    - title: "🐛 Bug Fixes"',
      '      labels: ["fix", "bug"]',
      '    - title: "🛡️ Security"',
      '      labels: ["security"]',
      '    - title: "🧰 Maintenance"',
      '      labels: ["*"]',
      ''
    ].join('\n')
  )
  writeIfAllowed(
    '.github/workflows/ci.yml',
    renderPolyglotCiWorkflow({ ecosystem, mainBranch, devBranch, repoRoot })
  )
  if (eggyAppSlug === 'none') {
    const gitopsWfs = renderStandaloneGitopsActionWorkflows({ mainBranch, devBranch })
    writeIfAllowed('.github/workflows/issue.yml', gitopsWfs.issueYml)
    writeIfAllowed('.github/workflows/pr.yml', gitopsWfs.prYml)
    writeIfAllowed('.github/workflows/release.yml', gitopsWfs.releaseYml)
  }
  writeIfAllowed(
    '.githooks/pre-commit',
    renderPreCommitHook([mainBranch, devBranch, 'hotfix', 'release']),
    true
  )
  writeIfAllowed(
    '.githooks/pre-push',
    renderPrePushHook([mainBranch, devBranch, 'hotfix', 'release']),
    true
  )
  writeIfAllowed(
    '.githooks/pre-merge-commit',
    renderPreMergeCommitHook(devBranch, [mainBranch, 'hotfix', 'release']),
    true
  )
  writeIfAllowed(
    '.githooks/reference-transaction',
    renderReferenceTransactionHook(devBranch, [mainBranch, 'hotfix', 'release']),
    true
  )
  writeIfAllowed(
    '.githooks/post-checkout',
    renderPostCheckoutHook(mainBranch, devBranch),
    true
  )
  writeIfAllowed(
    '.githooks/post-merge',
    renderPostMergeHook(mainBranch, devBranch),
    true
  )

  const hasLocalSecurityScripts =
    existsSync(join(repoRoot, 'scripts/verify-security.mjs')) &&
    existsSync(join(repoRoot, 'scripts/verify-production-readiness.mjs'))
  const lintGuidancePhrase = isNodeEcosystem
    ? 'ESLint `eslint --max-warnings=0` by default, zero errors and zero warnings'
    : `the repository's native ${ecosystem} linter/static analyzer with zero warnings`
  const securityCheckCommandDesc = hasLocalSecurityScripts
    ? '`node scripts/verify-security.mjs` + `node scripts/verify-production-readiness.mjs` / `pnpm check:security`, secret & Trojan-Source `CVE-2021-42574` scan'
    : "the repository's secret, dependency, & Trojan-Source `CVE-2021-42574` security checks (`eggy commit --check` runs Eggy's built-in staged secret guard)"

  const initGitflowStrictMd = buildEggyGitflowStrictMarkdown({
    repoName: parsedRemote.repo,
    mainBranch,
    devBranch,
    hotfixBranch: 'hotfix/v*'
  })
  const initAiAutopilotMd = [
    `# AI Prompt-to-Production Autopilot Playbook (\`eggy/AI_AUTOPILOT.md\`) — \`${parsedRemote.repo}\``,
    '',
    '> **Core Mission:** Every AI coding agent working in this Eggy-governed repository MUST keep branch governance, verification checks, and per-prompt local commits (`1 completed prompt = 1 new local commit whenever files changed`) automatic and friction-free.',
    '',
    '## Mandatory Per-Prompt Protocol (`1 Prompt Completed = 1 Local Commit`)',
    '',
    `1. **Strict Governed Task Branches (\`release/*\` & \`hotfix/v*\` Are \`fix/*\`-ONLY; Auto-\`eggy task <non-fix>\` Onto \`${devBranch}\`):**`,
    `   - Never commit directly on \`${mainBranch}\`, \`${devBranch}\`, \`release/*\`, or \`hotfix/*\`, and NEVER run manual \`git checkout -b\` or \`git switch -c\`.`,
    '   - `release/*` (`release/v*`) and `hotfix/v*` strictly accept **ONLY non-breaking `fix/*` (`fix: <summary>`)** task branches (`eggy task fix "<summary>" --release` or `eggy task fix "<summary>" --hotfix`).',
    `   - Whenever the user prompts **ANY non-\`fix\` task** (\`feat\`, \`docs\`, \`refactor\`, \`perf\`, \`chore\`, \`test\`, \`ci\`, \`build\`, \`style\`, \`security\`, \`revert\`, or any breaking \`!\` change) — **even while checked out on \`release/*\`, \`hotfix/v*\`, \`${mainBranch}\`, \`${devBranch}\`, or an active \`fix/*\` staging/hotfix branch** — immediately run \`eggy task <type> "<short-task-title>"\` (append \`--carry\` only if moving uncommitted edits belonging to that task) so Eggy immediately creates/links the 1:1 GitHub Issue and creates-or-checkouts \`<type>/<slug>\` from \`origin/${devBranch}\`.`,
    `   - Keep only standing branches (\`${mainBranch}\` and \`${devBranch}\`) locally once task branches merge (except unrelated local branches that still contain unmerged commits).`,
    '2. **Enforce Eggy\'s 5 Smart Mandatory Task Rules (Every Task Started via `eggy task` or Eggy Studio):**',
    '   - **Rule 1 — Real Behavioral Automated Tests:** Add or update real behavioral unit tests (plus integration, component, and E2E tests as applicable) executing actual runtime logic — **zero fake import-scanner tests**.',
    '   - **Rule 2 — Public-Contract `README.md` Synchronized:** Update `README.md` only when public commands, flags, environment variables, or external API contracts change.',
    '   - **Rule 3 — Two-Speed Test Verification:** Run fast targeted checks (`verify:fast`) for iterative local commits, and execute full unit/integration/component/E2E suites with **100% pass** before push or release.',
    `   - **Rule 4 — Code Lint:** Run code lint verification (${lintGuidancePhrase}).`,
    `   - **Rule 5 — Zero-Risk Security Checks:** Run zero-risk security checks (${securityCheckCommandDesc}) with zero findings.`,
    `3. **1 Completed Prompt = 1 New Local Commit (\`eggy commit\`):** Every single time you finish executing **any** user prompt that modifies, adds, or deletes any file (\`git status --porcelain\` non-empty; pure read-only Q&A with 0 changed files skips committing), run \`eggy commit --check --title "<type>[(<scope>)]: <summary>" --desc "<concise change description>"\` **exactly once** (or \`npx --yes @eggysh/cli@latest commit --check ...\` if \`eggy\` is not globally in \`PATH\`) **before** ending your reply:`,
    `   - Syncs latest \`origin/<baseBranch>\` first (\`origin/${devBranch}\` for \`${devBranch}\` tasks, \`origin/release/v*\` for \`--release\` \`fix/*\` tasks, or \`origin/hotfix/v*\` for \`--hotfix\` \`fix/*\` tasks; falling back to local \`<baseBranch>\` when offline).`,
    '   - If merge conflicts (`<<<<<<< / ======= / >>>>>>>`) occur, resolve every conflict semantically preserving both upstream and branch intent, re-run non-committing scoped checks, then run `eggy commit --check` once.',
    '   - Runs fast uncommitted checks and creates **1 new local Conventional Commit** without pushing.',
    '4. **Never Auto-Push, Release, or Deploy:** Never execute `eggy push`, `git push`, `eggy release`, `eggy production`, or ad-hoc deployments unless explicitly requested by the user.',
    `5. **Zero-Garbage-Branch & Worktree Hygiene:** After explicit pushes/releases/syncs (\`eggy push\`, \`eggy production\`, \`eggy sync --clean\`), ensure idle local clones keep only \`${mainBranch}\` and \`${devBranch}\` (except unrelated local branches that still contain unmerged commits) with zero leftover merged branches or abandoned linked \`git worktree\` directories (verify no work remains to preserve, remove via \`git worktree remove\`, then \`git worktree prune\`).`,
    ''
  ].join('\n')

  writeIfAllowed('eggy/GITFLOW_STRICT.md', initGitflowStrictMd)
  writeIfAllowed('eggy/AI_AUTOPILOT.md', initAiAutopilotMd)
  writeIfAllowed(
    'eggy/SECRET_ENV_POLICY.md',
    buildEggySecretEnvPolicyMarkdown({ repoName: parsedRemote.repo })
  )
  if (isNodeEcosystem) {
    writeIfAllowed(
      'eggy/scaffolding/secret-env-policy.ts',
      buildSecretEnvPolicyScaffoldTs()
    )
  }

  const eggyAgentsRuleSection = [
    '## Eggy GitFlow & Per-Prompt Local Auto-Commit Rule (Non-Negotiable)',
    '',
    `- **Strict Eggy GitFlow & \`release/*\` / \`hotfix/v*\` \`fix/*\`-Only Routing (\`eggy/GITFLOW_STRICT.md\` & \`eggy/AI_AUTOPILOT.md\`):** Never commit directly on protected branches (\`${mainBranch}\`, \`${devBranch}\`, \`release/*\`, \`hotfix/*\`), never create branches manually via \`git checkout -b\` / \`git switch -c\`, and never push, tag, merge into protected branches, release, or deploy (\`eggy push\`, \`git push\`, \`eggy release\`, \`eggy production\`) unless explicitly requested by the user. \`release/*\` and \`hotfix/v*\` strictly accept **non-breaking \`fix/*\`** branches only (\`eggy task fix "<summary>" --release\` / \`--hotfix\`); whenever the user prompts any non-\`fix\` task — even while on \`release/*\`, \`hotfix/v*\`, \`${mainBranch}\`, \`${devBranch}\`, or a \`fix/*\` staging/hotfix branch — automatically run \`eggy task <type> "<summary>"\` to create the 1:1 GitHub Issue immediately and create-or-checkout \`<type>/<slug>\` from \`origin/${devBranch}\`, keeping only standing \`${mainBranch}\` and \`${devBranch}\` branches locally once tasks merge.`,
    `- **Mandatory 5 Smart Eggy Task Rules & \`1 Prompt Completed = 1 New Local Commit\` (\`eggy commit\`):** For every task started via \`eggy task\` or Eggy Studio, ALWAYS: (1) add or update real behavioral unit tests executing actual runtime logic (zero fake import-scanner tests), plus integration, component, and E2E tests as applicable; (2) update \`README.md\` only on public contract changes; (3) run fast targeted checks for local commits and full unit/integration/component/E2E suites (100% pass) before push or release; (4) run code lint (${lintGuidancePhrase}); and (5) run zero-risk security checks (${securityCheckCommandDesc}). Whenever any completed prompt changes files (\`git status --porcelain\` non-empty) and passes checks, sync \`origin/<baseBranch>\` first (resolving conflicts semantically), run fast non-committing scoped checks, and auto-commit locally via \`eggy commit --check --title "<type>[(<scope>)]: <summary>" --desc "<concise change description>"\` **exactly once** (or \`npx --yes @eggysh/cli@latest commit --check ...\`, without pushing).`,
    `- **Zero-Garbage-Branch & Worktree Hygiene:** When idle after explicit \`eggy push\` / \`eggy production\` / \`eggy sync --clean\`, keep only \`${mainBranch}\` and \`${devBranch}\` locally (except unrelated local branches that still contain unmerged commits) with zero stale merged branches or abandoned \`git worktree\` locks.`,
    `- **Universal Private Secret & Env Policy (\`eggy/SECRET_ENV_POLICY.md\`):** Always store secrets & unknown server env vars as private/Sensitive (\`type: "sensitive"\` on Vercel with isolated \`["production"]\`, encrypted Secrets on GitHub Actions, \`is_shown_once: true\` runtime-only on Coolify, \`secret_text\` on Cloudflare, \`--visibility secret\` on Expo EAS), and never expose secrets in \`NEXT_PUBLIC_*\` or CLI flags.`,
    ''
  ].join('\n')

  const initOnDemandLinks = [
    '- [eggy/GITFLOW_STRICT.md](./eggy/GITFLOW_STRICT.md)',
    '- [eggy/AI_AUTOPILOT.md](./eggy/AI_AUTOPILOT.md)',
    '- [eggy/SECRET_ENV_POLICY.md](./eggy/SECRET_ENV_POLICY.md)'
  ].join('\n')

  const defaultInitAgentsMd = [
    '# AGENTS.md',
    '',
    `Instructions for AI coding agents working in **${parsedRemote.repo}** (${ecosystem} repository governed by Eggy GitOps). Load domain specifications on demand:`,
    initOnDemandLinks,
    '',
    eggyAgentsRuleSection
  ].join('\n')

  const defaultInitClaudeGeminiMd = `@AGENTS.md\n\nOn-demand domain specifications (read only the spec relevant to your edit):\n${initOnDemandLinks}\n`

  const eggyCopilotRuleBullet = `- **Mandatory Eggy GitFlow (\`release/*\` & \`hotfix/v*\` \`fix/*\`-Only), 5 Smart Task Rules, & Per-Prompt Local Auto-Commit (\`1 Prompt Completed = 1 New Commit\` via \`eggy commit\`):** Obey [AGENTS.md](../AGENTS.md), [eggy/GITFLOW_STRICT.md](../eggy/GITFLOW_STRICT.md), [eggy/SECRET_ENV_POLICY.md](../eggy/SECRET_ENV_POLICY.md), and [eggy/AI_AUTOPILOT.md](../eggy/AI_AUTOPILOT.md). Never commit on \`${mainBranch}\`/\`${devBranch}\`/\`release/*\`/\`hotfix/*\`, never run \`git checkout -b\` / \`git switch -c\` manually, and never push/release/deploy unless requested; \`release/*\` and \`hotfix/v*\` strictly accept non-breaking \`fix/*\` branches only, so automatically run \`eggy task <type> "<summary>"\` onto \`${devBranch}\` whenever any non-\`fix\` task is requested; for every task, ALWAYS (1) add/update real behavioral tests executing actual runtime logic (zero fake import-scanner tests), (2) update \`README.md\` only on public contract changes, (3) run fast targeted checks locally and full suites (100% pass) before push/release, (4) run code lint (${lintGuidancePhrase}), and (5) run zero-risk security checks (${securityCheckCommandDesc}); whenever a completed prompt changes any file (\`git status --porcelain\` non-empty), finish by running \`eggy commit --check\` once before replying.`
  const defaultInitCopilotMd = [
    `# GitHub Copilot Instructions — ${parsedRemote.repo}`,
    '',
    'See [AGENTS.md](../AGENTS.md), [eggy/GITFLOW_STRICT.md](../eggy/GITFLOW_STRICT.md), [eggy/SECRET_ENV_POLICY.md](../eggy/SECRET_ENV_POLICY.md), and [eggy/AI_AUTOPILOT.md](../eggy/AI_AUTOPILOT.md) for repository governance rules.',
    '',
    eggyCopilotRuleBullet,
    ''
  ].join('\n')

  const writeOrEnsureAiDoc = (
    relPath: string,
    defaultContent: string,
    appendIfMissingMarker: { marker: string; appendBlock: string }
  ) => {
    const abs = join(repoRoot, relPath)
    let existingLst: ReturnType<typeof lstatSync> | null = null
    try {
      existingLst = lstatSync(abs)
    } catch {
      existingLst = null
    }
    if (existingLst?.isSymbolicLink()) {
      throw new CliError(`Refusing to overwrite symbolic link '${relPath}' inside '${repoRoot}'.`)
    }
    if (!existingLst || options.overwrite) {
      writeIfAllowed(relPath, defaultContent)
      return
    }
    if (!existingLst.isFile() || existingLst.size > AI_DOC_APPEND_MAX_BYTES) return
    const existingText = readFileSync(abs, 'utf8')
    if (existingText.includes(appendIfMissingMarker.marker)) {
      return
    }
    assertSafeRepoWriteTarget(repoRoot, abs, relPath)
    const mergedContent = `${existingText.trimEnd()}\n\n${appendIfMissingMarker.appendBlock.trimEnd()}\n`
    const tmpFile = `${abs}.eggy-tmp-${process.pid}-${randomBytes(6).toString('hex')}`
    try {
      writeFileSync(tmpFile, mergedContent, { encoding: 'utf8' })
      renameSync(tmpFile, abs)
    } catch (err) {
      rmSync(tmpFile, { force: true })
      throw err
    }
    writtenFiles.push(relPath)
  }

  writeOrEnsureAiDoc('AGENTS.md', defaultInitAgentsMd, {
    marker: aiDocAppendMarkers['AGENTS.md']!,
    appendBlock: eggyAgentsRuleSection
  })
  writeOrEnsureAiDoc('CLAUDE.md', defaultInitClaudeGeminiMd, {
    marker: aiDocAppendMarkers['CLAUDE.md']!,
    appendBlock: defaultInitClaudeGeminiMd
  })
  writeOrEnsureAiDoc('GEMINI.md', defaultInitClaudeGeminiMd, {
    marker: aiDocAppendMarkers['GEMINI.md']!,
    appendBlock: defaultInitClaudeGeminiMd
  })
  writeOrEnsureAiDoc('.github/copilot-instructions.md', defaultInitCopilotMd, {
    marker: aiDocAppendMarkers['.github/copilot-instructions.md']!,
    appendBlock: eggyCopilotRuleBullet
  })

  if (devBranchCreated && safeOriginUrl) {
    try {
      const credArgs = gitCredentialArgs(safeOriginUrl)
      exec('git', [...credArgs, 'fetch', 'origin', devBranch], {
        cwd: repoRoot,
        env: {
          ...localGitEnv,
          GH_TOKEN: auth.token,
          GH_HOST: auth.hostname || 'github.com'
        }
      })
    } catch {
      // Non-fatal if remote transport is custom/mocked
    }
  }

  exec('git', ['config', '--local', 'eggy.hooksTrusted', 'true'], {
    cwd: repoRoot,
    env: localGitEnv
  })
  reinforceLocalBranchLocksAndTrustedHooks({
    repoRoot,
    repoOwner: parsedRemote.owner,
    actorLogin: identity.login,
    devBranch,
    hotfixBranch: 'hotfix',
    exec,
    env: localGitEnv
  })

  if (detectedRepoMeta.publishPackage && detectedRepoMeta.npmRegistry !== 'github') {
    warnings.push(
      "Package publishing detected: run 'eggy npm trust' once to enable 100% hands-free npmjs.com OIDC publishing forever (zero manual browser /access setup)."
    )
  }

  const codeRabbitCliProbe = probeLocalCodeRabbitCli({
    coderabbitCli: options.coderabbitCli,
    cwd: repoRoot,
    env,
    exec,
    log
  })

  return {
    repository: fullRepo,
    ecosystem,
    mainBranch,
    devBranch,
    devBranchCreated,
    rulesetsApplied: rulesetRes.applied,
    eggyAppSlug,
    coderabbitCli: codeRabbitCliProbe,
    writtenFiles,
    warnings,
    actor: identity
  }
}

export interface StatusWorkflowOptions {
  cwd?: string
  repo?: string
  devBranch?: string
  offline?: boolean
  timeoutMs?: string | number
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  readGhCliToken?: (hostname: string) => string | null
}

export interface StatusWorkflowResult {
  repository: string | null
  ecosystem: PolyglotEcosystem
  currentBranch: string
  baseBranch: string
  mainBranch: string
  devBranch: string
  linkedIssueNumber: number | null
  linkedIssueTitle: string | null
  workingTreeClean: boolean
  hasConflicts: boolean
  inProgressGitOperation: string | null
  aheadOfDev: number
  behindDev: number
  stashCount: number
  eggyAutoStashCount: number
  conflictAutoStashCount: number
  redundantStashCount: number
  commitsSinceLatestTag: number
  bumpType: string
  latestTag: string | null
  nextCalculatedTag: string
  devQueueLocked: boolean
  activeDevPrNumber: number | null
  activeDevPrTitle: string | null
  parkedDepsPrCount: number
  nextRecommendedCommand: string
}

/**
 * `eggy status` — Fast local + remote GitOps telemetry snapshot (branch, Issue link,
 * ahead/behind `dev`, `dev` queue lock state, and next calculated SemVer release version).
 */
export async function runStatusWorkflow(
  options: StatusWorkflowOptions = {}
): Promise<StatusWorkflowResult> {
  const env = options.env ?? process.env
  const localGitEnv = buildLocalGitSubprocessEnv(env)
  const baseCwd = resolve(options.cwd ?? process.cwd())
  const exec = options.exec ?? defaultExecRunner

  let repoRoot: string
  try {
    repoRoot = resolve(
      exec('git', ['rev-parse', '--show-toplevel'], { cwd: baseCwd, env: localGitEnv }).trim()
    )
  } catch {
    throw new CliError(`Current directory '${baseCwd}' is not inside a Git repository.`)
  }

  const cfg = loadRepoEggyPushConfig(repoRoot, options.devBranch)
  const ecosystem = detectPolyglotEcosystem(repoRoot)
  let currentBranch = 'HEAD'
  try {
    currentBranch =
      exec('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], {
        cwd: repoRoot,
        env: localGitEnv
      }).trim() || 'HEAD'
  } catch {
    currentBranch = 'HEAD'
  }

  let linkedIssueNumber: number | null = null
  try {
    const rawNum = exec('git', ['config', '--get', `branch.${currentBranch}.eggyIssue`], {
      cwd: repoRoot,
      env: localGitEnv
    }).trim()
    const n = Number.parseInt(rawNum, 10)
    if (Number.isSafeInteger(n) && n >= 1) linkedIssueNumber = n
  } catch {
    linkedIssueNumber = null
  }

  let linkedIssueTitle: string | null = null
  try {
    const rawTitle = exec('git', ['config', '--get', `branch.${currentBranch}.eggyTitle`], {
      cwd: repoRoot,
      env: localGitEnv
    }).trim()
    if (rawTitle) linkedIssueTitle = stripControlChars(rawTitle)
  } catch {
    linkedIssueTitle = null
  }

  let baseBranch = cfg.devBranch
  try {
    const rawBase = exec('git', ['config', '--get', `branch.${currentBranch}.eggyBase`], {
      cwd: repoRoot,
      env: localGitEnv
    }).trim()
    if (rawBase) baseBranch = stripControlChars(rawBase)
  } catch {
    baseBranch = cfg.devBranch
  }

  const conflicts = detectLocalConflicts({ repoRoot, exec, env: localGitEnv })
  const inProgressOp = detectInProgressGitOperation({ repoRoot, exec, env: localGitEnv })
  const dirty = exec('git', ['status', '--porcelain'], { cwd: repoRoot, env: localGitEnv }).trim()
  let repository: string | null = null
  try {
    const originUrl = exec('git', ['remote', 'get-url', 'origin'], {
      cwd: repoRoot,
      env: localGitEnv
    }).trim()
    const parsed = parseGitHubRepoFromRemoteUrl(originUrl)
    if (parsed) repository = `${parsed.owner}/${parsed.repo}`
  } catch {
    repository = null
  }
  if (options.repo) {
    const t = parseRepoTarget(options.repo)
    if (t.owner) repository = `${t.owner}/${t.name}`
  }

  let aheadOfDev = 0
  let behindDev = 0
  try {
    const counts = exec(
      'git',
      ['rev-list', '--left-right', '--count', `origin/${baseBranch}...HEAD`],
      { cwd: repoRoot, env: localGitEnv }
    )
      .trim()
      .split(/\s+/)
    behindDev = Number.parseInt(counts[0] || '0', 10) || 0
    aheadOfDev = Number.parseInt(counts[1] || '0', 10) || 0
  } catch {
    aheadOfDev = 0
    behindDev = 0
  }

  let rawTags: string[] = []
  try {
    rawTags = exec('git', ['tag', '--list', 'v*'], { cwd: repoRoot, env: localGitEnv })
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
  } catch {
    rawTags = []
  }

  const latestSemverTag = findLatestReleaseTag(rawTags)
  let commitSubjects: Array<{ sha: string; subject: string; body: string }> = []
  try {
    const logRange = latestSemverTag ? `v${latestSemverTag.version}..HEAD` : 'HEAD'
    const rawLog = exec('git', ['log', '--no-merges', '--format=%H%x1f%s%x1f%b%x1e', logRange], {
      cwd: repoRoot,
      env: localGitEnv
    })
    commitSubjects = rawLog
      .split('\x1e')
      .map((rec) => rec.trim())
      .filter(Boolean)
      .map((rec) => {
        const [sha = '', subject = '', body = ''] = rec.split('\x1f')
        return { sha: sha.trim(), subject: subject.trim(), body: body.trim() }
      })
  } catch {
    commitSubjects = []
  }

  const versionPlan = calculateReleaseVersionPlan({
    existingTagNames: rawTags,
    commits: commitSubjects
  })

  let devQueueLocked = false
  let activeDevPrNumber: number | null = null
  let activeDevPrTitle: string | null = null
  let parkedDepsPrCount = 0

  if (!options.offline && repository) {
    try {
      const auth = resolveGitHubToken({ env, readGhCliToken: options.readGhCliToken })
      const client = createGitHubClient({
        token: auth.token,
        apiUrl: env.GITHUB_API_URL,
        graphqlUrl: env.GITHUB_GRAPHQL_URL,
        timeoutMs: options.timeoutMs
      })
      const [owner = '', repo = ''] = repository.split('/')
      const prs = await client.request<
        Array<{
          number?: unknown
          title?: unknown
          draft?: unknown
          user?: { login?: unknown; type?: unknown } | null
          head?: { ref?: unknown; label?: unknown; repo?: { full_name?: unknown; fork?: unknown } | null } | null
        }>
      >(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls?state=open&base=${encodeURIComponent(cfg.devBranch)}&per_page=100`
      )
      if (prs.ok && Array.isArray(prs.data)) {
        parkedDepsPrCount = prs.data.filter(
          (p) =>
            typeof p.number === 'number' &&
            isSameRepoPullRequestHead(p.head, repository!, owner) &&
            isParkedDraftTrustedBotPr(p, repository!, cfg.devAllowedBots)
        ).length

        const lockPr = prs.data.find(
          (p) =>
            typeof p.number === 'number' &&
            isSameRepoPullRequestHead(p.head, repository!, owner) &&
            !isParkedDraftTrustedBotPr(p, repository!, cfg.devAllowedBots) &&
            (cfg.devQueueLock === 'ready-only' ? p.draft === false : true)
        )
        if (lockPr && typeof lockPr.number === 'number') {
          devQueueLocked = cfg.devQueueLock !== 'off'
          activeDevPrNumber = lockPr.number
          activeDevPrTitle =
            typeof lockPr.title === 'string' ? stripControlChars(lockPr.title) : null
        }
      }
    } catch {
      // Offline or unauthenticated fallback stays purely local
    }
  }

  const stashSummary = summarizeRepositoryStashes(
    inspectRepositoryStashes({
      repoRoot,
      mainBranch: cfg.mainBranch,
      devBranch: cfg.devBranch,
      exec,
      env: localGitEnv
    })
  )

  const isOnProtectedBase =
    currentBranch === cfg.mainBranch ||
    currentBranch === cfg.devBranch ||
    currentBranch === cfg.hotfixBranch ||
    Boolean(cfg.hotfixBranch && currentBranch.startsWith(`${cfg.hotfixBranch}/`)) ||
    currentBranch.startsWith('release/') ||
    currentBranch === 'HEAD'
  const nextRecommendedCommand =
    conflicts.length > 0 || inProgressOp
      ? 'Resolve local Git conflicts first, then re-run eggy status'
      : stashSummary.conflictAutoStashCount > 0
        ? 'eggy stash list (inspect unapplied Eggy auto-stash before release)'
        : stashSummary.redundantStashCount > 0
          ? 'eggy stash clean (or eggy sync --clean to remove redundant stashes)'
          : isOnProtectedBase
            ? currentBranch === cfg.devBranch && commitSubjects.length > 0
              ? 'eggy task (start a new work branch) or eggy release (stage next SemVer release)'
              : 'eggy task (start a governed Issue + linked work branch)'
            : dirty.length > 0 || aheadOfDev > 0 || behindDev > 0
              ? 'eggy push'
              : 'Implement your changes, then run eggy push'

  return {
    repository,
    ecosystem,
    currentBranch,
    baseBranch,
    mainBranch: cfg.mainBranch,
    devBranch: cfg.devBranch,
    linkedIssueNumber,
    linkedIssueTitle,
    workingTreeClean: dirty.length === 0,
    hasConflicts: conflicts.length > 0,
    inProgressGitOperation: inProgressOp,
    aheadOfDev,
    behindDev,
    stashCount: stashSummary.stashCount,
    eggyAutoStashCount: stashSummary.eggyAutoStashCount,
    conflictAutoStashCount: stashSummary.conflictAutoStashCount,
    redundantStashCount: stashSummary.redundantStashCount,
    commitsSinceLatestTag: commitSubjects.length,
    bumpType: versionPlan.bump,
    latestTag: versionPlan.previousTag,
    nextCalculatedTag: versionPlan.nextTag,
    devQueueLocked,
    activeDevPrNumber,
    activeDevPrTitle,
    parkedDepsPrCount,
    nextRecommendedCommand
  }
}

export interface SyncWorkflowOptions {
  cwd?: string
  repo?: string
  devBranch?: string
  carry?: boolean
  clean?: boolean
  resolve?: boolean | 'auto' | 'ours' | 'theirs'
  pruneRemote?: boolean
  dryRun?: boolean
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  fetch?: typeof globalThis.fetch
  readGhCliToken?: (hostname: string) => string | null
  log?: (line: string) => void
}

export interface SyncWorkflowResult {
  dryRun?: boolean
  currentBranch: string
  devBranch: string
  devSha: string
  stashed: boolean
  stashRestored: boolean
  prunedRedundantStashes?: number
  deletedLocalBranches: string[]
  deletedRemoteBranches?: string[]
  preservedLocalBranches: Array<{ branch: string; reason: string }>
  reactivatedRulesets?: string[]
  resolvedSyncBranch?: string
  replayedCommits?: string[]
  warnings: string[]
}

/**
 * Self-heals any Eggy branch protection ruleset (`Eggy <dev> Protection`, `eggy-<dev>-governance`,
 * or `Eggy release Protection`) if an earlier process crash ever left `enforcement: "disabled"`.
 */
export async function selfHealDisabledEggyRulesets(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  mainBranch: string
  devBranch: string
}): Promise<string[]> {
  const { client, repoPath, mainBranch, devBranch } = options
  const listRes = await client.request<
    Array<{ id?: unknown; name?: unknown; target?: unknown; enforcement?: unknown }>
  >(`${repoPath}/rulesets?per_page=100`)
  if (!listRes.ok || !Array.isArray(listRes.data)) return []

  const watchedNames = new Set([
    `Eggy ${mainBranch} Protection`,
    `eggy-${mainBranch}-governance`,
    `Eggy ${devBranch} Protection`,
    `eggy-${devBranch}-governance`,
    'Eggy release Protection'
  ])
  const reactivated: string[] = []
  for (const item of listRes.data) {
    if (
      typeof item?.id !== 'number' ||
      typeof item?.name !== 'string' ||
      !watchedNames.has(item.name) ||
      item.enforcement !== 'disabled'
    ) {
      continue
    }
    const fullRs = await client.request<Record<string, unknown>>(
      `${repoPath}/rulesets/${item.id}`
    )
    if (!fullRs.ok || !fullRs.data || fullRs.data.enforcement !== 'disabled') continue
    const putRes = await client.request(`${repoPath}/rulesets/${item.id}`, {
      method: 'PUT',
      body: {
        name: fullRs.data.name,
        target: fullRs.data.target ?? 'branch',
        enforcement: 'active',
        bypass_actors: Array.isArray(fullRs.data.bypass_actors)
          ? fullRs.data.bypass_actors
          : [],
        conditions: fullRs.data.conditions,
        rules: fullRs.data.rules
      }
    })
    if (putRes.ok) {
      reactivated.push(item.name)
    }
  }
  return reactivated
}

/**
 * `eggy sync` — Fetch & prune all remotes/tags, fast-forward local `dev` & `main`,
 * safely prune merged local branches, and optionally keep uncommitted changes (`--carry`).
 */
export async function runSyncWorkflow(options: SyncWorkflowOptions = {}): Promise<SyncWorkflowResult> {
  const env = options.env ?? process.env
  const localGitEnv = buildLocalGitSubprocessEnv(env)
  const baseCwd = resolve(options.cwd ?? process.cwd())
  const exec = options.exec ?? defaultExecRunner
  const log = options.log ?? (() => {})
  const warnings: string[] = []

  let repoRoot: string
  try {
    repoRoot = resolve(
      exec('git', ['rev-parse', '--show-toplevel'], { cwd: baseCwd, env: localGitEnv }).trim()
    )
  } catch {
    throw new CliError(`Current directory '${baseCwd}' is not inside a Git repository.`)
  }

  const conflicts = detectLocalConflicts({ repoRoot, exec, env: localGitEnv })
  if (conflicts.length > 0) {
    throw new CliError(`Resolve local Git conflicts before syncing: ${conflicts.join(', ')}.`)
  }
  const activeOp = detectInProgressGitOperation({ repoRoot, exec, env: localGitEnv })
  if (activeOp) {
    throw new CliError(`Complete or abort the in-progress Git ${activeOp} before syncing.`)
  }

  const cfg = loadRepoEggyPushConfig(repoRoot, options.devBranch)
  let originUrl = ''
  try {
    originUrl = exec('git', ['remote', 'get-url', 'origin'], {
      cwd: repoRoot,
      env: localGitEnv
    }).trim()
  } catch {
    throw new CliError("Git remote 'origin' is not configured in this repository.")
  }
  const safeOriginUrl = validateGitRemoteUrl(originUrl)
  const credArgs = gitCredentialArgs(safeOriginUrl)

  let gitNetEnv: NodeJS.ProcessEnv = { ...localGitEnv, GIT_TERMINAL_PROMPT: '0' }
  let resolvedSyncToken: string | null = null
  try {
    const auth = resolveGitHubToken({ env, readGhCliToken: options.readGhCliToken })
    resolvedSyncToken = auth.token
    gitNetEnv = { ...gitNetEnv, GH_TOKEN: auth.token, GH_HOST: auth.hostname || 'github.com' }
  } catch {
    // Allow SSH remotes to sync without gh token
  }

  let currentBranch = cfg.devBranch
  try {
    currentBranch =
      exec('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], {
        cwd: repoRoot,
        env: localGitEnv
      }).trim() || 'HEAD'
  } catch {
    currentBranch = 'HEAD'
  }

  const dirty = exec('git', ['status', '--porcelain'], { cwd: repoRoot, env: localGitEnv }).trim()
  if (options.dryRun) {
    let previewDevSha = '0000000'
    try {
      previewDevSha = exec('git', ['rev-parse', `refs/remotes/origin/${cfg.devBranch}`], {
        cwd: repoRoot,
        env: localGitEnv
      }).trim()
    } catch {
      previewDevSha = '0000000'
    }
    return {
      dryRun: true,
      currentBranch,
      devBranch: cfg.devBranch,
      devSha: previewDevSha,
      stashed: dirty.length > 0,
      stashRestored: dirty.length > 0 && (options.carry ?? true),
      deletedLocalBranches: [],
      preservedLocalBranches: [],
      warnings
    }
  }

  // Fetch-First Zero-Stash Fast-Path: fetch remotes BEFORE ever stashing (fetching never mutates working tree!)
  log('Fetching remote branches & tags with --prune...')
  try {
    exec('git', [...credArgs, 'fetch', '--all', '--prune', '--tags'], {
      cwd: repoRoot,
      env: gitNetEnv
    })
  } catch {
    try {
      exec('git', [...credArgs, 'fetch', '--all', '--prune', '--tags', '--force'], {
        cwd: repoRoot,
        env: gitNetEnv
      })
    } catch {
      warnings.push(
        "Secondary remote fetch failed; synchronized strictly against primary 'origin' remote."
      )
      exec('git', [...credArgs, 'fetch', 'origin', '--prune', '--tags', '--force'], {
        cwd: repoRoot,
        env: gitNetEnv
      })
    }
  }

  let stashed = false
  let stashOid = ''
  let stashRestored = false
  const carrySync = options.carry ?? true
  const syncStashMessage = carrySync
    ? `eggy: sync auto-stash on ${currentBranch}`
    : `eggy: sync auto-stash on ${currentBranch} [no-carry]`
  const ensureStashedBeforeHeadMutation = (): void => {
    if (stashed || dirty.length === 0) return
    log('Stashing uncommitted local changes before sync...')
    const pushed = pushManagedEggyStash({
      repoRoot,
      message: syncStashMessage,
      exec,
      env: localGitEnv
    })
    stashed = pushed.created
    stashOid = pushed.oid
  }

  if (dirty.length > 0 && (!carrySync || Boolean(options.resolve))) {
    ensureStashedBeforeHeadMutation()
  }

  // Prune stale worktree entries & release clean secondary worktrees locking standing branches
  pruneWorktreesAndReleaseCleanLocks({
    repoRoot,
    targetBranches: [cfg.mainBranch, cfg.devBranch],
    exec,
    env: localGitEnv
  })

  const deletedLocalBranches: string[] = []
  const deletedRemoteBranches: string[] = []
  const preservedLocalBranches: Array<{ branch: string; reason: string }> = []

  for (const branchToFf of [cfg.mainBranch, cfg.devBranch]) {
    try {
      const remoteSha = exec('git', ['rev-parse', `refs/remotes/origin/${branchToFf}`], {
        cwd: repoRoot,
        env: localGitEnv
      }).trim()
      if (branchToFf === currentBranch) {
        let localHeadSha = ''
        try {
          localHeadSha = exec('git', ['rev-parse', 'HEAD'], {
            cwd: repoRoot,
            env: localGitEnv
          }).trim()
        } catch {
          localHeadSha = ''
        }
        if (localHeadSha && localHeadSha === remoteSha) {
          // Zero-Stash Fast-Path: HEAD already matches `origin/<branchToFf>` — skip merge/reset & avoid unnecessary stashing!
          continue
        }
        ensureStashedBeforeHeadMutation()
        try {
          exec('git', ['merge', '--ff-only', `origin/${branchToFf}`], {
            cwd: repoRoot,
            env: localGitEnv
          })
        } catch {
          // If `origin/<devBranch>` was linearly replayed by 3-Tier Zero-Sync-Commit (and local working tree was already stashed above),
          // align local `<branchToFf>` cleanly whenever zero unique unpushed local patches (`+` in `git cherry`) exist!
          const cherryOut = exec('git', ['cherry', `origin/${branchToFf}`, 'HEAD'], {
            cwd: repoRoot,
            env: localGitEnv
          })
          const hasUnpushedLocalPatch = cherryOut
            .split(/\r?\n/)
            .some((line) => line.trim().startsWith('+'))
          if (!hasUnpushedLocalPatch) {
            exec('git', ['reset', '--hard', remoteSha], {
              cwd: repoRoot,
              env: localGitEnv
            })
          } else {
            const reason = `contains unpushed local commits not in 'origin/${branchToFf}'`
            preservedLocalBranches.push({ branch: branchToFf, reason })
            warnings.push(`Preserved local '${branchToFf}' because it ${reason}.`)
          }
        }
      } else {
        let hasLocalBranch = false
        try {
          exec('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branchToFf}`], {
            cwd: repoRoot,
            env: localGitEnv
          })
          hasLocalBranch = true
        } catch {
          hasLocalBranch = false
        }
        let safeToMoveBranch = !hasLocalBranch
        if (hasLocalBranch) {
          try {
            exec('git', ['merge-base', '--is-ancestor', branchToFf, remoteSha], {
              cwd: repoRoot,
              env: localGitEnv
            })
            safeToMoveBranch = true
          } catch {
            try {
              const cherryOut = exec('git', ['cherry', remoteSha, branchToFf], {
                cwd: repoRoot,
                env: localGitEnv
              })
              const hasUnpushedLocalPatch = cherryOut
                .split(/\r?\n/)
                .some((line) => line.trim().startsWith('+'))
              safeToMoveBranch = !hasUnpushedLocalPatch
            } catch {
              safeToMoveBranch = false
            }
          }
        }
        if (safeToMoveBranch) {
          exec('git', ['branch', '-f', branchToFf, remoteSha], {
            cwd: repoRoot,
            env: localGitEnv
          })
        } else {
          const reason = `contains unpushed local commits not in 'origin/${branchToFf}'`
          preservedLocalBranches.push({ branch: branchToFf, reason })
          warnings.push(`Preserved local '${branchToFf}' because it ${reason}.`)
        }
      }
    } catch {
      // Skip if remote branch doesn't exist yet
    }
  }

  const devSha = exec('git', ['rev-parse', `refs/remotes/origin/${cfg.devBranch}`], {
    cwd: repoRoot,
    env: localGitEnv
  }).trim()

  let reactivatedRulesets: string[] = []
  let mergedPrHeadShaByRef = new Map<string, Set<string>>()
  const originGhRepo = parseGitHubRepoFromRemoteUrl(safeOriginUrl)
  if (resolvedSyncToken && (options.fetch || (env.GITHUB_API_URL ?? '').trim() || Boolean(originGhRepo))) {
    try {
      const parsedGhRepo = options.repo
        ? (() => {
            const t = parseRepoTarget(options.repo)
            return t.owner ? { owner: t.owner, repo: t.name } : null
          })()
        : originGhRepo
      if (parsedGhRepo) {
        const ghClient = createGitHubClient({
          token: resolvedSyncToken,
          apiUrl: env.GITHUB_API_URL,
          timeoutMs: 3_500,
          fetch: options.fetch
        })
        const ghRepoPath = `/repos/${encodeURIComponent(parsedGhRepo.owner)}/${encodeURIComponent(parsedGhRepo.repo)}`
        if (options.pruneRemote !== false) {
          const remotePrune = await pruneRemoteGarbageBranches({
            client: ghClient,
            repoPath: ghRepoPath,
            repoRoot,
            mainBranch: cfg.mainBranch,
            devBranch: cfg.devBranch,
            hotfixBranch: cfg.hotfixBranch,
            dependabotPoolBranch: cfg.dependabotPoolBranch,
            activeLocalBranch: currentBranch,
            exec,
            env: localGitEnv,
            log
          })
          deletedRemoteBranches.push(...remotePrune.deletedRemoteBranches)
          mergedPrHeadShaByRef = remotePrune.mergedPrHeadShaByRef
        }
        reactivatedRulesets = await selfHealDisabledEggyRulesets({
          client: ghClient,
          repoPath: ghRepoPath,
          mainBranch: cfg.mainBranch,
          devBranch: cfg.devBranch
        })
        if (reactivatedRulesets.length > 0) {
          warnings.push(
            `Self-healed ${reactivatedRulesets.length} disabled Eggy governance ruleset(s) back to active: ${reactivatedRulesets.join(', ')}.`
          )
        }
      }
    } catch {
      // Non-fatal offline / limited-scope token fallback
    }
  }

  const isEphemeralStagingOrPoolBranch = (name: string): boolean => {
    if (
      name === 'release' ||
      name.startsWith('release/v') ||
      name === 'chore/dependabot' ||
      (cfg.dependabotPoolBranch && name === cfg.dependabotPoolBranch)
    ) {
      return true
    }
    if (
      cfg.hotfixBranch &&
      (name === cfg.hotfixBranch || name.startsWith(`${cfg.hotfixBranch}/`))
    ) {
      return true
    }
    return false
  }

  let effectiveCurrentBranch = currentBranch
  const currentMergedShas = mergedPrHeadShaByRef.get(effectiveCurrentBranch)
  const shouldLeaveCurrentBranch =
    effectiveCurrentBranch !== cfg.mainBranch &&
    effectiveCurrentBranch !== cfg.devBranch &&
    (isEphemeralStagingOrPoolBranch(effectiveCurrentBranch) ||
      Boolean(
        currentMergedShas &&
          currentMergedShas.size > 0 &&
          !existsRemoteRef(exec, repoRoot, localGitEnv, `origin/${effectiveCurrentBranch}`)
      ))
  if (shouldLeaveCurrentBranch) {
    ensureStashedBeforeHeadMutation()
    try {
      exec('git', ['checkout', cfg.devBranch, '--'], { cwd: repoRoot, env: localGitEnv })
      effectiveCurrentBranch = cfg.devBranch
    } catch {
      // Keep current branch if checkout fails
    }
  }

  const protectedSet = new Set(
    [cfg.mainBranch, cfg.devBranch, effectiveCurrentBranch].filter(Boolean)
  )

  const rawBranches = exec(
    'git',
    [
      'for-each-ref',
      '--format=%(refname:short)\t%(objectname)\t%(upstream:short)\t%(upstream:track)',
      'refs/heads'
    ],
    { cwd: repoRoot, env: localGitEnv }
  )
  for (const line of rawBranches.split(/\r?\n/)) {
    if (!line.trim()) continue
    const [localName = '', localSha = '', upstream = '', track = ''] = line.split('\t')
    if (!localName || protectedSet.has(localName)) continue
    const isEphemeralLocal = isEphemeralStagingOrPoolBranch(localName)
    const remoteCounterpartExists = existsRemoteRef(
      exec,
      repoRoot,
      localGitEnv,
      `origin/${localName}`
    )
    const isGone =
      track.includes('[gone]') ||
      (Boolean(upstream) && !existsRemoteRef(exec, repoRoot, localGitEnv, upstream))
    const mergedShasForBranch = mergedPrHeadShaByRef.get(localName)
    const confirmedMergedOnRemote = Boolean(
      mergedShasForBranch && mergedShasForBranch.size > 0 && !remoteCounterpartExists
    )
    const cleanUntrackedCandidate = Boolean(options.clean && !remoteCounterpartExists)

    if (!isGone && !isEphemeralLocal && !confirmedMergedOnRemote && !cleanUntrackedCandidate) {
      continue
    }

    const cmpBases = [
      ...(remoteCounterpartExists ? [`origin/${localName}`] : []),
      `origin/${cfg.devBranch}`,
      ...(existsRemoteRef(exec, repoRoot, localGitEnv, `origin/${cfg.mainBranch}`)
        ? [`origin/${cfg.mainBranch}`]
        : [])
    ]
    const safelyMerged = isLocalBranchSafelyMerged({
      repoRoot,
      branch: localName,
      branchSha: localSha,
      comparisonBases: cmpBases,
      mergedRemoteShas: mergedShasForBranch,
      exec,
      env: localGitEnv
    })
    if (safelyMerged) {
      pruneWorktreesAndReleaseCleanLocks({
        repoRoot,
        targetBranches: [localName],
        exec,
        env: localGitEnv
      })
      try {
        exec('git', ['branch', '-D', '--', localName], { cwd: repoRoot, env: localGitEnv })
        deletedLocalBranches.push(localName)
      } catch {
        preservedLocalBranches.push({
          branch: localName,
          reason: `could not remove local branch '${localName}'`
        })
      }
    } else if (isGone || isEphemeralLocal || confirmedMergedOnRemote) {
      preservedLocalBranches.push({
        branch: localName,
        reason: `contains unmerged local commits not yet in 'origin/${cfg.devBranch}'`
      })
    }
  }

  if (stashed && carrySync && stashOid) {
    const restoreRes = await restoreManagedEggyStash({
      repoRoot,
      oid: stashOid,
      message: syncStashMessage,
      mainBranch: cfg.mainBranch,
      devBranch: cfg.devBranch,
      targetBranch: effectiveCurrentBranch,
      exec,
      env: localGitEnv,
      log
    })
    if (restoreRes.outcome === 'applied' || restoreRes.outcome === 'dropped-redundant') {
      stashRestored = true
    } else if (restoreRes.outcome === 'parked-conflict') {
      stashRestored = false
      warnings.push(
        `Auto-stashed local changes conflicted when re-applying; your changes remain safely stored in 'git stash list' as '${restoreRes.selector ?? 'stash@{0}'}' (inspect via 'eggy stash list').`
      )
    }
  }

  // Sweep mathematically redundant stashes (Eggy auto-stashes always; manual redundant stashes on `--clean`)
  const stashPruneRes = pruneRedundantStashes({
    repoRoot,
    mainBranch: cfg.mainBranch,
    devBranch: cfg.devBranch,
    includeManual: Boolean(options.clean),
    exec,
    env: localGitEnv,
    log
  })
  const prunedRedundantStashes = stashPruneRes.pruned.length
  const remainingUnappliedEggy = stashPruneRes.remaining.filter(
    (s) => s.originKind === 'eggy-conflict' || s.originKind === 'eggy-auto'
  )
  if (remainingUnappliedEggy.length > 0 && !stashed) {
    warnings.push(
      `${remainingUnappliedEggy.length} unapplied Eggy auto-stash entry remains in 'git stash list' (inspect via 'eggy stash list').`
    )
  }

  let resolvedSyncBranch: string | undefined
  let replayedCommits: string[] | undefined
  const resolveStrategy =
    options.resolve === 'ours' || options.resolve === 'theirs'
      ? options.resolve
      : options.resolve
        ? 'auto'
        : null
  if (resolveStrategy) {
    const syncPrefix = `chore/sync-${cfg.mainBranch}-`
    let targetSyncBranch =
      effectiveCurrentBranch.startsWith(syncPrefix) &&
      existsRemoteRef(exec, repoRoot, localGitEnv, `origin/${effectiveCurrentBranch}`)
        ? effectiveCurrentBranch
        : ''
    if (!targetSyncBranch) {
      try {
        const remoteRefsRaw = exec(
          'git',
          ['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', `refs/remotes/origin/${syncPrefix}*`],
          { cwd: repoRoot, env: localGitEnv }
        )
        const firstRef = remoteRefsRaw
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find(Boolean)
        if (firstRef && firstRef.startsWith('origin/')) {
          targetSyncBranch = firstRef.slice('origin/'.length)
        }
      } catch {
        targetSyncBranch = ''
      }
    }
    if (!targetSyncBranch) {
      throw new CliError(
        `No active Tier-3 sync branch ('origin/${syncPrefix}*') found to resolve. If a sync PR is open, fetch first or check GitHub.`
      )
    }

    log(`Checking out Tier-3 sync branch '${targetSyncBranch}' from 'origin/${targetSyncBranch}'...`)
    try {
      exec('git', ['show-ref', '--verify', '--quiet', `refs/heads/${targetSyncBranch}`], {
        cwd: repoRoot,
        env: localGitEnv
      })
      exec('git', ['checkout', targetSyncBranch, '--'], { cwd: repoRoot, env: localGitEnv })
    } catch {
      exec('git', ['checkout', '-B', targetSyncBranch, `origin/${targetSyncBranch}`], {
        cwd: repoRoot,
        env: localGitEnv
      })
    }
    effectiveCurrentBranch = targetSyncBranch
    resolvedSyncBranch = targetSyncBranch

    // Identify un-replayed commits in `origin/<main>..origin/<dev>` via both durable replay ledger/trailers
    // (for semantically conflict-resolved commits whose patch changed) and patch equivalence (`git cherry`).
    const originMainSha = exec('git', ['rev-parse', `origin/${cfg.mainBranch}`], {
      cwd: repoRoot,
      env: localGitEnv
    }).trim()
    const completedShas = readLocalSyncReplayLedger({
      repoRoot,
      branch: targetSyncBranch,
      mainSha: originMainSha,
      exec,
      env: localGitEnv
    })
    const historyTrailers = new Set<string>()
    let hasZeroDiffMarkerInHistory = false
    try {
      const historyLog = exec('git', ['log', '--format=%B', `origin/${cfg.mainBranch}..HEAD`], {
        cwd: repoRoot,
        env: localGitEnv
      })
      for (const tSha of extractReplayedCommitTrailers(historyLog)) {
        historyTrailers.add(tSha)
        completedShas.add(tSha)
      }
      if (hasZeroDiffResolvedTrailer(historyLog)) {
        hasZeroDiffMarkerInHistory = true
      }
    } catch {
      // Ignore if HEAD equals origin/<main>
    }

    const cherryLines = exec('git', ['cherry', 'HEAD', `origin/${cfg.devBranch}`], {
      cwd: repoRoot,
      env: localGitEnv
    })
    const pendingShas: string[] = []
    for (const line of cherryLines.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (trimmed.startsWith('-')) {
        const eqSha = (trimmed.slice(1).trim().split(/\s+/)[0] || '').toLowerCase()
        if (eqSha) completedShas.add(eqSha)
        continue
      }
      if (!trimmed.startsWith('+')) continue
      const sha = (trimmed.slice(1).trim().split(/\s+/)[0] || '').toLowerCase()
      if (!sha) continue
      if (completedShas.has(sha)) continue
      try {
        const parentsRaw = exec('git', ['show', '-s', '--format=%P', sha], {
          cwd: repoRoot,
          env: localGitEnv
        }).trim()
        const subj = exec('git', ['show', '-s', '--format=%s', sha], {
          cwd: repoRoot,
          env: localGitEnv
        }).trim()
        if (parentsRaw.split(/\s+/).filter(Boolean).length > 1 && /^chore:\s*sync\s+/i.test(subj)) {
          continue
        }
      } catch {
        // Keep commit if inspection fails
      }
      pendingShas.push(sha)
    }

    replayedCommits = []
    for (const sha of pendingShas) {
      const shortSha = sha.slice(0, 7)
      log(`Replaying '${shortSha}' linearly onto '${targetSyncBranch}' (--empty=drop)...`)
      const headBeforePick = exec('git', ['rev-parse', 'HEAD'], {
        cwd: repoRoot,
        env: localGitEnv
      }).trim()
      try {
        const cherryArgs = [
          'cherry-pick',
          '--empty=drop',
          ...(resolveStrategy === 'ours' || resolveStrategy === 'theirs'
            ? ['-X', resolveStrategy]
            : []),
          sha
        ]
        exec('git', cherryArgs, {
          cwd: repoRoot,
          env: localGitEnv
        })
        replayedCommits.push(sha)
        completedShas.add(sha)
        recordLocalSyncReplayShas({
          repoRoot,
          branch: targetSyncBranch,
          mainSha: originMainSha,
          shas: [...completedShas],
          exec,
          env: localGitEnv
        })
        const headAfterPick = exec('git', ['rev-parse', 'HEAD'], {
          cwd: repoRoot,
          env: localGitEnv
        }).trim()
        if (headAfterPick !== headBeforePick) {
          try {
            const pickedMsg = exec('git', ['log', '-1', '--format=%B'], {
              cwd: repoRoot,
              env: localGitEnv
            })
            const cleanedPicked = sanitizeReplayedCommitBody(pickedMsg)
            const msgWithTrailer = `${cleanedPicked}\n\n${EGGY_REPLAYED_COMMIT_TRAILER}: ${sha}`
            exec('git', ['-c', 'core.hooksPath=/dev/null', 'commit', '--amend', '-m', msgWithTrailer], {
              cwd: repoRoot,
              env: localGitEnv
            })
            historyTrailers.add(sha)
          } catch {
            // Keep clean cherry-pick commit if amend fails
          }
        }
      } catch {
        const conflictedFiles = detectLocalConflicts({ repoRoot, exec, env: localGitEnv })
        throw new CliError(
          [
            `Line-level conflict while replaying commit ${shortSha} onto '${targetSyncBranch}': ${conflictedFiles.join(', ') || '(see git status)'}.`,
            '  1. Resolve all conflict markers while preserving both production main changes and the dev commit intent.',
            "  2. Run 'eggy commit' to conclude this cherry-pick commit (preserving its original Conventional Commit header).",
            "  3. Re-run 'eggy sync --resolve' to replay any remaining commits, then run 'eggy push' to promote linearly onto '" +
              cfg.devBranch +
              "' with zero sync commits."
          ].join('\n')
        )
      }
    }

    // Record durable replay completion proof in branch history for any dropped/0-diff commits
    const untraileredCompleted = [...completedShas].filter((s) => !historyTrailers.has(s))
    let isZeroDiffVsMain = false
    try {
      exec('git', ['diff', '--quiet', `origin/${cfg.mainBranch}`, 'HEAD'], {
        cwd: repoRoot,
        env: localGitEnv
      })
      isZeroDiffVsMain = true
    } catch {
      isZeroDiffVsMain = false
    }
    if (
      untraileredCompleted.length > 0 ||
      (isZeroDiffVsMain && !hasZeroDiffMarkerInHistory && (completedShas.size > 0 || replayedCommits.length > 0))
    ) {
      const receiptLines: string[] = [
        ...(isZeroDiffVsMain ? [`${EGGY_ZERO_DIFF_RESOLVED_TRAILER}: true`] : []),
        ...untraileredCompleted.map((s) => `${EGGY_REPLAYED_COMMIT_TRAILER}: ${s}`)
      ]
      if (receiptLines.length > 0) {
        try {
          exec(
            'git',
            [
              '-c',
              'core.hooksPath=/dev/null',
              'commit',
              '--allow-empty',
              '-m',
              `chore: confirm sync replay completion\n\n${receiptLines.join('\n')}`
            ],
            { cwd: repoRoot, env: localGitEnv }
          )
        } catch {
          // Best-effort receipt commit
        }
      }
    }
    if (completedShas.size > 0) {
      recordLocalSyncReplayShas({
        repoRoot,
        branch: targetSyncBranch,
        mainSha: originMainSha,
        shas: [...completedShas],
        exec,
        env: localGitEnv
      })
    }
    log(
      replayedCommits.length > 0
        ? `Replayed ${replayedCommits.length} commit(s) cleanly onto '${targetSyncBranch}'. Run 'eggy push' to linearly promote onto '${cfg.devBranch}' with zero sync commits.`
        : `All commits on '${cfg.devBranch}' are already applied or patch-equivalent on '${targetSyncBranch}'. Run 'eggy push' to align '${cfg.devBranch}' with '${cfg.mainBranch}'.`
    )
  }

  return {
    currentBranch: effectiveCurrentBranch,
    devBranch: cfg.devBranch,
    devSha,
    stashed,
    stashRestored,
    ...(prunedRedundantStashes > 0 ? { prunedRedundantStashes } : {}),
    deletedLocalBranches,
    ...(deletedRemoteBranches.length > 0 ? { deletedRemoteBranches } : {}),
    preservedLocalBranches,
    ...(reactivatedRulesets.length > 0 ? { reactivatedRulesets } : {}),
    ...(resolvedSyncBranch ? { resolvedSyncBranch } : {}),
    ...(replayedCommits ? { replayedCommits } : {}),
    warnings
  }
}

function existsRemoteRef(
  exec: ExecRunner,
  repoRoot: string,
  env: NodeJS.ProcessEnv,
  upstreamShort: string
): boolean {
  try {
    exec('git', ['show-ref', '--verify', '--quiet', `refs/remotes/${upstreamShort}`], {
      cwd: repoRoot,
      env
    })
    return true
  } catch {
    return false
  }
}

export interface RollbackWorkflowOptions {
  cwd?: string
  repo?: string
  targetTag?: string
  revertCommit?: boolean
  dryRun?: boolean
  timeoutMs?: string | number
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  readGhCliToken?: (hostname: string) => string | null
  log?: (line: string) => void
}

function resolveDefaultRollbackTargetTag(params: {
  stableTags: string[]
  latestTag: string
  referenceHeadSha: string
  revertCommit: boolean
  repoRoot: string
  exec: ExecRunner
  localGitEnv: NodeJS.ProcessEnv
}): string {
  if (params.revertCommit || params.stableTags.length < 2 || !params.referenceHeadSha) {
    return params.latestTag
  }
  const latestSha = params
    .exec('git', ['rev-list', '-n', '1', params.latestTag, '--'], {
      cwd: params.repoRoot,
      env: params.localGitEnv
    })
    .trim()
  if (latestSha !== params.referenceHeadSha) {
    return params.latestTag
  }
  const sortedDesc = [...params.stableTags]
    .map((t) => ({ tag: t, semver: parseReleaseSemver(t)! }))
    .filter((x) => Boolean(x.semver))
    .sort((a, b) => compareReleaseSemver(b.semver, a.semver))
  return sortedDesc[1]?.tag ?? params.latestTag
}

export interface RollbackWorkflowResult {
  dryRun?: boolean
  repository: string
  targetTag: string
  targetCommitSha: string
  nextRollbackTag: string
  baseBranch: string
  rollbackBranch: string
  issue: CreatedIssue
  revertCommitSha: string
}

/**
 * `eggy rollback [tag]` — Immutable, cryptographically auditable production rollback!
 * Never deletes protected SemVer tags or force-pushes `main`; instead prepares a linked
 * `fix/rollback-<tag>` revert branch & Issue targeting `hotfix` (or `dev`) ready to ship
 * as the next monotonic patch release (`vX.Y.(Z+1)`).
 */
export async function runRollbackWorkflow(
  options: RollbackWorkflowOptions = {}
): Promise<RollbackWorkflowResult> {
  const env = options.env ?? process.env
  const localGitEnv = buildLocalGitSubprocessEnv(env)
  const baseCwd = resolve(options.cwd ?? process.cwd())
  const exec = options.exec ?? defaultExecRunner
  const log = options.log ?? (() => {})

  if (options.targetTag !== undefined) {
    const rawCandidate = options.targetTag.trim()
    const normalizedCandidate = rawCandidate.startsWith('v') ? rawCandidate : `v${rawCandidate}`
    if (!STRICT_STABLE_RELEASE_TAG_RE.test(normalizedCandidate)) {
      throw new CliError(
        `Invalid rollback release tag '${stripControlChars(rawCandidate)}'. Expected a stable SemVer tag in 'vX.Y.Z' format (e.g. 'v1.4.0').`
      )
    }
  }

  checkRequiredCommands({ exec, env: localGitEnv })

  let repoRoot: string
  try {
    repoRoot = resolve(
      exec('git', ['rev-parse', '--show-toplevel'], { cwd: baseCwd, env: localGitEnv }).trim()
    )
  } catch {
    throw new CliError(`Current directory '${baseCwd}' is not inside a Git repository.`)
  }

  const conflicts = detectLocalConflicts({ repoRoot, exec, env: localGitEnv })
  if (conflicts.length > 0) {
    throw new CliError(
      `Resolve local Git conflicts before preparing a production rollback: ${conflicts.join(', ')}.`
    )
  }
  const activeOp = detectInProgressGitOperation({ repoRoot, exec, env: localGitEnv })
  if (activeOp) {
    throw new CliError(
      `Complete or abort the in-progress Git ${activeOp} before preparing a production rollback.`
    )
  }

  if (!options.dryRun) {
    const dirty = exec('git', ['status', '--porcelain'], { cwd: repoRoot, env: localGitEnv }).trim()
    if (dirty.length > 0) {
      throw new CliError('Working tree must be clean before preparing a production rollback.')
    }
  }

  const cfg = loadRepoEggyPushConfig(repoRoot)
  let originUrl = ''
  try {
    originUrl = exec('git', ['remote', 'get-url', 'origin'], {
      cwd: repoRoot,
      env: localGitEnv
    }).trim()
  } catch {
    if (!options.repo) {
      throw new CliError("Git remote 'origin' is not configured in this repository.")
    }
  }
  const safeOriginUrl = originUrl ? validateGitRemoteUrl(originUrl) : ''
  const parsedRemote = options.repo
    ? (() => {
        const t = parseRepoTarget(options.repo)
        if (!t.owner) throw new CliError("Pass '--repo <owner>/<repo>'.")
        return { owner: t.owner, repo: t.name }
      })()
    : parseGitHubRepoFromRemoteUrl(safeOriginUrl)
  if (!parsedRemote) {
    throw new CliError('Could not determine GitHub <owner>/<repo>. Pass --repo <owner>/<repo>.')
  }
  const fullRepo = `${parsedRemote.owner}/${parsedRemote.repo}`

  if (options.dryRun) {
    const rawLocalDryTags = exec('git', ['tag', '--list', 'v*'], {
      cwd: repoRoot,
      env: localGitEnv
    })
      .split(/\r?\n/)
      .map((t) => t.trim())
      .filter(Boolean)
    const allDrySemverTags = rawLocalDryTags.filter((t) => Boolean(parseReleaseSemver(t)))
    const localDryTags = rawLocalDryTags.filter((t) => STRICT_STABLE_RELEASE_TAG_RE.test(t))
    if (localDryTags.length === 0) {
      throw new CliError(`No stable SemVer release tags ('vX.Y.Z') found on '${fullRepo}' to roll back.`)
    }
    const latestStableDry = findLatestReleaseTag(localDryTags)!
    const dryPlan = calculateReleaseVersionPlan({
      existingTagNames: allDrySemverTags,
      commits: [{ sha: '0000000', subject: 'fix: rollback release' }]
    })
    let dryHeadSha = ''
    try {
      dryHeadSha = exec('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, env: localGitEnv }).trim()
    } catch {
      dryHeadSha = ''
    }
    const dryTargetTag = options.targetTag?.trim()
      ? options.targetTag.trim().startsWith('v')
        ? options.targetTag.trim()
        : `v${options.targetTag.trim()}`
      : resolveDefaultRollbackTargetTag({
          stableTags: localDryTags,
          latestTag: `v${latestStableDry.version}`,
          referenceHeadSha: dryHeadSha,
          revertCommit: Boolean(options.revertCommit),
          repoRoot,
          exec,
          localGitEnv
        })
    if (!localDryTags.includes(dryTargetTag)) {
      throw new CliError(`Release tag '${dryTargetTag}' was not found in '${fullRepo}'.`)
    }
    const dryTargetSha = exec('git', ['rev-list', '-n', '1', dryTargetTag, '--'], {
      cwd: repoRoot,
      env: localGitEnv
    }).trim()
    const dryTagSlug = dryTargetTag.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    const dryBranch = options.revertCommit
      ? `fix/revert-release-${dryTagSlug}`
      : `fix/rollback-to-${dryTagSlug}`
    const dryTitle = options.revertCommit
      ? `fix: revert release ${dryTargetTag}`
      : `fix: rollback to ${dryTargetTag}`
    return {
      dryRun: true,
      repository: fullRepo,
      targetTag: dryTargetTag,
      targetCommitSha: dryTargetSha,
      nextRollbackTag: dryPlan.nextTag,
      baseBranch: cfg.hotfixBranch ? `${cfg.hotfixBranch}/${dryPlan.nextTag}` : cfg.devBranch,
      rollbackBranch: dryBranch,
      issue: {
        number: 0,
        nodeId: '',
        title: dryTitle,
        htmlUrl: ''
      },
      revertCommitSha: ''
    }
  }

  await checkOnlineAndApiAvailability({ apiUrl: env.GITHUB_API_URL, timeoutMs: options.timeoutMs })
  const auth = resolveGitHubToken({ env, readGhCliToken: options.readGhCliToken })
  const client = createGitHubClient({
    token: auth.token,
    apiUrl: env.GITHUB_API_URL,
    graphqlUrl: env.GITHUB_GRAPHQL_URL,
    timeoutMs: options.timeoutMs
  })
  const identity = await client.verifyAuthAndIdentity!(auth.hostname)
  const repoPath = `/repos/${encodeURIComponent(parsedRemote.owner)}/${encodeURIComponent(parsedRemote.repo)}`

  const gitNetEnv: NodeJS.ProcessEnv = {
    ...localGitEnv,
    GH_TOKEN: auth.token,
    GH_HOST: auth.hostname || 'github.com',
    GIT_TERMINAL_PROMPT: '0'
  }
  const credArgs = gitCredentialArgs(safeOriginUrl)

  try {
    exec('git', [...credArgs, 'fetch', '--all', '--prune', '--tags'], {
      cwd: repoRoot,
      env: gitNetEnv
    })
  } catch {
    exec('git', [...credArgs, 'fetch', 'origin', '--prune', '--tags'], {
      cwd: repoRoot,
      env: gitNetEnv
    })
  }

  const rawLocalTags = exec('git', ['tag', '--list', 'v*'], { cwd: repoRoot, env: localGitEnv })
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean)
  const allLocalSemverTags = rawLocalTags.filter((t) => Boolean(parseReleaseSemver(t)))
  const localTags = rawLocalTags.filter((t) => STRICT_STABLE_RELEASE_TAG_RE.test(t))

  if (localTags.length === 0) {
    throw new CliError(`No stable SemVer release tags ('vX.Y.Z') found on '${fullRepo}' to roll back.`)
  }

  const latestStable = findLatestReleaseTag(localTags)!
  const plan = calculateReleaseVersionPlan({
    existingTagNames: allLocalSemverTags,
    commits: [{ sha: '0000000', subject: 'fix: rollback release' }]
  })

  const mainSha = await client.getBranchSha!(parsedRemote.owner, parsedRemote.repo, cfg.mainBranch)

  const targetTag = options.targetTag?.trim()
    ? options.targetTag.trim().startsWith('v')
      ? options.targetTag.trim()
      : `v${options.targetTag.trim()}`
    : resolveDefaultRollbackTargetTag({
        stableTags: localTags,
        latestTag: `v${latestStable.version}`,
        referenceHeadSha: mainSha,
        revertCommit: Boolean(options.revertCommit),
        repoRoot,
        exec,
        localGitEnv
      })

  if (!localTags.includes(targetTag)) {
    throw new CliError(`Release tag '${targetTag}' was not found in '${fullRepo}'.`)
  }

  const targetCommitSha = exec('git', ['rev-list', '-n', '1', targetTag, '--'], {
    cwd: repoRoot,
    env: localGitEnv
  }).trim()

  try {
    exec('git', ['merge-base', '--is-ancestor', targetCommitSha, `origin/${cfg.mainBranch}`], {
      cwd: repoRoot,
      env: localGitEnv
    })
  } catch {
    throw new CliError(
      `Release tag '${targetTag}' (${targetCommitSha.slice(0, 7)}) is not an ancestor of 'origin/${cfg.mainBranch}'. Refusing unsafe rollback.`
    )
  }

  let baseBranch = cfg.devBranch
  let baseSha = await client.getBranchSha!(parsedRemote.owner, parsedRemote.repo, cfg.devBranch)

  if (cfg.hotfixBranch) {
    const resolvedHfRollback = await resolveRemoteHotfixBranchTarget({
      client,
      owner: parsedRemote.owner,
      repo: parsedRemote.repo,
      mainBranch: cfg.mainBranch,
      mainSha,
      hotfixConfigValue: cfg.hotfixBranch,
      repoRoot,
      exec,
      localGitEnv,
      knownTagNames: allLocalSemverTags
    })
    for (const staleRef of resolvedHfRollback.staleBranchesToPrune) {
      if (staleRef !== resolvedHfRollback.branchName) {
        await client
          .request(
            `${repoPath}/git/refs/heads/${staleRef.split('/').map(encodeURIComponent).join('/')}`,
            { method: 'DELETE' }
          )
          .catch(() => undefined)
      }
    }
    const targetHfBranch = resolvedHfRollback.branchName
    const hfRef = await client.request<{ object?: { sha?: unknown } }>(
      `${repoPath}/git/ref/heads/${targetHfBranch.split('/').map(encodeURIComponent).join('/')}`
    )
    if (hfRef.status === 404) {
      await client.createRemoteBranch!(parsedRemote.owner, parsedRemote.repo, targetHfBranch, mainSha)
      baseBranch = targetHfBranch
      baseSha = mainSha
    } else if (hfRef.ok && typeof hfRef.data?.object?.sha === 'string') {
      const existingHfSha = hfRef.data.object.sha
      if (existingHfSha === mainSha) {
        baseBranch = targetHfBranch
        baseSha = mainSha
      } else {
        const cmpRes = await client.request<{ behind_by?: unknown; ahead_by?: unknown }>(
          `${repoPath}/compare/${encodeURIComponent(targetHfBranch)}...${encodeURIComponent(mainSha)}`
        )
        if (!cmpRes.ok) {
          throw new CliError(
            `Failed to compare '${targetHfBranch}' against '${cfg.mainBranch}' (${cmpRes.errorMessage}).`
          )
        }
        const hfAheadOfMain = Number(cmpRes.data?.behind_by ?? 0)
        const mainAheadOfHf = Number(cmpRes.data?.ahead_by ?? 0)
        if (hfAheadOfMain > 0) {
          throw new CliError(
            `Remote '${targetHfBranch}' already has ${hfAheadOfMain} unreleased hotfix commit(s) ahead of '${cfg.mainBranch}'. Ship or reconcile '${targetHfBranch}' before creating a production rollback.`
          )
        }
        if (mainAheadOfHf > 0) {
          log(`Fast-forwarding remote '${targetHfBranch}' to latest '${cfg.mainBranch}' (${mainSha.slice(0, 7)})...`)
          await client.updateRemoteBranch!(
            parsedRemote.owner,
            parsedRemote.repo,
            targetHfBranch,
            mainSha,
            false
          )
        }
        baseBranch = targetHfBranch
        baseSha = mainSha
      }
    }
  }

  const tagSlug = targetTag.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  const issueTitle = options.revertCommit
    ? `fix: revert release ${targetTag}`
    : `fix: rollback to ${targetTag}`
  const rollbackBranch = options.revertCommit
    ? `fix/revert-release-${tagSlug}`
    : `fix/rollback-to-${tagSlug}`
  const rollbackIssueBody = embedEggyTaskBaseMarker(
    `Automated forward-fix rollback of release \`${targetTag}\` (\`${targetCommitSha.slice(0, 7)}\`) preparing patch release \`${plan.nextTag}\`.`,
    baseBranch,
    cfg.devBranch
  )

  const openIssues = await listOpenRepositoryIssues(client, repoPath)
  let issue: CreatedIssue | null = null
  if (openIssues.ok) {
    const found = openIssues.items.find(
      (it) =>
        typeof it.number === 'number' &&
        typeof it.title === 'string' &&
        it.title.trim().toLowerCase() === issueTitle.toLowerCase()
    )
    if (found && typeof found.number === 'number') {
      issue = {
        number: found.number,
        nodeId: typeof found.node_id === 'string' ? found.node_id : '',
        title: issueTitle,
        htmlUrl: typeof found.html_url === 'string' ? found.html_url : ''
      }
      const existingBody = String(found.body ?? '')
      const updatedBody = embedEggyTaskBaseMarker(existingBody, baseBranch, cfg.devBranch)
      if (updatedBody !== existingBody) {
        await client
          .request(`${repoPath}/issues/${issue.number}`, {
            method: 'PATCH',
            body: { body: updatedBody }
          })
          .catch(() => undefined)
      }
    }
  }
  if (!issue) {
    log(`Creating rollback Issue '${issueTitle}'...`)
    issue = await client.createIssue!(
      parsedRemote.owner,
      parsedRemote.repo,
      issueTitle,
      rollbackIssueBody
    )
  }

  await client
    .request(`${repoPath}/issues/${issue.number}/assignees`, {
      method: 'POST',
      body: { assignees: [identity.login] }
    })
    .catch(() => undefined)

  const existingRollbackRef = await client.request<{ object?: { sha?: unknown } }>(
    `${repoPath}/git/ref/heads/${rollbackBranch.split('/').map(encodeURIComponent).join('/')}`
  )
  if (existingRollbackRef.status === 404) {
    await client.createLinkedBranch!({
      owner: parsedRemote.owner,
      repo: parsedRemote.repo,
      issueNodeId: issue.nodeId || undefined,
      issueNumber: issue.number,
      baseSha,
      branchName: rollbackBranch,
      requireIssueLink: true
    })
  } else if (
    existingRollbackRef.ok &&
    baseBranch !== cfg.devBranch &&
    typeof existingRollbackRef.data?.object?.sha === 'string' &&
    existingRollbackRef.data.object.sha !== baseSha
  ) {
    try {
      const devShaNow = await client.getBranchSha!(
        parsedRemote.owner,
        parsedRemote.repo,
        cfg.devBranch
      )
      if (existingRollbackRef.data.object.sha === devShaNow) {
        await client.updateRemoteBranch!(
          parsedRemote.owner,
          parsedRemote.repo,
          rollbackBranch,
          baseSha,
          true
        )
      }
    } catch {
      // Non-fatal alignment check
    }
  }

  exec(
    'git',
    [
      ...credArgs,
      'fetch',
      'origin',
      `+refs/heads/${baseBranch}:refs/remotes/origin/${baseBranch}`,
      `+refs/heads/${rollbackBranch}:refs/remotes/origin/${rollbackBranch}`
    ],
    {
      cwd: repoRoot,
      env: gitNetEnv
    }
  )
  exec('git', ['checkout', '-B', rollbackBranch, '--track', `origin/${rollbackBranch}`], {
    cwd: repoRoot,
    env: localGitEnv
  })
  reinforceLocalBranchLocksAndTrustedHooks({
    repoRoot,
    repoOwner: parsedRemote.owner,
    actorLogin: identity.login,
    devBranch: cfg.devBranch,
    hotfixBranch: cfg.hotfixBranch ?? 'hotfix',
    exec,
    env: localGitEnv
  })
  exec('git', ['config', '--local', `branch.${rollbackBranch}.eggyBase`, baseBranch], {
    cwd: repoRoot,
    env: localGitEnv
  })
  exec('git', ['config', '--local', `branch.${rollbackBranch}.eggyIssue`, String(issue.number)], {
    cwd: repoRoot,
    env: localGitEnv
  })
  exec('git', ['config', '--local', `branch.${rollbackBranch}.eggyTitle`, issueTitle], {
    cwd: repoRoot,
    env: localGitEnv
  })

  // Prune any clean local ephemeral `release/v*` or `hotfix/v*` branches
  try {
    const releaseStemForRb = cfg.releaseBranch || 'release'
    const hotfixStemForRb = cfg.hotfixBranch || 'hotfix'
    const standingForRb = new Set([cfg.mainBranch, cfg.devBranch, rollbackBranch].filter(Boolean))
    const rbHeads = exec('git', ['for-each-ref', '--format=%(refname:short)', 'refs/heads'], {
      cwd: repoRoot,
      env: localGitEnv
    })
    for (const line of rbHeads.split(/\r?\n/)) {
      const localName = line.trim()
      if (!localName || standingForRb.has(localName)) continue
      if (
        localName.startsWith('release/') ||
        localName.startsWith(`${releaseStemForRb}/`) ||
        localName.startsWith('hotfix/') ||
        localName.startsWith(`${hotfixStemForRb}/`)
      ) {
        try {
          exec('git', ['merge-base', '--is-ancestor', localName, `refs/remotes/origin/${baseBranch}`], {
            cwd: repoRoot,
            env: localGitEnv
          })
          exec('git', ['branch', '-D', '--', localName], { cwd: repoRoot, env: localGitEnv })
        } catch {
          // Preserve if not an ancestor
        }
      }
    }
  } catch {
    // Non-fatal
  }

  if (options.revertCommit) {
    const parentsLine = exec('git', ['rev-list', '--parents', '-n', '1', targetCommitSha], {
      cwd: repoRoot,
      env: localGitEnv
    }).trim()
    const parentShas = parentsLine.split(/\s+/).slice(1)
    const revertArgs =
      parentShas.length >= 2
        ? ['revert', '--no-commit', '-m', '1', targetCommitSha]
        : ['revert', '--no-commit', targetCommitSha]

    try {
      exec('git', revertArgs, { cwd: repoRoot, env: localGitEnv })
    } catch (err) {
      throw new CliError(
        `Git revert of '${targetTag}' encountered conflicts. Resolve conflicts on '${rollbackBranch}', then run 'eggy push${cfg.hotfixBranch && baseBranch.startsWith(`${cfg.hotfixBranch}/`) ? ' --hotfix' : ''}'. (${err instanceof Error ? err.message : String(err)})`
      )
    }
  } else {
    const ignoredPaths = exec('git', ['ls-files', '--others', '-i', '--exclude-standard', '-z'], { cwd: repoRoot, env: localGitEnv })
      .split('\0').filter((p) => p.length > 0)
    if (ignoredPaths.length > 0) {
      let ignoreCase = false
      try {
        ignoreCase =
          exec('git', ['config', '--bool', 'core.ignorecase'], {
            cwd: repoRoot,
            env: localGitEnv
          })
            .trim()
            .toLowerCase() === 'true'
      } catch {
        ignoreCase = false
      }
      const fold = (p: string): string => (ignoreCase ? p.toLowerCase() : p)
      const targetTreePaths = exec('git', ['ls-tree', '-r', '--name-only', '-z', targetCommitSha], {
        cwd: repoRoot,
        env: localGitEnv
      })
        .split('\0')
        .filter((p) => p.length > 0)
        .map(fold)
      const targetTreeSet = new Set(targetTreePaths)
      const colliding = ignoredPaths.filter((rawIg) => {
        const stripped = rawIg.endsWith('/') ? rawIg.slice(0, -1) : rawIg
        const ig = fold(stripped)
        return (
          Boolean(ig) &&
          (targetTreeSet.has(ig) ||
            targetTreePaths.some((tp) => tp.startsWith(`${ig}/`) || ig.startsWith(`${tp}/`)))
        )
      })
      if (colliding.length > 0) {
        throw new CliError(
          `Refusing tree rollback to '${targetTag}': gitignored local file(s) would be overwritten (${colliding.slice(0, 5).join(', ')}). Back up or move them first, or pass '--revert-commit'.`
        )
      }
    }
    exec('git', ['read-tree', '--reset', '-u', targetCommitSha], {
      cwd: repoRoot,
      env: localGitEnv
    })
    const stagedDelta = exec('git', ['status', '--porcelain'], {
      cwd: repoRoot,
      env: localGitEnv
    }).trim()
    if (!stagedDelta) {
      throw new CliError(
        `Repository tree on '${baseBranch}' already matches release tag '${targetTag}'. Pass an earlier SemVer tag ('eggy rollback <vX.Y.Z>') or '--revert-commit' to revert '${targetTag}' itself.`
      )
    }
  }

  exec('git', ['commit', '-m', issueTitle], { cwd: repoRoot, env: localGitEnv })
  const revertCommitSha = exec('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    env: localGitEnv
  }).trim()

  return {
    repository: fullRepo,
    targetTag,
    targetCommitSha,
    nextRollbackTag: plan.nextTag,
    baseBranch,
    rollbackBranch,
    issue,
    revertCommitSha
  }
}
