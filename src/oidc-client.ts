/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Client-side GitHub Actions OIDC exchange & installation token revocation helpers
 * (migrated and consolidated from `eggy-token-setup`).
 */

export const DEFAULT_EGGY_APP_URL = 'https://eggy.sh'
export const DEFAULT_API_URL = 'https://api.eggy.sh'
export const DEFAULT_GITHUB_APP_SLUG = 'eggysh'
export const OIDC_CLIENT_USER_AGENT = 'eggy-app-oidc-client/1'

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const TOKEN_REGEX = /^[\x21-\x7e]{20,4096}$/
const REPO_NAME_REGEX = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/
const JWT_SHAPE_REGEX = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/

export class OidcClientError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OidcClientError'
  }
}

export interface MintedInstallationToken {
  token: string
  expiresAt: string
  repository: string
}

export function isValidInstallationToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_REGEX.test(value)
}

const REBIND_WILDCARD_DOMAIN_RE =
  /\.(?:nip|sslip|xip|localtest|lvh)\.me$|\.(?:nip|sslip|xip)\.io$/i

function isDisallowedIpv4Octets(a: number, b: number, c = 0): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  )
}

function parseIpv4Octets(value: string): [number, number, number, number] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value)
  if (!match) return null
  const octets = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])] as [
    number,
    number,
    number,
    number,
  ]
  return octets.every((n) => n <= 255) ? octets : null
}

export function parseIpv6Groups(value: string): number[] | null {
  let text = String(value || '')
  if (!text.includes(':')) return null
  const lastColon = text.lastIndexOf(':')
  const lastPart = text.slice(lastColon + 1)
  if (lastPart.includes('.')) {
    const octets = parseIpv4Octets(lastPart)
    if (!octets) return null
    const hi = ((octets[0] << 8) | octets[1]).toString(16)
    const lo = ((octets[2] << 8) | octets[3]).toString(16)
    text = `${text.slice(0, lastColon + 1)}${hi}:${lo}`
  }
  const halves = text.split('::')
  if (halves.length > 2) return null
  const parseHalf = (half: string): number[] | null => {
    if (half === '') return []
    const parts = half.split(':')
    const groups: number[] = []
    for (const part of parts) {
      if (!/^[0-9a-f]{1,4}$/i.test(part)) return null
      groups.push(Number.parseInt(part, 16))
    }
    return groups
  }
  const head = parseHalf(halves[0]!)
  const rest = halves.length === 2 ? parseHalf(halves[1]!) : []
  if (!head || !rest) return null
  const explicit = head.length + rest.length
  if (halves.length === 1) {
    return explicit === 8 ? head : null
  }
  if (explicit > 7) return null
  return [...head, ...new Array<number>(8 - explicit).fill(0), ...rest]
}

