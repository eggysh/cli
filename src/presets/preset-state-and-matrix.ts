/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  CREATE_PAYMENT_GATEWAYS,
  CREATE_PROGRAMMING_LANGUAGES,
  ZERO_DOMAIN_FALLBACK_MODES,
  type BackendDatabase,
  type EggyCreateArchitecturePresetId,
  type EggyCreateDatabaseEngine,
  type EggyCreateDatabaseOrm,
  type EggyCreateDatabaseProvider,
  type EggyCreatePaymentGatewayId,
  type EggyCreateProdSubdomainMode,
  type EggyCreateProgrammingLanguageId,
  type EggyProjectType,
  type ShadcnTemplate,
  type ZeroDomainFallbackMode,
} from '../enums/index.js'
import { GitOpsError } from '../gitops.js'
import { buildSslipDomainFromIp } from '../scaffolding.js'
import { createDefaultShadcnConfiguration } from '../shadcn-preset.js'
import {
  MAX_PAYMENT_GATEWAYS,
  PRIMARY_PROJECT_TYPE_CATALOG,
  type CompatibleBackendDatabaseOptions,
  type CompatibleCreateDatabaseOptions,
  type EggyCreateAdditionalDatabase,
  type EggyCreateCustomLayers,
  type EggyCreateDomainSubdomainConfig,
  type EggyCreateGovernanceSelection,
  type EggyCreateNotificationSelection,
  type EggyCreatePhoneChannelSelection,
  type EggyCreatePhoneProviderSelection,
  type EggyCreatePresetState,
  type EggyCreateSurfaceSelection,
  type EggyCreateThirdPartySelection,
} from './preset-catalogs.js'
import { getPublicSuffixLabelCount, normalizeHostToAscii } from './public-suffix-list.js'

export { ZERO_DOMAIN_FALLBACK_MODES, type ZeroDomainFallbackMode }

/**
 * Returns strictly valid Database Cloud Host (`databaseProvider`) and Framework / Data Layer / ORM (`orm`)
 * options for the given backend Database Engine (`database`), 100% aligned with `validateBackendConfiguration`.
 */
export function getCompatibleBackendDatabaseOptions(
  database: BackendDatabase
): CompatibleBackendDatabaseOptions {
  switch (database) {
    case 'postgres':
      return {
        providers: ['supabase', 'neon', 'railway', 'rds', 'cloud-sql', 'self-hosted'],
        defaultProvider: 'supabase',
        orms: ['prisma', 'drizzle', 'typeorm'],
        defaultOrm: 'prisma',
      }
    case 'mongodb':
      return {
        providers: ['mongodb-atlas', 'railway', 'self-hosted'],
        defaultProvider: 'mongodb-atlas',
        orms: ['prisma', 'mongoose', 'typeorm'],
        defaultOrm: 'prisma',
      }
    case 'mysql':
      return {
        providers: ['railway', 'rds', 'cloud-sql', 'self-hosted'],
        defaultProvider: 'railway',
        orms: ['prisma', 'drizzle', 'typeorm'],
        defaultOrm: 'prisma',
      }
    case 'sqlite':
      return {
        providers: ['self-hosted'],
        defaultProvider: 'self-hosted',
        orms: ['prisma', 'drizzle', 'typeorm'],
        defaultOrm: 'prisma',
      }
    case 'cockroachdb':
      return {
        providers: ['railway', 'self-hosted'],
        defaultProvider: 'railway',
        orms: ['prisma', 'typeorm'],
        defaultOrm: 'prisma',
      }
    case 'sqlserver':
      return {
        providers: ['rds', 'cloud-sql', 'self-hosted'],
        defaultProvider: 'rds',
        orms: ['prisma', 'typeorm'],
        defaultOrm: 'prisma',
      }
    case 'redis':
      return {
        providers: ['upstash-redis', 'redis-cloud', 'railway', 'self-hosted'],
        defaultProvider: 'upstash-redis',
        orms: ['ioredis', 'upstash-sdk', 'node-redis'],
        defaultOrm: 'ioredis',
      }
    case 'none':
    default:
      return {
        providers: ['none'],
        defaultProvider: 'none',
        orms: ['none'],
        defaultOrm: 'none',
      }
  }
}

/**
 * Extended multi-engine compatibility matrix for `/create` supporting `redis`
 * alongside SQL & MongoDB engines.
 */
export function getCompatibleCreateDatabaseOptions(
  engine: EggyCreateDatabaseEngine
): CompatibleCreateDatabaseOptions {
  return getCompatibleBackendDatabaseOptions(engine)
}

export function resolveVercelFrameworkSlugForTemplate(
  hasWebFrontend: boolean,
  webFramework: ShadcnTemplate
): 'nextjs' | 'vite' | 'astro' | null {
  if (!hasWebFrontend) return null
  switch (webFramework) {
    case 'next':
      return 'nextjs'
    case 'vite':
      return 'vite'
    case 'astro':
      return 'astro'
    case 'start':
    case 'react-router':
    case 'laravel':
    default:
      // Return null so Vercel REST API v10 safely auto-detects from package.json without HTTP 400
      return null
  }
}

export function resolveMappedProjectTypeForArchitecture(
  architecture: EggyCreateArchitecturePresetId,
  customLayers: EggyCreateCustomLayers
): EggyProjectType {
  if (architecture !== 'custom') {
    const found = PRIMARY_PROJECT_TYPE_CATALOG.find((p) => p.id === architecture)
    return found ? found.mappedProjectType : 'fullstack'
  }
  if (customLayers.desktopApp) return 'desktop'
  if (customLayers.mobileApp) return 'mobile'
  if (customLayers.webFrontend && customLayers.backendApi) return 'fullstack'
  if (customLayers.webFrontend) return 'web-frontend'
  if (customLayers.backendApi) return 'backend'
  if (customLayers.publishPackage) return 'cli'
  if (customLayers.dockerImage) return 'docker'
  if (customLayers.githubApp) return 'github-app'
  if (customLayers.githubAction) return 'github-action'
  return 'general'
}

export function createDefaultCustomLayers(): EggyCreateCustomLayers {
  return {
    webFrontend: true,
    backendApi: true,
    mobileApp: false,
    desktopApp: false,
    publishPackage: false,
    dockerImage: false,
    githubApp: false,
    githubAction: false,
    customStack: false,
    useShadcn: true,
    useTailwind: true,
    webFramework: 'next',
    useNestJs: true,
    mobileFramework: 'expo',
    mobilePlatforms: 'both',
    desktopFramework: 'tauri',
    shellMode: 'webview',
    programmingLanguages: ['typescript'],
    customProgrammingLanguages: [],
  }
}

export function createDefaultCustomProjectLayers(
  base?: Partial<EggyCreateCustomLayers>
): EggyCreateCustomLayers {
  return {
    ...createDefaultCustomLayers(),
    ...(base ?? {}),
    webFrontend: true,
    backendApi: true,
    mobileApp: true,
    desktopApp: true,
    publishPackage: false,
    dockerImage: false,
    githubApp: false,
    githubAction: false,
    customStack: false,
  }
}

