/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { CliError, formatLoginInstructions } from './auth.js'
import {
  DEFAULT_DEPENDABOT_POOL_ISSUE_LABELS,
  type DependabotPoolIssueLabel
} from './enums/gitflow.js'

export {
  DEFAULT_DEPENDABOT_POOL_ISSUE_LABELS,
  type DependabotPoolIssueLabel
}

export interface DependabotPoolLabelSpec {
  name: DependabotPoolIssueLabel
  color: string
  description: string
}

export const EGGY_DOCS_DOMAINS = {
  production: 'docs.eggy.sh',
  staging: 'docs-stg.eggy.sh',
  hotfix: 'docs-hot.eggy.sh',
  development: 'docs-dev.eggy.sh'
} as const

export const EGGY_LOCAL_DOCS_ORIGIN = 'http://localhost:3002' as const

export type EggyDocsStage = 'PROD' | 'STG' | 'HOT' | 'DEV' | 'LOCAL'

function extractDocsHostnameCandidate(raw: string): string {
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return ''
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      return new URL(trimmed).hostname.toLowerCase()
    } catch {
      return trimmed
    }
  }
  const slashIdx = trimmed.indexOf('/')
  const hostPort = slashIdx === -1 ? trimmed : trimmed.slice(0, slashIdx)
  const colonIdx = hostPort.indexOf(':')
  return colonIdx === -1 ? hostPort : hostPort.slice(0, colonIdx)
}

export function resolveEggyDocsStage(stageOrHostOrUrl?: string): EggyDocsStage {
  const raw = String(stageOrHostOrUrl ?? '').trim().toLowerCase()
  if (!raw) return 'PROD'
  if (raw === 'local' || raw === 'localhost' || raw === '127.0.0.1' || raw === '[::1]') {
    return 'LOCAL'
  }
  if (raw === 'hot' || raw === 'hotfix' || raw.startsWith('hotfix/')) return 'HOT'
  if (raw === 'stg' || raw === 'staging' || raw.startsWith('release/')) return 'STG'
  if (raw === 'dev' || raw === 'development') return 'DEV'
  if (raw === 'prod' || raw === 'production' || raw === 'main') return 'PROD'

  const host = extractDocsHostnameCandidate(raw)
  if (!host) return 'PROD'
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost')) {
    return 'LOCAL'
  }
  if (
    host === EGGY_DOCS_DOMAINS.hotfix ||
    host === 'hot.eggy.sh' ||
    host === 'api-hot.eggy.sh' ||
    host.startsWith('hot.') ||
    host.includes('-hot.')
  ) {
    return 'HOT'
  }
  if (
    host === EGGY_DOCS_DOMAINS.staging ||
    host === 'stg.eggy.sh' ||
    host === 'api-stg.eggy.sh' ||
    host.startsWith('stg.') ||
    host.includes('-stg.')
  ) {
    return 'STG'
  }
  if (
    host === EGGY_DOCS_DOMAINS.development ||
    host === 'dev.eggy.sh' ||
    host === 'api-dev.eggy.sh' ||
    host.startsWith('dev.') ||
    host.includes('-dev.')
  ) {
    return 'DEV'
  }
  return 'PROD'
}

function sanitizeDocsOrigin(rawOrigin: string, fallback = `https://${EGGY_DOCS_DOMAINS.development}`): string {
  const trimmed = rawOrigin.trim()
  if (!trimmed) return fallback
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return fallback
    if (parsed.username || parsed.password) return fallback
    return parsed.origin
  } catch {
    return fallback
  }
}

export function resolveEggyDocsOrigin(
  stageOrHostOrUrl?: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  const explicit = String(env.EGGY_DOCS_URL ?? '').trim()
  if (explicit && !stageOrHostOrUrl) {
    return sanitizeDocsOrigin(explicit, `https://${EGGY_DOCS_DOMAINS.production}`)
  }
  const source = stageOrHostOrUrl ?? env.EGGY_API_URL ?? ''
  const stage = resolveEggyDocsStage(source)
  if (stage === 'STG') return `https://${EGGY_DOCS_DOMAINS.staging}`
  if (stage === 'HOT') return `https://${EGGY_DOCS_DOMAINS.hotfix}`
  if (stage === 'DEV') return `https://${EGGY_DOCS_DOMAINS.development}`
  if (stage === 'LOCAL') {
    return sanitizeDocsOrigin(explicit || EGGY_LOCAL_DOCS_ORIGIN, EGGY_LOCAL_DOCS_ORIGIN)
  }
  return `https://${EGGY_DOCS_DOMAINS.production}`
}

export function buildEggyDocsUrl(
  pathAndHash = '/',
  stageOrHostOrUrl?: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  const origin = resolveEggyDocsOrigin(stageOrHostOrUrl, env)
  const raw = String(pathAndHash ?? '').trim()
  if (!raw || raw === '/') return origin
  if (raw.startsWith('#')) return `${origin}/${raw}`
  const normalized = raw.startsWith('/') ? raw : `/${raw}`
  return `${origin}${normalized}`
}

export const DEFAULT_DEPENDABOT_POOL_PRIORITY = 'Low' as const

export const DEFAULT_DEPENDABOT_POOL_LABEL_SPECS: readonly DependabotPoolLabelSpec[] = [
  {
    name: 'dependencies',
    color: '0366d6',
    description: 'Pull requests and tracking issues that update a dependency file'
  },
  {
    name: 'do-not-close',
    color: 'b60205',
    description: 'Managed automatically by Eggy lifecycle — do not close manually'
  }
] as const

function encodeUrlRefPath(ref: string): string {
  return ref
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

export function stripTrailingSlashes(input: string): string {
  let end = input.length
  while (end > 0 && input.charCodeAt(end - 1) === 47) end -= 1
  return input.slice(0, end)
}

export function buildDependabotPoolIssueBody(options: {
  owner: string
  repo: string
  devBranch?: string
  poolBranch?: string
  issueTitle?: string
  githubBaseUrl?: string
}): string {
  const githubBase = stripTrailingSlashes(options.githubBaseUrl || 'https://github.com')
  const devBranch = options.devBranch?.trim() || 'dev'
  const poolBranch = options.poolBranch?.trim() || 'chore/dependabot'
  const issueTitle = options.issueTitle?.trim() || 'chore: dependabot'
  const repoUrl = `${githubBase}/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repo)}`
  const poolTreeUrl = `${repoUrl}/tree/${encodeUrlRefPath(poolBranch)}`
  const devTreeUrl = `${repoUrl}/tree/${encodeUrlRefPath(devBranch)}`
  const compareUrl = `${repoUrl}/compare/${encodeUrlRefPath(devBranch)}...${encodeUrlRefPath(poolBranch)}`
  const dependabotBotUrl = `${githubBase}/dependabot`
  const depsPromoteDocsUrl = 'https://docs.eggy.sh/cli/deps#promote'
  const dependabotPromoteDocsUrl = 'https://docs.eggy.sh/cli/dependabot#promote'

  return [
    `Automated Dependabot pool tracking issue for bot-only branch [\`${poolBranch}\`](${poolTreeUrl}).`,
    '',
    `- Only verified GitHub dependency bots ([\`dependabot[bot]\`](${dependabotBotUrl})) may merge into [\`${poolBranch}\`](${poolTreeUrl}): the pool ruleset blocks every update by non-bypass actors, so only the installed Eggy GitHub App merges verified dependency-bot PRs and maintains the branch.`,
    `- Promote pooled updates into [\`${devBranch}\`](${devTreeUrl}) via [\`eggy deps promote\`](${depsPromoteDocsUrl}) (or [\`eggy dependabot promote\`](${dependabotPromoteDocsUrl})) or a manual PR titled [\`${issueTitle}\`](${compareUrl}) referencing this issue.`,
    '',
    '> [!IMPORTANT]',
    `> **Do not close this issue manually.** This issue is automatically closed and [\`${poolBranch}\`](${poolTreeUrl}) is automatically deleted once pooled updates are squash-merged into [\`${devBranch}\`](${devTreeUrl}) — then Eggy automatically creates a fresh \`${issueTitle}\` issue and linked [\`${poolBranch}\`](${poolTreeUrl}) branch from [\`${devBranch}\`](${devTreeUrl}) for the next cycle.`,
    '',
    `<!-- eggy-existing-branch: ${poolBranch} -->`
  ].join('\n')
}

export async function setIssuePriorityField(
  client: Pick<GitHubClient, 'graphql'>,
  options: {
    owner: string
    issueNodeId?: string | null
    priorityName?: string
  }
): Promise<boolean> {
  if (!client.graphql || !options.owner || !options.issueNodeId) {
    return false
  }
  const targetPriority = (options.priorityName || DEFAULT_DEPENDABOT_POOL_PRIORITY)
    .trim()
    .toLowerCase()
  try {
    const fieldRes = await client.graphql<{
      organization?: {
        issueFields?: {
          nodes?: Array<{
            id?: unknown
            name?: unknown
            options?: Array<{ id?: unknown; name?: unknown }>
          }>
        }
      }
    }>(
      `query($org: String!) {
        organization(login: $org) {
          issueFields(first: 20) {
            nodes {
              ... on IssueFieldSingleSelect {
                id
                name
                options { id name }
              }
            }
          }
        }
      }`,
      { org: options.owner }
    )
    const nodes = fieldRes?.data?.organization?.issueFields?.nodes ?? []
    const priorityField = nodes.find(
      (n) => typeof n?.name === 'string' && n.name.trim().toLowerCase() === 'priority'
    )
    const priorityOption = priorityField?.options?.find(
      (o) => typeof o?.name === 'string' && o.name.trim().toLowerCase() === targetPriority
    )
    if (
      typeof priorityField?.id !== 'string' ||
      typeof priorityOption?.id !== 'string'
    ) {
      return false
    }
    const setRes = await client.graphql<{
      setIssueFieldValue?: { issue?: { id?: unknown } | null } | null
    }>(
      `mutation($input: SetIssueFieldValueInput!) {
        setIssueFieldValue(input: $input) {
          issue { id }
        }
      }`,
      {
        input: {
          issueId: options.issueNodeId,
          issueFields: [
            {
              fieldId: priorityField.id,
              singleSelectOptionId: priorityOption.id
            }
          ]
        }
      }
    )
    return Boolean(setRes?.ok && setRes?.data?.setIssueFieldValue?.issue?.id)
  } catch {
    return false
  }
}

export async function ensureDependabotPoolLabels(
  client: Pick<GitHubClient, 'request'>,
  owner: string,
  repo: string
): Promise<void> {
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
  for (const spec of DEFAULT_DEPENDABOT_POOL_LABEL_SPECS) {
    await client
      .request(`${repoPath}/labels`, {
        method: 'POST',
        body: {
          name: spec.name,
          color: spec.color,
          description: spec.description
        }
      })
      .catch(() => undefined)
  }
}

export const USER_AGENT = 'eggy-cli/0'
export const GITHUB_ACTIONS_INTEGRATION_ID = 15368
export const DEPENDABOT_POOL_BRANCH = 'chore/dependabot'
export const DEPENDABOT_POOL_RULESET_NAME = 'Eggy dependabot Pool Protection'
export const DEFAULT_EGGY_APP_SLUG = 'eggysh'

export const KNOWN_EGGY_GITHUB_APPS = {
  eggysh: 6149935,
  'eggysh-hot': 6300616,
  'eggysh-stg': 6300614,
  'eggysh-dev': 6151206,
  'eggysh-local': 6300610
} as const

export type KnownEggyGitHubAppSlug = keyof typeof KNOWN_EGGY_GITHUB_APPS

export const EGGY_STAGE_ENVIRONMENTS = {
  prod: {
    appSlug: 'eggysh' as const,
    appId: KNOWN_EGGY_GITHUB_APPS.eggysh,
    webUrl: 'https://eggy.sh',
    apiUrl: 'https://api.eggy.sh'
  },
  hot: {
    appSlug: 'eggysh-hot' as const,
    appId: KNOWN_EGGY_GITHUB_APPS['eggysh-hot'],
    webUrl: 'https://hot.eggy.sh',
    apiUrl: 'https://api-hot.eggy.sh'
  },
  stg: {
    appSlug: 'eggysh-stg' as const,
    appId: KNOWN_EGGY_GITHUB_APPS['eggysh-stg'],
    webUrl: 'https://stg.eggy.sh',
    apiUrl: 'https://api-stg.eggy.sh'
  },
  dev: {
    appSlug: 'eggysh-dev' as const,
    appId: KNOWN_EGGY_GITHUB_APPS['eggysh-dev'],
    webUrl: 'https://dev.eggy.sh',
    apiUrl: 'https://api-dev.eggy.sh'
  },
  local: {
    appSlug: 'eggysh-local' as const,
    appId: KNOWN_EGGY_GITHUB_APPS['eggysh-local'],
    webUrl: 'http://localhost:3000',
    apiUrl: 'http://localhost:3000'
  }
} as const

export type EggyStageEnvironmentKey = keyof typeof EGGY_STAGE_ENVIRONMENTS

export function resolveEggyAppSlugForUrl(rawUrl?: string | null): KnownEggyGitHubAppSlug {
  const trimmed = String(rawUrl ?? '').trim()
  if (!trimmed) return 'eggysh'
  let hostname = ''
  try {
    hostname = new URL(trimmed).hostname.toLowerCase()
  } catch {
    return 'eggysh'
  }
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname === '::1'
  ) {
    return 'eggysh-local'
  }
  if (hostname === 'dev.eggy.sh' || hostname === 'api-dev.eggy.sh') {
    return 'eggysh-dev'
  }
  if (hostname === 'stg.eggy.sh' || hostname === 'api-stg.eggy.sh') {
    return 'eggysh-stg'
  }
  if (hostname === 'hot.eggy.sh' || hostname === 'api-hot.eggy.sh') {
    return 'eggysh-hot'
  }
  return 'eggysh'
}

