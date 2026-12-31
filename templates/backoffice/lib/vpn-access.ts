/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { timingSafeEqual } from 'node:crypto'
import { networkInterfaces } from 'node:os'

export interface BackofficeVpnEvaluation {
  allowed: boolean
  enforced: boolean
  reason:
    | 'vpn_disabled'
    | 'local_dev_bypass'
    | 'vpn_local_tunnel_interface'
    | 'trusted_vpn_header'
    | 'allowed_ip_exact'
    | 'allowed_cidr'
    | 'tailscale_cgnat'
    | 'tailscale_ula'
    | 'tailscale_control_plane_endpoint'
    | 'tailscale_control_plane_cgnat_asn'
    | 'private_vpn_cidr'
    | 'public_ip_denied'
    | 'missing_client_ip'
  clientIp: string | null
  maskedClientIp: string | null
}

export interface BackofficeVpnAsyncOptions {
  fetchImpl?: typeof fetch
  resolveTxtImpl?: (hostname: string) => Promise<string[][]>
  nowMs?: number
}

const DEFAULT_TAILSCALE_IPV4_CIDR = '100.64.0.0/10'
const DEFAULT_TAILSCALE_IPV6_CIDR = 'fd7a:115c:a1e0::/48'
const DEFAULT_PRIVATE_VPN_CIDRS = [
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  'fc00::/7',
] as const
const NON_BGP_SPECIAL_CIDRS = [
  '0.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/4',
  '240.0.0.0/4',
  '::/128',
  '::1/128',
  '64:ff9b::/96',
  '100::/64',
  '2001:db8::/32',
  'fe80::/10',
  'ff00::/8',
] as const
const VPN_TUNNEL_IFACE_RE = /^(utun|tun|tap|wg|ppp|ipsec|tailscale)/i
const LINK_LOCAL_V4_CIDR = '169.254.0.0/16'
const LINK_LOCAL_V6_CIDR = 'fe80::/10'

const TAILSCALE_API_BASE = 'https://api.tailscale.com/api/v2'
const TAILSCALE_CLIENT_ID_FROM_SECRET_RE = /^tskey-client-([A-Za-z0-9]+)-/
const TAILSCALE_TAILNET_RE = /^(?:-|[A-Za-z0-9._@-]{1,128})$/
const TAILSCALE_DEVICES_CACHE_TTL_MS = 4_000
const TAILSCALE_MIN_REFRESH_INTERVAL_MS = 2_000
const TAILSCALE_REQUEST_TIMEOUT_MS = 5_000
const TAILSCALE_LAST_SEEN_FALLBACK_MS = 180_000
const TAILSCALE_BGP_DNS_TIMEOUT_MS = 2_500
const TAILSCALE_BGP_CACHE_TTL_MS = 6 * 60 * 60 * 1_000
const TAILSCALE_BGP_NEGATIVE_CACHE_TTL_MS = 60_000
const TAILSCALE_BGP_CACHE_MAX_ENTRIES = 2_048

type TailscaleOsFamily = 'macos' | 'ios' | 'windows' | 'linux' | 'android' | 'other' | 'unspecified'
type ConcreteTailscaleOsFamily = Exclude<TailscaleOsFamily, 'other' | 'unspecified'>

interface ParsedIpAddress {
  version: 4 | 6
  value: bigint
  normalized: string
}

interface TailscaleDeviceRecord {
  authorized?: boolean
  connectedToControl?: boolean
  isExternal?: boolean
  keyExpiryDisabled?: boolean
  expires?: string
  lastSeen?: string
  user?: string
  tags?: string[]
  os?: string
  clientConnectivity?: {
    endpoints?: string[]
  }
}

interface ActiveTailscaleSnapshot {
  exactEndpointsByIp: Map<string, Set<TailscaleOsFamily>>
  publicPrefixesByOs: Map<ConcreteTailscaleOsFamily, Map<string, ParsedIpAddress>>
}

interface TailscalePrefixBgpRecord {
  asns: Set<string>
  country: string
}

const tailscaleOAuthTokenCache = new Map<string, { accessToken: string; expiresAtMs: number }>()
const tailscaleDevicesCache = new Map<string, { fetchedAtMs: number; snapshot: ActiveTailscaleSnapshot }>()
const tailscaleDevicesInflight = new Map<string, Promise<ActiveTailscaleSnapshot>>()
const tailscalePrefixBgpCache = new Map<string, { value: TailscalePrefixBgpRecord | null; expiresAtMs: number }>()
const tailscalePrefixBgpInflight = new Map<string, Promise<TailscalePrefixBgpRecord | null>>()

export function clearTailscaleControlPlaneCacheForTests(): void {
  tailscaleOAuthTokenCache.clear()
  tailscaleDevicesCache.clear()
  tailscaleDevicesInflight.clear()
  tailscalePrefixBgpCache.clear()
  tailscalePrefixBgpInflight.clear()
}

function readEnvFallback(
  env: Record<string, string | undefined>,
  primary: string,
  ...fallbacks: string[]
): string {
  for (const key of [primary, ...fallbacks]) {
    const val = String(env[key] ?? '').trim()
    if (val) return val
  }
  return ''
}

function parseIpv4ToBigInt(raw: string): bigint | null {
  const parts = raw.trim().split('.')
  if (parts.length !== 4) return null
  let value = 0n
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const octet = Number(part)
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null
    value = (value << 8n) | BigInt(octet)
  }
  return value
}