export function architectureContainsFullstack(
  architecture: EggyCreateArchitecturePresetId,
  customLayers?: Pick<EggyCreateCustomLayers, 'webFrontend' | 'backendApi'>
): boolean {
  return (
    architecture === 'fullstack' ||
    (architecture === 'custom' &&
      Boolean(customLayers?.webFrontend && customLayers?.backendApi))
  )
}

export function createDefaultDomainSubdomainConfig(): EggyCreateDomainSubdomainConfig {
  return {
    rootDomain: '',
    prodSubdomainMode: 'root',
    prodCustomSubdomain: 'app',
    enableStaging: true,
    stagingSubdomain: 'stg',
    enableHotfix: true,
    hotfixSubdomain: 'hot',
    enableDev: true,
    devSubdomain: 'dev',
    enableApi: true,
    apiSubdomain: 'api',
    enableBackoffice: true,
    backofficeSubdomain: 'backoffice',
    enableCoolify: true,
    coolifySubdomain: 'coolify',
    additionalSubdomains: [],
  }
}

export function createDefaultSurfaceSelection(): EggyCreateSurfaceSelection {
  return {
    landingPage: true,
    authPages: true,
    dashboard: true,
    profile: true,
    cookieDialog: true,
    backoffice: true,
  }
}

export function createDefaultPhoneChannelSelection(): EggyCreatePhoneChannelSelection {
  return {
    whatsapp: true,
    sms: true,
    telegram: false,
  }
}

export function createDefaultNotificationSelection(): EggyCreateNotificationSelection {
  return {
    inAppCenter: true,
    webPushVapid: true,
    emailAlerts: true,
    desktopIpc: false,
    realtimeTransport: 'sse-builtin',
  }
}

export function createDefaultPhoneProviderSelection(): EggyCreatePhoneProviderSelection {
  return {
    routing: 'geo-smart',
    whatsappGateway: 'meta-cloud',
    smsGateway: 'auto',
    telegramGateway: 'telegram-bot',
    securityAlerts: false,
    backupMfa: false,
    releaseAlerts: false,
  }
}

export function createDefaultGovernanceSelection(): EggyCreateGovernanceSelection {
  return {
    accountType: 'personal',
    workflowMode: 'app',
    eggyAppSlug: 'eggysh',
    hashAlgorithm: 'sha-1',
    mainBranch: 'main',
    devBranch: 'dev',
    releaseBranch: 'release/v*',
    hotfixBranch: 'hotfix/v*',
    syncFloatingTags: true,
    publishGithubPackages: true,
    commitMessage: 'chore: init commit',
    commitDescription: 'Initial commit.',
    botAssignee: '',
    brokerUrl: 'https://api.eggy.sh',
    revokeOnPost: true,
    coolifyNetworkSecurity: 'tailscale',
    coolifyIngress: 'traefik',
    coolifySshUser: 'root',
    coolifySshPort: 22,
  }
}

export function createDefaultPaymentGatewaySelection(): EggyCreatePaymentGatewayId[] {
  return []
}

export function createDefaultThirdPartySelection(): EggyCreateThirdPartySelection {
  return {
    coderabbit: true,
    codecov: true,
    merger: 'builtin',
    resend: true,
    monitoring: 'sentry',
    turnstile: true,
    uptime: 'betterstack',
    analytics: 'posthog',
    cache: true,
    queue: 'inngest',
    billing: 'polar',
    storage: 'cloudflare-r2',
    e2e: true,
    aiSdk: 'none',
    chatops: 'none',
    projectManagement: 'none',
    containerRegistry: 'none',
    coderabbitPlan: 'free',
    coderabbitReviewDrafts: false,
    codecovPlan: 'free',
    codecovUseOidc: true,
    codecovPatchTarget: 80,
    resendPlan: 'free',
    resendOutbound: true,
    resendInbound: true,
    resendSandbox: true,
    monitoringPlan: 'free',
    monitoringTracing: true,
    monitoringHealthCheck: true,
  }
}

export function createDefaultEggyCreatePresetState(): EggyCreatePresetState {
  return {
    version: 1,
    architecture: 'fullstack',
    customLayers: createDefaultCustomLayers(),
    shadcn: createDefaultShadcnConfiguration(),
    defaultTheme: 'dark',
    deployment: {
      target: 'vercel',
      coolifyProvider: 'google-cloud',
      coolifyRegion: 'us-west1',
      provisionVm: true,
      nestjsMau: false,
      nestjsDevtools: false,
      nestjsObserve: false,
    },
    database: {
      engine: 'postgres',
      provider: 'supabase',
      orm: 'prisma',
      monorepo: true,
      strict: true,
    },
    additionalDatabases: [],
    domainConfig: createDefaultDomainSubdomainConfig(),
    phoneChannels: createDefaultPhoneChannelSelection(),
    phoneProviders: createDefaultPhoneProviderSelection(),
    socialProviders: ['google', 'apple', 'microsoft'],
    additionalAuth: {
      passkeys: true,
      mfaTotp: true,
      credentials: true,
      allowUsernameLogin: false,
      passwordReset: true,
    },
    surfaces: createDefaultSurfaceSelection(),
    notifications: createDefaultNotificationSelection(),
    paymentGateways: createDefaultPaymentGatewaySelection(),
    thirdParties: createDefaultThirdPartySelection(),
    governance: createDefaultGovernanceSelection(),
  }
}

