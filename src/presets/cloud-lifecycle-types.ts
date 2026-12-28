/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  CLOUD_CREATE_STAGE_STATUSES,
  GIT_GRAPH_LANE_IDS,
  RELEASE_LIFECYCLE_ACTIONS,
  type CloudCreateStageStatus,
  type CoolifyCloudProvider,
  type EggyCreateArchitecturePresetId,
  type EggyCreateDatabaseEngine,
  type EggyCreateDatabaseOrm,
  type EggyCreateDatabaseProvider,
  type EggyCreateDefaultTheme,
  type EggyCreatePaymentGatewayId,
  type GitGraphLaneId,
  type ReleaseLifecycleAction,
  type SocialIdentityProviderId,
  type ZeroDomainFallbackMode,
} from '../enums/index.js'
import type {
  EggyTeamRepositorySummary,
  OrgTeamHierarchySnapshot,
} from '../org-team-types.js'
import type { EggyUserConfiguration } from '../scaffolding.js'
import type {
  EggyCreateAdditionalDatabase,
  EggyCreateAiPromptConfig,
  EggyCreateCustomLayers,
  EggyCreateDesktopDistributionConfig,
  EggyCreateDistributionConfig,
  EggyCreateDockerDistributionConfig,
  EggyCreateDomainSubdomainConfig,
  EggyCreateGitHubMarketplaceDistributionConfig,
  EggyCreateGovernanceSelection,
  EggyCreateMobileDistributionConfig,
  EggyCreateNotificationSelection,
  EggyCreateNpmDistributionConfig,
  EggyCreatePhoneChannelSelection,
  EggyCreatePhoneProviderSelection,
  EggyCreateSurfaceSelection,
  EggyCreateThirdPartySelection,
  MarketplaceIconUploadPayload,
} from './preset-catalogs.js'
import type { ResolvedAdditionalSubdomainEntry } from './preset-state-and-matrix.js'

export {
  CLOUD_CREATE_STAGE_STATUSES,
  GIT_GRAPH_LANE_IDS,
  RELEASE_LIFECYCLE_ACTIONS,
  type CloudCreateStageStatus,
  type GitGraphLaneId,
  type ReleaseLifecycleAction,
}

export interface CloudCreateStageItem {
  id: string
  label: string
  detail: string
  status: CloudCreateStageStatus
}

export interface CloudCreateProjectRequest {
  teamId?: string
  config: EggyUserConfiguration
  homepage?: string
  architecture?: EggyCreateArchitecturePresetId
  customLayers?: Partial<EggyCreateCustomLayers>
  defaultTheme?: EggyCreateDefaultTheme
  deployment?: 'vercel' | 'coolify' | 'mau' | 'none'
  vercelDedupeBuilds?: boolean
  nestjsMau?: boolean
  coolifyVpsIp?: string
  tailscaleAuthKey?: string
  coolifyApiToken?: string
  database?: {
    engine?: EggyCreateDatabaseEngine
    provider?: EggyCreateDatabaseProvider
    orm?: EggyCreateDatabaseOrm
  }
  additionalDatabases?: EggyCreateAdditionalDatabase[]
  phoneNumber?: string
  phoneChannels?: Partial<EggyCreatePhoneChannelSelection>
  phoneProviders?: Partial<EggyCreatePhoneProviderSelection>
  domain?: string
  domainConfig?: Partial<EggyCreateDomainSubdomainConfig>
  surfaces?: Partial<EggyCreateSurfaceSelection>
  notifications?: Partial<EggyCreateNotificationSelection>
  paymentGateways?: EggyCreatePaymentGatewayId[]
  thirdParties?: Partial<EggyCreateThirdPartySelection>
  governance?: Partial<EggyCreateGovernanceSelection>
  distribution?: Partial<{
    mobile?: Partial<EggyCreateMobileDistributionConfig>
    desktop?: Partial<EggyCreateDesktopDistributionConfig>
    npm?: Partial<EggyCreateNpmDistributionConfig>
    docker?: Partial<EggyCreateDockerDistributionConfig>
    githubMarketplace?: Partial<EggyCreateGitHubMarketplaceDistributionConfig>
  }>
  marketplaceIconUpload?: MarketplaceIconUploadPayload | null
  oauthCredentials?: Partial<
    Record<
      SocialIdentityProviderId,
      {
        clientId: string
        clientSecret: string
      }
    >
  >
  aiPrompt?: Partial<EggyCreateAiPromptConfig>
  eggyPresetToken?: string
  mobilePlatforms?: 'both' | 'android' | 'ios'
  includeStarterUi?: boolean
  executeOnGitHub?: boolean
}