export function resolveKnownEggyAppId(slug?: string | null): number | null {
  const normalized = String(slug ?? '').trim().toLowerCase()
  if (!normalized || !Object.hasOwn(KNOWN_EGGY_GITHUB_APPS, normalized)) {
    return null
  }
  return KNOWN_EGGY_GITHUB_APPS[normalized as KnownEggyGitHubAppSlug]
}

export function resolveEnvironmentEggyAppId(
  envLike: Record<string, string | undefined> | undefined = globalThis.process?.env
): number | null {
  for (const raw of [envLike?.GITHUB_APP_ID, envLike?.EGGY_GITHUB_APP_ID]) {
    const parsed = Number.parseInt(String(raw ?? '').trim(), 10)
    if (Number.isSafeInteger(parsed) && parsed >= 1) {
      return parsed
    }
  }
  return resolveKnownEggyAppId(envLike?.GITHUB_APP_SLUG || envLike?.EGGY_GITHUB_APP_SLUG)
}

export function resolveEnvironmentBypassAppIds(
  envLike: Record<string, string | undefined> | undefined = globalThis.process?.env
): number[] {
  const ids: number[] = []
  const seen = new Set<number>()
  const primary = resolveEnvironmentEggyAppId(envLike)
  if (primary !== null) {
    seen.add(primary)
    ids.push(primary)
  }
  for (const csv of [envLike?.EGGY_BYPASS_APP_IDS, envLike?.GITHUB_BYPASS_APP_IDS]) {
    for (const part of String(csv ?? '').split(',')) {
      const parsed = Number.parseInt(part.trim(), 10)
      if (Number.isSafeInteger(parsed) && parsed >= 1 && !seen.has(parsed)) {
        seen.add(parsed)
        ids.push(parsed)
      }
    }
  }
  return ids
}
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])
const WILDCARD_REBIND_DOMAINS = [
  '.sslip.io',
  '.nip.io',
  '.xip.io',
  '.localtest.me',
  '.lvh.me'
] as const

export function isLoopbackHostname(hostname: string): boolean {
  const clean = String(hostname ?? '').trim().toLowerCase()
  return LOOPBACK_HOSTS.has(clean)
}

export function isPrivateOrReservedIpAddress(rawIp: string): boolean {
  const ip = String(rawIp ?? '').trim().replace(/^\[|\]$/g, '').toLowerCase()
  const ver = isIP(ip)
  if (ver === 4) {
    const parts = ip.split('.').map((n) => Number(n))
    const [a = -1, b = -1] = parts
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 169 && b === 254) return true // Link-local & AWS/GCP/Azure 169.254.169.254 metadata
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true // CGNAT / Tailscale
    if (a === 198 && (b === 18 || b === 19)) return true
    if (a >= 224) return true // Multicast & reserved
    return false
  }
  if (ver === 6) {
    const noZone = ip.split('%')[0] ?? ''
    const lastColon = noZone.lastIndexOf(':')
    const lastPart = noZone.slice(lastColon + 1)
    let normalized = noZone
    if (lastPart.includes('.')) {
      const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lastPart)
      if (!m) return true
      const o = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]
      if (o.some((n) => n > 255)) return true
      normalized = `${noZone.slice(0, lastColon + 1)}${((o[0]! << 8) | o[1]!).toString(16)}:${((o[2]! << 8) | o[3]!).toString(16)}`
    }
    const halves = normalized.split('::')
    if (halves.length > 2) return true
    const parseHalf = (h: string): number[] | null => {
      if (!h) return []
      const res: number[] = []
      for (const p of h.split(':')) {
        if (!/^[0-9a-f]{1,4}$/i.test(p)) return null
        res.push(Number.parseInt(p, 16))
      }
      return res
    }
    const head = parseHalf(halves[0]!)
    const rest = halves.length === 2 ? parseHalf(halves[1]!) : []
    if (!head || !rest) return true
    const explicit = head.length + rest.length
    const groups =
      halves.length === 1
        ? explicit === 8
          ? head
          : null
        : explicit <= 7
          ? [...head, ...new Array<number>(8 - explicit).fill(0), ...rest]
          : null
    if (!groups) return true
    const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0] = groups
    const checkEmbeddedV4 = (hi: number, lo: number) =>
      isPrivateOrReservedIpAddress(`${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`)
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0 || g5 === 0xffff)) {
      return g5 === 0 && g6 === 0 ? true : checkEmbeddedV4(g6, groups[7] ?? 0)
    }
    if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
      return checkEmbeddedV4(g6, groups[7] ?? 0)
    }
    if (g0 === 0x2002) {
      return checkEmbeddedV4(g1, g2)
    }
    return (
      (g0 & 0xfe00) === 0xfc00 ||
      (g0 & 0xffc0) === 0xfe80 ||
      (g0 & 0xffc0) === 0xfec0 ||
      (g0 & 0xff00) === 0xff00
    )
  }
  return true
}

export function hasPrivateWildcardDnsIp(hostname: string): boolean {
  const cleanHost = String(hostname ?? '').trim().replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase()
  if (cleanHost === 'localtest.me' || cleanHost === 'lvh.me') return true
  if (!WILDCARD_REBIND_DOMAINS.some((suf) => cleanHost.endsWith(suf))) return false
  if (cleanHost.endsWith('.localtest.me') || cleanHost.endsWith('.lvh.me')) return true
  const embeddedIpv4Match = cleanHost.match(
    /(?:^|[.-])(\d{1,3})[.-](\d{1,3})[.-](\d{1,3})[.-](\d{1,3})(?:[.-]|$)/
  )
  if (embeddedIpv4Match) {
    const candidateIp = `${embeddedIpv4Match[1]}.${embeddedIpv4Match[2]}.${embeddedIpv4Match[3]}.${embeddedIpv4Match[4]}`
    if (isIP(candidateIp) === 4 && isPrivateOrReservedIpAddress(candidateIp)) {
      return true
    }
  }
  const embeddedHexIpv4 = cleanHost.match(/(?:^|[.-])([0-9a-f]{8})(?:[.-]|$)/i)
  if (embeddedHexIpv4?.[1]) {
    const hex = embeddedHexIpv4[1]
    const candidateIp = [
      Number.parseInt(hex.slice(0, 2), 16),
      Number.parseInt(hex.slice(2, 4), 16),
      Number.parseInt(hex.slice(4, 6), 16),
      Number.parseInt(hex.slice(6, 8), 16)
    ].join('.')
    if (isPrivateOrReservedIpAddress(candidateIp)) {
      return true
    }
  }
  return false
}

export async function assertPublicDnsResolution(
  hostname: string,
  label = 'Remote endpoint',
  dnsLookupFn?: (host: string) => Promise<Array<{ address: string }>>
): Promise<void> {
  const cleanHost = String(hostname ?? '').trim().replace(/^\[|\]$/g, '').toLowerCase()
  if (!cleanHost) {
    throw new CliError(`${label} hostname cannot be empty.`)
  }
  if (isIP(cleanHost) !== 0) {
    if (isPrivateOrReservedIpAddress(cleanHost)) {
      throw new CliError(
        `Refusing ${label} request against private/reserved IP '${cleanHost}'.`
      )
    }
    return
  }
  if (cleanHost === 'metadata.google.internal' || hasPrivateWildcardDnsIp(cleanHost)) {
    throw new CliError(
      `Refusing ${label} request against internal or private wildcard DNS hostname '${cleanHost}'.`
    )
  }
  const lookupImpl =
    dnsLookupFn ?? ((host: string) => dnsLookup(host, { all: true, verbatim: true }))
  let resolvedRecords: Array<{ address: string }> = []
  try {
    resolvedRecords = await lookupImpl(cleanHost)
  } catch (dnsErr) {
    const detail = dnsErr instanceof Error ? dnsErr.message : String(dnsErr)
    throw new CliError(`${label} DNS lookup failed for '${cleanHost}': ${detail}`)
  }
  if (resolvedRecords.length === 0) {
    throw new CliError(`${label} DNS lookup returned no records for '${cleanHost}'.`)
  }
  for (const rec of resolvedRecords) {
    if (isPrivateOrReservedIpAddress(rec.address)) {
      throw new CliError(
        `Refusing ${label} request against '${cleanHost}': hostname resolved to private/reserved IP '${rec.address}'.`
      )
    }
  }
}
const MAX_ERROR_MESSAGE_CHARS = 300
const REQUIRED_STATUS_COMPONENTS = new Set([
  'API Requests',
  'Git Operations',
  'Issues',
  'Pull Requests'
])

export type GovernanceAccountMode = 'personal' | 'organization'
export type AllowedMergeMethod = 'merge' | 'squash' | 'rebase'

export interface GitHubResponse<T = unknown> {
  status: number
  ok: boolean
  data: T | null
  errorMessage: string
  headers?: Record<string, string>
}

export interface AuthenticatedIdentity {
  id: number
  nodeId: string
  login: string
  name: string
  email: string
  accountType: GovernanceAccountMode
  scopes: string[]
}

export interface BranchRulesetOptions {
  mode: GovernanceAccountMode
  botReviewer?: string
  mainBranch: string
  devBranch: string
  releaseBranch?: string | null
  hotfixBranch?: string | null
  dependabotPoolBranch?: string | null
  /** Required status check contexts (default: ['validate'] from eggy-gitops pr.yml). Empty array disables the rule. */
  requiredStatusChecks?: string[]
  /** Pin required status checks to a specific GitHub App integration ID (defaults to 15368 for GitHub Actions on github.com). Set null to omit. */
  statusCheckIntegrationId?: number | null
  /** Optional explicit per-check integration bindings (overrides `requiredStatusChecks` when provided). */
  requiredStatusCheckSpecs?: Array<{ context: string; integrationId?: number | null }>
  /** Optional temporary override for `dev` approving review count during automated repo bootstrap (`feat: init scaff`). */
  devRequiredApprovalsOverride?: number
  /** Optional temporary override for `main` approving review count during automated repo bootstrap (`release: v0.0.1`). */
  mainRequiredApprovalsOverride?: number
  /** Optional installed Eggy GitHub App ID granted bypass ONLY on `dev`/`hotfix`/`release`/`chore/dependabot` (`main` & tags remain 0-bypass). */
  eggyAppId?: number | null
  /** Optional additional installed Eggy GitHub App IDs (multi-env installs) granted bypass on `dev`/`hotfix`/`release`/`chore/dependabot`. */
  eggyAppIds?: number[] | null
}

export interface CreatedIssue {
  number: number
  nodeId: string
  title: string
  htmlUrl: string
}

export interface InitialRemoteCommitResult {
  commitSha: string
  verified: boolean
}

export type GitHubAppInstallStatus =
  | 'already-installed-all'
  | 'added-to-installation'
  | 'manual-install-required'
  | 'skipped'

export interface GitHubAppInstallResult {
  appSlug: string
  appId?: number
  appUrl: string
  installed: boolean
  status: GitHubAppInstallStatus
  installationId?: number
  installUrl: string
  message: string
}