export function buildRecommendedInitialAiPrompt(params: {
  repoName: string
  architecture: EggyCreateArchitecturePresetId
  shadcnPresetCode?: string
  useShadcn?: boolean
  databases?: string[]
  surfaces?: EggyCreateSurfaceSelection
  notifications?: EggyCreateNotificationSelection
  paymentGateways?: readonly EggyCreatePaymentGatewayId[]
}): string {
  const repo = params.repoName.trim() || 'my-app'

  if (params.architecture === 'github-action' || params.architecture === 'github-app') {
    const isAction = params.architecture === 'github-action'
    return [
      `Build the initial core capabilities for "${repo}" (${isAction ? 'Zero-Dependency Node 24 GitHub Action' : 'Hardened GitHub App + Marketplace Webhook Service'}) on branch 'feat/init-feat'.`,
      ``,
      `What Eggy has ALREADY scaffolded (do NOT weaken or remove):`,
      isAction
        ? `- Marketplace-ready action.yml (Node 24 runtime, branding icon & color, <=125-char description) + hardened src/main.mjs (::add-mask::, sanitizeMessage, redirect: "error", AbortSignal.timeout)`
        : `- Hardened GitHub App webhook server (constant-time timingSafeEqual X-Hub-Signature-256 HMAC, X-GitHub-Delivery replay guard, RS256 App JWT, marketplace_purchase billing handler, & 1-click /api/github/manifest registration)`,
      `- Cryptographically Verified Signed Tags (exact SemVer + floating major/minor via GitHub Git Data API), Verified GitHub Releases, SLSA v1.0 Build Provenance, Keyless Sigstore Cosign OIDC bundles, & Signed GitHub Packages`,
      `- GitHub Marketplace readiness gate ('scripts/verify-marketplace-readiness.mjs', 'MARKETPLACE.md', and 'assets/marketplace-icon.*')`,
      `- GitOps governance & verification ('npm test' must pass 100%)`,
      ``,
      `Your mission for 'feat/init-feat':`,
      isAction
        ? `1. Action Domain Logic: [Describe what your GitHub Action automates — e.g. PR policy check, security scanner, preview deployer, or release verifier].`
        : `1. App Domain Automation: [Describe what your GitHub App automates across installed repositories — e.g. automated PR review/checks, compliance bot, or Marketplace workflow].`,
      `2. Security First: Keep zero runtime npm dependencies where possible, never checkout untrusted fork code without isolation, enforce redirect: "error" + AbortSignal.timeout on every fetch, and mask all tokens.`,
      `3. Marketplace Polish: Document all inputs/outputs or webhook permissions clearly in README.md and MARKETPLACE.md, and ensure 'npm test' + 'node scripts/verify-marketplace-readiness.mjs' pass 100%.`,
    ].join('\n')
  }

  const dbList =
    params.databases && params.databases.length > 0
      ? params.databases.join(' + ')
      : 'PostgreSQL (Prisma 7)'
  const activeSurfaces = params.surfaces
    ? [
        params.surfaces.landingPage ? 'Landing Page' : null,
        params.surfaces.authPages ? 'Auth (/login & /signup)' : null,
        params.surfaces.dashboard ? 'Dashboard Shell' : null,
        params.surfaces.profile ? 'User Profile & Security Settings' : null,
        params.surfaces.cookieDialog ? 'Non-blocking Cookie Consent' : null,
        params.surfaces.backoffice
          ? 'VPN-Only Backoffice App (apps/backoffice — Passkey-primary + Google + Password login, 2FA/WA/TG/SMS OTP, Users/Subscriptions/Repos directory & Audit Logs)'
          : null,
      ]
        .filter(Boolean)
        .join(', ')
    : 'Landing Page, Auth, Dashboard, Profile, Cookie Consent'

  const designRule = params.useShadcn !== false
    ? `- Keep 100% strict compliance with the locked shadcn/ui preset (${params.shadcnPresetCode || 'b44FiwNyC'}): use only @workspace/ui components and semantic tokens (never raw HTML controls or raw Tailwind color palettes).`
    : `- Keep clean, accessible, responsive component architecture.`

  const notifRule = params.notifications?.inAppCenter
    ? `- Emit real-time user notifications (${params.notifications.realtimeTransport}${params.notifications.webPushVapid ? ' + Web Push VAPID' : ''}) for important domain events.`
    : `- Keep clean structured audit logging for state mutations.`

  const paymentLine =
    params.paymentGateways && params.paymentGateways.length > 0
      ? `- Payment gateways ready for checkout & signed webhooks: ${params.paymentGateways.join(', ')}`
      : null

  return [
    `Build the initial core product features for "${repo}" (${params.architecture}) on branch 'feat/init-feat'.`,
    ``,
    `What Eggy has ALREADY scaffolded (do NOT rebuild or overwrite):`,
    `- Ready surfaces: ${activeSurfaces}`,
    `- Hardened authentication (OAuth PKCE social login, Passkeys, 2FA TOTP, & Phone OTP gateway)`,
    `- Data layer: ${dbList}`,
    ...(paymentLine ? [paymentLine] : []),
    `- GitOps governance & verification ('pnpm verify' must pass 100%)`,
    ``,
    `Your mission for 'feat/init-feat':`,
    `1. Domain Product Goal: [Describe your app's main idea, target users, and primary workflow here — e.g. multi-tenant booking, AI SaaS workspace, or e-commerce catalog].`,
    `2. Data Schema & API: Design the core database models, validation, and rate-limited API endpoints with strict tenant/user authorization.`,
    `3. Interactive Dashboard UI: Replace the starter empty dashboard state with real CRUD views, optimistic toggles, empty/loading states, and search/filtering.`,
    designRule,
    notifRule,
    `6. Verification: Add unit + E2E tests for every new endpoint and UI flow, and ensure 'pnpm verify' passes with zero warnings.`,
  ].join('\n')
}

function trimEdgeChar(value: string, charCode: number, trimStart = true, trimEnd = true): string {
  let start = 0
  let end = value.length
  if (trimStart) {
    while (start < end && value.charCodeAt(start) === charCode) start += 1
  }
  if (trimEnd) {
    while (end > start && value.charCodeAt(end - 1) === charCode) end -= 1
  }
  return value.slice(start, end)
}

export function sanitizeSubdomainLabel(raw: string | undefined, fallback: string): string {
  const collapsed = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
  const clean = trimEdgeChar(collapsed, 45).slice(0, 32)
  return clean || fallback
}

export function sanitizeCustomLanguageLabel(raw: string): string {
  return String(raw ?? '')
    .replace(/[\x00-\x1f\x7f]+/g, '')
    .trim()
    .slice(0, 32)
}

/**
 * Validates a GitHub personal username or organization handle (1–39 chars,
 * ASCII alphanumeric or single internal hyphens, cannot start/end with hyphen).
 */
export function isValidGitHubOwnerHandle(raw: string): boolean {
  const clean = trimEdgeChar(String(raw ?? '').trim(), 64, true, false)
  if (!clean || clean.length > 39) return false
  if (clean.includes('--')) return false
  return /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(clean)
}

/**
 * Validates a GitHub issue/PR assignee handle (`@username`, `username`, or `app-slug[bot]`).
 * Strictly rejects spaces, shell metacharacters, slashes, and control characters.
 */
export function isValidGitHubAssigneeHandle(raw: string): boolean {
  const clean = trimEdgeChar(String(raw ?? '').trim(), 64, true, false)
  if (!clean || clean.length > 44) return false
  const withoutBot = clean.endsWith('[bot]') ? clean.slice(0, -5) : clean
  return isValidGitHubOwnerHandle(withoutBot)
}

/**
 * Validates a GitHub repository name (1–100 chars, `[A-Za-z0-9._-]`, not `.` or `..`,
 * cannot end with `.git` or trailing `.`).
 */
export function isValidGitHubRepoName(raw: string): boolean {
  const clean = String(raw ?? '').trim()
  if (!clean || clean.length > 100) return false
  if (clean === '.' || clean === '..' || clean.toLowerCase().endsWith('.git')) {
    return false
  }
  return /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9_])?$/.test(clean)
}

/**
 * Normalizes a free-text repository name draft into a clean GitHub-safe slug suggestion.
 */