function parseIpv6ToBigInt(raw: string): bigint | null {
  let clean = raw.trim().toLowerCase()
  if (!clean) return null
  if (clean.startsWith('[') && clean.endsWith(']')) {
    clean = clean.slice(1, -1)
  }
  const zoneIdx = clean.indexOf('%')
  if (zoneIdx >= 0) clean = clean.slice(0, zoneIdx)

  const lastColon = clean.lastIndexOf(':')
  if (lastColon >= 0 && clean.slice(lastColon + 1).includes('.')) {
    const v4 = parseIpv4ToBigInt(clean.slice(lastColon + 1))
    if (v4 === null) return null
    const hi = Number((v4 >> 16n) & 0xffffn).toString(16)
    const lo = Number(v4 & 0xffffn).toString(16)
    clean = `${clean.slice(0, lastColon + 1)}${hi}:${lo}`
  }

  const dblParts = clean.split('::')
  if (dblParts.length > 2) return null

  const left = dblParts[0] ? dblParts[0].split(':').filter(Boolean) : []
  const right = dblParts.length === 2 && dblParts[1] ? dblParts[1].split(':').filter(Boolean) : []
  if (dblParts.length === 1 && left.length !== 8) return null
  const missing = 8 - (left.length + right.length)
  if (missing < 0) return null

  const groups = dblParts.length === 2 ? [...left, ...Array<string>(missing).fill('0'), ...right] : left
  if (groups.length !== 8) return null

  let result = 0n
  for (const grp of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(grp)) return null
    result = (result << 16n) | BigInt(parseInt(grp, 16))
  }
  return result
}

export function normalizeClientIp(raw: string | null | undefined): string | null {
  if (!raw) return null
  let clean = String(raw).trim()
  if (!clean) return null
  if (clean.startsWith('[') && clean.includes(']')) {
    clean = clean.slice(1, clean.indexOf(']'))
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(clean)) {
    clean = clean.slice(0, clean.lastIndexOf(':'))
  }
  if (/^::ffff:\d{1,3}(?:\.\d{1,3}){3}$/i.test(clean)) {
    clean = clean.slice(7)
  }
  if (parseIpv4ToBigInt(clean) !== null || parseIpv6ToBigInt(clean) !== null) {
    return clean.toLowerCase()
  }
  return null
}

function parseIpAddress(raw: string | null | undefined): ParsedIpAddress | null {
  const normalized = normalizeClientIp(raw)
  if (!normalized) return null
  const v4 = parseIpv4ToBigInt(normalized)
  if (v4 !== null) return { version: 4, value: v4, normalized }
  const v6 = parseIpv6ToBigInt(normalized)
  if (v6 !== null) return { version: 6, value: v6, normalized }
  return null
}

export function isLoopbackIp(ip: string | null | undefined): boolean {
  const norm = normalizeClientIp(ip)
  if (!norm) return false
  if (norm === '::1') return true
  const v4 = parseIpv4ToBigInt(norm)
  if (v4 !== null) {
    return (v4 >> 24n) === 127n
  }
  return false
}

export function isValidCidrSpec(cidr: string): boolean {
  const slashIdx = cidr.indexOf('/')
  const networkRaw = (slashIdx >= 0 ? cidr.slice(0, slashIdx) : cidr).trim()
  const prefixRaw = slashIdx >= 0 ? cidr.slice(slashIdx + 1).trim() : null
  if (parseIpv4ToBigInt(networkRaw) !== null) {
    if (prefixRaw === null) return true
    if (!/^\d{1,2}$/.test(prefixRaw)) return false
    const prefix = Number(prefixRaw)
    return Number.isInteger(prefix) && prefix >= 0 && prefix <= 32
  }
  if (parseIpv6ToBigInt(networkRaw) !== null) {
    if (prefixRaw === null) return true
    if (!/^\d{1,3}$/.test(prefixRaw)) return false
    const prefix = Number(prefixRaw)
    return Number.isInteger(prefix) && prefix >= 0 && prefix <= 128
  }
  return false
}

export function ipMatchesCidr(ip: string, cidr: string): boolean {
  const cleanIp = normalizeClientIp(ip)
  if (!cleanIp) return false
  const slashIdx = cidr.indexOf('/')
  const networkRaw = (slashIdx >= 0 ? cidr.slice(0, slashIdx) : cidr).trim()
  const prefixRaw = slashIdx >= 0 ? cidr.slice(slashIdx + 1).trim() : null

  const ipV4 = parseIpv4ToBigInt(cleanIp)
  const netV4 = parseIpv4ToBigInt(networkRaw)
  if (ipV4 !== null && netV4 !== null) {
    const prefix = prefixRaw === null ? 32 : Number(prefixRaw)
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false
    if (prefix === 0) return true
    const shift = BigInt(32 - prefix)
    return (ipV4 >> shift) === (netV4 >> shift)
  }

  const ipV6 = parseIpv6ToBigInt(cleanIp)
  const netV6 = parseIpv6ToBigInt(networkRaw)
  if (ipV6 !== null && netV6 !== null) {
    const prefix = prefixRaw === null ? 128 : Number(prefixRaw)
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) return false
    if (prefix === 0) return true
    const shift = BigInt(128 - prefix)
    return (ipV6 >> shift) === (netV6 >> shift)
  }
  return false
}

export function maskBackofficeClientIp(ip: string | null | undefined): string | null {
  const norm = normalizeClientIp(ip)
  if (!norm) return null
  if (norm.includes('.')) {
    const parts = norm.split('.')
    return `${parts[0]}.${parts[1]}.${parts[2]}.x`
  }
  const parts = norm.split(':').filter(Boolean)
  return `${parts.slice(0, 3).join(':') || '::'}:xxxx`
}

function safeHeaderEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length || a.length === 0) return false
  return timingSafeEqual(a, b)
}

function readHeaderValue(
  headers: Headers | Record<string, string | string[] | undefined>,
  name: string
): string | null {
  if (typeof (headers as Headers).get === 'function') {
    return (headers as Headers).get(name)
  }
  const rec = headers as Record<string, string | string[] | undefined>
  const target = name.toLowerCase()
  for (const [k, v] of Object.entries(rec)) {
    if (k.toLowerCase() !== target) continue
    if (Array.isArray(v)) return v[0] ?? null
    return typeof v === 'string' ? v : null
  }
  return null
}