export interface GitHubClient {
  apiUrl: string
  graphqlUrl?: string
  request: <T = unknown>(
    path: string,
    init?: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; body?: unknown }
  ) => Promise<GitHubResponse<T>>
  graphql?: <T = unknown>(
    query: string,
    variables?: Record<string, unknown>
  ) => Promise<{ status: number; ok: boolean; data: T | null; errorMessage: string }>
  getAuthenticatedUser: () => Promise<{ login: string }>
  verifyAuthAndIdentity?: (hostname?: string) => Promise<AuthenticatedIdentity>
  checkRepositoryAvailable?: (
    owner: string,
    repoName: string
  ) => Promise<{
    available: true
    ownerLogin: string
    ownerId: number
    ownerType: GovernanceAccountMode
  }>
  createVerifiedInitialCommit?: (options: {
    owner: string
    repo: string
    branch: string
    path: string
    content: string
    commitTitle: string
    commitDescription?: string
  }) => Promise<InitialRemoteCommitResult>
  hardenRepositorySettings?: (
    owner: string,
    repo: string,
    options: { isPublic: boolean }
  ) => Promise<{ warnings: string[] }>
  getBranchSha?: (owner: string, repo: string, branch: string) => Promise<string>
  createRemoteBranch?: (owner: string, repo: string, branch: string, sha: string) => Promise<void>
  updateRemoteBranch?: (
    owner: string,
    repo: string,
    branch: string,
    sha: string,
    force?: boolean
  ) => Promise<void>
  applyRepositoryRulesets?: (
    owner: string,
    repo: string,
    options: BranchRulesetOptions & { phase?: 'all' | 'tags-only' | 'branches-only' }
  ) => Promise<{
    applied: boolean
    warnings: string[]
    rulesetIdsByName?: Record<string, number>
  }>
  updateDevRulesetAppBypass?: (
    owner: string,
    repo: string,
    rulesetId: number,
    options: BranchRulesetOptions
  ) => Promise<boolean>
  updatePoolRulesetAppBypass?: (
    owner: string,
    repo: string,
    rulesetId: number,
    options: BranchRulesetOptions
  ) => Promise<boolean>
  updateMainRulesetGovernance?: (
    owner: string,
    repo: string,
    rulesetId: number,
    options: BranchRulesetOptions
  ) => Promise<boolean>
  createIssue?: (
    owner: string,
    repo: string,
    title: string,
    body: string,
    options?: { labels?: readonly string[]; assignees?: readonly string[] }
  ) => Promise<CreatedIssue>
  createLinkedBranch?: (options: {
    owner: string
    repo: string
    repositoryNodeId?: string
    issueNodeId?: string
    issueNumber?: number
    baseSha: string
    branchName: string
    requireIssueLink?: boolean
  }) => Promise<string>
  listUserSshSigningKeys?: () => Promise<string[]>
  registerUserSshSigningKey?: (title: string, publicKey: string) => Promise<boolean>
  resolvePublicGitHubAppId?: (appSlug: string) => Promise<number | null>
  ensureGitHubAppInstalled?: (options: {
    appSlug: string
    ownerLogin: string
    ownerId?: number
    ownerType?: GovernanceAccountMode
    repositoryId: number
    repositoryName: string
  }) => Promise<GitHubAppInstallResult>
}

export function normalizeApiUrl(raw = 'https://api.github.com', label = 'GITHUB_API_URL'): string {
  let url: URL
  try {
    url = new URL(String(raw).trim())
  } catch {
    throw new CliError(`${label} is not a valid URL.`)
  }

  if (url.username || url.password) {
    throw new CliError(`${label} must not contain credentials.`)
  }
  if (url.search || url.hash) {
    throw new CliError(`${label} must not contain query or fragment parameters.`)
  }

  const lowerHost = url.hostname.toLowerCase()
  const isLoopback = LOOPBACK_HOSTS.has(lowerHost)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) {
    throw new CliError(`${label} must use HTTPS.`)
  }
  if (!isLoopback) {
    const bareHost = lowerHost.replace(/^\[|\]$/g, '')
    if (
      (isIP(bareHost) !== 0 && isPrivateOrReservedIpAddress(bareHost)) ||
      bareHost === 'metadata.google.internal' ||
      bareHost.endsWith('.localhost') ||
      bareHost.startsWith('localhost.') ||
      bareHost === 'localdomain' ||
      bareHost.endsWith('.localdomain') ||
      hasPrivateWildcardDnsIp(bareHost)
    ) {
      throw new CliError(
        `${label} must not target a private, link-local, or cloud-metadata IP address ('${url.hostname}').`
      )
    }
  }

  return stripTrailingSlashes(url.toString())
}

export function parsePositiveIntFlag(
  raw: string | number | undefined,
  fallback: number,
  options?: { min?: number; max?: number; flagName?: string }
): number {
  if (raw === undefined || raw === '') return fallback
  const parsed = Number(raw)
  const flagName = options?.flagName ?? '--timeout-ms'
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new CliError(`Invalid ${flagName} value: '${String(raw)}'.`)
  }
  const min = options?.min ?? 1_000
  const max = options?.max ?? Number.MAX_SAFE_INTEGER
  return Math.min(max, Math.max(min, Math.floor(parsed)))
}

export function parseTimeoutMs(raw: string | number | undefined, fallback = 15_000): number {
  return parsePositiveIntFlag(raw, fallback, { min: 1_000, max: 120_000, flagName: '--timeout-ms' })
}

export function encodeRefPath(ref: string): string {
  return ref
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

function extractApiErrorMessage(data: unknown, status: number): string {
  if (data && typeof data === 'object') {
    const record = data as { message?: unknown; errors?: unknown }
    const base = typeof record.message === 'string' ? record.message.trim() : ''
    let detail = ''
    if (Array.isArray(record.errors) && record.errors.length > 0) {
      const first = record.errors[0]
      if (typeof first === 'string') {
        detail = first
      } else if (
        first &&
        typeof first === 'object' &&
        typeof (first as { message?: unknown }).message === 'string'
      ) {
        detail = String((first as { message: string }).message)
      }
    }
    const combined = [base, detail]
      .filter(Boolean)
      .join(' — ')
      .replace(/[\x00-\x1f\x7f]+/g, ' ')
      .trim()
    if (combined) {
      return combined.length > MAX_ERROR_MESSAGE_CHARS
        ? `${combined.slice(0, MAX_ERROR_MESSAGE_CHARS)}…`
        : combined
    }
  }
  return `HTTP ${status}`
}

function isNetworkOfflineError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  const causeCode =
    err && typeof err === 'object' && 'cause' in err && err.cause && typeof err.cause === 'object'
      ? String((err.cause as { code?: unknown }).code ?? '')
      : ''
  return (
    /fetch failed|network|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|ETIMEDOUT/i.test(
      `${message} ${causeCode}`
    ) && !/redirect/i.test(message)
  )
}

function isTransientStaleSocketError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  const causeMsg =
    err && typeof err === 'object' && 'cause' in err && err.cause && typeof err.cause === 'object'
      ? `${String((err.cause as { code?: unknown }).code ?? '')} ${String((err.cause as { message?: unknown }).message ?? '')}`
      : ''
  return /UND_ERR_SOCKET|other side closed|ECONNRESET|EPIPE/i.test(`${message} ${causeMsg}`)
}

async function fetchConnectivityProbe(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch (err) {
    if (isTransientStaleSocketError(err)) {
      return await fetch(url, init)
    }
    throw err
  }
}

/**
 * Steps 3 & 4: Verify internet connectivity and that required GitHub REST,
 * GraphQL, Git, Issues, and Pull Requests APIs are available.
 */
export async function checkOnlineAndApiAvailability(options?: {
  apiUrl?: string
  graphqlUrl?: string
  statusUrl?: string
  timeoutMs?: string | number
}): Promise<void> {
  const baseApi = normalizeApiUrl(options?.apiUrl || 'https://api.github.com', 'GITHUB_API_URL')
  const baseGraphql = normalizeApiUrl(
    options?.graphqlUrl || `${baseApi}/graphql`,
    'GITHUB_GRAPHQL_URL'
  )
  const timeoutMs = parseTimeoutMs(options?.timeoutMs, 15_000)

  let restRes: Response
  try {
    restRes = await fetchConnectivityProbe(`${baseApi}/rate_limit`, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': USER_AGENT
      }
    })
  } catch (err) {
    if (isNetworkOfflineError(err)) {
      throw new CliError(
        'Offline: unable to connect to GitHub. Check your internet connection and try again.'
      )
    }
    const msg = err instanceof Error ? err.message : String(err)
    throw new CliError(`Failed to reach GitHub REST API (${baseApi}): ${msg}`)
  }

  if (restRes.status >= 500) {
    throw new CliError(
      `GitHub REST API is currently unavailable (HTTP ${restRes.status}). Try again later.`
    )
  }

  let gqlRes: Response
  try {
    gqlRes = await fetchConnectivityProbe(baseGraphql, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT
      },
      body: JSON.stringify({ query: 'query { __typename }' })
    })
  } catch (err) {
    if (isNetworkOfflineError(err)) {
      throw new CliError(
        'Offline: unable to connect to GitHub GraphQL API. Check your internet connection and try again.'
      )
    }
    const msg = err instanceof Error ? err.message : String(err)
    throw new CliError(`Failed to reach GitHub GraphQL API (${baseGraphql}): ${msg}`)
  }

  if (gqlRes.status >= 500) {
    throw new CliError(
      `GitHub GraphQL API is currently unavailable (HTTP ${gqlRes.status}). Try again later.`
    )
  }

  const resolvedStatusUrl =
    options?.statusUrl?.trim() ||
    (baseApi === 'https://api.github.com'
      ? 'https://www.githubstatus.com/api/v2/components.json'
      : '')

  if (resolvedStatusUrl) {
    const validStatusUrl = normalizeApiUrl(resolvedStatusUrl, 'GITHUB_STATUS_URL')
    try {
      const statusRes = await fetch(validStatusUrl, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT }
      })
      if (statusRes.ok) {
        const body = (await statusRes.json()) as {
          components?: Array<{ name?: unknown; status?: unknown }>
        }
        const degraded = (body.components || []).filter(
          (c) =>
            typeof c?.name === 'string' &&
            REQUIRED_STATUS_COMPONENTS.has(c.name) &&
            (c.status === 'major_outage' || c.status === 'partial_outage')
        )
        if (degraded.length > 0) {
          const list = degraded.map((c) => `${String(c.name)} (${String(c.status)})`).join(', ')
          throw new CliError(`Required GitHub services are experiencing an outage: ${list}.`)
        }
      }
    } catch (err) {
      if (err instanceof CliError) throw err
    }
  }
}

export async function checkNpmRegistryAvailability(options?: {
  apiUrl?: string
  registryUrl?: string
  timeoutMs?: string | number
}): Promise<void> {
  const baseApi = normalizeApiUrl(options?.apiUrl || 'https://api.github.com', 'GITHUB_API_URL')
  const rawRegistry =
    options?.registryUrl?.trim() ||
    (baseApi === 'https://api.github.com' ? 'https://registry.npmjs.org/-/ping' : '')
  if (!rawRegistry) return

  const validRegistry = normalizeApiUrl(rawRegistry, 'NPM_REGISTRY_PING_URL')
  const timeoutMs = parseTimeoutMs(options?.timeoutMs, 10_000)
  let res: Response
  try {
    res = await fetch(validRegistry, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT }
    })
  } catch (err) {
    if (isNetworkOfflineError(err)) {
      throw new CliError(
        `Offline: unable to connect to npm package registry (${validRegistry}). Check your internet connection and try again.`
      )
    }
    const msg = err instanceof Error ? err.message : String(err)
    throw new CliError(`Failed to reach npm package registry (${validRegistry}): ${msg}`)
  }

  if (res.status >= 500) {
    throw new CliError(
      `npm package registry (${validRegistry}) is currently unavailable (HTTP ${res.status}). Try again later.`
    )
  }
}

export function isGitHubRulesetPlanRestrictionError(status: number, message: unknown): boolean {
  if (status !== 403) return false
  const text = String(message ?? '')
  return /upgrade to github|make this repository public|rulesets?\b.*not (?:available|supported)|not (?:available|supported).*(?:current )?plan|enable this feature/i.test(
    text
  )
}

export function isGitHubDraftPrPlanRestrictionError(status: number, message: unknown): boolean {
  if (status !== 403 && status !== 422 && status !== 200) return false
  const text = String(message ?? '')
  return /draft pull requests?\b.*not (?:supported|available)|not supported.*current plan|upgrade to github|make this repository public/i.test(
    text
  )
}

