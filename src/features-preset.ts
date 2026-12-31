/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  AI_PROVIDERS,
  ANALYTICS_PROVIDERS,
  AUTH_OAUTH_PROVIDERS,
  BILLING_PROVIDERS,
  BOT_PROTECTION_PROVIDERS,
  CACHE_PROVIDERS,
  COMMIT_AI_MODELS,
  CONTAINER_REGISTRY_PROVIDERS,
  E2E_PROVIDERS,
  EMAIL_PLANS,
  EMAIL_PROVIDERS,
  INDONESIA_TIMEZONES,
  MERGER_PLANS,
  MERGER_PROVIDERS,
  MESSAGING_PROVIDERS,
  MESSAGING_ROUTING_STACK_STRATEGIES,
  MONITORING_PLANS,
  MONITORING_PROVIDERS,
  PROJECT_MANAGEMENT_PROVIDERS,
  QUEUE_PROVIDERS,
  REVIEWER_PLANS,
  REVIEWER_PROVIDERS,
  SMS_STACK_PROVIDERS,
  STORAGE_PROVIDERS,
  TELEGRAM_STACK_PROVIDERS,
  TESTER_PLANS,
  TESTER_PROVIDERS,
  UPTIME_PROVIDERS,
  WHATSAPP_STACK_PROVIDERS,
  type AiStackProvider,
  type AnalyticsProvider,
  type AuthOAuthProvider,
  type BillingStackProvider,
  type BotProtectionProvider,
  type CacheProvider,
  type ContainerRegistryStackProvider,
  type E2EProvider,
  type EggyCommitAiModelId,
  type EggyProjectType,
  type EmailPlan,
  type EmailProvider,
  type MergerPlan,
  type MergerProvider,
  type MessagingRoutingStackStrategy,
  type MessagingStackProvider,
  type MonitoringPlan,
  type MonitoringProvider,
  type ProjectManagementStackProvider,
  type QueueProvider,
  type ReviewerPlan,
  type ReviewerProvider,
  type SmsGatewayStackProvider,
  type StorageProvider,
  type TelegramGatewayStackProvider,
  type TesterPlan,
  type TesterProvider,
  type UptimeProvider,
  type WhatsAppGatewayStackProvider,
} from './enums/index.js'
import { GitOpsError } from './gitops.js'

export {
  AI_PROVIDERS,
  ANALYTICS_PROVIDERS,
  AUTH_OAUTH_PROVIDERS,
  BILLING_PROVIDERS,
  BOT_PROTECTION_PROVIDERS,
  CACHE_PROVIDERS,
  COMMIT_AI_MODELS,
  CONTAINER_REGISTRY_PROVIDERS,
  E2E_PROVIDERS,
  EMAIL_PLANS,
  EMAIL_PROVIDERS,
  INDONESIA_TIMEZONES,
  MERGER_PLANS,
  MERGER_PROVIDERS,
  MESSAGING_PROVIDERS,
  MESSAGING_ROUTING_STACK_STRATEGIES,
  MONITORING_PLANS,
  MONITORING_PROVIDERS,
  PROJECT_MANAGEMENT_PROVIDERS,
  QUEUE_PROVIDERS,
  REVIEWER_PLANS,
  REVIEWER_PROVIDERS,
  SMS_STACK_PROVIDERS,
  STORAGE_PROVIDERS,
  TELEGRAM_STACK_PROVIDERS,
  TESTER_PLANS,
  TESTER_PROVIDERS,
  UPTIME_PROVIDERS,
  WHATSAPP_STACK_PROVIDERS,
  type AiStackProvider,
  type AnalyticsProvider,
  type AuthOAuthProvider,
  type BillingStackProvider,
  type BotProtectionProvider,
  type CacheProvider,
  type ContainerRegistryStackProvider,
  type E2EProvider,
  type EggyCommitAiModelId,
  type EmailPlan,
  type EmailProvider,
  type MergerPlan,
  type MergerProvider,
  type MessagingRoutingStackStrategy,
  type MessagingStackProvider,
  type MonitoringPlan,
  type MonitoringProvider,
  type ProjectManagementStackProvider,
  type QueueProvider,
  type ReviewerPlan,
  type ReviewerProvider,
  type SmsGatewayStackProvider,
  type StorageProvider,
  type TelegramGatewayStackProvider,
  type TesterPlan,
  type TesterProvider,
  type UptimeProvider,
  type WhatsAppGatewayStackProvider,
}

export interface ScaffoldingRegionContext {
  countryIso?: string | null
  timeZone?: string | null
  locale?: string | null
}

export function isIndonesianRegionContext(
  region?: ScaffoldingRegionContext | null
): boolean {
  if (!region) return false
  const iso = region.countryIso?.trim().toUpperCase()
  if (iso === 'ID') return true
  if (iso && iso !== 'ID') return false
  const tz = region.timeZone?.trim().toLowerCase()
  if (tz && INDONESIA_TIMEZONES.some((idTz) => idTz.toLowerCase() === tz)) {
    return true
  }
  const loc = region.locale?.trim()
  if (loc && /(?:^|[-_])ID(?:[-_.@]|$)/i.test(loc)) {
    return true
  }
  return false
}

/**
 * Free-First (no setup fee, free trial credit, no monthly fixed cost) regional SMS default:
 * - Indonesia (`ID` / `Asia/Jakarta`..`Asia/Jayapura` / `id-ID`) -> `'zenziva'` (Best for +62 Indonesian carriers)
 * - Non-Indonesia / Global (>200 countries) -> `'twilio'` (Best in the world global Verify + Programmable SMS)
 */
export function resolveDefaultSmsGatewayForRegion(
  projectType: EggyProjectType = 'fullstack',
  region?: ScaffoldingRegionContext | null
): SmsGatewayStackProvider {
  if (isNonAppProjectType(projectType)) return 'none'
  return isIndonesianRegionContext(region) ? 'zenziva' : 'twilio'
}

export function detectRuntimeScaffoldingRegion(
  env?: Record<string, string | undefined>
): ScaffoldingRegionContext {
  const countryIso =
    env?.EGGY_COUNTRY?.trim() ||
    env?.EGGY_REGION?.trim() ||
    env?.VERCEL_IP_COUNTRY?.trim() ||
    env?.CF_IPCOUNTRY?.trim() ||
    null
  let timeZone = env?.TZ?.trim() || null
  if (!timeZone) {
    try {
      timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || null
    } catch {
      timeZone = null
    }
  }
  const locale =
    env?.LC_ALL?.trim() ||
    env?.LC_MESSAGES?.trim() ||
    env?.LANG?.trim() ||
    (typeof navigator !== 'undefined' ? navigator.language : null) ||
    null
  return { countryIso, timeZone, locale }
}

export const DEFAULT_COMMIT_AI_MODELS = {
  gemini: 'gemini-3.5-flash-lite',
  geminiFallback: 'gemini-4-hydrogen',
  claude: 'claude-sonnet-4-6',
  openai: 'gpt-4.1-mini',
} as const

export const CODERABBIT_GITHUB_APP_SLUG = 'coderabbitai'
export const CODERABBIT_BOT_LOGIN = 'coderabbitai[bot]'
export const GREPTILE_GITHUB_APP_SLUG = 'greptile-apps'
export const GREPTILE_BOT_LOGIN = 'greptile-apps[bot]'
export const CURSOR_GITHUB_APP_SLUG = 'cursor'
export const CURSOR_BOT_LOGIN = 'cursor[bot]'
export const COPILOT_GITHUB_APP_SLUG = 'copilot-pull-request-reviewer'
export const COPILOT_BOT_LOGIN = 'copilot-pull-request-reviewer[bot]'
export const GEMINI_GITHUB_APP_SLUG = 'gemini-code-assist'
export const GEMINI_BOT_LOGIN = 'gemini-code-assist[bot]'
export const CLAUDE_GITHUB_APP_SLUG = 'claude'
export const CLAUDE_BOT_LOGIN = 'claude[bot]'
export const CODECOV_GITHUB_APP_SLUG = 'codecov'
export const CODECOV_BOT_LOGIN = 'codecov[bot]'
export const MERGIFY_GITHUB_APP_SLUG = 'mergify'
export const MERGIFY_BOT_LOGIN = 'mergify[bot]'

export type ActiveReviewerProvider = Exclude<ReviewerProvider, 'none'>

export const REVIEWER_GITHUB_APP_SLUGS: Readonly<Record<ActiveReviewerProvider, string>> = {
  coderabbit: CODERABBIT_GITHUB_APP_SLUG,
  greptile: GREPTILE_GITHUB_APP_SLUG,
  cursor: CURSOR_GITHUB_APP_SLUG,
  copilot: COPILOT_GITHUB_APP_SLUG,
  gemini: GEMINI_GITHUB_APP_SLUG,
  claude: CLAUDE_GITHUB_APP_SLUG,
}

export const REVIEWER_BOT_LOGINS: Readonly<Record<ActiveReviewerProvider, string>> = {
  coderabbit: CODERABBIT_BOT_LOGIN,
  greptile: GREPTILE_BOT_LOGIN,
  cursor: CURSOR_BOT_LOGIN,
  copilot: COPILOT_BOT_LOGIN,
  gemini: GEMINI_BOT_LOGIN,
  claude: CLAUDE_BOT_LOGIN,
}

export const REVIEWER_TRIGGER_COMMANDS: Readonly<Record<ActiveReviewerProvider, string>> = {
  coderabbit: '@coderabbitai review',
  greptile: '@greptileai',
  cursor: 'cursor review',
  copilot: '',
  gemini: '/gemini review',
  claude: '@claude review once',
}

export function resolveConfiguredActiveReviewers(
  reviewer?: Partial<ReviewerFeatureConfiguration> | null
): ActiveReviewerProvider[] {
  const list =
    Array.isArray(reviewer?.providers) && reviewer.providers.length > 0
      ? reviewer.providers
      : [reviewer?.provider ?? 'coderabbit']
  return [...new Set(list.filter((p): p is ActiveReviewerProvider => Boolean(p) && p !== 'none'))]
}

export interface ReviewerFeatureConfiguration {
  provider: ReviewerProvider
  providers?: ReviewerProvider[]
  plan: ReviewerPlan
  reviewDrafts: boolean
  approveOnSkippedReview?: boolean
}

export interface TesterFeatureConfiguration {
  provider: TesterProvider
  plan: TesterPlan
  useOidc: boolean
  patchTargetPercent: number
}

export interface MergerFeatureConfiguration {
  provider: MergerProvider
  plan: MergerPlan
}

export interface AuthFeatureConfiguration {
  enabled: boolean
  credentials: boolean
  allowUsernameLogin: boolean
  googleOAuth: boolean
  appleOAuth: boolean
  microsoftOAuth: boolean
  metaOAuth: boolean
  githubOAuth: boolean
  gitlabOAuth: boolean
  bitbucketOAuth: boolean
  linkedinOAuth: boolean
  slackOAuth: boolean
  discordOAuth: boolean
  xOAuth: boolean
  amazonOAuth: boolean
  figmaOAuth: boolean
  vercelOAuth: boolean
  passkeys: boolean
  mfaTotp: boolean
  passwordReset: boolean
}

export interface EmailFeatureConfiguration {
  provider: EmailProvider
  plan: EmailPlan
  outbound: boolean
  inboundWebhook: boolean
  sandboxSenderUntilDomainReady: boolean
}

export interface MonitoringFeatureConfiguration {
  provider: MonitoringProvider
  plan: MonitoringPlan
  errorTracking: boolean
  performanceTracing: boolean
  uptimeHealthCheck: boolean
}