export interface CloudCreateEnvironmentStatus {
  id: 'prod' | 'dev' | 'stg' | 'hot'
  label: string
  branch: string
  url: string | null
  lifecycle: 'live-auto-deploy' | 'on-demand-ephemeral'
  seoPolicy: string
}

export interface SeoIndexingPolicyInput {
  appVersion?: string | null
  appEnv?: string | null
  appUrl?: string | null
  requestHost?: string | null
  seoAllowIndexingOverride?: string | boolean | null
  pathname?: string | null
}

export interface SeoIndexingPolicyResult {
  allowIndexing: boolean
  isStablePublicRelease: boolean
  isCanonicalProductionEnv: boolean
  isPrivateRoute: boolean
  normalizedVersion: string
  canonicalOrigin: string
  canonicalUrl: string
  robotsHeader: string
  disallowPaths: string[]
  reason:
    | 'stable-v1-public-release'
    | 'explicit-override-enabled'
    | 'explicit-override-disabled'
    | 'private-route'
    | 'non-production-environment'
    | 'non-canonical-host'
    | 'default-hosting-subdomain'
    | 'pre-v1.0.0-development-phase'
    | 'prerelease-version'
}

const PRIVATE_SEO_PATH_PREFIXES = [
  '/api/',
  '/dashboard',
  '/profile',
  '/backoffice',
  '/admin',
  '/auth/',
  '/forgot',
  '/reset',
] as const

const STRICT_SEMVER_PARSE_RE =
  /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/

/**
 * Computes the deterministic, fail-closed Google & Search Engine indexing policy:
 * - Non-production environments (`dev`, `stg`, `hot`, `preview`, `localhost`, `*.sslip.io`) -> `noindex, nofollow, noarchive, nosnippet`
 * - Private/account routes (`/api/*`, `/dashboard*`, `/profile*`, `/backoffice*`, `/auth/*`) -> `noindex, nofollow, noarchive`
 * - Production pre-`v1.0.0` (`0.x.y`, e.g. `0.0.1` Day-0 baseline or `0.1.0` beta, or `-rc`/`-beta`/`-alpha`) -> `noindex, nofollow`
 *   so Googlebot never caches raw template or pre-launch beta copy
 * - Production `>= v1.0.0` stable (`major >= 1`, no prerelease suffix, on canonical production host) ->
 *   `index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1` (100% Google-ready automatically!)
 */