export function normalizeSuggestedRepoSlug(raw: string): string {
  const mapped = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
  let start = 0
  while (
    start < mapped.length &&
    (mapped[start] === '.' || mapped[start] === '_' || mapped[start] === '-')
  ) {
    start += 1
  }
  let end = mapped.length
  while (
    end > start &&
    (mapped[end - 1] === '.' || mapped[end - 1] === '_' || mapped[end - 1] === '-')
  ) {
    end -= 1
  }
  const trimmed = mapped.slice(start, end)
  let collapsed = ''
  let prevDash = false
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!
    if (ch === '-') {
      if (!prevDash) collapsed += '-'
      prevDash = true
    } else {
      collapsed += ch
      prevDash = false
    }
  }
  return collapsed.slice(0, 100)
}

/**
 * Enforces `git check-ref-format` branch name safety (1–80 chars, `[A-Za-z0-9._/-]`,
 * no `..`, `//`, `@{`, leading `-`/`/`/`.`, trailing `/`/`.`, or `.lock` segment).
 */
export function isValidGitBranchRefName(raw: string): boolean {
  const clean = String(raw ?? '').trim()
  if (!clean || clean.length > 80) return false
  if (!/^[A-Za-z0-9._/-]+$/.test(clean)) return false
  if (
    clean.startsWith('-') ||
    clean.startsWith('/') ||
    clean.startsWith('.') ||
    clean.endsWith('/') ||
    clean.endsWith('.') ||
    clean.includes('..') ||
    clean.includes('//') ||
    clean.includes('@{')
  ) {
    return false
  }
  const segments = clean.split('/')
  return segments.every(
    (seg) =>
      seg.length > 0 &&
      !seg.startsWith('.') &&
      !seg.endsWith('.') &&
      !seg.toLowerCase().endsWith('.lock')
  )
}

export function sanitizeGitBranchRefName(
  raw: string | undefined,
  fallback: string
): string {
  const clean = String(raw ?? '').trim()
  return isValidGitBranchRefName(clean) ? clean : fallback
}

export function sanitizeVersionedBranchGlob(
  raw: string | undefined,
  fallback: string
): string {
  const clean = String(raw ?? '').trim()
  if (!clean || clean.length > 80) return fallback
  if (!/^[A-Za-z0-9._/*-]+$/.test(clean)) return fallback
  if (
    clean.startsWith('-') ||
    clean.startsWith('/') ||
    clean.startsWith('.') ||
    clean.endsWith('/') ||
    clean.endsWith('.') ||
    clean.includes('..') ||
    clean.includes('//')
  ) {
    return fallback
  }
  return clean
}

/**
 * Validates an optional public `https://` homepage URL (blocking `javascript:`, `data:`,
 * `http:`, embedded credentials, `localhost`, `.local`, and private/link-local IPs).
 */
export function validateOptionalHttpsHomepageUrl(raw?: string | null): {
  valid: boolean
  normalized: string | null
  error?: string
} {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) {
    return { valid: true, normalized: null }
  }
  if (trimmed.length > 256 || /[\x00-\x20\x7f]/.test(trimmed)) {
    return {
      valid: false,
      normalized: null,
      error: 'Homepage URL must be a valid https:// URL without spaces (max 256 characters).',
    }
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return {
      valid: false,
      normalized: null,
      error: 'Enter a valid https:// Homepage URL (e.g. https://myapp.com).',
    }
  }
  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalized: null,
      error: 'Homepage URL must use https:// (e.g. https://myapp.com).',
    }
  }
  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalized: null,
      error: 'Homepage URL must not embed credentials.',
    }
  }
  const host = parsed.hostname.toLowerCase()
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    !host.includes('.') ||
    host.startsWith('[') ||
    /^(?:127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)
  ) {
    return {
      valid: false,
      normalized: null,
      error: 'Homepage URL must use a public domain (not localhost or a private IP).',
    }
  }
  return { valid: true, normalized: parsed.toString() }
}

/**
 * Safely quotes a CLI argument for POSIX shells, stripping NUL/CR/LF control characters
 * so user inputs or preset tokens can never break out into shell command execution.
 */
export function shellQuotePosixArg(raw: string): string {
  const clean = String(raw ?? '').replace(/[\x00\r\n]+/g, ' ').trim()
  if (!clean) return "''"
  if (/^[A-Za-z0-9._:/@=-]+$/.test(clean)) {
    return clean
  }
  return `'${clean.replace(/'/g, "'\\''")}'`
}

export interface ResolvedAdditionalSubdomainEntry {
  prefix: string
  host: string
  url: string
}

export interface ResolvedCustomDomainSubdomains {
  root: string
  prodHost: string
  prod: string
  stgHost: string | null
  stg: string | null
  hotfixHost: string | null
  hotfix: string | null
  devHost: string | null
  dev: string | null
  apiHost: string | null
  api: string | null
  backofficeHost: string | null
  backoffice: string | null
  coolifyHost: string | null
  coolify: string | null
  additional: ResolvedAdditionalSubdomainEntry[]
  allHosts: string[]
}

export function deriveRegistrableRootDomain(rawHost: string): string {
  const clean = normalizeHostToAscii(rawHost)
  if (!clean) return ''
  const parts = clean.split('.').filter(Boolean)
  if (parts.length <= 2) return parts.join('.')
  const suffixLabels = getPublicSuffixLabelCount(parts)
  const rootLabels = suffixLabels + 1
  return parts.length >= rootLabels ? parts.slice(-rootLabels).join('.') : clean
}

function normalizeServiceSubdomainLabel(raw: string): string {
  const lower = String(raw ?? '').toLowerCase()
  let out = ''
  let prevNonAlnumSep = false
  for (let i = 0; i < lower.length; i += 1) {
    const code = lower.charCodeAt(i)
    const isAlnum = (code >= 97 && code <= 122) || (code >= 48 && code <= 57)
    if (isAlnum) {
      out += lower[i]!
      prevNonAlnumSep = false
    } else if (code === 45) {
      // Preserve valid internal hyphens (including `--`) so distinct services do not collide.
      if (out.length > 0) {
        out += '-'
      }
      prevNonAlnumSep = false
    } else if (out.length > 0 && !prevNonAlnumSep && !out.endsWith('-')) {
      out += '-'
      prevNonAlnumSep = true
    }
  }
  return trimEdgeChar(out, 45, true, true)
}

export interface FourStageCustomDomains {
  root: string
  production: string
  staging: string
  hotfix: string
  development: string
}

const STRICT_CUSTOM_FQDN_RE =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/

export function normalizeValidatedCustomFqdn(rawInput?: string | null): string | null {
  let s = String(rawInput ?? '')
    .trim()
    .toLowerCase()
  if (!s) return null
  if (s.startsWith('https://')) s = s.slice(8)
  else if (s.startsWith('http://')) s = s.slice(7)
  const slashIdx = s.indexOf('/')
  if (slashIdx !== -1) s = s.slice(0, slashIdx)
  const colonIdx = s.indexOf(':')
  if (colonIdx !== -1) s = s.slice(0, colonIdx)
  const clean = trimEdgeChar(s.trim(), 46, false, true)
  if (!clean || !STRICT_CUSTOM_FQDN_RE.test(clean)) {
    return null
  }
  return clean
}