export function extractTrustedBackofficeClientIp(
  headers: Headers | Record<string, string | string[] | undefined>,
  env: Record<string, string | undefined> = process.env
): string | null {
  if (env.VERCEL === '1') {
    const vercelIp = readHeaderValue(headers, 'x-vercel-forwarded-for')?.split(',')[0]?.trim()
    return normalizeClientIp(vercelIp)
  }
  const parsedHops = Math.floor(Number(env.TRUSTED_PROXY_HOPS ?? 1) || 1)
  const explicitMultiHop = env.TRUST_PROXY === '1' && parsedHops > 1
  if (!explicitMultiHop && env.TRUST_CLOUDFLARE_PROXY === '1') {
    const cfIp = readHeaderValue(headers, 'cf-connecting-ip')?.split(',')[0]?.trim()
    return normalizeClientIp(cfIp)
  }
  if (!explicitMultiHop && (env.TRUST_FLY_PROXY === '1' || Boolean(env.FLY_APP_NAME))) {
    const flyIp = readHeaderValue(headers, 'fly-client-ip')?.split(',')[0]?.trim()
    return normalizeClientIp(flyIp)
  }
  if (env.TRUST_PROXY === '1') {
    const xff = readHeaderValue(headers, 'x-forwarded-for')
    if (xff) {
      const hops = xff
        .split(',')
        .map((s) => normalizeClientIp(s))
        .filter((s): s is string => Boolean(s))
      if (hops.length > 0) {
        const trustedHops = Math.max(1, parsedHops)
        const idx = Math.max(0, hops.length - trustedHops)
        return hops[idx] ?? hops[0] ?? null
      }
    }
    const realIp = readHeaderValue(headers, 'x-real-ip')?.split(',')[0]?.trim()
    const normReal = normalizeClientIp(realIp)
    if (normReal) return normReal
  }
  return null
}

export function hasActiveLocalVpnTunnelInterface(customCidrs: string[] = []): boolean {
  const ifaces = networkInterfaces()
  for (const [name, entries] of Object.entries(ifaces)) {
    if (!VPN_TUNNEL_IFACE_RE.test(name) || !entries) continue
    for (const entry of entries) {
      if (entry.internal) continue
      const ip = normalizeClientIp(entry.address)
      if (!ip || isLoopbackIp(ip)) continue
      if (ipMatchesCidr(ip, LINK_LOCAL_V4_CIDR) || ipMatchesCidr(ip, LINK_LOCAL_V6_CIDR)) {
        continue
      }
      if (
        ipMatchesCidr(ip, DEFAULT_TAILSCALE_IPV4_CIDR) ||
        ipMatchesCidr(ip, DEFAULT_TAILSCALE_IPV6_CIDR) ||
        DEFAULT_PRIVATE_VPN_CIDRS.some((cidr) => ipMatchesCidr(ip, cidr)) ||
        customCidrs.some((cidr) => ipMatchesCidr(ip, cidr))
      ) {
        return true
      }
    }
  }
  return false
}