export function resolveSeoIndexingPolicy(
  input: SeoIndexingPolicyInput = {}
): SeoIndexingPolicyResult {
  const disallowPaths = [...PRIVATE_SEO_PATH_PREFIXES]
  const rawVersion = String(input.appVersion ?? '0.0.1')
    .trim()
    .replace(/^v/i, '')
  const normalizedVersion = rawVersion || '0.0.1'
  const semverMatch = STRICT_SEMVER_PARSE_RE.exec(normalizedVersion)
  const major = semverMatch ? Number(semverMatch[1]) : 0
  const hasPrerelease = Boolean(semverMatch?.[4])
  const isStablePublicRelease = Boolean(semverMatch && major >= 1 && !hasPrerelease)

  let canonicalOrigin = 'http://localhost:3000'
  let canonicalHost = 'localhost'
  const rawUrl = String(input.appUrl ?? '').trim()
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl.includes('://') ? rawUrl : `https://${rawUrl}`)
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        canonicalOrigin = parsed.origin
        canonicalHost = parsed.hostname.toLowerCase()
      }
    } catch {
      // Keep safe localhost fallback
    }
  }

  const rawPathname = String(input.pathname ?? '/').trim() || '/'
  const cleanPathname = rawPathname.startsWith('/')
    ? rawPathname.split(/[?#]/)[0] || '/'
    : `/${rawPathname.split(/[?#]/)[0] || ''}`
  const canonicalUrl =
    cleanPathname === '/' ? canonicalOrigin : `${canonicalOrigin}${cleanPathname}`

  const isPrivateRoute = PRIVATE_SEO_PATH_PREFIXES.some(
    (prefix) =>
      cleanPathname === prefix ||
      (prefix.endsWith('/')
        ? cleanPathname.startsWith(prefix)
        : cleanPathname === prefix || cleanPathname.startsWith(`${prefix}/`))
  )

  const rawEnv = String(input.appEnv ?? 'development').trim().toLowerCase()
  const isCanonicalProductionEnv = rawEnv === 'production' || rawEnv === 'prod'

  const effectiveHost = String(input.requestHost ?? '')
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '') || canonicalHost

  const DEFAULT_HOSTING_SUFFIXES = [
    '.vercel.app',
    '.netlify.app',
    '.pages.dev',
    '.railway.app',
    '.onrender.com',
    '.fly.dev',
  ] as const
  const isDefaultHostingSubdomain = DEFAULT_HOSTING_SUFFIXES.some((s) =>
    effectiveHost.endsWith(s)
  )

  const isNonCanonicalHost =
    !effectiveHost ||
    effectiveHost === 'localhost' ||
    effectiveHost === '127.0.0.1' ||
    effectiveHost === '[::1]' ||
    effectiveHost.endsWith('.localhost') ||
    effectiveHost.endsWith('.local') ||
    effectiveHost.endsWith('.internal') ||
    effectiveHost.endsWith('.sslip.io') ||
    effectiveHost.endsWith('.nip.io') ||
    effectiveHost.endsWith('.ts.net') ||
    /^(?:dev|stg|staging|hot|hotfix|preview|coolify)\./i.test(effectiveHost) ||
    /-(?:dev|stg|staging|hot|hotfix|preview)\.(?:vercel|netlify|railway)\.app$/i.test(
      effectiveHost
    ) ||
    (effectiveHost.toLowerCase().endsWith('.vercel.app') &&
      (() => {
        const stem = effectiveHost.slice(0, -'.vercel.app'.length)
        const gitIdx = stem.toLowerCase().indexOf('-git-')
        return (
          gitIdx >= 0 &&
          gitIdx + 5 < stem.length &&
          /^[a-z0-9-]+$/i.test(stem.slice(gitIdx + 5))
        )
      })()) ||
    (Boolean(canonicalHost) && effectiveHost !== canonicalHost)

  if (isPrivateRoute) {
    return {
      allowIndexing: false,
      isStablePublicRelease,
      isCanonicalProductionEnv,
      isPrivateRoute: true,
      normalizedVersion,
      canonicalOrigin,
      canonicalUrl,
      robotsHeader: 'noindex, nofollow, noarchive',
      disallowPaths,
      reason: 'private-route',
    }
  }

  const overrideStr =
    typeof input.seoAllowIndexingOverride === 'boolean'
      ? String(input.seoAllowIndexingOverride)
      : String(input.seoAllowIndexingOverride ?? '').trim().toLowerCase()

  if (overrideStr === 'false' || overrideStr === '0') {
    return {
      allowIndexing: false,
      isStablePublicRelease,
      isCanonicalProductionEnv,
      isPrivateRoute: false,
      normalizedVersion,
      canonicalOrigin,
      canonicalUrl,
      robotsHeader: 'noindex, nofollow',
      disallowPaths,
      reason: 'explicit-override-disabled',
    }
  }

  if (!isCanonicalProductionEnv) {
    return {
      allowIndexing: false,
      isStablePublicRelease,
      isCanonicalProductionEnv: false,
      isPrivateRoute: false,
      normalizedVersion,
      canonicalOrigin,
      canonicalUrl,
      robotsHeader: 'noindex, nofollow, noarchive, nosnippet',
      disallowPaths,
      reason: 'non-production-environment',
    }
  }

  if (isNonCanonicalHost) {
    return {
      allowIndexing: false,
      isStablePublicRelease,
      isCanonicalProductionEnv,
      isPrivateRoute: false,
      normalizedVersion,
      canonicalOrigin,
      canonicalUrl,
      robotsHeader: 'noindex, nofollow, noarchive, nosnippet',
      disallowPaths,
      reason: 'non-canonical-host',
    }
  }

  if (!semverMatch || major < 1) {
    if (overrideStr === 'true' || overrideStr === '1') {
      return {
        allowIndexing: true,
        isStablePublicRelease: false,
        isCanonicalProductionEnv: true,
        isPrivateRoute: false,
        normalizedVersion,
        canonicalOrigin,
        canonicalUrl,
        robotsHeader:
          'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
        disallowPaths,
        reason: 'explicit-override-enabled',
      }
    }
    return {
      allowIndexing: false,
      isStablePublicRelease: false,
      isCanonicalProductionEnv: true,
      isPrivateRoute: false,
      normalizedVersion,
      canonicalOrigin,
      canonicalUrl,
      robotsHeader: 'noindex, nofollow',
      disallowPaths,
      reason: 'pre-v1.0.0-development-phase',
    }
  }

  if (hasPrerelease) {
    if (overrideStr === 'true' || overrideStr === '1') {
      return {
        allowIndexing: true,
        isStablePublicRelease: false,
        isCanonicalProductionEnv: true,
        isPrivateRoute: false,
        normalizedVersion,
        canonicalOrigin,
        canonicalUrl,
        robotsHeader:
          'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
        disallowPaths,
        reason: 'explicit-override-enabled',
      }
    }
    return {
      allowIndexing: false,
      isStablePublicRelease: false,
      isCanonicalProductionEnv: true,
      isPrivateRoute: false,
      normalizedVersion,
      canonicalOrigin,
      canonicalUrl,
      robotsHeader: 'noindex, nofollow',
      disallowPaths,
      reason: 'prerelease-version',
    }
  }

  if (isDefaultHostingSubdomain && overrideStr !== 'true' && overrideStr !== '1') {
    return {
      allowIndexing: false,
      isStablePublicRelease: true,
      isCanonicalProductionEnv: true,
      isPrivateRoute: false,
      normalizedVersion,
      canonicalOrigin,
      canonicalUrl,
      robotsHeader: 'noindex, nofollow',
      disallowPaths,
      reason: 'default-hosting-subdomain',
    }
  }

  if (overrideStr === 'true' || overrideStr === '1') {
    return {
      allowIndexing: true,
      isStablePublicRelease,
      isCanonicalProductionEnv: true,
      isPrivateRoute: false,
      normalizedVersion,
      canonicalOrigin,
      canonicalUrl,
      robotsHeader:
        'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
      disallowPaths,
      reason: 'explicit-override-enabled',
    }
  }

  return {
    allowIndexing: true,
    isStablePublicRelease: true,
    isCanonicalProductionEnv: true,
    isPrivateRoute: false,
    normalizedVersion,
    canonicalOrigin,
    canonicalUrl,
    robotsHeader:
      'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    disallowPaths,
    reason: 'stable-v1-public-release',
  }
}