export function formatUnprotectedRepositoryWarning(params: {
  repository: string
  mode: GovernanceAccountMode
  mainBranch: string
  devBranch: string
  isPrivate?: boolean
  unprotectedBranches?: readonly string[]
  planRestricted?: boolean
  deleteBranchOnMergeDisabled?: boolean
}): string {
  const owner = params.repository.split('/')[0] || params.repository
  const branchList = (
    params.unprotectedBranches && params.unprotectedBranches.length > 0
      ? params.unprotectedBranches
      : [params.mainBranch, params.devBranch]
  )
    .map((b) => `'${b}'`)
    .join(', ')

  if (params.isPrivate !== false || params.planRestricted) {
    const upgradeTarget =
      params.mode === 'organization'
        ? `Upgrade organization '${owner}' to GitHub Team/Enterprise`
        : `Upgrade '${owner}' to GitHub Pro`
    const deleteGuardText =
      params.deleteBranchOnMergeDisabled === true
        ? ` and auto-delete-branch-on-merge is disabled to protect '${params.devBranch}'`
        : ''
    return `UNPROTECTED PRIVATE REPOSITORY WARNING: '${params.repository}' is proceeding without GitHub Branch & Tag Rulesets on ${branchList} (GitHub Free blocks Rulesets on private repositories). Eggy software GitFlow guards & local .githooks remain active${deleteGuardText}, but server-side GitHub branch protection is NOT active. ${upgradeTarget} (or make '${params.repository}' public) and run 'eggy init' (or comment '/eggy setup') to lock zero-bypass protection.`
  }

  return `UNPROTECTED REPOSITORY WARNING: '${params.repository}' is proceeding while required branch(es) (${branchList}) are unprotected on GitHub. GitHub Branch & Tag Rulesets are 100% free ($0) on public repositories — run 'eggy init' (or comment '/eggy setup') to lock zero-bypass branch & tag protection.`
}

export interface RemoteRepositoryProtectionStatus {
  isPrivate: boolean | null
  ownerMode: GovernanceAccountMode
  unprotectedBranches: string[]
  planRestricted: boolean
  warning: string | null
}

export async function inspectRemoteRepositoryProtection(
  client: Pick<GitHubClient, 'request'>,
  params: {
    owner: string
    repo: string
    mainBranch: string
    devBranch: string
    branchesToCheck?: readonly string[]
    fallbackMode?: GovernanceAccountMode
    checkRulesetsEndpoint?: boolean
  }
): Promise<RemoteRepositoryProtectionStatus> {
  const fullRepo = `${params.owner}/${params.repo}`
  const repoPath = `/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}`
  const branchesToCheck = Array.from(
    new Set(
      (params.branchesToCheck && params.branchesToCheck.length > 0
        ? params.branchesToCheck
        : [params.mainBranch, params.devBranch]
      ).filter(Boolean)
    )
  )
  let isPrivate: boolean | null = null
  let ownerMode: GovernanceAccountMode = params.fallbackMode ?? 'personal'
  let planRestricted = false
  let deleteBranchOnMergeDisabled = false
  const unprotectedBranches: string[] = []

  if (params.checkRulesetsEndpoint) {
    try {
      const rsRes = await client.request<unknown>(`${repoPath}/rulesets?per_page=100`)
      if (isGitHubRulesetPlanRestrictionError(rsRes.status, rsRes.errorMessage)) {
        planRestricted = true
      }
    } catch {
      // Preserve remaining branch observations even if rulesets endpoint fails
    }
  }
  for (const br of branchesToCheck) {
    try {
      const brRes = await client.request<{ protected?: unknown }>(
        `${repoPath}/branches/${encodeRefPath(br)}`
      )
      if (brRes.ok && brRes.data && typeof brRes.data === 'object' && brRes.data.protected === false) {
        unprotectedBranches.push(br)
      }
    } catch {
      // Continue inspecting remaining branches
    }
  }
  if (planRestricted || unprotectedBranches.length > 0) {
    try {
      const repoRes = await client.request<{
        private?: unknown
        delete_branch_on_merge?: unknown
        owner?: { type?: unknown }
      }>(repoPath)
      if (repoRes.ok && repoRes.data && typeof repoRes.data === 'object') {
        if (typeof repoRes.data.private === 'boolean') {
          isPrivate = repoRes.data.private
        }
        if (repoRes.data.delete_branch_on_merge === false) {
          deleteBranchOnMergeDisabled = true
        }
        if (String(repoRes.data.owner?.type || '').toLowerCase() === 'organization') {
          ownerMode = 'organization'
        }
      }
    } catch {
      // Metadata lookup is best-effort; preserve already-collected protection observations
    }
    const warning = formatUnprotectedRepositoryWarning({
      repository: fullRepo,
      mode: ownerMode,
      mainBranch: params.mainBranch,
      devBranch: params.devBranch,
      isPrivate: isPrivate ?? planRestricted,
      unprotectedBranches:
        unprotectedBranches.length > 0 ? unprotectedBranches : [params.mainBranch, params.devBranch],
      planRestricted,
      deleteBranchOnMergeDisabled
    })
    return {
      isPrivate,
      ownerMode,
      unprotectedBranches,
      planRestricted,
      warning
    }
  }

  return {
    isPrivate,
    ownerMode,
    unprotectedBranches: [],
    planRestricted: false,
    warning: null
  }
}

export function formatUnsupportedPrivateRepoRulesetsMessage(params: {
  repository: string
  mode: GovernanceAccountMode
  mainBranch: string
  devBranch: string
}): string {
  const owner = params.repository.split('/')[0] || params.repository
  if (params.mode === 'organization') {
    return `Repository '${params.repository}' cannot enforce GitHub Branch & Tag Rulesets on '${params.mainBranch}' and '${params.devBranch}' because GitHub Free blocks Rulesets on private organization repositories. Upgrade organization '${owner}' to GitHub Team/Enterprise, or make '${params.repository}' public.`
  }
  return `Repository '${params.repository}' cannot enforce GitHub Branch & Tag Rulesets on '${params.mainBranch}' and '${params.devBranch}' because GitHub Free blocks Rulesets on private personal repositories. Upgrade '${owner}' to GitHub Pro, or make '${params.repository}' public.`
}

export function buildRulesetPayloads(options: BranchRulesetOptions): Array<Record<string, unknown>> {
  const cleanBot = options.botReviewer?.trim().toLowerCase() ?? ''
  const hasBotReviewer = Boolean(cleanBot && cleanBot !== 'none')
  const isOrg = options.mode === 'organization'
  // Personal solo developer repos keep 0 human approvals (GitHub forbids PR self-approval and bot reviews
  // do not satisfy human approval counts) while enforcing `required_review_thread_resolution: true` when
  // CodeRabbit / botReviewer is active so unresolved findings still gate merging.
  // Organization: strict 2-member rule (1 PR creator + 1 distinct reviewer via require_last_push_approval).
  const requiredApprovals = isOrg ? 1 : 0

  const sharedPrReviewParams = {
    required_approving_review_count: requiredApprovals,
    dismiss_stale_reviews_on_push: isOrg || hasBotReviewer,
    require_code_owner_review: isOrg,
    require_last_push_approval: isOrg,
    required_review_thread_resolution: isOrg || hasBotReviewer
  }

  const integrationId =
    options.statusCheckIntegrationId === undefined
      ? GITHUB_ACTIONS_INTEGRATION_ID
      : options.statusCheckIntegrationId

  const resolvedStatusSpecs: Array<{ context: string; integration_id?: number }> =
    options.requiredStatusCheckSpecs !== undefined
      ? options.requiredStatusCheckSpecs
          .map((spec) => ({
            context: spec.context.trim(),
            ...(typeof spec.integrationId === 'number' ? { integration_id: spec.integrationId } : {})
          }))
          .filter((spec) => Boolean(spec.context))
      : (options.requiredStatusChecks ?? ['validate'])
          .map((ctx) => ctx.trim())
          .filter(Boolean)
          .map((context) =>
            typeof integrationId === 'number'
              ? { context, integration_id: integrationId }
              : { context }
          )

  const statusChecksRules: Array<Record<string, unknown>> =
    resolvedStatusSpecs.length > 0
      ? [
          {
            type: 'required_status_checks',
            parameters: {
              strict_required_status_checks_policy: true,
              do_not_enforce_on_create: true,
              required_status_checks: resolvedStatusSpecs
            }
          }
        ]
      : []

  // 1. Main branch ruleset: signed commits required + ONLY merge commits allowed (no squash, no rebase)
  const mainApprovals =
    typeof options.mainRequiredApprovalsOverride === 'number' &&
    options.mainRequiredApprovalsOverride >= 0
      ? options.mainRequiredApprovalsOverride
      : requiredApprovals
  const mainPrReviewParams = {
    ...sharedPrReviewParams,
    required_approving_review_count: mainApprovals,
    ...(mainApprovals === 0
      ? { require_code_owner_review: false, require_last_push_approval: false }
      : {})
  }

  const mainRuleset: Record<string, unknown> = {
    name: `Eggy ${options.mainBranch} Protection`,
    target: 'branch',
    enforcement: 'active',
    bypass_actors: [],
    conditions: {
      ref_name: {
        include: [`refs/heads/${options.mainBranch}`],
        exclude: []
      }
    },
    rules: [
      { type: 'deletion' },
      { type: 'non_fast_forward' },
      { type: 'required_signatures' },
      {
        type: 'pull_request',
        parameters: {
          ...mainPrReviewParams,
          allowed_merge_methods: ['merge'] satisfies AllowedMergeMethod[]
        }
      },
      ...statusChecksRules
    ]
  }

  // 2. Dev ruleset: permanent integration branch protected against deletion, signed commits + ONLY squash merges allowed
  // (only `eggyAppId` Integration can fast-forward/merge `main -> dev` post-release back-sync; 0 human bypasses!)
  const devIncludeRefs = [`refs/heads/${options.devBranch}`]

  const collectedAppIds: number[] = []
  const seenAppIds = new Set<number>()
  for (const rawId of [options.eggyAppId, ...(options.eggyAppIds ?? [])]) {
    if (typeof rawId === 'number' && Number.isSafeInteger(rawId) && rawId >= 1 && !seenAppIds.has(rawId)) {
      seenAppIds.add(rawId)
      collectedAppIds.push(rawId)
    }
  }
  const devBypassActors = collectedAppIds.map((actor_id) => ({
    actor_id,
    actor_type: 'Integration',
    bypass_mode: 'always'
  }))

  const devApprovals =
    typeof options.devRequiredApprovalsOverride === 'number' &&
    options.devRequiredApprovalsOverride >= 0
      ? options.devRequiredApprovalsOverride
      : requiredApprovals
  const devPrReviewParams = {
    ...sharedPrReviewParams,
    required_approving_review_count: devApprovals,
    ...(devApprovals === 0
      ? { require_code_owner_review: false, require_last_push_approval: false }
      : {})
  }

  const devRuleset: Record<string, unknown> = {
    name: `Eggy ${options.devBranch} Protection`,
    target: 'branch',
    enforcement: 'active',
    bypass_actors: devBypassActors,
    conditions: {
      ref_name: {
        include: devIncludeRefs,
        exclude: []
      }
    },
    rules: [
      { type: 'deletion' },
      { type: 'non_fast_forward' },
      { type: 'required_signatures' },
      {
        type: 'pull_request',
        parameters: {
          ...devPrReviewParams,
          allowed_merge_methods: ['squash'] satisfies AllowedMergeMethod[]
        }
      },
      ...statusChecksRules
    ]
  }

  // 3. Ephemeral Release & Hotfix branches (`refs/heads/release/v*`, `refs/heads/hotfix/v*`, or custom stems):
  // signed commits + squash-only for `fix/*` bugfixes, NO `deletion` lock so they are automatically deleted upon merging into `main`!
  const resolvedReleaseStem =
    options.releaseBranch &&
    options.releaseBranch.trim() &&
    options.releaseBranch.trim().toLowerCase() !== 'none'
      ? stripTrailingSlashes(
          options.releaseBranch
            .trim()
            .replace(/\/v\*$/, '')
            .replace(/\/\*$/, '')
        ) || 'release'
      : 'release'
  const resolvedHotfixStem =
    options.hotfixBranch === undefined
      ? 'hotfix'
      : options.hotfixBranch && options.hotfixBranch.trim().toLowerCase() !== 'none'
        ? stripTrailingSlashes(
            options.hotfixBranch
              .trim()
              .replace(/\/v\*$/, '')
              .replace(/\/\*$/, '')
          ) || 'hotfix'
        : null
  const releaseAndHotfixIncludeRefs: string[] = []
  if (
    resolvedReleaseStem &&
    resolvedReleaseStem !== options.mainBranch &&
    resolvedReleaseStem !== options.devBranch
  ) {
    releaseAndHotfixIncludeRefs.push(
      `refs/heads/${resolvedReleaseStem}/v*`,
      `refs/heads/${resolvedReleaseStem}/*`
    )
  }
  if (
    resolvedHotfixStem &&
    resolvedHotfixStem !== options.mainBranch &&
    resolvedHotfixStem !== options.devBranch &&
    resolvedHotfixStem !== resolvedReleaseStem
  ) {
    releaseAndHotfixIncludeRefs.push(
      `refs/heads/${resolvedHotfixStem}/v*`,
      `refs/heads/${resolvedHotfixStem}/*`,
      `refs/heads/${resolvedHotfixStem}`
    )
  }

  const releaseRuleset: Record<string, unknown> = {
    name: 'Eggy release Protection',
    target: 'branch',
    enforcement: 'active',
    bypass_actors: devBypassActors,
    conditions: {
      ref_name: {
        include: releaseAndHotfixIncludeRefs,
        exclude: []
      }
    },
    rules: [
      { type: 'non_fast_forward' },
      { type: 'required_signatures' },
      {
        type: 'pull_request',
        parameters: {
          ...sharedPrReviewParams,
          allowed_merge_methods: ['squash'] satisfies AllowedMergeMethod[]
        }
      },
      ...statusChecksRules
    ]
  }

  // 3. Immutable SemVer Tag Ruleset (`v*.*.*`): signed tags required + non-deletable + non-fast-forward blocked
  const semverTagRuleset: Record<string, unknown> = {
    name: 'Eggy SemVer Tag Protection',
    target: 'tag',
    enforcement: 'active',
    bypass_actors: [],
    conditions: {
      ref_name: {
        include: ['refs/tags/v*.*.*'],
        exclude: []
      }
    },
    rules: [{ type: 'deletion' }, { type: 'non_fast_forward' }, { type: 'required_signatures' }]
  }

  // 4. Floating Version Tag Ruleset (`v*` excluding `v*.*.*`, e.g. `v1`, `v1.0`): signed + non-deletable, fast-forward/move allowed for release sync
  const floatingTagRuleset: Record<string, unknown> = {
    name: 'Eggy Floating Tag Protection',
    target: 'tag',
    enforcement: 'active',
    bypass_actors: [],
    conditions: {
      ref_name: {
        include: ['refs/tags/v*'],
        exclude: ['refs/tags/v*.*.*']
      }
    },
    rules: [{ type: 'deletion' }, { type: 'required_signatures' }]
  }

  const baseRulesets = [mainRuleset, devRuleset, releaseRuleset, semverTagRuleset, floatingTagRuleset]
  const cleanPoolBranch = options.dependabotPoolBranch?.trim()
  if (
    cleanPoolBranch &&
    cleanPoolBranch !== options.mainBranch &&
    cleanPoolBranch !== options.devBranch
  ) {
    // Bot-only pool: the `update` rule blocks every ref update (including PR merges) by
    // non-bypass actors, so only the installed Eggy App (which verifies dependency-bot authors)
    // can merge into, reset, or sync the pool. Even when `devBypassActors` is initially empty
    // (e.g. a custom App slug before App installation), emit the ruleset fail-closed so non-App
    // writes remain blocked until the installed App ID is attached via `updatePoolRulesetAppBypass`.
    const dependabotPoolRuleset: Record<string, unknown> = {
      name: DEPENDABOT_POOL_RULESET_NAME,
      target: 'branch',
      enforcement: 'active',
      bypass_actors: devBypassActors,
      conditions: {
        ref_name: {
          include: [`refs/heads/${cleanPoolBranch}`],
          exclude: []
        }
      },
      rules: [
        { type: 'deletion' },
        { type: 'non_fast_forward' },
        { type: 'update', parameters: { update_allows_fetch_and_merge: false } },
        { type: 'required_signatures' },
        {
          type: 'pull_request',
          parameters: {
            ...sharedPrReviewParams,
            required_approving_review_count: 0,
            allowed_merge_methods: ['squash'] satisfies AllowedMergeMethod[]
          }
        },
        ...statusChecksRules
      ]
    }
    return [...baseRulesets, dependabotPoolRuleset]
  }
  return baseRulesets
}