export function resolveExplicitFourStageDomains(domains?: {
  production?: string | null
  staging?: string | null
  hotfix?: string | null
  development?: string | null
} | null): Omit<FourStageCustomDomains, 'root'> | null {
  if (!domains?.production) return null
  const validProd = normalizeValidatedCustomFqdn(domains.production)
  if (!validProd) return null
  const root = deriveRegistrableRootDomain(validProd)
  if (!root) return null
  const production = validProd
  const suffix = `.${root}`
  const prefix =
    validProd === root
      ? ''
      : validProd.endsWith(suffix)
        ? validProd.slice(0, -suffix.length)
        : ''
  let derivedStaging: string | undefined
  let derivedHotfix: string | undefined
  let derivedDevelopment: string | undefined
  if (!prefix || prefix === 'www' || prefix === 'app') {
    derivedStaging = `stg.${root}`
    derivedHotfix = `hot.${root}`
    derivedDevelopment = `dev.${root}`
  } else {
    let baseLabel = normalizeServiceSubdomainLabel(prefix)
    if (baseLabel.length > 59) {
      baseLabel = trimEdgeChar(baseLabel.slice(0, 59), 45, true, true)
    }
    if (
      baseLabel &&
      (`${baseLabel}-stg.${root}` === validProd ||
        `${baseLabel}-hot.${root}` === validProd ||
        `${baseLabel}-dev.${root}` === validProd)
    ) {
      const shortened = trimEdgeChar(baseLabel.slice(0, 57), 45, true, true)
      baseLabel = shortened ? `${shortened}-p` : ''
    }
    if (baseLabel) {
      derivedStaging = normalizeValidatedCustomFqdn(`${baseLabel}-stg.${root}`) ?? undefined
      derivedHotfix = normalizeValidatedCustomFqdn(`${baseLabel}-hot.${root}`) ?? undefined
      derivedDevelopment = normalizeValidatedCustomFqdn(`${baseLabel}-dev.${root}`) ?? undefined
    } else {
      derivedStaging = `stg.${root}`
      derivedHotfix = `hot.${root}`
      derivedDevelopment = `dev.${root}`
    }
  }
  const resolveStage = (
    explicitValue: string | null | undefined,
    derivedFallback: string | undefined
  ): string | null => {
    const trimmed = String(explicitValue ?? '').trim()
    if (trimmed) {
      return normalizeValidatedCustomFqdn(trimmed)
    }
    return derivedFallback ?? null
  }
  const staging = resolveStage(domains.staging, derivedStaging)
  const hotfix = resolveStage(domains.hotfix, derivedHotfix)
  const development = resolveStage(domains.development, derivedDevelopment)
  if (!staging || !hotfix || !development) return null
  return { production, staging, hotfix, development }
}

/**
 * Resolves a custom production hostname into 4 Cloudflare Universal-SSL-compatible
 * single-level stage hostnames:
 * - Root apex (`eggy.sh`, `www.eggy.sh`, `app.eggy.sh`) -> `stg.eggy.sh`, `hot.eggy.sh`, `dev.eggy.sh`
 * - Service subdomain (`docs.eggy.sh`, `api.eggy.sh`) -> `docs-stg.eggy.sh`, `docs-hot.eggy.sh`, `docs-dev.eggy.sh`
 */
export function resolveFourStageCustomDomains(
  rawInput?: string | null
): FourStageCustomDomains | null {
  const clean = normalizeValidatedCustomFqdn(rawInput)
  if (!clean) return null
  const root = deriveRegistrableRootDomain(clean)
  if (!root) return null

  if (clean === root) {
    return {
      root,
      production: root,
      staging: `stg.${root}`,
      hotfix: `hot.${root}`,
      development: `dev.${root}`,
    }
  }

  const suffix = `.${root}`
  const prefix = clean.endsWith(suffix) ? clean.slice(0, -suffix.length) : ''
  if (!prefix) {
    return {
      root,
      production: clean,
      staging: `stg.${root}`,
      hotfix: `hot.${root}`,
      development: `dev.${root}`,
    }
  }

  if (prefix === 'www' || prefix === 'app') {
    return {
      root,
      production: clean,
      staging: `stg.${root}`,
      hotfix: `hot.${root}`,
      development: `dev.${root}`,
    }
  }

  if (prefix === 'stg' || prefix === 'hot' || prefix === 'dev') {
    return {
      root,
      production: root,
      staging: `stg.${root}`,
      hotfix: `hot.${root}`,
      development: `dev.${root}`,
    }
  }

  const strippedStagePrefix =
    prefix.endsWith('-stg') || prefix.endsWith('-hot') || prefix.endsWith('-dev')
      ? prefix.slice(0, -4)
      : prefix
  const candidateLabel = normalizeServiceSubdomainLabel(strippedStagePrefix || prefix)
  if (!candidateLabel) {
    return {
      root,
      production: clean,
      staging: `stg.${root}`,
      hotfix: `hot.${root}`,
      development: `dev.${root}`,
    }
  }
  // DNS labels are capped at 63 characters; appending `-stg`/`-hot`/`-dev` (4 chars) requires <= 59 chars.
  // Reject longer service labels rather than truncating and colliding distinct services.
  if (candidateLabel.length > 59) {
    return null
  }
  const prodHost =
    prefix === strippedStagePrefix ? clean : `${candidateLabel}.${root}`
  return {
    root,
    production: prodHost,
    staging: `${candidateLabel}-stg.${root}`,
    hotfix: `${candidateLabel}-hot.${root}`,
    development: `${candidateLabel}-dev.${root}`,
  }
}

export function resolveMultiStageDomainPreview(rawDomain: string): {
  root: string
  prod: string
  stg: string
  dev: string
} | null {
  const four = resolveFourStageCustomDomains(rawDomain)
  if (!four) return null
  const isApexAlias =
    four.production === `www.${four.root}` || four.production === `app.${four.root}`
  const prodHost = isApexAlias ? four.root : four.production
  return {
    root: four.root,
    prod: `https://${prodHost}`,
    stg: `https://${four.staging}`,
    dev: `https://${four.development}`,
  }
}