export function evaluateBackofficeVpnAccess(
  request: {
    url?: string
    headers: Headers | Record<string, string | string[] | undefined>
  },
  env: Record<string, string | undefined> = process.env
): BackofficeVpnEvaluation {
  const clientIp = extractTrustedBackofficeClientIp(request.headers, env)
  const maskedClientIp = maskBackofficeClientIp(clientIp)

  const rawRequire = readEnvFallback(env, 'BACKOFFICE_REQUIRE_VPN', 'EGGY_BACKOFFICE_REQUIRE_VPN').toLowerCase()
  const explicitDisable = rawRequire === '0' || rawRequire === 'false' || rawRequire === 'off'
  const explicitEnable = rawRequire === '1' || rawRequire === 'true' || rawRequire === 'on'
  const isTestRuntime =
    String(env.NODE_ENV ?? '').toLowerCase() === 'test' || Boolean(env.NODE_TEST_CONTEXT)
  const enforced = explicitEnable || (!explicitDisable && !isTestRuntime)

  if (!enforced) {
    return { allowed: true, enforced: false, reason: 'vpn_disabled', clientIp, maskedClientIp }
  }

  const rawCustomCidrs = readEnvFallback(env, 'BACKOFFICE_VPN_ALLOWED_CIDRS', 'EGGY_BACKOFFICE_VPN_ALLOWED_CIDRS')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const customCidrs = rawCustomCidrs.filter(isValidCidrSpec)

  const nodeEnv = String(env.NODE_ENV ?? '').trim().toLowerCase()
  const appEnv = readEnvFallback(env, 'APP_ENV', 'NEXT_PUBLIC_APP_ENV', 'VERCEL_ENV').toLowerCase()
  const isHostedOrProdRuntime =
    nodeEnv === 'production' ||
    env.VERCEL === '1' ||
    Boolean(env.COOLIFY_FQDN || env.COOLIFY_URL || env.FLY_APP_NAME || env.RAILWAY_ENVIRONMENT) ||
    appEnv === 'production' ||
    appEnv === 'staging' ||
    appEnv === 'hotfix' ||
    appEnv === 'preview'

  let hostIsLocal: boolean
  if (request.url) {
    try {
      const parsed = new URL(request.url)
      hostIsLocal =
        parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === '::1' ||
        parsed.hostname === '[::1]'
    } catch {
      hostIsLocal = false
    }
  } else {
    const hostHeader = (readHeaderValue(request.headers, 'host') ?? '').trim().toLowerCase()
    hostIsLocal = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(hostHeader)
  }

  const checkLocalInterfaces =
    !env.NODE_TEST_CONTEXT ||
    env.BACKOFFICE_CHECK_LOCAL_VPN_INTERFACES === '1' ||
    env.EGGY_BACKOFFICE_CHECK_LOCAL_VPN_INTERFACES === '1'
  if (
    !isHostedOrProdRuntime &&
    hostIsLocal &&
    (!clientIp || isLoopbackIp(clientIp)) &&
    checkLocalInterfaces &&
    hasActiveLocalVpnTunnelInterface(customCidrs)
  ) {
    return {
      allowed: true,
      enforced: true,
      reason: 'vpn_local_tunnel_interface',
      clientIp,
      maskedClientIp,
    }
  }

  const secret = readEnvFallback(env, 'BACKOFFICE_VPN_HEADER_SECRET', 'EGGY_BACKOFFICE_VPN_HEADER_SECRET')
  if (secret.length >= 16) {
    const headerName =
      readEnvFallback(env, 'BACKOFFICE_VPN_HEADER_NAME', 'EGGY_BACKOFFICE_VPN_HEADER_NAME').toLowerCase() ||
      'x-backoffice-vpn-token'
    const provided = readHeaderValue(request.headers, headerName)?.trim() ?? ''
    if (provided && safeHeaderEqual(provided, secret)) {
      return {
        allowed: true,
        enforced: true,
        reason: 'trusted_vpn_header',
        clientIp,
        maskedClientIp,
      }
    }
  }

  if (!clientIp) {
    return {
      allowed: false,
      enforced: true,
      reason: 'missing_client_ip',
      clientIp: null,
      maskedClientIp: null,
    }
  }

  const exactAllowed = readEnvFallback(env, 'BACKOFFICE_VPN_ALLOWED_IPS', 'EGGY_BACKOFFICE_VPN_ALLOWED_IPS')
    .split(',')
    .map((s) => normalizeClientIp(s))
    .filter((s): s is string => Boolean(s))
  if (exactAllowed.includes(clientIp)) {
    return { allowed: true, enforced: true, reason: 'allowed_ip_exact', clientIp, maskedClientIp }
  }

  if (rawCustomCidrs.length > 0) {
    for (const cidr of customCidrs) {
      if (ipMatchesCidr(clientIp, cidr)) {
        return { allowed: true, enforced: true, reason: 'allowed_cidr', clientIp, maskedClientIp }
      }
    }
    return { allowed: false, enforced: true, reason: 'public_ip_denied', clientIp, maskedClientIp }
  }

  if (ipMatchesCidr(clientIp, DEFAULT_TAILSCALE_IPV4_CIDR)) {
    return { allowed: true, enforced: true, reason: 'tailscale_cgnat', clientIp, maskedClientIp }
  }
  if (ipMatchesCidr(clientIp, DEFAULT_TAILSCALE_IPV6_CIDR)) {
    return { allowed: true, enforced: true, reason: 'tailscale_ula', clientIp, maskedClientIp }
  }
  for (const privCidr of DEFAULT_PRIVATE_VPN_CIDRS) {
    if (ipMatchesCidr(clientIp, privCidr)) {
      return { allowed: true, enforced: true, reason: 'private_vpn_cidr', clientIp, maskedClientIp }
    }
  }

  return { allowed: false, enforced: true, reason: 'public_ip_denied', clientIp, maskedClientIp }
}

function resolveTailscaleCreds(env: Record<string, string | undefined>): {
  apiKey: string
  oauthClientId: string
  oauthClientSecret: string
  tailnet: string
} {
  const apiKey = readEnvFallback(env, 'BACKOFFICE_TAILSCALE_API_KEY', 'EGGY_BACKOFFICE_TAILSCALE_API_KEY')
  const oauthClientSecret = readEnvFallback(
    env,
    'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET',
    'EGGY_BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET'
  )
  const explicitId = readEnvFallback(
    env,
    'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID',
    'EGGY_BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID'
  )
  const derivedId = oauthClientSecret
    ? TAILSCALE_CLIENT_ID_FROM_SECRET_RE.exec(oauthClientSecret)?.[1] ?? ''
    : ''
  const oauthClientId = explicitId || derivedId
  const tailnet =
    readEnvFallback(env, 'BACKOFFICE_TAILSCALE_TAILNET', 'EGGY_BACKOFFICE_TAILSCALE_TAILNET') || '-'
  return { apiKey, oauthClientId, oauthClientSecret, tailnet }
}

export function hasTailscaleControlPlaneConfig(
  env: Record<string, string | undefined> = process.env,
  options?: { ignoreTestGuard?: boolean }
): boolean {
  const allowPublicRaw = readEnvFallback(
    env,
    'BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS',
    'EGGY_BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS'
  ).toLowerCase()
  if (allowPublicRaw !== '1' && allowPublicRaw !== 'true') {
    return false
  }
  if (
    typeof process !== 'undefined' &&
    Boolean(process.env.NODE_TEST_CONTEXT) &&
    !options?.ignoreTestGuard &&
    env.BACKOFFICE_TAILSCALE_CHECK_IN_TESTS !== '1' &&
    env.EGGY_BACKOFFICE_TAILSCALE_CHECK_IN_TESTS !== '1'
  ) {
    return false
  }
  const creds = resolveTailscaleCreds(env)
  return Boolean(creds.apiKey || (creds.oauthClientSecret && creds.oauthClientId))
}

function isPublicRoutableIp(normalizedIp: string): boolean {
  if (isLoopbackIp(normalizedIp)) return false
  if (ipMatchesCidr(normalizedIp, LINK_LOCAL_V4_CIDR) || ipMatchesCidr(normalizedIp, LINK_LOCAL_V6_CIDR)) {
    return false
  }
  if (DEFAULT_PRIVATE_VPN_CIDRS.some((cidr) => ipMatchesCidr(normalizedIp, cidr))) {
    return false
  }
  return true
}

