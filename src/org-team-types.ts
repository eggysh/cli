/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  REPO_OWNER_TYPES,
  TEAM_ROLES,
  type EggyProjectType,
  type RepoOwnerType,
  type TeamRole,
} from './enums/index.js'
import type { EggyUserConfiguration } from './scaffolding.js'

/**
 * Browser-safe types & helpers for Eggy's GitHub-style 2-Level Repository
 * Scoping (`Repo Owner -> Repository`) + Future Self-Hosted Instance
 * Organization Auto-Detection (`eggy.<companyname>.com` -> `companyname`).
 *
 * Relational Cardinality Invariants:
 *  1. SaaS User Scope (`eggy.sh`): STRICTLY 2 levels (`Repo Owner -> Repository`),
 *     matching GitHub (`<owner>/<repo>`). Top-level user Organizations do NOT
 *     exist on Eggy Cloud.
 *  2. A `Repo Owner` (`EggyTeamSummary` / `EggyRepoOwnerSummary`) is either:
 *     - `personal` (`isPersonal: true`, e.g. `@mnrendra` -> `mnrendra/<repo>`), OR
 *     - `organization` a.k.a. `team` (`isPersonal: false`, e.g. `@eggysh` -> `eggysh/<repo>`),
 *       which multiple users can own or join via GitHub Organization sync or single-use invite.
 *  3. 1 `Repo Owner` -> M `Repositories` (`TeamRepository`: `<owner>/<repo>`).
 *  4. Active Context (`Repo Owner -> Repo`): scopes all repo-level features
 *     (`Configuration`, `Operations`, `Git Graph`, `Releases & Production`,
 *     `Integrations`, `Audit Logs`, `Monitoring`) while preserving global features
 *     (`Profile`, `Billing`, `CLI & Desktop`).
 *  5. Self-Hosted Instance Organization (`SelfHostedInstanceOrganization | null`):
 *     only exists when Eggy is self-hosted (e.g. `https://eggy.companyname.com`
 *     automatically resolves instance organization `companyname` from validated
 *     server environment configuration — NEVER from raw unvalidated HTTP `Host` headers).
 */

export { REPO_OWNER_TYPES, TEAM_ROLES, type RepoOwnerType, type TeamRole }

export interface SelfHostedInstanceOrganization {
  slug: string
  name: string
  domain: string | null
  source: 'domain' | 'env'
}

const SAAS_OR_EPHEMERAL_ROOT_DOMAINS = [
  'eggy.sh',
  'vercel.app',
  'sslip.io',
  'nip.io',
  'localhost',
  'example.com',
  'invalid',
] as const

/**
 * Extracts `<companyname>` from a canonical self-hosted hostname or URL matching
 * `eggy.<companyname>.<tld>` (e.g. `https://eggy.companyname.com` -> `companyname`,
 * `eggy.acme-corp.co.id` -> `acme-corp`).
 *
 * Returns `null` for `eggy.sh` (`*.eggy.sh`), `localhost`, IP addresses, or hosts
 * not following the `eggy.<companyname>.<tld>` self-hosted convention.
 */
