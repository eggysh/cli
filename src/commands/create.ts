/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, join, relative, resolve, sep } from 'node:path'
import { CliError, resolveGitHubToken } from '../auth.js'
import {
  dropStashVerifiedByOid,
  findStashSelectorByOid,
  pushManagedEggyStash
} from '../branch-hygiene.js'
import {
  addOriginRemote,
  checkCreateRuntimeTools,
  configureLocalGitSecurity,
  defaultExecRunner,
  ensureLocalDirectoryExists,
  fetchPruneAndCheckoutFeature,
  findLocalSshPublicKeyCandidate,
  initLocalGitRepository,
  listRepositoryBranches,
  validateGitRemoteUrl,
  validateHashAlgorithm,
  validateLocalDirectoryTarget,
  type ExecRunner,
  type HashAlgorithm
} from '../git.js'
import {
  buildDependabotPoolIssueBody,
  checkNpmRegistryAvailability,
  checkOnlineAndApiAvailability,
  createGitHubClient,
  DEFAULT_DEPENDABOT_POOL_ISSUE_LABELS,
  DEFAULT_EGGY_APP_SLUG,
  resolveEggyAppSlugForUrl,
  DEPENDABOT_POOL_BRANCH,
  DEPENDABOT_POOL_RULESET_NAME,
  ensureDependabotPoolLabels,
  formatUnprotectedRepositoryWarning,
  isGitHubDraftPrPlanRestrictionError,
  GITHUB_ACTIONS_INTEGRATION_ID,
  resolveEnvironmentBypassAppIds,
  resolveKnownEggyAppId,
  setIssuePriorityField,
  type AuthenticatedIdentity,
  type CreatedIssue,
  type GitHubAppInstallResult,
  type GitHubClient,
  type GovernanceAccountMode
} from '../github.js'
import {
  AUTH_OAUTH_FIELD_BY_PROVIDER,
  AUTH_OAUTH_PROVIDERS,
  CODECOV_GITHUB_APP_SLUG,
  CODERABBIT_GITHUB_APP_SLUG,
  detectRuntimeScaffoldingRegion,
  isIndonesianRegionContext,
  MERGIFY_GITHUB_APP_SLUG,
  MERGER_PROVIDERS,
  resolveDefaultSmsGatewayForRegion,
  resolveReviewerGitHubAppSlug,
  REVIEWER_PROVIDERS,
  TESTER_PROVIDERS,
  validateAuthFeatureConfiguration,
  validateEmailFeatureConfiguration,
  validateMergerFeatureConfiguration,
  validateMonitoringFeatureConfiguration,
  validateReviewerFeatureConfiguration,
  validateStackFeatureConfiguration,
  validateTesterFeatureConfiguration,
  type AuthFeatureConfiguration,
  type EmailFeatureConfiguration,
  type MergerFeatureConfiguration,
  type MonitoringFeatureConfiguration,
  type ReviewerFeatureConfiguration,
  type TesterFeatureConfiguration,
  type WorldClassStackConfiguration
} from '../features-preset.js'
import {
  BACKEND_DATABASES,
  buildNestJsInitCommand,
  validateBackendConfiguration,
  type BackendConfiguration
} from '../backend-preset.js'
import type { Prompter } from '../prompts.js'
import {
  writeRunnableProjectFiles,
  type DesktopFrameworkChoice,
  type HybridShellMode,
  type MobileFrameworkChoice,
  type MobilePlatformTarget,
  type WebReactFrameworkChoice
} from '../scaffolds/runnable-project.js'
import {
  buildShadcnInitCommand,
  DEFAULT_SHADCN_PRESET_CODE,
  decodeShadcnPresetToken,
  EGGY_PRIMARY_PROJECT_TYPES,
  projectHasBackend,
  projectHasWebFrontend,
  projectPublishesDockerImage,
  projectPublishesGitHubAction,
  projectPublishesGitHubApp,
  projectPublishesNpmPackage,
  SHADCN_BASE_COLORS,
  SHADCN_BASES,
  SHADCN_CHART_COLORS,
  SHADCN_FONT_HEADINGS,
  SHADCN_FONTS,
  SHADCN_ICON_LIBRARIES,
  SHADCN_MENU_ACCENTS,
  SHADCN_MENU_COLORS,
  SHADCN_RADII,
  SHADCN_STYLES,
  SHADCN_TEMPLATES,
  SHADCN_THEMES,
  validateProjectTypeInput,
  validateShadcnConfiguration,
  type EggyProjectType,
  type ShadcnUiConfiguration
} from '../shadcn-preset.js'
import {
  buildRecommendedInitialAiPrompt,
  CREATE_AI_MODELS,
  CREATE_AI_THINKING_LEVELS,
  CREATE_DEFAULT_THEMES,
  CREATE_DESKTOP_TARGET_OS,
  CREATE_DOCKER_REGISTRY_TARGETS,
  CREATE_GITHUB_ACTION_BRANDING_COLORS,
  CREATE_GITHUB_ACTION_BRANDING_ICONS,
  CREATE_GITHUB_APP_PERMISSION_PRESETS,
  CREATE_GITHUB_MARKETPLACE_CATEGORIES,
  CREATE_GITHUB_MARKETPLACE_SECONDARY_CATEGORIES,
  CREATE_NOTIFICATION_TRANSPORTS,
  CREATE_NPM_REGISTRY_TARGETS,
  createDefaultCustomLayers,
  createDefaultCustomProjectLayers,
  createDefaultDistributionConfig,
  createDefaultDomainSubdomainConfig,
  createDefaultEggyCreatePresetState,
  createDefaultGovernanceSelection,
  createDefaultNotificationSelection,
  createDefaultPhoneProviderSelection,
  createDefaultSurfaceSelection,
  createDefaultThirdPartySelection,
  DESKTOP_ONLY_CLI_WARNING_TEXT,
  encodeEggyCreatePresetToken,
  getRegisteredEggyPresetTokenPayload,
  isRegistryBackedEggyPresetToken,
  resolveEggyCreatePresetTokenAsync,
  syncEggyPresetTokenToRegistryAsync,
  getCompatibleBackendDatabaseOptions,
  isValidReverseDnsAppId,
  MAX_MARKETPLACE_ICON_BYTES,
  MAX_SOCIAL_AUTH_PROVIDERS,
  resolveCustomDomainSubdomainsPreview,
  resolveFourStageCustomDomains,
  resolveMappedProjectTypeForArchitecture,
  resolveZeroDomainFallbackPreview,
  sanitizeDistributionConfig,
  validateAndSanitizeMarketplaceIconUpload,
  type EggyCreateAdditionalDatabase,
  type EggyCreateAiModelId,
  type EggyCreateAiPromptConfig,
  type EggyCreateAiThinkingLevel,
  type EggyCreateArchitecturePresetId,
  type EggyCreateCustomLayers,
  type EggyCreateDefaultTheme,
  type EggyCreateDesktopTargetOs,
  type EggyCreateDistributionConfig,
  type EggyCreateDockerRegistryTarget,
  type EggyCreateDomainSubdomainConfig,
  type EggyCreateGitHubActionBrandingColor,
  type EggyCreateGitHubActionBrandingIcon,
  type EggyCreateGitHubAppPermissionPreset,
  type EggyCreateGitHubMarketplaceCategory,
  type EggyCreateGitHubMarketplaceSecondaryCategory,
  type EggyCreateGovernanceSelection,
  type EggyCreateNotificationSelection,
  type EggyCreateNpmRegistryTarget,
  type EggyCreatePaymentGatewayId,
  type EggyCreatePhoneProviderSelection,
  type EggyCreatePresetState,
  type EggyCreateSurfaceSelection,
  type MarketplaceIconMimeType,
  type ResolvedCustomDomainSubdomains,
  type ValidatedMarketplaceIconUpload
} from '../eggy-preset-token.js'
import {
  renderInitialReadme,
  writeCommonScaffoldingFiles,
  writeFileSafely,
  writeInitialRepositoryFiles,
  type GitopsMode,
  type LicenseKind
} from '../templates.js'
import { runCoolifyWorkflow } from './coolify.js'
import { runNpmTrustWorkflow } from './npm.js'
import { isVerifiedCodeRabbitBotUser } from './push.js'
import {
  runSlackWorkflow,
  type SlackConflictPolicy,
  type SlackPreset
} from './slack.js'
import { runVercelWorkflow } from './vercel.js'

export type CreateDeploymentMethod = 'vercel' | 'coolify' | 'mau' | 'none'

export interface CreateSlackProvisioningSummary {
  executed: boolean
  mode: 'provisioned' | 'scaffold-only' | 'skipped'
  channelCount: number
  writtenFiles: string[]
  mountedRouteFiles: string[]
  registeredWebhooks: string[]
}

export interface CreateDeploymentProvisioningSummary {
  provider: CreateDeploymentMethod
  executed: boolean
  mode: 'provisioned' | 'scaffold-only' | 'skipped'
  deploymentUrl: string | null
  devDeploymentUrl?: string | null
  stagingUrl?: string | null
  hotfixUrl?: string | null
  zeroDomainFallback?: boolean
  dashboardUrl: string | null
  writtenFiles: string[]
  syncedGitHubSecrets: string[]
  tokenSetupUrl?: string | null
}

export function validateCreateDeploymentInput(raw: string): CreateDeploymentMethod {
  const normalized = String(raw ?? '')
    .trim()
    .toLowerCase()
  if (normalized === 'vercel' || normalized === 'serverless') return 'vercel'
  if (normalized === 'coolify' || normalized === 'self-host' || normalized === 'self-hosted' || normalized === 'vps') {
    return 'coolify'
  }
  if (normalized === 'mau' || normalized === 'nestjs-mau') return 'mau'
  if (normalized === 'none' || normalized === 'skip') return 'none'
  throw new CliError(
    `Invalid --deployment '${raw}'. Expected 'vercel' (non-self-hosted Serverless), 'coolify' (self-hosted VPS), 'mau' (Official NestJS Cloud), or 'none'.`
  )
}

export const MAX_OWNER_NAME_LENGTH = 39
export const MAX_REPO_NAME_LENGTH = 100

const OWNER_NAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,37}[A-Za-z0-9])?$/
const REPO_ALLOWED_CHARS_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9_])?$/
const RESERVED_DIR_NAME_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i
const GIT_BRANCH_RE = /^[A-Za-z0-9._/-]{1,255}$/
const BOT_APP_SLUG_RE = /^[A-Za-z0-9_-]{1,64}(?:\[bot\])?$/
const BOT_ASSIGNEE_LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,37}[A-Za-z0-9])?(?:\[bot\])?$/
const INITIAL_README_SECRET_RE =
  /(?:-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}|AKIA[0-9A-Z]{16}|sk_live_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})/