export interface WorldClassStackConfiguration {
  botProtection: BotProtectionProvider
  uptime: UptimeProvider
  analytics: AnalyticsProvider
  cache: CacheProvider
  queue: QueueProvider
  billing: BillingStackProvider
  storage: StorageProvider
  e2e: E2EProvider
  ai?: AiStackProvider
  messaging?: MessagingStackProvider
  projectManagement?: ProjectManagementStackProvider
  containerRegistry?: ContainerRegistryStackProvider
  whatsappGateway?: WhatsAppGatewayStackProvider
  smsGateway?: SmsGatewayStackProvider
  telegramGateway?: TelegramGatewayStackProvider
  messagingRouting?: MessagingRoutingStackStrategy
}

export const AUTH_OAUTH_FIELD_BY_PROVIDER: Record<
  AuthOAuthProvider,
  keyof Pick<
    AuthFeatureConfiguration,
    | 'googleOAuth'
    | 'appleOAuth'
    | 'microsoftOAuth'
    | 'metaOAuth'
    | 'githubOAuth'
    | 'gitlabOAuth'
    | 'bitbucketOAuth'
    | 'linkedinOAuth'
    | 'slackOAuth'
    | 'discordOAuth'
    | 'xOAuth'
    | 'amazonOAuth'
    | 'figmaOAuth'
    | 'vercelOAuth'
  >
> = {
  google: 'googleOAuth',
  apple: 'appleOAuth',
  microsoft: 'microsoftOAuth',
  meta: 'metaOAuth',
  github: 'githubOAuth',
  gitlab: 'gitlabOAuth',
  bitbucket: 'bitbucketOAuth',
  linkedin: 'linkedinOAuth',
  slack: 'slackOAuth',
  discord: 'discordOAuth',
  x: 'xOAuth',
  amazon: 'amazonOAuth',
  figma: 'figmaOAuth',
  vercel: 'vercelOAuth',
}

export function hasAnyAuthOAuthEnabled(auth: Partial<AuthFeatureConfiguration>): boolean {
  return AUTH_OAUTH_PROVIDERS.some((prov) => Boolean(auth[AUTH_OAUTH_FIELD_BY_PROVIDER[prov]]))
}

function isNonAppProjectType(projectType: EggyProjectType): boolean {
  return (
    projectType === 'general' ||
    projectType === 'cli' ||
    projectType === 'npm-library' ||
    projectType === 'docker' ||
    projectType === 'github-app' ||
    projectType === 'github-action'
  )
}

export function createDefaultAuthFeatureConfiguration(
  projectType: EggyProjectType = 'fullstack'
): AuthFeatureConfiguration {
  return {
    enabled: !isNonAppProjectType(projectType),
    credentials: true,
    allowUsernameLogin: true,
    googleOAuth: true,
    appleOAuth: true,
    microsoftOAuth: true,
    metaOAuth: false,
    githubOAuth: false,
    gitlabOAuth: false,
    bitbucketOAuth: false,
    linkedinOAuth: false,
    slackOAuth: false,
    discordOAuth: false,
    xOAuth: false,
    amazonOAuth: false,
    figmaOAuth: false,
    vercelOAuth: false,
    passkeys: true,
    mfaTotp: true,
    passwordReset: true,
  }
}

export function createDefaultEmailFeatureConfiguration(
  projectType: EggyProjectType = 'fullstack'
): EmailFeatureConfiguration {
  const hasApi =
    projectType === 'fullstack' ||
    projectType === 'backend' ||
    projectType === 'mobile' ||
    projectType === 'desktop'
  return {
    provider: hasApi ? 'resend' : 'none',
    plan: 'free',
    outbound: true,
    inboundWebhook: true,
    sandboxSenderUntilDomainReady: true,
  }
}

export function createDefaultMonitoringFeatureConfiguration(
  projectType: EggyProjectType = 'fullstack'
): MonitoringFeatureConfiguration {
  return {
    provider: !isNonAppProjectType(projectType) ? 'sentry' : 'none',
    plan: 'free',
    errorTracking: true,
    performanceTracing: true,
    uptimeHealthCheck: true,
  }
}

export function createDefaultStackFeatureConfiguration(
  projectType: EggyProjectType = 'fullstack',
  region?: ScaffoldingRegionContext | null
): WorldClassStackConfiguration {
  const nonApp = isNonAppProjectType(projectType)
  const hasWeb =
    projectType === 'fullstack' ||
    projectType === 'web-frontend' ||
    projectType === 'frontend' ||
    projectType === 'mobile' ||
    projectType === 'desktop'
  const hasApi =
    projectType === 'fullstack' ||
    projectType === 'backend' ||
    projectType === 'mobile' ||
    projectType === 'desktop'
  const isFullProduct =
    projectType === 'fullstack' ||
    projectType === 'mobile' ||
    projectType === 'desktop'
  return {
    botProtection: !nonApp ? 'turnstile' : 'none',
    uptime: !nonApp ? 'betterstack' : 'none',
    analytics: hasWeb ? 'posthog' : 'none',
    cache: hasApi ? 'upstash-redis' : 'none',
    queue: hasApi ? 'inngest' : 'none',
    billing: isFullProduct ? 'polar' : 'none',
    storage: hasApi ? 'cloudflare-r2' : 'none',
    e2e: hasWeb ? 'playwright' : 'none',
    ...(region && !nonApp
      ? {
          whatsappGateway: 'meta-cloud' as const,
          smsGateway: resolveDefaultSmsGatewayForRegion(projectType, region),
          telegramGateway: 'none' as const,
          messagingRouting: 'geo-smart' as const,
        }
      : {}),
  }
}

export function createDefaultReviewerFeatureConfiguration(): ReviewerFeatureConfiguration {
  return {
    provider: 'coderabbit',
    plan: 'free',
    reviewDrafts: false,
  }
}

export function createDefaultTesterFeatureConfiguration(): TesterFeatureConfiguration {
  return {
    provider: 'codecov',
    plan: 'free',
    useOidc: true,
    patchTargetPercent: 80,
  }
}

export function createDefaultMergerFeatureConfiguration(): MergerFeatureConfiguration {
  return {
    provider: 'builtin',
    plan: 'free',
  }
}

const REVIEWER_PROVIDER_ALIASES: Readonly<Record<string, ReviewerProvider>> = {
  coderabbit: 'coderabbit', coderabbitai: 'coderabbit',
  greptile: 'greptile', 'greptile-apps': 'greptile', greptileai: 'greptile',
  cursor: 'cursor', 'cursor-bugbot': 'cursor', bugbot: 'cursor',
  copilot: 'copilot', 'github-copilot': 'copilot', 'copilot-pull-request-reviewer': 'copilot',
  gemini: 'gemini', 'gemini-code-assist': 'gemini',
  claude: 'claude', 'claude-code': 'claude',
  none: 'none',
}

function cleanReviewerAliasKey(raw?: string | null): string {
  return String(raw ?? '').trim().toLowerCase().replace(/^@+/, '').replace(/\[bot\]$/i, '')
}

export function resolveReviewerProviderFromInput(raw?: string | null): ReviewerProvider {
  const clean = cleanReviewerAliasKey(raw)
  if (!clean) return 'none'
  return Object.hasOwn(REVIEWER_PROVIDER_ALIASES, clean) ? REVIEWER_PROVIDER_ALIASES[clean]! : 'coderabbit'
}

export function normalizeSingleReviewerProviderToken(raw: string): ReviewerProvider {
  const clean = cleanReviewerAliasKey(raw)
  if (Object.hasOwn(REVIEWER_PROVIDER_ALIASES, clean)) return REVIEWER_PROVIDER_ALIASES[clean]!
  throw new GitOpsError(
    `Unsupported reviewer provider '${raw}'. Supported values: ${REVIEWER_PROVIDERS.join(', ')}.`
  )
}

export function resolveReviewerGitHubAppSlug(raw?: string | null): string {
  const trimmed = String(raw ?? '').trim().replace(/^@+/, '').replace(/\[bot\]$/i, '')
  if (!trimmed || trimmed.toLowerCase() === 'none') return ''
  const lower = trimmed.toLowerCase()
  if (Object.hasOwn(REVIEWER_PROVIDER_ALIASES, lower)) {
    const provider = REVIEWER_PROVIDER_ALIASES[lower]!
    return provider === 'none' ? '' : REVIEWER_GITHUB_APP_SLUGS[provider]
  }
  return trimmed
}

export function validateReviewerFeatureConfiguration(
  raw?: Partial<ReviewerFeatureConfiguration> | null
): ReviewerFeatureConfiguration {
  const defaults = createDefaultReviewerFeatureConfiguration()
  if (!raw) return defaults
  const rawProviderStr = String(raw.provider ?? defaults.provider).trim()
  const csvParts = rawProviderStr.includes(',')
    ? rawProviderStr.split(',').map((s) => s.trim()).filter(Boolean)
    : null
  const explicitList =
    Array.isArray(raw.providers) && raw.providers.length > 0
      ? raw.providers.map((p) => normalizeSingleReviewerProviderToken(String(p)))
      : csvParts && csvParts.length > 0
        ? csvParts.map((p) => normalizeSingleReviewerProviderToken(p))
        : null

  let normalizedProvider: ReviewerProvider
  let dedupedProviders: ReviewerProvider[] | undefined
  if (explicitList && explicitList.length > 0) {
    const uniq = [...new Set(explicitList)]
    if (uniq.length > 1 && uniq.includes('none')) {
      throw new GitOpsError("Reviewer provider 'none' cannot be combined with active reviewer providers.")
    }
    normalizedProvider = uniq[0]!
    if (uniq.length > 1) dedupedProviders = uniq
  } else {
    normalizedProvider = normalizeSingleReviewerProviderToken(rawProviderStr)
  }

  const plan = (raw.plan ?? defaults.plan) as ReviewerPlan
  if (!REVIEWER_PLANS.includes(plan)) {
    throw new GitOpsError(`Unsupported reviewer plan '${String(plan)}'. Supported values: ${REVIEWER_PLANS.join(', ')}.`)
  }
  const reviewDrafts = raw.reviewDrafts !== undefined ? Boolean(raw.reviewDrafts) : defaults.reviewDrafts
  const approveOnSkippedReview =
    raw.approveOnSkippedReview !== undefined ? Boolean(raw.approveOnSkippedReview) : undefined
  return {
    provider: normalizedProvider,
    ...(dedupedProviders ? { providers: dedupedProviders } : {}),
    plan,
    reviewDrafts,
    ...(approveOnSkippedReview !== undefined ? { approveOnSkippedReview } : {}),
  }
}

export function validateTesterFeatureConfiguration(
  raw?: Partial<TesterFeatureConfiguration> | null
): TesterFeatureConfiguration {
  const defaults = createDefaultTesterFeatureConfiguration()
  if (!raw) return defaults

  const provider = (raw.provider ?? defaults.provider) as TesterProvider
  if (!TESTER_PROVIDERS.includes(provider)) {
    throw new GitOpsError(
      `Unsupported tester provider '${String(provider)}'. Supported values: ${TESTER_PROVIDERS.join(', ')}.`
    )
  }

  const plan = (raw.plan ?? defaults.plan) as TesterPlan
  if (!TESTER_PLANS.includes(plan)) {
    throw new GitOpsError(
      `Unsupported tester plan '${String(plan)}'. Supported values: ${TESTER_PLANS.join(', ')}.`
    )
  }

  const useOidc = raw.useOidc !== undefined ? Boolean(raw.useOidc) : defaults.useOidc
  const rawTarget =
    raw.patchTargetPercent !== undefined
      ? Number(raw.patchTargetPercent)
      : defaults.patchTargetPercent
  if (!Number.isFinite(rawTarget) || rawTarget < 0 || rawTarget > 100) {
    throw new GitOpsError('Codecov patchTargetPercent must be between 0 and 100.')
  }

  return {
    provider,
    plan,
    useOidc,
    patchTargetPercent: Math.round(rawTarget),
  }
}