const MAX_API_RESPONSE_BYTES = 10 * 1024 * 1024

async function readBoundedResponseText(res: Response, maxBytes = MAX_API_RESPONSE_BYTES): Promise<string> {
  if (!res.body) {
    const text = await res.text()
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new CliError(`GitHub API response exceeded ${maxBytes} bytes limit.`)
    }
    return text
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        total += value.byteLength
        if (total > maxBytes) {
          await reader.cancel().catch(() => {})
          throw new CliError(`GitHub API response exceeded ${maxBytes} bytes limit.`)
        }
        chunks.push(value)
      }
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks, total).toString('utf8')
}

export function createGitHubClient(options: {
  token: string
  apiUrl?: string
  graphqlUrl?: string
  timeoutMs?: string | number
  fetch?: typeof fetch
  retryCount?: number
  retryBaseDelayMs?: number
}): GitHubClient {
  const token = options.token.trim()
  if (!token) {
    throw new CliError('Missing GitHub authentication token.')
  }

  const baseApi = normalizeApiUrl(options.apiUrl || 'https://api.github.com', 'GITHUB_API_URL')
  const baseGraphql = normalizeApiUrl(
    options.graphqlUrl || `${baseApi}/graphql`,
    'GITHUB_GRAPHQL_URL'
  )
  if (new URL(baseGraphql).hostname.toLowerCase() !== new URL(baseApi).hostname.toLowerCase()) {
    throw new CliError('GITHUB_GRAPHQL_URL host must match GITHUB_API_URL host.')
  }
  const timeoutMs = parseTimeoutMs(options.timeoutMs, 15_000)
  const maxRetries = Math.max(0, Math.min(5, options.retryCount ?? 2))
  const retryBaseMs = Math.max(1, options.retryBaseDelayMs ?? 250)
  const isTransientHttpStatus = (s: number): boolean => s === 429 || s === 502 || s === 503 || s === 504
  const isTransientNetError = (err: unknown): boolean => {
    const msg = err instanceof Error ? err.message : String(err)
    const code = err && typeof err === 'object' && 'cause' in err && err.cause && typeof err.cause === 'object'
      ? String((err.cause as { code?: unknown }).code ?? '') : ''
    return /ECONNRESET|ETIMEDOUT|EAI_AGAIN|UND_ERR_SOCKET|UND_ERR_CONNECT_TIMEOUT|socket hang up/i.test(`${msg} ${code}`)
  }
  const sleepBackoff = async (attempt: number, retryAfterHeader?: string | null): Promise<void> => {
    const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN
    const delay = Number.isFinite(retryAfterSec) && retryAfterSec > 0
      ? Math.min(5_000, Math.round(retryAfterSec * 1_000))
      : Math.round(retryBaseMs * Math.pow(3, attempt) + Math.random() * Math.min(100, retryBaseMs))
    await new Promise((r) => setTimeout(r, delay))
  }

  async function request<T = unknown>(
    path: string,
    init?: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; body?: unknown }
  ): Promise<GitHubResponse<T>> {
    if (!path.startsWith('/') || path.startsWith('//')) {
      throw new CliError(`Invalid GitHub API path: '${path}'.`)
    }
    const method = init?.method ?? 'GET'
    const canRetry = method === 'GET' && maxRetries > 0
    const activeFetch = options.fetch ?? globalThis.fetch
    let res!: Response
    for (let attempt = 0; ; attempt += 1) {
      try {
        res = await activeFetch(`${baseApi}${path}`, {
          method,
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': USER_AGENT,
            ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {})
          },
          body: init?.body !== undefined ? JSON.stringify(init.body) : undefined
        })
        if (canRetry && attempt < maxRetries && isTransientHttpStatus(res.status)) {
          await res.body?.cancel().catch(() => {})
          await sleepBackoff(attempt, res.headers.get('retry-after'))
          continue
        }
        break
      } catch (err) {
        if (canRetry && attempt < maxRetries && isTransientNetError(err)) {
          await sleepBackoff(attempt)
          continue
        }
        if (isNetworkOfflineError(err)) {
          throw new CliError(
            'Offline: lost connection to GitHub API. Check your internet connection.'
          )
        }
        const msg = err instanceof Error ? err.message : String(err)
        throw new CliError(`GitHub API request failed (${method} ${path}): ${msg}`)
      }
    }

    const text = await readBoundedResponseText(res)
    let data: T | null = null
    try {
      data = text ? (JSON.parse(text) as T) : null
    } catch {
      data = null
    }

    const headers: Record<string, string> = {}
    res.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value
    })

    return {
      status: res.status,
      ok: res.ok,
      data,
      errorMessage: res.ok ? '' : extractApiErrorMessage(data, res.status),
      headers
    }
  }

  async function graphql<T = unknown>(
    query: string,
    variables: Record<string, unknown> = {}
  ): Promise<{ status: number; ok: boolean; data: T | null; errorMessage: string }> {
    const activeFetch = options.fetch ?? globalThis.fetch
    const canRetryGraphql =
      maxRetries > 0 && /^\s*(?:query\b|\{)/i.test(query) && !/^\s*mutation\b/i.test(query)
    let res!: Response
    for (let attempt = 0; ; attempt += 1) {
      try {
        res = await activeFetch(baseGraphql, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'User-Agent': USER_AGENT
          },
          body: JSON.stringify({ query, variables })
        })
        if (canRetryGraphql && attempt < maxRetries && isTransientHttpStatus(res.status)) {
          await res.body?.cancel().catch(() => {})
          await sleepBackoff(attempt, res.headers.get('retry-after'))
          continue
        }
        break
      } catch (err) {
        if (canRetryGraphql && attempt < maxRetries && isTransientNetError(err)) {
          await sleepBackoff(attempt)
          continue
        }
        const msg = err instanceof Error ? err.message : String(err)
        throw new CliError(`GitHub GraphQL request failed: ${msg}`)
      }
    }

    const text = await readBoundedResponseText(res)
    let parsed: {
      data?: T
      errors?: Array<{ message?: unknown; type?: unknown }>
      message?: unknown
    } | null = null
    try {
      parsed = text
        ? (JSON.parse(text) as {
            data?: T
            errors?: Array<{ message?: unknown; type?: unknown }>
            message?: unknown
          })
        : null
    } catch {
      parsed = null
    }

    const firstError =
      Array.isArray(parsed?.errors) && parsed.errors.length > 0
        ? String(parsed.errors[0]?.message || 'GraphQL error')
        : typeof parsed?.message === 'string'
          ? parsed.message
          : ''

    const ok = res.ok && (!parsed?.errors || parsed.errors.length === 0)
    return {
      status: res.status,
      ok,
      data: parsed?.data ?? null,
      errorMessage: ok ? '' : firstError || `HTTP ${res.status}`
    }
  }

  async function getAuthenticatedUser(): Promise<{ login: string }> {
    const res = await request<{ login?: unknown }>('/user')
    if (res.status === 401) {
      throw new CliError(
        'GitHub authentication failed (HTTP 401). Run `gh auth login` or check GH_TOKEN / GITHUB_TOKEN.'
      )
    }
    if (!res.ok || typeof res.data?.login !== 'string' || !res.data.login.trim()) {
      throw new CliError(`Failed to resolve authenticated GitHub user (${res.errorMessage}).`)
    }
    return { login: res.data.login.trim() }
  }

  async function verifyAuthAndIdentity(hostname = 'github.com'): Promise<AuthenticatedIdentity> {
    const userRes = await request<{
      id?: unknown
      node_id?: unknown
      login?: unknown
      name?: unknown
      email?: unknown
      type?: unknown
    }>('/user')

    if (userRes.status === 401) {
      throw new CliError(formatLoginInstructions(hostname))
    }
    if (userRes.status === 403) {
      throw new CliError(
        `GitHub API access is not authorized (${userRes.errorMessage}). Ensure your token has repository and issue permissions.`
      )
    }
    if (!userRes.ok || typeof userRes.data?.login !== 'string' || !userRes.data.login.trim()) {
      throw new CliError(`Failed to verify GitHub account (${userRes.errorMessage}).`)
    }

    const rawScopes = userRes.headers?.['x-oauth-scopes']
    const scopes =
      typeof rawScopes === 'string'
        ? rawScopes
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : []

    if (rawScopes !== undefined && !scopes.includes('repo')) {
      const hostFlag = hostname === 'github.com' ? 'github.com' : hostname
      throw new CliError(
        `Authenticated GitHub token is not authorized with required 'repo' scope (current scopes: ${scopes.join(', ') || 'none'}).\nAuthorize required scopes with:\n  gh auth refresh -h ${hostFlag} -s repo,read:org,workflow`
      )
    }

    const gqlCheck = await graphql<{ viewer?: { login?: string } }>(
      'query { viewer { login } }'
    )
    if (gqlCheck.status === 401) {
      throw new CliError(formatLoginInstructions(hostname))
    }
    if (!gqlCheck.ok) {
      throw new CliError(
        `GitHub GraphQL API authorization failed (${gqlCheck.errorMessage}).`
      )
    }

    const id = typeof userRes.data.id === 'number' ? userRes.data.id : 0
    const login = userRes.data.login.trim()
    const nodeId = typeof userRes.data.node_id === 'string' ? userRes.data.node_id : ''
    const name =
      typeof userRes.data.name === 'string' && userRes.data.name.trim()
        ? userRes.data.name.trim()
        : login
    const accountType: GovernanceAccountMode =
      String(userRes.data.type || 'User').toLowerCase() === 'organization'
        ? 'organization'
        : 'personal'

    let email =
      typeof userRes.data.email === 'string' && userRes.data.email.trim()
        ? userRes.data.email.trim()
        : ''

    if (!email) {
      const emailsRes = await request<
        Array<{ email?: unknown; primary?: unknown; verified?: unknown }>
      >('/user/emails')
      if (emailsRes.ok && Array.isArray(emailsRes.data)) {
        const primaryVerified = emailsRes.data.find(
          (e) => e?.primary === true && e?.verified === true && typeof e?.email === 'string'
        )
        const anyVerified = emailsRes.data.find(
          (e) => e?.verified === true && typeof e?.email === 'string'
        )
        const chosen = primaryVerified ?? anyVerified
        if (chosen && typeof chosen.email === 'string') {
          email = chosen.email.trim()
        }
      }
    }

    if (!email) {
      email = id > 0 ? `${id}+${login}@users.noreply.github.com` : `${login}@users.noreply.github.com`
    }

    return { id, nodeId, login, name, email, accountType, scopes }
  }

  async function checkRepositoryAvailable(
    owner: string,
    repoName: string
  ): Promise<{
    available: true
    ownerLogin: string
    ownerId: number
    ownerType: GovernanceAccountMode
  }> {
    const ownerRes = await request<{ id?: unknown; login?: unknown; type?: unknown }>(
      `/users/${encodeURIComponent(owner)}`
    )
    if (ownerRes.status === 404) {
      throw new CliError(`GitHub user or organization '${owner}' does not exist.`)
    }
    if (!ownerRes.ok) {
      throw new CliError(`Failed to inspect GitHub account '${owner}' (${ownerRes.errorMessage}).`)
    }

    const ownerId =
      typeof ownerRes.data?.id === 'number' && Number.isSafeInteger(ownerRes.data.id)
        ? ownerRes.data.id
        : 0
    const ownerLogin =
      typeof ownerRes.data?.login === 'string' && ownerRes.data.login.trim()
        ? ownerRes.data.login.trim()
        : owner
    const ownerType: GovernanceAccountMode =
      String(ownerRes.data?.type || 'User').toLowerCase() === 'organization'
        ? 'organization'
        : 'personal'

    const repoRes = await request(
      `/repos/${encodeURIComponent(ownerLogin)}/${encodeURIComponent(repoName)}`
    )
    if (repoRes.status === 200) {
      throw new CliError(
        `Repository '${ownerLogin}/${repoName}' is not available (already exists on GitHub).`
      )
    }
    if (repoRes.status !== 404) {
      throw new CliError(
        `Failed to check availability of '${ownerLogin}/${repoName}' (${repoRes.errorMessage}).`
      )
    }

    return { available: true, ownerLogin, ownerId, ownerType }
  }

  /**
   * Create the initial commit on `<branch>` via GitHub's Contents API so GitHub
   * automatically signs the commit (green "Verified" badge) without needing local
   * GPG/SSH signing keys or `git push`.
   */
  async function createVerifiedInitialCommit(commitOpts: {
    owner: string
    repo: string
    branch: string
    path: string
    content: string
    commitTitle: string
    commitDescription?: string
  }): Promise<InitialRemoteCommitResult> {
    if (!commitOpts.path.trim() || !commitOpts.content.trim()) {
      throw new CliError('Initial commit must include at least one non-empty file (e.g. README.md).')
    }
    const subject = commitOpts.commitTitle.trim() || 'chore: init commit'
    const body = commitOpts.commitDescription?.trim() || ''
    const message = body ? `${subject}\n\n${body}` : subject

    const res = await request<{
      commit?: { sha?: unknown; verification?: { verified?: unknown } }
    }>(
      `/repos/${encodeURIComponent(commitOpts.owner)}/${encodeURIComponent(commitOpts.repo)}/contents/${encodeRefPath(commitOpts.path)}`,
      {
        method: 'PUT',
        body: {
          message,
          content: Buffer.from(commitOpts.content, 'utf8').toString('base64'),
          branch: commitOpts.branch
        }
      }
    )

    if (!res.ok || typeof res.data?.commit?.sha !== 'string') {
      throw new CliError(
        `Failed to create initial Verified commit on '${commitOpts.owner}/${commitOpts.repo}' (${res.errorMessage}).`
      )
    }

    // Ensure `<branch>` is set as the repository's default_branch if customized
    await request(
      `/repos/${encodeURIComponent(commitOpts.owner)}/${encodeURIComponent(commitOpts.repo)}`,
      {
        method: 'PATCH',
        body: { default_branch: commitOpts.branch }
      }
    )

    return {
      commitSha: res.data.commit.sha,
      verified: Boolean(res.data.commit.verification?.verified ?? true)
    }
  }

  /**
   * Harden repository merge methods (disable rebase merge, configure squash & merge
   * commit formatting), lock GitHub Actions GITHUB_TOKEN to read-only least privilege,
   * and enable Private Vulnerability Reporting, Secret Scanning + Push Protection,
   * and Dependabot Vulnerability Alerts.
   */
  async function hardenRepositorySettings(
    owner: string,
    repo: string,
    securityOpts: { isPublic: boolean }
  ): Promise<{ warnings: string[] }> {
    const warnings: string[] = []
    const repoBase = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`

    // 1. Merge strategy settings (Squash + Merge Commit enabled, Rebase disabled!)
    const mergeSettingsPayload: Record<string, unknown> = {
      allow_squash_merge: true,
      squash_merge_commit_title: 'PR_TITLE',
      squash_merge_commit_message: 'PR_BODY',
      allow_merge_commit: true,
      merge_commit_title: 'PR_TITLE',
      merge_commit_message: 'PR_BODY',
      allow_rebase_merge: false,
      delete_branch_on_merge: true
    }

    if (securityOpts.isPublic) {
      mergeSettingsPayload.security_and_analysis = {
        secret_scanning: { status: 'enabled' },
        secret_scanning_push_protection: { status: 'enabled' }
      }
    }

    const patchRes = await request(repoBase, {
      method: 'PATCH',
      body: mergeSettingsPayload
    })

    // Retry without security_and_analysis if the account/GHE plan rejects security_and_analysis on PATCH
    if (!patchRes.ok && securityOpts.isPublic) {
      delete mergeSettingsPayload.security_and_analysis
      const retryPatch = await request(repoBase, {
        method: 'PATCH',
        body: mergeSettingsPayload
      })
      if (!retryPatch.ok) {
        warnings.push(`Could not update repository merge settings (${retryPatch.errorMessage}).`)
      }
    } else if (!patchRes.ok) {
      warnings.push(`Could not update repository merge settings (${patchRes.errorMessage}).`)
    }

    // 2. Enforce 40-char commit SHA pinning on all GitHub Actions in the repository
    await request(`${repoBase}/actions/permissions`, {
      method: 'PUT',
      body: {
        enabled: true,
        allowed_actions: 'all',
        sha_pinning_required: true
      }
    })

    // 3. Lock default GitHub Actions GITHUB_TOKEN permissions to read-only & forbid PR self-approval
    const actionsPermRes = await request(`${repoBase}/actions/permissions/workflow`, {
      method: 'PUT',
      body: {
        default_workflow_permissions: 'read',
        can_approve_pull_request_reviews: false
      }
    })
    if (!actionsPermRes.ok && actionsPermRes.status !== 404 && actionsPermRes.status !== 403) {
      warnings.push(
        `Could not lock default GitHub Actions permissions (${actionsPermRes.errorMessage}).`
      )
    }

    // 3. Enable Private Vulnerability Reporting on public repositories (powers SECURITY.md link)
    if (securityOpts.isPublic) {
      await request(`${repoBase}/private-vulnerability-reporting`, { method: 'PUT' })
    }

    // 4. Enable Dependabot vulnerability alerts & automated security fixes
    await request(`${repoBase}/vulnerability-alerts`, { method: 'PUT' })
    await request(`${repoBase}/automated-security-fixes`, { method: 'PUT' })

    return { warnings }
  }

  async function getBranchSha(owner: string, repo: string, branch: string): Promise<string> {
    const res = await request<{ object?: { sha?: unknown } }>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeRefPath(branch)}`
    )
    if (!res.ok || typeof res.data?.object?.sha !== 'string') {
      throw new CliError(
        `Failed to resolve branch '${branch}' SHA on '${owner}/${repo}' (${res.errorMessage}).`
      )
    }
    return res.data.object.sha
  }

  async function createRemoteBranch(
    owner: string,
    repo: string,
    branch: string,
    sha: string
  ): Promise<void> {
    const res = await request(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs`,
      {
        method: 'POST',
        body: {
          ref: `refs/heads/${branch}`,
          sha
        }
      }
    )
    if (res.status !== 201 && res.status !== 422) {
      throw new CliError(
        `Failed to create branch '${branch}' on '${owner}/${repo}' (${res.errorMessage}).`
      )
    }
  }

  async function updateRemoteBranch(
    owner: string,
    repo: string,
    branch: string,
    sha: string,
    force = false
  ): Promise<void> {
    const res = await request(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs/heads/${encodeRefPath(branch)}`,
      {
        method: 'PATCH',
        body: { sha, force }
      }
    )
    if (!res.ok) {
      throw new CliError(
        `Failed to fast-forward branch '${branch}' on '${owner}/${repo}' (${res.errorMessage}).`
      )
    }
  }

  /**
   * Apply GitHub Repository Rulesets enforcing:
   * - Mandatory signed commits (`required_signatures`) on `main`, `dev`, and `hotfix`
   * - `main`: ONLY merge commits allowed (`allowed_merge_methods: ['merge']`)
   * - `dev` & `hotfix`: ONLY squash merges allowed (`allowed_merge_methods: ['squash']`)
   * - Personal (0 vs 1 reviewer) vs Organization (2-member / 1-reviewer) review requirements
   */
  async function applyRepositoryRulesets(
    owner: string,
    repo: string,
    rulesetOpts: BranchRulesetOptions & { phase?: 'all' | 'tags-only' | 'branches-only' }
  ): Promise<{
    applied: boolean
    warnings: string[]
    rulesetIdsByName: Record<string, number>
  }> {
    const warnings: string[] = []
    const rulesetIdsByName: Record<string, number> = {}
    const defaultIntegrationId =
      rulesetOpts.statusCheckIntegrationId !== undefined
        ? rulesetOpts.statusCheckIntegrationId
        : baseApi === 'https://api.github.com'
          ? GITHUB_ACTIONS_INTEGRATION_ID
          : null

    const allPayloads = buildRulesetPayloads({
      ...rulesetOpts,
      statusCheckIntegrationId: defaultIntegrationId
    })
    const phase = rulesetOpts.phase ?? 'all'
    const payloads = allPayloads.filter((r) => {
      if (phase === 'tags-only') return r.target === 'tag'
      if (phase === 'branches-only') return r.target === 'branch'
      return true
    })
    const rulesetsPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/rulesets`

    const wantsPoolRuleset =
      Boolean(rulesetOpts.dependabotPoolBranch?.trim()) &&
      (phase === 'all' || phase === 'branches-only')
    if (
      wantsPoolRuleset &&
      !payloads.some((r) => r.name === DEPENDABOT_POOL_RULESET_NAME)
    ) {
      warnings.push(
        `Skipped '${DEPENDABOT_POOL_RULESET_NAME}' ruleset because no installed Eggy GitHub App bypass actor was configured yet. Install the Eggy GitHub App and run 'eggy deps init-pool' to activate bot-only pool protection.`
      )
    }

    const rejectedBypassActorIds = new Set<number>()
    let acceptedBypassActorIds: number[] | null = null
    const getBypassActorId = (actor: unknown): number | null => {
      if (!actor || typeof actor !== 'object') return null
      const id = (actor as { actor_id?: unknown }).actor_id
      return typeof id === 'number' && Number.isSafeInteger(id) && id >= 1 ? id : null
    }

    for (const ruleset of payloads) {
      const isPoolRuleset = ruleset.name === DEPENDABOT_POOL_RULESET_NAME
      const initialActors = Array.isArray(ruleset.bypass_actors)
        ? ruleset.bypass_actors.filter((a) => {
            const actorId = getBypassActorId(a)
            if (actorId === null) return true
            if (acceptedBypassActorIds !== null) {
              return acceptedBypassActorIds.includes(actorId)
            }
            return !rejectedBypassActorIds.has(actorId)
          })
        : []

      let res = await request<{ id?: unknown }>(rulesetsPath, {
        method: 'POST',
        body: { ...ruleset, bypass_actors: initialActors }
      })

      if (res.status === 422 && initialActors.length > 1) {
        let currentPath = rulesetsPath
        let currentMethod: 'POST' | 'PUT' = 'POST'
        const accepted: unknown[] = []
        for (const actor of initialActors) {
          const probeRes = await request<{ id?: unknown }>(currentPath, {
            method: currentMethod,
            body: { ...ruleset, bypass_actors: [actor] }
          })
          if (probeRes.ok) {
            accepted.push(actor)
            if (
              currentMethod === 'POST' &&
              typeof probeRes.data?.id === 'number' &&
              Number.isSafeInteger(probeRes.data.id) &&
              probeRes.data.id >= 1
            ) {
              currentMethod = 'PUT'
              currentPath = `${rulesetsPath}/${probeRes.data.id}`
            }
          } else if (probeRes.status === 422) {
            const actorId = getBypassActorId(actor)
            if (actorId !== null) rejectedBypassActorIds.add(actorId)
          } else {
            res = probeRes
            break
          }
        }
        if (accepted.length > 0) {
          acceptedBypassActorIds = accepted
            .map(getBypassActorId)
            .filter((id): id is number => id !== null)
          res = await request<{ id?: unknown }>(currentPath, {
            method: currentMethod,
            body: { ...ruleset, bypass_actors: accepted }
          })
          if (res.status === 422 && accepted.length > 1) {
            const firstId = getBypassActorId(accepted[0])
            acceptedBypassActorIds = firstId !== null ? [firstId] : []
            res = await request<{ id?: unknown }>(currentPath, {
              method: currentMethod,
              body: { ...ruleset, bypass_actors: [accepted[0]] }
            })
          }
        } else if (res.status === 422) {
          acceptedBypassActorIds = []
        }
      } else if (res.status === 422 && initialActors.length === 1) {
        const onlyId = getBypassActorId(initialActors[0])
        if (onlyId !== null) rejectedBypassActorIds.add(onlyId)
        acceptedBypassActorIds = []
      } else if (res.ok && initialActors.length > 0 && acceptedBypassActorIds === null) {
        acceptedBypassActorIds = initialActors
          .map(getBypassActorId)
          .filter((id): id is number => id !== null)
      }

      if (
        res.status === 422 &&
        Array.isArray(ruleset.bypass_actors) &&
        ruleset.bypass_actors.length > 0
      ) {
        res = await request<{ id?: unknown }>(rulesetsPath, {
          method: 'POST',
          body: { ...ruleset, bypass_actors: [] }
        })
        if (isPoolRuleset && res.ok) {
          warnings.push(
            `Applied '${DEPENDABOT_POOL_RULESET_NAME}' in fail-closed mode without bypass actors because no installed Eggy GitHub App was accepted yet (HTTP 422). Install the Eggy GitHub App and run 'eggy deps init-pool' if bypass is not attached automatically.`
          )
        }
      }

      if (isGitHubRulesetPlanRestrictionError(res.status, res.errorMessage)) {
        // Safety rollback: disable delete_branch_on_merge so merging `dev -> main` never deletes an unprotected `dev` branch!
        const rbRes = await request(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
          method: 'PATCH',
          body: { delete_branch_on_merge: false }
        })
        if (!rbRes.ok) {
          warnings.push(
            `CRITICAL SAFETY WARNING: Failed to roll back 'delete_branch_on_merge: false' on '${owner}/${repo}' (${rbRes.errorMessage || `HTTP ${rbRes.status}`}). Disable "Automatically delete head branches" in GitHub Settings -> General immediately before merging into '${rulesetOpts.devBranch}'.`
          )
        }
        warnings.push(
          formatUnprotectedRepositoryWarning({
            repository: `${owner}/${repo}`,
            mode: rulesetOpts.mode,
            mainBranch: rulesetOpts.mainBranch,
            devBranch: rulesetOpts.devBranch,
            isPrivate: true,
            planRestricted: true,
            deleteBranchOnMergeDisabled: rbRes.ok
          })
        )
        return { applied: false, warnings, rulesetIdsByName }
      }

      if (!res.ok) {
        throw new CliError(
          `Failed to apply repository ruleset '${String(ruleset.name)}' on '${owner}/${repo}' (${res.errorMessage}).`
        )
      }

      if (
        typeof ruleset.name === 'string' &&
        typeof res.data?.id === 'number' &&
        Number.isSafeInteger(res.data.id) &&
        res.data.id >= 1
      ) {
        rulesetIdsByName[ruleset.name] = res.data.id
      }
    }

    return { applied: true, warnings, rulesetIdsByName }
  }

  async function putRulesetWithAppBypass(
    owner: string,
    repo: string,
    rulesetId: number,
    rulesetOpts: BranchRulesetOptions,
    rulesetName: string,
    allowEmptyBypassFallback: boolean
  ): Promise<boolean> {
    if (!Number.isSafeInteger(rulesetId) || rulesetId < 1) {
      return false
    }
    if (
      rulesetOpts.eggyAppId !== undefined &&
      rulesetOpts.eggyAppId !== null &&
      (!Number.isSafeInteger(rulesetOpts.eggyAppId) || rulesetOpts.eggyAppId < 1)
    ) {
      return false
    }
    if (
      Array.isArray(rulesetOpts.eggyAppIds) &&
      rulesetOpts.eggyAppIds.some((id) => !Number.isSafeInteger(id) || id < 1)
    ) {
      return false
    }
    const defaultIntegrationId =
      rulesetOpts.statusCheckIntegrationId !== undefined
        ? rulesetOpts.statusCheckIntegrationId
        : baseApi === 'https://api.github.com'
          ? GITHUB_ACTIONS_INTEGRATION_ID
          : null
    const ruleset = buildRulesetPayloads({
      ...rulesetOpts,
      statusCheckIntegrationId: defaultIntegrationId
    }).find((r) => r.name === rulesetName)
    if (!ruleset) return false

    const rulesetPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/rulesets/${rulesetId}`
    let res = await request(rulesetPath, { method: 'PUT', body: ruleset })
    let previousBypassActors: unknown[] | null = null
    let mutatedLiveRuleset = false
    if (
      res.status === 422 &&
      Array.isArray(ruleset.bypass_actors) &&
      ruleset.bypass_actors.length > 1
    ) {
      const existingRes = await request<Record<string, unknown>>(rulesetPath)
      if (existingRes.ok && Array.isArray(existingRes.data?.bypass_actors)) {
        previousBypassActors = existingRes.data.bypass_actors
      }
      const extractActorId = (actor: unknown): number | null => {
        if (!actor || typeof actor !== 'object') return null
        const id = (actor as { actor_id?: unknown }).actor_id
        return typeof id === 'number' && Number.isSafeInteger(id) && id >= 1 ? id : null
      }
      const mergeUniqueActors = (base: unknown[], extra: unknown[]): unknown[] => {
        const merged: unknown[] = []
        const seenIds = new Set<number>()
        for (const item of [...base, ...extra]) {
          const id = extractActorId(item)
          if (id !== null) {
            if (seenIds.has(id)) continue
            seenIds.add(id)
          }
          merged.push(item)
        }
        return merged
      }
      const accepted: unknown[] = []
      for (const actor of ruleset.bypass_actors) {
        const probeActors =
          previousBypassActors && previousBypassActors.length > 0
            ? mergeUniqueActors(previousBypassActors, [actor])
            : [actor]
        const probeRes = await request(rulesetPath, {
          method: 'PUT',
          body: { ...ruleset, bypass_actors: probeActors }
        })
        if (probeRes.ok) {
          mutatedLiveRuleset = true
          accepted.push(actor)
        } else if (probeRes.status !== 422) {
          res = probeRes
          break
        }
      }
      if (res.status === 422 && accepted.length > 0) {
        res = await request(rulesetPath, {
          method: 'PUT',
          body: { ...ruleset, bypass_actors: accepted }
        })
        if (res.status === 422 && accepted.length > 1) {
          res = await request(rulesetPath, {
            method: 'PUT',
            body: { ...ruleset, bypass_actors: [accepted[0]] }
          })
        }
      }
    }
    if (
      allowEmptyBypassFallback &&
      res.status === 422 &&
      Array.isArray(ruleset.bypass_actors) &&
      ruleset.bypass_actors.length > 0
    ) {
      res = await request(rulesetPath, {
        method: 'PUT',
        body: { ...ruleset, bypass_actors: [] }
      })
    }
    if (!res.ok && mutatedLiveRuleset && previousBypassActors !== null) {
      await request(rulesetPath, {
        method: 'PUT',
        body: { ...ruleset, bypass_actors: previousBypassActors }
      }).catch(() => null)
    }
    return res.ok
  }

  async function updateDevRulesetAppBypass(
    owner: string,
    repo: string,
    rulesetId: number,
    rulesetOpts: BranchRulesetOptions
  ): Promise<boolean> {
    return putRulesetWithAppBypass(
      owner,
      repo,
      rulesetId,
      rulesetOpts,
      `Eggy ${rulesetOpts.devBranch} Protection`,
      true
    )
  }

  /**
   * Re-applies the `Eggy dependabot Pool Protection` ruleset with the installed Eggy App bypass.
   * Never falls back to an empty bypass list: the pool only accepts updates from bypass actors, so
   * an empty list would freeze it. On failure the existing ruleset is left untouched.
   */
  async function updatePoolRulesetAppBypass(
    owner: string,
    repo: string,
    rulesetId: number,
    rulesetOpts: BranchRulesetOptions
  ): Promise<boolean> {
    if (!rulesetOpts.dependabotPoolBranch?.trim()) return false
    return putRulesetWithAppBypass(
      owner,
      repo,
      rulesetId,
      rulesetOpts,
      DEPENDABOT_POOL_RULESET_NAME,
      false
    )
  }

  async function updateMainRulesetGovernance(
    owner: string,
    repo: string,
    rulesetId: number,
    rulesetOpts: BranchRulesetOptions
  ): Promise<boolean> {
    if (!Number.isSafeInteger(rulesetId) || rulesetId < 1) {
      return false
    }
    const defaultIntegrationId =
      rulesetOpts.statusCheckIntegrationId !== undefined
        ? rulesetOpts.statusCheckIntegrationId
        : baseApi === 'https://api.github.com'
          ? GITHUB_ACTIONS_INTEGRATION_ID
          : null
    const mainRuleset = buildRulesetPayloads({
      ...rulesetOpts,
      statusCheckIntegrationId: defaultIntegrationId
    }).find((r) => r.name === `Eggy ${rulesetOpts.mainBranch} Protection`)
    if (!mainRuleset) return false

    const res = await request(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/rulesets/${rulesetId}`,
      {
        method: 'PUT',
        body: mainRuleset
      }
    )
    return res.ok
  }

  async function createIssue(
    owner: string,
    repo: string,
    title: string,
    body: string,
    options?: { labels?: readonly string[]; assignees?: readonly string[] }
  ): Promise<CreatedIssue> {
    const res = await request<{
      number?: unknown
      node_id?: unknown
      title?: unknown
      html_url?: unknown
    }>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`, {
      method: 'POST',
      body: {
        title,
        body,
        ...(options?.labels?.length ? { labels: [...options.labels] } : {}),
        ...(options?.assignees?.length ? { assignees: [...options.assignees] } : {})
      }
    })

    if (!res.ok || typeof res.data?.number !== 'number') {
      throw new CliError(
        `Failed to create Issue '${title}' on '${owner}/${repo}' (${res.errorMessage}).`
      )
    }

    return {
      number: res.data.number,
      nodeId: typeof res.data.node_id === 'string' ? res.data.node_id : '',
      title: typeof res.data.title === 'string' ? res.data.title : title,
      htmlUrl: typeof res.data.html_url === 'string' ? res.data.html_url : ''
    }
  }

  async function createLinkedBranch(linkOpts: {
    owner: string
    repo: string
    repositoryNodeId?: string
    issueNodeId?: string
    issueNumber?: number
    baseSha: string
    branchName: string
    requireIssueLink?: boolean
  }): Promise<string> {
    let repoNodeId = linkOpts.repositoryNodeId || ''
    let issueNodeId = linkOpts.issueNodeId || ''

    if (
      !issueNodeId &&
      typeof linkOpts.issueNumber === 'number' &&
      Number.isSafeInteger(linkOpts.issueNumber) &&
      linkOpts.issueNumber >= 1
    ) {
      const repoAndIssueQuery = await graphql<{
        repository?: { id?: string; issue?: { id?: string } | null }
      }>(
        'query($owner: String!, $name: String!, $issueNumber: Int!) { repository(owner: $owner, name: $name) { id issue(number: $issueNumber) { id } } }',
        {
          owner: linkOpts.owner,
          name: linkOpts.repo,
          issueNumber: linkOpts.issueNumber
        }
      )
      repoNodeId = repoAndIssueQuery.data?.repository?.id || repoNodeId
      issueNodeId = repoAndIssueQuery.data?.repository?.issue?.id || ''

      if (!issueNodeId) {
        const issueRest = await request<{ node_id?: unknown }>(
          `/repos/${encodeURIComponent(linkOpts.owner)}/${encodeURIComponent(linkOpts.repo)}/issues/${linkOpts.issueNumber}`
        )
        if (issueRest.ok && typeof issueRest.data?.node_id === 'string') {
          issueNodeId = issueRest.data.node_id
        }
      }
    } else if (!repoNodeId && issueNodeId) {
      const repoQuery = await graphql<{ repository?: { id?: string } }>(
        'query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { id } }',
        { owner: linkOpts.owner, name: linkOpts.repo }
      )
      repoNodeId = repoQuery.data?.repository?.id || ''
    }

    if (issueNodeId) {
      const mutationInput: Record<string, unknown> = {
        issueId: issueNodeId,
        oid: linkOpts.baseSha,
        name: linkOpts.branchName,
        ...(repoNodeId ? { repositoryId: repoNodeId } : {})
      }
      const linked = await graphql<{
        createLinkedBranch?: {
          linkedBranch?: { id?: string; ref?: { name?: string } } | null
          issue?: { id?: string; number?: number } | null
        }
      }>(
        `mutation($input: CreateLinkedBranchInput!) {
          createLinkedBranch(input: $input) {
            linkedBranch {
              id
              ref { name }
            }
            issue {
              id
              number
            }
          }
        }`,
        { input: mutationInput }
      )

      const linkedName = linked.data?.createLinkedBranch?.linkedBranch?.ref?.name
      if (linked.ok && linkedName) {
        return linkedName
      }

      // Race check: if Eggy GitHub App's `issues.opened` webhook created and linked this branch milliseconds ago,
      // verify the Issue's `linkedBranches` already contains `linkOpts.branchName`.
      const verifyLinked = await graphql<{
        node?: {
          linkedBranches?: { nodes?: Array<{ ref?: { name?: string } | null } | null> }
        }
      }>(
        `query($id: ID!) {
          node(id: $id) {
            ... on Issue {
              linkedBranches(first: 10) {
                nodes { ref { name } }
              }
            }
          }
        }`,
        { id: issueNodeId }
      )
      const existingLinkedName = (verifyLinked.data?.node?.linkedBranches?.nodes ?? [])
        .map((n) => n?.ref?.name)
        .find((name): name is string => typeof name === 'string' && name === linkOpts.branchName)

      if (existingLinkedName) {
        return existingLinkedName
      }

      if (linkOpts.requireIssueLink) {
        const issueLabel =
          typeof linkOpts.issueNumber === 'number' ? ` #${linkOpts.issueNumber}` : ''
        throw new CliError(
          `Failed to create and link branch '${linkOpts.branchName}' to Issue${issueLabel} on '${linkOpts.owner}/${linkOpts.repo}' (${linked.errorMessage || 'createLinkedBranch did not link the branch'}).`
        )
      }
    } else if (linkOpts.requireIssueLink) {
      const issueLabel =
        typeof linkOpts.issueNumber === 'number' ? ` #${linkOpts.issueNumber}` : ''
      throw new CliError(
        `Cannot link branch '${linkOpts.branchName}' to Issue${issueLabel}: GitHub Issue node ID could not be resolved.`
      )
    }

    await createRemoteBranch(linkOpts.owner, linkOpts.repo, linkOpts.branchName, linkOpts.baseSha)
    return linkOpts.branchName
  }

  async function listUserSshSigningKeys(): Promise<string[]> {
    const res = await request<Array<{ key?: unknown }>>('/user/ssh_signing_keys')
    if (!res.ok || !Array.isArray(res.data)) return []
    return res.data
      .map((item) => (typeof item?.key === 'string' ? item.key.trim() : ''))
      .filter(Boolean)
  }

  async function registerUserSshSigningKey(title: string, publicKey: string): Promise<boolean> {
    const cleanKey = publicKey.trim()
    if (!cleanKey) return false
    const res = await request('/user/ssh_signing_keys', {
      method: 'POST',
      body: {
        title: title.trim() || 'Eggy CLI Signing Key',
        key: cleanKey
      }
    })
    return res.status === 201 || res.status === 200 || res.status === 422
  }

  async function resolvePublicGitHubAppId(appSlug: string): Promise<number | null> {
    const clean = appSlug.trim().replace(/\[bot\]$/i, '')
    if (!clean || clean.toLowerCase() === 'none') return null
    const res = await request<{ id?: unknown }>(`/apps/${encodeURIComponent(clean)}`)
    if (
      res.ok &&
      typeof res.data?.id === 'number' &&
      Number.isSafeInteger(res.data.id) &&
      res.data.id >= 1
    ) {
      return res.data.id
    }
    return null
  }

  /**
   * Automatically verify or attach a GitHub App (e.g. `eggy`, `coderabbitai`, `codecov`, or `mergify`)
   * to the newly created repository:
   * - If already installed on `<ownerLogin>` with `repository_selection === 'all'`, no action needed.
   * - If installed with `repository_selection === 'selected'`, calls
   *   `PUT /user/installations/{installation_id}/repositories/{repository_id}` to auto-attach.
   * - If not yet installed on `<ownerLogin>` (GitHub requires interactive browser consent for
   *   first-time App installation) or if token permissions block auto-attach, returns a pre-filled
   *   one-click installation URL targeting `<repositoryId>`.
   */
  async function ensureGitHubAppInstalled(installOpts: {
    appSlug: string
    ownerLogin: string
    ownerId?: number
    ownerType?: GovernanceAccountMode
    repositoryId: number
    repositoryName: string
  }): Promise<GitHubAppInstallResult> {
    const cleanSlug = installOpts.appSlug.trim().replace(/\[bot\]$/i, '')
    if (!cleanSlug || cleanSlug.toLowerCase() === 'none') {
      return {
        appSlug: 'none',
        appUrl: '',
        installed: false,
        status: 'skipped',
        installUrl: '',
        message: 'GitHub App auto-installation skipped (--eggy none).'
      }
    }

    const appUrl = `https://github.com/apps/${encodeURIComponent(cleanSlug)}`
    const installUrl =
      installOpts.ownerId && installOpts.ownerId > 0 && installOpts.repositoryId > 0
        ? `${appUrl}/installations/new/permissions?target_id=${installOpts.ownerId}&repository_ids[]=${installOpts.repositoryId}`
        : `${appUrl}/installations/new`

    interface RawUserInstallation {
      id?: unknown
      app_id?: unknown
      app_slug?: unknown
      repository_selection?: unknown
      html_url?: unknown
      account?: { login?: unknown } | null
    }

    let matchedInstallation: RawUserInstallation | null = null
    for (let page = 1; page <= 5; page += 1) {
      const listRes = await request<{ installations?: unknown }>(
        `/user/installations?per_page=100&page=${page}`
      )
      if (!listRes.ok || !Array.isArray(listRes.data?.installations)) {
        break
      }
      const list = listRes.data.installations as RawUserInstallation[]
      const found = list.find(
        (inst) =>
          typeof inst?.app_slug === 'string' &&
          inst.app_slug.toLowerCase() === cleanSlug.toLowerCase() &&
          typeof inst?.account?.login === 'string' &&
          inst.account.login.toLowerCase() === installOpts.ownerLogin.toLowerCase()
      )
      if (found) {
        matchedInstallation = found
        break
      }
      if (list.length < 100) break
    }

    if (
      matchedInstallation &&
      typeof matchedInstallation.id === 'number' &&
      Number.isSafeInteger(matchedInstallation.id) &&
      matchedInstallation.id > 0
    ) {
      const installationId = matchedInstallation.id
      const appId =
        typeof matchedInstallation.app_id === 'number' &&
        Number.isSafeInteger(matchedInstallation.app_id) &&
        matchedInstallation.app_id > 0
          ? matchedInstallation.app_id
          : undefined
      if (matchedInstallation.repository_selection === 'all') {
        return {
          appSlug: cleanSlug,
          ...(appId ? { appId } : {}),
          appUrl,
          installed: true,
          status: 'already-installed-all',
          installationId,
          installUrl,
          message: `GitHub App '${cleanSlug}' is already active for all '${installOpts.ownerLogin}' repositories.`
        }
      }

      if (installOpts.repositoryId > 0) {
        const attachRes = await request(
          `/user/installations/${installationId}/repositories/${installOpts.repositoryId}`,
          { method: 'PUT' }
        )
        if (attachRes.status === 204 || attachRes.status === 200 || attachRes.status === 304) {
          return {
            appSlug: cleanSlug,
            ...(appId ? { appId } : {}),
            appUrl,
            installed: true,
            status: 'added-to-installation',
            installationId,
            installUrl,
            message: `Automatically installed GitHub App '${cleanSlug}' on '${installOpts.ownerLogin}/${installOpts.repositoryName}'.`
          }
        }

        const rawHtmlUrl =
          typeof matchedInstallation.html_url === 'string'
            ? matchedInstallation.html_url.trim()
            : ''
        const settingsUrl =
          /^https:\/\/[^\s\x00-\x1f\x7f]+$/.test(rawHtmlUrl)
            ? rawHtmlUrl
            : installOpts.ownerType === 'organization'
              ? `https://github.com/organizations/${encodeURIComponent(installOpts.ownerLogin)}/settings/installations/${installationId}`
              : `https://github.com/settings/installations/${installationId}`

        return {
          appSlug: cleanSlug,
          appUrl,
          installed: false,
          status: 'manual-install-required',
          installationId,
          installUrl: settingsUrl,
          message: `GitHub App '${cleanSlug}' is installed on '${installOpts.ownerLogin}' (selected repositories), but your current token could not auto-attach '${installOpts.repositoryName}' (${attachRes.errorMessage}). Grant access here: ${settingsUrl}`
        }
      }
    }

    return {
      appSlug: cleanSlug,
      appUrl,
      installed: false,
      status: 'manual-install-required',
      installUrl,
      message: `Install GitHub App '${cleanSlug}' on '${installOpts.ownerLogin}/${installOpts.repositoryName}' (one-time browser approval required by GitHub): ${installUrl}`
    }
  }

  return {
    apiUrl: baseApi,
    graphqlUrl: baseGraphql,
    request,
    graphql,
    getAuthenticatedUser,
    verifyAuthAndIdentity,
    checkRepositoryAvailable,
    createVerifiedInitialCommit,
    hardenRepositorySettings,
    getBranchSha,
    createRemoteBranch,
    updateRemoteBranch,
    applyRepositoryRulesets,
    updateDevRulesetAppBypass,
    updatePoolRulesetAppBypass,
    updateMainRulesetGovernance,
    createIssue,
    createLinkedBranch,
    listUserSshSigningKeys,
    registerUserSshSigningKey,
    resolvePublicGitHubAppId,
    ensureGitHubAppInstalled
  }
}