const BIDI_TROJAN_SOURCE_RE = /[\u202A-\u202E\u2066-\u2069]/
const CONVENTIONAL_TITLE_RE =
  /^(?:feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(?:\([A-Za-z0-9._/-]+\))?!?: \S[\x20-\x7e]{0,119}$/

const FORBIDDEN_PROMPT_SECRET_PATH_RE =
  /(?:^|[/\\])(?:\.env(?:\.[^/\\]+)?|\.npmrc|\.pypirc|\.netrc|\.git-credentials|(?:credentials|auth)\.json|[^/\\]*service-account[^/\\]*\.json|[^/\\]*\.(?:pem|key|p12|pfx|keystore|jks)|id_(?:rsa|ed25519|ecdsa)|\.ssh[/\\]config|\.aws[/\\]credentials|\.kube[/\\]config|\.docker[/\\]config\.json)$/i
const FORBIDDEN_PROMPT_SYSTEM_PATH_RE = /^\/(?:etc|proc|sys|dev|var\/run|private\/etc)(?:\/|$)/i
const ALLOWED_PROMPT_ENV_TEMPLATE_RE = /(?:^|[/\\])\.env\.(?:example|sample|template|test)$/i

export function resolveInitialAiPromptInput(rawInput: string, baseCwd = process.cwd()): string {
  const trimmed = String(rawInput ?? '').trim()
  if (!trimmed) return ''
  let text = trimmed
  if (trimmed.startsWith('@')) {
    const fileRef = trimmed.slice(1).trim()
    if (!fileRef) {
      throw new CliError("Invalid --ai-prompt '@': missing file path after '@'.")
    }
    const absPath = resolve(baseCwd, fileRef)
    if (
      FORBIDDEN_PROMPT_SYSTEM_PATH_RE.test(absPath) ||
      (FORBIDDEN_PROMPT_SECRET_PATH_RE.test(absPath) && !ALLOWED_PROMPT_ENV_TEMPLATE_RE.test(absPath))
    ) {
      throw new CliError(`Refusing to read sensitive or system path '${fileRef}' for --ai-prompt.`)
    }
    if (!existsSync(absPath)) {
      throw new CliError(`--ai-prompt file not found: '${fileRef}'.`)
    }
    const lst = lstatSync(absPath)
    if (lst.isSymbolicLink() || !lst.isFile()) {
      throw new CliError(`Refusing to read non-regular or symlinked --ai-prompt file '${fileRef}'.`)
    }
    if (lst.size > 262_144) {
      throw new CliError(`--ai-prompt file '${fileRef}' exceeds 256 KiB limit.`)
    }
    const real = realpathSync(absPath)
    if (
      FORBIDDEN_PROMPT_SYSTEM_PATH_RE.test(real) ||
      (FORBIDDEN_PROMPT_SECRET_PATH_RE.test(real) && !ALLOWED_PROMPT_ENV_TEMPLATE_RE.test(real))
    ) {
      throw new CliError(`Refusing to read sensitive target '${fileRef}' for --ai-prompt.`)
    }
    text = readFileSync(real, 'utf8').trim()
  }
  if (text.includes('\0')) {
    throw new CliError('Binary NUL byte detected in --ai-prompt.')
  }
  if (BIDI_TROJAN_SOURCE_RE.test(text)) {
    throw new CliError('Bidirectional Unicode Trojan Source characters detected in --ai-prompt.')
  }
  if (INITIAL_README_SECRET_RE.test(text)) {
    throw new CliError('Potential secret or private key detected in --ai-prompt; remove credentials first.')
  }
  if (text.length > 65_536) {
    throw new CliError('--ai-prompt exceeds maximum length of 65,536 characters.')
  }
  return text
}

export function resolveMarketplaceIconFileInput(
  rawFilePath: string,
  baseCwd = process.cwd()
): ValidatedMarketplaceIconUpload {
  const trimmed = String(rawFilePath ?? '').trim()
  if (!trimmed) {
    throw new CliError('Missing file path for --marketplace-icon.')
  }
  const absPath = resolve(baseCwd, trimmed)
  if (FORBIDDEN_PROMPT_SYSTEM_PATH_RE.test(absPath) || FORBIDDEN_PROMPT_SECRET_PATH_RE.test(absPath)) {
    throw new CliError(`Refusing to read sensitive or system path '${trimmed}' for --marketplace-icon.`)
  }
  if (!existsSync(absPath)) {
    throw new CliError(`--marketplace-icon file not found: '${trimmed}'.`)
  }
  const lst = lstatSync(absPath)
  if (lst.isSymbolicLink() || !lst.isFile()) {
    throw new CliError(`Refusing to read non-regular or symlinked --marketplace-icon file '${trimmed}'.`)
  }
  if (lst.size <= 0 || lst.size > MAX_MARKETPLACE_ICON_BYTES) {
    throw new CliError(
      `--marketplace-icon file '${trimmed}' must be between 24 bytes and 256 KiB (got ${lst.size} bytes).`
    )
  }
  const real = realpathSync(absPath)
  if (FORBIDDEN_PROMPT_SYSTEM_PATH_RE.test(real) || FORBIDDEN_PROMPT_SECRET_PATH_RE.test(real)) {
    throw new CliError(`Refusing to read sensitive target '${trimmed}' for --marketplace-icon.`)
  }
  const lower = real.toLowerCase()
  const mimeType: MarketplaceIconMimeType | null = lower.endsWith('.svg')
    ? 'image/svg+xml'
    : lower.endsWith('.png')
      ? 'image/png'
      : lower.endsWith('.webp')
        ? 'image/webp'
        : null
  if (!mimeType) {
    throw new CliError(
      `Unsupported --marketplace-icon extension for '${trimmed}'. Upload a square .svg, .png, or .webp file.`
    )
  }
  const contentBase64 = readFileSync(real).toString('base64')
  const validated = validateAndSanitizeMarketplaceIconUpload({
    fileName: basename(real),
    mimeType,
    contentBase64
  })
  if (!validated.valid) {
    throw new CliError(`Invalid --marketplace-icon '${trimmed}': ${validated.error ?? 'failed security validation.'}`)
  }
  return validated
}

export function validateBotAssigneeInput(raw: string): string {
  const cleaned = String(raw ?? '').trim().replace(/^@+/, '')
  if (!cleaned) return ''
  if (!BOT_ASSIGNEE_LOGIN_RE.test(cleaned)) {
    throw new CliError(
      `Invalid --bot-assignee '${raw}'. Expected a valid GitHub user or bot login (e.g. 'eggy-bot' or 'eggysh[bot]').`
    )
  }
  return cleaned
}

export function validateInitialCommitTitle(raw: string): string {
  const clean = String(raw ?? '').trim()
  if (!CONVENTIONAL_TITLE_RE.test(clean)) {
    throw new CliError(
      `Invalid initial commit title '${clean}'. Must follow Conventional Commits ('<type>: <summary>', e.g. 'chore: init commit').`
    )
  }
  return clean
}

export function bootstrapLocalEnvFileWithSecret(localPath: string): boolean {
  const envExamplePath = join(localPath, '.env.example')
  const envPath = join(localPath, '.env')
  if (!existsSync(envExamplePath) || existsSync(envPath)) return false
  try {
    const lst = lstatSync(envExamplePath)
    if (lst.isSymbolicLink() || !lst.isFile()) return false
    const rawExample = readFileSync(envExamplePath, 'utf8')
    const freshSecret = randomBytes(32).toString('hex')
    const freshMasterKey = randomBytes(32).toString('hex')
    const hydrated = rawExample
      .replace(/^AUTH_SECRET=.*$/m, `AUTH_SECRET=${freshSecret}`)
      .replace(/^ENCRYPTION_MASTER_KEY=.*$/m, `ENCRYPTION_MASTER_KEY=${freshMasterKey}`)
      .replace(/^APP_URL=$/m, 'APP_URL=http://localhost:3000')
    writeFileSync(envPath, hydrated, { encoding: 'utf8', mode: 0o600 })
    chmodSync(envPath, 0o600)
    return true
  } catch {
    // Non-fatal if target filesystem blocks chmod/write
    return false
  }
}

export type RepoVisibility = 'public' | 'private'

export interface RepoTarget {
  owner: string | null
  name: string
}

export interface CreateRepoOptions {
  target: string
  visibility?: RepoVisibility
  description?: string
  homepage?: string
  dryRun?: boolean
}

export interface CreatedRepository {
  id: number
  node_id?: string
  name: string
  full_name: string
  private: boolean
  html_url: string
  ssh_url: string
  clone_url: string
  default_branch: string
}

export interface CreateRepoResult {
  dryRun: boolean
  endpoint: string
  payload: Record<string, unknown>
  repository: CreatedRepository | null
}

export interface FullCreateOptions {
  target?: string
  dir?: string
  description?: string
  visibility?: RepoVisibility
  homepage?: string
  hashAlgorithm?: HashAlgorithm
  license?: LicenseKind
  mainBranch?: string
  devBranch?: string
  releaseBranch?: string
  hotfixBranch?: string
  syncFloatingTags?: boolean
  commitMessage?: string
  commitDescription?: string
  accountType?: GovernanceAccountMode
  botReviewer?: string
  eggyApp?: string
  gitopsMode?: GitopsMode
  projectType?: EggyProjectType
  shadcn?: Partial<ShadcnUiConfiguration> & { presetToken?: string }
  backend?: Partial<BackendConfiguration>
  auth?: Partial<AuthFeatureConfiguration>
  email?: Partial<EmailFeatureConfiguration>
  monitoring?: Partial<MonitoringFeatureConfiguration>
  stack?: Partial<WorldClassStackConfiguration>
  reviewer?: Partial<ReviewerFeatureConfiguration>
  tester?: Partial<TesterFeatureConfiguration>
  merger?: Partial<MergerFeatureConfiguration>
  /** Ultra-short Base62 Eggy Preset-Token (`e<Base62>`, e.g. `e09m`) synchronized with Web `/create`. */
  eggyPresetToken?: string
  architecture?: EggyCreateArchitecturePresetId
  customLayers?: Partial<EggyCreateCustomLayers>
  defaultTheme?: EggyCreateDefaultTheme
  additionalDatabases?: EggyCreateAdditionalDatabase[]
  domainConfig?: Partial<EggyCreateDomainSubdomainConfig>
  surfaces?: Partial<EggyCreateSurfaceSelection>
  notifications?: Partial<EggyCreateNotificationSelection>
  paymentGateways?: EggyCreatePaymentGatewayId[]
  phoneProviders?: Partial<EggyCreatePhoneProviderSelection>
  distribution?: Partial<EggyCreateDistributionConfig> | EggyCreateDistributionConfig
  /** Optional local `.svg`, `.png`, or `.webp` (`<= 256 KiB`) custom GitHub Marketplace icon file path. */
  marketplaceIconPath?: string
  aiPromptConfig?: Partial<EggyCreateAiPromptConfig>
  previewUi?: boolean
  executeAiPrompt?: boolean
  testDesktopTray?: boolean
  /** Optional opt-in flag enabling automatic 'eggy slack' setup during 'eggy create' (default: false). */
  slack?: boolean
  slackPreset?: SlackPreset
  slackPrefix?: string
  slackOnConflict?: SlackConflictPolicy
  /** Unified deployment method (`vercel` -> auto-runs `eggy vercel`, `coolify` -> auto-runs `eggy coolify`, `mau`, or `none`). */
  deployment?: CreateDeploymentMethod
  /** Optional flag deduplicating Vercel Git & GitHub Actions builds (default: false — keeps native Vercel Git builds active). */
  vercelDedupeBuilds?: boolean
  coolifyProvider?: string
  coolifyRegion?: string
  coolifyNetworkSecurity?: 'tailscale' | 'ufw-only'
  coolifyIngress?: 'traefik' | 'cloudflare-tunnel'
  coolifyHost?: string
  coolifyUser?: string
  coolifyPort?: string
  coolifySshKeyPath?: string
  coolifyGenerateSshKey?: boolean
  coolifyProvisionVm?: boolean
  fetchImpl?: typeof fetch
  openBrowserImpl?: (url: string) => boolean
  /** Optional custom domain (`<domain>` -> auto-maps `stg.<domain>` & `dev.<domain>`). */
  domain?: string
  /** Optional default E.164 phone number for WhatsApp/SMS verification setup. */
  phoneNumber?: string
  /** Optional internal GitHub bot account login to assign automated init issues to. */
  botAssignee?: string
  /** Generate runnable application files in addition to governance blueprints (default: true). */
  generateRunnableApp?: boolean
  /** Skip automatic local `pnpm install` during repository creation. */
  skipInstall?: boolean
  /** Delegate initial `feat: init scaff` Draft PR CI/CodeRabbit/Squash-Merge to Eggy Cloud Auto-Merge in background and hand off `feat/init-feat` immediately (0 local daemon). */
  asyncMode?: boolean
  /** Optional turnkey local `coderabbit` CLI detection/auth probe (`CR_CLI_SKIP_LOGIN=1`, PII-redacted, non-blocking). */
  coderabbitCli?: boolean
  /** Poll interval & timeout when waiting for initial `feat: init scaff` PR CI & CodeRabbit checks. */
  pollIntervalMs?: number
  waitTimeoutMs?: number
  sleep?: (ms: number) => Promise<void>
  isInteractiveTty?: boolean
  yes?: boolean
  timeoutMs?: string | number
  cwd?: string
  homeDirectory?: string
  allowNestedGit?: boolean
  sshDir?: string
  env?: NodeJS.ProcessEnv
  prompter: Prompter
  exec?: ExecRunner
  readGhCliToken?: (hostname: string) => string | null
  log?: (line: string) => void
}

export interface FullCreateResult {
  repository: CreatedRepository
  localPath: string
  mainBranch: string
  devBranch: string
  featureBranch: string
  initialCommitSha: string
  accountType: GovernanceAccountMode
  botReviewer: string
  eggyApp: GitHubAppInstallResult
  reviewerApp: GitHubAppInstallResult
  testerApp: GitHubAppInstallResult
  mergerApp: GitHubAppInstallResult
  gitopsMode: GitopsMode
  projectType: EggyProjectType
  eggyPresetToken: string
  defaultTheme: EggyCreateDefaultTheme
  additionalDatabases: EggyCreateAdditionalDatabase[]
  domainSubdomains: ResolvedCustomDomainSubdomains | null
  surfaces: EggyCreateSurfaceSelection
  notifications: EggyCreateNotificationSelection
  paymentGateways: EggyCreatePaymentGatewayId[]
  distribution: EggyCreateDistributionConfig
  shadcn: ShadcnUiConfiguration | null
  shadcnInitCommand: string | null
  backend: BackendConfiguration | null
  nestjsInitCommand: string | null
  auth: AuthFeatureConfiguration
  email: EmailFeatureConfiguration
  monitoring: MonitoringFeatureConfiguration
  stack: WorldClassStackConfiguration
  reviewer: ReviewerFeatureConfiguration
  tester: TesterFeatureConfiguration
  merger: MergerFeatureConfiguration
  signingConfigured: boolean
  issue: CreatedIssue
  initCommitIssue?: CreatedIssue | null
  initProjectIssue?: CreatedIssue | null
  initProjectPullRequest?: {
    number: number
    htmlUrl: string
    merged: boolean
    mergedSha: string | null
  } | null
  domains?: {
    production: string
    staging: string
    development: string
  } | null
  deploymentProvisioning: CreateDeploymentProvisioningSummary
  slackProvisioning?: CreateSlackProvisioningSummary
  coderabbitCli?: LocalCodeRabbitCliProbeResult
  localTestsVerified?: boolean
  deletedLocalBranches?: string[]
  localBranches: string[]
  remoteBranches: string[]
  scaffoldingFiles: string[]
  creator: AuthenticatedIdentity
  warnings: string[]
}

export interface LocalCodeRabbitCliProbeResult {
  enabled: boolean
  installed: boolean
  authenticated: boolean
  summary: string
}

export function probeLocalCodeRabbitCli(params: {
  coderabbitCli?: boolean
  cwd: string
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  log?: (msg: string) => void
}): LocalCodeRabbitCliProbeResult {
  const env = params.env ?? process.env
  const exec = params.exec ?? defaultExecRunner
  const log = params.log ?? (() => {})
  if (params.coderabbitCli === false) {
    return {
      enabled: false,
      installed: false,
      authenticated: false,
      summary: 'Skipped (--no-coderabbit-cli).'
    }
  }
  const isImplicitNonInteractive =
    params.coderabbitCli === undefined &&
    (env.CI === 'true' || env.CI === '1' || env.NODE_ENV === 'test')
  if (isImplicitNonInteractive) {
    return {
      enabled: false,
      installed: false,
      authenticated: false,
      summary: 'Skipped in non-interactive CI/test runtime.'
    }
  }

  const probeEnv: NodeJS.ProcessEnv = {
    ...env,
    CR_CLI_SKIP_LOGIN: '1',
    NO_COLOR: '1'
  }
  for (const secretKey of [
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'EGGY_TOKEN',
    'NPM_TOKEN',
    'VERCEL_TOKEN',
    'COOLIFY_API_TOKEN',
    'CLOUDFLARE_API_TOKEN'
  ]) {
    delete probeEnv[secretKey]
  }

  try {
    const rawOut = exec('coderabbit', ['auth', 'status', '--agent'], {
      cwd: params.cwd,
      env: probeEnv,
      timeoutMs: 8_000
    })
    const cleaned = String(rawOut ?? '')
      .replace(/\x1B\[[0-9;]*[A-Za-z]/g, '')
      .replace(/[\x00-\x1f\x7f]+/g, ' ')
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<redacted-email>')
      .replace(/(?:gh[pousr]_|github_pat_|cr_|sk-)[A-Za-z0-9_-]{8,}/g, '<redacted-token>')
      .trim()
      .slice(0, 200)
    const authenticated =
      cleaned.length > 0 &&
      !/not\s+logged\s+in|unauthenticated|login\s+required|no\s+active\s+session/i.test(cleaned)
    const summary = authenticated
      ? `Local CodeRabbit CLI ready (${cleaned}).`
      : "Local CodeRabbit CLI detected (run 'coderabbit auth login' to authenticate optional local pre-push reviews)."
    log(summary)
    return { enabled: true, installed: true, authenticated, summary }
  } catch {
    const summary =
      "Optional local 'coderabbit' CLI not detected (cloud CodeRabbit PR reviews remain active)."
    if (params.coderabbitCli === true) {
      log(summary)
    }
    return { enabled: true, installed: false, authenticated: false, summary }
  }
}

export function resolveMultiEnvDomains(rawInput?: string | null): {
  production: string
  staging: string
  development: string
} | null {
  const trimmed = String(rawInput ?? '').trim()
  if (!trimmed) return null
  const four = resolveFourStageCustomDomains(trimmed)
  if (!four) {
    throw new CliError(
      `Invalid custom domain '${rawInput}'. Expected a valid domain name such as 'example.com'.`
    )
  }
  return {
    production: four.production,
    staging: four.staging,
    development: four.development
  }
}

export function normalizeOptionalPhoneE164(
  rawPhone?: string | null,
  isIndonesianDefault = true
): string {
  const trimmed = String(rawPhone ?? '').trim()
  if (!trimmed) return ''
  const hasPlus = trimmed.startsWith('+')
  const digits = trimmed.replace(/\D+/g, '')
  if (!digits) return ''
  if (hasPlus) {
    if (digits.length < 7 || digits.length > 15) {
      throw new CliError(`Invalid phone number '${rawPhone}'. Expected 7-15 digits in E.164 format.`)
    }
    return `+${digits}`
  }
  if (digits.startsWith('08') && digits.length >= 9 && digits.length <= 14) {
    return `+62${digits.slice(1)}`
  }
  if (digits.startsWith('628') && digits.length >= 10 && digits.length <= 15) {
    return `+${digits}`
  }
  if (isIndonesianDefault && digits.startsWith('8') && digits.length >= 8 && digits.length <= 13) {
    return `+62${digits}`
  }
  if (digits.length >= 8 && digits.length <= 15) {
    return `+${digits}`
  }
  throw new CliError(`Invalid phone number '${rawPhone}'.`)
}

function isSafeContainedRegularFile(rootRealPath: string, candidatePath: string): boolean {
  try {
    if (!existsSync(candidatePath)) return false
    const lst = lstatSync(candidatePath)
    if (lst.isSymbolicLink() || !lst.isFile()) return false
    const candidateReal = realpathSync(candidatePath)
    const rel = relative(rootRealPath, candidateReal)
    return Boolean(rel && !rel.startsWith('..') && !rel.startsWith(sep))
  } catch {
    return false
  }
}

function runLocalProjectVerificationSuite(localPath: string, log: (msg: string) => void): boolean {
  const cleanVerifyEnv: NodeJS.ProcessEnv = { ...process.env }
  delete cleanVerifyEnv.GH_TOKEN
  delete cleanVerifyEnv.GITHUB_TOKEN
  delete cleanVerifyEnv.EGGY_TOKEN
  delete cleanVerifyEnv.NPM_TOKEN
  delete cleanVerifyEnv.NODE_TEST_CONTEXT

  let rootRealPath: string
  try {
    rootRealPath = realpathSync(localPath)
  } catch {
    rootRealPath = resolve(localPath)
  }

  const verifyScripts = [
    'scripts/verify-production-readiness.mjs',
    'scripts/verify-design-system.mjs',
    'scripts/verify-nextjs-best-practices.mjs',
    'scripts/verify-backend-architecture.mjs'
  ]
  for (const relScript of verifyScripts) {
    const absScript = join(localPath, relScript)
    if (isSafeContainedRegularFile(rootRealPath, absScript)) {
      log(`Running local security/architecture verifier '${relScript}'...`)
      execFileSync(process.execPath, [absScript], {
        cwd: localPath,
        env: cleanVerifyEnv,
        timeout: 60_000,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
      })
    }
  }

  const pkgPath = join(localPath, 'package.json')
  if (isSafeContainedRegularFile(rootRealPath, pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
        scripts?: { test?: unknown }
      }
      const rawTestCmd = typeof pkg.scripts?.test === 'string' ? pkg.scripts.test.trim() : ''
      if (rawTestCmd.startsWith('node --test ')) {
        const testTargets = rawTestCmd
          .slice('node --test '.length)
          .split(/\s+/)
          .filter(
            (rel) =>
              Boolean(rel) &&
              !rel.startsWith('-') &&
              isSafeContainedRegularFile(rootRealPath, join(localPath, rel))
          )
        if (testTargets.length > 0) {
          log(`Running local automated unit & UI tests (${testTargets.length} suite(s))...`)
          execFileSync(process.execPath, ['--test', ...testTargets], {
            cwd: localPath,
            env: cleanVerifyEnv,
            timeout: 60_000,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe']
          })
          return true
        }
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err)
      throw new CliError(`Local unit/security verification failed before commit: ${detail}`)
    }
  }
  return true
}

export function validateOwnerName(raw: string): string {
  const owner = raw.trim()
  if (owner.length > MAX_OWNER_NAME_LENGTH || !OWNER_NAME_RE.test(owner)) {
    throw new CliError(
      `Invalid GitHub owner/organization name '${raw}' (1-${MAX_OWNER_NAME_LENGTH} alphanumeric, '-', or '_' characters, starting and ending with alphanumeric).`
    )
  }
  return owner
}

/**
 * Validate repository name against combined Git, GitHub, and cross-platform
 * OS directory naming rules (1..100 characters).
 */
export function validateRepoName(raw: string): string {
  const name = raw.trim()
  if (!name) {
    throw new CliError('Repository name must not be empty.')
  }
  if (name.length > MAX_REPO_NAME_LENGTH) {
    throw new CliError(
      `Repository name must be ${MAX_REPO_NAME_LENGTH} characters or fewer (got ${name.length}).`
    )
  }
  if (
    name === '.' ||
    name === '..' ||
    name.includes('..') ||
    /\.git$/i.test(name) ||
    /\.lock$/i.test(name) ||
    RESERVED_DIR_NAME_RE.test(name) ||
    !REPO_ALLOWED_CHARS_RE.test(name)
  ) {
    throw new CliError(
      `Invalid repository/directory name '${raw}'. Use 1-${MAX_REPO_NAME_LENGTH} ASCII letters, digits, '-', '_', or '.' (must start with alphanumeric, must not end with '.' or '-' or '.git'/'.lock', and must not be a reserved OS directory name).`
    )
  }
  return name
}

export function resolveDefaultRepoNameFromCwd(baseCwd = process.cwd()): string {
  const folderName = basename(resolve(baseCwd))
  try {
    return validateRepoName(folderName)
  } catch {
    return ''
  }
}

export function validateBranchNameInput(raw: string, label = 'branch'): string {
  const value = raw.trim()
  const segments = value.split('/')
  const hasInvalidSegment = segments.some(
    (seg) =>
      !seg ||
      seg.startsWith('.') ||
      seg.startsWith('-') ||
      seg.endsWith('.') ||
      seg.endsWith('.lock')
  )
  if (
    !GIT_BRANCH_RE.test(value) ||
    value === '@' ||
    value.includes('..') ||
    value.includes('//') ||
    value.includes('@{') ||
    value.startsWith('/') ||
    value.endsWith('/') ||
    value.startsWith('-') ||
    hasInvalidSegment
  ) {
    throw new CliError(`Invalid ${label} name: '${raw}'.`)
  }
  return value
}

/**
 * Returns true when `ref` cannot coexist with the Dependabot pool ref in Git's ref namespace:
 * it is equal to the pool ref, a parent directory of it (e.g. `chore`), or nested under it
 * (e.g. `chore/dependabot/x`). Siblings such as `chore/integration` are valid.
 */
export function conflictsWithDependabotPoolRef(
  ref: string,
  poolBranch: string = DEPENDABOT_POOL_BRANCH
): boolean {
  const cleanRef = ref.trim()
  if (!cleanRef) return false
  return (
    cleanRef === poolBranch ||
    poolBranch.startsWith(`${cleanRef}/`) ||
    cleanRef.startsWith(`${poolBranch}/`)
  )
}

/**
 * Best-effort Day-0 provisioning of the `chore: dependabot` issue and its linked bot-only pool branch.
 * Returns `null` on success, or an actionable warning (failed step, completed steps, and the
 * `eggy deps init-pool` recovery command) so a nonfatal failure is never silently hidden while the
 * generated Dependabot configuration already targets the pool branch.
 */
export async function provisionDependabotPoolDay0(
  client: GitHubClient,
  params: {
    owner: string
    repo: string
    repositoryNodeId?: string
    devBranch: string
    baseSha: string
    assigneeLogin?: string | null
  }
): Promise<string | null> {
  const poolBranch = DEPENDABOT_POOL_BRANCH
  let step = "creating the 'chore: dependabot' pool issue"
  let issueRef = ''
  try {
    if (!client.createIssue || (!client.createLinkedBranch && !client.createRemoteBranch)) {
      throw new CliError('the GitHub client does not support issue or branch creation')
    }
    await ensureDependabotPoolLabels(client, params.owner, params.repo).catch(() => undefined)
    const poolIssue = await client.createIssue(
      params.owner,
      params.repo,
      'chore: dependabot',
      buildDependabotPoolIssueBody({
        owner: params.owner,
        repo: params.repo,
        devBranch: params.devBranch,
        poolBranch
      }),
      {
        labels: [...DEFAULT_DEPENDABOT_POOL_ISSUE_LABELS],
        ...(params.assigneeLogin ? { assignees: [params.assigneeLogin] } : {})
      }
    )
    issueRef = ` (pool issue #${poolIssue.number} was created)`
    await setIssuePriorityField(client, {
      owner: params.owner,
      issueNodeId: poolIssue.nodeId
    }).catch(() => false)
    step = `creating the '${poolBranch}' branch`
    const createPlainBranch = async (): Promise<void> => {
      if (!client.createRemoteBranch) {
        throw new CliError('the GitHub client does not support branch creation')
      }
      await client.createRemoteBranch(params.owner, params.repo, poolBranch, params.baseSha)
    }
    if (client.createLinkedBranch) {
      await client
        .createLinkedBranch({
          owner: params.owner,
          repo: params.repo,
          ...(params.repositoryNodeId ? { repositoryNodeId: params.repositoryNodeId } : {}),
          issueNodeId: poolIssue.nodeId,
          baseSha: params.baseSha,
          branchName: poolBranch
        })
        .catch(createPlainBranch)
    } else {
      await createPlainBranch()
    }
    return null
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    return `Dependabot pool setup failed while ${step}${issueRef}: ${detail}. Dependabot is configured to target '${poolBranch}'; fix the error, then run 'eggy deps init-pool' to finish the pool setup.`
  }
}

export function assertNoDependabotPoolRefConflict(
  refs: ReadonlyArray<string | null | undefined>,
  poolBranch: string = DEPENDABOT_POOL_BRANCH
): void {
  for (const reservedRef of refs) {
    const cleanRef = typeof reservedRef === 'string' ? reservedRef.trim() : ''
    if (cleanRef && conflictsWithDependabotPoolRef(cleanRef, poolBranch)) {
      throw new CliError(
        `Cannot use '${cleanRef}' as a protected branch in Eggy App mode because it conflicts with Dependabot pool branch '${poolBranch}' in Git refs.`
      )
    }
  }
}

export function extractVersionedBranchStemInput(
  raw: string | null | undefined,
  label = 'branch'
): string | null {
  if (raw === undefined || raw === null) return null
  const trimmed = String(raw).trim()
  const lower = trimmed.toLowerCase()
  if (!trimmed || lower === 'none' || lower === 'false' || lower === '-') {
    return null
  }
  let candidate = trimmed
  if (candidate.endsWith('/v*')) candidate = candidate.slice(0, -3)
  else if (candidate.endsWith('/*')) candidate = candidate.slice(0, -2)
  let cEnd = candidate.length
  while (cEnd > 0 && candidate.charCodeAt(cEnd - 1) === 47) cEnd -= 1
  const stripped = candidate.slice(0, cEnd)
  if (!stripped) {
    throw new CliError(`Invalid ${label} pattern: '${raw}'.`)
  }
  return validateBranchNameInput(stripped, label)
}

export function validateVersionedBranchPatternInput(
  raw: string,
  label = 'branch pattern',
  options?: { allowNone?: boolean }
): string {
  const trimmed = String(raw ?? '').trim()
  const lower = trimmed.toLowerCase()
  if (options?.allowNone && (lower === 'none' || lower === 'false' || lower === '-')) {
    return 'none'
  }
  const stem = extractVersionedBranchStemInput(trimmed, label)
  if (!stem) {
    throw new CliError(`Invalid ${label}: '${raw}'.`)
  }
  return `${stem}/v*`
}

export function validateBotReviewerInput(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (!BOT_APP_SLUG_RE.test(trimmed)) {
    throw new CliError(
      `Invalid GitHub App reviewer name '${raw}'. Expected an app slug such as 'coderabbit'.`
    )
  }
  return trimmed
}

export function validateEggyAppInput(raw: string): string {
  const trimmed = raw.trim().replace(/\[bot\]$/i, '')
  if (!trimmed) return DEFAULT_EGGY_APP_SLUG
  if (trimmed.toLowerCase() === 'none') return 'none'
  if (!BOT_APP_SLUG_RE.test(trimmed)) {
    throw new CliError(
      `Invalid --eggy slug '${raw}'. Expected an app slug such as '${DEFAULT_EGGY_APP_SLUG}' or 'none'.`
    )
  }
  return trimmed
}

export function stripSensitiveSubprocessEnv(
  baseEnv: NodeJS.ProcessEnv,
  extraOverrides?: Record<string, string>
): NodeJS.ProcessEnv {
  const cleanEnv: NodeJS.ProcessEnv = { ...baseEnv, ...extraOverrides }
  for (const key of Object.keys(cleanEnv)) {
    if (/(?:TOKEN|SECRET|PASSWORD|PRIVATE_KEY|API_KEY|AUTH_KEY)$/i.test(key)) {
      delete cleanEnv[key]
    }
  }
  return cleanEnv
}

function tryOpenUrlInBrowser(url: string): boolean {
  if (!/^https:\/\/[^\s\x00-\x1f\x7f]+$/.test(url)) return false
  const cleanBrowserEnv = stripSensitiveSubprocessEnv(process.env)
  try {
    if (process.platform === 'darwin') {
      execFileSync('open', [url], { stdio: 'ignore', timeout: 5_000, env: cleanBrowserEnv })
      return true
    }
    if (process.platform === 'linux') {
      execFileSync('xdg-open', [url], { stdio: 'ignore', timeout: 5_000, env: cleanBrowserEnv })
      return true
    }
    if (process.platform === 'win32') {
      execFileSync('rundll32', ['url.dll,FileProtocolHandler', url], {
        stdio: 'ignore',
        timeout: 5_000,
        env: cleanBrowserEnv
      })
      return true
    }
  } catch {
    return false
  }
  return false
}

export function validateLicenseInput(raw: string): LicenseKind {
  const normalized = raw.trim().toLowerCase()
  if (normalized === 'mit') return 'MIT'
  if (normalized === 'apache-2.0' || normalized === 'apache') return 'Apache-2.0'
  if (normalized === 'isc') return 'ISC'
  if (normalized === 'bsd-3-clause' || normalized === 'bsd') return 'BSD-3-Clause'
  if (normalized === 'mpl-2.0' || normalized === 'mpl') return 'MPL-2.0'
  if (normalized === 'gpl-3.0' || normalized === 'gpl') return 'GPL-3.0'
  if (normalized === 'unlicense') return 'Unlicense'
  if (normalized === 'none' || normalized === 'no') return 'none'
  throw new CliError(
    `Invalid license '${raw}'. Supported values: MIT, Apache-2.0, ISC, BSD-3-Clause, MPL-2.0, GPL-3.0, Unlicense, none.`
  )
}

export function validateGitopsModeInput(raw: string): GitopsMode {
  const normalized = raw.trim().toLowerCase()
  if (normalized === 'actions' || normalized === 'app') {
    return normalized
  }
  throw new CliError(`Invalid --gitops-mode '${raw}'. Expected 'actions' or 'app'.`)
}

export function parseRepoTarget(raw: string): RepoTarget {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) {
    throw new CliError(
      'Repository name is required (e.g. `eggy create my-repo` or `eggy create my-org/my-repo`).'
    )
  }

  const parts = trimmed.split('/')
  if (parts.length === 1) {
    return { owner: null, name: validateRepoName(parts[0]) }
  }
  if (parts.length === 2) {
    return {
      owner: validateOwnerName(parts[0]),
      name: validateRepoName(parts[1])
    }
  }

  throw new CliError(
    `Invalid repository target '${trimmed}'. Expected '<repo>' or '<owner>/<repo>'.`
  )
}

export function validateHomepageUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw new CliError(`Invalid --homepage URL: '${raw}'.`)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new CliError('--homepage must use http:// or https://.')
  }
  if (url.username || url.password) {
    throw new CliError('--homepage must not contain credentials.')
  }
  return url.toString()
}

/**
 * Create a completely empty GitHub repository (`auto_init: false`, no README,
 * no gitignore, no license, no template) using GitHub's REST API.
 */
export async function createEmptyRepository(
  client: GitHubClient,
  options: CreateRepoOptions
): Promise<CreateRepoResult> {
  const target = parseRepoTarget(options.target)

  const payload: Record<string, unknown> = {
    name: target.name,
    auto_init: false
  }

  if (options.visibility === 'private') {
    payload.private = true
  } else if (options.visibility === 'public') {
    payload.private = false
  }

  if (options.description !== undefined) {
    const desc = options.description.trim()
    if (desc.length > 350) {
      throw new CliError('Repository description must be 350 characters or fewer.')
    }
    payload.description = desc
  }

  if (options.homepage !== undefined) {
    const validHomepage = validateHomepageUrl(options.homepage)
    if (validHomepage) {
      payload.homepage = validHomepage
    }
  }

  let endpoint = '/user/repos'
  if (target.owner) {
    if (options.dryRun) {
      endpoint = `/orgs/${encodeURIComponent(target.owner)}/repos (or /user/repos if '${target.owner}' is the authenticated user)`
      return { dryRun: true, endpoint, payload, repository: null }
    }

    const viewer = await client.getAuthenticatedUser()
    if (viewer.login.toLowerCase() !== target.owner.toLowerCase()) {
      endpoint = `/orgs/${encodeURIComponent(target.owner)}/repos`
    }
  } else if (options.dryRun) {
    return { dryRun: true, endpoint, payload, repository: null }
  }

  const res = await client.request<Partial<CreatedRepository>>(endpoint, {
    method: 'POST',
    body: payload
  })

  if (res.status === 401) {
    throw new CliError(
      'GitHub authentication failed (HTTP 401). Run `gh auth login` or verify GH_TOKEN / GITHUB_TOKEN.'
    )
  }
  if (res.status === 403) {
    throw new CliError(
      `Permission denied creating repository (${res.errorMessage}). Ensure your token has repository creation permissions.`
    )
  }
  if (res.status === 404 && target.owner) {
    throw new CliError(
      `Organization '${target.owner}' was not found or your token lacks access to create repositories in it.`
    )
  }
  if (res.status === 422) {
    throw new CliError(
      `Could not create repository '${target.owner ? `${target.owner}/${target.name}` : target.name}': ${res.errorMessage}.`
    )
  }
  if (
    !res.ok ||
    !res.data ||
    typeof res.data.full_name !== 'string' ||
    typeof res.data.html_url !== 'string'
  ) {
    throw new CliError(`Failed to create GitHub repository (${res.errorMessage}).`)
  }

  return {
    dryRun: false,
    endpoint,
    payload,
    repository: {
      id: typeof res.data.id === 'number' ? res.data.id : 0,
      node_id: typeof res.data.node_id === 'string' ? res.data.node_id : undefined,
      name: typeof res.data.name === 'string' ? res.data.name : target.name,
      full_name: res.data.full_name,
      private: Boolean(res.data.private),
      html_url: res.data.html_url,
      ssh_url: typeof res.data.ssh_url === 'string' ? res.data.ssh_url : '',
      clone_url: typeof res.data.clone_url === 'string' ? res.data.clone_url : '',
      default_branch:
        typeof res.data.default_branch === 'string' ? res.data.default_branch : 'main'
    }
  }
}

/**
 * End-to-end interactive / flag-driven `eggy create` workflow:
 * - Creates an empty GitHub repo and commits `README.md` via GitHub's Contents API
 *   (`chore: init commit` — automatically signed as green "Verified" by GitHub,
 *   requiring no local GPG/SSH key setup or `git push`).
 * - Applies GitHub Repository Rulesets enforcing signed commits on `main`, `dev`,
 *   and `hotfix`, merge-commit-only on `main`, and squash-only on `dev`/`hotfix`.
 * - Hardens repository security (read-only Actions token, Secret Scanning + Push
 *   Protection, Private Vulnerability Reporting, Dependabot alerts).
 * - Provisions `dev` -> Issue `feat: init feat` -> linked `feat/init-feat`, syncs
 *   locally, installs `.githooks/pre-commit`, and scaffolds `.gitignore`, `LICENSE`,
 *   and governance files onto `feat/init-feat`.
 */