export function resolveCustomDomainSubdomainsPreview(
  input: Partial<EggyCreateDomainSubdomainConfig>,
  options: { hasBackend?: boolean; isCoolify?: boolean } = {}
): ResolvedCustomDomainSubdomains | null {
  const four = resolveFourStageCustomDomains(input.rootDomain ?? '')
  if (!four) return null
  const root = four.root
  const prodMode = input.prodSubdomainMode ?? 'root'
  const inputHasServicePrefix =
    four.production !== root &&
    four.production !== `www.${root}` &&
    four.production !== `app.${root}` &&
    four.production.endsWith(`.${root}`)
  const inputServiceLabel = inputHasServicePrefix
    ? four.production.slice(0, -(root.length + 1))
    : ''
  const prodPrefix =
    prodMode === 'app'
      ? 'app'
      : prodMode === 'www'
        ? 'www'
        : prodMode === 'custom'
          ? sanitizeSubdomainLabel(input.prodCustomSubdomain, 'app')
          : inputServiceLabel
  const prodHost = prodPrefix ? `${prodPrefix}.${root}` : root

  const useFourStageDefaults = prodMode === 'root' && inputHasServicePrefix
  const rawStageServicePrefix =
    prodMode === 'custom' && prodPrefix && prodPrefix !== 'app' && prodPrefix !== 'www'
      ? prodPrefix
      : ''
  // Keep generated default stage prefixes within the 63-char DNS label cap (`+4` chars for `-stg`/`-hot`/`-dev`).
  const stageServicePrefix = rawStageServicePrefix.length <= 59 ? rawStageServicePrefix : ''
  const defaultStgPrefix = useFourStageDefaults
    ? four.staging.slice(0, -(root.length + 1))
    : stageServicePrefix
      ? `${stageServicePrefix}-stg`
      : 'stg'
  const defaultHotPrefix = useFourStageDefaults
    ? four.hotfix.slice(0, -(root.length + 1))
    : stageServicePrefix
      ? `${stageServicePrefix}-hot`
      : 'hot'
  const defaultDevPrefix = useFourStageDefaults
    ? four.development.slice(0, -(root.length + 1))
    : stageServicePrefix
      ? `${stageServicePrefix}-dev`
      : 'dev'

  const enableStaging = input.enableStaging ?? true
  const rawStgOverride =
    inputHasServicePrefix && input.stagingSubdomain === 'stg' ? undefined : input.stagingSubdomain
  const stgPrefix = sanitizeSubdomainLabel(rawStgOverride, defaultStgPrefix)
  const stgHost = enableStaging ? `${stgPrefix}.${root}` : null
  const enableHotfix = input.enableHotfix ?? true
  const rawHotOverride =
    inputHasServicePrefix && input.hotfixSubdomain === 'hot' ? undefined : input.hotfixSubdomain
  const hotfixPrefix = sanitizeSubdomainLabel(rawHotOverride, defaultHotPrefix)
  const hotfixHost = enableHotfix ? `${hotfixPrefix}.${root}` : null
  const enableDev = input.enableDev ?? true
  const rawDevOverride =
    inputHasServicePrefix && input.devSubdomain === 'dev' ? undefined : input.devSubdomain
  const devPrefix = sanitizeSubdomainLabel(rawDevOverride, defaultDevPrefix)
  const devHost = enableDev ? `${devPrefix}.${root}` : null

  const enableApi =
    input.enableApi !== undefined
      ? Boolean(input.enableApi)
      : Boolean(options.hasBackend)
  const apiPrefix = sanitizeSubdomainLabel(input.apiSubdomain, 'api')
  const explicitApiHost = enableApi ? `${apiPrefix}.${root}` : null

  const enableBackoffice = Boolean(input.enableBackoffice)
  const backofficePrefix = sanitizeSubdomainLabel(
    input.backofficeSubdomain,
    'backoffice'
  )
  const backofficeHost = enableBackoffice ? `${backofficePrefix}.${root}` : null

  const enableCoolify =
    Boolean(options.isCoolify) && (input.enableCoolify ?? true)
  const coolifyPrefix = sanitizeSubdomainLabel(input.coolifySubdomain, 'coolify')
  const coolifyHost = enableCoolify ? `${coolifyPrefix}.${root}` : null

  const reservedPrefixes = new Set(
    [
      stgHost ? stgPrefix : '',
      hotfixHost ? hotfixPrefix : '',
      devHost ? devPrefix : '',
      explicitApiHost ? apiPrefix : '',
      backofficeHost ? backofficePrefix : '',
      coolifyHost ? coolifyPrefix : '',
    ].filter(Boolean)
  )

  const rawAdditional = Array.isArray(input.additionalSubdomains)
    ? input.additionalSubdomains
    : []
  const cleanedAdditionalPrefixes: string[] = []
  for (const item of rawAdditional) {
    const clean = sanitizeSubdomainLabel(item, '')
    if (
      clean &&
      !reservedPrefixes.has(clean) &&
      !cleanedAdditionalPrefixes.includes(clean)
    ) {
      cleanedAdditionalPrefixes.push(clean)
    }
  }

  const additional: ResolvedAdditionalSubdomainEntry[] = cleanedAdditionalPrefixes.map(
    (prefix) => {
      const host = `${prefix}.${root}`
      return { prefix, host, url: `https://${host}` }
    }
  )

  const extraApi = additional.find((a) => a.prefix === 'api' || a.prefix.startsWith('api-'))
  const apiHost = explicitApiHost ?? extraApi?.host ?? null

  const seen = new Set<string>()
  const allHosts: string[] = []
  for (const h of [
    prodHost,
    stgHost,
    hotfixHost,
    devHost,
    explicitApiHost,
    backofficeHost,
    ...additional.map((a) => a.host),
    coolifyHost,
  ]) {
    if (h && !seen.has(h)) {
      seen.add(h)
      allHosts.push(h)
    }
  }

  return {
    root,
    prodHost,
    prod: `https://${prodHost}`,
    stgHost,
    stg: stgHost ? `https://${stgHost}` : null,
    hotfixHost,
    hotfix: hotfixHost ? `https://${hotfixHost}` : null,
    devHost,
    dev: devHost ? `https://${devHost}` : null,
    apiHost,
    api: apiHost ? `https://${apiHost}` : null,
    backofficeHost,
    backoffice: backofficeHost ? `https://${backofficeHost}` : null,
    coolifyHost,
    coolify: coolifyHost ? `https://${coolifyHost}` : null,
    additional,
    allHosts,
  }
}

export interface ResolvedZeroDomainFallback extends ResolvedCustomDomainSubdomains {
  zeroDomainMode: ZeroDomainFallbackMode
}

export function buildVercelEnvSubdomainHost(
  baseProjectSlug: string,
  envSuffix: string
): string {
  const cleanSuffix = sanitizeSubdomainLabel(envSuffix, 'env').slice(0, 24)
  const cleanBase =
    trimEdgeChar(
      String(baseProjectSlug ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/-+/g, '-'),
      45
    ) || 'my-app'
  const maxBaseLen = Math.max(1, 63 - cleanSuffix.length - 1)
  const clampedBase = trimEdgeChar(cleanBase.slice(0, maxBaseLen), 45, false, true) || 'app'
  return `${clampedBase}-${cleanSuffix}.vercel.app`
}

/**
 * Resolves 100% HTTPS 4-environment URLs when the user has NOT provided a custom domain yet:
 * - Self-Host (`coolify`): uses PSL-isolated dashed `<ip-with-dashes>.sslip.io` (`app.`, `dev.`, `stg.`, `hot.`, `api.`, `coolify.`)
 *   with automatic Traefik Let's Encrypt TLS 1.3, HostOnly cookie isolation, WebAuthn Passkey RP_ID support, & permanent `noindex` SEO shield.
 * - Vercel (`vercel`): uses deterministic `<slug>.vercel.app`, `<slug>-dev.vercel.app`, `<slug>-stg.vercel.app`, `<slug>-hot.vercel.app`
 *   with native wildcard TLS, ephemeral `stg`/`hot` alias teardown, & default `noindex` SEO shield until a custom domain is attached.
 */