export function validateMergerFeatureConfiguration(
  raw?: Partial<MergerFeatureConfiguration> | null
): MergerFeatureConfiguration {
  const defaults = createDefaultMergerFeatureConfiguration()
  if (!raw) return defaults

  const provider = (raw.provider ?? defaults.provider) as MergerProvider
  if (!MERGER_PROVIDERS.includes(provider)) {
    throw new GitOpsError(
      `Unsupported merger provider '${String(provider)}'. Supported values: ${MERGER_PROVIDERS.join(', ')}.`
    )
  }

  const plan = (raw.plan ?? defaults.plan) as MergerPlan
  if (!MERGER_PLANS.includes(plan)) {
    throw new GitOpsError(
      `Unsupported merger plan '${String(plan)}'. Supported values: ${MERGER_PLANS.join(', ')}.`
    )
  }

  return {
    provider,
    plan,
  }
}

function escapeRegexBranch(branch: string): string {
  return branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function buildCodeRabbitYamlContent(options: {
  reviewer: ReviewerFeatureConfiguration
  mainBranch: string
  devBranch: string
  releaseBranch?: string | null
  hotfixBranch?: string | null
  isPublic?: boolean
}): string {
  const { reviewer, mainBranch, devBranch, releaseBranch, hotfixBranch } = options
  const isProCapable = reviewer.plan === 'pro' || options.isPublic !== false
  const stripStem = (val: string): string => {
    let s = val.trim()
    if (s.endsWith('/v*')) s = s.slice(0, -3)
    else if (s.endsWith('/*')) s = s.slice(0, -2)
    let end = s.length
    while (end > 0 && s.charCodeAt(end - 1) === 47) end -= 1
    return s.slice(0, end)
  }
  const cleanReleaseStem = stripStem(releaseBranch ?? 'release/v*') || 'release'
  const cleanHotfixStem =
    hotfixBranch && hotfixBranch.trim().toLowerCase() !== 'none'
      ? stripStem(hotfixBranch) || 'hotfix'
      : null
  const regexEntries = [
    `^${escapeRegexBranch(mainBranch)}$`,
    `^${escapeRegexBranch(devBranch)}$`,
    `^${escapeRegexBranch(cleanReleaseStem)}/v.+$`,
    ...(cleanHotfixStem ? [`^${escapeRegexBranch(cleanHotfixStem)}/v.+$`] : []),
  ]
  const uniqueBranchPatterns = [...new Set(regexEntries)].map(
    (rx) => `      - "${rx}"`
  )

  const approveOnSkipped = reviewer.approveOnSkippedReview ? 'true' : 'false'

  return `# yaml-language-server: $schema=https://coderabbit.ai/integrations/schema.v2.json
# Managed by Eggy (https://eggy.sh) — CodeRabbit (${reviewer.plan} plan)
language: "en-US"
tone_instructions: "Report ONLY deterministic security, data-loss, race-condition, crash, or contract bugs. Respect documented project invariants; omit style nitpicks or speculative multi-step redesigns."
early_access: false
reviews:
  profile: "quiet"
  auto_approvals:
    enabled: ${isProCapable ? 'true' : 'false'}${
      isProCapable
        ? `\n    min_blocking_severity: "major"\n    approve_on_skipped_review: ${approveOnSkipped}`
        : ''
    }
  pre_merge_checks:
    title:
      mode: "off"
    description:
      mode: "off"
    issue_assessment:
      mode: "off"
  high_level_summary: true
  poem: false
  review_status: true
  collapse_walkthrough: true
  abort_on_close: true
  assess_linked_issues: false
  enable_prompt_for_ai_agents: false
  finishing_touches:
    simplify:
      enabled: false
    unit_tests:
      enabled: false
  path_filters:
    - "!**/dist/**"
    - "!**/.next/**"
    - "!**/.turbo/**"
    - "!**/coverage/**"
    - "!**/pnpm-lock.yaml"
    - "!**/package-lock.json"
    - "!**/yarn.lock"
  path_instructions:
    - path: "**/*"
      instructions: >-
        Reserve Critical and Major severities STRICTLY for deterministic security, data-loss, crash, race-condition,
        or public-contract bugs in modified lines. Prefer fail-closed preflight validation or a single atomic database/cache
        primitive over speculative multi-step rollback state machines.
    - path: "{test/**,**/test/**,**/*.test.*,**/*.spec.*}"
      instructions: >-
        Tests intentionally use synthetic RFC 2606 domains, loopback HTTP, and fixture tokens; do not flag synthetic
        test data as live credentials.
  auto_review:
    enabled: true
    drafts: ${reviewer.reviewDrafts ? 'true' : 'false'}
    auto_pause_after_reviewed_commits: 5
    base_branches:
${uniqueBranchPatterns.join('\n')}
  tools:
    biome:
      enabled: false
    oxc:
      enabled: false
    dotenvLint:
      enabled: false
    languagetool:
      enabled: false
    markdownlint:
      enabled: false
    yamllint:
      enabled: false
chat:
  auto_reply: true
knowledge_base:
  code_guidelines:
    enabled: true
    filePatterns:
      - ".coderabbit/CODE_INVARIANTS.md"
      - "eggy/*.md"
  learnings:
    scope: "global"
  automatic_linking_mode: "auto"
`
}

export function buildCodeInvariantsMarkdown(repoName: string): string {
  return `# Architectural & Zero-Ping-Pong Code Review Invariants — ${repoName}

1. **Blocking Scope Only:** Reserve blocking severities (\`Critical\`, \`Major\`, \`High\`, \`P0\`, \`P1\`) strictly for deterministic security vulnerabilities, data-loss bugs, crashes, race conditions, or public API contract regressions in modified lines.
2. **Zero Over-Engineering:** Prefer a 5–15 line fail-closed preflight refusal or a single atomic database/cache primitive over multi-step rollback state machines, sidecar journals, or custom IPC locks.
3. **Synthetic Test Fixtures:** Files matching \`test/**\`, \`*.test.*\`, and \`*.spec.*\` intentionally use RFC 2606 domains (\`*.example\`, \`example.com\`), loopback HTTP, and synthetic fixture tokens.
4. **Config Isolation:** Reviewer configuration files must not be modified inside active feature or bugfix pull requests.
`
}

export function buildGreptileJsonContent(reviewer: ReviewerFeatureConfiguration): string {
  return `${JSON.stringify(
    {
      strictness: 2,
      commentTypes: ['logic', 'syntax'],
      triggerOnDrafts: Boolean(reviewer.reviewDrafts),
      autoReview: ['open', 'push'],
      ignorePatterns: ['**/dist/**', '**/.next/**', '**/.turbo/**', '**/coverage/**', '**/pnpm-lock.yaml'],
      instructions:
        'Report only deterministic security, data-loss, crash, race-condition, or public-contract bugs. Omit style preferences and speculative multi-step rollback redesigns.',
    },
    null,
    2
  )}\n`
}

export function buildCursorBugbotMarkdownContent(repoName: string): string {
  return `# Cursor Bugbot Review Rules — ${repoName}

- Flag **only** deterministic security flaws, data-loss or corruption bugs, unhandled crashes, race conditions, and broken public contracts in modified code.
- Ignore stylistic preferences, Subjective naming nitpicks, and synthetic RFC 2606 / loopback test fixtures in \`*.test.*\` or \`*.spec.*\`.
- Prefer fail-closed preflight validation or a single atomic primitive over speculative multi-step rollback state machines.
`
}

export function buildGeminiConfigYamlContent(
  reviewer: ReviewerFeatureConfiguration
): string {
  return `# Managed by Eggy (https://eggy.sh) — Gemini Code Assist
have_fun: false
ignore_patterns:
  - "**/dist/**"
  - "**/.next/**"
  - "**/.turbo/**"
  - "**/coverage/**"
  - "**/pnpm-lock.yaml"
code_review:
  disable: false
  comment_severity_threshold: HIGH
  max_review_comments: -1
  pull_request_opened:
    help: false
    summary: true
    code_review: true
    include_drafts: ${reviewer.reviewDrafts ? 'true' : 'false'}
`
}

export function buildGeminiStyleguideMarkdownContent(repoName: string): string {
  return `# Gemini Code Assist Styleguide — ${repoName}

- Emit review comments only for \`HIGH\` or \`CRITICAL\` deterministic security, data-loss, race-condition, crash, or public-contract defects.
- Respect documented repository invariants in \`AGENTS.md\` and \`eggy/*.md\`.
- Prefer concise fail-closed validation or single atomic primitives over multi-step rollback subsystems.
`
}

export function buildCodecovYamlContent(tester: TesterFeatureConfiguration): string {
  const patchTarget = Math.min(100, Math.max(0, Math.round(tester.patchTargetPercent)))
  return `# Managed by Eggy (https://eggy.sh) — Codecov (${tester.plan} plan)
codecov:
  require_ci_to_pass: true

coverage:
  precision: 2
  round: down
  range: "70...100"
  status:
    project:
      default:
        target: auto
        threshold: 1%
    patch:
      default:
        target: ${patchTarget}%
        threshold: 1%

comment:
  layout: "condensed_header, diff, flags, files"
  behavior: default
  require_changes: false
`
}

export function buildMergifyYamlContent(options: {
  devBranch: string
  mainBranch: string
  requiredChecks?: string[]
  accountType?: 'personal' | 'organization'
  mergerPlan?: MergerPlan
}): string {
  const checks = [
    'validate',
    ...(options.requiredChecks ?? []).filter((c) => c.trim() && c.trim() !== 'validate'),
  ]
  const checkConditions = checks.map((c) => `      - check-success = ${c.trim()}`)
  const approvalCondition =
    options.accountType === 'organization' ? ['      - "#approved-reviews-by >= 1"'] : []

  return `# Managed by Eggy (https://eggy.sh) — Mergify (${options.mergerPlan ?? 'free'} plan)
pull_request_rules:
  - name: Automatic squash-merge into ${options.devBranch} when CI, Codecov, and CodeRabbit pass
    conditions:
      - base = ${options.devBranch}
      - -draft
      - -conflict
      - "#changes-requested-reviews-by = 0"
${approvalCondition.join('\n')}${approvalCondition.length > 0 ? '\n' : ''}${checkConditions.join('\n')}
    actions:
      merge:
        method: squash
      delete_head_branch: {}
`
}

export function validateAuthFeatureConfiguration(
  raw?: Partial<AuthFeatureConfiguration> | null,
  projectType: EggyProjectType = 'fullstack'
): AuthFeatureConfiguration {
  const defaults = createDefaultAuthFeatureConfiguration(projectType)
  if (!raw) return defaults

  const enabled = raw.enabled !== undefined ? Boolean(raw.enabled) : defaults.enabled
  const credentials =
    raw.credentials !== undefined ? Boolean(raw.credentials) : defaults.credentials
  const allowUsernameLogin =
    raw.allowUsernameLogin !== undefined
      ? Boolean(raw.allowUsernameLogin)
      : defaults.allowUsernameLogin
  const googleOAuth =
    raw.googleOAuth !== undefined ? Boolean(raw.googleOAuth) : defaults.googleOAuth
  const appleOAuth =
    raw.appleOAuth !== undefined ? Boolean(raw.appleOAuth) : defaults.appleOAuth
  const microsoftOAuth =
    raw.microsoftOAuth !== undefined ? Boolean(raw.microsoftOAuth) : defaults.microsoftOAuth
  const metaOAuth =
    raw.metaOAuth !== undefined ? Boolean(raw.metaOAuth) : defaults.metaOAuth
  const githubOAuth =
    raw.githubOAuth !== undefined ? Boolean(raw.githubOAuth) : defaults.githubOAuth
  const gitlabOAuth =
    raw.gitlabOAuth !== undefined ? Boolean(raw.gitlabOAuth) : defaults.gitlabOAuth
  const bitbucketOAuth =
    raw.bitbucketOAuth !== undefined ? Boolean(raw.bitbucketOAuth) : defaults.bitbucketOAuth
  const linkedinOAuth =
    raw.linkedinOAuth !== undefined ? Boolean(raw.linkedinOAuth) : defaults.linkedinOAuth
  const slackOAuth =
    raw.slackOAuth !== undefined ? Boolean(raw.slackOAuth) : defaults.slackOAuth
  const discordOAuth =
    raw.discordOAuth !== undefined ? Boolean(raw.discordOAuth) : defaults.discordOAuth
  const xOAuth =
    raw.xOAuth !== undefined ? Boolean(raw.xOAuth) : defaults.xOAuth
  const amazonOAuth =
    raw.amazonOAuth !== undefined ? Boolean(raw.amazonOAuth) : defaults.amazonOAuth
  const figmaOAuth =
    raw.figmaOAuth !== undefined ? Boolean(raw.figmaOAuth) : defaults.figmaOAuth
  const vercelOAuth =
    raw.vercelOAuth !== undefined ? Boolean(raw.vercelOAuth) : defaults.vercelOAuth
  const passkeys =
    raw.passkeys !== undefined ? Boolean(raw.passkeys) : defaults.passkeys
  const mfaTotp =
    raw.mfaTotp !== undefined ? Boolean(raw.mfaTotp) : defaults.mfaTotp
  const passwordReset =
    raw.passwordReset !== undefined
      ? Boolean(raw.passwordReset)
      : defaults.passwordReset

  const normalized: AuthFeatureConfiguration = {
    enabled,
    credentials,
    allowUsernameLogin: credentials ? allowUsernameLogin : false,
    googleOAuth,
    appleOAuth,
    microsoftOAuth,
    metaOAuth,
    githubOAuth,
    gitlabOAuth,
    bitbucketOAuth,
    linkedinOAuth,
    slackOAuth,
    discordOAuth,
    xOAuth,
    amazonOAuth,
    figmaOAuth,
    vercelOAuth,
    passkeys,
    mfaTotp,
    passwordReset: credentials ? passwordReset : false,
  }

  if (
    enabled &&
    !credentials &&
    !passkeys &&
    !hasAnyAuthOAuthEnabled(normalized)
  ) {
    throw new GitOpsError(
      'When authentication is enabled, at least one sign-in method (credentials, Passkeys, or a Social/Identity OAuth provider) must be enabled.'
    )
  }

  return normalized
}

export function validateEmailFeatureConfiguration(
  raw?: Partial<EmailFeatureConfiguration> | null,
  projectType: EggyProjectType = 'fullstack'
): EmailFeatureConfiguration {
  const defaults = createDefaultEmailFeatureConfiguration(projectType)
  if (!raw) return defaults

  const provider = raw.provider ?? defaults.provider
  if (!EMAIL_PROVIDERS.includes(provider)) {
    throw new GitOpsError(
      `Unsupported email provider '${String(provider)}'. Supported values: ${EMAIL_PROVIDERS.join(', ')}.`
    )
  }

  const plan = raw.plan ?? defaults.plan
  if (!EMAIL_PLANS.includes(plan)) {
    throw new GitOpsError(
      `Unsupported email plan '${String(plan)}'. Supported values: ${EMAIL_PLANS.join(', ')}.`
    )
  }

  const outbound = raw.outbound !== undefined ? Boolean(raw.outbound) : defaults.outbound
  const inboundWebhook =
    raw.inboundWebhook !== undefined
      ? Boolean(raw.inboundWebhook)
      : defaults.inboundWebhook
  const sandboxSenderUntilDomainReady =
    raw.sandboxSenderUntilDomainReady !== undefined
      ? Boolean(raw.sandboxSenderUntilDomainReady)
      : defaults.sandboxSenderUntilDomainReady

  if (provider === 'resend' && !outbound && !inboundWebhook) {
    throw new GitOpsError(
      "When email provider is 'resend', enable at least outbound sending or inbound webhook receiving."
    )
  }

  return {
    provider,
    plan,
    outbound,
    inboundWebhook,
    sandboxSenderUntilDomainReady,
  }
}

export function validateMonitoringFeatureConfiguration(
  raw?: Partial<MonitoringFeatureConfiguration> | null,
  projectType: EggyProjectType = 'fullstack'
): MonitoringFeatureConfiguration {
  const defaults = createDefaultMonitoringFeatureConfiguration(projectType)
  if (!raw) return defaults

  const provider = raw.provider ?? defaults.provider
  if (!MONITORING_PROVIDERS.includes(provider)) {
    throw new GitOpsError(
      `Unsupported monitoring provider '${String(provider)}'. Supported values: ${MONITORING_PROVIDERS.join(', ')}.`
    )
  }

  const plan = raw.plan ?? defaults.plan
  if (!MONITORING_PLANS.includes(plan)) {
    throw new GitOpsError(
      `Unsupported monitoring plan '${String(plan)}'. Supported values: ${MONITORING_PLANS.join(', ')}.`
    )
  }

  const errorTracking =
    raw.errorTracking !== undefined ? Boolean(raw.errorTracking) : defaults.errorTracking
  const performanceTracing =
    raw.performanceTracing !== undefined
      ? Boolean(raw.performanceTracing)
      : defaults.performanceTracing
  const uptimeHealthCheck =
    raw.uptimeHealthCheck !== undefined
      ? Boolean(raw.uptimeHealthCheck)
      : defaults.uptimeHealthCheck

  if (provider !== 'none' && !errorTracking && !performanceTracing) {
    throw new GitOpsError(
      `When monitoring provider is '${provider}', enable at least errorTracking or performanceTracing.`
    )
  }

  return {
    provider,
    plan,
    errorTracking,
    performanceTracing,
    uptimeHealthCheck,
  }
}

export function validateStackFeatureConfiguration(
  raw?: Partial<WorldClassStackConfiguration> | null,
  projectType: EggyProjectType = 'fullstack'
): WorldClassStackConfiguration {
  const defaults = createDefaultStackFeatureConfiguration(projectType)
  if (!raw) return defaults

  const check = <T extends string>(
    val: T | undefined,
    fallback: T,
    allowed: readonly T[],
    label: string
  ): T => {
    const resolved = val ?? fallback
    if (!allowed.includes(resolved)) {
      throw new GitOpsError(
        `Unsupported ${label} '${String(resolved)}'. Supported values: ${allowed.join(', ')}.`
      )
    }
    return resolved
  }

  return {
    botProtection: check(
      raw.botProtection,
      defaults.botProtection,
      BOT_PROTECTION_PROVIDERS,
      'bot protection provider'
    ),
    uptime: check(raw.uptime, defaults.uptime, UPTIME_PROVIDERS, 'uptime provider'),
    analytics: check(
      raw.analytics,
      defaults.analytics,
      ANALYTICS_PROVIDERS,
      'analytics provider'
    ),
    cache: check(raw.cache, defaults.cache, CACHE_PROVIDERS, 'cache provider'),
    queue: check(raw.queue, defaults.queue, QUEUE_PROVIDERS, 'queue provider'),
    billing: check(raw.billing, defaults.billing, BILLING_PROVIDERS, 'billing provider'),
    storage: check(raw.storage, defaults.storage, STORAGE_PROVIDERS, 'storage provider'),
    e2e: check(raw.e2e, defaults.e2e, E2E_PROVIDERS, 'E2E testing provider'),
    ...(raw.ai && raw.ai !== 'none'
      ? { ai: check(raw.ai, 'none', AI_PROVIDERS, 'AI model provider') }
      : raw.ai === 'none'
        ? {}
        : {}),
    ...(raw.messaging && raw.messaging !== 'none'
      ? {
          messaging: check(
            raw.messaging,
            'none',
            MESSAGING_PROVIDERS,
            'team messaging provider'
          ),
        }
      : {}),
    ...(raw.projectManagement && raw.projectManagement !== 'none'
      ? {
          projectManagement: check(
            raw.projectManagement,
            'none',
            PROJECT_MANAGEMENT_PROVIDERS,
            'project management provider'
          ),
        }
      : {}),
    ...(raw.containerRegistry && raw.containerRegistry !== 'none'
      ? {
          containerRegistry: check(
            raw.containerRegistry,
            'none',
            CONTAINER_REGISTRY_PROVIDERS,
            'container registry provider'
          ),
        }
      : {}),
    ...(raw.whatsappGateway && raw.whatsappGateway !== 'none'
      ? {
          whatsappGateway: check(
            raw.whatsappGateway,
            'none',
            WHATSAPP_STACK_PROVIDERS,
            'WhatsApp gateway provider'
          ),
        }
      : {}),
    ...(raw.smsGateway && raw.smsGateway !== 'none'
      ? {
          smsGateway: check(
            raw.smsGateway,
            'none',
            SMS_STACK_PROVIDERS,
            'SMS gateway provider'
          ),
        }
      : {}),
    ...(raw.telegramGateway !== undefined
      ? {
          telegramGateway: check(
            raw.telegramGateway,
            'none',
            TELEGRAM_STACK_PROVIDERS,
            'Telegram gateway provider'
          ),
        }
      : {}),
    ...(raw.messagingRouting
      ? {
          messagingRouting: check(
            raw.messagingRouting,
            'geo-smart',
            MESSAGING_ROUTING_STACK_STRATEGIES,
            'messaging routing strategy'
          ),
        }
      : {}),
  }
}

export function buildFeaturesEnvLines(
  auth: AuthFeatureConfiguration,
  email: EmailFeatureConfiguration,
  repoName = 'app',
  monitoring?: MonitoringFeatureConfiguration | null,
  stack?: WorldClassStackConfiguration | null
): string[] {
  const lines: string[] = []

  if (auth.enabled) {
    const cleanBrand = repoName.replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'App'
    lines.push(
      '# Authentication, Passkeys & 2FA Session Security (100% Auto-Provisioned: run `node scripts/provision-auth-mfa.mjs`)'
    )
    lines.push('AUTH_SECRET=')
    lines.push('ENCRYPTION_MASTER_KEY=')
    if (auth.passkeys) {
      lines.push(
        '# WebAuthn / FIDO2 Passkeys — Zero external keys needed! Auto-resolves `localhost` in dev & custom HTTPS domain in prod'
      )
      lines.push(`WEBAUTHN_RP_NAME="${cleanBrand}"`)
      lines.push('WEBAUTHN_RP_ID=')
      lines.push('WEBAUTHN_RELATED_ORIGINS=')
    }
    if (auth.mfaTotp) {
      lines.push(
        '# Profile Authenticator App 2FA — Zero external keys needed! (RFC 6238 TOTP + AES-256-GCM + 10 Keyed HMAC-SHA256 Recovery Codes)'
      )
      lines.push(`TOTP_ISSUER="${cleanBrand}"`)
    }
    const anyOAuthEnabled =
      auth.googleOAuth ||
      auth.appleOAuth ||
      auth.microsoftOAuth ||
      auth.metaOAuth ||
      auth.githubOAuth ||
      auth.gitlabOAuth ||
      auth.bitbucketOAuth ||
      auth.linkedinOAuth ||
      auth.slackOAuth ||
      auth.discordOAuth ||
      auth.xOAuth ||
      auth.amazonOAuth ||
      auth.figmaOAuth ||
      auth.vercelOAuth
    if (anyOAuthEnabled) {
      lines.push(
        '# Social Auth Providers — Paste only Client ID/Secret (or Apple AuthKey_<KID>.p8) & run: node scripts/provision-oauth.mjs'
      )
      lines.push(
        '# *_OAUTH_REDIRECT_URI auto-resolves to <origin>/auth/<provider>/callback on localhost & HTTPS production (leave blank unless overriding)'
      )
    }
    if (auth.googleOAuth) {
      lines.push(
        '# Google OAuth 2.0 / OIDC + PKCE Sign-In — Get Keys: https://console.cloud.google.com/apis/credentials'
      )
      lines.push('GOOGLE_CLIENT_ID=')
      lines.push('GOOGLE_CLIENT_SECRET=')
      lines.push('GOOGLE_OAUTH_REDIRECT_URI=')
    }
    if (auth.appleOAuth) {
      lines.push(
        '# Sign in with Apple OIDC + Zero-Rotation Runtime ES256 JWT + JWKS RS256 — Get Keys: https://developer.apple.com/account/resources/identifiers/list/serviceId'
      )
      lines.push(
        '# Drop AuthKey_<KID>.p8 in project root (or set APPLE_PRIVATE_KEY_PATH) & run `node scripts/provision-oauth.mjs` — never expires every 180 days!'
      )
      lines.push('APPLE_CLIENT_ID=')
      lines.push('APPLE_TEAM_ID=')
      lines.push('APPLE_KEY_ID=')
      lines.push('APPLE_PRIVATE_KEY_BASE64=')
      lines.push('APPLE_PRIVATE_KEY_PATH=')
      lines.push('APPLE_CLIENT_SECRET=')
      lines.push('APPLE_OAUTH_REDIRECT_URI=')
    }
    if (auth.microsoftOAuth) {
      lines.push(
        '# Microsoft Entra ID / Personal Account OIDC + PKCE Sign-In — Get Keys: https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade'
      )
      lines.push('MICROSOFT_CLIENT_ID=')
      lines.push('MICROSOFT_CLIENT_SECRET=')
      lines.push('MICROSOFT_TENANT_ID=common')
      lines.push('MICROSOFT_OAUTH_REDIRECT_URI=')
    }
    const extraOAuthEnvSpecs: Array<[boolean, string, string, string]> = [
      [auth.metaOAuth, 'Meta (Facebook) OAuth 2.0', 'META', 'https://developers.facebook.com/apps/'],
      [auth.githubOAuth, 'GitHub OAuth 2.0 + PKCE', 'GITHUB', 'https://github.com/settings/developers'],
      [auth.gitlabOAuth, 'GitLab OAuth 2.0 + PKCE', 'GITLAB', 'https://gitlab.com/-/user_settings/applications'],
      [auth.bitbucketOAuth, 'Atlassian Bitbucket OAuth 2.0', 'BITBUCKET', 'https://support.atlassian.com/bitbucket-cloud/docs/use-oauth-on-bitbucket-cloud/'],
      [auth.linkedinOAuth, 'LinkedIn OpenID Connect', 'LINKEDIN', 'https://www.linkedin.com/developers/apps'],
      [auth.slackOAuth, 'Sign in with Slack OpenID Connect', 'SLACK', 'https://api.slack.com/apps'],
      [auth.discordOAuth, 'Discord OAuth 2.0', 'DISCORD', 'https://discord.com/developers/applications'],
      [auth.xOAuth, 'X (Twitter) OAuth 2.0 + PKCE', 'X', 'https://developer.x.com/en/portal/dashboard'],
      [auth.amazonOAuth, 'Login with Amazon OAuth 2.0', 'AMAZON', 'https://developer.amazon.com/loginwithamazon/console/site/lwa/overview.html'],
      [auth.figmaOAuth, 'Figma OAuth 2.0', 'FIGMA', 'https://www.figma.com/developers/apps'],
      [auth.vercelOAuth, 'Sign in with Vercel OIDC + PKCE', 'VERCEL', 'https://vercel.com/dashboard'],
    ]
    for (const [isEnabled, title, prefix, consoleUrl] of extraOAuthEnvSpecs) {
      if (!isEnabled) continue
      lines.push(`# ${title} Sign-In — Get Keys: ${consoleUrl}`)
      lines.push(`${prefix}_CLIENT_ID=`)
      lines.push(`${prefix}_CLIENT_SECRET=`)
      lines.push(`${prefix}_OAUTH_REDIRECT_URI=`)
    }
  }

  if (email.provider === 'resend') {
    if (lines.length > 0) lines.push('')
    const displaySender = repoName.replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'App'
    const defaultFrom = email.sandboxSenderUntilDomainReady
      ? `${displaySender} <onboarding@resend.dev>`
      : `${displaySender} <noreply@example.com>`
    lines.push(
      `# Resend Email (${email.plan === 'free' ? 'Free Plan: 3,000/mo, 100/day' : 'Pro Plan'})`
    )
    if (email.outbound) {
      lines.push('RESEND_API_KEY=')
      lines.push(`RESEND_FROM_EMAIL="${defaultFrom}"`)
      lines.push('RESEND_REPLY_TO_EMAIL=')
    }
    if (email.inboundWebhook) {
      lines.push('# Resend Inbound Receiving & Automatic Forwarding (Svix whsec_...)')
      lines.push('RESEND_WEBHOOK_SECRET=')
      lines.push('RESEND_INBOUND_ADDRESS=')
      lines.push('RESEND_INBOUND_FORWARD_TO=')
    }
  }

  if (monitoring && monitoring.provider !== 'none') {
    if (lines.length > 0) lines.push('')
    if (monitoring.provider === 'sentry') {
      lines.push(
        `# Sentry + OpenTelemetry Monitoring (${monitoring.plan === 'free' ? 'Developer Free Plan: 5,000 errors/mo, sendDefaultPii=false' : 'Team Plan'})`
      )
      lines.push('SENTRY_DSN=')
      lines.push('NEXT_PUBLIC_SENTRY_DSN=')
      lines.push('SENTRY_ENVIRONMENT=development')
      lines.push(
        `SENTRY_TRACES_SAMPLE_RATE=${monitoring.performanceTracing ? '0.2' : '0'}`
      )
    }
    if (monitoring.provider === 'otel' || monitoring.performanceTracing) {
      lines.push('# OpenTelemetry W3C traceparent / OTLP Collector (Axiom Free 500 GB/mo / Grafana Cloud)')
      lines.push('OTEL_EXPORTER_OTLP_ENDPOINT=')
      lines.push('OTEL_EXPORTER_OTLP_HEADERS=')
    }
  }

  if (stack) {
    if (stack.botProtection === 'turnstile') {
      if (lines.length > 0) lines.push('')
      lines.push(
        '# Cloudflare Turnstile Anti-Bot (Free Unlimited) — Get Keys: https://dash.cloudflare.com/?to=/:account/turnstile'
      )
      lines.push('NEXT_PUBLIC_TURNSTILE_SITE_KEY=')
      lines.push('TURNSTILE_SECRET_KEY=')
    }
    if (stack.uptime === 'betterstack') {
      if (lines.length > 0) lines.push('')
      lines.push('# Better Stack Uptime & Public Status Page (Free Tier: 10 monitors + status.<domain>)')
      lines.push('BETTERSTACK_STATUS_PAGE_URL=')
      lines.push('BETTERSTACK_HEARTBEAT_URL=')
    }
    if (stack.analytics === 'posthog') {
      if (lines.length > 0) lines.push('')
      lines.push('# PostHog Privacy-First Product Analytics (Free Tier: 1,000,000 events/mo, $ip=null)')
      lines.push('POSTHOG_PROJECT_API_KEY=')
      lines.push('POSTHOG_HOST=https://us.i.posthog.com')
      lines.push('NEXT_PUBLIC_POSTHOG_KEY=')
      lines.push('NEXT_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com')
    } else if (stack.analytics === 'plausible') {
      if (lines.length > 0) lines.push('')
      lines.push('# Plausible Cookie-Free Analytics')
      lines.push('NEXT_PUBLIC_PLAUSIBLE_DOMAIN=')
    }
    if (stack.cache === 'upstash-redis') {
      if (lines.length > 0) lines.push('')
      lines.push('# Upstash Serverless Redis (Free Tier: 10,000 commands/day)')
      lines.push('UPSTASH_REDIS_REST_URL=')
      lines.push('UPSTASH_REDIS_REST_TOKEN=')
    }
    if (stack.queue === 'inngest') {
      if (lines.length > 0) lines.push('')
      lines.push('# Inngest Durable Background Functions (Free Tier: 50,000 runs/mo)')
      lines.push('INNGEST_EVENT_KEY=')
      lines.push('INNGEST_SIGNING_KEY=')
    } else if (stack.queue === 'qstash') {
      if (lines.length > 0) lines.push('')
      lines.push('# Upstash QStash Serverless Queue (Free Tier: 500 messages/day)')
      lines.push('QSTASH_TOKEN=')
      lines.push('QSTASH_CURRENT_SIGNING_KEY=')
      lines.push('QSTASH_NEXT_SIGNING_KEY=')
    } else if (stack.queue === 'triggerdev') {
      if (lines.length > 0) lines.push('')
      lines.push('# Trigger.dev Background Jobs (Free Developer Tier)')
      lines.push('TRIGGER_SECRET_KEY=')
    }
    if (stack.billing === 'polar') {
      if (lines.length > 0) lines.push('')
      lines.push('# Polar.sh Merchant of Record Global VAT/GST Billing (no monthly fixed cost)')
      lines.push('POLAR_ACCESS_TOKEN=')
      lines.push('POLAR_WEBHOOK_SECRET=')
      lines.push('POLAR_PRO_PRODUCT_ID=')
    } else if (stack.billing === 'stripe') {
      if (lines.length > 0) lines.push('')
      lines.push('# Stripe Subscriptions & Webhooks (no monthly fixed cost)')
      lines.push('STRIPE_SECRET_KEY=')
      lines.push('STRIPE_WEBHOOK_SECRET=')
      lines.push('STRIPE_PRO_PRICE_ID=')
    } else if (stack.billing === 'lemonsqueezy') {
      if (lines.length > 0) lines.push('')
      lines.push('# Lemon Squeezy Merchant of Record (no monthly fixed cost)')
      lines.push('LEMONSQUEEZY_API_KEY=')
      lines.push('LEMONSQUEEZY_WEBHOOK_SECRET=')
      lines.push('LEMONSQUEEZY_STORE_ID=')
    }
    if (stack.storage === 'cloudflare-r2') {
      if (lines.length > 0) lines.push('')
      lines.push('# Cloudflare R2 Zero-Egress Object Storage (Free Tier: 10 GB/mo + zero egress)')
      lines.push('R2_ACCOUNT_ID=')
      lines.push('R2_ACCESS_KEY_ID=')
      lines.push('R2_SECRET_ACCESS_KEY=')
      lines.push('R2_BUCKET_NAME=')
    } else if (stack.storage === 'uploadthing') {
      if (lines.length > 0) lines.push('')
      lines.push('# UploadThing File Uploads (Free Tier: 2 GB)')
      lines.push('UPLOADTHING_TOKEN=')
    }
    if (stack.ai === 'gemini') {
      if (lines.length > 0) lines.push('')
      lines.push('# Google Gemini Interactions API v1 (@google/genai >= 3.5.0)')
      lines.push('GEMINI_API_KEY=')
      lines.push('GEMINI_MODEL=gemini-4-hydrogen')
    } else if (stack.ai === 'claude') {
      if (lines.length > 0) lines.push('')
      lines.push('# Anthropic Claude Messages API')
      lines.push('ANTHROPIC_API_KEY=')
      lines.push('ANTHROPIC_MODEL=claude-sonnet-4-6')
    } else if (stack.ai === 'chatgpt') {
      if (lines.length > 0) lines.push('')
      lines.push('# OpenAI ChatGPT Responses API')
      lines.push('OPENAI_API_KEY=')
      lines.push('OPENAI_MODEL=gpt-4.1-mini')
    }
    if (stack.messaging === 'slack') {
      if (lines.length > 0) lines.push('')
      lines.push('# Turnkey Slack Operations Hub (run: SLACK_BOT_TOKEN=xoxb-... npx @eggysh/cli@latest slack)')
      lines.push('SLACK_BOT_TOKEN=')
      lines.push('SLACK_OWNER_USER_ID=')
      lines.push('SLACK_CHANNEL_MAP_JSON=')
      lines.push('SLACK_SIGNING_SECRET=')
      lines.push('SLACK_WEBHOOK_URL=')
      lines.push('VERCEL_WEBHOOK_SECRET=')
      lines.push('SENTRY_WEBHOOK_SECRET=')
      lines.push('BETTERSTACK_WEBHOOK_SECRET=')
      lines.push('EGGY_SLACK_BRIDGE_SECRET=')
    } else if (stack.messaging === 'discord') {
      if (lines.length > 0) lines.push('')
      lines.push('# Discord Bot API v10 & Webhooks')
      lines.push('DISCORD_BOT_TOKEN=')
      lines.push('DISCORD_WEBHOOK_URL=')
      lines.push('DISCORD_PUBLIC_KEY=')
    } else if (stack.messaging === 'telegram') {
      if (lines.length > 0) lines.push('')
      lines.push('# Telegram Team ChatOps Bot (@BotFather — Free Forever)')
      lines.push('TELEGRAM_BOT_TOKEN=')
      lines.push('TELEGRAM_DEFAULT_CHAT_ID=')
    }
    if (stack.projectManagement === 'linear') {
      if (lines.length > 0) lines.push('')
      lines.push('# Linear GraphQL Issue & GitOps Sync')
      lines.push('LINEAR_API_KEY=')
      lines.push('LINEAR_TEAM_KEY=')
      lines.push('LINEAR_WEBHOOK_SECRET=')
    } else if (stack.projectManagement === 'notion') {
      if (lines.length > 0) lines.push('')
      lines.push('# Notion REST API (2022-06-28)')
      lines.push('NOTION_API_KEY=')
      lines.push('NOTION_DATABASE_ID=')
    } else if (stack.projectManagement === 'clickup') {
      if (lines.length > 0) lines.push('')
      lines.push('# ClickUp REST API v2')
      lines.push('CLICKUP_API_TOKEN=')
      lines.push('CLICKUP_LIST_ID=')
    } else if (stack.projectManagement === 'jira') {
      if (lines.length > 0) lines.push('')
      lines.push('# Jira Cloud Atlassian REST API v3')
      lines.push('JIRA_SITE_URL=')
      lines.push('JIRA_USER_EMAIL=')
      lines.push('JIRA_API_TOKEN=')
      lines.push('JIRA_PROJECT_KEY=')
    }
    if (stack.containerRegistry === 'docker') {
      if (lines.length > 0) lines.push('')
      lines.push('# Docker Hub & Container Registry')
      lines.push('DOCKERHUB_USERNAME=')
      lines.push('DOCKERHUB_TOKEN=')
      lines.push('DOCKER_REGISTRY=docker.io')
    }

    const activeWa = stack.whatsappGateway ?? (auth.enabled ? 'meta-cloud' : 'none')
    const activeSms = stack.smsGateway ?? (auth.enabled ? 'twilio' : 'none')
    const activeTelegram = stack.telegramGateway ?? 'none'
    const activeRouting = stack.messagingRouting ?? 'geo-smart'
    if (
      activeWa !== 'none' ||
      activeSms !== 'none' ||
      activeTelegram !== 'none'
    ) {
      if (lines.length > 0) lines.push('')
      lines.push(
        '# Unified Global + Regional WhatsApp, Telegram & SMS Security Gateway (Local Dry-Run when blank)'
      )
      lines.push(`MESSAGING_ROUTING_STRATEGY=${activeRouting}`)
      lines.push('MESSAGING_ALLOWED_COUNTRIES=*')
      lines.push('MESSAGING_DAILY_LIMIT=500')
      lines.push('MESSAGING_RESEND_COOLDOWN_SECONDS=60')
    }
    if (activeWa === 'meta-cloud') {
      lines.push('# Meta WhatsApp Cloud API (1k Free Service Msg — Token: https://business.facebook.com/settings/system-users)')
      lines.push('# Paste ONLY WHATSAPP_ACCESS_TOKEN (+ optional WHATSAPP_PUBLIC_NUMBER) and run: node scripts/provision-messaging.mjs')
      lines.push('WHATSAPP_ACCESS_TOKEN=')
      lines.push('WHATSAPP_PUBLIC_NUMBER=')
      lines.push('WHATSAPP_PHONE_NUMBER_ID=')
      lines.push('WHATSAPP_WEBHOOK_VERIFY_TOKEN=')
      lines.push('WHATSAPP_APP_SECRET=')
      lines.push('WHATSAPP_OTP_TEMPLATE_NAME=')
      lines.push('WHATSAPP_OTP_DELIVERY_MODE=auto')
    } else if (activeWa === 'twilio-whatsapp') {
      lines.push('# Twilio WhatsApp Sender (Token: https://console.twilio.com)')
      lines.push('TWILIO_WHATSAPP_FROM=whatsapp:+14155238886')
    }
    if (activeSms === 'twilio' || activeWa === 'twilio-whatsapp') {
      lines.push('# Twilio Global Verify & SMS (Default Non-Indonesia >200 Countries — ~$15 Free Trial — Token: https://console.twilio.com)')
      lines.push('# Paste ONLY TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN; TWILIO_VERIFY_SERVICE_SID (VA...) is auto-created by node scripts/provision-messaging.mjs')
      lines.push('SMS_PROVIDER=twilio')
      lines.push('TWILIO_ACCOUNT_SID=')
      lines.push('TWILIO_AUTH_TOKEN=')
      lines.push('TWILIO_VERIFY_SERVICE_SID=')
      lines.push('TWILIO_FROM_NUMBER=')
    } else if (activeSms === 'telnyx') {
      lines.push('# Telnyx Messaging API v2 (US, Canada & Europe Tier-1 — Free Trial — Token: https://portal.telnyx.com/#/app/api-keys)')
      lines.push('SMS_PROVIDER=telnyx')
      lines.push('TELNYX_API_KEY=')
      lines.push('TELNYX_FROM_NUMBER=')
      lines.push('TELNYX_MESSAGING_PROFILE_ID=')
    } else if (activeSms === 'vonage') {
      lines.push('# Vonage (Nexmo) Global SMS (Europe, UK & APAC — Free Trial — Token: https://dashboard.nexmo.com/settings)')
      lines.push('SMS_PROVIDER=vonage')
      lines.push('VONAGE_API_KEY=')
      lines.push('VONAGE_API_SECRET=')
      lines.push('VONAGE_FROM=Eggy')
    } else if (activeSms === 'aws-sms') {
      lines.push('# AWS End User Messaging / SNS (Zero-Dependency Node 24 SigV4 — Pay-As-You-Go — Token: https://console.aws.amazon.com/iam/home#/security_credentials)')
      lines.push('SMS_PROVIDER=aws-sms')
      lines.push('AWS_SMS_ACCESS_KEY_ID=')
      lines.push('AWS_SMS_SECRET_ACCESS_KEY=')
      lines.push('AWS_SMS_REGION=us-east-1')
      lines.push('AWS_SMS_SENDER_ID=')
    } else if (activeSms === 'zenziva') {
      lines.push('# Zenziva Direct-Bind Indonesia (Default Indonesia #1 +62 Telco — Free Trial — Keys: https://console.zenziva.net)')
      lines.push('SMS_PROVIDER=zenziva')
      lines.push('ZENZIVA_USERKEY=')
      lines.push('ZENZIVA_PASSKEY=')
      lines.push('ZENZIVA_MASKING=false')
    }
    if (activeTelegram === 'telegram-bot') {
      lines.push('# Telegram Bot API (@BotFather — Free Forever — Token: https://t.me/BotFather)')
      lines.push('# Paste ONLY TELEGRAM_BOT_TOKEN; TELEGRAM_BOT_USERNAME, TELEGRAM_WEBHOOK_SECRET & HTTPS setWebhook are auto-provisioned!')
      lines.push('TELEGRAM_PROVIDER=telegram-bot')
      if (stack.messaging !== 'telegram') {
        lines.push('TELEGRAM_BOT_TOKEN=')
        lines.push('TELEGRAM_DEFAULT_CHAT_ID=')
      }
      lines.push('TELEGRAM_BOT_USERNAME=')
      lines.push('TELEGRAM_WEBHOOK_SECRET=')
    } else if (activeTelegram === 'telegram-gateway') {
      lines.push('# Telegram Gateway API (Official Phone-Number OTP — Free Self-Test — Token: https://gateway.telegram.org/account/api)')
      lines.push('TELEGRAM_PROVIDER=telegram-gateway')
      lines.push('TELEGRAM_GATEWAY_TOKEN=')
      lines.push('TELEGRAM_GATEWAY_SENDER_USERNAME=')
    }
    if (
      activeWa === 'custom-webhook' ||
      activeSms === 'custom-webhook' ||
      activeTelegram === 'custom-webhook'
    ) {
      lines.push('# Custom SMS / WhatsApp / Telegram Provider via Signed HTTPS Webhook (MESSAGING_WEBHOOK_SECRET auto-generated if blank)')
      if (activeSms === 'custom-webhook') {
        lines.push('SMS_PROVIDER=custom-webhook')
      }
      if (activeTelegram === 'custom-webhook') {
        lines.push('TELEGRAM_PROVIDER=custom-webhook')
      }
      lines.push('MESSAGING_WEBHOOK_URL=')
      lines.push('MESSAGING_WEBHOOK_SECRET=')
    }
  }

  return lines
}

export function buildFeaturesGuideMarkdown(params: {
  repoName: string
  auth: AuthFeatureConfiguration
  email: EmailFeatureConfiguration
  monitoring?: MonitoringFeatureConfiguration | null
  stack?: WorldClassStackConfiguration | null
  projectType?: EggyProjectType
  workflowMode?: 'app' | 'split-actions' | 'unified-action'
  hasDedicatedPackageWorkflow?: boolean
  domains?: {
    production?: string
    staging?: string
    hotfix?: string
    development?: string
  } | null
}): string {
  const {
    repoName,
    auth,
    email,
    monitoring,
    stack,
    projectType,
    workflowMode,
    hasDedicatedPackageWorkflow,
    domains,
  } = params
  const hasConfiguredStack = Boolean(
    stack && Object.values(stack).some((v) => typeof v === 'string' && v !== 'none')
  )
  if (
    !auth.enabled &&
    email.provider === 'none' &&
    (!monitoring || monitoring.provider === 'none') &&
    !hasConfiguredStack &&
    (projectType === 'cli' || projectType === 'npm-library' || projectType === 'github-action')
  ) {
    const isStandaloneWorkflow =
      workflowMode === 'split-actions' || workflowMode === 'unified-action'
    const usesDedicatedPackageWorkflow =
      projectType !== 'github-action' &&
      (!isStandaloneWorkflow || Boolean(hasDedicatedPackageWorkflow))
    const releaseWorkflowFile = usesDedicatedPackageWorkflow ? 'package.yml' : 'release.yml'
    const releaseWorkflowPath = `.github/workflows/${releaseWorkflowFile}`
    const activeWorkflowsGlob =
      projectType === 'github-action'
        ? isStandaloneWorkflow
          ? '.github/workflows/{ci,codeql,release}.yml'
          : '.github/workflows/{ci,codeql}.yml'
        : isStandaloneWorkflow && hasDedicatedPackageWorkflow
          ? '.github/workflows/{ci,codeql,package,release}.yml'
          : `.github/workflows/{ci,codeql,${releaseWorkflowFile.replace(/\.yml$/, '')}}.yml`
    return [
      `# Zero-Cost Repository QA & Release Setup — \`${repoName}\``,
      '',
      `1. **GitHub CLI Authentication (\`$0\`):**`,
      '   - Run `gh auth login` (or export `GH_TOKEN` / `GITHUB_TOKEN` in CI — never pass tokens via CLI arguments).',
      '2. **Eggy GitHub App (`https://github.com/apps/eggysh`), CodeRabbit (`Free`), & Codecov (`Free`):**',
      `   - Keep \`.github/eggy.json\`, \`.coderabbit.yaml\`, \`codecov.yml\`, and \`${activeWorkflowsGlob}\` active.`,
      `3. **Release Distribution (\`${projectType}\` — Zero Local GPG & No Web Domain Required):**`,
      projectType === 'github-action'
        ? isStandaloneWorkflow
          ? `   - Releases publish cloud SSH-signed annotated SemVer tags (\`vX.Y.Z\` + floating \`vX.Y\` / \`vX\`, green \`Verified\` on \`/releases\` and \`/tags\` via \`api.eggy.sh\`, zero local user GPG), SLSA-attested archives, and GitHub Releases via \`${releaseWorkflowPath}\`. Keep \`action.yml\` free of punctuation stripped by GitHub Marketplace (such as \`&\`).`
          : '   - Releases publish cloud SSH-signed annotated SemVer tags (`vX.Y.Z` + floating `vX.Y` / `vX`, green `Verified` on `/releases` and `/tags` via `api.eggy.sh`, zero local user GPG) and GitHub Releases via the Eggy GitHub App (`.github/eggy.json`). Keep `action.yml` free of punctuation stripped by GitHub Marketplace (such as `&`).'
        : `   - **Cloud-Signed Annotated Tags (Zero Local GPG):** Releases mint cloud SSH-signed annotated SemVer & floating tags via \`api.eggy.sh\` so \`/releases\` and \`/tags\` display green \`Verified\` automatically.\n   - **Tokenless \`npmjs.com\` OIDC Direct Publishing (1-Time CLI Setup, Forever Automated):** Releases publish attested packages via \`${releaseWorkflowPath}\` (\`actions/attest\` + \`npm publish\`, no web domain required). Run \`eggy npm trust\` once on Day 0 (automatically handles \`npm login\`, initial \`0.0.1\` bootstrap if \`404\`, and \`npm trust github ... --allow-publish --allow-stage-publish -y\` — zero manual \`npmjs.com/.../access\` browser clicks and zero static \`NPM_TOKEN\`). Direct \`--allow-publish\` is safeguarded by Eggy's 0-bypass signed \`main\` Ruleset and 40-char SHA-pinned workflows; teams preferring manual per-release 2FA can opt into \`eggy npm trust --staged-only\` + \`eggy npm approve\`.`,
      '4. **Mandatory 3rd-Party Secret Storage Policy (`eggy/SECRET_ENV_POLICY.md`):**',
      '   - Always store tokens, API keys, and webhook secrets in encrypted GitHub Actions Secrets (`gh secret set` via `stdin`), Vercel `type: "sensitive"` (isolated `["production"]`), and `0600` local `.env*` — never plaintext variables or CLI flags.',
      '',
    ].join('\n')
  }
  const sections: string[] = [
    `# Authentication, Email & Monitoring Integration Guide — \`${repoName}\``,
    '',
    '> **Mandatory 3rd-Party Secret Storage Policy (`eggy/SECRET_ENV_POLICY.md`):** Every server secret, API key, token, webhook secret, and database URL (`POSTHOG_PROJECT_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY`, `*_WEBHOOK_SECRET`, `*_CLIENT_SECRET`, `DATABASE_URL`) MUST ALWAYS be stored as private/Sensitive/Secret (`eggy vercel env set`, `gh secret set`, Coolify `is_shown_once: true`, Cloudflare `secret_text`, Supabase `secrets set`, Expo EAS `--visibility secret`, Netlify `is_secret: true`) — NEVER readable `encrypted`/`plain` or `NEXT_PUBLIC_*`.',
    '',
    'This repository was scaffolded with configurable Authentication, Email, and Observability presets managed by Eggy Studio.',
    ...(domains?.production
      ? [
          '',
          `- **Configured Stage Domains:** Production \`https://${domains.production}\`${domains.staging ? ` · Staging \`https://${domains.staging}\`` : ''}${domains.hotfix ? ` · Hotfix \`https://${domains.hotfix}\`` : ''}${domains.development ? ` · Development \`https://${domains.development}\`` : ''}.`,
        ]
      : []),
  ]

  if (auth.enabled) {
    const methods: string[] = []
    if (auth.googleOAuth) {
      methods.push('**Sign in / Sign up with Google** (Default on all OS/agents — OIDC / OAuth 2.0 + PKCE `S256` at `/auth/google/callback`)')
    }
    if (auth.appleOAuth) {
      methods.push('**Sign in / Sign up with Apple** (Default on Apple User-Agents: macOS/iOS/iPadOS — Apple OIDC + `form_post` + PKCE at `/auth/apple/callback`)')
    }
    if (auth.microsoftOAuth) {
      methods.push('**Sign in / Sign up with Microsoft** (Default on Microsoft/Windows User-Agents — Microsoft Identity Platform v2.0 OIDC + PKCE `S256` at `/auth/microsoft/callback`)')
    }
    const extraMethodSpecs: Array<[boolean, string, string]> = [
      [auth.metaOAuth, 'Meta (Facebook)', 'meta'],
      [auth.githubOAuth, 'GitHub', 'github'],
      [auth.gitlabOAuth, 'GitLab', 'gitlab'],
      [auth.bitbucketOAuth, 'Bitbucket', 'bitbucket'],
      [auth.linkedinOAuth, 'LinkedIn', 'linkedin'],
      [auth.slackOAuth, 'Slack', 'slack'],
      [auth.discordOAuth, 'Discord', 'discord'],
      [auth.xOAuth, 'X (Twitter)', 'x'],
      [auth.amazonOAuth, 'Amazon', 'amazon'],
      [auth.figmaOAuth, 'Figma', 'figma'],
      [auth.vercelOAuth, 'Vercel', 'vercel'],
    ]
    for (const [isEnabled, label, slug] of extraMethodSpecs) {
      if (isEnabled) {
        methods.push(`**Sign in / Sign up with ${label}** (Official monochrome brand icon + OAuth 2.0 at \`/auth/${slug}/callback\`)`)
      }
    }
    if (auth.passkeys) {
      methods.push(
        '**Passkeys (WebAuthn / FIDO2 — NIST AAL3, 100% Auto-Provisioned)** (1-tap passwordless sign-in on `/login`, Touch ID / Face ID / Windows Hello / YubiKey registration & inline rename on `/profile`, 2FA step-up verification, automatic `localhost` vs custom-domain RP ID resolution, and `GET /.well-known/webauthn` Related Origins — **zero external API keys required**)'
      )
    }
    if (auth.mfaTotp) {
      methods.push(
        '**Profile MFA Authenticator App (RFC 6238 TOTP + 10 Keyed HMAC-SHA256 Recovery Codes, 100% Auto-Provisioned)** (zero-leak local ISO/IEC 18004 SVG QR enrollment on `/profile`, AES-256-GCM envelope-encrypted TOTP secret with zero-downtime key rotation, atomic cross-session TOTP step replay guard, 10 single-use keyed HMAC-SHA256 backup codes, and zero-click 6-digit auto-verify — **zero external API keys required**)'
      )
    }
    if (auth.credentials) {
      methods.push(
        auth.allowUsernameLogin
          ? 'Email **or Username** + Password (`scrypt` key derivation, timing-safe comparison)'
          : 'Email + Password (`scrypt` key derivation, timing-safe comparison)'
      )
    }
    if (auth.passwordReset) {
      methods.push('**Forgot & Reset Password** (single-use SHA-256 hashed tokens expiring in 30 minutes)')
    }

    sections.push(
      '',
      '---',
      '',
      '## 1. Authentication, Passkeys & Profile MFA Configuration',
      '',
      '- **Zero-Touch Automated Provisioning (`node scripts/provision-auth-mfa.mjs` & 1-Click Vercel Sync):** Run `node scripts/provision-auth-mfa.mjs` once (or click **Sync to Vercel** in `/integrations`). Eggy automatically generates & persists 256-bit cryptographic `AUTH_SECRET` and `ENCRYPTION_MASTER_KEY`, auto-derives `TOTP_ISSUER`, `WEBAUTHN_RP_NAME`, `WEBAUTHN_RP_ID`, and `WEBAUTHN_RELATED_ORIGINS` (`GET /.well-known/webauthn`), and prints 1-click official console links **only** for optional external tokens ([Cloudflare Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile), [GitHub OAuth](https://github.com/settings/developers), [Google Cloud Credentials](https://console.cloud.google.com/apis/credentials)).',
      '- **Zero-Touch 14-Provider Social Auth Provisioning (`node scripts/provision-oauth.mjs`, Auto-PKCE & Auto-Apple `ES256`):** Paste only the provider `*_CLIENT_ID` + `*_CLIENT_SECRET` (or drop Apple\'s `AuthKey_<KEY_ID>.p8` file) into `.env` and run `node scripts/provision-oauth.mjs`. Eggy auto-resolves `/auth/<provider>/callback` across `localhost` and custom HTTPS domains (automatically clearing stale `localhost` overrides in production), auto-encodes Apple `.p8` keys and dynamically synthesizes/rotates `ES256` `client_secret` JWTs at runtime forever (eliminating Apple\'s 180-day secret expiry) with cached Apple JWKS `RS256` `id_token` verification, binds `intent: \'login\' | \'link\'` + `linkUserId` + OIDC `nonce` inside HMAC-SHA256 PKCE state (preventing OAuth Account-Linking CSRF while supporting Apple cross-site `form_post` linking), enforces strict provider email-verification checks (`nOAuth` / `xms_edov`, `confirmed_at`, `verified`, `email_verified`, `is_confirmed`) before email auto-merge, encrypts linked OAuth identities at rest (`AES-256-GCM` + `HMAC-SHA256` subject index), prompts brand-new social signups with an optional password dialog (`"Save Password"` / `"Do It Later"`), and provides 1-click **Get Keys** + **Copy Callback** buttons for all 14 Developer Consoles.',
      '- **Session Architecture:** Opaque 256-bit random tokens stored hashed (SHA-256) in the database/cache and delivered via `HttpOnly; SameSite=Lax` cookies with same-origin CSRF enforcement and synchronous double-submit prevention.',
      '- **Enabled Sign-In & Account Security Methods:**',
      ...methods.map((m) => `  - ${m}`)
    )
  }

  if (email.provider === 'resend') {
    sections.push(
      '',
      '---',
      '',
      `## ${auth.enabled ? '2' : '1'}. Resend Email Setup (${email.plan === 'free' ? 'Free Tier Recommended Preset' : 'Pro Plan'})`,
      '',
      email.plan === 'free'
        ? '- **Plan Quota:** Resend **Free Plan** (3,000 emails/month, 100 emails/day, 1 custom domain).'
        : '- **Plan:** Resend **Pro Plan**.',
      email.sandboxSenderUntilDomainReady
        ? '- **Pre-Domain Sandbox Mode (Ready Immediately):** Uses `onboarding@resend.dev` before a custom domain is purchased. Outbound test emails work right away to your Resend account email and Resend sandbox test addresses (`delivered@resend.dev`, `bounced@resend.dev`, `complained@resend.dev`).'
        : '- **Custom Domain Sender:** Verify SPF, DKIM, and DMARC DNS records in the Resend dashboard for your custom domain.',
      ...(email.outbound
        ? [
            '- **Outbound Best Practices Enforced:** Every `POST https://api.resend.com/emails` call sends an `Idempotency-Key`, both `html` and plain-text `text` bodies, and `X-Entity-Ref-ID` headers to prevent unwanted thread collapsing.',
          ]
        : []),
      ...(email.inboundWebhook
        ? [
            '- **Inbound Receiving & Webhooks (`/api/email/webhook`):** Uses Resend Receiving (`<anything>@<team-id>.resend.app` works free without a custom domain, or `@inbound.yourdomain.com` later) with constant-time Svix `whsec_...` HMAC-SHA256 verification (`svix-id`, `svix-timestamp`, `svix-signature`).',
          ]
        : []),
      '',
      '### Upgrading Later When You Purchase a Custom Domain',
      '',
      '1. Add your domain in **Resend Dashboard -> Domains** and publish the generated `MX` / `TXT` (SPF + DKIM) and `_dmarc` DNS records.',
      '2. Update `RESEND_FROM_EMAIL="Your Brand <noreply@example.com>"` (and optional `RESEND_INBOUND_FORWARD_TO="you@example.com"` to forward all inbound emails). No code changes are required.'
    )
  }

  if (monitoring && monitoring.provider !== 'none') {
    const stepNum = (auth.enabled ? 1 : 0) + (email.provider === 'resend' ? 1 : 0) + 1
    sections.push(
      '',
      '---',
      '',
      `## ${stepNum}. Monitoring & Observability Setup (${monitoring.provider === 'sentry' ? `Sentry ${monitoring.plan === 'free' ? 'Developer Free Plan' : 'Team Plan'} + W3C OpenTelemetry` : 'OpenTelemetry OTLP'})`,
      '',
      ...(monitoring.provider === 'sentry'
        ? [
            monitoring.plan === 'free'
              ? '- **Plan Quota:** Sentry **Developer Free Plan** (5,000 errors/month, 10,000 performance spans/month, 50 replays/month).'
              : '- **Plan:** Sentry **Team Plan** (custom error/span quota, multi-project alerts & Slack/GitHub integrations).',
            '- **Strict Zero-PII & Secret Scrubbing (`sendDefaultPii: false`):** Never transmit cookies, `Authorization` headers, `ghp_*` / `ghs_*` / `sk_live_*` / `whsec_*` / `re_*` secrets, or PEM keys to telemetry endpoints.',
            '- **Quick Activation:** Create a project at `https://sentry.io`, copy the Client Key (DSN), and set `SENTRY_DSN` (plus `NEXT_PUBLIC_SENTRY_DSN` for browser boundaries) in your deployment environment.',
          ]
        : [
            '- **Vendor-Neutral OTLP Export:** Point `OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_EXPORTER_OTLP_HEADERS` at Grafana Cloud, Axiom, Honeycomb, or Better Stack.',
          ]),
      ...(monitoring.performanceTracing
        ? [
            '- **Distributed Tracing (`traceparent`):** Propagate W3C Trace Context (`00-<traceId>-<spanId>-<flags>`) alongside `X-Request-Id` across Next.js UI, NestJS API, and background webhooks.',
          ]
        : []),
      ...(monitoring.uptimeHealthCheck
        ? [
            '- **Uptime & Public Status Page Readiness:** Connect Better Stack (`https://betterstack.com`, Free 10 monitors + public `status.<yourdomain>`) or Checkly to `GET /api/health`.',
          ]
        : [])
    )
  }

  if (params.stack) {
    const s = params.stack
    const extraBullets: string[] = []
    if (s.botProtection === 'turnstile') {
      extraBullets.push(
        '- **Cloudflare Turnstile (Unlimited Free Anti-Bot):** Create a widget at `https://dash.cloudflare.com/?to=/:account/turnstile` and set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` (server verification blueprint ready in `eggy/scaffolding/integrations-blueprint.ts`).'
      )
    }
    if (s.uptime !== 'none') {
      extraBullets.push(
        `- **Uptime & Public Status Page (\`${s.uptime}\` Free Tier):** Point your 60-second HTTP monitor at \`GET /api/health\` and publish \`status.<yourdomain>\`.`
      )
    }
    if (s.analytics !== 'none') {
      extraBullets.push(
        `- **Privacy-First Product Analytics (\`${s.analytics}\` Free Tier):** ${s.analytics === 'posthog' ? 'Create a free PostHog project (1,000,000 events/mo), set `POSTHOG_PROJECT_API_KEY`, and keep `$ip: null` zero-PII mode active.' : `Configure \`${s.analytics}\` cookie-free web analytics.`}`
      )
    }
    if (s.cache === 'upstash-redis') {
      extraBullets.push(
        '- **Upstash Serverless Redis (Free Tier: 10,000 cmd/day):** Create a Redis database at `https://console.upstash.com` and populate `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`.'
      )
    }
    if (s.queue !== 'none') {
      extraBullets.push(
        `- **Durable Background Jobs (\`${s.queue}\` Free Tier):** Offload webhooks, emails, and long-running AI/report jobs outside serverless HTTP timeouts.`
      )
    }
    if (s.billing !== 'none') {
      extraBullets.push(
        `- **Global SaaS Billing (\`${s.billing}\` — no monthly fixed cost):** ${s.billing === 'polar' ? 'Polar.sh acts as Merchant of Record (handling global VAT/GST automatically). Set `POLAR_ACCESS_TOKEN` & `POLAR_WEBHOOK_SECRET` and verify webhooks with `verifyStandardWebhookHmac` in `eggy/scaffolding/integrations-blueprint.ts`.' : `Configure \`${s.billing}\` API key & constant-time HMAC webhook secret.`}`
      )
    }
    if (s.storage !== 'none') {
      extraBullets.push(
        `- **Object & Media Storage (\`${s.storage}\` Free Tier):** ${s.storage === 'cloudflare-r2' ? 'Cloudflare R2 gives 10 GB/mo free and zero egress fees forever; generate direct upload/download URLs via `presignCloudflareR2Url` in `eggy/scaffolding/integrations-blueprint.ts`.' : `Configure \`${s.storage}\` bucket credentials.`}`
      )
    }
    if (s.e2e === 'playwright') {
      extraBullets.push(
        '- **Playwright End-to-End Testing (Open Source):** Copy `eggy/scaffolding/playwright.config.ts` to root when ready and run `pnpm add -D @playwright/test`.'
      )
    }
    const resolvedWa = s.whatsappGateway ?? (auth.enabled ? 'meta-cloud' : 'none')
    if (resolvedWa === 'meta-cloud') {
      extraBullets.push(
        '- **Meta WhatsApp Cloud API (Auto-Provisioned — 1,000 Free Service Messages/mo):** Open [Meta System Users](https://business.facebook.com/settings/system-users) (or [Meta Apps](https://developers.facebook.com/apps)), paste **only** `WHATSAPP_ACCESS_TOKEN` (+ optional `WHATSAPP_PUBLIC_NUMBER` if your Meta account owns multiple numbers), and run `node scripts/provision-messaging.mjs` (or click **Save & Verify Live API** in `/integrations`). Eggy automatically discovers `WHATSAPP_PHONE_NUMBER_ID`, normalizes `WHATSAPP_PUBLIC_NUMBER`, and generates a cryptographic `WHATSAPP_WEBHOOK_VERIFY_TOKEN`!'
      )
    }
    const resolvedSms = s.smsGateway ?? (auth.enabled ? 'twilio' : 'none')
    if (resolvedSms === 'zenziva') {
      extraBullets.push(
        '- **Zenziva Direct-Bind SMS (`+62` Indonesia Default — Free Trial Credit, No Monthly Fixed Cost):** Open [Zenziva Console API Settings](https://console.zenziva.net) (includes starter trial credit without credit card or PT/CV documents), paste `ZENZIVA_USERKEY` + `ZENZIVA_PASSKEY`, and run `node scripts/provision-messaging.mjs` to verify live balance.'
      )
    } else if (resolvedSms === 'twilio') {
      extraBullets.push(
        '- **Twilio Global Verify & SMS (Auto-Provisioned Global Non-Indonesia Default >200 Countries — `~$15` Free Trial Credit, No Monthly Fixed Cost):** Open [Twilio Console](https://console.twilio.com), paste **only** `TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN`, and run `node scripts/provision-messaging.mjs` (or click **Save & Verify Live API** in `/integrations`). Eggy **automatically discovers or creates your Twilio Verify Service (`TWILIO_VERIFY_SERVICE_SID = VA...`)** with zero monthly phone-number rental fee!'
      )
    } else if (resolvedSms === 'custom-webhook') {
      extraBullets.push(
        '- **Custom SMS Provider (Auto-Provisioned `HMAC-SHA256` Signed Webhook):** Connect any custom SMS gateway (Infobip, Bird, Plivo, MSG91, Citcall, Fazpass, or internal telco gateway) by setting `MESSAGING_WEBHOOK_URL` — `node scripts/provision-messaging.mjs` automatically generates a 32-byte `whsec_...` `MESSAGING_WEBHOOK_SECRET` if left blank.'
      )
    } else if (resolvedSms !== 'none') {
      extraBullets.push(
        `- **SMS Security Gateway (\`${resolvedSms}\` — Free Trial, No Monthly Fixed Cost):** Populate the \`${resolvedSms.toUpperCase()}\` token in \`.env\` and run \`node scripts/provision-messaging.mjs\` (local development works immediately via built-in dry-run mode while blank).`
      )
    }
    const resolvedTelegram = s.telegramGateway ?? 'none'
    if (resolvedTelegram === 'telegram-bot') {
      extraBullets.push(
        '- **Telegram Bot API (Auto-Provisioned `@BotFather` Default — Free Forever Alerts & 2FA):** Open [@BotFather on Telegram](https://t.me/BotFather) -> `/newbot` -> paste **only** `TELEGRAM_BOT_TOKEN` and run `node scripts/provision-messaging.mjs`. Eggy automatically detects `TELEGRAM_BOT_USERNAME` via `getMe`, generates `TELEGRAM_WEBHOOK_SECRET`, and registers `POST /webhooks/telegram` when `APP_URL` is HTTPS (while working out-of-the-box on `localhost:3000` without ngrok/tunnels!). You can also add [Telegram Gateway Token](https://gateway.telegram.org/account/api) (`TELEGRAM_GATEWAY_TOKEN`) for direct E.164 phone-number OTPs.'
      )
    } else if (resolvedTelegram === 'telegram-gateway') {
      extraBullets.push(
        '- **Telegram Gateway API (Official Direct Phone-Number OTP — Free Self-Test, No Monthly Fixed Cost):** Open [Telegram Gateway API Settings](https://gateway.telegram.org/account/api), paste **only** `TELEGRAM_GATEWAY_TOKEN`, and run `node scripts/provision-messaging.mjs` to deliver 6-digit verification codes directly to any E.164 phone number inside Telegram (combine with [@BotFather](https://t.me/BotFather) `TELEGRAM_BOT_TOKEN` so users can also connect your branded bot for instant alerts!).'
      )
    }
    if (s.messaging === 'slack') {
      extraBullets.push(
        '- **Slack Operations Hub (`eggy slack` — Zero-PII, Zero-OTP 24-Channel Provisioner):** Pick a clean brand workspace URL without `-org` (`https://<brand>.slack.com`), create your workspace-internal Slack App from `slack/<repo>-ops-app-manifest.json` at `https://api.slack.com/apps?new_app=1` (with `incoming-webhook` enabled and zero `(local)` suffix), and run `SLACK_BOT_TOKEN=xoxb-... npx @eggysh/cli@latest slack --test-ping`. Eggy automatically creates all 24 clean unprefixed channels (`#executive`, `#github`, `#ci`, `#releases`, `#vercel`, ...) or 8 with `--preset compact` protected by the 3-Tier Smart Collision Guard (`--on-conflict prefix-conflict|reuse|prefix-all`, `--rename-legacy-prefix`), auto-mounts `/api/webhooks/slack-bridge/[provider]`, `/api/slack/status`, and `/api/cron/integrations-watchdog`, registers GitHub/Resend/Vercel webhooks, and syncs secrets privately as `type: "sensitive"` per `eggy/SECRET_ENV_POLICY.md`.'
      )
    }
    if (extraBullets.length > 0) {
      sections.push(
        '',
        '---',
        '',
        '## World-Class Stack Activation Checklist',
        '',
        ...extraBullets
      )
    }
  }

  sections.push('')
  return sections.join('\n')
}