function isBgpRoutablePublicIp(parsed: ParsedIpAddress): boolean {
  if (!isPublicRoutableIp(parsed.normalized)) return false
  if (NON_BGP_SPECIAL_CIDRS.some((cidr) => ipMatchesCidr(parsed.normalized, cidr))) {
    return false
  }
  return true
}

function toAnonymizedBgpPrefixQuery(
  parsed: ParsedIpAddress
): { cacheKey: string; hostname: string } | null {
  if (!isBgpRoutablePublicIp(parsed)) return null
  if (parsed.version === 4) {
    const o1 = Number((parsed.value >> 24n) & 0xffn)
    const o2 = Number((parsed.value >> 16n) & 0xffn)
    const o3 = Number((parsed.value >> 8n) & 0xffn)
    return {
      cacheKey: `4:${o1}.${o2}.${o3}`,
      hostname: `${o3}.${o2}.${o1}.origin.asn.cymru.com`,
    }
  }
  const hex32 = parsed.value.toString(16).padStart(32, '0')
  const prefix12 = hex32.slice(0, 12)
  const reversed = prefix12.split('').reverse().join('.')
  return {
    cacheKey: `6:${prefix12}`,
    hostname: `${reversed}.origin6.asn.cymru.com`,
  }
}

function parseCymruOriginTxtRecords(records: unknown): TailscalePrefixBgpRecord | null {
  if (!Array.isArray(records)) return null
  for (const entry of records) {
    const line = Array.isArray(entry)
      ? entry.map((chunk) => String(chunk || '')).join('')
      : typeof entry === 'string'
        ? entry
        : ''
    const cols = line.split('|').map((col) => col.trim())
    if (cols.length < 3) continue
    const asnMatches = cols[0]?.match(/\b\d+\b/g) || []
    const country = (cols[2] || '').toUpperCase()
    if (asnMatches.length === 0 || !/^[A-Z]{2}$/.test(country)) continue
    return { asns: new Set(asnMatches), country }
  }
  return null
}

function resolveDefaultTxtLookup(
  options?: BackofficeVpnAsyncOptions
): ((hostname: string) => Promise<string[][]>) | null {
  if (typeof options?.resolveTxtImpl === 'function') {
    return options.resolveTxtImpl
  }
  if (typeof process === 'undefined' || Boolean(process.env.NODE_TEST_CONTEXT)) {
    return null
  }
  const getBuiltin = (
    process as unknown as {
      getBuiltinModule?: (id: string) => { resolveTxt?: (hostname: string) => Promise<string[][]> }
    }
  ).getBuiltinModule
  if (typeof getBuiltin !== 'function') return null
  try {
    const dnsMod = getBuiltin('node:dns/promises')
    if (typeof dnsMod?.resolveTxt === 'function') {
      return (hostname: string) => dnsMod.resolveTxt!(hostname)
    }
  } catch {
    return null
  }
  return null
}

function setBoundedPrefixBgpCache(
  key: string,
  entry: { value: TailscalePrefixBgpRecord | null; expiresAtMs: number }
): void {
  if (!tailscalePrefixBgpCache.has(key) && tailscalePrefixBgpCache.size >= TAILSCALE_BGP_CACHE_MAX_ENTRIES) {
    const oldestKey = tailscalePrefixBgpCache.keys().next().value
    if (oldestKey !== undefined) tailscalePrefixBgpCache.delete(oldestKey)
  }
  tailscalePrefixBgpCache.set(key, entry)
}

async function lookupPrefixBgpRecord(
  parsed: ParsedIpAddress,
  resolveTxtFn: (hostname: string) => Promise<string[][]>,
  nowMs: number
): Promise<TailscalePrefixBgpRecord | null> {
  const query = toAnonymizedBgpPrefixQuery(parsed)
  if (!query) return null

  const cached = tailscalePrefixBgpCache.get(query.cacheKey)
  if (cached && cached.expiresAtMs > nowMs) return cached.value

  const existingInflight = tailscalePrefixBgpInflight.get(query.cacheKey)
  if (existingInflight) return existingInflight

  const run = (async (): Promise<TailscalePrefixBgpRecord | null> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const timeoutPromise = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), TAILSCALE_BGP_DNS_TIMEOUT_MS)
      })
      const txtResult = await Promise.race([
        resolveTxtFn(query.hostname).catch(() => null),
        timeoutPromise,
      ])
      const parsedRecord = parseCymruOriginTxtRecords(txtResult)
      setBoundedPrefixBgpCache(query.cacheKey, {
        value: parsedRecord,
        expiresAtMs:
          nowMs + (parsedRecord ? TAILSCALE_BGP_CACHE_TTL_MS : TAILSCALE_BGP_NEGATIVE_CACHE_TTL_MS),
      })
      return parsedRecord
    } catch {
      setBoundedPrefixBgpCache(query.cacheKey, {
        value: null,
        expiresAtMs: nowMs + TAILSCALE_BGP_NEGATIVE_CACHE_TTL_MS,
      })
      return null
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  })()

  tailscalePrefixBgpInflight.set(query.cacheKey, run)
  try {
    return await run
  } finally {
    if (tailscalePrefixBgpInflight.get(query.cacheKey) === run) {
      tailscalePrefixBgpInflight.delete(query.cacheKey)
    }
  }
}

function normalizeTailscaleDeviceOs(rawOs: unknown): TailscaleOsFamily {
  if (typeof rawOs !== 'string' || !rawOs.trim()) return 'unspecified'
  const normalized = rawOs.trim().toLowerCase()
  if (normalized === 'macos' || normalized === 'darwin') return 'macos'
  if (normalized === 'ios' || normalized === 'tvos' || normalized === 'ipados') return 'ios'
  if (normalized === 'windows') return 'windows'
  if (normalized === 'android') return 'android'
  if (
    normalized === 'linux' ||
    normalized === 'freebsd' ||
    normalized === 'openbsd' ||
    normalized === 'netbsd'
  ) {
    return 'linux'
  }
  return 'other'
}