export interface ZeroDomainFallbackOptions {
  deploymentTarget: 'vercel' | 'coolify' | 'mau' | 'none'
  projectSlug?: string
  vpsPublicIpv4?: string
  hasBackend?: boolean
}
export interface LegacyCliZeroDomainOptions {
  target?: 'vercel' | 'coolify' | 'mau' | 'none'
  hasBackend?: boolean
  sslipBaseIp?: string
}

export function resolveZeroDomainFallbackPreview(
  input: Partial<EggyCreateDomainSubdomainConfig>,
  options: ZeroDomainFallbackOptions
): ResolvedZeroDomainFallback | null
export function resolveZeroDomainFallbackPreview(
  repoSlug: string,
  input?: Partial<EggyCreateDomainSubdomainConfig>,
  options?: LegacyCliZeroDomainOptions
): ResolvedZeroDomainFallback | null
export function resolveZeroDomainFallbackPreview(
  inputOrSlug: Partial<EggyCreateDomainSubdomainConfig> | string,
  optionsOrInput?: ZeroDomainFallbackOptions | Partial<EggyCreateDomainSubdomainConfig>,
  legacyCliOptions?: LegacyCliZeroDomainOptions
): ResolvedZeroDomainFallback | null {
  const isLegacy = typeof inputOrSlug === 'string'
  const input: Partial<EggyCreateDomainSubdomainConfig> = isLegacy
    ? ((optionsOrInput as Partial<EggyCreateDomainSubdomainConfig> | undefined) ?? {})
    : inputOrSlug
  const options: ZeroDomainFallbackOptions = isLegacy
    ? {
        deploymentTarget: legacyCliOptions?.target ?? 'vercel',
        projectSlug: inputOrSlug,
        vpsPublicIpv4: (legacyCliOptions?.sslipBaseIp || '203.0.113.10').replace(/-/g, '.'),
        hasBackend: legacyCliOptions?.hasBackend,
      }
    : (optionsOrInput as ZeroDomainFallbackOptions)

  if (String(input.rootDomain ?? '').trim().length > 0) {
    return null
  }

  if (options.deploymentTarget === 'coolify') {
    const sslipRoot = buildSslipDomainFromIp(options.vpsPublicIpv4)
    if (!sslipRoot) return null
    const requestedProdMode = input.prodSubdomainMode ?? 'root'
    // Default zero-domain sslip.io production to `app.<ip-with-dashes>.sslip.io` so cookies stay HostOnly-isolated from sibling `dev.` / `stg.` / `hot.` / `coolify.` subdomains
    const effectiveProdMode: EggyCreateProdSubdomainMode =
      requestedProdMode === 'root' ? 'app' : requestedProdMode
    const resolved = resolveCustomDomainSubdomainsPreview(
      {
        ...input,
        rootDomain: sslipRoot,
        prodSubdomainMode: effectiveProdMode,
      },
      {
        hasBackend: options.hasBackend,
        isCoolify: true,
      }
    )
    if (!resolved) return null
    return {
      ...resolved,
      zeroDomainMode: 'sslip-io',
    }
  }

  if (options.deploymentTarget === 'vercel') {
    const rawSlug = trimEdgeChar(
      String(options.projectSlug ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/-+/g, '-'),
      45
    )
    const cleanSlug =
      trimEdgeChar(rawSlug.slice(0, 58), 45, false, true) || 'my-app'
    const root = `${cleanSlug}.vercel.app`
    const prodHost = root

    const enableStaging = input.enableStaging ?? true
    const stgPrefix = sanitizeSubdomainLabel(input.stagingSubdomain, 'stg')
    const stgHost = enableStaging
      ? buildVercelEnvSubdomainHost(cleanSlug, stgPrefix)
      : null

    const enableHotfix = input.enableHotfix ?? true
    const hotfixPrefix = sanitizeSubdomainLabel(input.hotfixSubdomain, 'hot')
    const hotfixHost = enableHotfix
      ? buildVercelEnvSubdomainHost(cleanSlug, hotfixPrefix)
      : null

    const enableDev = input.enableDev ?? true
    const devPrefix = sanitizeSubdomainLabel(input.devSubdomain, 'dev')
    const devHost = enableDev
      ? buildVercelEnvSubdomainHost(cleanSlug, devPrefix)
      : null

    const enableApi =
      input.enableApi !== undefined
        ? Boolean(input.enableApi)
        : Boolean(options.hasBackend)
    const apiPrefix = sanitizeSubdomainLabel(input.apiSubdomain, 'api')
    const explicitApiHost = enableApi
      ? buildVercelEnvSubdomainHost(cleanSlug, apiPrefix)
      : null

    const enableBackoffice = Boolean(input.enableBackoffice)
    const backofficePrefix = sanitizeSubdomainLabel(
      input.backofficeSubdomain,
      'backoffice'
    )
    const backofficeHost = enableBackoffice
      ? buildVercelEnvSubdomainHost(cleanSlug, backofficePrefix)
      : null

    const reservedPrefixes = new Set(
      [
        stgHost ? stgPrefix : '',
        hotfixHost ? hotfixPrefix : '',
        devHost ? devPrefix : '',
        explicitApiHost ? apiPrefix : '',
        backofficeHost ? backofficePrefix : '',
      ].filter(Boolean)
    )
    const rawAdditional = Array.isArray(input.additionalSubdomains)
      ? input.additionalSubdomains
      : []
    const additional: ResolvedAdditionalSubdomainEntry[] = []
    const seenAdd = new Set<string>()
    for (const item of rawAdditional) {
      const clean = sanitizeSubdomainLabel(item, '')
      if (clean && !reservedPrefixes.has(clean) && !seenAdd.has(clean)) {
        seenAdd.add(clean)
        const host = buildVercelEnvSubdomainHost(cleanSlug, clean)
        additional.push({ prefix: clean, host, url: `https://${host}` })
      }
    }

    const extraApi = additional.find(
      (a) => a.prefix === 'api' || a.prefix.startsWith('api-')
    )
    const apiHost = explicitApiHost ?? extraApi?.host ?? null

    const seen = new Set<string>()
    const allHosts: string[] = []
    for (const h of [
      prodHost,
      stgHost,
      hotfixHost,
      devHost,
      explicitApiHost,
      backofficeHost,
      ...additional.map((a) => a.host),
    ]) {
      if (h && !seen.has(h)) {
        seen.add(h)
        allHosts.push(h)
      }
    }

    return {
      zeroDomainMode: 'vercel-app',
      root,
      prodHost,
      prod: `https://${prodHost}`,
      stgHost,
      stg: stgHost ? `https://${stgHost}` : null,
      hotfixHost,
      hotfix: hotfixHost ? `https://${hotfixHost}` : null,
      devHost,
      dev: devHost ? `https://${devHost}` : null,
      apiHost,
      api: apiHost ? `https://${apiHost}` : null,
      backofficeHost,
      backoffice: backofficeHost ? `https://${backofficeHost}` : null,
      coolifyHost: null,
      coolify: null,
      additional,
      allHosts,
    }
  }

  return null
}