export async function runFullCreateWorkflow(
  rawOptions: FullCreateOptions
): Promise<FullCreateResult> {
  const decodedPreset: EggyCreatePresetState | null = rawOptions.eggyPresetToken?.trim()
    ? await resolveEggyCreatePresetTokenAsync(rawOptions.eggyPresetToken.trim(), {
        brokerUrl:
          rawOptions.env?.EGGY_PLATFORM_URL || process.env.EGGY_PLATFORM_URL,
      })
    : null

  const presetAuthPatch: Partial<AuthFeatureConfiguration> | undefined = decodedPreset
    ? (() => {
        const patch: Partial<AuthFeatureConfiguration> = {
          credentials: decodedPreset.additionalAuth.credentials,
          allowUsernameLogin: decodedPreset.additionalAuth.allowUsernameLogin,
          passkeys: decodedPreset.additionalAuth.passkeys,
          mfaTotp: decodedPreset.additionalAuth.mfaTotp,
          ...(decodedPreset.additionalAuth.passwordReset !== undefined
            ? { passwordReset: decodedPreset.additionalAuth.passwordReset }
            : {})
        }
        for (const p of AUTH_OAUTH_PROVIDERS) {
          patch[AUTH_OAUTH_FIELD_BY_PROVIDER[p]] = decodedPreset.socialProviders.includes(p)
        }
        return patch
      })()
    : undefined

  const presetBackendPatch: Partial<BackendConfiguration> | undefined = decodedPreset
    ? {
        database: decodedPreset.database.engine,
        orm: decodedPreset.database.orm,
        databaseProvider: decodedPreset.database.provider,
        monorepo: decodedPreset.database.monorepo,
        strict: decodedPreset.database.strict,
        nestjsMau: decodedPreset.deployment.nestjsMau,
        nestjsDevtools: decodedPreset.deployment.nestjsDevtools,
        nestjsObserve: decodedPreset.deployment.nestjsObserve
      }
    : undefined

  const presetStackPatch: Partial<WorldClassStackConfiguration> | undefined = decodedPreset
    ? {
        ...(decodedPreset.thirdParties
          ? {
              botProtection: decodedPreset.thirdParties.turnstile ? 'turnstile' : 'none',
              uptime: decodedPreset.thirdParties.uptime,
              analytics: decodedPreset.thirdParties.analytics,
              cache: decodedPreset.thirdParties.cache ? 'upstash-redis' : 'none',
              queue: decodedPreset.thirdParties.queue,
              billing: decodedPreset.thirdParties.billing,
              storage: decodedPreset.thirdParties.storage,
              e2e: decodedPreset.thirdParties.e2e ? 'playwright' : 'none',
              ...(decodedPreset.thirdParties.aiSdk
                ? { ai: decodedPreset.thirdParties.aiSdk }
                : {}),
              ...(decodedPreset.thirdParties.chatops
                ? { messaging: decodedPreset.thirdParties.chatops }
                : {}),
              ...(decodedPreset.thirdParties.projectManagement
                ? { projectManagement: decodedPreset.thirdParties.projectManagement }
                : {}),
              ...(decodedPreset.thirdParties.containerRegistry
                ? { containerRegistry: decodedPreset.thirdParties.containerRegistry }
                : {})
            }
          : {}),
        whatsappGateway: decodedPreset.phoneChannels.whatsapp
          ? decodedPreset.phoneProviders?.whatsappGateway &&
            decodedPreset.phoneProviders.whatsappGateway !== 'none'
            ? decodedPreset.phoneProviders.whatsappGateway
            : 'meta-cloud'
          : 'none',
        telegramGateway: decodedPreset.phoneChannels.telegram
          ? decodedPreset.phoneProviders?.telegramGateway &&
            decodedPreset.phoneProviders.telegramGateway !== 'none'
            ? decodedPreset.phoneProviders.telegramGateway
            : 'telegram-bot'
          : 'none',
        ...(decodedPreset.phoneChannels.sms === false
          ? { smsGateway: 'none' }
          : decodedPreset.phoneProviders?.smsGateway &&
              decodedPreset.phoneProviders.smsGateway !== 'auto'
            ? { smsGateway: decodedPreset.phoneProviders.smsGateway }
            : {}),
        ...(decodedPreset.phoneProviders?.routing
          ? { messagingRouting: decodedPreset.phoneProviders.routing }
          : {})
      }
    : undefined

  let effectiveArchitecture: EggyCreateArchitecturePresetId | undefined =
    rawOptions.architecture ?? decodedPreset?.architecture
  const baseDefaultCustomLayers =
    effectiveArchitecture === 'custom' && !decodedPreset
      ? createDefaultCustomProjectLayers()
      : createDefaultCustomLayers()
  let mergedCustomLayers: EggyCreateCustomLayers = {
    ...baseDefaultCustomLayers,
    ...(decodedPreset?.customLayers ?? {}),
    ...(rawOptions.customLayers ?? {})
  }

  const options: FullCreateOptions = decodedPreset
    ? {
        ...rawOptions,
        mainBranch: rawOptions.mainBranch ?? decodedPreset.governance?.mainBranch,
        devBranch: rawOptions.devBranch ?? decodedPreset.governance?.devBranch,
        releaseBranch: rawOptions.releaseBranch ?? decodedPreset.governance?.releaseBranch,
        hotfixBranch: rawOptions.hotfixBranch ?? decodedPreset.governance?.hotfixBranch,
        accountType: rawOptions.accountType ?? decodedPreset.governance?.accountType,
        gitopsMode:
          rawOptions.gitopsMode ??
          (decodedPreset.governance?.workflowMode
            ? decodedPreset.governance.workflowMode === 'app'
              ? 'app'
              : 'actions'
            : undefined),
        eggyApp:
          rawOptions.eggyApp ??
          (decodedPreset.governance?.workflowMode &&
          decodedPreset.governance.workflowMode !== 'app'
            ? 'none'
            : decodedPreset.governance?.eggyAppSlug),
        commitMessage: rawOptions.commitMessage ?? decodedPreset.governance?.commitMessage,
        commitDescription:
          rawOptions.commitDescription ?? decodedPreset.governance?.commitDescription,
        botAssignee:
          rawOptions.botAssignee ??
          (decodedPreset.governance?.botAssignee
            ? decodedPreset.governance.botAssignee
            : undefined),
        syncFloatingTags:
          rawOptions.syncFloatingTags ?? decodedPreset.governance?.syncFloatingTags,
        projectType:
          rawOptions.projectType ??
          resolveMappedProjectTypeForArchitecture(decodedPreset.architecture, mergedCustomLayers),
        deployment:
          rawOptions.deployment ??
          (decodedPreset.deployment.nestjsMau && decodedPreset.deployment.target === 'vercel'
            ? 'vercel'
            : decodedPreset.deployment.target),
        coolifyProvider: rawOptions.coolifyProvider ?? decodedPreset.deployment.coolifyProvider,
        coolifyRegion: rawOptions.coolifyRegion ?? decodedPreset.deployment.coolifyRegion,
        coolifyProvisionVm:
          rawOptions.coolifyProvisionVm ?? decodedPreset.deployment.provisionVm,
        coolifyNetworkSecurity:
          rawOptions.coolifyNetworkSecurity ?? decodedPreset.governance?.coolifyNetworkSecurity,
        coolifyIngress: rawOptions.coolifyIngress ?? decodedPreset.governance?.coolifyIngress,
        coolifyUser: rawOptions.coolifyUser ?? decodedPreset.governance?.coolifySshUser,
        coolifyPort:
          rawOptions.coolifyPort ??
          (decodedPreset.governance?.coolifySshPort !== undefined
            ? String(decodedPreset.governance.coolifySshPort)
            : undefined),
        phoneProviders: {
          ...(decodedPreset.phoneProviders ?? {}),
          ...(rawOptions.phoneProviders ?? {})
        },
        shadcn: { ...decodedPreset.shadcn, ...(rawOptions.shadcn ?? {}) },
        backend: { ...(presetBackendPatch ?? {}), ...(rawOptions.backend ?? {}) },
        auth: { ...(presetAuthPatch ?? {}), ...(rawOptions.auth ?? {}) },
        email: {
          ...(decodedPreset.thirdParties
            ? {
                provider: decodedPreset.thirdParties.resend ? 'resend' : 'none',
                ...(decodedPreset.thirdParties.resendPlan
                  ? { plan: decodedPreset.thirdParties.resendPlan }
                  : {}),
                ...(decodedPreset.thirdParties.resendOutbound !== undefined
                  ? { outbound: decodedPreset.thirdParties.resendOutbound }
                  : {}),
                ...(decodedPreset.thirdParties.resendInbound !== undefined
                  ? { inboundWebhook: decodedPreset.thirdParties.resendInbound }
                  : {}),
                ...(decodedPreset.thirdParties.resendSandbox !== undefined
                  ? { sandboxSenderUntilDomainReady: decodedPreset.thirdParties.resendSandbox }
                  : {})
              }
            : {}),
          ...(rawOptions.email ?? {})
        },
        monitoring: {
          ...(decodedPreset.thirdParties
            ? {
                provider: decodedPreset.thirdParties.monitoring,
                ...(decodedPreset.thirdParties.monitoringPlan
                  ? { plan: decodedPreset.thirdParties.monitoringPlan }
                  : {}),
                ...(decodedPreset.thirdParties.monitoringTracing !== undefined
                  ? { performanceTracing: decodedPreset.thirdParties.monitoringTracing }
                  : {}),
                ...(decodedPreset.thirdParties.monitoringHealthCheck !== undefined
                  ? { uptimeHealthCheck: decodedPreset.thirdParties.monitoringHealthCheck }
                  : {})
              }
            : {}),
          ...(rawOptions.monitoring ?? {})
        },
        stack: { ...(presetStackPatch ?? {}), ...(rawOptions.stack ?? {}) },
        reviewer: {
          ...(decodedPreset.thirdParties
            ? {
                provider: decodedPreset.thirdParties.coderabbit ? 'coderabbit' : 'none',
                ...(decodedPreset.thirdParties.coderabbitPlan
                  ? { plan: decodedPreset.thirdParties.coderabbitPlan }
                  : {}),
                ...(decodedPreset.thirdParties.coderabbitReviewDrafts !== undefined
                  ? { reviewDrafts: decodedPreset.thirdParties.coderabbitReviewDrafts }
                  : {})
              }
            : {}),
          ...(rawOptions.reviewer ?? {})
        },
        tester: {
          ...(decodedPreset.thirdParties
            ? {
                provider: decodedPreset.thirdParties.codecov ? 'codecov' : 'none',
                ...(decodedPreset.thirdParties.codecovPlan
                  ? { plan: decodedPreset.thirdParties.codecovPlan }
                  : {}),
                ...(decodedPreset.thirdParties.codecovUseOidc !== undefined
                  ? { useOidc: decodedPreset.thirdParties.codecovUseOidc }
                  : {}),
                ...(decodedPreset.thirdParties.codecovPatchTarget !== undefined
                  ? { patchTargetPercent: decodedPreset.thirdParties.codecovPatchTarget }
                  : {})
              }
            : {}),
          ...(rawOptions.tester ?? {})
        },
        merger: {
          ...(decodedPreset.thirdParties ? { provider: decodedPreset.thirdParties.merger } : {}),
          ...(rawOptions.merger ?? {})
        }
      }
    : {
        ...rawOptions,
        ...(effectiveArchitecture === 'custom' && rawOptions.projectType === undefined
          ? {
              projectType: resolveMappedProjectTypeForArchitecture('custom', mergedCustomLayers)
            }
          : {})
      }

  const env = options.env ?? process.env
  const baseCwd = options.cwd ?? process.cwd()
  const prompter = options.prompter
  const log = options.log ?? (() => {})
  const warnings: string[] = []

  const resolvedDefaultTheme: EggyCreateDefaultTheme =
    rawOptions.defaultTheme ?? decodedPreset?.defaultTheme ?? 'dark'
  if (!(CREATE_DEFAULT_THEMES as readonly string[]).includes(resolvedDefaultTheme)) {
    throw new CliError(
      `Invalid --default-theme '${String(resolvedDefaultTheme)}'. Allowed values: dark, light.`
    )
  }
  const resolvedAdditionalDatabases: EggyCreateAdditionalDatabase[] =
    rawOptions.additionalDatabases ?? decodedPreset?.additionalDatabases ?? []
  let resolvedSurfaces: EggyCreateSurfaceSelection = {
    ...createDefaultSurfaceSelection(),
    ...(decodedPreset?.surfaces ?? {}),
    ...(rawOptions.surfaces ?? {})
  }
  const resolvedNotifications: EggyCreateNotificationSelection = {
    ...createDefaultNotificationSelection(),
    ...(decodedPreset?.notifications ?? {}),
    ...(rawOptions.notifications ?? {})
  }
  if (
    !(CREATE_NOTIFICATION_TRANSPORTS as readonly string[]).includes(
      resolvedNotifications.realtimeTransport
    )
  ) {
    throw new CliError(
      `Invalid --notif-transport '${String(resolvedNotifications.realtimeTransport)}'. Allowed values: ${CREATE_NOTIFICATION_TRANSPORTS.join(', ')}.`
    )
  }
  const resolvedPaymentGateways: EggyCreatePaymentGatewayId[] =
    rawOptions.paymentGateways ?? decodedPreset?.paymentGateways ?? []
  let resolvedDistribution: EggyCreateDistributionConfig = sanitizeDistributionConfig({
    mobile: {
      ...createDefaultDistributionConfig().mobile,
      ...(decodedPreset?.distribution?.mobile ?? {}),
      ...(rawOptions.distribution?.mobile ?? {})
    },
    desktop: {
      ...createDefaultDistributionConfig().desktop,
      ...(decodedPreset?.distribution?.desktop ?? {}),
      ...(rawOptions.distribution?.desktop ?? {})
    },
    npm: {
      ...createDefaultDistributionConfig().npm,
      ...(decodedPreset?.distribution?.npm ?? {}),
      ...(rawOptions.distribution?.npm ?? {})
    },
    docker: {
      ...createDefaultDistributionConfig().docker,
      ...(decodedPreset?.distribution?.docker ?? {}),
      ...(rawOptions.distribution?.docker ?? {})
    },
    githubMarketplace: {
      ...createDefaultDistributionConfig().githubMarketplace,
      ...(decodedPreset?.distribution?.githubMarketplace ?? {}),
      ...(rawOptions.distribution?.githubMarketplace ?? {})
    }
  })

  let resolvedMarketplaceIcon: ValidatedMarketplaceIconUpload | null =
    rawOptions.marketplaceIconPath?.trim()
      ? resolveMarketplaceIconFileInput(rawOptions.marketplaceIconPath, baseCwd)
      : null

  if (rawOptions.aiPromptConfig?.model !== undefined) {
    if (!(CREATE_AI_MODELS as readonly string[]).includes(rawOptions.aiPromptConfig.model)) {
      throw new CliError(
        `Invalid --ai-model '${String(rawOptions.aiPromptConfig.model)}'. Allowed models: ${CREATE_AI_MODELS.join(', ')}.`
      )
    }
  }
  if (rawOptions.aiPromptConfig?.thinkingLevel !== undefined) {
    if (
      !(CREATE_AI_THINKING_LEVELS as readonly string[]).includes(
        rawOptions.aiPromptConfig.thinkingLevel
      )
    ) {
      throw new CliError(
        `Invalid --thinking-level '${String(rawOptions.aiPromptConfig.thinkingLevel)}'. Allowed levels: ${CREATE_AI_THINKING_LEVELS.join(', ')}.`
      )
    }
  }
  const validatedExplicitAiPrompt =
    rawOptions.aiPromptConfig?.prompt !== undefined
      ? resolveInitialAiPromptInput(rawOptions.aiPromptConfig.prompt, baseCwd)
      : undefined

  if (rawOptions.previewUi) {
    warnings.push(
      `Interactive Live Design System visual preview is ${DESKTOP_ONLY_CLI_WARNING_TEXT}.`
    )
  }
  if (rawOptions.executeAiPrompt) {
    warnings.push(
      `Autonomous AI coding agent execution is ${DESKTOP_ONLY_CLI_WARNING_TEXT}.`
    )
  }
  if (rawOptions.testDesktopTray) {
    warnings.push(
      `Native OS tray notification testing is ${DESKTOP_ONLY_CLI_WARNING_TEXT}.`
    )
  }
  const defaultEnvAppSlug =
    env.EGGY_GITHUB_APP_SLUG?.trim() ||
    env.GITHUB_APP_SLUG?.trim() ||
    (env.EGGY_PLATFORM_URL?.trim()
      ? resolveEggyAppSlugForUrl(env.EGGY_PLATFORM_URL)
      : DEFAULT_EGGY_APP_SLUG)
  const eggyAppSlug = validateEggyAppInput(options.eggyApp ?? defaultEnvAppSlug)
  const gitopsMode: GitopsMode =
    options.gitopsMode ?? (eggyAppSlug === 'none' ? 'actions' : 'app')
  const hasExplicitShadcnInput =
    options.shadcn !== undefined &&
    Object.values(options.shadcn).some((v) => v !== undefined)
  const hasExplicitBackendInput =
    options.backend !== undefined &&
    Object.values(options.backend).some((v) => v !== undefined)

  // Eagerly validate explicit projectType / shadcn / backend options before performing network mutations
  const explicitProjectType =
    options.projectType !== undefined
      ? validateProjectTypeInput(options.projectType)
      : hasExplicitShadcnInput && hasExplicitBackendInput
        ? 'fullstack'
        : hasExplicitBackendInput
          ? 'backend'
          : hasExplicitShadcnInput
            ? 'web-frontend'
            : undefined
  if (hasExplicitShadcnInput || (explicitProjectType && projectHasWebFrontend(explicitProjectType))) {
    validateShadcnConfiguration(options.shadcn ?? {})
  }
  if (hasExplicitBackendInput || (explicitProjectType && projectHasBackend(explicitProjectType))) {
    validateBackendConfiguration(options.backend ?? {})
  }
  if (options.auth !== undefined) {
    validateAuthFeatureConfiguration(options.auth, explicitProjectType ?? 'fullstack')
  }
  if (options.email !== undefined) {
    validateEmailFeatureConfiguration(options.email, explicitProjectType ?? 'fullstack')
  }
  if (options.reviewer !== undefined) {
    validateReviewerFeatureConfiguration(options.reviewer)
  }
  if (options.tester !== undefined) {
    validateTesterFeatureConfiguration(options.tester)
  }
  if (options.merger !== undefined) {
    validateMergerFeatureConfiguration(options.merger)
  }
  if (options.deployment !== undefined) {
    validateCreateDeploymentInput(options.deployment)
  }
  if (
    options.deployment !== undefined &&
    options.backend?.deployment !== undefined &&
    options.deployment !== 'none' &&
    options.deployment !== options.backend.deployment
  ) {
    throw new CliError(
      `Conflicting deployment flags: '--deployment ${options.deployment}' vs '--backend-deployment ${options.backend.deployment}'.`
    )
  }

  if (options.hashAlgorithm !== undefined) {
    const requestedHash = validateHashAlgorithm(options.hashAlgorithm)
    if (requestedHash === 'sha-256') {
      throw new CliError(
        "GitHub repositories currently support 'sha-1' Git object format only. Omit '--hash sha-256' or pass '--hash sha-1'."
      )
    }
  }
  if (options.commitMessage !== undefined && options.commitMessage.trim() !== '') {
    validateInitialCommitTitle(options.commitMessage)
  }
  if (options.domain !== undefined && options.domain.trim() !== '') {
    resolveMultiEnvDomains(options.domain)
  }
  if (options.phoneNumber !== undefined && options.phoneNumber.trim() !== '') {
    normalizeOptionalPhoneE164(
      options.phoneNumber,
      isIndonesianRegionContext(detectRuntimeScaffoldingRegion(env))
    )
  }
  if (options.botAssignee !== undefined && options.botAssignee.trim() !== '') {
    validateBotAssigneeInput(options.botAssignee)
  }
  if (options.homepage !== undefined && options.homepage.trim() !== '') {
    validateHomepageUrl(options.homepage)
  }

  // Steps 1 & 2: Check `git`, `gh`, `node >= 24`, and package manager availability
  log('Checking local prerequisites (node >= 24, git, gh, pnpm)...')
  checkCreateRuntimeTools({ exec: options.exec, env, requirePnpm: false })

  // Steps 3 & 4: Check online connectivity, GitHub APIs, & npm registry availability in parallel
  log('Checking internet connectivity, GitHub APIs, and package registry availability...')
  await Promise.all([
    checkOnlineAndApiAvailability({
      apiUrl: env.GITHUB_API_URL,
      graphqlUrl: env.GITHUB_GRAPHQL_URL,
      statusUrl: env.GITHUB_STATUS_URL,
      timeoutMs: options.timeoutMs
    }),
    checkNpmRegistryAvailability({
      apiUrl: env.GITHUB_API_URL,
      registryUrl: env.NPM_REGISTRY_PING_URL,
      timeoutMs: options.timeoutMs
    })
  ])

  // Step 5: Verify login & authorization scopes across GitHub REST & GraphQL APIs
  log('Verifying GitHub authentication and permissions...')
  const auth = resolveGitHubToken({ env, readGhCliToken: options.readGhCliToken })
  const client = createGitHubClient({
    token: auth.token,
    apiUrl: env.GITHUB_API_URL,
    graphqlUrl: env.GITHUB_GRAPHQL_URL,
    timeoutMs: options.timeoutMs
  })
  const identity = await client.verifyAuthAndIdentity!(auth.hostname)

  // Step 6: Ask for repository name (empty input defaults to the current directory's name)
  const defaultRepoFromCwd = resolveDefaultRepoNameFromCwd(baseCwd)
  if (!options.target?.trim() && options.yes && !defaultRepoFromCwd) {
    throw new CliError(
      `Current directory name '${basename(resolve(baseCwd))}' is not a valid GitHub repository name. Pass an explicit repository name (e.g. \`eggy create my-repo --yes\`).`
    )
  }
  const rawTarget = options.target?.trim()
    ? options.target.trim()
    : options.yes && defaultRepoFromCwd
      ? defaultRepoFromCwd
      : await prompter.askText({
          label: `Repository name (max ${MAX_REPO_NAME_LENGTH} chars, empty = current directory)`,
          defaultValue: defaultRepoFromCwd || undefined,
          required: true,
          validate: (val) => {
            parseRepoTarget(val)
            return val
          }
        })

  const parsedTarget = parseRepoTarget(rawTarget)
  const targetOwner = parsedTarget.owner ?? identity.login
  const repoName = parsedTarget.name

  // Step 7: Check if repository name is available on GitHub
  log(`Checking repository availability for '${targetOwner}/${repoName}'...`)
  const availability = await client.checkRepositoryAvailable!(targetOwner, repoName)
  const canonicalOwner = availability.ownerLogin

  // Step 8: Express-First UX — ask Visibility, Project Type, and Recommended Defaults UP FRONT
  // so developers choosing recommended defaults can scaffold ANY of the 7 project types in 3 prompts!
  const visibility: RepoVisibility =
    options.visibility ??
    (options.yes
      ? 'public'
      : await prompter.askChoice({
          label: 'Repository visibility',
          choices: ['public', 'private'] as const,
          defaultValue: 'public'
        }))

  const interactiveProjectTypeChoices = [
    ...EGGY_PRIMARY_PROJECT_TYPES,
    'custom'
  ] as const
  let projectType: EggyProjectType
  if (explicitProjectType !== undefined) {
    projectType = explicitProjectType
  } else if (options.yes) {
    projectType = 'fullstack'
  } else {
    const selectedTypeOrCustom = await prompter.askChoice({
      label: 'Project type',
      choices: interactiveProjectTypeChoices,
      defaultValue: 'fullstack'
    })
    if (selectedTypeOrCustom === 'custom') {
      effectiveArchitecture = 'custom'
      mergedCustomLayers = {
        ...createDefaultCustomProjectLayers(mergedCustomLayers),
        ...(rawOptions.customLayers ?? {})
      }
      projectType = resolveMappedProjectTypeForArchitecture('custom', mergedCustomLayers)
    } else {
      projectType = selectedTypeOrCustom
    }
  }

  const isDeployableProject =
    projectHasWebFrontend(projectType) ||
    projectHasBackend(projectType) ||
    projectPublishesGitHubApp(projectType) ||
    (effectiveArchitecture === 'custom' && Boolean(mergedCustomLayers.githubApp))
  const explicitDeploymentChoice: CreateDeploymentMethod | undefined =
    options.deployment !== undefined
      ? validateCreateDeploymentInput(options.deployment)
      : options.backend?.deployment !== undefined
        ? options.backend.deployment
        : undefined
  const selectedDeploymentMethod: CreateDeploymentMethod = !isDeployableProject
    ? explicitDeploymentChoice ?? 'none'
    : explicitDeploymentChoice ??
      (options.yes
        ? 'vercel'
        : projectHasBackend(projectType)
          ? await prompter.askChoice({
              label: 'Deployment method',
              choices: ['vercel', 'coolify', 'mau'] as const,
              defaultValue: 'vercel'
            })
          : await prompter.askChoice({
              label: 'Deployment method',
              choices: ['vercel', 'coolify'] as const,
              defaultValue: 'vercel'
            }))

  const runtimeRegion = detectRuntimeScaffoldingRegion(env)
  const isIndonesianDefault = isIndonesianRegionContext(runtimeRegion)

  const useRecommendedDefaults =
    options.yes ||
    (await prompter.askChoice({
      label: `Use Eggy recommended defaults (Landing + Auth + Dashboard + Profile + ${selectedDeploymentMethod === 'coolify' ? 'Coolify' : selectedDeploymentMethod === 'mau' ? 'NestJS Mau' : 'Vercel'} + GitOps)`,
      choices: ['yes', 'custom'] as const,
      defaultValue: 'yes'
    })) === 'yes'

  const containsFullstack =
    projectType === 'fullstack' ||
    (effectiveArchitecture === 'custom' &&
      Boolean(mergedCustomLayers.webFrontend && mergedCustomLayers.backendApi))

  if (
    rawOptions.surfaces?.backoffice === undefined &&
    rawOptions.domainConfig?.enableBackoffice === undefined &&
    decodedPreset === null
  ) {
    resolvedSurfaces = { ...resolvedSurfaces, backoffice: containsFullstack }
    if (!options.yes && !useRecommendedDefaults && projectHasWebFrontend(projectType)) {
      const includeBackofficeChoice = await prompter.askChoice({
        label:
          'Include Backoffice app (apps/backoffice — VPN-only admin console with Passkey-primary, Google & Password login)',
        choices: containsFullstack ? (['yes', 'no'] as const) : (['no', 'yes'] as const),
        defaultValue: containsFullstack ? 'yes' : 'no'
      })
      resolvedSurfaces = {
        ...resolvedSurfaces,
        backoffice: includeBackofficeChoice === 'yes'
      }
    }
  }

  // Advanced repository & governance prompts run ONLY in `custom` mode (or use explicit CLI flags / recommended defaults)
  const defaultLocalDir = repoName === defaultRepoFromCwd ? '.' : repoName
  const dirInput =
    options.dir !== undefined
      ? options.dir
      : useRecommendedDefaults
        ? defaultLocalDir
        : await prompter.askText({
            label: 'Local directory ("." for current directory)',
            defaultValue: defaultLocalDir,
            required: true
          })

  const { localPath, isCurrentDir } = validateLocalDirectoryTarget(dirInput, baseCwd, {
    homeDirectory: options.homeDirectory,
    allowNestedGit: options.allowNestedGit
  })

  const description =
    options.description !== undefined
      ? options.description.trim()
      : useRecommendedDefaults
        ? 'Created by Eggy.'
        : await prompter.askText({
            label: 'Repository description',
            defaultValue: 'Created by Eggy.'
          })

  // GitHub repositories strictly require `sha-1` object format (never offer `sha-256` mismatch trap!)
  const hashAlgorithm: HashAlgorithm = 'sha-1'

  const license: LicenseKind =
    options.license ??
    (useRecommendedDefaults
      ? 'MIT'
      : validateLicenseInput(
          await prompter.askChoice({
            label: 'Repository license',
            choices: [
              'MIT',
              'Apache-2.0',
              'ISC',
              'BSD-3-Clause',
              'MPL-2.0',
              'GPL-3.0',
              'Unlicense',
              'none'
            ] as const,
            defaultValue: 'MIT'
          })
        ))

  const mainBranch =
    options.mainBranch !== undefined
      ? validateBranchNameInput(options.mainBranch, 'main branch')
      : useRecommendedDefaults
        ? 'main'
        : await prompter.askText({
            label: 'Main branch name (e.g. main or master)',
            defaultValue: 'main',
            validate: (v) => validateBranchNameInput(v, 'main branch')
          })

  const commitTitle =
    options.commitMessage !== undefined
      ? validateInitialCommitTitle(options.commitMessage.trim() || 'chore: init commit')
      : useRecommendedDefaults
        ? 'chore: init commit'
        : await prompter.askText({
            label: 'Initial commit title',
            defaultValue: 'chore: init commit',
            required: true,
            validate: (v) => validateInitialCommitTitle(v)
          })

  const commitDescription =
    options.commitDescription !== undefined
      ? options.commitDescription.trim()
      : useRecommendedDefaults
        ? 'Initial commit.'
        : await prompter.askText({
            label: 'Initial commit description',
            defaultValue: 'Initial commit.'
          })

  const devBranch =
    options.devBranch !== undefined
      ? validateBranchNameInput(options.devBranch, 'dev branch')
      : useRecommendedDefaults
        ? 'dev'
        : await prompter.askText({
            label: 'Development branch name (e.g. dev or development)',
            defaultValue: 'dev',
            validate: (v) => validateBranchNameInput(v, 'dev branch')
          })

  if (devBranch === mainBranch) {
    throw new CliError(
      `Development branch '${devBranch}' must be different from main branch '${mainBranch}'.`
    )
  }

  const releaseBranch =
    options.releaseBranch !== undefined
      ? validateVersionedBranchPatternInput(options.releaseBranch, 'release branch')
      : decodedPreset?.governance?.releaseBranch
        ? validateVersionedBranchPatternInput(decodedPreset.governance.releaseBranch, 'release branch')
        : 'release/v*'

  const hotfixBranch =
    options.hotfixBranch !== undefined
      ? validateVersionedBranchPatternInput(options.hotfixBranch, 'hotfix branch', { allowNone: true })
      : decodedPreset?.governance?.hotfixBranch
        ? validateVersionedBranchPatternInput(decodedPreset.governance.hotfixBranch, 'hotfix branch', {
            allowNone: true
          })
        : 'hotfix/v*'

  const detectedAccountDefault: GovernanceAccountMode = availability.ownerType
  const accountType: GovernanceAccountMode =
    options.accountType ??
    (useRecommendedDefaults
      ? detectedAccountDefault
      : await prompter.askChoice({
          label: 'Branch protection preset',
          choices: ['personal', 'organization'] as const,
          defaultValue: detectedAccountDefault
        }))

  const hasExplicitReviewerInput =
    options.reviewer?.provider !== undefined || options.botReviewer !== undefined
  const selectedReviewerProvider = hasExplicitReviewerInput
    ? options.reviewer?.provider ??
      (!options.botReviewer?.trim() || options.botReviewer.trim().toLowerCase() === 'none'
        ? 'none'
        : 'coderabbit')
    : useRecommendedDefaults
      ? 'coderabbit'
      : await prompter.askChoice({
          label: 'Automated PR reviewer (Free plan)',
          choices: REVIEWER_PROVIDERS,
          defaultValue: 'coderabbit'
        })
  const resolvedReviewer = validateReviewerFeatureConfiguration({
    ...options.reviewer,
    provider: selectedReviewerProvider
  })
  const botReviewer =
    resolvedReviewer.provider !== 'none'
      ? CODERABBIT_GITHUB_APP_SLUG
      : options.botReviewer !== undefined
        ? resolveReviewerGitHubAppSlug(validateBotReviewerInput(options.botReviewer))
        : ''

  const selectedTesterProvider =
    options.tester?.provider !== undefined
      ? options.tester.provider
      : useRecommendedDefaults
        ? 'codecov'
        : await prompter.askChoice({
            label: 'Automated test coverage app (Free plan)',
            choices: TESTER_PROVIDERS,
            defaultValue: 'codecov'
          })
  const resolvedTester = validateTesterFeatureConfiguration({
    ...options.tester,
    provider: selectedTesterProvider
  })

  const selectedMergerProvider =
    options.merger?.provider !== undefined
      ? options.merger.provider
      : useRecommendedDefaults
        ? 'builtin'
        : await prompter.askChoice({
            label: 'Automated squash merger',
            choices: MERGER_PROVIDERS,
            defaultValue: 'builtin'
          })
  const resolvedMerger = validateMergerFeatureConfiguration({
    ...options.merger,
    provider: selectedMergerProvider
  })

  if (visibility === 'private' && projectPublishesNpmPackage(projectType)) {
    warnings.push(
      `Project type '${projectType}' is configured for 'private' visibility: note that npmjs.com's Sigstore Signed Provenance badge (--provenance) requires a public GitHub repository.`
    )
  }

  const mobileFramework: MobileFrameworkChoice = mergedCustomLayers.mobileFramework
  let mobilePlatforms: MobilePlatformTarget = mergedCustomLayers.mobilePlatforms
  const desktopFramework: DesktopFrameworkChoice = mergedCustomLayers.desktopFramework
  const shellMode: HybridShellMode = mergedCustomLayers.shellMode
  let useShadcn = mergedCustomLayers.useShadcn
  let useTailwind = mergedCustomLayers.useTailwind
  const reactFramework: WebReactFrameworkChoice =
    mergedCustomLayers.webFramework === 'vite' ? 'vite' : 'nextjs'
  const useNestJs = mergedCustomLayers.useNestJs
  let useEggyTemplate =
    resolvedSurfaces.landingPage ||
    resolvedSurfaces.authPages ||
    resolvedSurfaces.dashboard ||
    resolvedSurfaces.profile
  let customAuthOverride: Partial<AuthFeatureConfiguration> | undefined = options.auth
  let customStackOverride: Partial<WorldClassStackConfiguration> | undefined = options.stack

  if (!useRecommendedDefaults) {
    if (effectiveArchitecture === 'custom' && rawOptions.customLayers === undefined) {
      const rawLayersCsv = await prompter.askText({
        label: 'Custom project stack layers (comma-separated: web,backend,mobile,desktop,package,docker,github-app,github-action,custom)',
        defaultValue: 'web,backend,mobile,desktop',
        required: true
      })
      const tokens = rawLayersCsv
        .toLowerCase()
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      if (tokens.length > 0) {
        mergedCustomLayers = {
          ...mergedCustomLayers,
          webFrontend: tokens.some((t) => t === 'web' || t === 'frontend' || t === 'web-frontend'),
          backendApi: tokens.some((t) => t === 'backend' || t === 'api'),
          mobileApp: tokens.includes('mobile'),
          desktopApp: tokens.includes('desktop'),
          publishPackage: tokens.some((t) => t === 'package' || t === 'npm' || t === 'cli'),
          dockerImage: tokens.some((t) => t === 'docker' || t === 'container' || t === 'oci'),
          githubApp: tokens.some((t) => t === 'github-app' || t === 'gh-app' || t === 'githubapp'),
          githubAction: tokens.some(
            (t) => t === 'github-action' || t === 'gh-action' || t === 'githubaction' || t === 'action'
          ),
          customStack: tokens.some((t) => t === 'custom' || t === 'polyglot')
        }
        projectType = resolveMappedProjectTypeForArchitecture('custom', mergedCustomLayers)
      }
    }

    const hasMobileDist =
      projectType === 'mobile' ||
      (effectiveArchitecture === 'custom' && Boolean(mergedCustomLayers.mobileApp))
    const hasDesktopDist =
      projectType === 'desktop' ||
      (effectiveArchitecture === 'custom' && Boolean(mergedCustomLayers.desktopApp))
    const hasNpmDist =
      projectPublishesNpmPackage(projectType) ||
      (effectiveArchitecture === 'custom' && Boolean(mergedCustomLayers.publishPackage))
    const hasDockerDist =
      projectPublishesDockerImage(projectType) ||
      (effectiveArchitecture === 'custom' && Boolean(mergedCustomLayers.dockerImage))
    const hasGitHubAppDist =
      projectPublishesGitHubApp(projectType) ||
      (effectiveArchitecture === 'custom' && Boolean(mergedCustomLayers.githubApp))
    const hasGitHubActionDist =
      projectPublishesGitHubAction(projectType) ||
      (effectiveArchitecture === 'custom' && Boolean(mergedCustomLayers.githubAction))
    const hasGitHubMarketplaceDist = hasGitHubAppDist || hasGitHubActionDist

    if (hasMobileDist) {
      mobilePlatforms = await prompter.askChoice({
        label: 'Mobile target platforms (Expo React Native)',
        choices: ['both', 'android', 'ios'] as const,
        defaultValue: mobilePlatforms
      })
      if (rawOptions.distribution?.mobile?.appBundleId === undefined) {
        const rawBundleId = await prompter.askText({
          label: 'Mobile App Bundle ID / Package Name (optional, reverse-DNS)',
          defaultValue: resolvedDistribution.mobile.appBundleId,
          validate: (val) => {
            const clean = val.trim()
            if (clean && !isValidReverseDnsAppId(clean)) {
              throw new CliError(
                `Invalid App Bundle ID '${clean}'. Expected reverse-DNS format such as 'com.myteam.myapp'.`
              )
            }
            return clean
          }
        })
        resolvedDistribution = {
          ...resolvedDistribution,
          mobile: { ...resolvedDistribution.mobile, appBundleId: rawBundleId.trim() }
        }
      }
    }

    if (hasDesktopDist) {
      if (rawOptions.distribution?.desktop?.targetOs === undefined) {
        const chosenOs = (await prompter.askChoice({
          label: 'Desktop Target OS Build Matrix',
          choices: CREATE_DESKTOP_TARGET_OS,
          defaultValue: resolvedDistribution.desktop.targetOs
        })) as EggyCreateDesktopTargetOs
        const homebrewAns = await prompter.askChoice({
          label: 'Desktop macOS Homebrew Tap Cask',
          choices: ['yes', 'no'] as const,
          defaultValue: resolvedDistribution.desktop.homebrewTap ? 'yes' : 'no'
        })
        resolvedDistribution = {
          ...resolvedDistribution,
          desktop: {
            ...resolvedDistribution.desktop,
            targetOs: chosenOs,
            homebrewTap: homebrewAns === 'yes'
          }
        }
      }
    }

    if (hasNpmDist && rawOptions.distribution?.npm?.registryTarget === undefined) {
      const chosenNpmReg = (await prompter.askChoice({
        label: 'Target NPM Registry',
        choices: CREATE_NPM_REGISTRY_TARGETS,
        defaultValue: resolvedDistribution.npm.registryTarget
      })) as EggyCreateNpmRegistryTarget
      resolvedDistribution = {
        ...resolvedDistribution,
        npm: { ...resolvedDistribution.npm, registryTarget: chosenNpmReg }
      }
    }

    if (hasDockerDist && rawOptions.distribution?.docker?.registryTarget === undefined) {
      const chosenDockerReg = (await prompter.askChoice({
        label: 'Target Container Registry',
        choices: CREATE_DOCKER_REGISTRY_TARGETS,
        defaultValue: resolvedDistribution.docker.registryTarget
      })) as EggyCreateDockerRegistryTarget
      resolvedDistribution = {
        ...resolvedDistribution,
        docker: { ...resolvedDistribution.docker, registryTarget: chosenDockerReg }
      }
    }

    if (hasGitHubMarketplaceDist) {
      if (rawOptions.distribution?.githubMarketplace?.primaryCategory === undefined) {
        const chosenPrimaryCat = (await prompter.askChoice({
          label: 'Primary GitHub Marketplace Category',
          choices: CREATE_GITHUB_MARKETPLACE_CATEGORIES,
          defaultValue: resolvedDistribution.githubMarketplace.primaryCategory
        })) as EggyCreateGitHubMarketplaceCategory
        const chosenSecondaryCat = (await prompter.askChoice({
          label: 'Secondary GitHub Marketplace Category (optional)',
          choices: CREATE_GITHUB_MARKETPLACE_SECONDARY_CATEGORIES,
          defaultValue:
            resolvedDistribution.githubMarketplace.secondaryCategory === chosenPrimaryCat
              ? 'none'
              : resolvedDistribution.githubMarketplace.secondaryCategory
        })) as EggyCreateGitHubMarketplaceSecondaryCategory
        resolvedDistribution = {
          ...resolvedDistribution,
          githubMarketplace: {
            ...resolvedDistribution.githubMarketplace,
            primaryCategory: chosenPrimaryCat,
            secondaryCategory:
              chosenSecondaryCat === chosenPrimaryCat ? 'none' : chosenSecondaryCat
          }
        }
      }
      if (hasGitHubActionDist && rawOptions.distribution?.githubMarketplace?.actionBrandingIcon === undefined) {
        const chosenActionIcon = (await prompter.askChoice({
          label: 'GitHub Action Marketplace Branding Icon',
          choices: CREATE_GITHUB_ACTION_BRANDING_ICONS,
          defaultValue: resolvedDistribution.githubMarketplace.actionBrandingIcon
        })) as EggyCreateGitHubActionBrandingIcon
        const chosenActionColor = (await prompter.askChoice({
          label: 'GitHub Action Marketplace Badge Color',
          choices: CREATE_GITHUB_ACTION_BRANDING_COLORS,
          defaultValue: resolvedDistribution.githubMarketplace.actionBrandingColor
        })) as EggyCreateGitHubActionBrandingColor
        resolvedDistribution = {
          ...resolvedDistribution,
          githubMarketplace: {
            ...resolvedDistribution.githubMarketplace,
            actionBrandingIcon: chosenActionIcon,
            actionBrandingColor: chosenActionColor
          }
        }
      }
      if (hasGitHubAppDist && rawOptions.distribution?.githubMarketplace?.appPermissionPreset === undefined) {
        const chosenAppPerms = (await prompter.askChoice({
          label: 'GitHub App Manifest Permission Preset',
          choices: CREATE_GITHUB_APP_PERMISSION_PRESETS,
          defaultValue: resolvedDistribution.githubMarketplace.appPermissionPreset
        })) as EggyCreateGitHubAppPermissionPreset
        resolvedDistribution = {
          ...resolvedDistribution,
          githubMarketplace: {
            ...resolvedDistribution.githubMarketplace,
            appPermissionPreset: chosenAppPerms
          }
        }
      }
      if (!resolvedMarketplaceIcon) {
        const rawIconPath = await prompter.askText({
          label: 'Custom GitHub Marketplace Icon file path (optional: .svg, .png, or .webp <= 256 KiB)',
          defaultValue: '',
          validate: (val) => {
            const clean = val.trim()
            if (!clean) return ''
            resolveMarketplaceIconFileInput(clean, baseCwd)
            return clean
          }
        })
        if (rawIconPath.trim()) {
          resolvedMarketplaceIcon = resolveMarketplaceIconFileInput(rawIconPath.trim(), baseCwd)
        }
      }
    }

    if (projectHasWebFrontend(projectType)) {
      useShadcn =
        (await prompter.askChoice({
          label: 'Use shadcn/ui design system',
          choices: ['yes', 'no'] as const,
          defaultValue: 'yes'
        })) === 'yes'
      if (!useShadcn) {
        useTailwind =
          (await prompter.askChoice({
            label: 'Use Tailwind CSS',
            choices: ['yes', 'no'] as const,
            defaultValue: 'yes'
          })) === 'yes'
      }
    }

    if (projectType === 'fullstack' || projectType === 'mobile' || projectType === 'desktop') {
      useEggyTemplate =
        (await prompter.askChoice({
          label: 'Include Eggy starter UI (Landing + Cookie Dialog + Auth + Dashboard + Profile)',
          choices: ['yes', 'no'] as const,
          defaultValue: 'yes'
        })) === 'yes'
      const socialPreset = await prompter.askChoice({
        label: 'Social auth providers',
        choices: ['google+apple+microsoft', 'google+apple+microsoft+github', 'google-only'] as const,
        defaultValue: 'google+apple+microsoft'
      })
      customAuthOverride = {
        ...(options.auth ?? {}),
        googleOAuth: true,
        appleOAuth: socialPreset !== 'google-only',
        microsoftOAuth: socialPreset !== 'google-only',
        githubOAuth: socialPreset === 'google+apple+microsoft+github'
      }

      const phonePreset = await prompter.askChoice({
        label: 'Phone verification & security OTP channels',
        choices: ['whatsapp+sms', 'whatsapp+sms+telegram', 'whatsapp-only', 'sms-only', 'none'] as const,
        defaultValue: 'whatsapp+sms'
      })
      customStackOverride = {
        ...(options.stack ?? {}),
        whatsappGateway:
          phonePreset === 'sms-only' || phonePreset === 'none' ? 'none' : 'meta-cloud',
        smsGateway:
          phonePreset === 'whatsapp-only' || phonePreset === 'none'
            ? 'none'
            : resolveDefaultSmsGatewayForRegion(projectType, runtimeRegion),
        telegramGateway: phonePreset === 'whatsapp+sms+telegram' ? 'telegram-bot' : 'none'
      }
    }
  }

  let resolvedShadcn: ShadcnUiConfiguration | null = null
  if (projectHasWebFrontend(projectType) && useShadcn) {
    if (useRecommendedDefaults || hasExplicitShadcnInput) {
      resolvedShadcn = validateShadcnConfiguration(options.shadcn ?? {})
    } else {
      const configMode = await prompter.askChoice({
        label: 'Shadcn preset mode',
        choices: ['preset-token', 'custom'] as const,
        defaultValue: 'preset-token'
      })

      if (configMode === 'preset-token') {
        const presetToken = await prompter.askText({
          label: 'Shadcn preset token',
          defaultValue: DEFAULT_SHADCN_PRESET_CODE,
          required: true,
          validate: (val) => {
            decodeShadcnPresetToken(val)
            return val.trim()
          }
        })
        const base = await prompter.askChoice({
          label: 'Shadcn base library',
          choices: SHADCN_BASES,
          defaultValue: 'base'
        })
        const template = await prompter.askChoice({
          label: 'Shadcn framework template',
          choices: SHADCN_TEMPLATES,
          defaultValue: 'next'
        })
        const monorepoAns = await prompter.askChoice({
          label: 'Create a monorepo',
          choices: ['true', 'false'] as const,
          defaultValue: 'true'
        })
        const pointerAns = await prompter.askChoice({
          label: 'Use pointer on buttons',
          choices: ['true', 'false'] as const,
          defaultValue: 'true'
        })
        const rtlAns = await prompter.askChoice({
          label: 'Enable RTL support',
          choices: ['false', 'true'] as const,
          defaultValue: 'false'
        })
        resolvedShadcn = validateShadcnConfiguration({
          presetToken,
          base,
          template,
          monorepo: monorepoAns === 'true',
          pointer: pointerAns === 'true',
          rtl: rtlAns === 'true'
        })
      } else {
        const style = await prompter.askChoice({
          label: 'Shadcn style',
          choices: SHADCN_STYLES,
          defaultValue: 'maia'
        })
        const base = await prompter.askChoice({
          label: 'Shadcn base library',
          choices: SHADCN_BASES,
          defaultValue: 'base'
        })
        const baseColor = await prompter.askChoice({
          label: 'Shadcn base color',
          choices: SHADCN_BASE_COLORS,
          defaultValue: 'neutral'
        })
        const theme = await prompter.askChoice({
          label: 'Shadcn theme',
          choices: SHADCN_THEMES,
          defaultValue: 'pink'
        })
        const chartColor = await prompter.askChoice({
          label: 'Shadcn chart color',
          choices: SHADCN_CHART_COLORS,
          defaultValue: 'pink'
        })
        const font = await prompter.askChoice({
          label: 'Shadcn body font',
          choices: SHADCN_FONTS,
          defaultValue: 'outfit'
        })
        const heading = await prompter.askChoice({
          label: 'Shadcn heading font',
          choices: SHADCN_FONT_HEADINGS,
          defaultValue: font
        })
        const iconLibrary = await prompter.askChoice({
          label: 'Shadcn icon library',
          choices: SHADCN_ICON_LIBRARIES,
          defaultValue: 'lucide'
        })
        const radius = await prompter.askChoice({
          label: 'Shadcn radius',
          choices: SHADCN_RADII,
          defaultValue: 'default'
        })
        const menuColor = await prompter.askChoice({
          label: 'Shadcn menu',
          choices: SHADCN_MENU_COLORS,
          defaultValue: 'default'
        })
        const menuAccent = await prompter.askChoice({
          label: 'Shadcn menu accent',
          choices: SHADCN_MENU_ACCENTS,
          defaultValue: 'subtle'
        })
        const template = await prompter.askChoice({
          label: 'Shadcn framework template',
          choices: SHADCN_TEMPLATES,
          defaultValue: 'next'
        })
        const monorepoAns = await prompter.askChoice({
          label: 'Create a monorepo',
          choices: ['true', 'false'] as const,
          defaultValue: 'true'
        })
        const pointerAns = await prompter.askChoice({
          label: 'Use pointer on buttons',
          choices: ['true', 'false'] as const,
          defaultValue: 'true'
        })
        const rtlAns = await prompter.askChoice({
          label: 'Enable RTL support',
          choices: ['false', 'true'] as const,
          defaultValue: 'false'
        })
        resolvedShadcn = validateShadcnConfiguration({
          style,
          base,
          baseColor,
          theme,
          chartColor,
          heading,
          font,
          iconLibrary,
          radius,
          menuColor,
          menuAccent,
          template,
          monorepo: monorepoAns === 'true',
          pointer: pointerAns === 'true',
          rtl: rtlAns === 'true'
        })
      }
    }
  }
  const shadcnInitCommand = resolvedShadcn ? buildShadcnInitCommand(resolvedShadcn) : null

  let resolvedBackend: BackendConfiguration | null = null
  if (projectHasBackend(projectType)) {
    const syncedBackendDeployment =
      selectedDeploymentMethod === 'coolify' || selectedDeploymentMethod === 'mau'
        ? selectedDeploymentMethod
        : 'vercel'
    if (useRecommendedDefaults || hasExplicitBackendInput) {
      resolvedBackend = validateBackendConfiguration({
        ...(options.backend ?? {}),
        deployment: syncedBackendDeployment,
        ...(selectedDeploymentMethod === 'mau' ? { nestjsMau: true } : {})
      })
    } else {
      const monorepoAns = await prompter.askChoice({
        label: 'NestJS monorepo mode',
        choices: ['monorepo', 'standard'] as const,
        defaultValue: 'monorepo'
      })
      const database = await prompter.askChoice({
        label: 'Backend database engine',
        choices: BACKEND_DATABASES,
        defaultValue: 'postgres'
      })
      const compatBackendDb = getCompatibleBackendDatabaseOptions(database)
      const orm =
        database === 'none'
          ? 'none'
          : await prompter.askChoice({
              label: 'Backend ORM',
              choices: compatBackendDb.orms,
              defaultValue: compatBackendDb.defaultOrm
            })
      const databaseProvider =
        database === 'none'
          ? 'none'
          : await prompter.askChoice({
              label: 'Database hosting provider',
              choices: compatBackendDb.providers,
              defaultValue: compatBackendDb.defaultProvider
            })
      const deployment =
        explicitDeploymentChoice && explicitDeploymentChoice !== 'none'
          ? syncedBackendDeployment
          : syncedBackendDeployment
      const strictAns = await prompter.askChoice({
        label: 'NestJS strict TypeScript mode',
        choices: ['true', 'false'] as const,
        defaultValue: 'true'
      })
      resolvedBackend = validateBackendConfiguration({
        framework: 'nestjs',
        packageManager: 'pnpm',
        monorepo: monorepoAns === 'monorepo',
        strict: strictAns === 'true',
        database,
        orm,
        databaseProvider,
        deployment,
        ...(deployment === 'mau' ? { nestjsMau: true } : {})
      })
    }
  }
  const nestjsInitCommand = resolvedBackend ? buildNestJsInitCommand(resolvedBackend) : null

  // Optional phone number for WhatsApp/SMS verification & optional custom domain (`<domain>`, `stg.<domain>`, `dev.<domain>`)
  const rawPhoneAnswer =
    options.phoneNumber !== undefined
      ? options.phoneNumber
      : options.yes || (!projectHasWebFrontend(projectType) && !projectHasBackend(projectType))
        ? ''
        : await prompter.askText({
            label: 'Phone number for WhatsApp/SMS verification (optional)',
            placeholder: isIndonesianDefault ? '0812 3456 7890' : '+1 415 555 0132',
            defaultValue: ''
          })
  const defaultPhoneE164 = normalizeOptionalPhoneE164(rawPhoneAnswer, isIndonesianDefault)
  const phoneIndicatesIndonesia = defaultPhoneE164
    ? defaultPhoneE164.startsWith('+62')
    : isIndonesianDefault

  const rawDomainAnswer =
    options.domain !== undefined
      ? options.domain
      : options.yes || (!projectHasWebFrontend(projectType) && !projectHasBackend(projectType))
        ? ''
        : await prompter.askText({
            label: 'Custom domain for prod/stg/dev (optional, empty = free Vercel URL)',
            placeholder: 'example.com',
            defaultValue: ''
          })
  const mergedDomainConfig: EggyCreateDomainSubdomainConfig = {
    ...createDefaultDomainSubdomainConfig(),
    ...(decodedPreset?.domainConfig ?? {}),
    ...(rawOptions.domainConfig ?? {}),
    ...(rawOptions.domainConfig?.enableBackoffice === undefined && decodedPreset === null
      ? { enableBackoffice: Boolean(resolvedSurfaces.backoffice) }
      : resolvedSurfaces.backoffice && rawOptions.domainConfig?.enableBackoffice !== false
        ? { enableBackoffice: true }
        : {}),
    rootDomain: rawDomainAnswer.trim() || rawOptions.domainConfig?.rootDomain || ''
  }
  const resolvedDomainSubdomains = mergedDomainConfig.rootDomain
    ? resolveCustomDomainSubdomainsPreview(mergedDomainConfig, {
        hasBackend: projectHasBackend(projectType),
        isCoolify: selectedDeploymentMethod === 'coolify'
      })
    : isDeployableProject && selectedDeploymentMethod !== 'none'
      ? resolveZeroDomainFallbackPreview(repoName, mergedDomainConfig, {
          target: selectedDeploymentMethod === 'coolify' ? 'coolify' : 'vercel',
          hasBackend: projectHasBackend(projectType)
        })
      : null
  const explicitProdSubdomainOverride = Boolean(
    rawOptions.domainConfig?.prodSubdomainMode !== undefined ||
      (decodedPreset?.domainConfig.prodSubdomainMode !== undefined &&
        decodedPreset.domainConfig.prodSubdomainMode !== 'root')
  )
  const baseFourStageDomains = rawDomainAnswer.trim()
    ? resolveFourStageCustomDomains(rawDomainAnswer)
    : null
  if (rawDomainAnswer.trim() && !baseFourStageDomains) {
    resolveMultiEnvDomains(rawDomainAnswer)
  }
  const resolvedDomains =
    mergedDomainConfig.rootDomain && resolvedDomainSubdomains && explicitProdSubdomainOverride
      ? {
          production: resolvedDomainSubdomains.prodHost,
          staging:
            resolvedDomainSubdomains.stgHost ?? `stg.${resolvedDomainSubdomains.root}`,
          development:
            resolvedDomainSubdomains.devHost ?? `dev.${resolvedDomainSubdomains.root}`
        }
      : baseFourStageDomains
        ? {
            production: baseFourStageDomains.production,
            staging: baseFourStageDomains.staging,
            development: baseFourStageDomains.development
          }
        : null
  const resolvedHotfixDomain =
    mergedDomainConfig.enableHotfix === false
      ? ''
      : (mergedDomainConfig.rootDomain && resolvedDomainSubdomains?.hotfixHost
          ? resolvedDomainSubdomains.hotfixHost
          : baseFourStageDomains?.hotfix) || ''

  // Validate Dependabot pool ref conflicts before the first remote mutation so a conflicting
  // branch name never leaves a partially created repository behind.
  if (gitopsMode === 'app') {
    assertNoDependabotPoolRefConflict([mainBranch, devBranch, hotfixBranch])
  }

  // Pre-flight GitHub plan notice for private repositories: GitHub Free blocks Rulesets on private repos,
  // so Eggy warns prominently, disables `delete_branch_on_merge`, and continues under software GitFlow guards.
  let privatePlanRestrictedWarning: string | null = null
  if (visibility === 'private') {
    const planOwnerMode: GovernanceAccountMode = availability.ownerType
    const planPath =
      planOwnerMode === 'organization' ? `/orgs/${encodeURIComponent(canonicalOwner)}` : '/user'
    const planRes = await client.request<{ plan?: { name?: unknown } | null }>(planPath)
    const planName =
      planRes.ok && typeof planRes.data?.plan?.name === 'string'
        ? planRes.data.plan.name.trim().toLowerCase()
        : ''
    if (planName === 'free') {
      privatePlanRestrictedWarning = formatUnprotectedRepositoryWarning({
        repository: `${canonicalOwner}/${repoName}`,
        mode: planOwnerMode,
        mainBranch,
        devBranch,
        isPrivate: true,
        planRestricted: true
      })
      warnings.push(privatePlanRestrictedWarning)
      log(`⚠️  ${privatePlanRestrictedWarning}`)
    }
  }

  // Create empty GitHub repository (auto_init: false, no gitignore, no license, no template)
  log(`Creating empty GitHub repository '${canonicalOwner}/${repoName}' (${visibility})...`)
  const created = await createEmptyRepository(client, {
    target: `${canonicalOwner}/${repoName}`,
    visibility,
    description,
    homepage: options.homepage,
    dryRun: false
  })
  const repo = created.repository!
  const remoteUrl = repo.clone_url || repo.ssh_url

  const completedStages: string[] = ['repository-created']
  let currentStage = 'hardening repository security settings'

  try {
    // Immediately harden repository security & tag rulesets BEFORE the first commit!
    log('Securing repository settings and tag rulesets before initial commit...')
    const securityRes = await client.hardenRepositorySettings!(canonicalOwner, repoName, {
      isPublic: visibility === 'public'
    })
    warnings.push(...securityRes.warnings)
    completedStages.push('security-settings')

    currentStage = 'applying tag protection rulesets'
    const tagRulesetRes = await client.applyRepositoryRulesets!(canonicalOwner, repoName, {
      mode: accountType,
      botReviewer,
      mainBranch,
      devBranch,
      releaseBranch,
      hotfixBranch,
      phase: 'tags-only',
      ...(gitopsMode === 'app' ? { statusCheckIntegrationId: null } : {})
    })
    for (const w of tagRulesetRes.warnings) {
      if (!warnings.includes(w)) {
        warnings.push(w)
      }
    }
    if (!tagRulesetRes.applied) {
      const rbRes = await client
        .request(`/repos/${encodeURIComponent(canonicalOwner)}/${encodeURIComponent(repoName)}`, {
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
        const rollbackMsg = `CRITICAL SAFETY WARNING: Failed to confirm 'delete_branch_on_merge: false' rollback on '${canonicalOwner}/${repoName}' (${rbRes.errorMessage || `HTTP ${rbRes.status}`}). Disable "Automatically delete head branches" in GitHub Settings -> General before merging into '${devBranch}'.`
        if (!warnings.some((w) => w.includes('delete_branch_on_merge'))) {
          warnings.push(rollbackMsg)
        }
      }
    }
    completedStages.push('tag-rulesets')

    // Commit at least 1 file (`README.md`) directly via GitHub Contents API -> Verified green commit on `<mainBranch>`!
    currentStage = `creating verified initial commit on '${mainBranch}'`
    log(`Creating GitHub-signed initial commit ('${commitTitle}') with README.md on '${mainBranch}'...`)
    let readmeContent = renderInitialReadme({
      repoName,
      description,
      license
    })
    if (isCurrentDir && existsSync(join(localPath, 'README.md'))) {
      const existingReadmePath = join(localPath, 'README.md')
      let lst: ReturnType<typeof lstatSync> | null = null
      try {
        lst = lstatSync(existingReadmePath)
      } catch {
        lst = null
      }
      if (lst?.isSymbolicLink()) {
        throw new CliError(
          `Refusing to upload symlinked '${existingReadmePath}' as initial repository README.md.`
        )
      }
      if (lst?.isFile() && lst.size <= 262_144) {
        const existingReadme = readFileSync(existingReadmePath, 'utf8')
        if (existingReadme.includes('\0')) {
          throw new CliError(
            `Refusing to upload binary file '${existingReadmePath}' as initial repository README.md.`
          )
        }
        if (INITIAL_README_SECRET_RE.test(existingReadme)) {
          throw new CliError(
            `Potential secret or private key detected in '${existingReadmePath}'. Remove secrets before running 'eggy create'.`
          )
        }
        if (BIDI_TROJAN_SOURCE_RE.test(existingReadme)) {
          throw new CliError(
            `Bidirectional Unicode Trojan Source control characters detected in '${existingReadmePath}'.`
          )
        }
        if (existingReadme.trim()) {
          readmeContent = existingReadme
        }
      }
    }
    const initialCommit = await client.createVerifiedInitialCommit!({
      owner: canonicalOwner,
      repo: repoName,
      branch: mainBranch,
      path: 'README.md',
      content: readmeContent,
      commitTitle,
      commitDescription
    })
    completedStages.push('initial-commit')

    // Create `<devBranch>` on GitHub from `<mainBranch>`, then lock Branch Rulesets (`<mainBranch>` & `<devBranch>`)
    currentStage = `creating '${devBranch}' branch from '${mainBranch}'`
    log(`Creating '${devBranch}' branch from '${mainBranch}' on GitHub...`)
    await client.createRemoteBranch!(canonicalOwner, repoName, devBranch, initialCommit.commitSha)
    completedStages.push('dev-branch')

    const rawEnvEggyAppId = Number(env.EGGY_GITHUB_APP_ID)
    const fallbackKnownEggyAppId = resolveKnownEggyAppId(eggyAppSlug)
    const preConfiguredEggyAppId =
      eggyAppSlug !== 'none' &&
      Number.isSafeInteger(rawEnvEggyAppId) &&
      rawEnvEggyAppId >= 1
        ? rawEnvEggyAppId
        : fallbackKnownEggyAppId
    const preConfiguredBypassAppIds =
      eggyAppSlug !== 'none' ? resolveEnvironmentBypassAppIds(env) : []
    let createdDevRulesetId: number | null = null
    let createdMainRulesetId: number | null = null
    let createdPoolRulesetId: number | null = null

    const isRealGitHubCom = client.apiUrl === 'https://api.github.com'
    const actionsIntegrationId = isRealGitHubCom ? GITHUB_ACTIONS_INTEGRATION_ID : null
    const initialStatusCheckSpecs: Array<{ context: string; integrationId?: number | null }> =
      gitopsMode === 'actions'
        ? [
            { context: 'test', integrationId: actionsIntegrationId },
            { context: 'validate', integrationId: actionsIntegrationId }
          ]
        : [{ context: 'test', integrationId: actionsIntegrationId }]

    let branchRulesetsApplied = false
    if (tagRulesetRes.applied) {
      currentStage = 'applying branch protection rulesets'
      log(
        `Applying '${accountType}' Branch Rulesets (signed commits + merge/squash rules) to '${mainBranch}' and '${devBranch}'...`
      )
      const branchRulesetRes = await client.applyRepositoryRulesets!(canonicalOwner, repoName, {
        mode: accountType,
        botReviewer,
        mainBranch,
        devBranch,
        releaseBranch,
        hotfixBranch,
        dependabotPoolBranch: gitopsMode === 'app' ? 'chore/dependabot' : null,
        phase: 'branches-only',
        requiredStatusCheckSpecs: initialStatusCheckSpecs,
        ...(accountType === 'organization'
          ? { devRequiredApprovalsOverride: 0, mainRequiredApprovalsOverride: 0 }
          : {}),
        ...(preConfiguredEggyAppId ? { eggyAppId: preConfiguredEggyAppId } : {}),
        ...(preConfiguredBypassAppIds.length > 0 ? { eggyAppIds: preConfiguredBypassAppIds } : {})
      })
      warnings.push(...branchRulesetRes.warnings)
      branchRulesetsApplied = branchRulesetRes.applied
      const devId = branchRulesetRes.rulesetIdsByName?.[`Eggy ${devBranch} Protection`]
      if (typeof devId === 'number') {
        createdDevRulesetId = devId
      }
      const mainId = branchRulesetRes.rulesetIdsByName?.[`Eggy ${mainBranch} Protection`]
      if (typeof mainId === 'number') {
        createdMainRulesetId = mainId
      }
      const poolId = branchRulesetRes.rulesetIdsByName?.[DEPENDABOT_POOL_RULESET_NAME]
      if (typeof poolId === 'number') {
        createdPoolRulesetId = poolId
      }
      completedStages.push('branch-rulesets')
    }

    // Immediately after securing repository & branches, auto-install Eggy, CodeRabbit, Codecov, & optional Mergify GitHub Apps
    currentStage = 'auto-installing configured GitHub Apps'
    const skippedAppResult = (label: string): GitHubAppInstallResult => ({
      appSlug: 'none',
      appUrl: '',
      installed: false,
      status: 'skipped',
      installUrl: '',
      message: `${label} auto-installation skipped.`
    })

    interface AppEnsureSpec {
      key: 'eggy' | 'reviewer' | 'tester' | 'merger'
      appSlug: string
      displayLabel: string
      planLabel?: string
      skippedMessage?: string
    }

    const appSpecs: AppEnsureSpec[] = [
      {
        key: 'eggy',
        appSlug: eggyAppSlug,
        displayLabel: 'Eggy GitHub App',
        skippedMessage: 'GitHub App auto-installation skipped (--eggy none).'
      },
      {
        key: 'reviewer',
        appSlug: resolvedReviewer.provider === 'coderabbit' ? CODERABBIT_GITHUB_APP_SLUG : 'none',
        displayLabel: 'CodeRabbit AI Reviewer',
        planLabel: resolvedReviewer.plan
      },
      {
        key: 'tester',
        appSlug: resolvedTester.provider === 'codecov' ? CODECOV_GITHUB_APP_SLUG : 'none',
        displayLabel: 'Codecov Coverage App',
        planLabel: resolvedTester.plan
      },
      {
        key: 'merger',
        appSlug: resolvedMerger.provider === 'mergify' ? MERGIFY_GITHUB_APP_SLUG : 'none',
        displayLabel: 'Mergify Auto-Merge App',
        planLabel: resolvedMerger.plan
      }
    ]

    for (const spec of appSpecs) {
      if (spec.appSlug && spec.appSlug !== 'none') {
        const planNote = spec.planLabel ? ` [${spec.planLabel} plan]` : ''
        log(
          `Auto-installing ${spec.displayLabel} '${spec.appSlug}'${planNote} (https://github.com/apps/${spec.appSlug}) on '${canonicalOwner}/${repoName}'...`
        )
      }
    }

    const appResultsByKey = new Map<AppEnsureSpec['key'], GitHubAppInstallResult>()
    await Promise.all(
      appSpecs.map(async (spec) => {
        if (!spec.appSlug || spec.appSlug === 'none') {
          appResultsByKey.set(spec.key, {
            ...skippedAppResult(spec.displayLabel),
            ...(spec.skippedMessage ? { message: spec.skippedMessage } : {})
          })
          return
        }
        const res = await client.ensureGitHubAppInstalled!({
          appSlug: spec.appSlug,
          ownerLogin: canonicalOwner,
          ownerId: availability.ownerId,
          ownerType: availability.ownerType,
          repositoryId: repo.id,
          repositoryName: repoName
        })
        appResultsByKey.set(spec.key, res)
      })
    )

    // Unified 1-batch browser consent + background auto-detection for any first-time GitHub Apps
    const pendingManualSpecs = appSpecs.filter((spec) => {
      const r = appResultsByKey.get(spec.key)
      return Boolean(r && !r.installed && r.status === 'manual-install-required' && r.installUrl)
    })

    if (pendingManualSpecs.length > 0 && options.isInteractiveTty && !options.yes) {
      for (const spec of pendingManualSpecs) {
        const r = appResultsByKey.get(spec.key)
        if (r?.installUrl) {
          tryOpenUrlInBrowser(r.installUrl)
        }
      }
      const pendingLabels = pendingManualSpecs
        .map((s) => `${s.displayLabel}${s.planLabel ? ` (${s.planLabel})` : ''}`)
        .join(', ')
      const autoDetectedKeys = new Set<AppEnsureSpec['key']>()
      let pollingActive = true
      const bgPollTimer = setInterval(() => {
        if (!pollingActive) return
        void Promise.all(
          pendingManualSpecs.map(async (spec) => {
            if (autoDetectedKeys.has(spec.key)) return
            const latest = await client
              .ensureGitHubAppInstalled!({
                appSlug: spec.appSlug,
                ownerLogin: canonicalOwner,
                ownerId: availability.ownerId,
                ownerType: availability.ownerType,
                repositoryId: repo.id,
                repositoryName: repoName
              })
              .catch(() => null)
            if (latest?.installed) {
              autoDetectedKeys.add(spec.key)
              appResultsByKey.set(spec.key, latest)
              log(`Detected ${spec.displayLabel} installed on '${canonicalOwner}/${repoName}'!`)
            }
          })
        )
      }, 3_000)
      bgPollTimer.unref?.()
      try {
        await prompter.askText({
          label: `Complete one-time install for ${pendingLabels} in opened browser tab(s), then press Enter`,
          defaultValue: 'done'
        })
      } finally {
        pollingActive = false
        clearInterval(bgPollTimer)
      }

      await Promise.all(
        pendingManualSpecs.map(async (spec) => {
          if (appResultsByKey.get(spec.key)?.installed) return
          const refreshed = await client.ensureGitHubAppInstalled!({
            appSlug: spec.appSlug,
            ownerLogin: canonicalOwner,
            ownerId: availability.ownerId,
            ownerType: availability.ownerType,
            repositoryId: repo.id,
            repositoryName: repoName
          })
          appResultsByKey.set(spec.key, refreshed)
        })
      )
    }

    for (const spec of appSpecs) {
      const r = appResultsByKey.get(spec.key)
      if (r && !r.installed && r.status === 'manual-install-required') {
        const orgHint =
          availability.ownerType === 'organization'
            ? ` (If Organization admin approval is required for '${canonicalOwner}', ask an org owner to approve the pending request at ${r.installUrl}.)`
            : ''
        warnings.push(`${r.message}${orgHint}`)
      }
    }

    const eggyAppResult = appResultsByKey.get('eggy')!
    const reviewerAppResult = appResultsByKey.get('reviewer')!
    const testerAppResult = appResultsByKey.get('tester')!
    const mergerAppResult = appResultsByKey.get('merger')!

    const resolvedBypassAppId =
      typeof eggyAppResult.appId === 'number' && eggyAppResult.appId >= 1
        ? eggyAppResult.appId
        : preConfiguredEggyAppId

    const finalStatusCheckSpecs: Array<{ context: string; integrationId?: number | null }> =
      gitopsMode === 'actions'
        ? initialStatusCheckSpecs
        : eggyAppResult.installed && resolvedBypassAppId
          ? [
              { context: 'test', integrationId: actionsIntegrationId },
              { context: 'validate', integrationId: resolvedBypassAppId }
            ]
          : initialStatusCheckSpecs

    const finalizeDevRuleset = async (): Promise<void> => {
      if (createdDevRulesetId !== null && client.updateDevRulesetAppBypass) {
        await client
          .updateDevRulesetAppBypass(canonicalOwner, repoName, createdDevRulesetId, {
            mode: accountType,
            botReviewer,
            mainBranch,
            devBranch,
            releaseBranch,
            hotfixBranch,
            dependabotPoolBranch: gitopsMode === 'app' ? 'chore/dependabot' : null,
            requiredStatusCheckSpecs: finalStatusCheckSpecs,
            ...(resolvedBypassAppId ? { eggyAppId: resolvedBypassAppId } : {}),
            ...(preConfiguredBypassAppIds.length > 0
              ? { eggyAppIds: preConfiguredBypassAppIds }
              : {})
          })
          .catch(() => false)
      }
      if (
        gitopsMode === 'app' &&
        createdPoolRulesetId !== null &&
        resolvedBypassAppId &&
        client.updatePoolRulesetAppBypass
      ) {
        const poolUpdated = await client
          .updatePoolRulesetAppBypass(canonicalOwner, repoName, createdPoolRulesetId, {
            mode: accountType,
            botReviewer,
            mainBranch,
            devBranch,
            releaseBranch,
            hotfixBranch,
            dependabotPoolBranch: DEPENDABOT_POOL_BRANCH,
            requiredStatusCheckSpecs: finalStatusCheckSpecs,
            eggyAppId: resolvedBypassAppId,
            ...(preConfiguredBypassAppIds.length > 0
              ? { eggyAppIds: preConfiguredBypassAppIds }
              : {})
          })
          .catch(() => false)
        if (!poolUpdated) {
          warnings.push(
            `Could not apply the installed Eggy App bypass to the '${DEPENDABOT_POOL_RULESET_NAME}' ruleset. Add the App (ID ${resolvedBypassAppId}) as a bypass actor in the repository ruleset settings so it can maintain '${DEPENDABOT_POOL_BRANCH}'.`
          )
        }
      }
      if (
        accountType === 'organization' &&
        createdMainRulesetId !== null &&
        client.updateMainRulesetGovernance
      ) {
        await client
          .updateMainRulesetGovernance(canonicalOwner, repoName, createdMainRulesetId, {
            mode: accountType,
            botReviewer,
            mainBranch,
            devBranch,
            releaseBranch,
            hotfixBranch,
            requiredStatusCheckSpecs: finalStatusCheckSpecs
          })
          .catch(() => false)
      }
    }
    let orgRulesetsFinalized = accountType !== 'organization'
    const ensureOrgRulesetsFinalized = async (): Promise<void> => {
      if (orgRulesetsFinalized) return
      orgRulesetsFinalized = true
      await finalizeDevRuleset()
    }

    if (
      accountType !== 'organization' &&
      createdDevRulesetId !== null &&
      ((resolvedBypassAppId !== null && resolvedBypassAppId !== preConfiguredEggyAppId) ||
        (eggyAppResult.installed && gitopsMode === 'app')) &&
      client.updateDevRulesetAppBypass
    ) {
      await finalizeDevRuleset()
    }

    if (gitopsMode === 'app' && createdPoolRulesetId !== null && !resolvedBypassAppId) {
      warnings.push(
        `'${DEPENDABOT_POOL_RULESET_NAME}' is active in fail-closed mode without an installed Eggy App bypass actor. Install the Eggy GitHub App on '${canonicalOwner}/${repoName}', set EGGY_GITHUB_APP_ID to its numeric App ID, and run 'eggy deps init-pool' to grant it bypass access on '${DEPENDABOT_POOL_BRANCH}'.`
      )
    }

    completedStages.push('github-apps-check')

    const repoPath = `/repos/${encodeURIComponent(canonicalOwner)}/${encodeURIComponent(repoName)}`
    const effectiveExec = options.exec ?? defaultExecRunner
    const sleep =
      options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
    const pollIntervalMs = Math.max(20, options.pollIntervalMs ?? 4_000)
    const waitTimeoutMs = Math.max(1_000, options.waitTimeoutMs ?? 12 * 60 * 1000)
    const automatedAssignee =
      (options.botAssignee ? validateBotAssigneeInput(options.botAssignee) : '') || identity.login
    const shouldGenerateRunnableApp =
      options.generateRunnableApp !== false &&
      (useEggyTemplate || !projectHasWebFrontend(projectType)) &&
      projectType !== 'general'

    const stackWithRegionalDefaults: Partial<WorldClassStackConfiguration> | undefined =
      projectType !== 'general' && customStackOverride?.smsGateway === undefined
        ? {
            ...(customStackOverride ?? {}),
            smsGateway: phoneIndicatesIndonesia ? 'zenziva' : 'twilio'
          }
        : customStackOverride

    const resolvedAuth = validateAuthFeatureConfiguration(customAuthOverride, projectType)
    const resolvedEmail = validateEmailFeatureConfiguration(options.email, projectType)
    const resolvedMonitoring = validateMonitoringFeatureConfiguration(
      options.monitoring,
      projectType
    )
    const resolvedStack = validateStackFeatureConfiguration(
      stackWithRegionalDefaults,
      projectType
    )

    const resolvedArchitectureForToken: EggyCreateArchitecturePresetId =
      effectiveArchitecture ??
      (projectType === 'web-frontend'
        ? 'frontend'
        : projectType === 'general'
          ? 'custom'
          : projectType)

    const activeSocialProviders = AUTH_OAUTH_PROVIDERS.filter(
      (p) => Boolean(resolvedAuth[AUTH_OAUTH_FIELD_BY_PROVIDER[p]])
    ).slice(0, MAX_SOCIAL_AUTH_PROVIDERS)

    const syncFloatingTags = options.syncFloatingTags ?? true
    const resolvedCoolifyRegion = options.coolifyRegion?.trim() || 'us-west1'
    const resolvedCoolifyNetworkSecurity =
      options.coolifyNetworkSecurity ??
      decodedPreset?.governance?.coolifyNetworkSecurity ??
      'tailscale'
    const resolvedCoolifyIngress =
      options.coolifyIngress ?? decodedPreset?.governance?.coolifyIngress ?? 'traefik'
    const resolvedCoolifySshUser = options.coolifyUser?.trim() || 'root'
    const parsedCoolifyPort = Number(options.coolifyPort)
    const resolvedCoolifySshPort =
      Number.isSafeInteger(parsedCoolifyPort) &&
      parsedCoolifyPort >= 1 &&
      parsedCoolifyPort <= 65_535
        ? parsedCoolifyPort
        : 22
    const baseGovernanceForToken = createDefaultGovernanceSelection()
    const resolvedGovernanceForToken: EggyCreateGovernanceSelection = {
      ...baseGovernanceForToken,
      ...(decodedPreset?.governance ?? {}),
      accountType,
      workflowMode:
        gitopsMode === 'app'
          ? 'app'
          : decodedPreset?.governance?.workflowMode &&
              decodedPreset.governance.workflowMode !== 'app'
            ? decodedPreset.governance.workflowMode
            : 'split-actions',
      eggyAppSlug: eggyAppSlug === 'none' ? 'eggysh' : eggyAppSlug,
      hashAlgorithm,
      mainBranch,
      devBranch,
      releaseBranch,
      hotfixBranch,
      syncFloatingTags,
      commitMessage: commitTitle,
      commitDescription,
      botAssignee: options.botAssignee ? validateBotAssigneeInput(options.botAssignee) : '',
      coolifyNetworkSecurity: resolvedCoolifyNetworkSecurity,
      coolifyIngress: resolvedCoolifyIngress,
      coolifySshUser: resolvedCoolifySshUser,
      coolifySshPort: resolvedCoolifySshPort
    }
    const basePhoneProvidersForToken: EggyCreatePhoneProviderSelection = {
      ...createDefaultPhoneProviderSelection(),
      ...(decodedPreset?.phoneProviders ?? {}),
      ...(rawOptions.phoneProviders ?? {})
    }
    const resolvedPhoneProvidersForToken: EggyCreatePhoneProviderSelection = {
      ...basePhoneProvidersForToken,
      routing:
        rawOptions.stack?.messagingRouting ??
        rawOptions.phoneProviders?.routing ??
        basePhoneProvidersForToken.routing,
      whatsappGateway:
        rawOptions.stack?.whatsappGateway ??
        rawOptions.phoneProviders?.whatsappGateway ??
        basePhoneProvidersForToken.whatsappGateway,
      smsGateway:
        rawOptions.stack?.smsGateway ??
        rawOptions.phoneProviders?.smsGateway ??
        basePhoneProvidersForToken.smsGateway,
      telegramGateway:
        rawOptions.stack?.telegramGateway ??
        rawOptions.phoneProviders?.telegramGateway ??
        basePhoneProvidersForToken.telegramGateway
    }
    const defaultThirdParties = createDefaultThirdPartySelection()

    const presetStateForToken: EggyCreatePresetState = {
      ...createDefaultEggyCreatePresetState(),
      architecture: resolvedArchitectureForToken,
      customLayers: {
        ...mergedCustomLayers,
        useShadcn,
        useTailwind,
        useNestJs,
        mobileFramework,
        mobilePlatforms,
        desktopFramework,
        shellMode
      },
      shadcn: resolvedShadcn ?? createDefaultEggyCreatePresetState().shadcn,
      defaultTheme: resolvedDefaultTheme,
      deployment: {
        target:
          selectedDeploymentMethod === 'coolify'
            ? 'coolify'
            : selectedDeploymentMethod === 'none'
              ? 'none'
              : 'vercel',
        coolifyProvider:
          (options.coolifyProvider as EggyCreatePresetState['deployment']['coolifyProvider']) ??
          'google-cloud',
        coolifyRegion: resolvedCoolifyRegion,
        provisionVm: options.coolifyProvisionVm ?? true,
        nestjsMau:
          selectedDeploymentMethod === 'mau' || Boolean(resolvedBackend?.nestjsMau),
        nestjsDevtools: Boolean(resolvedBackend?.nestjsDevtools),
        nestjsObserve: Boolean(resolvedBackend?.nestjsObserve)
      },
      database: {
        engine: resolvedBackend?.database ?? 'postgres',
        provider: resolvedBackend?.databaseProvider ?? 'supabase',
        orm: resolvedBackend?.orm ?? 'prisma',
        monorepo: resolvedBackend?.monorepo ?? true,
        strict: resolvedBackend?.strict ?? true
      },
      additionalDatabases: resolvedAdditionalDatabases,
      domainConfig: {
        ...mergedDomainConfig,
        rootDomain: ''
      },
      phoneChannels: {
        whatsapp: (resolvedStack.whatsappGateway ?? 'meta-cloud') !== 'none',
        sms: (resolvedStack.smsGateway ?? 'twilio') !== 'none',
        telegram: (resolvedStack.telegramGateway ?? 'none') !== 'none'
      },
      phoneProviders: resolvedPhoneProvidersForToken,
      socialProviders: activeSocialProviders,
      additionalAuth: {
        passkeys: resolvedAuth.passkeys,
        mfaTotp: resolvedAuth.mfaTotp,
        credentials: resolvedAuth.credentials,
        allowUsernameLogin: resolvedAuth.allowUsernameLogin,
        passwordReset: resolvedAuth.passwordReset
      },
      surfaces: {
        ...resolvedSurfaces,
        ...(resolvedDomainSubdomains?.backofficeHost ? { backoffice: true } : {})
      },
      notifications: resolvedNotifications,
      paymentGateways: resolvedPaymentGateways,
      governance: resolvedGovernanceForToken,
      distribution: resolvedDistribution,
      thirdParties: {
        ...defaultThirdParties,
        ...(decodedPreset?.thirdParties ?? {}),
        coderabbit: resolvedReviewer.provider === 'coderabbit',
        coderabbitPlan: resolvedReviewer.plan,
        coderabbitReviewDrafts: resolvedReviewer.reviewDrafts,
        codecov: resolvedTester.provider === 'codecov',
        codecovPlan: resolvedTester.plan,
        codecovUseOidc: resolvedTester.useOidc,
        codecovPatchTarget: resolvedTester.patchTargetPercent,
        merger: resolvedMerger.provider,
        resend: resolvedEmail.provider === 'resend',
        resendPlan: resolvedEmail.plan,
        resendOutbound: resolvedEmail.outbound,
        resendInbound: resolvedEmail.inboundWebhook,
        resendSandbox: resolvedEmail.sandboxSenderUntilDomainReady,
        monitoring: resolvedMonitoring.provider,
        monitoringPlan: resolvedMonitoring.plan,
        monitoringTracing: resolvedMonitoring.performanceTracing,
        monitoringHealthCheck: resolvedMonitoring.uptimeHealthCheck,
        turnstile: resolvedStack.botProtection === 'turnstile',
        uptime: resolvedStack.uptime,
        analytics: resolvedStack.analytics,
        cache: resolvedStack.cache !== 'none',
        queue: resolvedStack.queue,
        billing: resolvedStack.billing,
        storage: resolvedStack.storage,
        e2e: resolvedStack.e2e === 'playwright',
        aiSdk: resolvedStack.ai ?? 'none',
        chatops: resolvedStack.messaging ?? 'none',
        projectManagement: resolvedStack.projectManagement ?? 'none',
        containerRegistry: resolvedStack.containerRegistry ?? 'none'
      }
    }
    let resolvedEggyPresetToken = encodeEggyCreatePresetToken(presetStateForToken)
    if (isRegistryBackedEggyPresetToken(resolvedEggyPresetToken)) {
      const shouldAttemptPublish =
        Boolean(rawOptions.fetchImpl) ||
        Boolean(env.EGGY_PLATFORM_URL?.trim()) ||
        client.apiUrl === 'https://api.github.com'
      const published = shouldAttemptPublish
        ? await syncEggyPresetTokenToRegistryAsync(resolvedEggyPresetToken, {
            brokerUrl: env.EGGY_PLATFORM_URL,
            fetchImpl: rawOptions.fetchImpl
          })
        : false
      if (!published) {
        const fallbackPayload = getRegisteredEggyPresetTokenPayload(resolvedEggyPresetToken)
        warnings.push(
          `Eggy preset token ${resolvedEggyPresetToken} could not be published to the Eggy Preset Registry, so it resolves only on this machine.` +
            (fallbackPayload
              ? ` Falling back to the self-contained preset payload (${fallbackPayload}); re-run with network access (or a reachable EGGY_PLATFORM_URL) to publish the short token.`
              : ' Re-run with network access (or a reachable EGGY_PLATFORM_URL) to publish it.')
        )
        if (fallbackPayload) {
          resolvedEggyPresetToken = fallbackPayload
        }
      }
    }

    const hasAiPromptFlags = Boolean(
      rawOptions.aiPromptConfig?.model ||
        rawOptions.aiPromptConfig?.thinkingLevel ||
        validatedExplicitAiPrompt !== undefined ||
        rawOptions.executeAiPrompt
    )
    const resolvedAiPromptConfig: EggyCreateAiPromptConfig | undefined = hasAiPromptFlags
      ? {
          model: (rawOptions.aiPromptConfig?.model ?? 'gemini-3.1-pro') as EggyCreateAiModelId,
          thinkingLevel: (rawOptions.aiPromptConfig?.thinkingLevel ??
            'high') as EggyCreateAiThinkingLevel,
          prompt:
            validatedExplicitAiPrompt ||
            buildRecommendedInitialAiPrompt({
              repoName,
              architecture: resolvedArchitectureForToken,
              shadcnPresetCode: resolvedShadcn?.presetCode,
              useShadcn,
              databases: [
                ...(resolvedBackend ? [`${resolvedBackend.database} (${resolvedBackend.orm})`] : []),
                ...resolvedAdditionalDatabases.map((d) => `${d.engine} (${d.orm})`)
              ],
              surfaces: presetStateForToken.surfaces,
              notifications: resolvedNotifications,
              paymentGateways: resolvedPaymentGateways
            })
        }
      : undefined

    const copyrightHolder =
      canonicalOwner.toLowerCase() === identity.login.toLowerCase()
        ? identity.name || identity.login
        : canonicalOwner

    // Probe if the target GitHub API supports `/pulls` so full governed `chore: init commit` -> `feat: init scaff` PR -> Squash Merge -> `feat: init feat` runs seamlessly on real GitHub & full E2E mocks while keeping minimal partial unit-test mocks working cleanly.
    const pullsProbe = await client.request<unknown[]>(`${repoPath}/pulls?state=open&per_page=1`)
    const supportsGovernedInitPr = pullsProbe.ok && Array.isArray(pullsProbe.data)

    let initCommitIssue: CreatedIssue | null = null
    let initProjectIssue: CreatedIssue | null = null
    let initProjectPullRequest: FullCreateResult['initProjectPullRequest'] = null
    const deletedLocalBranches: string[] = []
    let localTestsVerified = false

    const writeAllProjectScaffolds = (): string[] => {
      const initialExtraFiles = writeInitialRepositoryFiles({
        localPath,
        repoName,
        description,
        license,
        copyrightHolder,
        projectType,
        includeReadme: false,
        preserveExisting: isCurrentDir
      })

      const governanceFiles = writeCommonScaffoldingFiles({
        localPath,
        owner: canonicalOwner,
        repoName,
        description,
        mainBranch,
        devBranch,
        releaseBranch,
        hotfixBranch,
        syncFloatingTags,
        isPublic: visibility === 'public',
        accountType,
        botReviewer,
        mode: gitopsMode,
        projectType,
        shadcn: resolvedShadcn ?? undefined,
        backend: resolvedBackend ?? undefined,
        auth: customAuthOverride,
        email: options.email,
        monitoring: options.monitoring,
        stack: stackWithRegionalDefaults,
        reviewer: resolvedReviewer,
        tester: resolvedTester,
        merger: resolvedMerger,
        botAssignee: options.botAssignee,
        domains: resolvedDomains
          ? {
              ...resolvedDomains,
              ...(resolvedHotfixDomain ? { hotfix: resolvedHotfixDomain } : {})
            }
          : undefined,
        domainSubdomains: resolvedDomainSubdomains,
        eggyPresetToken: resolvedEggyPresetToken,
        defaultTheme: resolvedDefaultTheme,
        additionalDatabases: resolvedAdditionalDatabases,
        surfaces: presetStateForToken.surfaces,
        notifications: resolvedNotifications,
        paymentGateways: resolvedPaymentGateways,
        aiPromptConfig: resolvedAiPromptConfig,
        customLayers:
          effectiveArchitecture === 'custom' ? presetStateForToken.customLayers : undefined,
        distribution: resolvedDistribution,
        vercelDedupeBuilds: Boolean(options.vercelDedupeBuilds),
        preserveExisting: isCurrentDir
      })

      const runnableFiles = shouldGenerateRunnableApp
        ? writeRunnableProjectFiles({
            localPath,
            owner: canonicalOwner,
            repoName,
            description,
            license,
            mainBranch,
            devBranch,
            hotfixBranch,
            projectType,
            useShadcn,
            useTailwind,
            reactFramework,
            useNestJs,
            useEggyTemplate,
            defaultPhoneE164,
            isIndonesianRegion: phoneIndicatesIndonesia,
            mobileFramework,
            mobilePlatforms,
            desktopFramework,
            shellMode,
            domains: resolvedDomains
              ? {
                  ...resolvedDomains,
                  ...(resolvedDomainSubdomains?.hotfixHost
                    ? { hotfix: resolvedDomainSubdomains.hotfixHost }
                    : {})
                }
              : undefined,
            includeMobile:
              effectiveArchitecture === 'custom' && Boolean(mergedCustomLayers.mobileApp),
            includeDesktop:
              effectiveArchitecture === 'custom' && Boolean(mergedCustomLayers.desktopApp),
            includeDocker:
              effectiveArchitecture === 'custom' && Boolean(mergedCustomLayers.dockerImage),
            includeNpmPackage:
              effectiveArchitecture === 'custom' && Boolean(mergedCustomLayers.publishPackage),
            includeGitHubApp:
              effectiveArchitecture === 'custom' && Boolean(mergedCustomLayers.githubApp),
            includeGitHubAction:
              effectiveArchitecture === 'custom' && Boolean(mergedCustomLayers.githubAction),
            marketplaceIcon: resolvedMarketplaceIcon,
            deploymentMethod: selectedDeploymentMethod,
            vercelDedupeBuilds: Boolean(options.vercelDedupeBuilds),
            distribution: resolvedDistribution,
            defaultTheme: resolvedDefaultTheme,
            surfaces: presetStateForToken.surfaces,
            shadcn: resolvedShadcn ?? undefined,
            backend: resolvedBackend ?? undefined,
            auth: resolvedAuth,
            email: resolvedEmail,
            monitoring: resolvedMonitoring,
            stack: resolvedStack,
            additionalDatabases: resolvedAdditionalDatabases,
            paymentGateways: resolvedPaymentGateways,
            preserveExisting: true
          })
        : []

      if (
        !shouldGenerateRunnableApp &&
        options.generateRunnableApp !== false &&
        projectType !== 'general' &&
        !existsSync(join(localPath, 'package.json'))
      ) {
        const minPkg = `${JSON.stringify(
          {
            name: repoName.toLowerCase(),
            version: '0.1.0',
            private: true,
            type: 'module',
            packageManager: 'pnpm@12.30.1',
            engines: { node: '>=24.0.0' },
            scripts: {
              'check:security': 'node scripts/verify-security.mjs && node scripts/verify-production-readiness.mjs',
              test: 'node --test test/baseline.test.mjs'
            }
          },
          null,
          2
        )}\n`
        if (writeFileSafely(localPath, 'package.json', minPkg, { preserveExisting: true })) {
          runnableFiles.push('package.json')
        }
        if (
          writeFileSafely(
            localPath,
            'test/baseline.test.mjs',
            "import assert from 'node:assert/strict'\nimport test from 'node:test'\ntest('baseline ready', () => assert.equal(1, 1))\n",
            { preserveExisting: true }
          )
        ) {
          runnableFiles.push('test/baseline.test.mjs')
        }
      }

      return [...new Set([...initialExtraFiles, ...governanceFiles, ...runnableFiles])]
    }

    const setupLocalSigningAndHooks = async (): Promise<boolean> => {
      let githubSshSigningKeys = (await client.listUserSshSigningKeys?.()) ?? []
      if (githubSshSigningKeys.length === 0 && client.registerUserSshSigningKey) {
        const localKey = findLocalSshPublicKeyCandidate(options.sshDir)
        if (localKey) {
          let allowKeyRegistration = true
          if (options.isInteractiveTty && !options.yes) {
            const answer = await prompter.askChoice({
              label: `Register local SSH public key (${basename(localKey.pubPath)}) on GitHub for Verified commit signing`,
              choices: ['yes', 'no'] as const,
              defaultValue: 'yes'
            })
            allowKeyRegistration = answer === 'yes'
          }
          if (allowKeyRegistration) {
            const registered = await client
              .registerUserSshSigningKey(`Eggy CLI (${identity.login})`, localKey.publicKey)
              .catch(() => false)
            if (registered) {
              githubSshSigningKeys = [localKey.publicKey]
            }
          }
        }
      }
      const { signingConfigured: configured } = configureLocalGitSecurity({
        localPath,
        identity,
        devBranch,
        githubSshSigningKeys,
        sshDir: options.sshDir,
        exec: options.exec,
        env
      })
      return configured
    }

    const bindLocalEggyBranchConfig = (
      branchName: string,
      issueNumber: number,
      gitConfigEnv: NodeJS.ProcessEnv
    ): void => {
      try {
        effectiveExec('git', ['config', `branch.${branchName}.eggyTitle`, 'feat: init feat'], {
          cwd: localPath,
          env: gitConfigEnv
        })
        effectiveExec(
          'git',
          ['config', `branch.${branchName}.eggyIssue`, String(issueNumber)],
          { cwd: localPath, env: gitConfigEnv }
        )
        effectiveExec('git', ['config', `branch.${branchName}.eggyBase`, devBranch], {
          cwd: localPath,
          env: gitConfigEnv
        })
      } catch {
        // Non-fatal on stubbed unit-test exec runners
      }
    }

    let issue: CreatedIssue
    let featureBranch: string
    let signingConfigured = false
    let scaffoldingFiles: string[] = []
    let deploymentProvisioning: CreateDeploymentProvisioningSummary = {
      provider: selectedDeploymentMethod,
      executed: false,
      mode: 'skipped',
      deploymentUrl: null,
      dashboardUrl: null,
      writtenFiles: [],
      syncedGitHubSecrets: [],
      tokenSetupUrl: null
    }
    let slackProvisioning: CreateSlackProvisioningSummary = {
      executed: false,
      mode: 'skipped',
      channelCount: 0,
      writtenFiles: [],
      mountedRouteFiles: [],
      registeredWebhooks: []
    }

    const isMockedGitHubWithoutDeployFetch =
      Boolean(
        env.GITHUB_API_URL && !/^https:\/\/api\.github\.com\/?$/i.test(env.GITHUB_API_URL.trim())
      ) && !options.fetchImpl

    const executeOptionalSlackWorkflow = async (): Promise<void> => {
      // Strictly opt-in: NEVER auto-run 'eggy slack' during 'eggy create' unless explicitly requested (--slack or --messaging-provider slack / preset chatops=slack)
      const shouldRunSlack = Boolean(options.slack) || resolvedStack.messaging === 'slack'
      if (!shouldRunSlack) {
        return
      }
      const fullRepoSlug = `${canonicalOwner}/${repoName}`
      log(`Running opt-in 'eggy slack' workflow for '${fullRepoSlug}'...`)
      const appDomain =
        resolvedDomains?.production ??
        (deploymentProvisioning.deploymentUrl
          ? (() => {
              let clean = deploymentProvisioning.deploymentUrl.replace(/^https?:\/\//, '')
              while (clean.endsWith('/')) clean = clean.slice(0, -1)
              return clean
            })()
          : undefined)
      const slackRes = await runSlackWorkflow({
        cwd: localPath,
        repo: fullRepoSlug,
        mainBranch,
        appDomain,
        prefix: options.slackPrefix,
        preset: options.slackPreset,
        onConflict: options.slackOnConflict,
        scaffoldOnly: isMockedGitHubWithoutDeployFetch,
        noBrowser: Boolean(options.yes),
        yes: Boolean(options.yes),
        isInteractiveTty: options.isInteractiveTty,
        prompter,
        env,
        exec: options.exec,
        fetchImpl: options.fetchImpl,
        log
      })
      warnings.push(...slackRes.warnings)
      scaffoldingFiles = [...new Set([...scaffoldingFiles, ...slackRes.writtenFiles])]
      slackProvisioning = {
        executed: true,
        mode: slackRes.mode === 'provisioned' ? 'provisioned' : 'scaffold-only',
        channelCount: slackRes.channelCount,
        writtenFiles: slackRes.writtenFiles,
        mountedRouteFiles: slackRes.mountedRouteFiles,
        registeredWebhooks: slackRes.registeredWebhooks
      }
    }

    const executeSelectedDeploymentWorkflow = async (): Promise<void> => {
      if (!isDeployableProject || selectedDeploymentMethod === 'none') {
        return
      }
      const fullRepoSlug = `${canonicalOwner}/${repoName}`
      if (selectedDeploymentMethod === 'vercel' || selectedDeploymentMethod === 'mau') {
        log(
          `Running 'eggy vercel' automatically for '${fullRepoSlug}' (${selectedDeploymentMethod === 'mau' ? 'Vercel + NestJS Mau' : 'Vercel Serverless'})...`
        )
        const rawDbProv = resolvedBackend?.databaseProvider
        const vercelDbProvider =
          rawDbProv === 'neon' || rawDbProv === 'mongodb-atlas' || rawDbProv === 'none'
            ? rawDbProv
            : 'supabase'
        const parsedTimeout =
          options.timeoutMs !== undefined && Number.isFinite(Number(options.timeoutMs))
            ? Number(options.timeoutMs)
            : undefined

        const vercelRes = await runVercelWorkflow({
          cwd: localPath,
          repo: fullRepoSlug,
          mainBranch,
          projectName: repoName,
          dbProvider: vercelDbProvider,
          userDomain: resolvedDomains?.production,
          nestjsDevtools: resolvedBackend?.nestjsDevtools ?? true,
          nestjsObserve: resolvedBackend?.nestjsObserve ?? true,
          nestjsMau:
            selectedDeploymentMethod === 'mau' || Boolean(resolvedBackend?.nestjsMau),
          dedupeBuilds: Boolean(options.vercelDedupeBuilds),
          scaffoldOnly: isMockedGitHubWithoutDeployFetch,
          fallbackToScaffoldWhenNoToken: true,
          openBrowser: false,
          yes: Boolean(options.yes),
          timeoutMs: parsedTimeout,
          env,
          exec: options.exec,
          prompter,
          fetchFn: options.fetchImpl,
          log
        })
        warnings.push(...vercelRes.warnings)
        scaffoldingFiles = [...new Set([...scaffoldingFiles, ...vercelRes.writtenFiles])]
        deploymentProvisioning = {
          provider: selectedDeploymentMethod,
          executed: true,
          mode: vercelRes.mode === 'provisioned' ? 'provisioned' : 'scaffold-only',
          deploymentUrl: vercelRes.domains.deploymentUrl,
          devDeploymentUrl:
            mergedDomainConfig.enableDev === false
              ? null
              : !mergedDomainConfig.rootDomain &&
                  mergedDomainConfig.devSubdomain !== 'dev' &&
                  resolvedDomainSubdomains?.dev
                ? resolvedDomainSubdomains.dev
                : `https://${vercelRes.domains.devDomain}`,
          stagingUrl:
            mergedDomainConfig.enableStaging === false
              ? null
              : !mergedDomainConfig.rootDomain &&
                  mergedDomainConfig.stagingSubdomain !== 'stg' &&
                  resolvedDomainSubdomains?.stg
                ? resolvedDomainSubdomains.stg
                : `https://${vercelRes.domains.stgDomain}`,
          hotfixUrl:
            mergedDomainConfig.enableHotfix === false
              ? null
              : !mergedDomainConfig.rootDomain &&
                  mergedDomainConfig.hotfixSubdomain !== 'hot' &&
                  resolvedDomainSubdomains?.hotfix
                ? resolvedDomainSubdomains.hotfix
                : `https://${vercelRes.domains.hotDomain}`,
          zeroDomainFallback: vercelRes.domains.zeroDomainFallback,
          dashboardUrl: vercelRes.domains.vercelDashboardUrl,
          writtenFiles: vercelRes.writtenFiles,
          syncedGitHubSecrets: vercelRes.thirdPartyReadiness.syncedGitHubSecrets,
          tokenSetupUrl: vercelRes.tokenSetupUrl ?? null
        }
        return
      }

      if (selectedDeploymentMethod === 'coolify') {
        log(`Running 'eggy coolify' automatically for '${fullRepoSlug}' (Coolify v4 Self-Hosted)...`)
        const hasExplicitCoolifyTarget = Boolean(
          options.coolifyHost?.trim() ||
            (env.COOLIFY_SSH_HOST || '').trim() ||
            options.coolifyProvisionVm
        )
        let shouldProvisionCoolifyNow = hasExplicitCoolifyTarget
        let shouldProvisionCoolifyVm = Boolean(options.coolifyProvisionVm)

        if (!hasExplicitCoolifyTarget && !options.yes && options.isInteractiveTty) {
          const coolifySetupAction = await prompter.askChoice({
            label: 'Coolify v4 self-hosted existing VPS setup',
            choices: [
              'connect-ssh-now',
              'scaffold-only-for-now'
            ] as const,
            defaultValue: 'connect-ssh-now',
            descriptions: {
              'connect-ssh-now':
                'Bootstrap your existing Linux VPS now with Zero-Trust Tailscale Mesh & Coolify v4',
              'scaffold-only-for-now':
                'Generate hardened Dockerfile, Compose & CI workflow now; run `eggy coolify` once your VPS is ready'
            }
          })
          shouldProvisionCoolifyNow = coolifySetupAction === 'connect-ssh-now'
        }

        const coolifyRes = await runCoolifyWorkflow({
          cwd: localPath,
          homeDirectory: options.homeDirectory,
          sshDir: options.sshDir,
          env,
          exec: options.exec,
          fetchImpl: options.fetchImpl,
          openBrowserImpl: options.openBrowserImpl,
          prompter,
          isInteractiveTty: options.isInteractiveTty,
          yes: Boolean(options.yes) || !shouldProvisionCoolifyNow,
          scaffoldOnly: !shouldProvisionCoolifyNow,
          noBrowser: true,
          cloudProvider: options.coolifyProvider,
          region: options.coolifyRegion,
          networkSecurity: options.coolifyNetworkSecurity,
          ingress: options.coolifyIngress,
          provisionVm: shouldProvisionCoolifyVm,
          host: options.coolifyHost,
          user: options.coolifyUser,
          port: options.coolifyPort,
          sshKeyPath: options.coolifySshKeyPath,
          generateSshKey: options.coolifyGenerateSshKey,
          userDomain: resolvedDomains?.production,
          repo: fullRepoSlug,
          mainBranch,
          log
        })
        warnings.push(...coolifyRes.warnings)
        if (!shouldProvisionCoolifyNow) {
          warnings.push(
            "Coolify v4 hardened Dockerfile, Compose & GitHub Actions workflow scaffolded locally. Run 'eggy coolify --host <ip|fqdn>' (or 'eggy coolify --provision-vm') anytime to bootstrap your Linux VPS over Ed25519 SSH."
          )
        }
        scaffoldingFiles = [...new Set([...scaffoldingFiles, ...coolifyRes.writtenFiles])]
        deploymentProvisioning = {
          provider: 'coolify',
          executed: true,
          mode: coolifyRes.mode === 'provisioned' ? 'provisioned' : 'scaffold-only',
          deploymentUrl: coolifyRes.domains.appOrigin,
          devDeploymentUrl:
            mergedDomainConfig.enableDev === false
              ? null
              : coolifyRes.domains.devDomain
                ? `https://${coolifyRes.domains.devDomain}`
                : null,
          stagingUrl:
            mergedDomainConfig.enableStaging === false
              ? null
              : coolifyRes.domains.stgDomain
                ? `https://${coolifyRes.domains.stgDomain}`
                : null,
          hotfixUrl:
            mergedDomainConfig.enableHotfix === false
              ? null
              : coolifyRes.domains.hotDomain
                ? `https://${coolifyRes.domains.hotDomain}`
                : null,
          zeroDomainFallback: !coolifyRes.domains.userDomain,
          dashboardUrl: coolifyRes.domains.coolifyUrl,
          writtenFiles: coolifyRes.writtenFiles,
          syncedGitHubSecrets: coolifyRes.syncedGithubSecrets,
          tokenSetupUrl: null
        }
      }
    }

    try {
    if (supportsGovernedInitPr) {
      // 1. Issue #1: "chore: init commit" (audit record for the signed initial README commit on `<mainBranch>`)
      currentStage = "creating Issue #1 'chore: init commit'"
      log(`Creating audit Issue 'chore: init commit' (pointing to '${mainBranch}', assignee: @${automatedAssignee})...`)
      initCommitIssue = await client.createIssue!(
        canonicalOwner,
        repoName,
        commitTitle,
        `Initial GitHub-signed commit (\`${initialCommit.commitSha.slice(0, 7)}\`) on \`${mainBranch}\` with \`README.md\`.`
      )
      await client
        .request(`${repoPath}/issues/${initCommitIssue.number}`, {
          method: 'PATCH',
          body: {
            assignees: [automatedAssignee],
            labels: ['eggy:automated'],
            state: 'closed',
            state_reason: 'completed'
          }
        })
        .catch(() => undefined)
      completedStages.push(`issue-init-commit-#${initCommitIssue.number}`)

      // 2. Issue #2: "feat: init scaff" + linked branch `feat/init-scaff` from `<devBranch>`
      currentStage = "creating Issue #2 'feat: init scaff'"
      log(`Creating Issue 'feat: init scaff' and linked branch 'feat/init-scaff' from '${devBranch}'...`)
      initProjectIssue = await client.createIssue!(
        canonicalOwner,
        repoName,
        'feat: init scaff',
        [
          '## Summary',
          '',
          `Bootstrap runnable **${projectType}** project architecture, governance workflows, security hooks, and automated test suites.`,
          '',
          '## Acceptance Criteria',
          '',
          '- [x] Pass all local unit/UI tests and security/architecture verifiers before commit',
          `- [x] Pass GitHub Actions CI, Codecov, and CodeRabbit review before Squash & Merge into \`${devBranch}\``
        ].join('\n')
      )
      await client
        .request(`${repoPath}/issues/${initProjectIssue.number}/assignees`, {
          method: 'POST',
          body: { assignees: [automatedAssignee] }
        })
        .catch(() => undefined)

      const devShaBeforeInit = await client.getBranchSha!(canonicalOwner, repoName, devBranch)
      const initProjectBranch = await client.createLinkedBranch!({
        owner: canonicalOwner,
        repo: repoName,
        repositoryNodeId: repo.node_id,
        issueNodeId: initProjectIssue.nodeId,
        baseSha: devShaBeforeInit,
        branchName: 'feat/init-scaff'
      })
      completedStages.push(`linked-${initProjectBranch}`)

      // 3. Clone / initialize local workspace on `feat/init-scaff`
      currentStage = `initializing local Git workspace at '${localPath}'`
      log(`Cloning repository locally at '${localPath}' and checking out '${initProjectBranch}'...`)
      ensureLocalDirectoryExists(localPath)
      initLocalGitRepository({
        localPath,
        mainBranch,
        hashAlgorithm,
        exec: options.exec,
        env
      })
      addOriginRemote({
        localPath,
        remoteUrl,
        exec: options.exec,
        env
      })
      fetchPruneAndCheckoutFeature({
        localPath,
        remoteUrl,
        mainBranch,
        devBranch,
        featureBranch: initProjectBranch,
        token: auth.token,
        hostname: auth.hostname,
        exec: options.exec,
        env
      })
      signingConfigured = await setupLocalSigningAndHooks()

      // 4. Generate runnable project + governance scaffolding, run selected deployment workflow ('eggy vercel' / 'eggy coolify'), then run local unit tests & security verifiers BEFORE committing!
      currentStage = 'generating runnable project, deployment provisioning, & running local unit/security checks'
      log(`Generating runnable '${projectType}' application & governance scaffolding on '${initProjectBranch}'...`)
      scaffoldingFiles = writeAllProjectScaffolds()
      await executeSelectedDeploymentWorkflow()
      await executeOptionalSlackWorkflow()
      localTestsVerified = runLocalProjectVerificationSuite(localPath, log)
      completedStages.push('local-precommit-tests-passed')

      // Strip GH_TOKEN / GITHUB_TOKEN from all local Git & package-manager processes (including `.githooks/*`);
      // pass credentials ONLY to network Git transports (`fetch`, `push`, `pull`)!
      const gitLocalEnv: NodeJS.ProcessEnv = { ...env, GIT_TERMINAL_PROMPT: '0' }
      delete gitLocalEnv.GH_TOKEN
      delete gitLocalEnv.GITHUB_TOKEN

      if (projectType === 'desktop' && !options.exec) {
        try {
          effectiveExec('cargo', ['--version'], { env: gitLocalEnv, timeoutMs: 3_000 })
        } catch {
          warnings.push(
            "Rust toolchain ('cargo' / 'rustc') was not detected locally yet. Install Rust from https://rustup.rs before running 'pnpm --filter desktop dev', or run 'pnpm --filter desktop preview:web' immediately without Rust."
          )
        }
      }

      if (shouldGenerateRunnableApp && !options.skipInstall && !options.exec && isRealGitHubCom) {
        try {
          log('Installing workspace dependencies with pnpm (generating deterministic pnpm-lock.yaml)...')
          effectiveExec('pnpm', ['install', '--prefer-offline'], {
            cwd: localPath,
            env: gitLocalEnv,
            timeoutMs: 120_000
          })
          if (existsSync(join(localPath, 'pnpm-lock.yaml'))) {
            scaffoldingFiles = [...new Set([...scaffoldingFiles, 'pnpm-lock.yaml'])]
          }
        } catch {
          warnings.push(
            "Skipped automatic 'pnpm install' during creation; run 'pnpm install' locally before starting the dev server."
          )
        }
      }

      // 5. Ensure up-to-date with `origin/<devBranch>`, commit `"feat: init scaff"`, and push `feat/init-scaff`
      currentStage = "committing and pushing 'feat: init scaff'"
      const safeRemote = validateGitRemoteUrl(remoteUrl)
      const credArgs = /^https?:\/\//i.test(safeRemote)
        ? ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential']
        : []
      const gitNetEnv: NodeJS.ProcessEnv = {
        ...gitLocalEnv,
        GH_TOKEN: auth.token,
        GH_HOST: auth.hostname || 'github.com',
        GIT_TERMINAL_PROMPT: '0'
      }
      effectiveExec('git', [...credArgs, 'fetch', 'origin', devBranch], {
        cwd: localPath,
        env: gitNetEnv
      })
      effectiveExec('git', ['add', '-A'], { cwd: localPath, env: gitLocalEnv })
      effectiveExec('git', ['commit', '-m', 'feat: init scaff'], {
        cwd: localPath,
        env: gitLocalEnv
      })
      const initHeadSha = effectiveExec('git', ['rev-parse', 'HEAD'], {
        cwd: localPath,
        env: gitLocalEnv
      }).trim()
      log(`Pushing '${initProjectBranch}' (${initHeadSha.slice(0, 7)}) to remote...`)
      effectiveExec(
        'git',
        [...credArgs, 'push', '-u', 'origin', `${initProjectBranch}:${initProjectBranch}`],
        { cwd: localPath, env: gitNetEnv }
      )
      completedStages.push('pushed-init-project')

      // 6. Open Draft PR `feat/init-scaff -> <devBranch>` with standardized description
      currentStage = "opening Draft Pull Request 'feat: init scaff'"
      const initPrBody = [
        `issues:\n- feat: init scaff (#${initProjectIssue.number})`,
        `commits:\n- feat: init scaff (${initHeadSha.slice(0, 7)})`
      ].join('\n\n')
      log(`Opening Draft Pull Request 'feat: init scaff' (${initProjectBranch} -> ${devBranch})...`)
      let createPrRes = await client.request<{
        number?: unknown
        node_id?: unknown
        html_url?: unknown
      }>(`${repoPath}/pulls`, {
        method: 'POST',
        body: {
          title: 'feat: init scaff',
          head: initProjectBranch,
          base: devBranch,
          body: initPrBody,
          draft: true
        }
      })
      if (
        !createPrRes.ok &&
        isGitHubDraftPrPlanRestrictionError(createPrRes.status, createPrRes.errorMessage)
      ) {
        const draftWarn =
          'GitHub Free blocks Draft Pull Requests on private organization repositories; opening non-Draft Pull Request under Eggy software CI/review gates.'
        if (!warnings.includes(draftWarn)) warnings.push(draftWarn)
        log(`⚠️  ${draftWarn}`)
        createPrRes = await client.request<{
          number?: unknown
          node_id?: unknown
          html_url?: unknown
        }>(`${repoPath}/pulls`, {
          method: 'POST',
          body: {
            title: 'feat: init scaff',
            head: initProjectBranch,
            base: devBranch,
            body: initPrBody,
            draft: false
          }
        })
      }
      if (!createPrRes.ok || typeof createPrRes.data?.number !== 'number') {
        throw new CliError(
          `Failed to open Draft Pull Request 'feat: init scaff' (${createPrRes.errorMessage}).`
        )
      }
      const prNumber = createPrRes.data.number
      const prNodeId = typeof createPrRes.data.node_id === 'string' ? createPrRes.data.node_id : ''
      const prHtmlUrl =
        typeof createPrRes.data.html_url === 'string'
          ? createPrRes.data.html_url
          : `${repo.html_url}/pull/${prNumber}`

      await client
        .request(`${repoPath}/issues/${prNumber}/assignees`, {
          method: 'POST',
          body: { assignees: [automatedAssignee] }
        })
        .catch(() => undefined)

      const actionsLiveUrl = `${repo.html_url}/actions`
      if (options.asyncMode) {
        log(
          `Async cloud handoff (--async): Draft Pull Request #${prNumber} (${prHtmlUrl}) delegated to background CI & Auto-Merge (${actionsLiveUrl}).`
        )
        initProjectPullRequest = {
          number: prNumber,
          htmlUrl: prHtmlUrl,
          merged: false,
          mergedSha: null
        }
        if (accountType === 'organization') {
          await ensureOrgRulesetsFinalized()
        }
        if (!eggyAppResult.installed && resolvedMerger.provider !== 'mergify') {
          warnings.push(
            `Pull Request #${prNumber} (${prHtmlUrl}) is open in Draft; install the Eggy GitHub App or run 'eggy push' on '${initProjectBranch}' to complete auto-merge into '${devBranch}'.`
          )
        }
        completedStages.push('queued-async-init-project')

        currentStage = "creating Issue #3 'feat: init feat'"
        log(
          `Creating Issue 'feat: init feat' (assignee: @${identity.login}) and branch 'feat/init-feat' ready for immediate coding...`
        )
        issue = await client.createIssue!(
          canonicalOwner,
          repoName,
          'feat: init feat',
          [
            '## Summary',
            '',
            `Build your first product feature on top of the verified **${repoName}** starter workspace.`,
            '',
            '## Acceptance Criteria',
            '',
            `- [ ] Implement your feature and run \`eggy push\` to Squash & Merge into \`${devBranch}\``
          ].join('\n')
        )
        await client
          .request(`${repoPath}/issues/${issue.number}/assignees`, {
            method: 'POST',
            body: { assignees: [identity.login] }
          })
          .catch(() => undefined)

        featureBranch = await client.createLinkedBranch!({
          owner: canonicalOwner,
          repo: repoName,
          repositoryNodeId: repo.node_id,
          issueNodeId: issue.nodeId,
          baseSha: initHeadSha,
          branchName: 'feat/init-feat'
        })
        completedStages.push('linked-feature-branch')
        warnings.push(
          `Async handoff: 'feat/init-feat' is branched ahead of Pull Request #${prNumber} ('feat/init-scaff'); wait for PR #${prNumber} to squash-merge into '${devBranch}' (or run 'eggy watch ${prNumber}') before running 'eggy push' on 'feat/init-feat'.`
        )

        if (gitopsMode === 'app') {
          const poolWarning = await provisionDependabotPoolDay0(client, {
            owner: canonicalOwner,
            repo: repoName,
            repositoryNodeId: repo.node_id,
            devBranch,
            baseSha: initHeadSha,
            assigneeLogin: identity?.login
          })
          if (poolWarning) {
            warnings.push(poolWarning)
          } else {
            completedStages.push('dependabot-pool')
          }
        }

        effectiveExec('git', [...credArgs, 'fetch', '--all', '--prune'], {
          cwd: localPath,
          env: gitNetEnv
        })
        effectiveExec(
          'git',
          ['checkout', '-B', featureBranch, '--track', `origin/${featureBranch}`],
          { cwd: localPath, env: gitLocalEnv }
        )
        bindLocalEggyBranchConfig(featureBranch, issue.number, gitLocalEnv)
        try {
          effectiveExec('git', ['branch', '-D', initProjectBranch], {
            cwd: localPath,
            env: gitLocalEnv
          })
          deletedLocalBranches.push(initProjectBranch)
        } catch {
          // Ignore if already absent
        }
        bootstrapLocalEnvFileWithSecret(localPath)
        completedStages.push('local-git-sync')
      } else {
        try {
        // 7. Wait for GitHub Actions CI & Codecov checks (informing user with live Actions link per `todo.txt` #20)
        log(
          `Waiting for GitHub Actions CI & security checks on PR #${prNumber} — watch live progress at: ${actionsLiveUrl}`
        )
        const maxColdStartEmptyPolls = pollIntervalMs >= 1_000 ? 8 : 3
        const expectedBootstrapContexts = initialStatusCheckSpecs.map((spec) =>
          spec.context.toLowerCase()
        )
        const waitChecks = async (
          includeCodeRabbit: boolean,
          targetSha: string = initHeadSha,
          prRefNumber: number = prNumber
        ): Promise<void> => {
          const start = Date.now()
          let emptyPolls = 0
          let crWaitPolls = 0
          let apiErrorPolls = 0
          while (true) {
            const checksRes = await client.request<{
              check_runs?: Array<{
                name?: unknown
                status?: unknown
                conclusion?: unknown
                app?: { slug?: unknown } | null
              }>
            }>(`${repoPath}/commits/${encodeURIComponent(targetSha)}/check-runs?per_page=100`)
            if (!checksRes.ok) {
              apiErrorPolls += 1
              if (!branchRulesetsApplied && (apiErrorPolls >= 3 || Date.now() - start >= waitTimeoutMs)) {
                throw new CliError(
                  `Failed to verify CI check-runs on unprotected repository Pull Request #${prRefNumber} (${checksRes.errorMessage || `HTTP ${checksRes.status}`}). Refusing to merge without verified passing CI checks.`
                )
              }
              if (Date.now() - start >= waitTimeoutMs) {
                throw new CliError(
                  `Timed out waiting for checks on Pull Request #${prRefNumber}. Inspect ${actionsLiveUrl} and run 'eggy push'.`
                )
              }
              await sleep(pollIntervalMs)
              continue
            }
            const runs = Array.isArray(checksRes.data?.check_runs) ? checksRes.data.check_runs : []
            let pending = 0
            let seenCr = false
            const failed: string[] = []
            const passedLowerNames = new Set<string>()
            for (const run of runs) {
              const name = typeof run.name === 'string' ? run.name : 'check'
              const slug = typeof run.app?.slug === 'string' ? run.app.slug.toLowerCase() : ''
              const isCr = slug === 'coderabbitai'
              if (isCr) seenCr = true
              if (isCr && !includeCodeRabbit) continue
              if (run.status !== 'completed') {
                pending += 1
              } else if (
                typeof run.conclusion === 'string' &&
                ['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure'].includes(
                  run.conclusion.toLowerCase()
                )
              ) {
                failed.push(`${name} (${run.conclusion})`)
              } else if (
                typeof run.conclusion === 'string' &&
                ['success', 'neutral', 'skipped'].includes(run.conclusion.toLowerCase())
              ) {
                passedLowerNames.add(name.toLowerCase())
              }
            }
            if (failed.length > 0) {
              throw new CliError(
                `CI/security checks failed on initial Pull Request #${prRefNumber} (${prHtmlUrl}): ${failed.join(', ')}. Fix locally or connect an AI coding agent, re-commit, and run 'eggy push'.`
              )
            }
            if (includeCodeRabbit && reviewerAppResult.installed) {
              const reviewsRes = await client.request<
                Array<{
                  state?: unknown
                  body?: unknown
                  user?: { login?: unknown; type?: unknown } | null
                }>
              >(`${repoPath}/pulls/${prRefNumber}/reviews?per_page=50`)
              const crReviews = Array.isArray(reviewsRes.data)
                ? reviewsRes.data.filter((rv) => isVerifiedCodeRabbitBotUser(rv?.user))
                : []
              const latestCrReview = crReviews.at(-1)
              if (
                latestCrReview &&
                String(latestCrReview.state || '').toUpperCase() === 'CHANGES_REQUESTED'
              ) {
                throw new CliError(
                  `CodeRabbit requested changes on initial Pull Request #${prRefNumber} (${prHtmlUrl}). Inspect the review findings and run 'eggy push'.`
                )
              }
              if (!seenCr && crReviews.length === 0 && crWaitPolls < (pollIntervalMs >= 1_000 ? 6 : 2)) {
                crWaitPolls += 1
                await sleep(pollIntervalMs)
                continue
              }
            }
            if (includeCodeRabbit && client.graphql) {
              const threadsGql = await client.graphql<{
                repository?: {
                  pullRequest?: {
                    reviewThreads?: {
                      nodes?: Array<{ isResolved?: boolean; isOutdated?: boolean } | null>
                    }
                  } | null
                } | null
              }>(
                `query($owner: String!, $name: String!, $number: Int!) {
                  repository(owner: $owner, name: $name) {
                    pullRequest(number: $number) {
                      reviewThreads(first: 100) {
                        nodes { isResolved isOutdated }
                      }
                    }
                  }
                }`,
                { owner: canonicalOwner, name: repoName, number: prRefNumber }
              )
              const unresolved = (
                threadsGql.data?.repository?.pullRequest?.reviewThreads?.nodes ?? []
              ).filter((t) => t && t.isResolved === false && t.isOutdated !== true)
              if (unresolved.length > 0) {
                throw new CliError(
                  `CodeRabbit reported ${unresolved.length} unresolved review thread(s) on initial Pull Request #${prRefNumber} (${prHtmlUrl}). Inspect and resolve them, then run 'eggy push'.`
                )
              }
            }
            const missingExpected = expectedBootstrapContexts.filter(
              (ctx) => !passedLowerNames.has(ctx)
            )
            if (runs.length > 0 && pending === 0) {
              if (branchRulesetsApplied || missingExpected.length === 0) {
                break
              }
              emptyPolls += 1
              if (emptyPolls >= maxColdStartEmptyPolls) {
                throw new CliError(
                  `Required CI check(s) [${missingExpected.join(', ')}] did not pass on unprotected repository Pull Request #${prRefNumber} (${prHtmlUrl}). Refusing to merge without verified passing CI checks.`
                )
              }
            } else if (runs.length === 0) {
              emptyPolls += 1
              if (emptyPolls >= maxColdStartEmptyPolls) {
                if (!branchRulesetsApplied) {
                  throw new CliError(
                    `No CI check-runs registered for unprotected repository Pull Request #${prRefNumber} (${prHtmlUrl}). Refusing to merge without verified passing CI checks (${expectedBootstrapContexts.join(', ')}).`
                  )
                }
                break
              }
            }
            if (Date.now() - start >= waitTimeoutMs) {
              throw new CliError(
                `Timed out waiting for checks on Pull Request #${prRefNumber}. Inspect ${actionsLiveUrl} and run 'eggy push'.`
              )
            }
            await sleep(pollIntervalMs)
          }
        }

        await waitChecks(false)

        // 8. Promote Draft PR -> Ready for Review & wait for CodeRabbit review
        log(`CI checks passed! Promoting Pull Request #${prNumber} to Ready for Review...`)
        let markedReady = false
        if (prNodeId && client.graphql) {
          const readyGql = await client.graphql<{
            markPullRequestReadyForReview?: { pullRequest?: { isDraft?: boolean } }
          }>(
            `mutation($pullRequestId: ID!) {
              markPullRequestReadyForReview(input: { pullRequestId: $pullRequestId }) {
                pullRequest { isDraft }
              }
            }`,
            { pullRequestId: prNodeId }
          )
          markedReady =
            readyGql.ok && readyGql.data?.markPullRequestReadyForReview?.pullRequest?.isDraft === false
        }
        if (!markedReady) {
          await client.request(`${repoPath}/pulls/${prNumber}`, {
            method: 'PATCH',
            body: { draft: false }
          })
        }

        if (resolvedReviewer.provider === 'coderabbit') {
          log(`Waiting for CodeRabbit AI review on Pull Request #${prNumber} (${prHtmlUrl})...`)
          await client
            .request(`${repoPath}/issues/${prNumber}/comments`, {
              method: 'POST',
              body: { body: `@coderabbitai review\n<!-- eggy-init-review:${initHeadSha} -->` }
            })
            .catch(() => undefined)
          await waitChecks(true)
        }

        // 9. Squash & Merge PR into `<devBranch>` with exact commit title `"feat: init scaff (#PR)"`
        currentStage = "squash-merging 'feat: init scaff' into dev"
        log(`Squash-merging Pull Request #${prNumber} into '${devBranch}' as 'feat: init scaff (#${prNumber})'...`)
        const mergeRes = await client.request<{ merged?: unknown; sha?: unknown }>(
          `${repoPath}/pulls/${prNumber}/merge`,
          {
            method: 'PUT',
            body: {
              commit_title: `feat: init scaff (#${prNumber})`,
              commit_message: initPrBody,
              sha: initHeadSha,
              merge_method: 'squash'
            }
          }
        )
        let mergedInitSha: string | null =
          mergeRes.ok && mergeRes.data?.merged && typeof mergeRes.data.sha === 'string'
            ? mergeRes.data.sha
            : null
        if (!mergeRes.ok || !mergeRes.data?.merged) {
          // Race recovery: check if Eggy GitHub App auto-merge webhook already merged PR #prNumber
          const prCheck = await client.request<{ merged?: unknown; merge_commit_sha?: unknown }>(
            `${repoPath}/pulls/${prNumber}`
          )
          if (prCheck.ok && prCheck.data?.merged === true) {
            mergedInitSha =
              typeof prCheck.data.merge_commit_sha === 'string'
                ? prCheck.data.merge_commit_sha
                : null
          } else {
            throw new CliError(
              `Failed to squash-merge Pull Request #${prNumber} into '${devBranch}' (${mergeRes.errorMessage}).`
            )
          }
        }
        initProjectPullRequest = {
          number: prNumber,
          htmlUrl: prHtmlUrl,
          merged: true,
          mergedSha: mergedInitSha
        }

        await client
          .request(`${repoPath}/issues/${initProjectIssue.number}`, {
            method: 'PATCH',
            body: { state: 'closed', state_reason: 'completed' }
          })
          .catch(() => undefined)
        await client
          .request(
            `${repoPath}/git/refs/heads/${encodeURIComponent(initProjectBranch).replace(/%2F/gi, '/')}`,
            {
              method: 'DELETE'
            }
          )
          .catch(() => undefined)
        try {
          effectiveExec('git', [...credArgs, 'push', 'origin', '--delete', initProjectBranch], {
            cwd: localPath,
            env: gitNetEnv
          })
        } catch {
          // Ignore when REST DELETE already removed the remote ref
        }
        completedStages.push('merged-init-project')

        // 9b. Option B Automated Baseline Release `v0.0.1`: create governed Issue `release: v0.0.1`,
        // promote `dev -> release/v0.0.1 -> main` (merge commit), close Issue `release: v0.0.1`,
        // publish `v0.0.1` (+ floating `v0.0`, `v0`) tag & GitHub Release, delete ephemeral `release/v0.0.1`,
        // and sync `dev` to `main` so both Production (`main`) and Development (`dev`) auto-deploy live on Day-0!
        currentStage = "promoting initial baseline release 'v0.0.1' to main"
        const releaseStem =
          extractVersionedBranchStemInput(releaseBranch, 'release-branch') ?? 'release'
        const initReleaseBranch = `${releaseStem}/v0.0.1`
        const encInitRelBranch = encodeURIComponent(initReleaseBranch).replace(/%2F/gi, '/')
        const devShaAfterScaffolding =
          mergedInitSha || (await client.getBranchSha!(canonicalOwner, repoName, devBranch))
        log(
          `Creating Issue 'release: v0.0.1' & promoting initial baseline '${initReleaseBranch}' -> '${mainBranch}' so both Production & Dev deploy live (pre-v1.0.0 SEO noindex shield active)...`
        )
        const initRelIssue = client.createIssue
          ? await client
              .createIssue(
                canonicalOwner,
                repoName,
                'release: v0.0.1',
                [
                  '## Baseline Scaffolding Release `v0.0.1`',
                  '',
                  `- Promotes initial verified **${projectType}** baseline simultaneously to \`${mainBranch}\` (Production) and \`${devBranch}\` (Development).`,
                  '- Keeps Staging (`stg`) and Hotfix (`hot`) strictly ephemeral/on-demand (skips Day-0 `stg` build).',
                  '- Enforces pre-`v1.0.0` Search Engine `noindex, nofollow` shield until `v1.0.0` public launch.'
                ].join('\n')
              )
              .catch(() => null)
          : null
        if (initRelIssue) {
          await client
            .request(`${repoPath}/issues/${initRelIssue.number}/assignees`, {
              method: 'POST',
              body: { assignees: [automatedAssignee] }
            })
            .catch(() => undefined)
        }

        let relBranchReady = false
        if (initRelIssue?.nodeId && client.createLinkedBranch) {
          const linkedRelBr = await client
            .createLinkedBranch({
              owner: canonicalOwner,
              repo: repoName,
              repositoryNodeId: repo.node_id,
              issueNodeId: initRelIssue.nodeId,
              baseSha: devShaAfterScaffolding,
              branchName: initReleaseBranch
            })
            .catch(() => '')
          relBranchReady = linkedRelBr === initReleaseBranch
        }
        if (!relBranchReady) {
          const createRelBranchRes = await client
            .request(`${repoPath}/git/refs`, {
              method: 'POST',
              body: {
                ref: `refs/heads/${initReleaseBranch}`,
                sha: devShaAfterScaffolding
              }
            })
            .catch(() => null)
          relBranchReady = Boolean(
            createRelBranchRes && (createRelBranchRes.ok || createRelBranchRes.status === 422)
          )
        }
        if (relBranchReady) {
          const relPrBodyLines = [
            ...(initRelIssue
              ? [
                  `issues:\n- release: v0.0.1 (#${initRelIssue.number})`,
                  `commits:\n- feat: init scaff (#${prNumber}) (${devShaAfterScaffolding.slice(0, 7)})`,
                  ''
                ]
              : []),
            '## Baseline Scaffolding Release `v0.0.1`',
            '',
            `- Promotes initial verified **${projectType}** baseline simultaneously to \`${mainBranch}\` (Production) and \`${devBranch}\` (Development).`,
            '- Keeps Staging (`stg`) and Hotfix (`hot`) strictly ephemeral/on-demand (skips Day-0 `stg` build).',
            '- Enforces pre-`v1.0.0` Search Engine `noindex, nofollow` shield until `v1.0.0` public launch.',
            ...(initRelIssue ? ['', `Closes #${initRelIssue.number}`] : [])
          ]
          const relPrRes = await client
            .request<{ number?: unknown; node_id?: unknown }>(`${repoPath}/pulls`, {
              method: 'POST',
              body: {
                title: 'release: v0.0.1',
                head: initReleaseBranch,
                base: mainBranch,
                draft: false,
                body: relPrBodyLines.join('\n')
              }
            })
            .catch(() => null)
          const relPrNum =
            relPrRes?.ok && typeof relPrRes.data?.number === 'number'
              ? relPrRes.data.number
              : null
          if (relPrNum !== null) {
            await waitChecks(false, devShaAfterScaffolding, relPrNum)
            const relMergeRes = await client
              .request<{ merged?: unknown; sha?: unknown }>(
                `${repoPath}/pulls/${relPrNum}/merge`,
                {
                  method: 'PUT',
                  body: {
                    commit_title: `release: v0.0.1 (#${relPrNum})`,
                    commit_message: initRelIssue
                      ? `Initial baseline v0.0.1 scaffolding release (pre-v1.0.0 SEO stealth shield active).\n\nCloses #${initRelIssue.number}`
                      : 'Initial baseline v0.0.1 scaffolding release (pre-v1.0.0 SEO stealth shield active).',
                    sha: devShaAfterScaffolding,
                    merge_method: 'merge'
                  }
                }
              )
              .catch(() => null)
            if (relMergeRes?.ok && relMergeRes.data?.merged) {
              if (initRelIssue) {
                await client
                  .request(`${repoPath}/issues/${initRelIssue.number}`, {
                    method: 'PATCH',
                    body: { state: 'closed', state_reason: 'completed' }
                  })
                  .catch(() => undefined)
              }
              const mainRelSha =
                typeof relMergeRes.data.sha === 'string' && relMergeRes.data.sha.trim()
                  ? relMergeRes.data.sha.trim()
                  : devShaAfterScaffolding
              // Fast-forward sync `dev` to `main` so both share 100% identical ancestor commit hashes
              await client
                .updateRemoteBranch?.(canonicalOwner, repoName, devBranch, mainRelSha, false)
                .catch(() => undefined)
              // Immediately delete ephemeral `release/v0.0.1` so `stg` stays clean & on-demand
              await client
                .request(`${repoPath}/git/refs/heads/${encInitRelBranch}`, {
                  method: 'DELETE'
                })
                .catch(() => undefined)
              const shouldWaitForCloudSignedTags = isRealGitHubCom && !options.exec
              let cloudTagReady = false
              if (shouldWaitForCloudSignedTags) {
                for (let attempt = 0; attempt < 6; attempt += 1) {
                  const tagCheck = await client
                    .request<{ object?: { type?: unknown } }>(`${repoPath}/git/ref/tags/v0.0.1`)
                    .catch(() => null)
                  if (tagCheck?.ok) {
                    cloudTagReady = true
                    break
                  }
                  await new Promise((r) => setTimeout(r, 1000))
                }
              }
              if (!cloudTagReady) {
                for (const tagToCreate of syncFloatingTags
                  ? ['v0.0.1', 'v0.0', 'v0']
                  : ['v0.0.1']) {
                  await client
                    .request(`${repoPath}/git/refs`, {
                      method: 'POST',
                      body: {
                        ref: `refs/tags/${tagToCreate}`,
                        sha: mainRelSha
                      }
                    })
                    .catch(() => undefined)
                }
              }
              await client
                .request(`${repoPath}/releases`, {
                  method: 'POST',
                  body: {
                    tag_name: 'v0.0.1',
                    target_commitish: mainRelSha,
                    name: 'v0.0.1',
                    body: `Initial baseline \`v0.0.1\` scaffolding release for **${canonicalOwner}/${repoName}** (pre-\`v1.0.0\` SEO \`noindex\` shield active until \`v1.0.0\`).`,
                    draft: false,
                    prerelease: false
                  }
                })
                .catch(() => undefined)
              completedStages.push('published-baseline-v0.0.1')

              // 9b. For public npmjs.com packages on real github.com, automatically configure 1-time tokenless OIDC Trusted Publishing
              // so future releases publish 100% hands-free forever with zero manual browser `/access` visits!
              const npmRegistryTarget = resolvedDistribution?.npm?.registryTarget ?? 'npmjs-and-github'
              const publishesToNpmjs =
                (projectType === 'npm-library' ||
                  projectType === 'cli' ||
                  Boolean(mergedCustomLayers.publishPackage)) &&
                npmRegistryTarget !== 'github-packages'
              if (publishesToNpmjs && visibility === 'public' && isRealGitHubCom && !options.exec) {
                try {
                  const npmTrustRes = await runNpmTrustWorkflow({
                    cwd: localPath,
                    repo: `${canonicalOwner}/${repoName}`,
                    isInteractiveTty: Boolean(
                      !options.yes &&
                        (options.isInteractiveTty ?? (process.stdin.isTTY && process.stdout.isTTY))
                    ),
                    env,
                    log
                  })
                  if (
                    npmTrustRes.status === 'configured' ||
                    npmTrustRes.status === 'upgraded' ||
                    npmTrustRes.status === 'already-trusted'
                  ) {
                    completedStages.push('npm-oidc-trusted-publisher')
                  }
                } catch {
                  warnings.push(
                    "Run 'eggy npm trust' once inside this repo to link 100% hands-free npmjs.com OIDC publishing forever (no manual browser /access setup needed)."
                  )
                }
              }
            }
          }
        }

        } finally {
          // If Organization ruleset temporarily used 0 approvals for Day-0 bootstrap, ALWAYS restore strict 1-approval governance even on mid-flight error!
          if (accountType === 'organization') {
            await ensureOrgRulesetsFinalized()
          }
        }

        // 10. Create Issue #3 `"feat: init feat"` (assignee = user) + remote branch `feat/init-feat` from updated `<devBranch>`
        currentStage = "creating Issue #3 'feat: init feat'"
        log(
          `Creating Issue 'feat: init feat' (assignee: @${identity.login}) and branch 'feat/init-feat' from '${devBranch}'...`
        )
        issue = await client.createIssue!(
          canonicalOwner,
          repoName,
          'feat: init feat',
          [
            '## Summary',
            '',
            `Build your first product feature on top of the verified **${repoName}** starter workspace.`,
            '',
            '## Acceptance Criteria',
            '',
            `- [ ] Implement your feature and run \`eggy push\` to Squash & Merge into \`${devBranch}\``
          ].join('\n')
        )
        await client
          .request(`${repoPath}/issues/${issue.number}/assignees`, {
            method: 'POST',
            body: { assignees: [identity.login] }
          })
          .catch(() => undefined)

        const updatedDevSha = await client.getBranchSha!(canonicalOwner, repoName, devBranch)
        featureBranch = await client.createLinkedBranch!({
          owner: canonicalOwner,
          repo: repoName,
          repositoryNodeId: repo.node_id,
          issueNodeId: issue.nodeId,
          baseSha: updatedDevSha,
          branchName: 'feat/init-feat'
        })
        completedStages.push('linked-feature-branch')

        if (gitopsMode === 'app') {
          const poolWarning = await provisionDependabotPoolDay0(client, {
            owner: canonicalOwner,
            repo: repoName,
            repositoryNodeId: repo.node_id,
            devBranch,
            baseSha: updatedDevSha,
            assigneeLogin: identity?.login
          })
          if (poolWarning) {
            warnings.push(poolWarning)
          } else {
            completedStages.push('dependabot-pool')
          }
        }

        // 11. In-process temporary sync (`ide.txt` lines 29–34): stash any dirty files, sync `dev`, prune merged local `feat/init-scaff`, checkout `feat/init-feat`, restore stash, bootstrap 0o600 `.env`, re-verify tests, 0 background daemon!
        currentStage = 'syncing local dev, pruning merged branches, and checking out feat/init-feat'
        const dirtyStatus = effectiveExec('git', ['status', '--porcelain'], {
          cwd: localPath,
          env: gitLocalEnv
        }).trim()
        let autoStashed = false
        let autoStashOid = ''
        if (dirtyStatus) {
          const pushed = pushManagedEggyStash({
            repoRoot: localPath,
            message: 'eggy-create-auto-stash',
            exec: effectiveExec,
            env: gitLocalEnv
          })
          autoStashed = pushed.created
          autoStashOid = pushed.oid
        }

        effectiveExec('git', [...credArgs, 'fetch', '--all', '--prune'], {
          cwd: localPath,
          env: gitNetEnv
        })
        effectiveExec('git', ['checkout', '-B', mainBranch, '--track', `origin/${mainBranch}`], {
          cwd: localPath,
          env: gitLocalEnv
        })
        effectiveExec('git', ['checkout', '-B', devBranch, '--track', `origin/${devBranch}`], {
          cwd: localPath,
          env: gitLocalEnv
        })
        effectiveExec('git', [...credArgs, 'pull', '--ff-only', 'origin', devBranch], {
          cwd: localPath,
          env: gitNetEnv
        })

        try {
          effectiveExec('git', ['branch', '-D', initProjectBranch], {
            cwd: localPath,
            env: gitLocalEnv
          })
          deletedLocalBranches.push(initProjectBranch)
        } catch {
          // Ignore if already absent
        }

        effectiveExec(
          'git',
          ['checkout', '-B', featureBranch, '--track', `origin/${featureBranch}`],
          { cwd: localPath, env: gitLocalEnv }
        )
        bindLocalEggyBranchConfig(featureBranch, issue.number, gitLocalEnv)
        if (autoStashed && autoStashOid) {
          const sel = findStashSelectorByOid({
            repoRoot: localPath,
            oid: autoStashOid,
            exec: effectiveExec,
            env: gitLocalEnv
          })
          if (sel) {
            try {
              effectiveExec('git', ['stash', 'apply', sel], { cwd: localPath, env: gitLocalEnv })
              dropStashVerifiedByOid({
                repoRoot: localPath,
                selector: sel,
                expectedOid: autoStashOid,
                exec: effectiveExec,
                env: gitLocalEnv
              })
            } catch {
              warnings.push(
                `Local untracked changes were stashed as 'eggy-create-auto-stash' (${sel}); run 'eggy stash pop ${sel}' to restore them.`
              )
            }
          }
        }
        bootstrapLocalEnvFileWithSecret(localPath)
        localTestsVerified = runLocalProjectVerificationSuite(localPath, log)
        completedStages.push('local-git-sync')
      }
    } else {
      if (accountType === 'organization') {
        await ensureOrgRulesetsFinalized()
      }
      // Fallback path for minimal partial mock servers that do not expose `/pulls`
      currentStage = "creating initial Issue 'feat: init feat'"
      log("Creating initial Issue 'feat: init feat'...")
      const issueCriteria = [
        ...(shadcnInitCommand
          ? [
              `- [ ] Bootstrap frontend with \`${shadcnInitCommand}\` and verify \`node scripts/verify-design-system.mjs\``
            ]
          : []),
        ...(nestjsInitCommand
          ? [
              `- [ ] Bootstrap backend with \`${nestjsInitCommand}\` and verify \`node scripts/verify-backend-architecture.mjs\``
            ]
          : []),
        `- [ ] Complete initial feature implementation and open a Pull Request into \`${devBranch}\` (Squash & Merge)`
      ]
      issue = await client.createIssue!(
        canonicalOwner,
        repoName,
        'feat: init feat',
        [
          '## Summary',
          '',
          'Initialize project configuration, `.gitignore`, `LICENSE`, governance scaffolding, and initial feature implementation.',
          '',
          '## Acceptance Criteria',
          '',
          ...issueCriteria
        ].join('\n')
      )
      completedStages.push(`issue-#${issue.number}`)

      currentStage = `creating linked branch 'feat/init-feat' for Issue #${issue.number}`
      log(`Creating linked branch 'feat/init-feat' from '${devBranch}' for Issue #${issue.number}...`)
      const devRemoteSha = await client.getBranchSha!(canonicalOwner, repoName, devBranch)
      featureBranch = await client.createLinkedBranch!({
        owner: canonicalOwner,
        repo: repoName,
        repositoryNodeId: repo.node_id,
        issueNodeId: issue.nodeId,
        baseSha: devRemoteSha,
        branchName: 'feat/init-feat'
      })
      completedStages.push('linked-feature-branch')

      if (gitopsMode === 'app') {
        const poolWarning = await provisionDependabotPoolDay0(client, {
          owner: canonicalOwner,
          repo: repoName,
          repositoryNodeId: repo.node_id,
          devBranch,
          baseSha: devRemoteSha,
          assigneeLogin: identity?.login
        })
        if (poolWarning) {
          warnings.push(poolWarning)
        } else {
          completedStages.push('dependabot-pool')
        }
      }

      currentStage = `initializing local Git workspace at '${localPath}'`
      log(`Initializing local Git repository in '${localPath}' and syncing branches...`)
      ensureLocalDirectoryExists(localPath)
      initLocalGitRepository({
        localPath,
        mainBranch,
        hashAlgorithm,
        exec: options.exec,
        env
      })
      addOriginRemote({
        localPath,
        remoteUrl,
        exec: options.exec,
        env
      })
      fetchPruneAndCheckoutFeature({
        localPath,
        remoteUrl,
        mainBranch,
        devBranch,
        featureBranch,
        token: auth.token,
        hostname: auth.hostname,
        exec: options.exec,
        env
      })
      const fallbackGitLocalEnv: NodeJS.ProcessEnv = { ...env, GIT_TERMINAL_PROMPT: '0' }
      delete fallbackGitLocalEnv.GH_TOKEN
      delete fallbackGitLocalEnv.GITHUB_TOKEN
      bindLocalEggyBranchConfig(featureBranch, issue.number, fallbackGitLocalEnv)
      completedStages.push('local-git-sync')

      currentStage = 'configuring local Git signing & pre-commit hooks'
      signingConfigured = await setupLocalSigningAndHooks()

      currentStage = 'writing GitOps and architecture scaffolding files'
      log(`Adding .gitignore, LICENSE, runnable project, and GitOps scaffolding files on '${featureBranch}'...`)
      scaffoldingFiles = writeAllProjectScaffolds()
      await executeSelectedDeploymentWorkflow()
      await executeOptionalSlackWorkflow()
      bootstrapLocalEnvFileWithSecret(localPath)
      localTestsVerified = runLocalProjectVerificationSuite(localPath, log)
    }
    } finally {
      if (accountType === 'organization') {
        await ensureOrgRulesetsFinalized()
      }
    }

    const codeRabbitCliProbe = probeLocalCodeRabbitCli({
      coderabbitCli:
        resolvedReviewer.provider === 'coderabbit'
          ? options.coderabbitCli
          : options.coderabbitCli === true
            ? true
            : false,
      cwd: localPath,
      env,
      exec: options.exec,
      log
    })

    const { localBranches, remoteBranches } = listRepositoryBranches({
      localPath,
      exec: options.exec,
      env
    })

    return {
      repository: repo,
      localPath,
      mainBranch,
      devBranch,
      featureBranch,
      initialCommitSha: initialCommit.commitSha,
      accountType,
      botReviewer,
      eggyApp: eggyAppResult,
      reviewerApp: reviewerAppResult,
      testerApp: testerAppResult,
      mergerApp: mergerAppResult,
      gitopsMode,
      projectType,
      eggyPresetToken: resolvedEggyPresetToken,
      defaultTheme: resolvedDefaultTheme,
      additionalDatabases: resolvedAdditionalDatabases,
      domainSubdomains: resolvedDomainSubdomains,
      surfaces: presetStateForToken.surfaces,
      notifications: resolvedNotifications,
      paymentGateways: resolvedPaymentGateways,
      distribution: resolvedDistribution,
      shadcn: resolvedShadcn,
      shadcnInitCommand,
      backend: resolvedBackend,
      nestjsInitCommand,
      auth: resolvedAuth,
      email: resolvedEmail,
      monitoring: resolvedMonitoring,
      stack: resolvedStack,
      reviewer: resolvedReviewer,
      tester: resolvedTester,
      merger: resolvedMerger,
      signingConfigured,
      issue,
      initCommitIssue,
      initProjectIssue,
      initProjectPullRequest,
      domains: resolvedDomains,
      deploymentProvisioning,
      slackProvisioning,
      coderabbitCli: codeRabbitCliProbe,
      localTestsVerified,
      deletedLocalBranches,
      localBranches,
      remoteBranches,
      scaffoldingFiles,
      creator: identity,
      warnings
    }
  } catch (err) {
    const baseMessage = err instanceof Error ? err.message : String(err)
    const recoverySummary = [
      baseMessage,
      '',
      `Partial progress notice: GitHub repository '${repo.full_name}' (${repo.html_url}) was already created before failing during ${currentStage}.`,
      `Completed stages: ${completedStages.join(' -> ')}.`,
      'Recovery guidance:',
      `  1. To start fresh from scratch, delete the incomplete remote repository first: gh repo delete ${repo.full_name} --yes`,
      `  2. Or to keep it and finish locally: git clone ${remoteUrl}`,
      `  3. Once the Eggy GitHub App is installed on '${repo.full_name}', comment '/eggy setup' or '/eggy harden' on an open issue to reconcile branches and rulesets.`
    ].join('\n')
    throw new CliError(recoverySummary, err instanceof CliError ? err.exitCode : 1)
  }
}