function inferRequestClientOsFamily(
  headers: Headers | Record<string, string | string[] | undefined>
): ConcreteTailscaleOsFamily | null {
  const chPlatform = readHeaderValue(headers, 'sec-ch-ua-platform')
  if (chPlatform) {
    const cleaned = chPlatform.trim().replace(/^["']|["']$/g, '').trim().toLowerCase()
    if (cleaned === 'macos' || cleaned === 'mac os' || cleaned === 'mac os x') return 'macos'
    if (cleaned === 'ios') return 'ios'
    if (cleaned === 'windows') return 'windows'
    if (cleaned === 'android') return 'android'
    if (cleaned === 'linux' || cleaned === 'chrome os' || cleaned === 'chromium os') return 'linux'
  }
  const ua = readHeaderValue(headers, 'user-agent')
  if (ua) {
    if (/\b(?:iphone|ipad|ipod)\b/i.test(ua)) return 'ios'
    if (/\b(?:macintosh|mac os x)\b/i.test(ua)) return 'macos'
    if (/\bwindows(?:\s+nt|\s+phone)?\b/i.test(ua)) return 'windows'
    if (/\bandroid\b/i.test(ua)) return 'android'
    if (/\b(?:linux|cros|x11|freebsd|openbsd)\b/i.test(ua)) return 'linux'
  }
  return null
}

function parseCsvLowerSet(raw: string): Set<string> {
  const out = new Set<string>()
  for (const part of raw.split(/[\s,;]+/)) {
    const clean = part.trim().toLowerCase()
    if (clean) out.add(clean)
  }
  return out
}

function extractActiveTailscaleSnapshot(
  devices: unknown,
  env: Record<string, string | undefined>,
  nowMs: number
): ActiveTailscaleSnapshot {
  const snapshot: ActiveTailscaleSnapshot = {
    exactEndpointsByIp: new Map(),
    publicPrefixesByOs: new Map(),
  }
  if (!Array.isArray(devices)) return snapshot

  const allowExternal =
    readEnvFallback(env, 'BACKOFFICE_TAILSCALE_ALLOW_EXTERNAL', 'EGGY_BACKOFFICE_TAILSCALE_ALLOW_EXTERNAL') === '1'
  const explicitUsers = parseCsvLowerSet(
    readEnvFallback(env, 'BACKOFFICE_TAILSCALE_ALLOWED_USERS', 'EGGY_BACKOFFICE_TAILSCALE_ALLOWED_USERS')
  )
  const allowedTags = parseCsvLowerSet(
    readEnvFallback(env, 'BACKOFFICE_TAILSCALE_ALLOWED_TAGS', 'EGGY_BACKOFFICE_TAILSCALE_ALLOWED_TAGS')
  )
  const staffFallback = parseCsvLowerSet(
    [
      readEnvFallback(env, 'BACKOFFICE_SUPERADMIN_EMAILS', 'EGGY_BACKOFFICE_SUPERADMIN_EMAILS'),
      readEnvFallback(env, 'BACKOFFICE_OWNER_EMAIL'),
      readEnvFallback(env, 'BACKOFFICE_ADMIN_EMAILS', 'EGGY_BACKOFFICE_ADMIN_EMAILS'),
      readEnvFallback(env, 'BACKOFFICE_SUPPORT_EMAILS', 'EGGY_BACKOFFICE_SUPPORT_EMAILS'),
    ]
      .filter(Boolean)
      .join(',')
  )
  const allowedUsers =
    explicitUsers.size > 0
      ? explicitUsers
      : allowedTags.size === 0
        ? staffFallback
        : new Set<string>()
  if (allowedUsers.size === 0 && allowedTags.size === 0) {
    return snapshot
  }

  for (const rawDevice of devices) {
    if (!rawDevice || typeof rawDevice !== 'object') continue
    const dev = rawDevice as TailscaleDeviceRecord
    if (dev.authorized === false) continue
    if (!allowExternal && dev.isExternal === true) continue

    const isConnected =
      dev.connectedToControl === true ||
      (dev.connectedToControl === undefined &&
        typeof dev.lastSeen === 'string' &&
        !Number.isNaN(Date.parse(dev.lastSeen)) &&
        nowMs - Date.parse(dev.lastSeen) <= TAILSCALE_LAST_SEEN_FALLBACK_MS)
    if (!isConnected) continue

    if (
      !dev.keyExpiryDisabled &&
      typeof dev.expires === 'string' &&
      dev.expires.trim() &&
      !dev.expires.trim().startsWith('0001-01-01')
    ) {
      const expiresAtMs = Date.parse(dev.expires)
      if (!Number.isNaN(expiresAtMs) && expiresAtMs <= nowMs) continue
    }

    if (allowedUsers.size > 0) {
      const user = String(dev.user || '').trim().toLowerCase()
      if (!user || !allowedUsers.has(user)) continue
    }
    if (allowedTags.size > 0) {
      const tags = Array.isArray(dev.tags) ? dev.tags.map((t) => String(t || '').trim().toLowerCase()) : []
      if (!tags.some((t) => allowedTags.has(t))) continue
    }

    const endpoints = dev.clientConnectivity?.endpoints
    if (!Array.isArray(endpoints)) continue
    const deviceOs = normalizeTailscaleDeviceOs(dev.os)
    const concreteOs: ConcreteTailscaleOsFamily | null =
      deviceOs !== 'other' && deviceOs !== 'unspecified' ? deviceOs : null

    for (const rawEp of endpoints) {
      if (typeof rawEp !== 'string') continue
      const parsed = parseIpAddress(rawEp)
      if (!parsed || !isPublicRoutableIp(parsed.normalized)) continue
      const ipKey = `${parsed.version}:${parsed.value.toString(16)}`
      let osSet = snapshot.exactEndpointsByIp.get(ipKey)
      if (!osSet) {
        osSet = new Set<TailscaleOsFamily>()
        snapshot.exactEndpointsByIp.set(ipKey, osSet)
      }
      osSet.add(deviceOs)

      if (concreteOs) {
        const bgpQuery = toAnonymizedBgpPrefixQuery(parsed)
        if (bgpQuery) {
          let osPrefixes = snapshot.publicPrefixesByOs.get(concreteOs)
          if (!osPrefixes) {
            osPrefixes = new Map<string, ParsedIpAddress>()
            snapshot.publicPrefixesByOs.set(concreteOs, osPrefixes)
          }
          if (!osPrefixes.has(bgpQuery.cacheKey)) {
            osPrefixes.set(bgpQuery.cacheKey, parsed)
          }
        }
      }
    }
  }
  return snapshot
}

async function resolveTailscaleBearerToken(
  creds: { apiKey: string; oauthClientId: string; oauthClientSecret: string },
  fetchFn: typeof fetch,
  nowMs: number
): Promise<{ token: string; oauthCacheKey: string | null } | null> {
  if (creds.oauthClientSecret && creds.oauthClientId) {
    const oauthCacheKey = `${creds.oauthClientId}\0${creds.oauthClientSecret}`
    const cached = tailscaleOAuthTokenCache.get(oauthCacheKey)
    if (cached && cached.expiresAtMs > nowMs) {
      return { token: cached.accessToken, oauthCacheKey }
    }
    try {
      const res = await fetchFn(`${TAILSCALE_API_BASE}/oauth/token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({
          client_id: creds.oauthClientId,
          client_secret: creds.oauthClientSecret,
          grant_type: 'client_credentials',
          scope: 'devices:core:read',
        }).toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(TAILSCALE_REQUEST_TIMEOUT_MS),
      })
      if (res.ok) {
        const payload = (await res.json().catch(() => null)) as {
          access_token?: unknown
          expires_in?: unknown
        } | null
        const accessToken =
          typeof payload?.access_token === 'string' ? payload.access_token.trim() : ''
        if (accessToken) {
          const rawExp = Number(payload?.expires_in)
          const ttlSec = Math.max(
            30,
            Math.min(3_300, (Number.isFinite(rawExp) && rawExp > 0 ? rawExp : 3_600) - 60)
          )
          tailscaleOAuthTokenCache.set(oauthCacheKey, {
            accessToken,
            expiresAtMs: nowMs + ttlSec * 1_000,
          })
          return { token: accessToken, oauthCacheKey }
        }
      }
    } catch {
      // Fall through to optional API key or fail closed
    }
  }
  if (creds.apiKey) return { token: creds.apiKey, oauthCacheKey: null }
  return null
}

async function fetchActiveTailscaleSnapshot(
  creds: { apiKey: string; oauthClientId: string; oauthClientSecret: string; tailnet: string },
  env: Record<string, string | undefined>,
  cacheKey: string,
  fetchFn: typeof fetch,
  nowMs: number
): Promise<ActiveTailscaleSnapshot> {
  const inflight = tailscaleDevicesInflight.get(cacheKey)
  if (inflight) return inflight

  const run = (async (): Promise<ActiveTailscaleSnapshot> => {
    const auth = await resolveTailscaleBearerToken(creds, fetchFn, nowMs)
    if (!auth) {
      const empty: ActiveTailscaleSnapshot = {
        exactEndpointsByIp: new Map(),
        publicPrefixesByOs: new Map(),
      }
      tailscaleDevicesCache.set(cacheKey, { fetchedAtMs: nowMs, snapshot: empty })
      return empty
    }
    try {
      const res = await fetchFn(
        `${TAILSCALE_API_BASE}/tailnet/${encodeURIComponent(creds.tailnet)}/devices?fields=all`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${auth.token}`, Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(TAILSCALE_REQUEST_TIMEOUT_MS),
        }
      )
      if (!res.ok) {
        if ((res.status === 401 || res.status === 403) && auth.oauthCacheKey) {
          tailscaleOAuthTokenCache.delete(auth.oauthCacheKey)
        }
        const empty: ActiveTailscaleSnapshot = {
          exactEndpointsByIp: new Map(),
          publicPrefixesByOs: new Map(),
        }
        tailscaleDevicesCache.set(cacheKey, { fetchedAtMs: nowMs, snapshot: empty })
        return empty
      }
      const payload = (await res.json().catch(() => null)) as { devices?: unknown } | null
      const snapshot = extractActiveTailscaleSnapshot(payload?.devices, env, nowMs)
      tailscaleDevicesCache.set(cacheKey, { fetchedAtMs: nowMs, snapshot })
      return snapshot
    } catch {
      const empty: ActiveTailscaleSnapshot = {
        exactEndpointsByIp: new Map(),
        publicPrefixesByOs: new Map(),
      }
      tailscaleDevicesCache.set(cacheKey, { fetchedAtMs: nowMs, snapshot: empty })
      return empty
    }
  })()

  tailscaleDevicesInflight.set(cacheKey, run)
  try {
    return await run
  } finally {
    if (tailscaleDevicesInflight.get(cacheKey) === run) {
      tailscaleDevicesInflight.delete(cacheKey)
    }
  }
}