export const EXTRA_DB_ENGINES: ReadonlyArray<Exclude<EggyCreateDatabaseEngine, 'none'>> = [
  'postgres',
  'redis',
  'mongodb',
  'mysql',
  'sqlite',
  'cockroachdb',
  'sqlserver',
]

export function parseAdditionalDatabaseSpec(raw: string): EggyCreateAdditionalDatabase {
  const clean = String(raw ?? '').trim().toLowerCase()
  if (!clean) {
    throw new GitOpsError(
      "Empty --add-db value. Expected '<engine>[:<orm>[:<provider>]]' (e.g. 'redis:ioredis:upstash-redis' or 'mongodb:mongoose:mongodb-atlas')."
    )
  }
  const parts = clean.split(':').map((p) => p.trim()).filter(Boolean)
  if (parts.length < 1 || parts.length > 3) {
    throw new GitOpsError(
      `Invalid --add-db '${raw}'. Expected '<engine>[:<orm>[:<provider>]]' (e.g. 'redis:ioredis:upstash-redis').`
    )
  }
  const engineCandidate = parts[0]!
  if (!(EXTRA_DB_ENGINES as readonly string[]).includes(engineCandidate)) {
    throw new GitOpsError(
      `Unsupported --add-db engine '${engineCandidate}'. Allowed engines: ${EXTRA_DB_ENGINES.join(', ')}.`
    )
  }
  const engine = engineCandidate as Exclude<EggyCreateDatabaseEngine, 'none'>
  const compat = getCompatibleCreateDatabaseOptions(engine)
  let orm = compat.defaultOrm
  let provider = compat.defaultProvider

  if (parts.length >= 2) {
    const p1 = parts[1]!
    const p2 = parts[2]
    if ((compat.orms as readonly string[]).includes(p1)) {
      orm = p1 as EggyCreateDatabaseOrm
      if (p2 !== undefined) {
        if (!(compat.providers as readonly string[]).includes(p2)) {
          throw new GitOpsError(
            `Incompatible database provider '${p2}' for engine '${engine}'. Allowed providers: ${compat.providers.join(', ')}.`
          )
        }
        provider = p2 as EggyCreateDatabaseProvider
      }
    } else if ((compat.providers as readonly string[]).includes(p1)) {
      provider = p1 as EggyCreateDatabaseProvider
      if (p2 !== undefined) {
        if (!(compat.orms as readonly string[]).includes(p2)) {
          throw new GitOpsError(
            `Incompatible ORM/SDK '${p2}' for engine '${engine}'. Allowed ORMs/SDKs: ${compat.orms.join(', ')}.`
          )
        }
        orm = p2 as EggyCreateDatabaseOrm
      }
    } else {
      throw new GitOpsError(
        `Invalid ORM or provider '${p1}' for --add-db engine '${engine}'. Allowed ORMs: ${compat.orms.join(', ')}; allowed providers: ${compat.providers.join(', ')}.`
      )
    }
  }

  if (provider === 'none' || orm === 'none') {
    throw new GitOpsError(`Additional database '${engine}' requires a non-'none' ORM and provider.`)
  }
  return { engine, orm, provider }
}

export function parsePaymentGatewaysCsv(raw: string): EggyCreatePaymentGatewayId[] {
  const trimmed = String(raw ?? '').trim().toLowerCase()
  if (!trimmed || trimmed === 'none') return []
  const items = trimmed.split(',').map((x) => x.trim()).filter(Boolean)
  const out: EggyCreatePaymentGatewayId[] = []
  for (const item of items) {
    const normalized = item === 'mitrans' ? 'midtrans' : item
    if (!(CREATE_PAYMENT_GATEWAYS as readonly string[]).includes(normalized)) {
      throw new GitOpsError(
        `Invalid payment gateway '${item}'. Allowed gateways: ${CREATE_PAYMENT_GATEWAYS.join(', ')} (or 'none').`
      )
    }
    const id = normalized as EggyCreatePaymentGatewayId
    if (!out.includes(id)) out.push(id)
  }
  if (out.length > MAX_PAYMENT_GATEWAYS) {
    throw new GitOpsError(
      `--payment-gateways accepts at most ${MAX_PAYMENT_GATEWAYS} payment gateway (got ${out.length}).`
    )
  }
  return out
}

const PROGRAMMING_LANGUAGE_ALIASES: Readonly<Record<string, string>> = {
  ts: 'typescript',
  js: 'javascript',
  golang: 'go',
  'c#': 'csharp',
  dotnet: 'csharp',
  'c++': 'cpp',
  c: 'cpp',
}

export function parseProgrammingLanguagesCsv(raw: string): EggyCreateProgrammingLanguageId[] {
  const trimmed = String(raw ?? '').trim().toLowerCase()
  if (!trimmed) return ['typescript']
  const out: EggyCreateProgrammingLanguageId[] = []
  for (const item of trimmed.split(',').map((x) => x.trim()).filter(Boolean)) {
    const alias = PROGRAMMING_LANGUAGE_ALIASES[item] ?? item
    if (!(CREATE_PROGRAMMING_LANGUAGES as readonly string[]).includes(alias)) {
      throw new GitOpsError(
        `Invalid programming language '${item}'. Allowed built-in languages: ${CREATE_PROGRAMMING_LANGUAGES.join(', ')} (use --custom-languages for arbitrary language labels).`
      )
    }
    const id = alias as EggyCreateProgrammingLanguageId
    if (!out.includes(id)) out.push(id)
  }
  return out.length > 0 ? out : ['typescript']
}

export function parseSurfacesCsv(raw: string): EggyCreateSurfaceSelection {
  const trimmed = String(raw ?? '').trim().toLowerCase()
  const fill = trimmed === 'all'
  const out: EggyCreateSurfaceSelection = {
    landingPage: fill,
    authPages: fill,
    dashboard: fill,
    profile: fill,
    cookieDialog: fill,
    backoffice: fill,
  }
  if (!trimmed || trimmed === 'none' || fill) return out
  for (const part of trimmed.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (part === 'landing' || part === 'landing-page' || part === 'landingpage') out.landingPage = true
    else if (part === 'auth' || part === 'auth-pages' || part === 'authpages') out.authPages = true
    else if (part === 'dashboard') out.dashboard = true
    else if (part === 'profile') out.profile = true
    else if (part === 'cookie' || part === 'cookie-dialog' || part === 'cookiedialog') out.cookieDialog = true
    else if (part === 'backoffice' || part === 'admin') out.backoffice = true
    else {
      throw new GitOpsError(
        `Invalid --surfaces entry '${part}'. Allowed surfaces: landing, auth, dashboard, profile, cookie-dialog, backoffice (or 'all' / 'none').`
      )
    }
  }
  return out
}