export function extractCompanySlugFromSelfHostedHostname(
  rawHostnameOrUrl: string | null | undefined
): { slug: string; domain: string } | null {
  const trimmed = String(rawHostnameOrUrl ?? '').trim()
  if (!trimmed) return null

  let hostname = trimmed.toLowerCase()
  if (hostname.includes('://')) {
    try {
      hostname = new URL(hostname).hostname.toLowerCase()
    } catch {
      return null
    }
  } else {
    hostname = (hostname.split('/')[0] ?? '').split(':')[0]?.trim() ?? ''
  }

  while (hostname.endsWith('.')) {
    hostname = hostname.slice(0, -1)
  }
  if (!hostname || hostname.length > 253) return null

  for (const blocked of SAAS_OR_EPHEMERAL_ROOT_DOMAINS) {
    if (hostname === blocked || hostname.endsWith(`.${blocked}`)) {
      return null
    }
  }

  // Match `eggy.<companyname>.<tld>` (supports multi-part public suffixes like `.co.id`, `.com.au`)
  const match = hostname.match(
    /^eggy\.([a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?)\.([a-z]{2,24}(?:\.[a-z]{2,24})?)$/
  )
  if (!match?.[1]) return null

  const companySlug = match[1]
  if (companySlug === 'www' || companySlug === 'app' || companySlug === 'api' || companySlug === 'dev' || companySlug === 'stg') {
    return null
  }
  return {
    slug: companySlug,
    domain: hostname,
  }
}

/**
 * Resolves the automatic instance-level Organization ONLY when Eggy runs in
 * Self-Hosted mode (`eggy.<companyname>.com` -> `companyname` or explicit
 * `EGGY_SELF_HOSTED_ORG`).
 *
 * Security invariant: reads strictly from server-configured environment variables
 * (`EGGY_DEPLOYMENT_MODE`, `EGGY_SELF_HOSTED`, `EGGY_SELF_HOSTED_ORG`,
 * `EGGY_SELF_HOSTED_DOMAIN`, `APP_URL`, `NEXT_PUBLIC_APP_URL`) and NEVER from
 * unvalidated incoming HTTP `Host` / `X-Forwarded-Host` headers (preventing
 * Host Header Injection).
 */
export function resolveSelfHostedInstanceOrganization(
  env?: Record<string, string | undefined>
): SelfHostedInstanceOrganization | null {
  if (!env) return null
  const mode = (env.EGGY_DEPLOYMENT_MODE ?? '').trim().toLowerCase()
  if (mode === 'saas' || mode === 'cloud') {
    return null
  }

  const explicitOrgRaw = (env.EGGY_SELF_HOSTED_ORG ?? '').trim()
  const explicitDomainRaw = (env.EGGY_SELF_HOSTED_DOMAIN ?? '').trim()
  const canonicalUrlRaw = (env.APP_URL ?? env.NEXT_PUBLIC_APP_URL ?? '').trim()

  const domainExtracted =
    extractCompanySlugFromSelfHostedHostname(explicitDomainRaw) ??
    extractCompanySlugFromSelfHostedHostname(canonicalUrlRaw)

  if (explicitOrgRaw) {
    const collapsed = explicitOrgRaw
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/-{2,}/g, '-')
    let start = 0
    while (start < collapsed.length && collapsed[start] === '-') start += 1
    let end = collapsed.length
    while (end > start && collapsed[end - 1] === '-') end -= 1
    const slug = collapsed.slice(start, end).slice(0, 39)
    if (!slug) return null
    return {
      slug,
      name: explicitOrgRaw.slice(0, 80),
      domain: domainExtracted?.domain ?? (explicitDomainRaw ? explicitDomainRaw.toLowerCase() : null),
      source: 'env',
    }
  }

  if (domainExtracted) {
    return {
      slug: domainExtracted.slug,
      name: domainExtracted.slug,
      domain: domainExtracted.domain,
      source: 'domain',
    }
  }

  return null
}

export interface EggyTeamMemberSummary {
  userId: string
  username: string
  name: string
  emailMasked: string
  avatarUrl: string | null
  role: TeamRole
  joinedAt: string
}

export interface EggyTeamInviteSummary {
  id: string
  teamId: string
  teamSlug: string
  teamName: string
  role: TeamRole
  invitedByUsername: string
  /** Plain invite code returned ONLY once at creation time (`eggy_inv_...`) */
  inviteCode?: string
  expiresAt: string
  createdAt: string
}

/**
 * Represents a GitHub-style Repository Owner (`<owner>`):
 * - `ownerType: 'personal'` (`isPersonal: true`) -> User's personal owner (`@username`)
 * - `ownerType: 'organization'` (`isPersonal: false`) -> Organization / Team owner (`@team`)
 */
export interface EggyTeamSummary {
  id: string
  slug: string
  name: string
  description: string | null
  avatarUrl: string | null
  ownerType: RepoOwnerType
  isPersonal: boolean
  githubOrgLogin: string | null
  githubTeamSlug: string | null
  isGitHubEnterprise: boolean
  canEditName: boolean
  editNameDisabledReason: string | null
  isJoined: boolean
  myRole: TeamRole
  myTeamRole: TeamRole | null
  canAccessRepos: boolean
  memberCount: number
  repositoryCount: number
  members: EggyTeamMemberSummary[]
  createdAt: string
  updatedAt: string
}

export type EggyRepoOwnerSummary = EggyTeamSummary

export interface DiscoveredGitHubTeamRepository {
  name: string
  fullName: string
  ownerLogin: string
  description: string
  defaultBranch: string
  visibility: 'public' | 'private'
}

export interface DiscoveredGitHubTeam {
  slug: string
  name: string
  description: string | null
  role: 'maintainer' | 'member'
  canEditOnGitHub: boolean
  repositories: DiscoveredGitHubTeamRepository[]
}

export interface DiscoveredGitHubOrganization {
  login: string
  name: string
  description: string | null
  avatarUrl: string | null
  isEnterprise: boolean
  role: 'admin' | 'member'
  canEditOnGitHub: boolean
  teams: DiscoveredGitHubTeam[]
}

export interface DiscoveredGitHubHierarchy {
  githubLogin: string
  isEnterpriseServer: boolean
  organizations: DiscoveredGitHubOrganization[]
}