export interface OpenRepositoryIssueRecord {
  number?: unknown
  node_id?: unknown
  title?: unknown
  body?: unknown
  html_url?: unknown
  pull_request?: unknown
}

/**
 * Paginated open Issues lookup (`!it.pull_request`) across up to `maxPages` pages (1,000 items).
 * Page 1 keeps the exact `${repoPath}/issues?state=open&per_page=100` path for mock compatibility,
 * and subsequent pages are fetched only when a full 100-item page is returned so repositories
 * with 100+ mixed open PRs & Issues never silently miss or duplicate Issues.
 */
export async function listOpenRepositoryIssues(
  client: Pick<GitHubClient, 'request'>,
  repoPath: string,
  maxPages = 10
): Promise<{ ok: boolean; items: OpenRepositoryIssueRecord[] }> {
  const collected: OpenRepositoryIssueRecord[] = []
  for (let page = 1; page <= maxPages; page += 1) {
    const url =
      page === 1
        ? `${repoPath}/issues?state=open&per_page=100`
        : `${repoPath}/issues?state=open&per_page=100&page=${page}`
    const res = await client.request<OpenRepositoryIssueRecord[]>(url)
    if (!res.ok || !Array.isArray(res.data)) {
      return page === 1 ? { ok: false, items: [] } : { ok: true, items: collected }
    }
    for (const item of res.data) {
      if (item && typeof item === 'object' && !item.pull_request) {
        collected.push(item)
      }
    }
    if (res.data.length < 100) {
      break
    }
  }
  return { ok: true, items: collected }
}