async function matchTailscaleSnapshotTier(
  snapshot: ActiveTailscaleSnapshot,
  parsedClient: ParsedIpAddress,
  reqOsFamily: ConcreteTailscaleOsFamily | null,
  _headers: Headers | Record<string, string | string[] | undefined>,
  env: Record<string, string | undefined>,
  resolveTxtFn: ((hostname: string) => Promise<string[][]>) | null,
  nowMs: number
): Promise<'tailscale_control_plane_endpoint' | 'tailscale_control_plane_cgnat_asn' | null> {
  const ipKey = `${parsedClient.version}:${parsedClient.value.toString(16)}`
  const osSet = snapshot.exactEndpointsByIp.get(ipKey)
  if (osSet && osSet.size > 0 && (osSet.has('unspecified') || (reqOsFamily !== null && osSet.has(reqOsFamily)))) {
    return 'tailscale_control_plane_endpoint'
  }

  const strictExact =
    readEnvFallback(env, 'BACKOFFICE_TAILSCALE_STRICT_EXACT_IP', 'EGGY_BACKOFFICE_TAILSCALE_STRICT_EXACT_IP') === '1'
  const allowCgnatAsn =
    readEnvFallback(env, 'BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN', 'EGGY_BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN') === '1'
  if (strictExact || !allowCgnatAsn || !reqOsFamily || !resolveTxtFn || !isBgpRoutablePublicIp(parsedClient)) {
    return null
  }
  const osPrefixes = snapshot.publicPrefixesByOs.get(reqOsFamily)
  if (!osPrefixes || osPrefixes.size === 0) return null

  // Intentional opt-in Tier-2 coarse network pre-filter for mobile CGNAT/NAT64 ahead of mandatory Passkey/2FA + RBAC
  // (disableable via BACKOFFICE_TAILSCALE_STRICT_EXACT_IP=1; never a substitute for device-bound authentication).
  const [clientBgp, ...endpointBgps] = await Promise.all([
    lookupPrefixBgpRecord(parsedClient, resolveTxtFn, nowMs),
    ...Array.from(osPrefixes.values()).map((ep) => lookupPrefixBgpRecord(ep, resolveTxtFn, nowMs)),
  ])
  if (!clientBgp) return null

  for (const epBgp of endpointBgps) {
    if (!epBgp) continue
    for (const asn of clientBgp.asns) {
      if (epBgp.asns.has(asn)) return 'tailscale_control_plane_cgnat_asn'
    }
  }
  return null
}