export function extractEmailLocalPart(email: string | null | undefined): string {
  const trimmed = String(email ?? '').trim()
  if (!trimmed) return 'workspace'
  const atIndex = trimmed.indexOf('@')
  const local = (atIndex > 0 ? trimmed.slice(0, atIndex) : trimmed).trim()
  return local || 'workspace'
}

export function resolveDefaultIdentityFallbackName(input: {
  githubConnected?: boolean
  githubLogin?: string | null
  username?: string | null
  email?: string | null
}): string {
  const ghLogin = String(input.githubLogin ?? '').trim()
  const isGh = input.githubConnected ?? Boolean(ghLogin)
  const username = String(input.username ?? '').trim()
  const emailLocal = extractEmailLocalPart(input.email)
  if (isGh && ghLogin) return ghLogin
  if (username) return username
  return emailLocal
}

/**
 * Resolves default Repository Owner (`personal` or `organization` / `team`) name
 * using GitHub-first priority:
 *  1. Not connected with GitHub: `ownerName = username || emailBeforeAt`
 *  2. Connected with GitHub (personal): `ownerName = githubLogin || username || emailBeforeAt`
 *  3. Connected with GitHub (organization / team): `ownerName = githubOrgName || githubTeamName || fallback`
 */
export function resolveDefaultRepoOwnerName(input: {
  githubConnected?: boolean
  githubLogin?: string | null
  username?: string | null
  email?: string | null
  githubOrgName?: string | null
  githubTeamName?: string | null
}): string {
  const fallback = resolveDefaultIdentityFallbackName(input)
  const ghOrg = String(input.githubOrgName ?? '').trim()
  const ghTeam = String(input.githubTeamName ?? '').trim()
  return ghOrg || ghTeam || fallback
}

export function resolveDefaultHierarchyNames(input: {
  githubConnected?: boolean
  githubLogin?: string | null
  username?: string | null
  email?: string | null
  githubOrgName?: string | null
  githubTeamName?: string | null
  isGitHubEnterprise?: boolean
}): { organizationName: string; teamName: string } {
  const fallback = resolveDefaultIdentityFallbackName(input)
  const ghOrg = String(input.githubOrgName ?? '').trim()
  const ghTeam = String(input.githubTeamName ?? '').trim()
  const ownerName = ghOrg || fallback
  const teamName = ghTeam || ghOrg || fallback
  return { organizationName: ownerName, teamName }
}

export interface EggyTeamRepositorySummary {
  id: string
  teamId: string
  teamSlug: string
  teamName: string
  ownerType: RepoOwnerType
  isPersonalOwner: boolean
  ownerLogin: string
  name: string
  fullName: string
  description: string
  defaultBranch: string
  visibility: 'public' | 'private'
  projectType: EggyProjectType
  rulesetsActive: number
  autoMergeEnabled: boolean
  installationId: string | null
  eggyConfig: EggyUserConfiguration | null
  createdAt: string
  updatedAt: string
}

export interface ActiveWorkspaceContext {
  teamId: string
  teamSlug: string
  teamName: string
  ownerType: RepoOwnerType
  isPersonalOwner: boolean
  teamRole: TeamRole
  repositoryId: string
  repositoryFullName: string
  repository: EggyTeamRepositorySummary
}

export interface OrgTeamHierarchySnapshot {
  /** Null on Eggy Cloud (`eggy.sh`); populated automatically when self-hosted at `eggy.<companyname>.com` */
  selfHostedOrganization: SelfHostedInstanceOrganization | null
  /** 2-Level Level 1: Repository Owners (`personal` owner + `organization` / `team` owners) */
  teams: EggyTeamSummary[]
  /** 2-Level Level 2: Accessible repositories (`<owner>/<repo>`) belonging to the user's Repository Owners */
  repositories: EggyTeamRepositorySummary[]
  activeContext: ActiveWorkspaceContext | null
}

export const REPO_SCOPED_DASHBOARD_PATHS = [
  '/spaces',
  '/workspaces',
  '/config',
  '/ops',
  '/operations',
  '/git-graph',
  '/releases',
  '/integrations',
  '/audit',
  '/monit',
  '/monitoring',
] as const

export const GLOBAL_SCOPED_DASHBOARD_PATHS = [
  '/profile',
  '/billing',
  '/device',
  '/terms',
  '/privacy',
] as const

export function isRepoScopedDashboardPath(pathname: string): boolean {
  const clean = pathname.trim().toLowerCase() || '/'
  if (clean === '/') return true
  for (const gp of GLOBAL_SCOPED_DASHBOARD_PATHS) {
    if (clean === gp || clean.startsWith(`${gp}/`)) return false
  }
  return REPO_SCOPED_DASHBOARD_PATHS.some(
    (rp) => clean === rp || clean.startsWith(`${rp}/`)
  )
}