/**
 * Serializes Schema.org JSON-LD safely for `<script type="application/ld+json">`,
 * escaping `<`, `>`, `&`, and Unicode line terminators to prevent script-breakout XSS.
 */
export function buildSafeJsonLdString(schemaPayload: Record<string, unknown>): string {
  return JSON.stringify(schemaPayload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}


export interface CloudCreateProjectResponse {
  ok: boolean
  liveExecutedOnGitHub: boolean
  githubConnected: boolean
  repository: EggyTeamRepositorySummary
  hierarchy: OrgTeamHierarchySnapshot
  repositoryUrl: string
  issueUrl: string | null
  pullRequestUrl: string | null
  initialReleaseTag?: string | null
  initialReleaseUrl?: string | null
  deploymentUrl: string | null
  devDeploymentUrl?: string | null
  deploymentProvider: 'vercel' | 'coolify' | 'mau' | 'none'
  nestjsMauEnabled?: boolean
  eggyPresetToken?: string
  zeroDomainMode?: ZeroDomainFallbackMode | null
  resolvedDomains: {
    prod: string
    stg: string | null
    hotfix?: string | null
    dev: string | null
    api?: string | null
    backoffice?: string | null
    coolify?: string | null
    additional?: ResolvedAdditionalSubdomainEntry[]
  } | null
  environments?: CloudCreateEnvironmentStatus[]
  distribution?: EggyCreateDistributionConfig
  normalizedPhoneE164: string | null
  smsGatewaySelected: string | null
  generatedFilesCount: number
  stages: CloudCreateStageItem[]
  warnings: string[]
  cliCreateCommand: string
  localCloneCommands: string
  deploymentCliCommand: string | null
  pendingAppIntegrations?: string[]
  syncedVercelEnvCount?: number
  summary: string
}

export interface GitGraphBranchSummary {
  name: string
  lane: GitGraphLaneId
  sha: string
  shortSha: string
  protected: boolean
  mergeStrategy: 'merge-commit' | 'squash-only' | 'ephemeral-work'
  aheadOfBase: number
  behindBase: number
  linkedIssueNumber: number | null
  linkedPrNumber: number | null
  ciStatus: 'success' | 'pending' | 'failure' | 'neutral'
  checkoutCommand: string
}

export interface GitGraphCommitNode {
  sha: string
  shortSha: string
  lane: GitGraphLaneId
  baseLane?: GitGraphLaneId
  area?: 'eggy' | 'user'
  branchHint: string
  title: string
  authorLogin: string
  committedAt: string
  verified: boolean
  parentShas: string[]
  tags: string[]
  prNumber: number | null
  issueNumber: number | null
  htmlUrl: string
}

export interface GitGraphEnvironmentTarget {
  id: 'hot' | 'prod' | 'stg' | 'dev'
  code: 'hot.env' | 'prod.env' | 'stg.env' | 'dev.env'
  lane: 'hotfix' | 'main' | 'release' | 'dev'
  branchPattern: string
  url: string | null
  active: boolean
  lifecycle: 'live-auto-deploy' | 'on-demand-ephemeral'
}

export interface GitGraphPullRequestSummary {
  number: number
  title: string
  state: 'open' | 'merged' | 'closed'
  draft: boolean
  headBranch: string
  baseBranch: string
  authorLogin: string
  linkedIssueNumber: number | null
  checksStatus: 'success' | 'pending' | 'failure'
  codeRabbitApproved: boolean
  htmlUrl: string
  updatedAt: string
}

export interface GitGraphSnapshot {
  ok: boolean
  liveFromGitHub: boolean
  githubConnected: boolean
  repository: string
  repositoryUrl: string
  defaultBranch: string
  devBranch: string
  releaseBranch?: string
  hotfixBranch: string
  latestTag: string
  nextCalculatedTag: string
  recommendedBump: 'patch' | 'minor' | 'major'
  aheadOfMain: number
  behindMain: number
  zeroDiffMainToDev?: boolean
  devQueueLocked: boolean
  activeLockPrNumber: number | null
  activeStagingBranch: string | null
  activeHotfixBranch?: string | null
  unprotectedBranches?: string[]
  protectionWarning?: string | null
  commitLimit?: number
  hasMoreCommits?: boolean
  branches: GitGraphBranchSummary[]
  commits: GitGraphCommitNode[]
  mainCommitHistory?: GitGraphCommitNode[]
  devCommitHistory?: GitGraphCommitNode[]
  environments?: GitGraphEnvironmentTarget[]
  pullRequests: GitGraphPullRequestSummary[]
  localBashSnippets: {
    status: string
    sync: string
    newTask: string
    push: string
  }
}

export interface PublishedReleaseSummary {
  tagName: string
  name: string
  publishedAt: string
  verifiedTag: boolean
  prerelease: boolean
  htmlUrl: string
  bodySnippet: string
}

export interface StagedReleaseCandidateSummary {
  branchName: string
  targetTag: string
  prNumber: number | null
  prUrl: string | null
  draft: boolean
  checksStatus: 'success' | 'pending' | 'failure'
  codeRabbitStatus: 'approved' | 'pending' | 'skipped'
  stagingUrl: string | null
  confirmToken: string
  readyForProduction: boolean
}

export interface ReleasePipelineSnapshot {
  ok: boolean
  liveFromGitHub: boolean
  githubConnected: boolean
  repository: string
  repositoryUrl: string
  mainBranch: string
  devBranch: string
  hotfixBranch: string
  latestTag: string
  recommendedBump: 'patch' | 'minor' | 'major'
  nextCalculatedTag: string
  pendingCommitCount: number
  pendingCommits: Array<{
    sha: string
    shortSha: string
    title: string
    authorLogin: string
    verified: boolean
  }>
  changelogPreview: string
  stagedRelease: StagedReleaseCandidateSummary | null
  activeHotfixPr: {
    prNumber: number
    title: string
    headBranch: string
    prUrl: string
    checksStatus: 'success' | 'pending' | 'failure'
  } | null
  devBehindMainCount?: number
  devAheadOfStagedCount?: number
  devDeltaHasNonFixCommits?: boolean
  releaseFreezeReason?: string | null
  unprotectedBranches?: string[]
  protectionWarning?: string | null
  recentReleases: PublishedReleaseSummary[]
  cliCommands: {
    stageRelease: string
    publishProduction: string
    hotfix: string
    rollback: string
  }
}

export interface ReleaseLifecycleRequest {
  action: ReleaseLifecycleAction
  repository?: string
  bump?: 'patch' | 'minor' | 'major'
  prerelease?: 'none' | 'alpha' | 'beta' | 'rc'
  versionOverride?: string
  targetTag?: string
  confirmToken?: string
  hotfix?: boolean
  hotfixSlug?: string
  hotfixTitle?: string
  rollbackTag?: string
  syncDev?: boolean
  syncMain?: boolean
  resume?: boolean
  draftOnly?: boolean
  stageOnly?: boolean
  oneStepMerge?: boolean
  allowDraft?: boolean
  waitDeploy?: boolean
  healthCheck?: boolean
  healthPath?: string
  healthCheckUrl?: string
  syncMainToDev?: boolean
  dryRun?: boolean
  executeOnGitHub?: boolean
}

export interface ReleaseLifecycleResponse {
  ok: boolean
  action: ReleaseLifecycleAction
  liveExecutedOnGitHub: boolean
  githubConnected: boolean
  repository: string
  latestTag: string
  targetTag: string
  sourceBranch: string
  targetBranch: string
  confirmToken: string
  pullRequestNumber: number | null
  pullRequestUrl: string | null
  releaseUrl: string | null
  tagSigned: boolean
  ephemeralBranchDeleted: boolean
  mainToDevSynced: boolean
  healthCheckOutcome: {
    checked: boolean
    ok: boolean
    url: string | null
    statusCode: number | null
    detail: string
  }
  cliCommand: string
  localBashCommands: string
  warnings?: string[]
  summary: string
}

export function isUntouchedStarterPlaceholderRepository(
  repositories: readonly EggyTeamRepositorySummary[]
): boolean {
  if (repositories.length === 0) return true
  if (repositories.length > 1) return false
  const only = repositories[0]!
  return only.name === 'my-awesome-repo' && !only.installationId
}

export type CreateWizardCloudProvider = CoolifyCloudProvider