export async function evaluateBackofficeVpnAccessAsync(
  request: {
    url?: string
    headers: Headers | Record<string, string | string[] | undefined>
  },
  env: Record<string, string | undefined> = process.env,
  options?: BackofficeVpnAsyncOptions
): Promise<BackofficeVpnEvaluation> {
  const syncVerdict = evaluateBackofficeVpnAccess(request, env)
  if (
    syncVerdict.allowed ||
    !syncVerdict.enforced ||
    !hasTailscaleControlPlaneConfig(env, { ignoreTestGuard: Boolean(options?.fetchImpl) })
  ) {
    return syncVerdict
  }

  const parsedClient = parseIpAddress(syncVerdict.clientIp)
  if (!parsedClient) return syncVerdict

  const creds = resolveTailscaleCreds(env)
  if (!TAILSCALE_TAILNET_RE.test(creds.tailnet)) return syncVerdict

  const fetchFn = options?.fetchImpl ?? globalThis.fetch
  if (typeof fetchFn !== 'function') return syncVerdict

  const nowMs = options?.nowMs ?? Date.now()
  const resolveTxtFn = resolveDefaultTxtLookup(options)
  const reqOsFamily = inferRequestClientOsFamily(request.headers)
  const cacheKey = [
    creds.tailnet,
    creds.oauthClientId,
    creds.oauthClientSecret,
    creds.apiKey,
    readEnvFallback(env, 'BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN', 'EGGY_BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN'),
    readEnvFallback(env, 'BACKOFFICE_TAILSCALE_STRICT_EXACT_IP', 'EGGY_BACKOFFICE_TAILSCALE_STRICT_EXACT_IP'),
    readEnvFallback(env, 'BACKOFFICE_TAILSCALE_ALLOWED_USERS', 'EGGY_BACKOFFICE_TAILSCALE_ALLOWED_USERS').toLowerCase(),
    readEnvFallback(env, 'BACKOFFICE_TAILSCALE_ALLOWED_TAGS', 'EGGY_BACKOFFICE_TAILSCALE_ALLOWED_TAGS').toLowerCase(),
    readEnvFallback(env, 'BACKOFFICE_SUPERADMIN_EMAILS', 'EGGY_BACKOFFICE_SUPERADMIN_EMAILS').toLowerCase(),
    readEnvFallback(env, 'BACKOFFICE_OWNER_EMAIL').toLowerCase(),
  ].join('\0')

  const cached = tailscaleDevicesCache.get(cacheKey)
  if (cached) {
    const ageMs = nowMs - cached.fetchedAtMs
    if (ageMs >= 0 && ageMs < TAILSCALE_DEVICES_CACHE_TTL_MS) {
      const matchedReason = await matchTailscaleSnapshotTier(
        cached.snapshot,
        parsedClient,
        reqOsFamily,
        request.headers,
        env,
        resolveTxtFn,
        nowMs
      )
      if (matchedReason) {
        return {
          allowed: true,
          enforced: true,
          reason: matchedReason,
          clientIp: parsedClient.normalized,
          maskedClientIp: maskBackofficeClientIp(parsedClient.normalized),
        }
      }
      if (ageMs < TAILSCALE_MIN_REFRESH_INTERVAL_MS) {
        return syncVerdict
      }
    }
  }

  const snapshot = await fetchActiveTailscaleSnapshot(creds, env, cacheKey, fetchFn, nowMs)
  const matchedReason = await matchTailscaleSnapshotTier(
    snapshot,
    parsedClient,
    reqOsFamily,
    request.headers,
    env,
    resolveTxtFn,
    nowMs
  )
  if (matchedReason) {
    return {
      allowed: true,
      enforced: true,
      reason: matchedReason,
      clientIp: parsedClient.normalized,
      maskedClientIp: maskBackofficeClientIp(parsedClient.normalized),
    }
  }
  return syncVerdict
}