function isDisallowedIpv6Groups(groups: readonly number[]): boolean {
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups
  const embeddedV4 = (hi: number, lo: number) =>
    isDisallowedIpv4Octets(hi >> 8, hi & 0xff, lo >> 8)
  const firstFourZero = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0
  // Unspecified (::), loopback (::1), IPv4-compatible (::/96), IPv4-mapped (::ffff:0:0/96), and SIIT (::ffff:0:0:0/96).
  if (firstFourZero && g4 === 0 && (g5 === 0 || g5 === 0xffff)) {
    return g5 === 0 && g6 === 0 && (g7 === 0 || g7 === 1) ? true : embeddedV4(g6, g7)
  }
  if (firstFourZero && g4 === 0xffff && g5 === 0) {
    return embeddedV4(g6, g7)
  }
  // NAT64 well-known (64:ff9b::/96) and local-use (64:ff9b:1::/48).
  if (g0 === 0x64 && g1 === 0xff9b) {
    if (g2 === 1) return true
    if (g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return embeddedV4(g6, g7)
  }
  // Teredo (2001:0000::/32 — client IPv4 is obfuscated via XOR 0xffff in g6:g7) and Documentation (2001:db8::/32).
  if (g0 === 0x2001 && g1 === 0) {
    return embeddedV4(g6 ^ 0xffff, g7 ^ 0xffff)
  }
  if (g0 === 0x2001 && g1 === 0x0db8) {
    return true
  }
  // 6to4 (2002::/16) embeds an IPv4 address in bits 16-47.
  if (g0 === 0x2002) {
    return embeddedV4(g1, g2)
  }
  return (
    (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) || // Discard-only (100::/64)
    (g0 & 0xfe00) === 0xfc00 || // Unique local (fc00::/7)
    (g0 & 0xffc0) === 0xfe80 || // Link-local (fe80::/10)
    (g0 & 0xffc0) === 0xfec0 || // Deprecated site-local (fec0::/10)
    (g0 & 0xff00) === 0xff00 // Multicast (ff00::/8)
  )
}

export function isDisallowedNonLoopbackHost(rawHost: string): boolean {
  let host = String(rawHost || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
  while (host.endsWith('.')) host = host.slice(0, -1)
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal') ||
    host.endsWith('.local') ||
    host.endsWith('.localdomain') ||
    REBIND_WILDCARD_DOMAIN_RE.test(host)
  ) {
    return true
  }
  const ipv4 = parseIpv4Octets(host)
  if (ipv4) {
    return isDisallowedIpv4Octets(ipv4[0], ipv4[1], ipv4[2])
  }
  if (host.includes(':')) {
    const groups = parseIpv6Groups(host.split('%')[0] ?? '')
    return groups ? isDisallowedIpv6Groups(groups) : true
  }
  return false
}

export function normalizeBrokerUrl(raw: string): string {
  let url: URL
  try {
    url = new URL(String(raw).trim())
  } catch {
    throw new OidcClientError('Invalid broker-url.')
  }

  if (url.username || url.password) {
    throw new OidcClientError('broker-url must not contain credentials.')
  }
  if (url.search || url.hash || (url.pathname && url.pathname !== '/')) {
    throw new OidcClientError('broker-url must be an origin only (no path, query, or fragment).')
  }

  const isLoopback = LOOPBACK_HOSTS.has(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) {
    throw new OidcClientError('broker-url must use HTTPS.')
  }
  if (!isLoopback && isDisallowedNonLoopbackHost(url.hostname)) {
    throw new OidcClientError('broker-url points to a disallowed private or rebinding host.')
  }

  return url.origin
}

export function normalizeGitHubApiUrl(raw: string, label = 'GITHUB_API_URL'): string {
  let url: URL
  try {
    url = new URL(String(raw ?? '').trim())
  } catch {
    throw new OidcClientError(`${label} is not a valid URL.`)
  }
  if (url.username || url.password) {
    throw new OidcClientError(`${label} must not contain credentials.`)
  }
  if (url.search || url.hash) {
    throw new OidcClientError(`${label} must not contain query or fragment parameters.`)
  }
  const isLoopback = LOOPBACK_HOSTS.has(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) {
    throw new OidcClientError(`${label} must use HTTPS.`)
  }
  if (!isLoopback && isDisallowedNonLoopbackHost(url.hostname)) {
    throw new OidcClientError(`${label} points to a disallowed private or rebinding host.`)
  }
  return url.toString().replace(/\/+$/, '')
}

export function buildOidcRequestUrl(requestUrl: string, audience: string): string {
  const cleanAudience = String(audience).trim()
  if (!cleanAudience || cleanAudience.length > 512 || /[\s\x00-\x1f\x7f]/.test(cleanAudience)) {
    throw new OidcClientError('Invalid audience input.')
  }

  let url: URL
  try {
    url = new URL(requestUrl)
  } catch {
    throw new OidcClientError('ACTIONS_ID_TOKEN_REQUEST_URL is not a valid URL.')
  }
  if (url.username || url.password) {
    throw new OidcClientError('ACTIONS_ID_TOKEN_REQUEST_URL must not contain credentials.')
  }
  const isLoopback = LOOPBACK_HOSTS.has(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) {
    throw new OidcClientError('ACTIONS_ID_TOKEN_REQUEST_URL must use HTTPS.')
  }
  if (!isLoopback && isDisallowedNonLoopbackHost(url.hostname)) {
    throw new OidcClientError(
      'ACTIONS_ID_TOKEN_REQUEST_URL points to a disallowed private or rebinding host.'
    )
  }
  url.searchParams.set('audience', cleanAudience)
  return url.toString()
}

export function validateBrokerResponse(
  data: unknown,
  expectedRepository: string
): MintedInstallationToken {
  if (!data || typeof data !== 'object') {
    throw new OidcClientError('Broker returned a malformed response.')
  }
  const expected = String(expectedRepository ?? '').trim()
  if (!REPO_NAME_REGEX.test(expected)) {
    throw new OidcClientError('GITHUB_REPOSITORY is missing or invalid.')
  }

  const { token, expires_at: expiresAt, repository } = data as Record<string, unknown>

  if (!isValidInstallationToken(token)) {
    throw new OidcClientError('Broker returned a malformed token.')
  }
  if (expiresAt !== undefined && expiresAt !== null && typeof expiresAt !== 'string') {
    throw new OidcClientError('Broker returned a malformed expires_at.')
  }
  if (typeof repository !== 'string' || !REPO_NAME_REGEX.test(repository)) {
    throw new OidcClientError('Broker returned a malformed repository.')
  }
  if (repository.toLowerCase() !== expected.toLowerCase()) {
    throw new OidcClientError(
      `Broker returned a token for '${repository}', expected '${expected}'.`
    )
  }

  return { token, expiresAt: expiresAt || '', repository }
}

export async function exchangeOidcForInstallationToken(options: {
  brokerUrl?: string
  audience?: string
  expectedRepository: string
  oidcRequestUrl: string
  oidcRequestToken: string
  timeoutMs?: number
}): Promise<MintedInstallationToken> {
  const brokerOrigin = normalizeBrokerUrl(options.brokerUrl || DEFAULT_API_URL)
  const audience = options.audience?.trim() || brokerOrigin
  const timeoutMs = Math.min(120_000, Math.max(1000, Math.floor(options.timeoutMs ?? 15_000)))

  const oidcRes = await fetch(buildOidcRequestUrl(options.oidcRequestUrl, audience), {
    headers: {
      Authorization: `bearer ${options.oidcRequestToken}`,
      'User-Agent': OIDC_CLIENT_USER_AGENT
    },
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (!oidcRes.ok) {
    throw new OidcClientError(`GitHub OIDC endpoint returned HTTP ${oidcRes.status}.`)
  }

  const oidcJson = (await oidcRes.json().catch(() => ({}))) as { value?: unknown }
  const oidcJwt = typeof oidcJson.value === 'string' ? oidcJson.value : ''
  if (oidcJwt.length > 8192 || !JWT_SHAPE_REGEX.test(oidcJwt)) {
    throw new OidcClientError('GitHub OIDC endpoint returned an empty or malformed JWT.')
  }

  const brokerRes = await fetch(new URL('/token', brokerOrigin), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${oidcJwt}`,
      Accept: 'application/json',
      'User-Agent': OIDC_CLIENT_USER_AGENT
    },
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs)
  })

  const data = (await brokerRes.json().catch(() => ({}))) as { error?: unknown }
  if (!brokerRes.ok) {
    const reason = typeof data?.error === 'string' ? data.error : 'Unknown error'
    throw new OidcClientError(`Eggy App rejected token request (HTTP ${brokerRes.status}): ${reason}`)
  }

  return validateBrokerResponse(data, options.expectedRepository)
}

export async function revokeInstallationAccessToken(
  token: string,
  options?: { apiUrl?: string; timeoutMs?: number }
): Promise<boolean> {
  if (!isValidInstallationToken(token)) return false
  const apiBase = normalizeGitHubApiUrl(options?.apiUrl || 'https://api.github.com')
  const timeoutMs = Math.min(120_000, Math.max(1000, Math.floor(options?.timeoutMs ?? 15_000)))

  const res = await fetch(`${apiBase}/installation/token`, {
    method: 'DELETE',
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': OIDC_CLIENT_USER_AGENT
    }
  })

  return res.status === 204 || res.status === 401
}
