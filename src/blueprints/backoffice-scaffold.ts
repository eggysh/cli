/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import type { ShadcnUiConfiguration } from '../shadcn-preset.js'

/**
 * Default authentication methods that MUST always be enabled on every Backoffice:
 * 1. Passkey (WebAuthn / FIDO2) — #1 top default CTA styled with primary color (`variant="default"`).
 * 2. Google OAuth 2.0 + PKCE — #2 non-primary CTA (`variant="outline"`).
 * 3. Email / Username + Password — #3 form with non-primary submit button (`variant="secondary"`).
 */
export const BACKOFFICE_DEFAULT_LOGIN_METHODS = [
  'passkey',
  'google',
  'email-password',
] as const

export type BackofficeDefaultLoginMethod =
  (typeof BACKOFFICE_DEFAULT_LOGIN_METHODS)[number]

export interface BackofficeScaffoldParams {
  repoName: string
  brandName: string
  description: string
  owner?: string
  mainBranch?: string
  devBranch?: string
  hotfixBranch?: string | null
  prodOrigin: string
  backofficeOrigin?: string
  defaultTheme?: 'dark' | 'light'
  shadcn: ShadcnUiConfiguration
  vercelDedupeBuilds?: boolean
  iconPackageName?: string
  iconPackageVersion?: string
  iconImportSource?: string
}

export const BACKOFFICE_PLAIN_ENV_KEYS: ReadonlySet<string> = new Set([
  'NEXT_PUBLIC_BACKOFFICE_URL',
  'NEXT_PUBLIC_DOCS_URL',
  'NEXT_PUBLIC_SUPPORT_URL',
  'NEXT_PUBLIC_STATUS_URL',
  'BACKOFFICE_SUPERADMIN_EMAILS',
  'BACKOFFICE_OWNER_EMAIL',
  'BACKOFFICE_OWNER_ID',
  'BACKOFFICE_REQUIRE_VPN',
  'BACKOFFICE_VPN_ALLOWED_CIDRS',
  'BACKOFFICE_VPN_HEADER_NAME',
  'BACKOFFICE_TAILSCALE_TAILNET',
  'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID',
  'BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS',
  'BACKOFFICE_TAILSCALE_ALLOWED_USERS',
  'BACKOFFICE_TAILSCALE_ALLOWED_TAGS',
  'BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN',
  'BACKOFFICE_TAILSCALE_STRICT_EXACT_IP',
  'WEBAUTHN_RP_ID',
])

const BACKOFFICE_SENSITIVE_KEY_RE =
  /(?:SECRET|TOKEN|API_KEY|PASSWORD|PASSWORD_HASH|TOTP_SECRET|PRIVATE_KEY|CREDENTIAL)/i

export function isBackofficeSensitiveEnvKey(key: string): boolean {
  const clean = String(key ?? '').trim()
  if (!clean) return false
  if (clean.startsWith('NEXT_PUBLIC_')) return false
  if (BACKOFFICE_PLAIN_ENV_KEYS.has(clean)) return false
  return BACKOFFICE_SENSITIVE_KEY_RE.test(clean)
}

const TAILSCALE_CLIENT_ID_FROM_SECRET_RE = /^tskey-client-([A-Za-z0-9]+)-/
const TAILSCALE_TAILNET_RE = /^(?:-|[A-Za-z0-9._@-]{1,128})$/

export interface ResolvedTailscaleCredentials {
  tailnet: string
  authMode: 'oauth' | 'api-key' | 'none'
  oauthClientId: string
  oauthClientSecret: string
  apiKey: string
}

export function resolveTailscaleOAuthCredentialsFromEnv(
  env: Record<string, string | undefined>
): ResolvedTailscaleCredentials {
  const pickFirst = (...values: Array<string | undefined>): string => {
    for (const raw of values) {
      const clean = String(raw ?? '').trim()
      if (clean) return clean
    }
    return ''
  }

  const tailnet =
    pickFirst(
      env.BACKOFFICE_TAILSCALE_TAILNET,
      env.EGGY_BACKOFFICE_TAILSCALE_TAILNET,
      env.TAILSCALE_TAILNET
    ) || '-'

  const oauthClientSecret = pickFirst(
    env.BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET,
    env.EGGY_BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET,
    env.TAILSCALE_OAUTH_CLIENT_SECRET,
    env.TAILSCALE_OAUTH_SECRET
  )
  const explicitClientId = pickFirst(
    env.BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID,
    env.EGGY_BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID,
    env.TAILSCALE_OAUTH_CLIENT_ID
  )
  const derivedClientId = oauthClientSecret
    ? TAILSCALE_CLIENT_ID_FROM_SECRET_RE.exec(oauthClientSecret)?.[1] ?? ''
    : ''
  if (explicitClientId && derivedClientId && explicitClientId !== derivedClientId) {
    throw new Error(
      'Mismatched Tailscale OAuth client ID and client secret (explicit client ID does not match tskey-client-<id>-... prefix).'
    )
  }
  const oauthClientId = explicitClientId || derivedClientId

  const apiKey = pickFirst(
    env.BACKOFFICE_TAILSCALE_API_KEY,
    env.EGGY_BACKOFFICE_TAILSCALE_API_KEY,
    env.TAILSCALE_API_KEY
  )

  if (oauthClientSecret && oauthClientId) {
    return {
      tailnet,
      authMode: 'oauth',
      oauthClientId,
      oauthClientSecret,
      apiKey,
    }
  }
  if (apiKey) {
    return {
      tailnet,
      authMode: 'api-key',
      oauthClientId,
      oauthClientSecret,
      apiKey,
    }
  }
  return {
    tailnet,
    authMode: 'none',
    oauthClientId,
    oauthClientSecret,
    apiKey,
  }
}

export interface TailscaleControlPlaneVerificationResult {
  ok: boolean
  status: number
  authMode: 'oauth' | 'api-key'
  tailnet: string
  totalDevices: number
  connectedDevices: number
  connectedOsFamilies: string[]
  error?: string
}

export async function verifyTailscaleControlPlaneAccess(params: {
  fetchFn?: typeof fetch
  tailnet?: string
  oauthClientId?: string
  oauthClientSecret?: string
  apiKey?: string
  timeoutMs?: number
}): Promise<TailscaleControlPlaneVerificationResult> {
  const fetchFn = params.fetchFn ?? globalThis.fetch
  const timeoutMs = Math.max(1_000, Math.min(30_000, params.timeoutMs ?? 8_000))
  const tailnet = (params.tailnet ?? '-').trim() || '-'
  if (!TAILSCALE_TAILNET_RE.test(tailnet)) {
    return {
      ok: false,
      status: 400,
      authMode: params.oauthClientSecret ? 'oauth' : 'api-key',
      tailnet,
      totalDevices: 0,
      connectedDevices: 0,
      connectedOsFamilies: [],
      error: 'Invalid Tailscale tailnet identifier.',
    }
  }

  const oauthSecret = String(params.oauthClientSecret ?? '').trim()
  const explicitId = String(params.oauthClientId ?? '').trim()
  const derivedId = oauthSecret
    ? TAILSCALE_CLIENT_ID_FROM_SECRET_RE.exec(oauthSecret)?.[1] ?? ''
    : ''
  if (explicitId && derivedId && explicitId !== derivedId) {
    return {
      ok: false,
      status: 400,
      authMode: 'oauth',
      tailnet,
      totalDevices: 0,
      connectedDevices: 0,
      connectedOsFamilies: [],
      error: 'Mismatched Tailscale OAuth client ID and client secret.',
    }
  }
  const oauthClientId = explicitId || derivedId
  const apiKey = String(params.apiKey ?? '').trim()

  const authMode: 'oauth' | 'api-key' =
    oauthSecret && oauthClientId ? 'oauth' : 'api-key'

  if (authMode === 'api-key' && !apiKey) {
    return {
      ok: false,
      status: 400,
      authMode,
      tailnet,
      totalDevices: 0,
      connectedDevices: 0,
      connectedOsFamilies: [],
      error:
        'Missing Tailscale credentials (set BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET or BACKOFFICE_TAILSCALE_API_KEY).',
    }
  }

  let bearerToken = apiKey
  if (authMode === 'oauth') {
    try {
      const tokenRes = await fetchFn('https://api.tailscale.com/api/v2/oauth/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({
          client_id: oauthClientId,
          client_secret: oauthSecret,
          grant_type: 'client_credentials',
          scope: 'devices:core:read',
        }).toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!tokenRes.ok) {
        return {
          ok: false,
          status: tokenRes.status,
          authMode,
          tailnet,
          totalDevices: 0,
          connectedDevices: 0,
          connectedOsFamilies: [],
          error: `Tailscale OAuth token exchange failed (HTTP ${tokenRes.status}). Verify your devices:core:read OAuth client.`,
        }
      }
      const tokenPayload = (await tokenRes.json().catch(() => null)) as {
        access_token?: unknown
      } | null
      const accessToken =
        typeof tokenPayload?.access_token === 'string'
          ? tokenPayload.access_token.trim()
          : ''
      if (!accessToken) {
        return {
          ok: false,
          status: 502,
          authMode,
          tailnet,
          totalDevices: 0,
          connectedDevices: 0,
          connectedOsFamilies: [],
          error: 'Tailscale OAuth token response did not include an access_token.',
        }
      }
      bearerToken = accessToken
    } catch {
      return {
        ok: false,
        status: 0,
        authMode,
        tailnet,
        totalDevices: 0,
        connectedDevices: 0,
        connectedOsFamilies: [],
        error: 'Network error contacting Tailscale OAuth token endpoint.',
      }
    }
  }

  try {
    const devRes = await fetchFn(
      `https://api.tailscale.com/api/v2/tailnet/${encodeURIComponent(tailnet)}/devices?fields=all`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          Accept: 'application/json',
        },
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      }
    )
    if (!devRes.ok) {
      return {
        ok: false,
        status: devRes.status,
        authMode,
        tailnet,
        totalDevices: 0,
        connectedDevices: 0,
        connectedOsFamilies: [],
        error: `Tailscale devices API returned HTTP ${devRes.status}. Ensure the credential grants devices:core:read.`,
      }
    }
    const payload = (await devRes.json().catch(() => null)) as {
      devices?: Array<{
        connectedToControl?: unknown
        authorized?: unknown
        os?: unknown
      }>
    } | null
    const devices = Array.isArray(payload?.devices) ? payload.devices : []
    const osSet = new Set<string>()
    let connectedDevices = 0
    for (const dev of devices) {
      if (dev?.connectedToControl === true && dev?.authorized !== false) {
        connectedDevices += 1
        const osName = typeof dev.os === 'string' ? dev.os.trim().toLowerCase() : ''
        if (osName) osSet.add(osName)
      }
    }
    return {
      ok: true,
      status: devRes.status,
      authMode,
      tailnet,
      totalDevices: devices.length,
      connectedDevices,
      connectedOsFamilies: [...osSet].sort(),
    }
  } catch {
    return {
      ok: false,
      status: 0,
      authMode,
      tailnet,
      totalDevices: 0,
      connectedDevices: 0,
      connectedOsFamilies: [],
      error: 'Network error contacting Tailscale Control-Plane devices API.',
    }
  }
}

export function buildBackofficeEnvLines(params?: {
  backofficeOrigin?: string
}): string[] {
  const backofficeUrl = params?.backofficeOrigin?.trim() || 'http://localhost:3005'
  return [
    '# Backoffice App (Isolated Staff Auth, Zero-Trust VPN-Only Access & Passkey-Primary Login)',
    `NEXT_PUBLIC_BACKOFFICE_URL=${backofficeUrl}`,
    'NEXT_PUBLIC_DOCS_URL=',
    'NEXT_PUBLIC_SUPPORT_URL=',
    'NEXT_PUBLIC_STATUS_URL=',
    'BACKOFFICE_SUPERADMIN_EMAILS=',
    'BACKOFFICE_OWNER_EMAIL=',
    'BACKOFFICE_OWNER_PASSWORD_HASH=',
    'BACKOFFICE_REQUIRE_VPN=1',
    'BACKOFFICE_VPN_ALLOWED_CIDRS=100.64.0.0/10,fd7a:115c:a1e0::/48',
    'BACKOFFICE_VPN_ALLOWED_IPS=',
    'BACKOFFICE_VPN_HEADER_NAME=x-backoffice-vpn-token',
    'BACKOFFICE_VPN_HEADER_SECRET=',
    'BACKOFFICE_TAILSCALE_TAILNET=-',
    'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID=',
    'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET=',
    'BACKOFFICE_TAILSCALE_API_KEY=',
    'BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS=1',
    'BACKOFFICE_TAILSCALE_ALLOWED_USERS=',
    'BACKOFFICE_TAILSCALE_ALLOWED_TAGS=',
    '# BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN=1',
    '# BACKOFFICE_TAILSCALE_STRICT_EXACT_IP=1',
    'RESEND_RECEIVING_API_KEY=',
    'RESEND_INBOUND_FORWARD_TO=',
    'GOOGLE_CLIENT_ID=',
    'GOOGLE_CLIENT_SECRET=',
    'WEBAUTHN_RP_ID=localhost',
  ]
}

export const BACKOFFICE_BOOTSTRAP_PW_UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
export const BACKOFFICE_BOOTSTRAP_PW_LOWER = 'abcdefghijkmnopqrstuvwxyz'
export const BACKOFFICE_BOOTSTRAP_PW_DIGITS = '23456789'

function pickUnbiasedCharFromPool(pool: string): string {
  const maxValid = Math.floor(65_536 / pool.length) * pool.length
  const buf = new Uint16Array(1)
  for (;;) {
    globalThis.crypto.getRandomValues(buf)
    const value = buf[0]!
    if (value < maxValid) {
      return pool[value % pool.length]!
    }
  }
}

function randomUnbiasedIndex(upperExclusive: number): number {
  const maxValid = Math.floor(65_536 / upperExclusive) * upperExclusive
  const buf = new Uint16Array(1)
  for (;;) {
    globalThis.crypto.getRandomValues(buf)
    const value = buf[0]!
    if (value < maxValid) {
      return value % upperExclusive
    }
  }
}

/**
 * Generates a 24-character (~140-bit entropy) unambiguous alphanumeric CSPRNG
 * temporary password with zero word-break punctuation so desktop double-click
 * and mobile long-press select 100% of the password without manual dragging.
 */
export function generateBackofficeBootstrapPassword(length = 24): string {
  if (!Number.isInteger(length) || length < 12 || length > 128) {
    throw new RangeError('Bootstrap password length must be an integer between 12 and 128.')
  }
  const all =
    BACKOFFICE_BOOTSTRAP_PW_UPPER +
    BACKOFFICE_BOOTSTRAP_PW_LOWER +
    BACKOFFICE_BOOTSTRAP_PW_DIGITS
  const chars = [
    pickUnbiasedCharFromPool(BACKOFFICE_BOOTSTRAP_PW_UPPER),
    pickUnbiasedCharFromPool(BACKOFFICE_BOOTSTRAP_PW_LOWER),
    pickUnbiasedCharFromPool(BACKOFFICE_BOOTSTRAP_PW_DIGITS),
  ]
  while (chars.length < length) {
    chars.push(pickUnbiasedCharFromPool(all))
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomUnbiasedIndex(i + 1)
    ;[chars[i], chars[j]] = [chars[j]!, chars[i]!]
  }
  return chars.join('')
}

/**
 * Builds a client-only RFC 3986 `#fragment` onboarding login URL.
 * Fragments are never transmitted in HTTP requests, server logs, proxy logs,
 * or `Referer` headers, and are immediately scrubbed via `history.replaceState`.
 */
export function buildBackofficeOwnerSetupLoginUrl(
  backofficeOrigin: string,
  ownerEmail: string,
  tempPassword: string
): string {
  let cleanOrigin = backofficeOrigin.trim()
  while (cleanOrigin.endsWith('/')) {
    cleanOrigin = cleanOrigin.slice(0, -1)
  }
  cleanOrigin = cleanOrigin || 'http://localhost:3005'
  const params = new URLSearchParams()
  params.set('bo_setup', '1')
  params.set('email', ownerEmail.trim())
  params.set('pw', tempPassword.trim())
  return `${cleanOrigin}/login#${params.toString()}`
}

export function parseBackofficeOwnerSetupHash(
  rawHash: string
): { email: string; tempPassword: string } | null {
  const clean = String(rawHash ?? '').trim().replace(/^#/, '')
  if (!clean) return null
  const params = new URLSearchParams(clean)
  if (params.get('bo_setup') !== '1') return null
  const email = (params.get('email') ?? '').trim()
  const tempPassword = (params.get('pw') ?? '').trim()
  if (email.length < 3 || email.length > 254 || !email.includes('@')) return null
  if (tempPassword.length < 8 || tempPassword.length > 128) return null
  return { email, tempPassword }
}

export function buildBackofficeOwnerBootstrapScriptMjs(params: {
  brandName: string
  backofficeOrigin?: string
}): string {
  const brandName = params.brandName.trim() || 'Starter App'
  const backofficeOrigin = params.backofficeOrigin?.trim() || 'http://localhost:3005'
  const totpIssuer = `${brandName} Backoffice`
  return `import { spawnSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { chmodSync, closeSync, constants as fsConstants, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readlinkSync, realpathSync, renameSync, statSync, statfsSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer as createNetServer } from 'node:net'
import { homedir, hostname } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'

function resolveWorkspaceRoot(startDir) {
  const norm = resolve(startDir)
  if (basename(norm) === 'backoffice' && basename(dirname(norm)) === 'apps') {
    return resolve(norm, '..', '..')
  }
  return norm
}

const ROOT = resolveWorkspaceRoot(process.cwd())
const OWNER_ENV_PATH = join(ROOT, '.env.backoffice-owner.local')
const TOTP_ISSUER = ${JSON.stringify(totpIssuer)}
const DEFAULT_ORIGIN = ${JSON.stringify(backofficeOrigin)}

function isLockPidDead(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return false
  } catch (err) {
    return Boolean(err && err.code === 'ESRCH')
  }
}

const SHARED_NETWORK_FS_MAGICS = new Set([
  0x6969,
  0xff534d42,
  0xfe534d42,
  0x517b,
  0x65735546,
  0x65735543,
  0x00c36400,
  0x0bd00bd0,
  0x01021997,
])
const SHARED_NETWORK_FS_TYPES_RE =
  /^(?:nfs|nfs4|cifs|smb|smb2|smb3|smbfs|efs|ceph|lustre|glusterfs|9p|afs|ncpfs|coda|ocfs2|gfs2|fuse\\.(?:sshfs|s3fs|gcsfuse|rclone|glusterfs|ceph))$/i

function assertSingleHostLocalStorePath(targetPath) {
  const dir = dirname(resolve(targetPath))
  try {
    if (typeof statfsSync === 'function' && existsSync(dir)) {
      const info = statfsSync(dir)
      if (info && typeof info.type === 'number' && SHARED_NETWORK_FS_MAGICS.has(info.type >>> 0)) {
        throw new Error('ERR_SHARED_FS')
      }
    }
  } catch (err) {
    if (err && err.message === 'ERR_SHARED_FS') {
      throw new Error(
        'Refusing file-backed BACKOFFICE_STAFF_STORE_PATH on a shared/network filesystem. File-backed Backoffice state requires a single-host, single-PID-namespace local filesystem; configure UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN for multi-host or multi-container deployments.'
      )
    }
  }
  try {
    if (existsSync('/proc/self/mountinfo') && existsSync(dir)) {
      const realDir = realpathSync(dir)
      let bestMountLen = -1
      let bestFsType = ''
      for (const line of readFileSync('/proc/self/mountinfo', 'utf8').split(/\\r?\\n/)) {
        if (!line) continue
        const sepIdx = line.indexOf(' - ')
        if (sepIdx <= 0) continue
        const left = line.slice(0, sepIdx).split(' ')
        const right = line.slice(sepIdx + 3).split(' ')
        const mountPoint = (left[4] || '').replace(/\\\\040/g, ' ')
        const fsType = right[0] || ''
        if (
          mountPoint &&
          (realDir === mountPoint ||
            realDir.startsWith(mountPoint === '/' ? '/' : \`\${mountPoint}/\`)) &&
          mountPoint.length > bestMountLen
        ) {
          bestMountLen = mountPoint.length
          bestFsType = fsType
        }
      }
      if (bestFsType && SHARED_NETWORK_FS_TYPES_RE.test(bestFsType)) {
        throw new Error(
          \`Refusing file-backed BACKOFFICE_STAFF_STORE_PATH on shared mount type '\${bestFsType}'. File-backed Backoffice state requires a single-host, single-PID-namespace local filesystem; configure UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN for multi-host or multi-container deployments.\`
        )
      }
    }
  } catch (err) {
    if (err && String(err.message || '').startsWith('Refusing file-backed BACKOFFICE_STAFF_STORE_PATH')) {
      throw err
    }
  }
}

function readLockHostBootId() {
  let baseId = ''
  try {
    baseId = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim().replace(/[:~\\s]/g, '_')
  } catch {
    // Non-Linux or inaccessible /proc
  }
  if (!baseId) {
    baseId = (hostname() || 'host').replace(/[:~\\s]/g, '_')
  }
  try {
    const pidNs = readlinkSync('/proc/self/ns/pid').trim().replace(/[:~[\\]\\s]/g, '_')
    if (pidNs) return \`\${baseId}~\${pidNs}\`
  } catch {
    // Non-Linux or inaccessible /proc/self/ns/pid
  }
  return baseId
}

function readLockProcStartTicks(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return 'na'
  try {
    const stat = readFileSync(\`/proc/\${pid}/stat\`, 'utf8')
    const closeIdx = stat.lastIndexOf(') ')
    if (closeIdx < 0) return 'na'
    const fields = stat.slice(closeIdx + 2).trim().split(/\\s+/)
    const startTicks = fields[19]
    return startTicks && /^\\d+$/.test(startTicks) ? startTicks : 'na'
  } catch {
    return 'na'
  }
}

const LOCK_SOCKET_PROBE_JS =
  'const net=require("node:net");const s=net.connect(process.argv[1]);const t=setTimeout(()=>{s.destroy();process.stdout.write("ERR:TIMEOUT");process.exit(0)},1200);s.on("connect",()=>{clearTimeout(t);s.destroy();process.stdout.write("LIVE");process.exit(0)});s.on("error",(e)=>{clearTimeout(t);process.stdout.write("ERR:"+String(e&&e.code||"UNKNOWN"));process.exit(0)});'

function bindLockLivenessSocket(lockPath) {
  const lockDir = dirname(resolve(lockPath))
  const nonce = randomBytes(6).toString('hex')
  const sockName = \`.bo-lck-\${nonce}.sock\`
  const fullSockPath = join(lockDir, sockName)
  const srv = createNetServer()
  srv.on('error', () => {})
  srv.unref()
  let dirFd = -1
  let bound = false
  try {
    if (existsSync('/proc/self/fd')) {
      dirFd = openSync(lockDir, fsConstants.O_RDONLY | (fsConstants.O_DIRECTORY ?? 0))
      srv.listen(\`/proc/self/fd/\${dirFd}/\${sockName}\`)
      bound = true
    }
  } catch {
    bound = false
  } finally {
    if (dirFd >= 0) {
      try {
        closeSync(dirFd)
      } catch {}
    }
  }
  if (!bound) {
    try {
      srv.listen(fullSockPath)
      bound = true
    } catch {
      bound = false
    }
  }
  return {
    marker: bound ? \`s1-\${nonce}\` : \`n0-\${nonce}\`,
    close: () => {
      try {
        srv.close()
      } catch {}
      if (bound) {
        try {
          unlinkSync(fullSockPath)
        } catch {}
      }
    },
  }
}

function unlinkDeadLockTokenSocket(targetLockPath, rawToken) {
  const parts = String(rawToken || '').trim().split(':')
  if ((parts[2] !== 'v2' && parts[0] !== 'v2') || parts.length < 7) return
  const marker = parts[6] || ''
  if (!/^s1-[0-9a-f]{12}$/.test(marker)) return
  try {
    unlinkSync(join(dirname(resolve(targetLockPath)), \`.bo-lck-\${marker.slice(3)}.sock\`))
  } catch {}
}

function isLockTokenStale(raw, fallbackMtimeMs, defaultLeaseMs, currentBootId, lockPath) {
  const parts = String(raw || '').trim().split(':')
  let ownerPid = Number.NaN
  let createdMs = Number.NaN
  let ownerLeaseMs = defaultLeaseMs
  let ownerBootId = ''
  let ownerProcStart = 'na'
  let ownerSockMarker = ''
  if (parts[2] === 'v2' && parts.length >= 7) {
    ownerPid = Number.parseInt(parts[0] || '', 10)
    createdMs = Number.parseInt(parts[1] || '', 10)
    const parsedLease = Number.parseInt(parts[3] || '', 10)
    if (Number.isFinite(parsedLease) && parsedLease > 0) ownerLeaseMs = parsedLease
    ownerBootId = parts[4] || ''
    ownerProcStart = parts[5] || 'na'
    ownerSockMarker = parts[6] || ''
  } else if (parts[0] === 'v2' && parts.length >= 7) {
    ownerPid = Number.parseInt(parts[1] || '', 10)
    createdMs = Number.parseInt(parts[2] || '', 10)
    const parsedLease = Number.parseInt(parts[3] || '', 10)
    if (Number.isFinite(parsedLease) && parsedLease > 0) ownerLeaseMs = parsedLease
    ownerBootId = parts[4] || ''
    ownerProcStart = parts[5] || 'na'
    ownerSockMarker = parts[6] || ''
  } else {
    ownerPid = Number.parseInt(parts[0] || '', 10)
    createdMs = Number.parseInt(parts[1] || '', 10)
  }
  const ageMs =
    Number.isFinite(createdMs) && createdMs > 0 ? Date.now() - createdMs : Date.now() - fallbackMtimeMs
  if (ownerBootId && currentBootId && ownerBootId !== currentBootId) {
    const [ownerHost, ownerNs = ''] = ownerBootId.split('~')
    const [curHost, curNs = ''] = currentBootId.split('~')
    if (ownerHost && curHost && ownerHost === curHost && ownerNs && curNs && ownerNs !== curNs) {
      if (ageMs > ownerLeaseMs && lockPath && /^s1-[0-9a-f]{12}$/.test(ownerSockMarker)) {
        const lockDir = dirname(resolve(lockPath))
        const probeSockName = \`.bo-lck-\${ownerSockMarker.slice(3)}.sock\`
        const probeRes = spawnSync(
          process.execPath,
          ['-e', LOCK_SOCKET_PROBE_JS, \`./\${probeSockName}\`],
          { cwd: lockDir, encoding: 'utf8', timeout: 1500 }
        )
        const probeOut = String(probeRes?.stdout || '').trim()
        if (probeOut === 'ERR:ECONNREFUSED') {
          return true
        }
      }
      throw new Error(
        'Refusing concurrent access to file-backed BACKOFFICE_STAFF_STORE_PATH across multiple containers/PID namespaces. File-backed Backoffice state requires a single-host, single-PID-namespace deployment; configure UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN for multi-container deployments.'
      )
    }
    return ageMs > ownerLeaseMs
  }
  const hasValidOwnerPid = Number.isInteger(ownerPid) && ownerPid > 0
  if (!hasValidOwnerPid) return ageMs > ownerLeaseMs
  if (isLockPidDead(ownerPid)) return true
  if (ownerProcStart !== 'na') {
    const liveProcStart = readLockProcStartTicks(ownerPid)
    if (liveProcStart !== 'na' && liveProcStart !== ownerProcStart) return true
  }
  return false
}

function acquireExclusiveLockSync(lockPath) {
  assertSingleHostLocalStorePath(lockPath)
  const waitBuf = new Int32Array(new SharedArrayBuffer(4))
  const leaseMs = 30000
  const currentBootId = readLockHostBootId()
  const selfProcStart = readLockProcStartTicks(process.pid)
  const reapPath = \`\${lockPath}.reap\`
  const deadline = Date.now() + 5000
  const livenessSock = bindLockLivenessSocket(lockPath)
  let acquired = false
  let acquiredAtMs = 0
  let lockToken = ''
  try {
    while (!acquired) {
      acquiredAtMs = Date.now()
      lockToken = \`\${process.pid}:\${acquiredAtMs}:v2:\${leaseMs}:\${currentBootId}:\${selfProcStart}:\${livenessSock.marker}\`
      try {
        const fd = openSync(lockPath, 'wx', 0o600)
        try {
          writeFileSync(fd, lockToken, 'utf8')
        } finally {
          closeSync(fd)
        }
        acquired = true
      } catch (lockErr) {
        if (lockErr && lockErr.code === 'EEXIST') {
          let fatalLockErr = null
          try {
            const st = statSync(lockPath)
            const raw = readFileSync(lockPath, 'utf8').trim()
            if (isLockTokenStale(raw, st.mtimeMs, leaseMs, currentBootId, lockPath)) {
              const reapSock = bindLockLivenessSocket(reapPath)
              const reapToken = \`\${process.pid}:\${Date.now()}:v2:5000:\${currentBootId}:\${selfProcStart}:\${reapSock.marker}\`
              let reapAcquired = false
              try {
                const rfd = openSync(reapPath, 'wx', 0o600)
                try {
                  writeFileSync(rfd, reapToken, 'utf8')
                } finally {
                  closeSync(rfd)
                }
                reapAcquired = true
              } catch (reapErr) {
                reapSock.close()
                if (reapErr && reapErr.code === 'EEXIST') {
                  try {
                    const rst = statSync(reapPath)
                    const rraw = readFileSync(reapPath, 'utf8').trim()
                    if (isLockTokenStale(rraw, rst.mtimeMs, 5000, currentBootId, reapPath)) {
                      const rstNow = statSync(reapPath)
                      if (rstNow.ino === rst.ino && readFileSync(reapPath, 'utf8').trim() === rraw) {
                        unlinkSync(reapPath)
                        unlinkDeadLockTokenSocket(reapPath, rraw)
                      }
                    }
                  } catch {
                    // Concurrent reaper release
                  }
                }
              }
              if (reapAcquired) {
                try {
                  const stNow = statSync(lockPath)
                  const rawNow = readFileSync(lockPath, 'utf8').trim()
                  if (stNow.ino === st.ino && rawNow === raw) {
                    unlinkSync(lockPath)
                    unlinkDeadLockTokenSocket(lockPath, raw)
                  }
                } catch {
                  // Concurrent unlock
                } finally {
                  try {
                    if (readFileSync(reapPath, 'utf8').trim() === reapToken) unlinkSync(reapPath)
                  } catch {
                    // Reaper lock already cleaned up
                  }
                  reapSock.close()
                }
              }
            }
          } catch (reapCheckErr) {
            if (
              reapCheckErr &&
              String(reapCheckErr.message || '').startsWith(
                'Refusing concurrent access to file-backed BACKOFFICE_STAFF_STORE_PATH'
              )
            ) {
              fatalLockErr = reapCheckErr
            }
          }
          if (fatalLockErr) throw fatalLockErr
          if (Date.now() >= deadline) {
            throw new Error(\`Timed out waiting for exclusive lock on \${lockPath}\`)
          }
          Atomics.wait(waitBuf, 0, 0, 10)
          continue
        }
        throw lockErr
      }
    }
  } catch (acquireErr) {
    if (!acquired) livenessSock.close()
    throw acquireErr
  }
  return {
    assertHeld: () => {
      if (!existsSync(lockPath) || readFileSync(lockPath, 'utf8') !== lockToken) {
        throw new Error(\`Lost exclusive lock ownership on \${lockPath}\`)
      }
    },
    release: () => {
      try {
        if (readFileSync(lockPath, 'utf8') === lockToken) unlinkSync(lockPath)
      } catch {
        // Lock already cleaned up
      } finally {
        livenessSock.close()
      }
    },
  }
}

function pickUnbiased(pool) {
  const maxValid = Math.floor(65536 / pool.length) * pool.length
  for (;;) {
    const val = randomBytes(2).readUInt16BE(0)
    if (val < maxValid) return pool[val % pool.length]
  }
}

function randomUnbiasedIndex(upperExclusive) {
  const maxValid = Math.floor(65536 / upperExclusive) * upperExclusive
  for (;;) {
    const val = randomBytes(2).readUInt16BE(0)
    if (val < maxValid) return val % upperExclusive
  }
}

function generateSecurePassword(length = 24) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const lower = 'abcdefghijkmnopqrstuvwxyz'
  const digits = '23456789'
  const all = upper + lower + digits
  const chars = [pickUnbiased(upper), pickUnbiased(lower), pickUnbiased(digits)]
  while (chars.length < length) {
    chars.push(pickUnbiased(all))
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomUnbiasedIndex(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

function buildOwnerSetupFragmentUrl(backofficeUrl, ownerEmail, tempPassword) {
  const cleanBase = String(backofficeUrl || '').trim().replace(/\\/+$/, '')
  const params = new URLSearchParams()
  params.set('bo_setup', '1')
  params.set('email', ownerEmail)
  params.set('pw', tempPassword)
  return \`\${cleanBase}/login#\${params.toString()}\`
}

function hashPasswordScrypt(password) {
  const saltBuf = randomBytes(16)
  const derived = scryptSync(password, saltBuf, 64, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 32 * 1024 * 1024,
  }).toString('hex')
  return \`scrypt$16384$8$1$\${saltBuf.toString('hex')}$\${derived}\`
}

function verifyPasswordScrypt(password, encodedHash) {
  const parts = String(encodedHash || '').trim().split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const N = Number(parts[1])
  const r = Number(parts[2])
  const p = Number(parts[3])
  const saltHex = parts[4] || ''
  const expectedHex = parts[5] || ''
  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p) || !saltHex || !expectedHex) {
    return false
  }
  try {
    const expectedBuf = Buffer.from(expectedHex, 'hex')
    const derivedBuf = scryptSync(String(password ?? ''), Buffer.from(saltHex, 'hex'), expectedBuf.length, {
      N,
      r,
      p,
      maxmem: 64 * 1024 * 1024,
    })
    return derivedBuf.length === expectedBuf.length && timingSafeEqual(derivedBuf, expectedBuf)
  } catch {
    return false
  }
}

function serializeEnvScalarValue(val) {
  const str = String(val)
  if (/[#"'\\r\\n]|^\\s|\\s$/.test(str)) {
    const escaped = str
      .replace(/\\\\/g, '\\\\\\\\')
      .replace(/"/g, '\\\\"')
      .replace(/\\$/g, '\\\\$')
      .replace(/\\n/g, '\\\\n')
      .replace(/\\r/g, '\\\\r')
    return \`"\${escaped}"\`
  }
  return str.replace(/\\$/g, () => '\\\\$')
}

function unescapeDoubleQuotedScalar(inner) {
  let out = ''
  for (let i = 0; i < inner.length; i += 1) {
    if (inner[i] === '\\\\' && i + 1 < inner.length) {
      const nxt = inner[i + 1]
      if (nxt === '"' || nxt === '\\\\' || nxt === '$') {
        out += nxt
        i += 1
        continue
      }
      if (nxt === 'n') {
        out += '\\n'
        i += 1
        continue
      }
      if (nxt === 'r') {
        out += '\\r'
        i += 1
        continue
      }
    }
    out += inner[i]
  }
  return out
}

function parseEnvScalarValue(raw) {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  const quote = trimmed[0]
  if (quote === '"' || quote === "'") {
    let end = -1
    for (let i = 1; i < trimmed.length; i += 1) {
      if (quote === '"' && trimmed[i] === '\\\\') {
        i += 1
        continue
      }
      if (trimmed[i] === quote) {
        end = i
        break
      }
    }
    if (end > 0) {
      const rest = trimmed.slice(end + 1).trim()
      if (!rest || rest.startsWith('#')) {
        const inner = trimmed.slice(1, end)
        return quote === '"' ? unescapeDoubleQuotedScalar(inner) : inner
      }
    }
    return trimmed.replace(/^['"]|['"]$/g, '').trim()
  }
  const hashIdx = trimmed.indexOf('#')
  const unquoted = hashIdx >= 0 ? trimmed.slice(0, hashIdx).trim() : trimmed
  return unquoted.replace(/\\\\\\$/g, () => '$')
}

function resolveRealWithTail(targetPath) {
  let cur = resolve(targetPath)
  const tail = []
  while (!existsSync(cur)) {
    const parent = dirname(cur)
    if (parent === cur) break
    tail.unshift(basename(cur))
    cur = parent
  }
  const realBase = existsSync(cur) ? realpathSync(cur) : cur
  return tail.length > 0 ? join(realBase, ...tail) : realBase
}

function hasInRepoSymlinkComponent(rootDir, targetPath) {
  const absRoot = resolve(rootDir)
  const absTarget = resolve(targetPath)
  const normSep = (p) => (process.platform === 'win32' ? p.replace(/\\\\/g, '/') : p)
  const lexRel = normSep(relative(absRoot, absTarget))
  if (!lexRel || lexRel === '.' || lexRel === '..' || lexRel.startsWith('../') || isAbsolute(lexRel)) {
    return false
  }
  let cur = absRoot
  for (const seg of lexRel.split('/')) {
    if (!seg || seg === '.') continue
    cur = join(cur, seg)
    try {
      if (lstatSync(cur).isSymbolicLink()) return true
    } catch {
      break
    }
  }
  return false
}

function assertStaffStoreExcludedFromDockerContext(rootDir, storePath) {
  const hasPathEntry = (p) => {
    if (existsSync(p)) return true
    try {
      lstatSync(p)
      return true
    } catch {
      return false
    }
  }
  const dockerfilePath = join(rootDir, 'Dockerfile')
  const overrideDockerignorePath = join(rootDir, 'Dockerfile.dockerignore')
  const rootDockerignorePath = join(rootDir, '.dockerignore')
  const useOverrideIgnore = hasPathEntry(overrideDockerignorePath)
  const dockerignorePath = useOverrideIgnore ? overrideDockerignorePath : rootDockerignorePath
  const dockerignoreLabel = useOverrideIgnore ? 'Dockerfile.dockerignore' : '.dockerignore'
  if (!hasPathEntry(dockerfilePath) && !useOverrideIgnore && !hasPathEntry(rootDockerignorePath)) return
  const realRoot = resolveRealWithTail(rootDir)
  const realParent = resolveRealWithTail(dirname(storePath))
  const writeDest = join(realParent, basename(storePath))
  const normSep = (p) => (process.platform === 'win32' ? p.replace(/\\\\/g, '/') : p)
  const rel = normSep(relative(realRoot, writeDest))
  if (rel === '' || rel === '.') {
    throw new Error('BACKOFFICE_STAFF_STORE_PATH must not resolve to the repository root.')
  }
  let leafIsSymlink = false
  try {
    leafIsSymlink = lstatSync(storePath).isSymbolicLink()
  } catch {
    leafIsSymlink = false
  }
  const isInsideContext = rel !== '..' && !rel.startsWith('../') && !isAbsolute(rel)
  if ((isInsideContext && leafIsSymlink) || hasInRepoSymlinkComponent(rootDir, storePath)) {
    throw new Error(
      'BACKOFFICE_STAFF_STORE_PATH must not traverse or target a symbolic link inside the Docker build context; configure the real path directly.'
    )
  }
  if (!isInsideContext) return
  if (!existsSync(dockerignorePath)) {
    throw new Error(
      \`Refusing to write Backoffice staff store inside Docker build context ('\${rel}') without a \${dockerignoreLabel} excluding '\${rel}' and '\${rel}.*'.\`
    )
  }
  if (/[\\r\\n*?[\\]\\\\^]/.test(rel) || rel.startsWith('!') || rel.startsWith('#') || rel.trim() !== rel) {
    throw new Error(
      \`Refusing to write Backoffice staff store inside Docker build context ('\${rel}') because the path cannot be safely excluded in \${dockerignoreLabel}.\`
    )
  }
  const rules = readFileSync(dockerignorePath, 'utf8')
    .split(/\\r?\\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
  const buildGlobDp = (p, s) => {
    const pChars = Array.from(p)
    const sChars = Array.from(s)
    const dp = Array.from({ length: pChars.length + 1 }, () => new Array(sChars.length + 1).fill(false))
    dp[0][0] = true
    for (let i = 1; i <= pChars.length; i += 1) {
      if (pChars[i - 1] === '*') dp[i][0] = dp[i - 1][0]
    }
    for (let i = 1; i <= pChars.length; i += 1) {
      for (let j = 1; j <= sChars.length; j += 1) {
        if (pChars[i - 1] === '*') {
          dp[i][j] = dp[i - 1][j] || dp[i][j - 1]
        } else if (pChars[i - 1] === '?' || pChars[i - 1] === sChars[j - 1]) {
          dp[i][j] = dp[i - 1][j - 1]
        }
      }
    }
    return { dp, pChars, sChars }
  }
  const matchSegExact = (p, s) => {
    const { dp, pChars, sChars } = buildGlobDp(p, s)
    return dp[pChars.length][sChars.length]
  }
  const matchSegAnySidecar = (p, prefix) => {
    const { dp, pChars, sChars } = buildGlobDp(p, prefix)
    for (let k = 0; k < pChars.length; k += 1) {
      if (dp[k][sChars.length]) return true
    }
    return Boolean(dp[pChars.length][sChars.length] && pChars[pChars.length - 1] === '*')
  }
  const matchSegAllSidecars = (p, prefix) => {
    const { dp, pChars, sChars } = buildGlobDp(p, prefix)
    for (let k = 1; k <= pChars.length; k += 1) {
      if (pChars[k - 1] === '*' && dp[k][sChars.length]) {
        let restAllStars = true
        for (let r = k; r < pChars.length; r += 1) {
          if (pChars[r] !== '*') {
            restAllStars = false
            break
          }
        }
        if (restAllStars) return true
      }
    }
    return false
  }
  const parseDockerignoreRuleSegments = (rawPat) => {
    if (!rawPat) return { status: 'empty', patSegs: [] }
    if (rawPat.includes('[') || rawPat.includes(']') || rawPat.includes('\\\\') || rawPat.includes('^')) {
      return { status: 'unsupported', patSegs: [] }
    }
    const patSegs = []
    for (const seg of rawPat.replace(/^\\/+|\\/+$/g, '').split('/')) {
      if (!seg || seg === '.') continue
      if (seg === '..') {
        if (patSegs.length === 0) return { status: 'unsupported', patSegs: [] }
        patSegs.pop()
        continue
      }
      patSegs.push(seg)
    }
    if (patSegs.length === 0) return { status: 'unsupported', patSegs: [] }
    if (patSegs.some((seg) => seg.includes('**') && seg !== '**')) {
      return { status: 'unsupported', patSegs: [] }
    }
    return { status: 'ok', patSegs }
  }
  const buildSegDp = (patSegs, relSegs) => {
    const pLen = patSegs.length
    const m = relSegs.length
    const segDp = Array.from({ length: pLen + 1 }, () => new Array(m + 1).fill(false))
    segDp[0][0] = true
    for (let a = 1; a <= pLen; a += 1) {
      for (let b = 0; b <= m; b += 1) {
        if (patSegs[a - 1] === '**') {
          segDp[a][b] = segDp[a - 1][b] || (b > 0 && segDp[a][b - 1])
        } else if (b > 0 && segDp[a - 1][b - 1]) {
          segDp[a][b] = matchSegExact(patSegs[a - 1], relSegs[b - 1])
        }
      }
    }
    return segDp
  }
  const relSegs = rel.split('/').filter(Boolean)
  const m = relSegs.length
  let storeExcluded = false
  let sidecarsExcluded = false
  for (const rawRule of rules) {
    let invert = false
    let body = rawRule.trim()
    if (body.startsWith('!')) {
      invert = true
      body = body.slice(1).trim()
    }
    if (!body) continue
    const preParsed = parseDockerignoreRuleSegments(body)
    if (preParsed.status === 'empty') continue
    if (preParsed.status === 'unsupported') {
      if (invert || body.includes('!')) {
        storeExcluded = false
        sidecarsExcluded = false
      }
      continue
    }
    const effectiveRule = invert ? \`!\${preParsed.patSegs.join('/')}\` : preParsed.patSegs.join('/')
    if (effectiveRule.startsWith('!')) {
      const parsed = parseDockerignoreRuleSegments(effectiveRule.slice(1).trim())
      if (parsed.status === 'empty') continue
      if (parsed.status === 'unsupported') {
        storeExcluded = false
        sidecarsExcluded = false
        continue
      }
      const { patSegs } = parsed
      const pLen = patSegs.length
      const segDp = buildSegDp(patSegs, relSegs)
      let matchesException = false
      for (let b = 1; b <= m; b += 1) {
        if (segDp[pLen][b]) {
          matchesException = true
          break
        }
      }
      if (!matchesException) {
        const lastPat = patSegs[pLen - 1]
        if (lastPat !== '**' && segDp[pLen - 1][m - 1] && matchSegAnySidecar(lastPat, \`\${relSegs[m - 1]}.\`)) {
          matchesException = true
        }
      }
      if (matchesException) {
        storeExcluded = false
        sidecarsExcluded = false
      }
      continue
    }
    const { patSegs } = preParsed
    const pLen = patSegs.length
    const segDp = buildSegDp(patSegs, relSegs)
    const lastPat = patSegs[pLen - 1]
    const isTrailingGlobstar = lastPat === '**'
    let matchesAncestorDir = false
    if (isTrailingGlobstar) {
      if (pLen === 1) {
        matchesAncestorDir = true
      } else {
        for (let b = 1; b < m; b += 1) {
          if (segDp[pLen - 1][b]) {
            matchesAncestorDir = true
            break
          }
        }
      }
    } else {
      for (let b = 1; b < m; b += 1) {
        if (segDp[pLen][b]) {
          matchesAncestorDir = true
          break
        }
      }
    }
    const coversStore = matchesAncestorDir || (!isTrailingGlobstar && segDp[pLen][m])
    const coversAllSidecars =
      matchesAncestorDir ||
      (!isTrailingGlobstar && segDp[pLen - 1][m - 1] && matchSegAllSidecars(lastPat, \`\${relSegs[m - 1]}.\`))
    if (coversStore) storeExcluded = true
    if (coversAllSidecars) sidecarsExcluded = true
  }
  const covered = m > 0 && storeExcluded && sidecarsExcluded
  if (!covered) {
    throw new Error(
      \`Refusing to write Backoffice staff store inside Docker build context ('\${rel}') because \${dockerignoreLabel} does not exclude '\${rel}' and '\${rel}.*'.\`
    )
  }
}

function readDotEnv(isProdMode = false) {
  const out = {}
  const activeMode = isProdMode || process.env.NODE_ENV === 'production' ? 'production' : 'development'
  const envPaths = [
    join(ROOT, '.env'),
    join(ROOT, 'apps', 'backoffice', '.env'),
    join(ROOT, \`.env.\${activeMode}\`),
    join(ROOT, 'apps', 'backoffice', \`.env.\${activeMode}\`),
    join(ROOT, '.env.local'),
    join(ROOT, 'apps', 'backoffice', '.env.local'),
    join(ROOT, \`.env.\${activeMode}.local\`),
    join(ROOT, 'apps', 'backoffice', \`.env.\${activeMode}.local\`),
  ]
  for (const envPath of envPaths) {
    if (!existsSync(envPath)) continue
    for (const line of readFileSync(envPath, 'utf8').split(/\\r?\\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eq = trimmed.indexOf('=')
      if (eq <= 0) continue
      const rawKey = trimmed.slice(0, eq).trim().replace(/^export\\s+/, '')
      if (rawKey === 'BACKOFFICE_STAFF_STORE_PATH') {
        out.__RAW_BACKOFFICE_STAFF_STORE_PATH = trimmed.slice(eq + 1)
      }
      out[rawKey] = parseEnvScalarValue(trimmed.slice(eq + 1))
    }
  }
  return out
}

async function main() {
  const args = process.argv.slice(2)
  const readFlag = (flag) => {
    const idx = args.indexOf(flag)
    return idx >= 0 && args[idx + 1] && !args[idx + 1].startsWith('--')
      ? args[idx + 1].trim()
      : ''
  }
  const isProduction = args.includes('--production') || args.includes('--prod')
  const shouldReset = args.includes('--reset')
  const dotEnv = readDotEnv(isProduction)
  const normalizeDotEnvStorePathOrThrow = (rawVal) => {
    const trimmed = String(rawVal ?? '').trim()
    if (!trimmed) return ''
    const quote = trimmed[0]
    if (quote === '\`') {
      throw new Error(
        'BACKOFFICE_STAFF_STORE_PATH in .env* must not use backtick quotes; configure a plain, single-quoted, or double-quoted literal path.'
      )
    }
    if (quote === '"') {
      let end = -1
      for (let i = 1; i < trimmed.length; i += 1) {
        if (trimmed[i] === '\\\\') {
          i += 1
          continue
        }
        if (trimmed[i] === '"') {
          end = i
          break
        }
      }
      if (end > 0) {
        const rest = trimmed.slice(end + 1).trim()
        if (!rest || rest.startsWith('#')) {
          const inner = trimmed.slice(1, end)
          let out = ''
          for (let i = 0; i < inner.length; i += 1) {
            if (inner[i] === '$') {
              throw new Error(
                "BACKOFFICE_STAFF_STORE_PATH in .env* must not contain unescaped '$' variable expansion; configure a literal path or escape '\\\\$'."
              )
            }
            if (inner[i] === '\\\\' && i + 1 < inner.length) {
              const nxt = inner[i + 1]
              if (nxt === '$') {
                out += '$'
                i += 1
                continue
              }
              if (nxt === 'n' || nxt === 'r') {
                throw new Error(
                  'BACKOFFICE_STAFF_STORE_PATH must not contain newline or carriage-return characters.'
                )
              }
              out += '\\\\' + nxt
              i += 1
              continue
            }
            out += inner[i]
          }
          return out.trim()
        }
      }
    }
    let plain = trimmed
    if (quote === "'") {
      const end = trimmed.indexOf("'", 1)
      if (end > 0) {
        const rest = trimmed.slice(end + 1).trim()
        plain = !rest || rest.startsWith('#') ? trimmed.slice(1, end).trim() : trimmed.replace(/^['"]|['"]$/g, '').trim()
      } else {
        plain = trimmed.replace(/^['"]|['"]$/g, '').trim()
      }
    } else if (quote === '"') {
      plain = trimmed.replace(/^['"]|['"]$/g, '').trim()
    } else {
      const hashIdx = trimmed.indexOf('#')
      plain = (hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed).trim()
    }
    let out = ''
    for (let i = 0; i < plain.length; i += 1) {
      if (plain[i] === '$') {
        let bs = 0
        while (i - 1 - bs >= 0 && plain[i - 1 - bs] === '\\\\') bs += 1
        if (bs % 2 === 0) {
          throw new Error(
            "BACKOFFICE_STAFF_STORE_PATH in .env* must not contain unescaped '$' variable expansion; configure a literal path or escape '\\\\$'."
          )
        }
        out = out.slice(0, -1) + '$'
        continue
      }
      out += plain[i]
    }
    return out
  }
  const rawEnvUpstashUrl =
    process.env.UPSTASH_REDIS_REST_URL !== undefined
      ? process.env.UPSTASH_REDIS_REST_URL
      : dotEnv.UPSTASH_REDIS_REST_URL
  const rawEnvUpstashToken =
    process.env.UPSTASH_REDIS_REST_TOKEN !== undefined
      ? process.env.UPSTASH_REDIS_REST_TOKEN
      : dotEnv.UPSTASH_REDIS_REST_TOKEN
  const cleanUpstashUrl = String(rawEnvUpstashUrl ?? '').trim().replace(/\\/+$/, '')
  const cleanUpstashToken = String(rawEnvUpstashToken ?? '').trim()
  const hasActiveUpstash = Boolean(cleanUpstashUrl && cleanUpstashToken)
  if (hasActiveUpstash && (!isProduction || shouldReset)) {
    throw new Error(
      'Cannot run file-backed Backoffice owner bootstrap while UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are configured, because the runtime selects Upstash Redis over the local staff store. Unset UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN to manage the file-backed staff store.'
    )
  }
  const normalizedDotEnvStorePath = normalizeDotEnvStorePathOrThrow(dotEnv.__RAW_BACKOFFICE_STAFF_STORE_PATH)
  if (/[\\r\\n]/.test(String(process.env.BACKOFFICE_STAFF_STORE_PATH ?? ''))) {
    throw new Error('BACKOFFICE_STAFF_STORE_PATH must not contain newline or carriage-return characters.')
  }
  const rawConfiguredStorePath =
    (process.env.BACKOFFICE_STAFF_STORE_PATH ?? '').trim() ||
    normalizedDotEnvStorePath ||
    '.eggy-backoffice-staff.json'
  const STAFF_STORE_PATH = resolve(ROOT, rawConfiguredStorePath)
  if (!hasActiveUpstash) {
    assertStaffStoreExcludedFromDockerContext(ROOT, STAFF_STORE_PATH)
  }
  mkdirSync(dirname(STAFF_STORE_PATH), { recursive: true })
  const configuredEmails = String(
    process.env.BACKOFFICE_OWNER_EMAIL ||
      dotEnv.BACKOFFICE_OWNER_EMAIL ||
      process.env.BACKOFFICE_SUPERADMIN_EMAILS ||
      dotEnv.BACKOFFICE_SUPERADMIN_EMAILS ||
      ''
  )
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  const ownerEmail =
    readFlag('--email').toLowerCase() ||
    configuredEmails[0] ||
    'owner@acme.example'

  let tempPassword = generateSecurePassword(24)
  let passwordHash = hashPasswordScrypt(tempPassword)
  let fallbackTotpSecretHex = randomBytes(20).toString('hex')
  let vpnSecret =
    String(process.env.BACKOFFICE_VPN_HEADER_SECRET || dotEnv.BACKOFFICE_VPN_HEADER_SECRET || '').trim() ||
    randomBytes(32).toString('hex')
  const backofficeUrl =
    readFlag('--backoffice-url') ||
    String(process.env.NEXT_PUBLIC_BACKOFFICE_URL || dotEnv.NEXT_PUBLIC_BACKOFFICE_URL || '').trim() ||
    DEFAULT_ORIGIN
  const resendKey = String(process.env.RESEND_API_KEY || dotEnv.RESEND_API_KEY || '').trim()
  const resendFrom = String(
    process.env.RESEND_FROM_EMAIL ||
      dotEnv.RESEND_FROM_EMAIL ||
      process.env.AUTH_EMAIL_FROM ||
      dotEnv.AUTH_EMAIL_FROM ||
      ''
  ).trim()
  const willAttemptWelcomeEmail = Boolean(
    resendKey && resendFrom && ownerEmail.includes('@') && !ownerEmail.endsWith('.example')
  )

  const webauthnPath = \`\${STAFF_STORE_PATH}.webauthn.json\`
  const mfaStatePath = \`\${STAFF_STORE_PATH}.mfa.json\`
  const commitMarkerPath = \`\${STAFF_STORE_PATH}.commit.json\`
  const writeAtomic0600 = (targetPath, data) => {
    const tmp = \`\${targetPath}.tmp.\${process.pid}.\${randomUUID().slice(0, 8)}\`
    try {
      writeFileSync(tmp, data, { mode: 0o600 })
      chmodSync(tmp, 0o600)
      renameSync(tmp, targetPath)
      chmodSync(targetPath, 0o600)
    } finally {
      try { if (existsSync(tmp)) unlinkSync(tmp) } catch {}
    }
  }
  const restoreAtomic0600 = (targetPath, prevRaw) => {
    if (prevRaw === null) {
      if (existsSync(targetPath)) unlinkSync(targetPath)
      return
    }
    writeAtomic0600(targetPath, prevRaw)
  }

  let shouldSendWelcomeEmail = true
  let upstashProductionMode = false
  let reusedExistingUpstashOwner = false
  let shouldFinalizePendingAfterEmail = false
  const canonicalizeUpstashTargetUrl = (rawUrl) => {
    try {
      const u = new URL(rawUrl)
      return \`\${u.origin}\${u.pathname.replace(/\\/+$/, '')}\`
    } catch {
      return String(rawUrl || '').trim().replace(/\\/+$/, '')
    }
  }
  const upstashTargetId = hasActiveUpstash
    ? createHash('sha256').update(canonicalizeUpstashTargetUrl(cleanUpstashUrl)).digest('hex').slice(0, 32)
    : ''
  const buildUpstashOwnerEnvPayload = (pending) =>
    [
      '# Generated by Eggy Backoffice Owner Bootstrap (Upstash Redis authoritative store, chmod 0600, gitignored)',
      '# Delete this file after completing your 4-step Backoffice security onboarding.',
      ...(pending ? ['# eggy-upstash-bootstrap-state: pending'] : []),
      ...(upstashTargetId ? [\`# eggy-upstash-bootstrap-target: \${upstashTargetId}\`] : []),
      \`BACKOFFICE_URL=\${backofficeUrl}\`,
      \`BACKOFFICE_OWNER_EMAIL=\${ownerEmail}\`,
      'BACKOFFICE_OWNER_ID=bo_owner_01',
      \`BACKOFFICE_OWNER_TEMP_PASSWORD=\${tempPassword}\`,
      \`BACKOFFICE_OWNER_PASSWORD_HASH=\${passwordHash}\`,
      \`BACKOFFICE_OWNER_TOTP_SECRET_HEX=\${fallbackTotpSecretHex}\`,
      \`BACKOFFICE_TOTP_ISSUER=\${serializeEnvScalarValue(TOTP_ISSUER)}\`,
      \`BACKOFFICE_VPN_HEADER_SECRET=\${serializeEnvScalarValue(vpnSecret)}\`,
      '',
    ].join('\\n')

  if (hasActiveUpstash) {
    upstashProductionMode = true
    let parsedUpstash
    try {
      parsedUpstash = new URL(cleanUpstashUrl)
    } catch {
      throw new Error(\`Invalid UPSTASH_REDIS_REST_URL '\${cleanUpstashUrl}'. Expected a valid HTTPS endpoint.\`)
    }
    const bareHost = parsedUpstash.hostname.replace(/^\\[|\\]$/g, '').toLowerCase()
    const isLoopback = bareHost === 'localhost' || bareHost === '127.0.0.1' || bareHost === '::1'
    if (parsedUpstash.protocol !== 'https:' && !(parsedUpstash.protocol === 'http:' && isLoopback)) {
      throw new Error('Insecure UPSTASH_REDIS_REST_URL: HTTPS is strictly required.')
    }
    if (parsedUpstash.username || parsedUpstash.password || parsedUpstash.search || parsedUpstash.hash) {
      throw new Error('UPSTASH_REDIS_REST_URL must not contain credentials, query parameters, or fragments.')
    }

    const upstashStaffLock = acquireExclusiveLockSync(\`\${STAFF_STORE_PATH}.lock\`)
    let upstashWebauthnLock = null
    let ownerEnvLock = null
    try {
      upstashWebauthnLock = acquireExclusiveLockSync(\`\${webauthnPath}.lock\`)
      ownerEnvLock = acquireExclusiveLockSync(\`\${OWNER_ENV_PATH}.lock\`)
      const assertUpstashLocksHeld = () => {
        upstashStaffLock.assertHeld()
        upstashWebauthnLock.assertHeld()
        ownerEnvLock.assertHeld()
      }
      if (existsSync(commitMarkerPath)) {
        throw new Error(
          'Cannot run production Upstash Backoffice owner bootstrap while an interrupted local Backoffice commit marker (.commit.json) exists; reconcile local file-backed Backoffice state first before enabling Upstash Redis.'
        )
      }

      const prevOwnerEnvRaw = existsSync(OWNER_ENV_PATH) ? readFileSync(OWNER_ENV_PATH, 'utf8') : null
      let existingOwnerEnvEmail = ''
      let existingOwnerEnvId = ''
      let existingOwnerEnvTempPassword = ''
      let existingOwnerEnvHash = ''
      let existingOwnerEnvTotp = ''
      let existingOwnerEnvVpn = ''
      const hasPendingUpstashMarker =
        prevOwnerEnvRaw !== null &&
        /^#\\s*eggy-upstash-bootstrap-state:\\s*pending\\s*$/m.test(prevOwnerEnvRaw)
      const existingPendingTarget =
        (prevOwnerEnvRaw !== null &&
          /^#\\s*eggy-upstash-bootstrap-target:\\s*([a-f0-9]{16,64})\\s*$/m.exec(prevOwnerEnvRaw)?.[1]) ||
        ''
      if (hasPendingUpstashMarker && existingPendingTarget !== upstashTargetId) {
        throw new Error(
          'Cannot run production Upstash Backoffice owner bootstrap while an unfinished pending bootstrap (.env.backoffice-owner.local) targets a different Upstash Redis endpoint; complete or remove the pending setup file before provisioning another deployment.'
        )
      }
      const validOwnerIdRe = /^bo_(?!.*__)[A-Za-z0-9-](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9-])?$/
      if (prevOwnerEnvRaw !== null) {
        for (const line of prevOwnerEnvRaw.split(/\\r?\\n/)) {
          const t = line.trim()
          if (!t || t.startsWith('#')) continue
          const eq = t.indexOf('=')
          if (eq <= 0) continue
          const k = t.slice(0, eq).trim()
          const v = parseEnvScalarValue(t.slice(eq + 1))
          if (k === 'BACKOFFICE_OWNER_EMAIL') existingOwnerEnvEmail = v.toLowerCase()
          if (k === 'BACKOFFICE_OWNER_ID' && validOwnerIdRe.test(v)) existingOwnerEnvId = v
          if (k === 'BACKOFFICE_OWNER_TEMP_PASSWORD') existingOwnerEnvTempPassword = v
          if (k === 'BACKOFFICE_OWNER_PASSWORD_HASH') existingOwnerEnvHash = v
          if (k === 'BACKOFFICE_OWNER_TOTP_SECRET_HEX') existingOwnerEnvTotp = v
          if (k === 'BACKOFFICE_VPN_HEADER_SECRET') existingOwnerEnvVpn = v
        }
        if (existingOwnerEnvEmail && existingOwnerEnvEmail !== ownerEmail) {
          throw new Error(
            'Cannot rotate or retire prior Backoffice owner identities while Upstash Redis is configured; manage staff accounts in the Backoffice Security console.'
          )
        }
      }
      const hasRecoverablePendingOwnerEnv =
        hasPendingUpstashMarker &&
        existingPendingTarget === upstashTargetId &&
        existingOwnerEnvEmail === ownerEmail &&
        (!existingOwnerEnvId || existingOwnerEnvId === 'bo_owner_01') &&
        Boolean(existingOwnerEnvTempPassword) &&
        existingOwnerEnvHash.startsWith('scrypt$') &&
        /^[0-9a-f]{40,}$/i.test(existingOwnerEnvTotp) &&
        verifyPasswordScrypt(existingOwnerEnvTempPassword, existingOwnerEnvHash)
      if (hasRecoverablePendingOwnerEnv) {
        tempPassword = existingOwnerEnvTempPassword
        passwordHash = existingOwnerEnvHash
        fallbackTotpSecretHex = existingOwnerEnvTotp
        if (existingOwnerEnvVpn) vpnSecret = existingOwnerEnvVpn
      }
      const hasExistingLocalAuthState =
        existsSync(STAFF_STORE_PATH) || existsSync(webauthnPath) || existsSync(mfaStatePath)
      if (existsSync(STAFF_STORE_PATH)) {
        let localParsed
        try {
          localParsed = JSON.parse(readFileSync(STAFF_STORE_PATH, 'utf8'))
        } catch {
          throw new Error(
            'Cannot run production Upstash Backoffice owner bootstrap while an unreadable local staff store exists.'
          )
        }
        const localStaff = Array.isArray(localParsed)
          ? localParsed
          : Array.isArray(localParsed?.staff)
            ? localParsed.staff
            : localParsed?.email
              ? [localParsed]
              : []
        const localRemoved = Array.isArray(localParsed?.removedStaffIds)
          ? localParsed.removedStaffIds.filter((id) => typeof id === 'string' && id)
          : []
        const hasDifferentLocalOwner = localStaff.some(
          (item) =>
            item &&
            typeof item === 'object' &&
            String(item.email || '').trim().toLowerCase() &&
            String(item.email || '').trim().toLowerCase() !== ownerEmail &&
            (/^bo_owner_\\d+$/.test(String(item.id || '')) || item.role === 'superadmin')
        )
        if (localRemoved.length > 0 || hasDifferentLocalOwner) {
          throw new Error(
            'Cannot rotate or retire prior Backoffice owner identities while Upstash Redis is configured; manage staff accounts in the Backoffice Security console.'
          )
        }
      }

      const pipeRes = await fetch(\`\${cleanUpstashUrl}/pipeline\`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
        headers: {
          Authorization: \`Bearer \${cleanUpstashToken}\`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify([
          ['HGETALL', 'bo:staff:accounts'],
          ['SMEMBERS', 'bo:staff:removed_ids'],
          ['HGETALL', 'bo:staff:revoked_before'],
          ['GET', 'bo:staff_state'],
          ['HGETALL', 'bo:staff:webauthn_passkeys'],
        ]),
      })
      if (!pipeRes.ok) {
        throw new Error(\`Unable to inspect Upstash Redis Backoffice staff state (HTTP \${pipeRes.status}).\`)
      }
      const pipeSlots = await pipeRes.json().catch(() => null)
      const isValidHashResult = (val) =>
        (Array.isArray(val) && val.length % 2 === 0 && val.every((v) => typeof v === 'string')) ||
        (val !== null && typeof val === 'object' && !Array.isArray(val))
      const isValidSetResult = (val) => Array.isArray(val) && val.every((v) => typeof v === 'string')
      const isValidGetResult = (val) => val === null || typeof val === 'string'
      const hasValidSlotResult = (idx, validator) => {
        const slot = Array.isArray(pipeSlots) ? pipeSlots[idx] : null
        return Boolean(
          slot &&
            typeof slot === 'object' &&
            !slot.error &&
            Object.prototype.hasOwnProperty.call(slot, 'result') &&
            validator(slot.result)
        )
      }
      if (
        !Array.isArray(pipeSlots) ||
        pipeSlots.length < 5 ||
        !hasValidSlotResult(0, isValidHashResult) ||
        !hasValidSlotResult(1, isValidSetResult) ||
        !hasValidSlotResult(2, isValidHashResult) ||
        !hasValidSlotResult(3, isValidGetResult) ||
        !hasValidSlotResult(4, isValidHashResult)
      ) {
        throw new Error('Unable to inspect Upstash Redis Backoffice staff state before production owner bootstrap.')
      }
      const parseRedisHash = (raw) => {
        const out = {}
        if (Array.isArray(raw)) {
          for (let i = 0; i + 1 < raw.length; i += 2) {
            const k = String(raw[i] ?? '').trim()
            if (k) out[k] = String(raw[i + 1] ?? '')
          }
        } else if (raw && typeof raw === 'object') {
          for (const [k, v] of Object.entries(raw)) {
            if (k.trim()) out[k.trim()] = String(v ?? '')
          }
        }
        return out
      }
      const accountsMap = parseRedisHash(pipeSlots[0]?.result)
      const removedSet = new Set(
        Array.isArray(pipeSlots[1]?.result)
          ? pipeSlots[1].result.map((v) => String(v || '').trim()).filter(Boolean)
          : []
      )
      const revokedMap = parseRedisHash(pipeSlots[2]?.result)
      const legacyRaw =
        typeof pipeSlots[3]?.result === 'string' && pipeSlots[3].result.trim()
          ? pipeSlots[3].result
          : null
      const waMap = parseRedisHash(pipeSlots[4]?.result)
      const upstashPopulated =
        Object.keys(accountsMap).length > 0 ||
        removedSet.size > 0 ||
        Object.keys(revokedMap).length > 0 ||
        Boolean(legacyRaw) ||
        Object.keys(waMap).length > 0

      if (upstashPopulated) {
        const upstashStaff = []
        if (legacyRaw) {
          let parsedLegacy
          try {
            parsedLegacy = JSON.parse(legacyRaw)
          } catch {
            throw new Error('Upstash Redis legacy Backoffice staff snapshot is unreadable.')
          }
          if (Array.isArray(parsedLegacy?.removedStaffIds)) {
            for (const rid of parsedLegacy.removedStaffIds) {
              const cleanRid = typeof rid === 'string' ? rid.trim() : ''
              if (cleanRid) removedSet.add(cleanRid)
            }
          }
        }
        const upstashAllIds = new Set(removedSet)
        for (const [id, rawJson] of Object.entries(accountsMap)) {
          upstashAllIds.add(id)
          if (removedSet.has(id)) continue
          let parsedRec
          try {
            parsedRec = JSON.parse(rawJson)
          } catch {
            throw new Error('Upstash Redis Backoffice staff store contains unreadable records.')
          }
          if (!parsedRec || typeof parsedRec !== 'object' || Array.isArray(parsedRec)) {
            throw new Error('Upstash Redis Backoffice staff store contains invalid records.')
          }
          upstashStaff.push({ ...parsedRec, id })
        }
        const seenHashIds = new Set(Object.keys(accountsMap))
        if (legacyRaw) {
          const parsedLegacy = JSON.parse(legacyRaw)
          if (Array.isArray(parsedLegacy?.staff)) {
            parsedLegacy.staff.forEach((item, idx) => {
              if (!item || typeof item !== 'object') return
              const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : \`bo_staff_\${idx + 1}\`
              upstashAllIds.add(id)
              if (!removedSet.has(id) && !seenHashIds.has(id)) {
                seenHashIds.add(id)
                upstashStaff.push({ ...item, id })
              }
            })
          }
        }
        const invitedUuidRe = /^bo_[0-9a-f]{8}-[0-9a-f]$/i
        const activeUpstashIds = new Set(
          upstashStaff.map((rec) => String(rec.id || '').trim()).filter(Boolean)
        )
        const rawKnownOwnerId = String(
          process.env.BACKOFFICE_OWNER_ID !== undefined
            ? process.env.BACKOFFICE_OWNER_ID || existingOwnerEnvId || ''
            : dotEnv.BACKOFFICE_OWNER_ID || existingOwnerEnvId || ''
        ).trim()
        const knownOwnerId =
          validOwnerIdRe.test(rawKnownOwnerId) && activeUpstashIds.has(rawKnownOwnerId)
            ? rawKnownOwnerId
            : ''
        const anyUpstashOwnerId = Array.from(activeUpstashIds).some((id) => /^bo_owner_\\d+$/.test(id))
        const customSuperadmins =
          !knownOwnerId && !anyUpstashOwnerId
            ? upstashStaff.filter(
                (rec) => !invitedUuidRe.test(String(rec.id || '').trim()) && rec.role === 'superadmin'
              )
            : []
        if (!knownOwnerId && !anyUpstashOwnerId && customSuperadmins.length > 1) {
          throw new Error(
            'Ambiguous Backoffice owner identity in Upstash Redis: multiple custom-ID superadmin accounts exist without BACKOFFICE_OWNER_ID.'
          )
        }
        const isUpstashOwnerSlot = (rec) => {
          if (!rec) return false
          const id = String(rec.id || '').trim()
          if (knownOwnerId) return id === knownOwnerId || /^bo_owner_\\d+$/.test(id)
          if (/^bo_owner_\\d+$/.test(id)) return true
          if (anyUpstashOwnerId) return false
          if (invitedUuidRe.test(id)) return false
          return rec.role === 'superadmin'
        }
        const matchedRec = upstashStaff.find(
          (rec) => String(rec.email || '').trim().toLowerCase() === ownerEmail
        )
        const hasOtherOwner = upstashStaff.some(
          (rec) => isUpstashOwnerSlot(rec) && String(rec.email || '').trim().toLowerCase() !== ownerEmail
        )
        const matchedIsOwner = isUpstashOwnerSlot(matchedRec)
        const matchedHash =
          matchedIsOwner && typeof matchedRec?.passwordHash === 'string'
            ? matchedRec.passwordHash.trim()
            : ''
        if (hasOtherOwner || !matchedIsOwner || !matchedHash.startsWith('scrypt$')) {
          throw new Error(
            'Cannot replace Backoffice owner while Upstash Redis is already populated with prior staff state.'
          )
        }
        if (hasPendingUpstashMarker) {
          if (
            hasRecoverablePendingOwnerEnv &&
            String(matchedRec?.id || '').trim() === 'bo_owner_01' &&
            matchedHash === passwordHash
          ) {
            reusedExistingUpstashOwner = false
            shouldSendWelcomeEmail = true
            if (!willAttemptWelcomeEmail) {
              assertUpstashLocksHeld()
              writeAtomic0600(OWNER_ENV_PATH, buildUpstashOwnerEnvPayload(false))
            } else {
              shouldFinalizePendingAfterEmail = true
            }
          } else {
            throw new Error(
              'Pending local Backoffice owner credentials (.env.backoffice-owner.local) do not match the authoritative Upstash Redis owner record; verify onboarding state or remove the stale pending file before retrying.'
            )
          }
        } else {
          reusedExistingUpstashOwner = true
          shouldSendWelcomeEmail = false
        }
      } else if (hasExistingLocalAuthState) {
        throw new Error(
          'Cannot initialize an empty Upstash Redis Backoffice store while local file-backed staff or MFA state already exists; migrate or archive local Backoffice store files explicitly before switching to Upstash Redis.'
        )
      } else {
        assertUpstashLocksHeld()
        writeAtomic0600(OWNER_ENV_PATH, buildUpstashOwnerEnvPayload(true))
        const initialUpstashOwnerRecord = {
          id: 'bo_owner_01',
          name: 'Project Owner',
          username: 'owner',
          email: ownerEmail,
          role: 'superadmin',
          passwordHash,
          mustChangePassword: true,
          totpIssuer: TOTP_ISSUER,
          totpSecretHex: fallbackTotpSecretHex,
          totpEnabled: false,
          recoveryCodeHashes: [],
          passkeys: [],
          phoneE164: '',
          verifiedPhoneChannels: [],
          createdAt: new Date().toISOString(),
        }
        const seedLua = [
          "if redis.call('HLEN', KEYS[1]) > 0 or redis.call('SCARD', KEYS[2]) > 0 or redis.call('HLEN', KEYS[3]) > 0 or redis.call('GET', KEYS[4]) or redis.call('HLEN', KEYS[5]) > 0 then",
          "  return redis.error_reply('ERR_UPSTASH_NOT_EMPTY')",
          'end',
          "redis.call('HSET', KEYS[1], 'bo_owner_01', ARGV[1])",
          "return 'OK'",
        ].join('\\n')
        const seedRes = await fetch(cleanUpstashUrl, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(8_000),
          headers: {
            Authorization: \`Bearer \${cleanUpstashToken}\`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify([
            'EVAL',
            seedLua,
            '5',
            'bo:staff:accounts',
            'bo:staff:removed_ids',
            'bo:staff:revoked_before',
            'bo:staff_state',
            'bo:staff:webauthn_passkeys',
            JSON.stringify(initialUpstashOwnerRecord),
          ]),
        })
        const seedPayload = await seedRes.json().catch(() => null)
        if (!seedRes.ok || seedPayload?.error) {
          if (
            String(seedPayload?.error || '').includes('ERR_UPSTASH_NOT_EMPTY') &&
            !hasRecoverablePendingOwnerEnv
          ) {
            assertUpstashLocksHeld()
            restoreAtomic0600(OWNER_ENV_PATH, prevOwnerEnvRaw)
          }
          throw new Error(
            \`Unable to atomically seed initial Backoffice owner into Upstash Redis (\${seedPayload?.error || \`HTTP \${seedRes.status}\`}).\`
          )
        }
        if (!willAttemptWelcomeEmail) {
          assertUpstashLocksHeld()
          writeAtomic0600(OWNER_ENV_PATH, buildUpstashOwnerEnvPayload(false))
        } else {
          shouldFinalizePendingAfterEmail = true
        }
      }
    } finally {
      try { if (ownerEnvLock) ownerEnvLock.release() } catch {}
      try { if (upstashWebauthnLock) upstashWebauthnLock.release() } catch {}
      try { upstashStaffLock.release() } catch {}
    }
  } else {
  const staffLock = acquireExclusiveLockSync(\`\${STAFF_STORE_PATH}.lock\`)
  let webauthnLock = null
  let localOwnerEnvLock = null
  const staffTmpPath = \`\${STAFF_STORE_PATH}.tmp.\${process.pid}.\${randomUUID().slice(0, 8)}\`
  const mfaTmpPath = \`\${mfaStatePath}.tmp.\${process.pid}.\${randomUUID().slice(0, 8)}\`
  const webauthnTmpPath = \`\${webauthnPath}.tmp.\${process.pid}.\${randomUUID().slice(0, 8)}\`
  let preparedWebauthnTmp = false
  let record
  let totpSecretHex
  let preserveOwnerIdentity = false
  try {
    webauthnLock = acquireExclusiveLockSync(\`\${webauthnPath}.lock\`)
    localOwnerEnvLock = acquireExclusiveLockSync(\`\${OWNER_ENV_PATH}.lock\`)
    const assertLocksHeld = () => {
      staffLock.assertHeld()
      webauthnLock.assertHeld()
      localOwnerEnvLock.assertHeld()
    }

    if (existsSync(commitMarkerPath)) {
      let marker = null
      try {
        const parsedMarker = JSON.parse(readFileSync(commitMarkerPath, 'utf8'))
        if (
          parsedMarker &&
          typeof parsedMarker === 'object' &&
          !Array.isArray(parsedMarker) &&
          typeof parsedMarker.staffRaw === 'string' &&
          typeof parsedMarker.mfaRaw === 'string' &&
          typeof parsedMarker.ownerEnvRaw === 'string' &&
          (parsedMarker.webauthnRaw === null || typeof parsedMarker.webauthnRaw === 'string') &&
          (parsedMarker.prevStaffRaw === null || typeof parsedMarker.prevStaffRaw === 'string') &&
          (parsedMarker.prevMfaRaw === null || typeof parsedMarker.prevMfaRaw === 'string') &&
          (parsedMarker.prevOwnerEnvRaw === null || typeof parsedMarker.prevOwnerEnvRaw === 'string') &&
          (parsedMarker.prevWebauthnRaw === null || typeof parsedMarker.prevWebauthnRaw === 'string')
        ) {
          marker = parsedMarker
        }
      } catch {
        marker = null
      }
      if (!marker) {
        throw new Error(
          \`Incomplete owner bootstrap commit marker (\${commitMarkerPath}) is unreadable; reconcile \${STAFF_STORE_PATH} and sidecars before retrying.\`
        )
      }
      const parsePlainObjectOrThrow = (raw, label) => {
        let parsed
        try {
          parsed = JSON.parse(raw)
        } catch {
          throw new Error(\`Sidecar file (\${label}) is unreadable during bootstrap commit recovery; reconcile manually before retrying.\`)
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error(\`Sidecar file (\${label}) has invalid JSON structure during bootstrap commit recovery; reconcile manually before retrying.\`)
        }
        return parsed
      }
      const mergeNumericMapsMax = (baseObj, liveObj) => {
        const out = {}
        for (const src of [baseObj, liveObj]) {
          if (!src || typeof src !== 'object' || Array.isArray(src)) continue
          for (const [k, v] of Object.entries(src)) {
            if (typeof v === 'number' && v > (Number(out[k]) || 0)) out[k] = v
          }
        }
        return out
      }
      const prunedIds = Array.isArray(marker.prunedStaffIds)
        ? marker.prunedStaffIds.filter((id) => typeof id === 'string' && id)
        : []
      const prunedSet = new Set(prunedIds)
      const diskStaffRaw = existsSync(STAFF_STORE_PATH) ? readFileSync(STAFF_STORE_PATH, 'utf8') : null
      const diskMfaRaw = existsSync(mfaStatePath) ? readFileSync(mfaStatePath, 'utf8') : null
      const diskWebauthnRaw = existsSync(webauthnPath) ? readFileSync(webauthnPath, 'utf8') : null
      const diskOwnerEnvRaw = existsSync(OWNER_ENV_PATH) ? readFileSync(OWNER_ENV_PATH, 'utf8') : null
      if (diskStaffRaw === marker.staffRaw) {
        if (diskMfaRaw === marker.mfaRaw) {
          // Already committed and unchanged
        } else if (diskMfaRaw === marker.prevMfaRaw) {
          assertLocksHeld()
          writeAtomic0600(mfaStatePath, marker.mfaRaw)
        } else {
          const targetMfa = parsePlainObjectOrThrow(marker.mfaRaw, mfaStatePath)
          const liveMfa = diskMfaRaw !== null ? parsePlainObjectOrThrow(diskMfaRaw, mfaStatePath) : {}
          const mergedReceipts = {}
          for (const src of [targetMfa.consumedRecoveryReceipts, liveMfa.consumedRecoveryReceipts]) {
            if (!src || typeof src !== 'object' || Array.isArray(src)) continue
            for (const [chalId, rec] of Object.entries(src)) {
              if (!rec || typeof rec !== 'object') continue
              if (prunedSet.has(String(rec.staffId || ''))) continue
              mergedReceipts[chalId] = rec
            }
          }
          const mergedMfa = {
            consumedMfaChallenges: mergeNumericMapsMax(targetMfa.consumedMfaChallenges, liveMfa.consumedMfaChallenges),
            consumedRecoveryReceipts: mergedReceipts,
            usedPasswordResetJtis: mergeNumericMapsMax(targetMfa.usedPasswordResetJtis, liveMfa.usedPasswordResetJtis),
          }
          assertLocksHeld()
          writeAtomic0600(mfaStatePath, \`\${JSON.stringify(mergedMfa, null, 2)}\\n\`)
        }
        const expectedPostWa = marker.webauthnRaw !== null ? marker.webauthnRaw : marker.prevWebauthnRaw
        if (diskWebauthnRaw === expectedPostWa) {
          // Already committed and unchanged
        } else if (diskWebauthnRaw === marker.prevWebauthnRaw) {
          if (marker.webauthnRaw !== null) {
            assertLocksHeld()
            writeAtomic0600(webauthnPath, marker.webauthnRaw)
          }
        } else if (diskWebauthnRaw === null) {
          if (expectedPostWa !== null) {
            assertLocksHeld()
            writeAtomic0600(webauthnPath, expectedPostWa)
          }
        } else {
          const liveWa = parsePlainObjectOrThrow(diskWebauthnRaw, webauthnPath)
          let waChanged = false
          for (const id of prunedIds) {
            if (id in liveWa) {
              delete liveWa[id]
              waChanged = true
            }
          }
          if (waChanged) {
            assertLocksHeld()
            writeAtomic0600(webauthnPath, \`\${JSON.stringify(liveWa, null, 2)}\\n\`)
          }
        }
        if (
          diskOwnerEnvRaw === marker.prevOwnerEnvRaw ||
          (diskOwnerEnvRaw === null && marker.prevOwnerEnvRaw !== null)
        ) {
          assertLocksHeld()
          writeAtomic0600(OWNER_ENV_PATH, marker.ownerEnvRaw)
        }
        assertLocksHeld()
        unlinkSync(commitMarkerPath)
      } else if (diskStaffRaw === marker.prevStaffRaw) {
        if (diskOwnerEnvRaw === marker.ownerEnvRaw) {
          assertLocksHeld()
          restoreAtomic0600(OWNER_ENV_PATH, marker.prevOwnerEnvRaw)
        }
        if (diskWebauthnRaw === marker.prevWebauthnRaw) {
          // Untouched pre-commit sidecar
        } else if (marker.webauthnRaw !== null && diskWebauthnRaw === marker.webauthnRaw) {
          assertLocksHeld()
          restoreAtomic0600(webauthnPath, marker.prevWebauthnRaw)
        } else if (diskWebauthnRaw === null) {
          if (marker.prevWebauthnRaw !== null) {
            throw new Error(
              \`Sidecar file (\${webauthnPath}) is missing during bootstrap commit rollback; reconcile manually before retrying.\`
            )
          }
        } else {
          const liveWa = parsePlainObjectOrThrow(diskWebauthnRaw, webauthnPath)
          if (marker.prevWebauthnRaw !== null && prunedIds.length > 0) {
            const prevWa = parsePlainObjectOrThrow(marker.prevWebauthnRaw, webauthnPath)
            let restored = false
            for (const id of prunedIds) {
              if (id in prevWa && !(id in liveWa)) {
                liveWa[id] = prevWa[id]
                restored = true
              }
            }
            if (restored) {
              assertLocksHeld()
              writeAtomic0600(webauthnPath, \`\${JSON.stringify(liveWa, null, 2)}\\n\`)
            }
          }
        }
        if (diskMfaRaw === marker.prevMfaRaw) {
          // Untouched pre-commit MFA sidecar
        } else if (diskMfaRaw === marker.mfaRaw) {
          assertLocksHeld()
          restoreAtomic0600(mfaStatePath, marker.prevMfaRaw)
        } else {
          const liveMfa = parsePlainObjectOrThrow(diskMfaRaw ?? '', mfaStatePath)
          if (marker.prevMfaRaw !== null) {
            const prevMfa = parsePlainObjectOrThrow(marker.prevMfaRaw, mfaStatePath)
            const mergedReceipts = {}
            for (const src of [prevMfa.consumedRecoveryReceipts, liveMfa.consumedRecoveryReceipts]) {
              if (!src || typeof src !== 'object' || Array.isArray(src)) continue
              for (const [chalId, rec] of Object.entries(src)) {
                if (rec && typeof rec === 'object') mergedReceipts[chalId] = rec
              }
            }
            const mergedMfa = {
              consumedMfaChallenges: mergeNumericMapsMax(prevMfa.consumedMfaChallenges, liveMfa.consumedMfaChallenges),
              consumedRecoveryReceipts: mergedReceipts,
              usedPasswordResetJtis: mergeNumericMapsMax(prevMfa.usedPasswordResetJtis, liveMfa.usedPasswordResetJtis),
            }
            assertLocksHeld()
            writeAtomic0600(mfaStatePath, \`\${JSON.stringify(mergedMfa, null, 2)}\\n\`)
          }
        }
        assertLocksHeld()
        unlinkSync(commitMarkerPath)
      } else {
        throw new Error(
          \`Detected incomplete owner bootstrap commit marker (\${commitMarkerPath}) whose staff store no longer matches pre-commit or post-commit state; reconcile files manually before retrying.\`
        )
      }
    }

    let existingStaff = []
    let existingRemovedStaffIds = []
    let existingRevokedStaffBefore = {}
    let existingRevokedSessionIds = []
    let existingConsumedMfaChallenges = {}
    let existingConsumedRecoveryReceipts = {}
    let existingUsedPasswordResetJtis = {}
    const usedStaffIds = new Set()

    if (existsSync(STAFF_STORE_PATH)) {
      try {
        const parsed = JSON.parse(readFileSync(STAFF_STORE_PATH, 'utf8'))
        let rawStaff = []
        if (Array.isArray(parsed)) {
          rawStaff = parsed.filter((item) => item && typeof item === 'object')
        } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.staff)) {
          rawStaff = parsed.staff.filter((item) => item && typeof item === 'object')
          if (Array.isArray(parsed.removedStaffIds)) {
            existingRemovedStaffIds = parsed.removedStaffIds.filter((id) => typeof id === 'string' && id)
          }
          if (parsed.revokedStaffBefore && typeof parsed.revokedStaffBefore === 'object') {
            existingRevokedStaffBefore = { ...parsed.revokedStaffBefore }
          }
          if (Array.isArray(parsed.revokedSessionIds)) {
            existingRevokedSessionIds = parsed.revokedSessionIds.filter((sid) => typeof sid === 'string' && sid)
          }
          if (parsed.consumedMfaChallenges && typeof parsed.consumedMfaChallenges === 'object') {
            existingConsumedMfaChallenges = { ...parsed.consumedMfaChallenges }
          }
          if (parsed.consumedRecoveryReceipts && typeof parsed.consumedRecoveryReceipts === 'object') {
            existingConsumedRecoveryReceipts = { ...parsed.consumedRecoveryReceipts }
          }
          if (parsed.usedPasswordResetJtis && typeof parsed.usedPasswordResetJtis === 'object') {
            existingUsedPasswordResetJtis = { ...parsed.usedPasswordResetJtis }
          }
        } else if (parsed && typeof parsed === 'object' && parsed.email) {
          rawStaff = [parsed]
        }
        for (const item of rawStaff) {
          if (typeof item.id === 'string' && item.id.trim()) {
            usedStaffIds.add(item.id.trim())
          }
        }
        for (const id of existingRemovedStaffIds) {
          if (id.trim()) usedStaffIds.add(id.trim())
        }
        let nextGeneratedStaffNum = 1
        existingStaff = rawStaff.map((item) => {
          if (typeof item.id === 'string' && item.id.trim()) return item
          let id = \`bo_staff_\${nextGeneratedStaffNum}\`
          while (usedStaffIds.has(id)) {
            nextGeneratedStaffNum += 1
            id = \`bo_staff_\${nextGeneratedStaffNum}\`
          }
          nextGeneratedStaffNum += 1
          usedStaffIds.add(id)
          return { ...item, id }
        })
      } catch {
        throw new Error(
          'Existing staff store is unreadable. Repair or move .eggy-backoffice-staff.json before bootstrapping.'
        )
      }
    }

    if (existsSync(mfaStatePath)) {
      try {
        const parsedMfa = JSON.parse(readFileSync(mfaStatePath, 'utf8'))
        if (parsedMfa && typeof parsedMfa === 'object' && !Array.isArray(parsedMfa)) {
          if (parsedMfa.consumedMfaChallenges && typeof parsedMfa.consumedMfaChallenges === 'object') {
            for (const [k, v] of Object.entries(parsedMfa.consumedMfaChallenges)) {
              if (typeof v === 'number' && v > (Number(existingConsumedMfaChallenges[k]) || 0)) {
                existingConsumedMfaChallenges[k] = v
              }
            }
          }
          if (parsedMfa.consumedRecoveryReceipts && typeof parsedMfa.consumedRecoveryReceipts === 'object') {
            for (const [k, v] of Object.entries(parsedMfa.consumedRecoveryReceipts)) {
              if (v && typeof v === 'object' && !(k in existingConsumedRecoveryReceipts)) {
                existingConsumedRecoveryReceipts[k] = v
              }
            }
          }
          if (parsedMfa.usedPasswordResetJtis && typeof parsedMfa.usedPasswordResetJtis === 'object') {
            for (const [k, v] of Object.entries(parsedMfa.usedPasswordResetJtis)) {
              if (typeof v === 'number' && v > (Number(existingUsedPasswordResetJtis[k]) || 0)) {
                existingUsedPasswordResetJtis[k] = v
              }
            }
          }
        }
      } catch {
        throw new Error(\`Existing MFA replay store (\${mfaStatePath}) is unreadable.\`)
      }
    }

    const prevOwnerEnv = existsSync(OWNER_ENV_PATH) ? readFileSync(OWNER_ENV_PATH, 'utf8') : null
    if (
      prevOwnerEnv !== null &&
      /^#\\s*eggy-upstash-bootstrap-state:\\s*pending\\s*$/m.test(prevOwnerEnv)
    ) {
      throw new Error(
        'Cannot overwrite .env.backoffice-owner.local while an unfinished production Upstash Backoffice owner bootstrap is still pending; complete production Upstash onboarding first.'
      )
    }
    const prevStaffRaw = existsSync(STAFF_STORE_PATH) ? readFileSync(STAFF_STORE_PATH, 'utf8') : null
    const prevMfaRaw = existsSync(mfaStatePath) ? readFileSync(mfaStatePath, 'utf8') : null
    const prevWebauthnRaw = existsSync(webauthnPath) ? readFileSync(webauthnPath, 'utf8') : null

    const ownerEnvTmpPath = \`\${OWNER_ENV_PATH}.tmp.\${process.pid}.\${randomUUID().slice(0, 8)}\`
    let wroteCommitMarker = false
    let wroteStaff = false
    let wroteMfa = false
    let wroteOwnerEnv = false
    let wroteWebauthn = false

    try {
      const emailIdx = existingStaff.findIndex(
        (item) => String(item?.email || '').trim().toLowerCase() === ownerEmail
      )
      const invitedStaffUuidRe = /^bo_[0-9a-f]{8}-[0-9a-f]$/i
      const validLocalOwnerIdRe = /^bo_(?!.*__)[A-Za-z0-9-](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9-])?$/
      let existingLocalOwnerEnvId = ''
      if (prevOwnerEnv !== null) {
        for (const line of prevOwnerEnv.split(/\\r?\\n/)) {
          const t = line.trim()
          if (!t || t.startsWith('#')) continue
          const eq = t.indexOf('=')
          if (eq <= 0) continue
          const k = t.slice(0, eq).trim()
          const v = parseEnvScalarValue(t.slice(eq + 1))
          if (k === 'BACKOFFICE_OWNER_ID' && validLocalOwnerIdRe.test(v)) existingLocalOwnerEnvId = v
        }
      }
      const activeLocalIds = new Set(
        existingStaff.map((item) => String(item?.id || '').trim()).filter(Boolean)
      )
      const rawKnownLocalOwnerId = String(
        process.env.BACKOFFICE_OWNER_ID !== undefined
          ? process.env.BACKOFFICE_OWNER_ID || existingLocalOwnerEnvId || ''
          : dotEnv.BACKOFFICE_OWNER_ID || existingLocalOwnerEnvId || ''
      ).trim()
      const knownLocalOwnerId =
        validLocalOwnerIdRe.test(rawKnownLocalOwnerId) && activeLocalIds.has(rawKnownLocalOwnerId)
          ? rawKnownLocalOwnerId
          : ''
      const anyBootstrappedOwnerIdExists = Array.from(activeLocalIds).some((id) =>
        /^bo_owner_\\d+$/.test(id)
      )
      const customLocalSuperadmins =
        !knownLocalOwnerId && !anyBootstrappedOwnerIdExists
          ? existingStaff.filter(
              (item) =>
                !invitedStaffUuidRe.test(String(item?.id || '').trim()) &&
                item?.role === 'superadmin'
            )
          : []
      if (!knownLocalOwnerId && !anyBootstrappedOwnerIdExists && customLocalSuperadmins.length > 1) {
        throw new Error(
          'Ambiguous Backoffice owner identity in local staff store: multiple custom-ID superadmin accounts exist without BACKOFFICE_OWNER_ID.'
        )
      }
      const isBootstrappedOwnerSlot = (item) => {
        if (!item) return false
        const itemId = String(item?.id || '').trim()
        if (knownLocalOwnerId) return itemId === knownLocalOwnerId || /^bo_owner_\\d+$/.test(itemId)
        if (/^bo_owner_\\d+$/.test(itemId)) return true
        if (anyBootstrappedOwnerIdExists) return false
        return customLocalSuperadmins.length === 1 && customLocalSuperadmins[0] === item
      }
      const ownerSlotIdx = existingStaff.findIndex((item) => isBootstrappedOwnerSlot(item))
      const ownerIdx = emailIdx >= 0 ? emailIdx : ownerSlotIdx
      const replaceIdx = ownerIdx
      const existingOwner = !shouldReset && replaceIdx >= 0 ? existingStaff[replaceIdx] : null
      const hasOtherBootstrappedOwner = existingStaff.some(
        (item, idx) => idx !== replaceIdx && isBootstrappedOwnerSlot(item)
      )
      const isAlreadyBootstrappedOwner = isBootstrappedOwnerSlot(existingOwner)

      preserveOwnerIdentity =
        !shouldReset &&
        isAlreadyBootstrappedOwner &&
        !hasOtherBootstrappedOwner &&
        String(existingOwner?.email || '').trim().toLowerCase() === ownerEmail

      totpSecretHex =
        (preserveOwnerIdentity &&
          typeof existingOwner?.totpSecretHex === 'string' &&
          existingOwner.totpSecretHex) ||
        fallbackTotpSecretHex

      const fallbackOwnerId = (() => {
        if (!usedStaffIds.has('bo_owner_01') && !usedStaffIds.has('bo_owner_1')) return 'bo_owner_01'
        let n = 2
        while (
          usedStaffIds.has(\`bo_owner_\${String(n).padStart(2, '0')}\`) ||
          usedStaffIds.has(\`bo_owner_\${n}\`)
        ) {
          n += 1
        }
        return \`bo_owner_\${String(n).padStart(2, '0')}\`
      })()

      const replacedOwnerId =
        !preserveOwnerIdentity && replaceIdx >= 0 && existingStaff[replaceIdx]?.id
          ? String(existingStaff[replaceIdx].id).trim()
          : ''
      const priorOwnerIds = !preserveOwnerIdentity
        ? existingStaff
            .filter(
              (item, idx) =>
                idx !== replaceIdx &&
                (isBootstrappedOwnerSlot(item) ||
                  String(item?.email || '').trim().toLowerCase() === ownerEmail)
            )
            .map((item) => String(item?.id || '').trim())
            .filter(Boolean)
        : []
      record = {
        id: (preserveOwnerIdentity && existingOwner?.id) || fallbackOwnerId,
        name: (preserveOwnerIdentity && existingOwner?.name) || 'Project Owner',
        username: (preserveOwnerIdentity && existingOwner?.username) || 'owner',
        email: ownerEmail,
        role: 'superadmin',
        passwordHash,
        mustChangePassword: true,
        totpEnabled: preserveOwnerIdentity && Boolean(existingOwner?.totpEnabled),
        totpIssuer: TOTP_ISSUER,
        totpSecretHex,
        recoveryCodeHashes:
          preserveOwnerIdentity && Array.isArray(existingOwner?.recoveryCodeHashes)
            ? existingOwner.recoveryCodeHashes
            : [],
        passkeys:
          preserveOwnerIdentity && Array.isArray(existingOwner?.passkeys)
            ? existingOwner.passkeys
            : [],
        phoneE164: (preserveOwnerIdentity && existingOwner?.phoneE164) || '',
        verifiedPhoneChannels:
          preserveOwnerIdentity && Array.isArray(existingOwner?.verifiedPhoneChannels)
            ? existingOwner.verifiedPhoneChannels
            : [],
        createdAt: (preserveOwnerIdentity && existingOwner?.createdAt) || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }

      const retiredOwnerIds = Array.from(
        new Set([...(replacedOwnerId ? [replacedOwnerId] : []), ...priorOwnerIds].filter((id) => id !== record.id))
      )
      const nowCutoff = Date.now()
      if (!preserveOwnerIdentity && retiredOwnerIds.length > 0) {
        for (const retiredId of retiredOwnerIds) {
          existingRevokedStaffBefore = {
            ...existingRevokedStaffBefore,
            [retiredId]: Math.max(Number(existingRevokedStaffBefore[retiredId]) || 0, nowCutoff),
          }
        }
      }

      const envPayload = [
        '# Generated by Eggy Backoffice Owner Bootstrap (chmod 0600, gitignored)',
        '# Delete this file after completing the 4-step Backoffice security onboarding.',
        \`# eggy-owner-bootstrap-scope: \${isProduction ? 'production' : 'local'}\`,
        \`BACKOFFICE_URL=\${backofficeUrl}\`,
        \`BACKOFFICE_OWNER_EMAIL=\${ownerEmail}\`,
        \`BACKOFFICE_OWNER_ID=\${record.id}\`,
        \`BACKOFFICE_OWNER_TEMP_PASSWORD=\${tempPassword}\`,
        \`BACKOFFICE_OWNER_PASSWORD_HASH=\${passwordHash}\`,
        \`BACKOFFICE_OWNER_TOTP_SECRET_HEX=\${totpSecretHex}\`,
        \`BACKOFFICE_TOTP_ISSUER=\${serializeEnvScalarValue(TOTP_ISSUER)}\`,
        \`BACKOFFICE_VPN_HEADER_SECRET=\${serializeEnvScalarValue(vpnSecret)}\`,
        '',
      ].join('\\n')

      const retiredSet = new Set(retiredOwnerIds)
      const nextStaff = [...existingStaff]
      if (replaceIdx >= 0) nextStaff[replaceIdx] = record
      else nextStaff.unshift(record)
      const filteredNextStaff = nextStaff.filter((item) => !retiredSet.has(String(item?.id || '')))
      const nextRemoved = existingRemovedStaffIds.filter((id) => id !== record.id)
      for (const retiredId of retiredOwnerIds) {
        if (!nextRemoved.includes(retiredId)) {
          nextRemoved.push(retiredId)
        }
      }
      const nextReceipts = {}
      for (const [chalId, rec] of Object.entries(existingConsumedRecoveryReceipts)) {
        if (!rec || typeof rec !== 'object') continue
        if (retiredSet.has(String(rec.staffId || ''))) continue
        if (!preserveOwnerIdentity && rec.staffId === record.id) continue
        nextReceipts[chalId] = rec
      }
      const finalSnapshot = {
        staff: filteredNextStaff,
        removedStaffIds: nextRemoved,
        revokedStaffBefore: existingRevokedStaffBefore,
        revokedSessionIds: existingRevokedSessionIds,
        consumedMfaChallenges: existingConsumedMfaChallenges,
        consumedRecoveryReceipts: nextReceipts,
        usedPasswordResetJtis: existingUsedPasswordResetJtis,
      }
      const finalMfaState = {
        consumedMfaChallenges: existingConsumedMfaChallenges,
        consumedRecoveryReceipts: nextReceipts,
        usedPasswordResetJtis: existingUsedPasswordResetJtis,
      }

      const staffJsonPayload = \`\${JSON.stringify(finalSnapshot, null, 2)}\\n\`
      const mfaJsonPayload = \`\${JSON.stringify(finalMfaState, null, 2)}\\n\`
      let nextWebauthnPayload = null
      if (!preserveOwnerIdentity && existsSync(webauthnPath)) {
        const parsedWa = JSON.parse(readFileSync(webauthnPath, 'utf8'))
        if (!parsedWa || typeof parsedWa !== 'object' || Array.isArray(parsedWa)) {
          throw new Error(\`Invalid WebAuthn sidecar format in \${webauthnPath}\`)
        }
        let changed = false
        if (record.id in parsedWa) {
          delete parsedWa[record.id]
          changed = true
        }
        for (const retiredId of retiredOwnerIds) {
          if (retiredId in parsedWa) {
            delete parsedWa[retiredId]
            changed = true
          }
        }
        if (changed) {
          nextWebauthnPayload = \`\${JSON.stringify(parsedWa, null, 2)}\\n\`
          writeFileSync(webauthnTmpPath, nextWebauthnPayload, { mode: 0o600 })
          chmodSync(webauthnTmpPath, 0o600)
          preparedWebauthnTmp = true
        }
      }
      writeFileSync(staffTmpPath, staffJsonPayload, { mode: 0o600 })
      chmodSync(staffTmpPath, 0o600)
      writeFileSync(mfaTmpPath, mfaJsonPayload, { mode: 0o600 })
      chmodSync(mfaTmpPath, 0o600)
      writeFileSync(ownerEnvTmpPath, envPayload, { mode: 0o600 })
      chmodSync(ownerEnvTmpPath, 0o600)

      assertLocksHeld()
      writeAtomic0600(
        commitMarkerPath,
        \`\${JSON.stringify(
          {
            staffRaw: staffJsonPayload,
            mfaRaw: mfaJsonPayload,
            ownerEnvRaw: envPayload,
            webauthnRaw: nextWebauthnPayload,
            prunedStaffIds: !preserveOwnerIdentity ? Array.from(new Set([record.id, ...retiredOwnerIds])) : [],
            prevStaffRaw,
            prevMfaRaw,
            prevOwnerEnvRaw: prevOwnerEnv,
            prevWebauthnRaw,
          },
          null,
          2
        )}\\n\`
      )
      wroteCommitMarker = true

      assertLocksHeld()
      renameSync(staffTmpPath, STAFF_STORE_PATH)
      wroteStaff = true
      chmodSync(STAFF_STORE_PATH, 0o600)

      assertLocksHeld()
      renameSync(mfaTmpPath, mfaStatePath)
      wroteMfa = true
      chmodSync(mfaStatePath, 0o600)

      if (preparedWebauthnTmp) {
        assertLocksHeld()
        renameSync(webauthnTmpPath, webauthnPath)
        preparedWebauthnTmp = false
        wroteWebauthn = true
        chmodSync(webauthnPath, 0o600)
      }

      assertLocksHeld()
      renameSync(ownerEnvTmpPath, OWNER_ENV_PATH)
      wroteOwnerEnv = true
      chmodSync(OWNER_ENV_PATH, 0o600)

      assertLocksHeld()
      if (existsSync(commitMarkerPath)) unlinkSync(commitMarkerPath)
      wroteCommitMarker = false
    } catch (commitErr) {
      let canRollbackSafely = false
      try {
        assertLocksHeld()
        canRollbackSafely = true
      } catch {}
      if (canRollbackSafely) {
        let rollbackComplete = true
        if (wroteOwnerEnv) {
          try { assertLocksHeld(); restoreAtomic0600(OWNER_ENV_PATH, prevOwnerEnv) } catch { rollbackComplete = false }
        }
        if (wroteWebauthn) {
          try { assertLocksHeld(); restoreAtomic0600(webauthnPath, prevWebauthnRaw) } catch { rollbackComplete = false }
        }
        if (wroteMfa) {
          try { assertLocksHeld(); restoreAtomic0600(mfaStatePath, prevMfaRaw) } catch { rollbackComplete = false }
        }
        if (wroteStaff) {
          try { assertLocksHeld(); restoreAtomic0600(STAFF_STORE_PATH, prevStaffRaw) } catch { rollbackComplete = false }
        }
        if (rollbackComplete && wroteCommitMarker) {
          try {
            assertLocksHeld()
            if (existsSync(commitMarkerPath)) unlinkSync(commitMarkerPath)
          } catch {}
        }
      }
      throw commitErr
    } finally {
      try { if (existsSync(ownerEnvTmpPath)) unlinkSync(ownerEnvTmpPath) } catch {}
    }
  } finally {
    try { if (existsSync(staffTmpPath)) unlinkSync(staffTmpPath) } catch {}
    try { if (existsSync(mfaTmpPath)) unlinkSync(mfaTmpPath) } catch {}
    try { if (preparedWebauthnTmp && existsSync(webauthnTmpPath)) unlinkSync(webauthnTmpPath) } catch {}
    try { if (localOwnerEnvLock) localOwnerEnvLock.release() } catch {}
    try { if (webauthnLock) webauthnLock.release() } catch {}
    try { staffLock.release() } catch {}
  }
  }

  let emailSent = false
  const escapeHtml = (raw) =>
    String(raw ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')

  const buildOwnerEmailHtml = () => {
    const cleanBackofficeUrl = backofficeUrl.replace(/\\/+$/, '')
    const loginUrl = \`\${cleanBackofficeUrl}/login\`
    const setupLoginUrl = buildOwnerSetupFragmentUrl(cleanBackofficeUrl, ownerEmail, tempPassword)
    const safeLoginUrl = escapeHtml(loginUrl)
    const safeSetupLoginUrl = escapeHtml(setupLoginUrl)
    const safeEmail = escapeHtml(ownerEmail)
    const safePassword = escapeHtml(tempPassword)
    const safeIssuer = escapeHtml(TOTP_ISSUER)
    const year = new Date().getUTCFullYear()
    const steps = [
      ['1', 'Change Your Temporary Password', 'Replace the Eggy-generated initial password immediately after your first sign-in.'],
      ['2', 'Configure 3-Channel Phone OTP', 'Verify SMS, WhatsApp, and Telegram for multi-channel security & recovery alerts.'],
      ['3', 'Enable Backoffice 2FA / MFA', \`Scan the <strong>&ldquo;\${safeIssuer}&rdquo;</strong> Authenticator QR code (100% isolated from end-user Dashboard 2FA) and save all 10 backup recovery codes.\`],
      ['4', 'Register a Passkey (Primary Default Login)', 'Add Touch ID, Face ID, Windows Hello, or a hardware security key for 1-tap primary sign-in.'],
    ]
    const stepsHtml = steps
      .map(
        ([num, title, desc], idx) =>
          \`<tr><td style="vertical-align:top;width:36px;padding:\${idx === 0 ? '0' : '12px'} 12px 0 0;"><div style="width:26px;height:26px;border-radius:9999px;background-color:#fdf2f7;border:1px solid #f5bfd4;color:#da1b61;font-size:12px;font-weight:700;line-height:26px;text-align:center;">\${num}</div></td><td style="vertical-align:top;padding:\${idx === 0 ? '0' : '12px'} 0 0 0;"><p style="margin:0 0 2px;font-size:13px;font-weight:600;color:#171717;line-height:1.4;">\${title}</p><p style="margin:0;font-size:12px;color:#525252;line-height:1.55;">\${desc}</p></td></tr>\`
      )
      .join('')
    return \`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>\${safeIssuer} — First-Time Owner Access</title>
  </head>
  <body style="margin:0;padding:0;background-color:#fafafa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#171717;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#fafafa;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e5e5e5;border-radius:16px;overflow:hidden;">
            <tr><td style="height:4px;background-color:#da1b61;font-size:0;line-height:0;">&nbsp;</td></tr>
            <tr>
              <td style="padding:28px 28px 24px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 22px;border-bottom:1px solid #f0f0f0;padding-bottom:16px;">
                  <tr>
                    <td style="vertical-align:middle;">
                      <p style="margin:0;font-size:18px;font-weight:700;color:#171717;line-height:1.2;">\${safeIssuer}</p>
                      <p style="margin:4px 0 0;font-size:11px;font-weight:600;letter-spacing:0.02em;color:#da1b61;line-height:1.2;">First-Time Owner Access &middot; Isolated Staff Auth</p>
                    </td>
                    <td align="right" style="vertical-align:middle;padding-left:12px;">
                      <span style="display:inline-block;padding:4px 10px;border-radius:9999px;background-color:#fdf2f7;border:1px solid #f5bfd4;color:#b81452;font-size:11px;font-weight:700;white-space:nowrap;">Action Required</span>
                    </td>
                  </tr>
                </table>
                <h1 style="margin:0 0 10px;font-size:21px;font-weight:700;line-height:1.3;color:#171717;">Welcome to your isolated Backoffice</h1>
                <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#525252;">Your fresh <strong>Superadmin Owner</strong> account is ready. Backoffice sessions, Passkeys, and 2FA/MFA are <strong>100% isolated</strong> from end-user Dashboard accounts even when using the same email.</p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 20px;background-color:#fafafa;border:1px solid #e5e5e5;border-radius:12px;">
                  <tr>
                    <td style="padding:18px 20px;">
                      <p style="margin:0 0 12px;font-size:12px;font-weight:700;color:#737373;">First-Time Owner Credentials</p>
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                        <tr><td style="padding:5px 0;font-size:12px;color:#737373;width:130px;">Login URL</td><td style="padding:5px 0;font-size:13px;font-weight:600;word-break:break-all;"><a href="\${safeLoginUrl}" style="color:#da1b61;text-decoration:none;">\${safeLoginUrl}</a></td></tr>
                        <tr><td style="padding:5px 0;font-size:12px;color:#737373;width:130px;">Owner Email</td><td style="padding:5px 0;font-size:13px;font-weight:600;color:#171717;word-break:break-all;">\${safeEmail}</td></tr>
                        <tr><td style="padding:5px 0;font-size:12px;color:#737373;width:130px;">Username</td><td style="padding:5px 0;font-size:13px;font-weight:600;color:#171717;">owner</td></tr>
                      </table>
                      <div style="margin:14px 0 0;padding:12px 14px;background-color:#fff5f8;border:1px solid #f5bfd4;border-radius:10px;">
                        <p style="margin:0 0 4px;font-size:12px;font-weight:600;color:#b81452;">Temporary Generated Password (Single-Session Setup)</p>
                        <code style="display:block;margin:6px 0 0;padding:10px 12px;background-color:#ffffff;border:1px dashed #f5bfd4;border-radius:8px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:16px;font-weight:700;letter-spacing:0.04em;color:#171717;word-break:break-all;-webkit-user-select:all;user-select:all;cursor:pointer;">\${safePassword}</code>
                        <p style="margin:8px 0 10px;font-size:11px;line-height:1.45;color:#737373;">Click password once to select all (&#8984;C / Ctrl+C), or open pre-filled login with 1-click Copy:</p>
                        <a href="\${safeSetupLoginUrl}" style="display:inline-block;padding:8px 14px;background-color:#ffffff;border:1px solid #da1b61;color:#da1b61;text-decoration:none;font-size:12px;font-weight:700;border-radius:9999px;">Copy Password &amp; Auto-Fill Login &rarr;</a>
                      </div>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 22px;"><a href="\${safeSetupLoginUrl}" style="display:inline-block;padding:12px 24px;background-color:#da1b61;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;border-radius:9999px;">Sign in to Backoffice &rarr;</a></p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 22px;background-color:#fffbeb;border:1px solid #fde68a;border-radius:12px;">
                  <tr>
                    <td style="padding:14px 16px;">
                      <p style="margin:0 0 4px;font-size:12px;font-weight:700;color:#92400e;">Zero-Trust VPN Gate Active</p>
                      <p style="margin:0;font-size:12px;line-height:1.55;color:#78350f;">Connect your <strong>Tailscale</strong> (recommended) or <strong>WireGuard</strong> VPN tunnel before opening Backoffice. Public non-VPN requests fail closed with <strong>HTTP 403</strong>.</p>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 12px;font-size:12px;font-weight:700;color:#404040;">Recommended 4-Step Security Setup</p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">\${stepsHtml}</table>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:20px 0 0;border-top:1px solid #f0f0f0;padding-top:16px;">
                  <tr><td style="font-size:11px;line-height:1.6;color:#737373;">Security tip: Delete local <code style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background-color:#f5f5f5;padding:1px 5px;border-radius:4px;">.env.backoffice-owner.local</code> after completing all 4 steps.<br />&copy; \${year} \${safeIssuer} &middot; Isolated Zero-Trust Security Notification</td></tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>\`
  }

  if (shouldSendWelcomeEmail && resendKey && resendFrom && ownerEmail.includes('@') && !ownerEmail.endsWith('.example')) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: \`Bearer \${resendKey}\`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: resendFrom,
        to: [ownerEmail],
        subject: \`[Action Required] \${TOTP_ISSUER} — First-Time Owner Access & 4-Step Security Setup\`,
        headers: {
          Importance: 'high',
          Priority: 'urgent',
          'X-Priority': '1 (Highest)',
          'X-MSMail-Priority': 'High',
          'X-Entity-Ref-ID': randomUUID(),
        },
        tags: [
          { name: 'category', value: 'backoffice_owner_bootstrap' },
          { name: 'importance', value: 'high' },
        ],
        html: buildOwnerEmailHtml(),
        text: [
          \`\${TOTP_ISSUER} — First-Time Owner Access (Isolated Staff Auth)\`,
          '================================================================',
          '',
          \`Your isolated \${TOTP_ISSUER} superadmin account has been provisioned.\`,
          'Backoffice auth, Passkeys, and 2FA/MFA are 100% isolated from end-user Dashboard accounts.',
          '',
          \`• Login URL (VPN Required) : \${backofficeUrl.replace(/\\/+$/, '')}/login\`,
          \`• 1-Click Auto-Fill Login  : \${buildOwnerSetupFragmentUrl(backofficeUrl, ownerEmail, tempPassword)}\`,
          \`• Owner Email              : \${ownerEmail}\`,
          '• Username                 : owner',
          \`• Temporary Password       : \${tempPassword}\`,
          '  (Tip: Double-click the 24-character password to select all without dragging.)',
          '',
          'ZERO-TRUST VPN REQUIREMENT',
          'Connect Tailscale (recommended) or WireGuard before opening Backoffice (public requests return HTTP 403).',
          '',
          'RECOMMENDED 4-STEP SECURITY ONBOARDING (IN ORDER)',
          '1. Change your Eggy-generated temporary password.',
          '2. Configure 3-channel Phone OTP (SMS + WhatsApp + Telegram).',
          \`3. Enable 2FA / MFA Authenticator App (QR issuer: "\${TOTP_ISSUER}", isolated from end-user Dashboard 2FA) & save 10 backup recovery codes.\`,
          '4. Register a Passkey (WebAuthn / FIDO2) for future 1-tap primary default login.',
        ].join('\\n'),
      }),
    })
    emailSent = res.ok
  }

  if (upstashProductionMode && shouldFinalizePendingAfterEmail && emailSent) {
    const finOwnerLock = acquireExclusiveLockSync(\`\${OWNER_ENV_PATH}.lock\`)
    try {
      finOwnerLock.assertHeld()
      const curFinRaw = existsSync(OWNER_ENV_PATH) ? readFileSync(OWNER_ENV_PATH, 'utf8') : null
      if (
        curFinRaw !== null &&
        /^#\\s*eggy-upstash-bootstrap-state:\\s*pending\\s*$/m.test(curFinRaw) &&
        (/^#\\s*eggy-upstash-bootstrap-target:\\s*([a-f0-9]{16,64})\\s*$/m.exec(curFinRaw)?.[1] || '') ===
          upstashTargetId &&
        curFinRaw.includes(\`BACKOFFICE_OWNER_PASSWORD_HASH=\${passwordHash}\`)
      ) {
        writeAtomic0600(OWNER_ENV_PATH, buildUpstashOwnerEnvPayload(false))
      }
    } finally {
      try { finOwnerLock.release() } catch {}
    }
  }

  console.log(
    JSON.stringify({
      ok: true,
      mode: upstashProductionMode ? 'production-upstash' : isProduction ? 'production' : 'local',
      totpIssuer: TOTP_ISSUER,
      isolatedStore: upstashProductionMode ? 'upstash-redis' : '.eggy-backoffice-staff.json (chmod 0600)',
      credentialsFile: '.env.backoffice-owner.local (chmod 0600, gitignored)',
      mustChangePassword: !reusedExistingUpstashOwner,
      ...(reusedExistingUpstashOwner ? { reusedExistingUpstashOwner: true } : {}),
      emailDelivered: emailSent,
    })
  )
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})
`
}

export function buildBackofficeProvisionScriptMjs(params: {
  brandName: string
  repoName: string
  backofficeOrigin?: string
}): string {
  const brandName = params.brandName.trim() || 'Starter App'
  const repoName = params.repoName.trim() || 'starter-app'
  const defaultOrigin = params.backofficeOrigin?.trim() || 'http://localhost:3005'
  return `#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

function resolveWorkspaceRoot(startDir) {
  const norm = resolve(startDir)
  if (basename(norm) === 'backoffice' && basename(dirname(norm)) === 'apps') {
    return resolve(norm, '..', '..')
  }
  return norm
}

const ROOT = resolveWorkspaceRoot(process.cwd())
const ENV_PATH = join(ROOT, '.env')
const OWNER_ENV_PATH = join(ROOT, '.env.backoffice-owner.local')
const BOOTSTRAP_SCRIPT = join(ROOT, 'scripts', 'bootstrap-backoffice-owner.mjs')
const DEFAULT_ORIGIN = ${JSON.stringify(defaultOrigin)}
const DEFAULT_PROJECT = ${JSON.stringify(`${repoName}-backoffice`)}
const BRAND_NAME = ${JSON.stringify(brandName)}
const TAILSCALE_CLIENT_ID_RE = /^tskey-client-([A-Za-z0-9]+)-/
const TAILSCALE_TAILNET_RE = /^(?:-|[A-Za-z0-9._@-]{1,128})$/

const PLAIN_KEYS = new Set([
  'NEXT_PUBLIC_BACKOFFICE_URL',
  'BACKOFFICE_SUPERADMIN_EMAILS',
  'BACKOFFICE_OWNER_EMAIL',
  'BACKOFFICE_OWNER_ID',
  'BACKOFFICE_REQUIRE_VPN',
  'BACKOFFICE_VPN_ALLOWED_CIDRS',
  'BACKOFFICE_VPN_HEADER_NAME',
  'BACKOFFICE_TAILSCALE_TAILNET',
  'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID',
  'BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS',
  'BACKOFFICE_TAILSCALE_ALLOWED_USERS',
  'BACKOFFICE_TAILSCALE_ALLOWED_TAGS',
  'BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN',
  'BACKOFFICE_TAILSCALE_STRICT_EXACT_IP',
])

function unescapeDoubleQuotedScalar(inner) {
  let out = ''
  for (let i = 0; i < inner.length; i += 1) {
    if (inner[i] === '\\\\' && i + 1 < inner.length) {
      const nxt = inner[i + 1]
      if (nxt === '"' || nxt === '\\\\' || nxt === '$') {
        out += nxt
        i += 1
        continue
      }
      if (nxt === 'n') {
        out += '\\n'
        i += 1
        continue
      }
      if (nxt === 'r') {
        out += '\\r'
        i += 1
        continue
      }
    }
    out += inner[i]
  }
  return out
}

function parseEnvScalarValue(raw) {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  const quote = trimmed[0]
  if (quote === '"' || quote === "'") {
    let end = -1
    for (let i = 1; i < trimmed.length; i += 1) {
      if (quote === '"' && trimmed[i] === '\\\\') {
        i += 1
        continue
      }
      if (trimmed[i] === quote) {
        end = i
        break
      }
    }
    if (end > 0) {
      const rest = trimmed.slice(end + 1).trim()
      if (!rest || rest.startsWith('#')) {
        const inner = trimmed.slice(1, end)
        return quote === '"' ? unescapeDoubleQuotedScalar(inner) : inner
      }
    }
    return trimmed.replace(/^['"]|['"]$/g, '').trim()
  }
  const hashIdx = trimmed.indexOf('#')
  const unquoted = hashIdx >= 0 ? trimmed.slice(0, hashIdx).trim() : trimmed
  return unquoted.replace(/\\\\\\$/g, () => '$')
}

function readEnvFile(path) {
  const map = new Map()
  if (!existsSync(path)) return map
  for (const line of readFileSync(path, 'utf8').split(/\\r?\\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const rawKey = trimmed.slice(0, eq).trim().replace(/^export\\s+/, '')
    const rawScalar = trimmed.slice(eq + 1)
    if (rawKey === 'BACKOFFICE_STAFF_STORE_PATH') {
      const ts = rawScalar.trim()
      if (ts.startsWith('\`')) {
        throw new Error(
          'BACKOFFICE_STAFF_STORE_PATH in .env* must not use backtick quotes; configure a plain, single-quoted, or double-quoted literal path.'
        )
      }
      if (ts.startsWith('"')) {
        let end = -1
        for (let i = 1; i < ts.length; i += 1) {
          if (ts[i] === '\\\\') { i += 1; continue }
          if (ts[i] === '"') { end = i; break }
        }
        if (end > 0) {
          const rest = ts.slice(end + 1).trim()
          if (!rest || rest.startsWith('#')) {
            const inner = ts.slice(1, end)
            let out = ''
            for (let i = 0; i < inner.length; i += 1) {
              if (inner[i] === '$') {
                throw new Error(
                  "BACKOFFICE_STAFF_STORE_PATH in .env* must not contain unescaped '$' variable expansion; configure a literal path or escape '\\\\$'."
                )
              }
              if (inner[i] === '\\\\' && i + 1 < inner.length) {
                const nxt = inner[i + 1]
                if (nxt === '$') { out += '$'; i += 1; continue }
                if (nxt === 'n' || nxt === 'r') {
                  throw new Error('BACKOFFICE_STAFF_STORE_PATH must not contain newline or carriage-return characters.')
                }
                out += '\\\\' + nxt
                i += 1
                continue
              }
              out += inner[i]
            }
            map.set(rawKey, out.trim())
            continue
          }
        }
      }
    }
    const parsedVal = parseEnvScalarValue(rawScalar)
    map.set(rawKey, parsedVal)
  }
  return map
}

function serializeEnvScalarValue(val) {
  const str = String(val)
  if (/[#"'\\r\\n]|^\\s|\\s$/.test(str)) {
    const escaped = str
      .replace(/\\\\/g, '\\\\\\\\')
      .replace(/"/g, '\\\\"')
      .replace(/\\$/g, '\\\\$')
      .replace(/\\n/g, '\\\\n')
      .replace(/\\r/g, '\\\\r')
    return \`"\${escaped}"\`
  }
  return str.replace(/\\$/g, () => '\\\\$')
}

function digestMirroredValue(val) {
  return createHash('sha256').update(String(val), 'utf8').digest('hex').slice(0, 16)
}

function readMirroredRootDigests(path) {
  const digests = new Map()
  if (!existsSync(path)) return digests
  for (const line of readFileSync(path, 'utf8').split(/\\r?\\n/)) {
    const m = /^#\\s*eggy-mirrored-root-digests:\\s*(.+)$/.exec(line.trim())
    if (!m) continue
    for (const part of m[1].split(',')) {
      const eq = part.indexOf('=')
      if (eq <= 0) continue
      const k = part.slice(0, eq).trim()
      const d = part.slice(eq + 1).trim()
      if (k && d) digests.set(k, d)
    }
  }
  return digests
}

function stripUneditedMirroredKeys(path, map) {
  const digests = readMirroredRootDigests(path)
  if (digests.size === 0) return digests
  for (const [k, recordedDigest] of digests.entries()) {
    if (map.has(k) && digestMirroredValue(map.get(k)) === recordedDigest) {
      map.delete(k)
    }
  }
  return digests
}

function upsertMirroredBoEnvFile(path, updates, preservedDigests, explicitOverrideKeys) {
  const filteredEntries = Object.entries(updates).filter(([, v]) => Boolean(v))
  const nextDigests = new Map()
  for (const [k, v] of filteredEntries) {
    if (explicitOverrideKeys && explicitOverrideKeys.has(k)) continue
    nextDigests.set(k, digestMirroredValue(v))
  }
  const rawLines = existsSync(path)
    ? readFileSync(path, 'utf8')
        .split(/\\r?\\n/)
        .filter((ln) => !/^#\\s*eggy-mirrored-root-digests:/.test(ln.trim()))
    : []
  const remaining = new Map(filteredEntries)
  const bodyLines = []
  for (const line of rawLines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) {
      bodyLines.push(line)
      continue
    }
    const eq = trimmed.indexOf('=')
    if (eq <= 0) {
      bodyLines.push(line)
      continue
    }
    const key = trimmed.slice(0, eq).trim()
    if (remaining.has(key)) {
      const val = remaining.get(key)
      remaining.delete(key)
      bodyLines.push(\`\${key}=\${serializeEnvScalarValue(val)}\`)
      continue
    }
    if (preservedDigests && preservedDigests.has(key)) {
      const curVal = parseEnvScalarValue(trimmed.slice(eq + 1))
      if (digestMirroredValue(curVal) === preservedDigests.get(key)) {
        continue
      }
    }
    bodyLines.push(line)
  }
  for (const [key, val] of remaining.entries()) {
    bodyLines.push(\`\${key}=\${serializeEnvScalarValue(val)}\`)
  }
  const digestHeader =
    nextDigests.size > 0
      ? [
          \`# eggy-mirrored-root-digests: \${Array.from(nextDigests.entries())
            .map(([k, d]) => \`\${k}=\${d}\`)
            .join(',')}\`,
        ]
      : []
  const normalized = [...digestHeader, ...bodyLines].join('\\n').replace(/\\n+$/, '') + '\\n'
  writeFileSync(path, normalized, { mode: 0o600 })
  chmodSync(path, 0o600)
}

function upsertEnvFile(path, updates) {
  const lines = existsSync(path) ? readFileSync(path, 'utf8').split(/\\r?\\n/) : []
  const remaining = new Map(Object.entries(updates).filter(([, v]) => Boolean(v)))
  const next = lines.map((line) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) return line
    const eq = trimmed.indexOf('=')
    if (eq <= 0) return line
    const key = trimmed.slice(0, eq).trim()
    if (!remaining.has(key)) return line
    const val = remaining.get(key)
    remaining.delete(key)
    return \`\${key}=\${serializeEnvScalarValue(val)}\`
  })
  for (const [key, val] of remaining.entries()) {
    next.push(\`\${key}=\${serializeEnvScalarValue(val)}\`)
  }
  const normalized = next.join('\\n').replace(/\\n+$/, '') + '\\n'
  writeFileSync(path, normalized, { mode: 0o600 })
  chmodSync(path, 0o600)
}

function reconcileEnvOverrideInExistingFile(
  path,
  canonicalKey,
  legacyKey,
  explicitOverrideValue,
  mirroredDigests
) {
  if (!existsSync(path)) return
  const rawLines = readFileSync(path, 'utf8').split(/\\r?\\n/)
  let fileCanonicalVal = ''
  let fileLegacyVal = ''
  let canonicalCount = 0
  let legacyCount = 0
  for (const line of rawLines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const rawKey = trimmed.slice(0, eq).trim().replace(/^export\\s+/, '')
    if (rawKey === canonicalKey) {
      canonicalCount += 1
      fileCanonicalVal = parseEnvScalarValue(trimmed.slice(eq + 1))
    } else if (rawKey === legacyKey) {
      legacyCount += 1
      fileLegacyVal = parseEnvScalarValue(trimmed.slice(eq + 1))
    }
  }
  const hasExplicit = explicitOverrideValue === '0' || explicitOverrideValue === '1'
  const effectiveVal = hasExplicit
    ? explicitOverrideValue
    : fileCanonicalVal || fileLegacyVal
  if (!effectiveVal) return
  if (!hasExplicit && legacyCount === 0 && canonicalCount <= 1) return

  const liveDigests = readMirroredRootDigests(path)
  const effectiveDigests =
    liveDigests.size > 0 ? liveDigests : mirroredDigests instanceof Map ? mirroredDigests : null
  const hadMirroredDigest =
    effectiveDigests instanceof Map &&
    (effectiveDigests.has(canonicalKey) || effectiveDigests.has(legacyKey))
  if (hadMirroredDigest) {
    effectiveDigests.delete(legacyKey)
    effectiveDigests.set(canonicalKey, digestMirroredValue(effectiveVal))
  }

  let touched = false
  let wroteCanonical = false
  let updatedDigestHeader = false
  const nextLines = []
  for (const line of rawLines) {
    const trimmed = line.trim()
    if (hadMirroredDigest && /^#\\s*eggy-mirrored-root-digests:\\s*/.test(trimmed)) {
      updatedDigestHeader = true
      touched = true
      if (effectiveDigests.size > 0) {
        nextLines.push(
          \`# eggy-mirrored-root-digests: \${Array.from(effectiveDigests.entries())
            .map(([k, d]) => \`\${k}=\${d}\`)
            .join(',')}\`
        )
      }
      continue
    }
    if (!trimmed || trimmed.startsWith('#')) {
      nextLines.push(line)
      continue
    }
    const eq = trimmed.indexOf('=')
    if (eq <= 0) {
      nextLines.push(line)
      continue
    }
    const rawKey = trimmed.slice(0, eq).trim().replace(/^export\\s+/, '')
    if (rawKey === canonicalKey) {
      touched = true
      if (!wroteCanonical) {
        nextLines.push(\`\${canonicalKey}=\${serializeEnvScalarValue(effectiveVal)}\`)
        wroteCanonical = true
      }
      continue
    }
    if (rawKey === legacyKey) {
      touched = true
      continue
    }
    nextLines.push(line)
  }
  if (!touched) return
  if (!wroteCanonical) {
    nextLines.push(\`\${canonicalKey}=\${serializeEnvScalarValue(effectiveVal)}\`)
  }
  if (hadMirroredDigest && !updatedDigestHeader && mirroredDigests.size > 0) {
    nextLines.unshift(
      \`# eggy-mirrored-root-digests: \${Array.from(mirroredDigests.entries())
        .map(([k, d]) => \`\${k}=\${d}\`)
        .join(',')}\`
    )
  }
  const normalized = nextLines.join('\\n').replace(/\\n+$/, '') + '\\n'
  writeFileSync(path, normalized, { mode: 0o600 })
  chmodSync(path, 0o600)
}

function discoverGitEmail() {
  try {
    return execFileSync('git', ['config', 'user.email'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim().toLowerCase()
  } catch {
    return ''
  }
}

async function verifyTailscale({ tailnet, clientId, clientSecret, apiKey }) {
  if (!TAILSCALE_TAILNET_RE.test(tailnet)) {
    throw new Error('Invalid Tailscale tailnet identifier.')
  }
  let bearer = apiKey
  let authMode = 'api-key'
  if (clientSecret && clientId) {
    authMode = 'oauth'
    const tokenRes = await fetch('https://api.tailscale.com/api/v2/oauth/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'client_credentials',
        scope: 'devices:core:read',
      }).toString(),
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    })
    if (!tokenRes.ok) {
      throw new Error(\`Tailscale OAuth verification failed (HTTP \${tokenRes.status}). Check devices:core:read scope.\`)
    }
    const tokenData = await tokenRes.json().catch(() => null)
    bearer = typeof tokenData?.access_token === 'string' ? tokenData.access_token.trim() : ''
    if (!bearer) throw new Error('Tailscale OAuth endpoint did not return an access_token.')
  }
  if (!bearer) return null

  const devRes = await fetch(
    \`https://api.tailscale.com/api/v2/tailnet/\${encodeURIComponent(tailnet)}/devices?fields=all\`,
    {
      method: 'GET',
      headers: { Authorization: \`Bearer \${bearer}\`, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    }
  )
  if (!devRes.ok) {
    throw new Error(\`Tailscale devices API returned HTTP \${devRes.status}. Verify devices:core:read permission.\`)
  }
  const payload = await devRes.json().catch(() => null)
  const devices = Array.isArray(payload?.devices) ? payload.devices : []
  const connectedOs = new Set()
  let connected = 0
  for (const dev of devices) {
    if (dev?.connectedToControl === true && dev?.authorized !== false) {
      connected += 1
      if (typeof dev.os === 'string' && dev.os.trim()) connectedOs.add(dev.os.trim().toLowerCase())
    }
  }
  return {
    authMode,
    tailnet,
    totalDevices: devices.length,
    connectedDevices: connected,
    connectedOsFamilies: [...connectedOs].sort(),
  }
}

async function upsertVercelSensitiveEnv({ token, projectRef, teamId, key, value, targets }) {
  const isPlain = PLAIN_KEYS.has(key) || key.startsWith('NEXT_PUBLIC_')
  const envType = isPlain ? 'plain' : 'sensitive'
  const teamQs = teamId ? \`&teamId=\${encodeURIComponent(teamId)}\` : ''
  const headers = {
    Authorization: \`Bearer \${token}\`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  const targetGroups =
    Array.isArray(targets) && targets.length > 0
      ? [targets]
      : envType === 'sensitive'
        ? [['production'], ['preview', 'development']]
        : [['production', 'preview', 'development']]

  const validateVercelUpsertResponse = async (res, wantedTargets) => {
    if (!res) return { ok: false, status: 0, createdIds: [] }
    if (!res.ok) return { ok: false, status: res.status, createdIds: [] }
    const bodyJson = await res.json().catch(() => null)
    if (!bodyJson || typeof bodyJson !== 'object') {
      return { ok: false, status: 502, createdIds: [] }
    }
    if (Array.isArray(bodyJson.failed) && bodyJson.failed.length > 0) {
      return { ok: false, status: 422, createdIds: [] }
    }
    const createdIds = []
    const createdVal = bodyJson.created
    if (createdVal && typeof createdVal === 'object') {
      const entries = Array.isArray(createdVal) ? createdVal : [createdVal]
      const matched = entries.some((item) => {
        if (!item || typeof item !== 'object') return false
        if (typeof item.id === 'string' && item.id) createdIds.push(item.id)
        if (typeof item.key === 'string' && item.key !== key) return false
        if (typeof item.type === 'string' && item.type !== envType) return false
        if (Array.isArray(item.target)) {
          return wantedTargets.every((t) => item.target.includes(t))
        }
        return true
      })
      if (!matched) return { ok: false, status: 422, createdIds: [] }
    } else if (typeof bodyJson.id === 'string' && bodyJson.id) {
      createdIds.push(bodyJson.id)
    }
    return { ok: true, status: res.status, createdIds }
  }

  for (const target of targetGroups) {
    const res = await fetch(
      \`https://api.vercel.com/v10/projects/\${encodeURIComponent(projectRef)}/env?upsert=true\${teamQs}\`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ key, value, type: envType, target }),
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      }
    ).catch(() => null)
    const verdict = await validateVercelUpsertResponse(res, target)
    if (!verdict.ok) {
      throw new Error(
        \`Failed to sync '\${key}' [\${target.join(',')}] to Vercel project '\${projectRef}' (HTTP \${verdict.status || 'network'}). Existing Vercel bindings were left untouched; reconcile conflicting target/type bindings before retrying.\`
      )
    }
  }
  return envType
}

function resolveVercelCliToken() {
  const fromEnv = String(process.env.VERCEL_TOKEN || '').trim()
  if (fromEnv) return fromEnv
  const home = homedir()
  const candidates = [
    join(home, 'Library', 'Application Support', 'com.vercel.cli', 'auth.json'),
    join(home, '.local', 'share', 'com.vercel.cli', 'auth.json'),
  ]
  for (const authPath of candidates) {
    if (!existsSync(authPath)) continue
    try {
      const parsed = JSON.parse(readFileSync(authPath, 'utf8'))
      if (typeof parsed?.token === 'string' && parsed.token.trim()) {
        return parsed.token.trim()
      }
    } catch {
      // Ignore unreadable auth cache
    }
  }
  return ''
}

async function main() {
  const args = process.argv.slice(2)
  const readFlag = (flag) => {
    const idx = args.indexOf(flag)
    return idx >= 0 && args[idx + 1] && !args[idx + 1].startsWith('--')
      ? args[idx + 1].trim()
      : ''
  }
  const dryRun = args.includes('--dry-run')
  const jsonMode = args.includes('--json')
  const explicitVercel = args.includes('--vercel')
  const vercelToken = resolveVercelCliToken()
  const syncVercel = explicitVercel || (Boolean(vercelToken) && !args.includes('--no-vercel'))
  if (!dryRun && explicitVercel && !vercelToken) {
    throw new Error(
      "Flag '--vercel' requires VERCEL_TOKEN or an authenticated Vercel CLI session (or pass '--no-vercel' for local-only provisioning)."
    )
  }
  const verifyLive = args.includes('--verify-live')
  const bootstrapOwner = !args.includes('--no-bootstrap-owner')
  const resetOwner = args.includes('--reset-owner')
  const freshUpstashStore = args.includes('--fresh-upstash-store')
  const allowCgnatAsnFlag = args.includes('--allow-cgnat-asn') || args.includes('--allow-cgnat-asn=1')
  const disallowCgnatAsnFlag = args.includes('--disallow-cgnat-asn') || args.includes('--allow-cgnat-asn=0')
  const strictExactIpFlag = args.includes('--strict-exact-ip') || args.includes('--strict-exact-ip=1')
  const noStrictExactIpFlag = args.includes('--no-strict-exact-ip') || args.includes('--strict-exact-ip=0')

  const PROD_LOCAL_ENV_PATH = join(ROOT, '.env.production.local')
  const DEV_LOCAL_ENV_PATH = join(ROOT, '.env.development.local')
  const LOCAL_ENV_PATH = join(ROOT, '.env.local')
  const PROD_ENV_PATH = join(ROOT, '.env.production')
  const DEV_ENV_PATH = join(ROOT, '.env.development')
  const BO_PROD_LOCAL_ENV_PATH = join(ROOT, 'apps', 'backoffice', '.env.production.local')
  const BO_DEV_LOCAL_ENV_PATH = join(ROOT, 'apps', 'backoffice', '.env.development.local')
  const BO_LOCAL_ENV_PATH = join(ROOT, 'apps', 'backoffice', '.env.local')
  const BO_PROD_ENV_PATH = join(ROOT, 'apps', 'backoffice', '.env.production')
  const BO_DEV_ENV_PATH = join(ROOT, 'apps', 'backoffice', '.env.development')
  const BO_ENV_PATH = join(ROOT, 'apps', 'backoffice', '.env')
  const dotEnv = readEnvFile(ENV_PATH)
  const devEnv = readEnvFile(DEV_ENV_PATH)
  const prodEnv = readEnvFile(PROD_ENV_PATH)
  const localEnv = readEnvFile(LOCAL_ENV_PATH)
  const devLocalEnv = readEnvFile(DEV_LOCAL_ENV_PATH)
  const prodLocalEnv = readEnvFile(PROD_LOCAL_ENV_PATH)
  const boEnv = readEnvFile(BO_ENV_PATH)
  const boDevEnv = readEnvFile(BO_DEV_ENV_PATH)
  const boProdEnv = readEnvFile(BO_PROD_ENV_PATH)
  const boLocalEnv = readEnvFile(BO_LOCAL_ENV_PATH)
  const boDevLocalEnv = readEnvFile(BO_DEV_LOCAL_ENV_PATH)
  const boProdLocalEnv = readEnvFile(BO_PROD_LOCAL_ENV_PATH)
  const boEnvMirroredDigests = stripUneditedMirroredKeys(BO_ENV_PATH, boEnv)
  const boLocalMirroredDigests = stripUneditedMirroredKeys(BO_LOCAL_ENV_PATH, boLocalEnv)
  const boDevMirroredDigests = stripUneditedMirroredKeys(BO_DEV_ENV_PATH, boDevEnv)
  const boDevLocalMirroredDigests = stripUneditedMirroredKeys(BO_DEV_LOCAL_ENV_PATH, boDevLocalEnv)
  const boProdMirroredDigests = stripUneditedMirroredKeys(BO_PROD_ENV_PATH, boProdEnv)
  const boProdLocalMirroredDigests = stripUneditedMirroredKeys(
    BO_PROD_LOCAL_ENV_PATH,
    boProdLocalEnv
  )
  const pickFrom = (sources, ...keys) => {
    for (const source of sources) {
      for (const k of keys) {
        const raw = source instanceof Map ? source.get(k) : source[k]
        const val = String(raw || '').trim()
        if (val) return val
      }
    }
    return ''
  }
  const pickAtomicPairFrom = (sources, urlKey, tokKey) => {
    for (const source of sources) {
      const rawUrl = pickFrom([source], urlKey).replace(/\\/+$/, '')
      const rawTok = pickFrom([source], tokKey)
      if (!rawUrl && !rawTok) continue
      if (!rawUrl || !rawTok) {
        throw new Error(
          \`Incomplete Upstash Redis credential pair: '\${urlKey}' and '\${tokKey}' must both be defined together in the same configuration source.\`
        )
      }
      return { url: rawUrl, token: rawTok, source }
    }
    return { url: '', token: '', source: null }
  }
  const resolveTailscaleOAuthPair = (sources) => {
    for (const source of sources) {
      const secret = pickFrom(
        [source],
        'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET',
        'TAILSCALE_OAUTH_CLIENT_SECRET',
        'TAILSCALE_OAUTH_SECRET'
      )
      if (!secret) continue
      const explicitClientId = pickFrom(
        [source],
        'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID',
        'TAILSCALE_OAUTH_CLIENT_ID'
      )
      const derivedClientId = TAILSCALE_CLIENT_ID_RE.exec(secret)?.[1] || ''
      if (explicitClientId && derivedClientId && explicitClientId !== derivedClientId) {
        throw new Error('Mismatched Tailscale OAuth client ID and client secret.')
      }
      return {
        oauthClientId: explicitClientId || derivedClientId,
        oauthSecret: secret,
      }
    }
    return {
      oauthClientId: pickFrom(
        sources,
        'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID',
        'TAILSCALE_OAUTH_CLIENT_ID'
      ),
      oauthSecret: '',
    }
  }
  const activeLocalMode = process.env.NODE_ENV === 'production' ? 'production' : 'development'
  const generalEnvSources = [process.env, boLocalEnv, localEnv, boEnv, dotEnv]
  const localExplicitSources = [process.env, boLocalEnv, localEnv]
  const localActiveSources =
    activeLocalMode === 'production'
      ? [process.env, boProdLocalEnv, prodLocalEnv, boLocalEnv, localEnv, boProdEnv, prodEnv, boEnv, dotEnv]
      : [process.env, boDevLocalEnv, devLocalEnv, boLocalEnv, localEnv, boDevEnv, devEnv, boEnv, dotEnv]
  const prodStageOnlySources = [boProdLocalEnv, prodLocalEnv, boProdEnv, prodEnv]
  const stageOnlySources = [
    boProdLocalEnv,
    prodLocalEnv,
    boProdEnv,
    prodEnv,
    boDevLocalEnv,
    devLocalEnv,
    boDevEnv,
    devEnv,
  ]
  const generalVpnSources = generalEnvSources
  const prodVpnSources = [
    process.env,
    boProdLocalEnv,
    prodLocalEnv,
    boLocalEnv,
    localEnv,
    boProdEnv,
    prodEnv,
    boEnv,
    dotEnv,
  ]
  const vercelProdSources = [
    process.env,
    boProdLocalEnv,
    prodLocalEnv,
    boProdEnv,
    prodEnv,
    boLocalEnv,
    localEnv,
    boEnv,
    dotEnv,
  ]
  const pick = (...keys) => pickFrom(generalEnvSources, ...keys)
  const hasProdStageValue = (...keys) => Boolean(pickFrom(prodStageOnlySources, ...keys))
  const hasStageValue = (...keys) => Boolean(pickFrom(stageOnlySources, ...keys))
  const hasLocalExplicitValue = (...keys) => Boolean(pickFrom(localExplicitSources, ...keys))
  const willSyncVercel = !dryRun && syncVercel && Boolean(vercelToken)

  const cliBackofficeUrl = readFlag('--backoffice-url')
  const generalPickedBackofficeUrl = pick('NEXT_PUBLIC_BACKOFFICE_URL', 'BACKOFFICE_URL')
  const backofficeUrl = cliBackofficeUrl || generalPickedBackofficeUrl || DEFAULT_ORIGIN
  const localActiveBackofficeUrl =
    cliBackofficeUrl ||
    pickFrom(localActiveSources, 'NEXT_PUBLIC_BACKOFFICE_URL', 'BACKOFFICE_URL') ||
    DEFAULT_ORIGIN
  const vercelBackofficeUrl =
    cliBackofficeUrl ||
    pickFrom(vercelProdSources, 'NEXT_PUBLIC_BACKOFFICE_URL', 'BACKOFFICE_URL') ||
    DEFAULT_ORIGIN

  const cliOwnerEmail = readFlag('--email').toLowerCase()
  const generalPickedOwnerEmail =
    pick('BACKOFFICE_OWNER_EMAIL', 'BACKOFFICE_SUPERADMIN_EMAILS', 'RESEND_INBOUND_FORWARD_TO')
      .split(',')[0]
      ?.trim()
      .toLowerCase() || ''
  const ownerEmail = cliOwnerEmail || generalPickedOwnerEmail || discoverGitEmail() || 'owner@acme.example'
  const localActivePickedOwnerEmail =
    pickFrom(
      localActiveSources,
      'BACKOFFICE_OWNER_EMAIL',
      'BACKOFFICE_SUPERADMIN_EMAILS',
      'RESEND_INBOUND_FORWARD_TO'
    )
      .split(',')[0]
      ?.trim()
      .toLowerCase() || ''
  const localActiveOwnerEmail =
    cliOwnerEmail || localActivePickedOwnerEmail || discoverGitEmail() || 'owner@acme.example'
  const vercelPickedOwnerEmail =
    pickFrom(
      vercelProdSources,
      'BACKOFFICE_OWNER_EMAIL',
      'BACKOFFICE_SUPERADMIN_EMAILS',
      'RESEND_INBOUND_FORWARD_TO'
    )
      .split(',')[0]
      ?.trim()
      .toLowerCase() || ''
  const vercelOwnerEmail = cliOwnerEmail || vercelPickedOwnerEmail || ownerEmail

  const generalPickedTailnet = pick('BACKOFFICE_TAILSCALE_TAILNET', 'TAILSCALE_TAILNET')
  const tailnet = generalPickedTailnet || '-'
  const localActiveTailnet =
    pickFrom(localActiveSources, 'BACKOFFICE_TAILSCALE_TAILNET', 'TAILSCALE_TAILNET') || '-'
  const vercelTailnet =
    pickFrom(vercelProdSources, 'BACKOFFICE_TAILSCALE_TAILNET', 'TAILSCALE_TAILNET') || '-'

  const { oauthClientId, oauthSecret } = resolveTailscaleOAuthPair(generalEnvSources)
  const apiKey = pick('BACKOFFICE_TAILSCALE_API_KEY', 'TAILSCALE_API_KEY')
  const generalPickedVpnHeaderName = pick('BACKOFFICE_VPN_HEADER_NAME').toLowerCase()
  const vpnHeaderName = generalPickedVpnHeaderName || 'x-backoffice-vpn-token'
  const existingVpnSecret = pick('BACKOFFICE_VPN_HEADER_SECRET')
  const vpnHeaderSecret =
    existingVpnSecret.length >= 32 ? existingVpnSecret : randomBytes(32).toString('hex')

  const { oauthClientId: localActiveOauthClientId, oauthSecret: localActiveOauthSecret } =
    resolveTailscaleOAuthPair(localActiveSources)
  const localActiveApiKey = pickFrom(
    localActiveSources,
    'BACKOFFICE_TAILSCALE_API_KEY',
    'TAILSCALE_API_KEY'
  )
  const localActiveExistingVpnSecret = pickFrom(localActiveSources, 'BACKOFFICE_VPN_HEADER_SECRET')
  const localActiveVpnSecret =
    localActiveExistingVpnSecret.length >= 32 ? localActiveExistingVpnSecret : vpnHeaderSecret

  const { oauthClientId: vercelOauthClientId, oauthSecret: vercelOauthSecret } =
    resolveTailscaleOAuthPair(vercelProdSources)
  const vercelApiKey = pickFrom(
    vercelProdSources,
    'BACKOFFICE_TAILSCALE_API_KEY',
    'TAILSCALE_API_KEY'
  )
  const vercelVpnHeaderName = (
    pickFrom(vercelProdSources, 'BACKOFFICE_VPN_HEADER_NAME') || vpnHeaderName
  ).toLowerCase()
  const vercelExistingVpnSecret = pickFrom(vercelProdSources, 'BACKOFFICE_VPN_HEADER_SECRET')
  const vercelVpnHeaderSecret =
    vercelExistingVpnSecret.length >= 32 ? vercelExistingVpnSecret : vpnHeaderSecret
  const explicitProdUpstashSources = [
    ...(explicitVercel || activeLocalMode === 'production' ? [process.env] : []),
    ...prodStageOnlySources,
  ]
  const namedProdUpstashPair = pickAtomicPairFrom(
    [process.env, ...prodStageOnlySources, boLocalEnv, localEnv, boEnv, dotEnv],
    'UPSTASH_PRODUCTION_REDIS_REST_URL',
    'UPSTASH_PRODUCTION_REDIS_REST_TOKEN'
  )
  const resolvedProdUpstashPair =
    namedProdUpstashPair.url && namedProdUpstashPair.token
      ? namedProdUpstashPair
      : pickAtomicPairFrom(
          explicitProdUpstashSources,
          'UPSTASH_REDIS_REST_URL',
          'UPSTASH_REDIS_REST_TOKEN'
        )
  const vercelUpstashUrl = resolvedProdUpstashPair.url
  const vercelUpstashToken = resolvedProdUpstashPair.token
  const hasVercelUpstash = Boolean(vercelUpstashUrl && vercelUpstashToken)
  const localActiveUpstashPair = pickAtomicPairFrom(
    localActiveSources,
    'UPSTASH_REDIS_REST_URL',
    'UPSTASH_REDIS_REST_TOKEN'
  )
  const localUpstashActive = Boolean(localActiveUpstashPair.url && localActiveUpstashPair.token)

  const verifyTailnet = willSyncVercel ? vercelTailnet : localActiveTailnet
  const verifyOauthClientId = willSyncVercel ? vercelOauthClientId : localActiveOauthClientId
  const verifyOauthSecret = willSyncVercel ? vercelOauthSecret : localActiveOauthSecret
  const verifyApiKey = willSyncVercel ? vercelApiKey : localActiveApiKey
  let tailscaleStatus = null
  if (!dryRun && (verifyOauthSecret || verifyApiKey)) {
    tailscaleStatus = await verifyTailscale({
      tailnet: verifyTailnet,
      clientId: verifyOauthClientId,
      clientSecret: verifyOauthSecret,
      apiKey: verifyApiKey,
    })
  }

  const computeUpstashEndpointDigest = (rawUrl) => {
    const clean = String(rawUrl || '').trim().replace(/\\/+$/, '')
    if (!clean) return ''
    try {
      const u = new URL(clean)
      return createHash('sha256')
        .update(\`\${u.origin}\${u.pathname.replace(/\\/+$/, '')}\`)
        .digest('hex')
        .slice(0, 32)
    } catch {
      return ''
    }
  }
  const vercelUpstashTargetId = hasVercelUpstash ? computeUpstashEndpointDigest(vercelUpstashUrl) : ''
  const generalUpstashPair = pickAtomicPairFrom(
    generalEnvSources,
    'UPSTASH_REDIS_REST_URL',
    'UPSTASH_REDIS_REST_TOKEN'
  )
  const generalUpstashUrl = generalUpstashPair.url
  const generalUpstashToken = generalUpstashPair.token
  const generalUpstashTargetId =
    generalUpstashUrl && generalUpstashToken ? computeUpstashEndpointDigest(generalUpstashUrl) : ''
  const hasDistinctNonProdUpstash = Boolean(
    generalUpstashUrl &&
      generalUpstashToken &&
      generalUpstashTargetId &&
      (!hasVercelUpstash ||
        (generalUpstashTargetId !== vercelUpstashTargetId &&
          generalUpstashToken !== vercelUpstashToken))
  )
  const projectRef =
    readFlag('--project') ||
    (willSyncVercel
      ? pickFrom(vercelProdSources, 'VERCEL_BACKOFFICE_PROJECT_ID', 'VERCEL_PROJECT_ID')
      : pick('VERCEL_BACKOFFICE_PROJECT_ID', 'VERCEL_PROJECT_ID')) ||
    DEFAULT_PROJECT
  const teamId =
    readFlag('--team') ||
    (willSyncVercel
      ? pickFrom(vercelProdSources, 'VERCEL_ORG_ID', 'VERCEL_TEAM_ID')
      : pick('VERCEL_ORG_ID', 'VERCEL_TEAM_ID'))
  const syncedVercelKeys = []

  let vercelSyncHelpers = null
  if (willSyncVercel) {
    if (bootstrapOwner && resetOwner && hasVercelUpstash) {
      throw new Error(
        'Cannot run file-backed Backoffice owner bootstrap while UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are configured, because the runtime selects Upstash Redis over the local staff store. Unset UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN to manage the file-backed staff store.'
      )
    }
    const preflightPickedOwnerHash = pick('BACKOFFICE_OWNER_PASSWORD_HASH')
    const preflightVercelOwnerHash = pickFrom(vercelProdSources, 'BACKOFFICE_OWNER_PASSWORD_HASH')
    if (!bootstrapOwner || !existsSync(BOOTSTRAP_SCRIPT)) {
      if (
        (preflightPickedOwnerHash && !preflightPickedOwnerHash.startsWith('scrypt$')) ||
        (preflightVercelOwnerHash && !preflightVercelOwnerHash.startsWith('scrypt$'))
      ) {
        throw new Error('Invalid BACKOFFICE_OWNER_PASSWORD_HASH: expected an scrypt$ password verifier.')
      }
    }
    const hasNonEmptyLocalJsonStore = (candidatePath) => {
      if (!existsSync(candidatePath)) return false
      try {
        const raw = readFileSync(candidatePath, 'utf8').trim()
        if (!raw || raw === '{}' || raw === '[]') return false
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) return parsed.length > 0
        if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.staff)) return parsed.staff.length > 0
          return Object.keys(parsed).length > 0
        }
        return true
      } catch {
        return true
      }
    }
    const preflightValidateUpstashPair = async (urlVal, tokVal, checkLocalMigrationGuard) => {
      let parsedUrl
      try {
        parsedUrl = new URL(urlVal)
      } catch {
        throw new Error('Invalid UPSTASH_REDIS_REST_URL: expected a valid HTTPS URL.')
      }
      const hostLower = parsedUrl.hostname.toLowerCase()
      const isLoopbackHttp =
        parsedUrl.protocol === 'http:' &&
        (hostLower === '127.0.0.1' || hostLower === 'localhost' || hostLower === '[::1]' || hostLower === '::1')
      if (parsedUrl.protocol !== 'https:' && !isLoopbackHttp) {
        throw new Error(
          'Insecure UPSTASH_REDIS_REST_URL rejected: Upstash REST credentials require HTTPS (or loopback HTTP in local tests).'
        )
      }
      const pipeRes = await fetch(\`\${urlVal.replace(/\\/+$/, '')}/pipeline\`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
        headers: {
          Authorization: \`Bearer \${tokVal}\`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify([
          ['HGETALL', 'bo:staff:accounts'],
          ['SMEMBERS', 'bo:staff:removed_ids'],
          ['HGETALL', 'bo:staff:revoked_before'],
          ['GET', 'bo:staff_state'],
          ['HGETALL', 'bo:staff:webauthn_passkeys'],
        ]),
      }).catch(() => null)
      if (!pipeRes?.ok) {
        throw new Error(
          \`Unable to validate Upstash Redis credentials before updating Vercel settings (HTTP \${pipeRes?.status || 'network'}).\`
        )
      }
      const pipeSlots = await pipeRes.json().catch(() => null)
      const isValidHash = (val) =>
        (Array.isArray(val) && val.length % 2 === 0 && val.every((v) => typeof v === 'string')) ||
        (val !== null && typeof val === 'object' && !Array.isArray(val))
      const isValidSet = (val) => Array.isArray(val) && val.every((v) => typeof v === 'string')
      const isValidGet = (val) => val === null || typeof val === 'string'
      const validSlot = (idx, fn) => {
        const s = Array.isArray(pipeSlots) ? pipeSlots[idx] : null
        return Boolean(s && typeof s === 'object' && !s.error && Object.prototype.hasOwnProperty.call(s, 'result') && fn(s.result))
      }
      if (
        !Array.isArray(pipeSlots) ||
        pipeSlots.length < 5 ||
        !validSlot(0, isValidHash) ||
        !validSlot(1, isValidSet) ||
        !validSlot(2, isValidHash) ||
        !validSlot(3, isValidGet) ||
        !validSlot(4, isValidHash)
      ) {
        throw new Error('Unable to inspect Upstash Redis Backoffice staff state before updating Vercel settings.')
      }
      const countEntries = (raw) =>
        Array.isArray(raw) ? raw.length : raw && typeof raw === 'object' ? Object.keys(raw).length : 0
      const upstashPopulated =
        countEntries(pipeSlots[0]?.result) > 0 ||
        (Array.isArray(pipeSlots[1]?.result) && pipeSlots[1].result.length > 0) ||
        countEntries(pipeSlots[2]?.result) > 0 ||
        Boolean(typeof pipeSlots[3]?.result === 'string' && pipeSlots[3].result.trim()) ||
        countEntries(pipeSlots[4]?.result) > 0
      if (checkLocalMigrationGuard && !upstashPopulated) {
        const configuredStoreRel =
          pickFrom(vercelProdSources, 'BACKOFFICE_STAFF_STORE_PATH') || '.eggy-backoffice-staff.json'
        const resolvedStorePath = resolve(ROOT, configuredStoreRel)
        const hasLocalAuthState =
          hasNonEmptyLocalJsonStore(resolvedStorePath) ||
          hasNonEmptyLocalJsonStore(\`\${resolvedStorePath}.mfa.json\`) ||
          hasNonEmptyLocalJsonStore(\`\${resolvedStorePath}.webauthn.json\`)
        if (hasLocalAuthState) {
          throw new Error(
            'Cannot initialize an empty Upstash Redis Backoffice store while local file-backed staff or MFA state already exists; migrate or archive local Backoffice store files explicitly before switching to Upstash Redis.'
          )
        }
      }
      return { populated: upstashPopulated }
    }
    let prodUpstashPopulated = false
    if (!dryRun) {
      if (hasVercelUpstash) {
        const prodPreflight = await preflightValidateUpstashPair(
          vercelUpstashUrl,
          vercelUpstashToken,
          true
        )
        prodUpstashPopulated = Boolean(prodPreflight?.populated)
      }
      if (hasDistinctNonProdUpstash) {
        await preflightValidateUpstashPair(generalUpstashUrl, generalUpstashToken, false)
      }
    }
    const teamOnlyQs = teamId ? \`?teamId=\${encodeURIComponent(teamId)}\` : ''
    const vercelHeaders = {
      Authorization: \`Bearer \${vercelToken}\`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    }
    const listAllVercelEnvs = async () => {
      const collected = []
      const seenCursors = new Set()
      let nextCursor = null
      for (let page = 0; page < 10; page += 1) {
        const qsParts = []
        if (teamId) qsParts.push(\`teamId=\${encodeURIComponent(teamId)}\`)
        if (nextCursor) qsParts.push(\`until=\${encodeURIComponent(nextCursor)}\`)
        const qs = qsParts.length > 0 ? \`?\${qsParts.join('&')}\` : ''
        const listRes = await fetch(
          \`https://api.vercel.com/v9/projects/\${encodeURIComponent(projectRef)}/env\${qs}\`,
          {
            method: 'GET',
            headers: vercelHeaders,
            redirect: 'error',
            signal: AbortSignal.timeout(10_000),
          }
        ).catch(() => null)
        const listBody = listRes?.ok ? await listRes.json().catch(() => null) : null
        if (!listRes?.ok || !listBody || !Array.isArray(listBody.envs)) {
          throw new Error(
            \`Failed to inspect existing Vercel environment variables on project '\${projectRef}' before Backoffice provisioning (HTTP \${listRes?.status || 'network'}).\`
          )
        }
        collected.push(...listBody.envs)
        const rawNext = listBody.pagination && typeof listBody.pagination === 'object' ? listBody.pagination.next : null
        if (rawNext === null || rawNext === undefined || rawNext === '') {
          nextCursor = null
          break
        }
        const cursorStr = String(rawNext).trim()
        if (!cursorStr || seenCursors.has(cursorStr)) {
          throw new Error(
            \`Could not complete paginated environment-variable inspection on Vercel project '\${projectRef}'.\`
          )
        }
        seenCursors.add(cursorStr)
        nextCursor = cursorStr
      }
      if (nextCursor !== null) {
        throw new Error(
          \`Incomplete paginated environment-variable listing on Vercel project '\${projectRef}'.\`
        )
      }
      return collected
    }
    const readReadableVercelEnv = async (entry) => {
      if (!entry || entry.type === 'sensitive') return null
      if (entry.type === 'plain' && typeof entry.value === 'string') return entry.value
      if (!entry.id) return null
      const detailRes = await fetch(
        \`https://api.vercel.com/v1/projects/\${encodeURIComponent(projectRef)}/env/\${encodeURIComponent(entry.id)}\${teamOnlyQs}\`,
        {
          method: 'GET',
          headers: vercelHeaders,
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
        }
      ).catch(() => null)
      const detailBody = detailRes?.ok ? await detailRes.json().catch(() => null) : null
      return typeof detailBody?.value === 'string' ? detailBody.value : null
    }
    const inspectUpstashTargetBindings = async (envs, targets, allowSupersetRescope = false) => {
      const targetSet = new Set(targets)
      const hasSameTargets = (arr) =>
        Array.isArray(arr) && arr.length === targets.length && targets.every((t) => arr.includes(t))
      let priorUrlEntry = null
      let priorTokEntry = null
      let rescopeUrlSpec = null
      let rescopeTokSpec = null
      for (const entry of envs) {
        if (!entry || (entry.key !== 'UPSTASH_REDIS_REST_URL' && entry.key !== 'UPSTASH_REDIS_REST_TOKEN')) {
          continue
        }
        const branch = typeof entry.gitBranch === 'string' ? entry.gitBranch.trim() : ''
        const entryTargets = Array.isArray(entry.target) ? entry.target : []
        if (!entryTargets.some((t) => targetSet.has(t))) continue
        const entryCustomIds = Array.isArray(entry.customEnvironmentIds)
          ? entry.customEnvironmentIds.filter((id) => typeof id === 'string' && id.trim().length > 0)
          : []
        const isValidType =
          entry.key === 'UPSTASH_REDIS_REST_URL'
            ? entry.type === 'plain' || entry.type === 'encrypted' || entry.type === 'sensitive'
            : entry.type === 'sensitive'
        const isExactTargets = !branch && entryCustomIds.length === 0 && isValidType && hasSameTargets(entryTargets)
        const remainingTargets = entryTargets.filter((t) => !targetSet.has(t))
        const isRescopableSuperset =
          allowSupersetRescope &&
          !isExactTargets &&
          !branch &&
          entryCustomIds.length === 0 &&
          isValidType &&
           Boolean(entry.id) &&
          targets.every((t) => entryTargets.includes(t)) &&
          remainingTargets.length > 0
        const alreadyMatchedKey =
          entry.key === 'UPSTASH_REDIS_REST_URL'
            ? Boolean(priorUrlEntry || rescopeUrlSpec)
            : Boolean(priorTokEntry || rescopeTokSpec)
        if ((!isExactTargets && !isRescopableSuperset) || alreadyMatchedKey) {
          throw new Error(
            \`Conflicting existing Vercel '\${entry.key}' binding (id=\${entry.id || 'unknown'}, type=\${entry.type || 'unknown'}, target=\${entryTargets.join('|') || branch || 'custom'}) on project '\${projectRef}'; reconcile both Upstash settings together before provisioning.\`
          )
        }
        if (isExactTargets) {
          if (entry.key === 'UPSTASH_REDIS_REST_URL') priorUrlEntry = entry
          else priorTokEntry = entry
        } else {
          const spec = { entry, originalTargets: entryTargets, remainingTargets }
          if (entry.key === 'UPSTASH_REDIS_REST_URL') rescopeUrlSpec = spec
          else rescopeTokSpec = spec
        }
      }
      const priorUrlIsNonPlain = Boolean(priorUrlEntry && priorUrlEntry.type !== 'plain')
      let priorUrlVal =
        priorUrlEntry && priorUrlEntry.type !== 'sensitive'
          ? await readReadableVercelEnv(priorUrlEntry)
          : null
      if (priorUrlEntry && priorUrlEntry.type === 'sensitive') {
        const isProdTargetGroup = targets.length === 1 && targets[0] === 'production'
        const activePriorTok = priorTokEntry || rescopeTokSpec?.entry || null
        const hasRevisionMetadata = Boolean(
          priorUrlEntry.id &&
            typeof priorUrlEntry.updatedAt === 'number' &&
            activePriorTok?.id &&
            typeof activePriorTok.updatedAt === 'number'
        )
        if (!hasRevisionMetadata) {
          throw new Error(
            \`Refusing to rotate unreadable sensitive 'UPSTASH_REDIS_REST_URL' [\${targets.join(',')}] (id=\${priorUrlEntry.id || 'unknown'}) on Vercel project '\${projectRef}' because current URL/token binding revision metadata cannot be established; update both Upstash bindings together on Vercel.\`
          )
        }
        const currentBindingRevision = \`\${priorUrlEntry.id}@\${priorUrlEntry.updatedAt}|\${activePriorTok.id}@\${activePriorTok.updatedAt}\`
        const scopedPrevPair = isProdTargetGroup
          ? (() => {
              const prodScoped = pickAtomicPairFrom(
                vercelProdSources,
                'UPSTASH_PREVIOUS_PRODUCTION_REDIS_REST_URL',
                'UPSTASH_PREVIOUS_PRODUCTION_REDIS_REST_TOKEN'
              )
              if (prodScoped.url && prodScoped.token) return prodScoped
              return !hasDistinctNonProdUpstash
                ? pickAtomicPairFrom(
                    vercelProdSources,
                    'UPSTASH_PREVIOUS_REDIS_REST_URL',
                    'UPSTASH_PREVIOUS_REDIS_REST_TOKEN'
                  )
                : { url: '', token: '', source: null }
            })()
          : pickAtomicPairFrom(
              generalEnvSources,
              'UPSTASH_PREVIOUS_PREVIEW_REDIS_REST_URL',
              'UPSTASH_PREVIOUS_PREVIEW_REDIS_REST_TOKEN'
            )
        const prevPairUrl = scopedPrevPair.url
        const prevPairTok = scopedPrevPair.token
        const prevBindingRev = isProdTargetGroup
          ? pickFrom(vercelProdSources, 'UPSTASH_PREVIOUS_PRODUCTION_BINDING_REVISION') ||
            (!hasDistinctNonProdUpstash
              ? pickFrom(vercelProdSources, 'UPSTASH_PREVIOUS_BINDING_REVISION')
              : '')
          : pick('UPSTASH_PREVIOUS_PREVIEW_BINDING_REVISION')
        const requiredPairHint = isProdTargetGroup
          ? hasDistinctNonProdUpstash
            ? 'UPSTASH_PREVIOUS_PRODUCTION_REDIS_REST_URL, UPSTASH_PREVIOUS_PRODUCTION_REDIS_REST_TOKEN, and UPSTASH_PREVIOUS_PRODUCTION_BINDING_REVISION'
            : 'UPSTASH_PREVIOUS_PRODUCTION_REDIS_REST_URL, UPSTASH_PREVIOUS_PRODUCTION_REDIS_REST_TOKEN, and UPSTASH_PREVIOUS_PRODUCTION_BINDING_REVISION (or UPSTASH_PREVIOUS_REDIS_REST_URL, UPSTASH_PREVIOUS_REDIS_REST_TOKEN, and UPSTASH_PREVIOUS_BINDING_REVISION)'
          : 'UPSTASH_PREVIOUS_PREVIEW_REDIS_REST_URL, UPSTASH_PREVIOUS_PREVIEW_REDIS_REST_TOKEN, and UPSTASH_PREVIOUS_PREVIEW_BINDING_REVISION'
        if (!prevPairUrl || !prevPairTok || prevBindingRev !== currentBindingRevision) {
          throw new Error(
            \`Refusing to rotate unreadable sensitive 'UPSTASH_REDIS_REST_URL' [\${targets.join(',')}] (id=\${priorUrlEntry.id || 'unknown'}) on Vercel project '\${projectRef}' without a target-scoped recoverable prior pair matching current binding revision '\${currentBindingRevision}'; set \${requiredPairHint} together or update both Upstash bindings together on Vercel.\`
          )
        }
        await preflightValidateUpstashPair(prevPairUrl, prevPairTok, false)
        priorUrlVal = prevPairUrl
      }
      if (priorUrlEntry && priorUrlVal === null) {
        throw new Error(
          \`Unable to read existing 'UPSTASH_REDIS_REST_URL' (id=\${priorUrlEntry.id || 'unknown'}) on Vercel project '\${projectRef}' before paired Upstash sync; verify both Upstash settings together before deploying.\`
        )
      }
      return {
        priorUrlEntry,
        priorTokEntry,
        priorUrlVal,
        priorUrlIsNonPlain,
        rescopeUrlSpec,
        rescopeTokSpec,
        hasSameTargets,
      }
    }
    const preflightEnvs = await listAllVercelEnvs()
    if (!hasDistinctNonProdUpstash) {
      const distinctNonProdUrlScopes = []
      const staleOrUnverifiedEntries = []
      for (const entry of preflightEnvs) {
        if (!entry || entry.key !== 'UPSTASH_REDIS_REST_URL') continue
        const entryTargets = Array.isArray(entry.target) ? entry.target : []
        const branch = typeof entry.gitBranch === 'string' ? entry.gitBranch.trim() : ''
        const entryCustomIds = Array.isArray(entry.customEnvironmentIds)
          ? entry.customEnvironmentIds.filter((id) => typeof id === 'string' && id.trim().length > 0)
          : []
        const targetsNonProd =
          entryTargets.includes('preview') ||
          entryTargets.includes('development') ||
          branch.length > 0 ||
          entryCustomIds.length > 0
        if (!targetsNonProd) continue
        if (entryTargets.includes('production')) {
          staleOrUnverifiedEntries.push(
            \`\${entry.key} (id=\${entry.id || 'unknown'}, target=\${entryTargets.join('|') || 'custom'})\`
          )
          continue
        }
        const readableUrl = await readReadableVercelEnv(entry)
        const epDigest = readableUrl ? computeUpstashEndpointDigest(readableUrl) : ''
        if (!epDigest || (hasVercelUpstash && epDigest === vercelUpstashTargetId)) {
          staleOrUnverifiedEntries.push(
            \`\${entry.key} (id=\${entry.id || 'unknown'}, target=\${entryTargets.join('|') || branch || 'custom'})\`
          )
          continue
        }
        distinctNonProdUrlScopes.push({
          branch,
          targets: new Set(entryTargets),
          customIds: new Set(entryCustomIds),
        })
      }
      for (const entry of preflightEnvs) {
        if (!entry || entry.key !== 'UPSTASH_REDIS_REST_TOKEN') continue
        const entryTargets = Array.isArray(entry.target) ? entry.target : []
        const branch = typeof entry.gitBranch === 'string' ? entry.gitBranch.trim() : ''
        const entryCustomIds = Array.isArray(entry.customEnvironmentIds)
          ? entry.customEnvironmentIds.filter((id) => typeof id === 'string' && id.trim().length > 0)
          : []
        const targetsNonProd =
          entryTargets.includes('preview') ||
          entryTargets.includes('development') ||
          branch.length > 0 ||
          entryCustomIds.length > 0
        if (!targetsNonProd) continue
        if (entryTargets.includes('production')) {
          staleOrUnverifiedEntries.push(
            \`\${entry.key} (id=\${entry.id || 'unknown'}, target=\${entryTargets.join('|') || 'custom'})\`
          )
          continue
        }
        const readableTok = await readReadableVercelEnv(entry)
        if (hasVercelUpstash && (readableTok === null || readableTok === vercelUpstashToken)) {
          staleOrUnverifiedEntries.push(
            \`\${entry.key} (id=\${entry.id || 'unknown'}, target=\${entryTargets.join('|') || branch || 'custom'})\`
          )
          continue
        }
        const coveredByDistinctStore =
          (entryTargets.length > 0 || entryCustomIds.length > 0 || branch.length > 0) &&
          entryTargets.every((t) =>
            distinctNonProdUrlScopes.some((s) => s.branch === branch && s.targets.has(t))
          ) &&
          entryCustomIds.every((cid) =>
            distinctNonProdUrlScopes.some((s) => s.branch === branch && s.customIds.has(cid))
          ) &&
          (entryTargets.length > 0 ||
            entryCustomIds.length > 0 ||
            distinctNonProdUrlScopes.some((s) => s.branch === branch))
        if (!coveredByDistinctStore) {
          staleOrUnverifiedEntries.push(
            \`\${entry.key} (id=\${entry.id || 'unknown'}, target=\${entryTargets.join('|') || branch || 'custom'})\`
          )
        }
      }
      if (staleOrUnverifiedEntries.length > 0) {
        throw new Error(
          \`Refusing to leave non-production Vercel targets bound to production or unverified Upstash credentials without a distinct non-production store; reconcile Preview/Development targeting on: \${staleOrUnverifiedEntries.join(', ')}.\`
        )
      }
    }
    const assertProdEndpointSwitchAllowed = async (prodInspect) => {
      if (!hasVercelUpstash || freshUpstashStore) return
      const existingProdUrlBinding =
        prodInspect.priorUrlEntry || prodInspect.rescopeUrlSpec?.entry || null
      const existingProdTokBinding =
        prodInspect.priorTokEntry || prodInspect.rescopeTokSpec?.entry || null
      if (!existingProdUrlBinding && !existingProdTokBinding) return
      const existingProdUrlComparable =
        prodInspect.priorUrlVal ||
        (existingProdUrlBinding && existingProdUrlBinding.type !== 'sensitive'
          ? (await readReadableVercelEnv(existingProdUrlBinding)) || ''
          : '')
      const isSwitchingProdEndpoint =
        !existingProdUrlComparable ||
        computeUpstashEndpointDigest(existingProdUrlComparable) !== vercelUpstashTargetId
      if (!isSwitchingProdEndpoint) return
      if (!prodUpstashPopulated) {
        const recheck = await preflightValidateUpstashPair(
          vercelUpstashUrl,
          vercelUpstashToken,
          false
        )
        prodUpstashPopulated = Boolean(recheck?.populated)
      }
      if (!prodUpstashPopulated) {
        throw new Error(
          \`Refusing to switch existing Production Upstash Redis endpoint on Vercel project '\${projectRef}' to an empty store without transferred Backoffice staff and security state; migrate existing staff, passkeys, MFA, and session revocations first, or pass '--fresh-upstash-store' to explicitly start fresh.\`
        )
      }
    }
    if (hasVercelUpstash) {
      const prodPreInspect = await inspectUpstashTargetBindings(
        preflightEnvs,
        ['production'],
        hasDistinctNonProdUpstash
      )
      await assertProdEndpointSwitchAllowed(prodPreInspect)
    }
    if (hasDistinctNonProdUpstash) {
      await inspectUpstashTargetBindings(preflightEnvs, ['preview', 'development'], hasVercelUpstash)
    }

    const acquireLocalVercelPairLock = (scopeSeed) => {
      const scopeHash = createHash('sha256').update(scopeSeed).digest('hex').slice(0, 24)
      let lockPath = join(ROOT, \`.env.backoffice-owner.local.vercel-\${scopeHash}.lock\`)
      try {
        const globalLockDir = join(homedir(), '.config', 'eggy', 'locks')
        mkdirSync(globalLockDir, { recursive: true, mode: 0o700 })
        lockPath = join(globalLockDir, \`vercel-upstash-\${scopeHash}.lock\`)
      } catch {
        // Fall back to workspace-scoped gitignored .env.* lock path
      }
      const waitBuf = new Int32Array(new SharedArrayBuffer(4))
      const leaseMs = 300_000
      const deadline = Date.now() + 8_000
      const isPidDead = (pid) => {
        if (!Number.isInteger(pid) || pid <= 0) return false
        try {
          process.kill(pid, 0)
          return false
        } catch (e) {
          return Boolean(e && e.code === 'ESRCH')
        }
      }
      let token = ''
      while (true) {
        token = \`\${process.pid}:\${Date.now()}:\${randomBytes(8).toString('hex')}\`
        try {
          const fd = openSync(lockPath, 'wx', 0o600)
          try {
            writeFileSync(fd, token, 'utf8')
          } finally {
            closeSync(fd)
          }
          break
        } catch (err) {
          if (err && err.code === 'EEXIST') {
            try {
              const st = statSync(lockPath)
              const raw = readFileSync(lockPath, 'utf8').trim()
              const parts = raw.split(':')
              const ownerPid = Number.parseInt(parts[0] || '', 10)
              const createdAt = Number.parseInt(parts[1] || '', 10)
              const age = Number.isFinite(createdAt) ? Date.now() - createdAt : Date.now() - st.mtimeMs
              if (isPidDead(ownerPid) || (!Number.isInteger(ownerPid) && age > leaseMs)) {
                const stNow = statSync(lockPath)
                if (stNow.ino === st.ino && readFileSync(lockPath, 'utf8').trim() === raw) {
                  unlinkSync(lockPath)
                }
              }
            } catch {
              // Concurrent release
            }
            if (Date.now() >= deadline) {
              throw new Error(\`Timed out waiting for exclusive Vercel Upstash sync lock (\${lockPath}).\`)
            }
            Atomics.wait(waitBuf, 0, 0, 25)
            continue
          }
          throw err
        }
      }
      return {
        assertHeld: () => {
          if (!existsSync(lockPath) || readFileSync(lockPath, 'utf8') !== token) {
            throw new Error(\`Lost exclusive Vercel Upstash sync lock (\${lockPath}).\`)
          }
        },
        release: () => {
          try {
            if (existsSync(lockPath) && readFileSync(lockPath, 'utf8') === token) {
              unlinkSync(lockPath)
            }
          } catch {}
        },
      }
    }

    const acquireRemoteUpstashPairLease = async (urlVal, tokVal, scopeSeed) => {
      const scopeHash = createHash('sha256').update(scopeSeed).digest('hex').slice(0, 32)
      const lockKey = \`bo:vercel:pair-sync-lock:\${scopeHash}\`
      const leaseNonce = \`\${process.pid}:\${Date.now()}:\${randomBytes(12).toString('hex')}\`
      const cleanBase = urlVal.replace(/\\/+$/, '')
      const upstashHeaders = {
        Authorization: \`Bearer \${tokVal}\`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      }
      const deadline = Date.now() + 6_000
      let acquired = false
      while (!acquired) {
        const res = await fetch(cleanBase, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(6_000),
          headers: upstashHeaders,
          body: JSON.stringify(['SET', lockKey, leaseNonce, 'NX', 'PX', '300000']),
        }).catch(() => null)
        const body = res?.ok ? await res.json().catch(() => null) : null
        if (!res?.ok || !body || typeof body !== 'object' || body.error) {
          throw new Error(
            \`Unable to acquire Upstash coordination lease before paired Vercel sync (HTTP \${res?.status || 'network'}).\`
          )
        }
        if (body.result === 'OK') {
          acquired = true
          break
        }
        if (Date.now() >= deadline) {
          throw new Error(
            'Another Backoffice provisioner currently holds the paired Upstash Vercel sync lease; retry after it completes.'
          )
        }
        await new Promise((r) => setTimeout(r, 75))
      }
      return {
        verifyHeld: async () => {
          const res = await fetch(cleanBase, {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(5_000),
            headers: upstashHeaders,
            body: JSON.stringify(['GET', lockKey]),
          }).catch(() => null)
          const body = res?.ok ? await res.json().catch(() => null) : null
          return Boolean(res?.ok && body && !body.error && body.result === leaseNonce)
        },
        release: async () => {
          await fetch(cleanBase, {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(5_000),
            headers: upstashHeaders,
            body: JSON.stringify([
              'EVAL',
              "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
              '1',
              lockKey,
              leaseNonce,
            ]),
          }).catch(() => null)
        },
      }
    }

    const writeSingleVercelEnv = async (k, val, type, target, existingId = '') => {
      const isPatch = Boolean(existingId)
      const endpoint = isPatch
        ? \`https://api.vercel.com/v9/projects/\${encodeURIComponent(projectRef)}/env/\${encodeURIComponent(existingId)}\${teamOnlyQs}\`
        : \`https://api.vercel.com/v10/projects/\${encodeURIComponent(projectRef)}/env\${teamOnlyQs}\`
      const payload = isPatch ? { value: val, type, target } : { key: k, value: val, type, target }
      const res = await fetch(endpoint, {
        method: isPatch ? 'PATCH' : 'POST',
        headers: vercelHeaders,
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null)
      if (!res) {
        return { ok: false, status: 0, recordId: '', updatedAt: null, confirmedRejected: false }
      }
      if (!res.ok) {
        const confirmedRejected =
          res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429
        return {
          ok: false,
          status: res.status,
          recordId: '',
          updatedAt: null,
          confirmedRejected,
        }
      }
      const bodyJson = await res.json().catch(() => null)
      if (!bodyJson || typeof bodyJson !== 'object') {
        return { ok: false, status: 502, recordId: '', updatedAt: null, confirmedRejected: false }
      }
      let recordId = typeof bodyJson.id === 'string' ? bodyJson.id : ''
      let updatedAt = typeof bodyJson.updatedAt === 'number' ? bodyJson.updatedAt : null
      const createdVal = bodyJson.created
      if (createdVal && typeof createdVal === 'object') {
        const arr = Array.isArray(createdVal) ? createdVal : [createdVal]
        for (const item of arr) {
          if (item && typeof item === 'object') {
            if (!recordId && typeof item.id === 'string' && item.id) recordId = item.id
            if (updatedAt === null && typeof item.updatedAt === 'number') updatedAt = item.updatedAt
            if (recordId) break
          }
        }
      }
      if (Array.isArray(bodyJson.failed) && bodyJson.failed.length > 0) {
        return {
          ok: false,
          status: 422,
          recordId: '',
          updatedAt: null,
          confirmedRejected: !recordId,
        }
      }
      return {
        ok: true,
        status: res.status,
        recordId: recordId || existingId,
        updatedAt,
        confirmedRejected: false,
      }
    }

    const patchVercelEnvTargetsOnly = async (existingId, nextTargets) => {
      const res = await fetch(
        \`https://api.vercel.com/v9/projects/\${encodeURIComponent(projectRef)}/env/\${encodeURIComponent(existingId)}\${teamOnlyQs}\`,
        {
          method: 'PATCH',
          headers: vercelHeaders,
          body: JSON.stringify({ target: nextTargets }),
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
        }
      ).catch(() => null)
      if (!res) return { ok: false, status: 0, updatedAt: null, confirmedRejected: false }
      if (!res.ok) {
        const confirmedRejected =
          res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429
        return { ok: false, status: res.status, updatedAt: null, confirmedRejected }
      }
      const bodyJson = await res.json().catch(() => null)
      const updatedAt =
        bodyJson && typeof bodyJson === 'object' && typeof bodyJson.updatedAt === 'number'
          ? bodyJson.updatedAt
          : null
      return { ok: true, status: res.status, updatedAt, confirmedRejected: false }
    }

    const acquireVercelDestinationPairLease = async (targets) => {
      const targetSet = new Set(targets)
      const leaseKey = 'EGGY_BACKOFFICE_UPSTASH_SYNC_LEASE'
      const leaseNonce = \`\${process.pid}-\${Date.now()}-\${randomBytes(12).toString('hex')}\`
      const leaseTtlMs = 300_000
      const inFlightDrainMarginMs = 60_000
      const reclaimGraceMs = 30_000
      const reqBudgetStepMs = 10_000
      const deadline = Date.now() + 8_000
      let leaseId = ''
      let leaseValue = ''
      let leaseExpiresAtMs = 0
      while (!leaseId) {
        const expiresAtMs = Date.now() + leaseTtlMs
        const candidateValue = \`\${leaseNonce}:\${expiresAtMs}\`
        const createRes = await fetch(
          \`https://api.vercel.com/v10/projects/\${encodeURIComponent(projectRef)}/env\${teamOnlyQs}\`,
          {
            method: 'POST',
            headers: vercelHeaders,
            body: JSON.stringify({
              key: leaseKey,
              value: candidateValue,
              type: 'plain',
              target: targets,
            }),
            redirect: 'error',
            signal: AbortSignal.timeout(10_000),
          }
        ).catch(() => null)
        if (createRes?.ok) {
          const bodyJson = await createRes.json().catch(() => null)
          let createdId =
            bodyJson && typeof bodyJson === 'object' && typeof bodyJson.id === 'string'
              ? bodyJson.id
              : ''
          const createdVal =
            bodyJson && typeof bodyJson === 'object' ? bodyJson.created : null
          if (!createdId && createdVal && typeof createdVal === 'object') {
            const arr = Array.isArray(createdVal) ? createdVal : [createdVal]
            for (const item of arr) {
              if (item && typeof item === 'object' && typeof item.id === 'string' && item.id) {
                createdId = item.id
                break
              }
            }
          }
          const failedArr =
            bodyJson && typeof bodyJson === 'object' && Array.isArray(bodyJson.failed)
              ? bodyJson.failed
              : []
          if (!createdId && failedArr.length === 0) {
            const ownScan = await listAllVercelEnvs().catch(() => null)
            if (Array.isArray(ownScan)) {
              for (const entry of ownScan) {
                if (!entry || entry.key !== leaseKey || !entry.id) continue
                const rawVal = await readReadableVercelEnv(entry)
                if (rawVal === candidateValue) {
                  createdId = entry.id
                  break
                }
              }
            }
            if (!createdId) {
              throw new Error(
                \`Unable to confirm Vercel destination coordination lease ID on project '\${projectRef}' after creation.\`
              )
            }
          }
          if (createdId && failedArr.length === 0) {
            leaseId = createdId
            leaseValue = candidateValue
            leaseExpiresAtMs = expiresAtMs
            break
          }
        }
        const errText =
          createRes && createRes.status === 403 ? await createRes.text().catch(() => '') : ''
        const hasExplicitPermDeny =
          createRes?.status === 403 &&
          /\\b(forbidden|not_authorized|unauthorized|insufficient[_ -]?permissions?|missing[_ -]?scope)\\b/i.test(
            errText
          ) &&
          !/\\b(already[_ -]?exists|env_already_exists|env_conflict|duplicate)\\b/i.test(errText)
        const hasExplicitDupSignal =
          createRes?.status === 403 &&
          /\\b(already[_ -]?exists|env_already_exists|env_conflict|duplicate)\\b/i.test(errText)
        const conflictOrRetryable =
          createRes !== null &&
          !hasExplicitPermDeny &&
          (createRes.status === 409 ||
            createRes.status === 422 ||
            createRes.status === 403 ||
            createRes.ok)
        if (!conflictOrRetryable) {
          throw new Error(
            \`Unable to acquire Vercel destination coordination lease on project '\${projectRef}' (HTTP \${createRes?.status || 'network'}).\`
          )
        }
        const liveEnvs = await listAllVercelEnvs().catch(() => null)
        const matchingLeaseEntries = Array.isArray(liveEnvs)
          ? liveEnvs.filter((entry) => {
              if (!entry || entry.key !== leaseKey || !entry.id) return false
              const entryTargets = Array.isArray(entry.target) ? entry.target : []
              return entryTargets.some((t) => targetSet.has(t))
            })
          : []
        if (
          createRes.status === 403 &&
          !hasExplicitDupSignal &&
          (!liveEnvs || matchingLeaseEntries.length === 0)
        ) {
          throw new Error(
            \`Unable to acquire Vercel destination coordination lease on project '\${projectRef}' (HTTP 403).\`
          )
        }
        for (const entry of matchingLeaseEntries) {
          const rawLeaseVal = await readReadableVercelEnv(entry)
          const expPart =
            typeof rawLeaseVal === 'string' ? Number.parseInt(rawLeaseVal.split(':')[1] || '', 10) : Number.NaN
          if (Number.isFinite(expPart) && Date.now() > expPart + reclaimGraceMs) {
            const delLeaseRes = await fetch(
              \`https://api.vercel.com/v9/projects/\${encodeURIComponent(projectRef)}/env/\${encodeURIComponent(entry.id)}\${teamOnlyQs}\`,
              {
                method: 'DELETE',
                headers: vercelHeaders,
                redirect: 'error',
                signal: AbortSignal.timeout(10_000),
              }
            ).catch(() => null)
            if (delLeaseRes?.status === 403) {
              throw new Error(
                \`Unable to acquire Vercel destination coordination lease on project '\${projectRef}' (HTTP 403).\`
              )
            }
          }
        }
        if (Date.now() >= deadline) {
          throw new Error(
            \`Another Backoffice provisioner currently holds the Vercel destination Upstash sync lease on project '\${projectRef}'; retry after it completes.\`
          )
        }
        await new Promise((r) => setTimeout(r, 80))
      }
      const recoveryCutoffMs = leaseExpiresAtMs - inFlightDrainMarginMs
      const forwardCutoffMs = recoveryCutoffMs - 2 * reqBudgetStepMs
      const hasForwardBudget = (remainingRequests = 1) =>
        Date.now() + Math.max(1, remainingRequests) * reqBudgetStepMs <= forwardCutoffMs
      const hasRecoveryBudget = (remainingRequests = 1) =>
        Date.now() + Math.max(1, remainingRequests) * reqBudgetStepMs <= recoveryCutoffMs
      return {
        leaseId,
        leaseValue,
        hasForwardWriteBudget: hasForwardBudget,
        hasRecoveryWriteBudget: hasRecoveryBudget,
        matchesEnvSnapshot: (envs) =>
          hasForwardBudget(1) &&
          Array.isArray(envs) &&
          envs.some(
            (e) =>
              e?.id === leaseId &&
              e?.key === leaseKey &&
              (typeof e.value !== 'string' || e.value === leaseValue)
          ),
        verifyHeld: async () => {
          if (!hasRecoveryBudget(1)) return false
          const envs = await listAllVercelEnvs().catch(() => null)
          return Boolean(
            hasRecoveryBudget(1) &&
              envs &&
              envs.some(
                (e) =>
                  e?.id === leaseId &&
                  e?.key === leaseKey &&
                  (typeof e.value !== 'string' || e.value === leaseValue)
              )
          )
        },
        release: async () => {
          await fetch(
            \`https://api.vercel.com/v9/projects/\${encodeURIComponent(projectRef)}/env/\${encodeURIComponent(leaseId)}\${teamOnlyQs}\`,
            {
              method: 'DELETE',
              headers: vercelHeaders,
              redirect: 'error',
              signal: AbortSignal.timeout(10_000),
            }
          ).catch(() => null)
        },
      }
    }

    const syncPairedUpstashToVercel = async (
      urlVal,
      tokVal,
      targets,
      allowSupersetRescope = false
    ) => {
      const scopeSeed = \`\${teamId || '_'}::\${projectRef}::\${targets.slice().sort().join(',')}\`
      const localLock = acquireLocalVercelPairLock(scopeSeed)
      let remoteLease = null
      let vercelDestLease = null
      try {
        remoteLease = await acquireRemoteUpstashPairLease(urlVal, tokVal, scopeSeed)
        vercelDestLease = await acquireVercelDestinationPairLease(targets)
        localLock.assertHeld()
        const lockedEnvs = await listAllVercelEnvs()
        if (!vercelDestLease.matchesEnvSnapshot(lockedEnvs)) {
          throw new Error(
            \`Lost Vercel destination Upstash sync lease on project '\${projectRef}' before paired write.\`
          )
        }
        const lockedInspect = await inspectUpstashTargetBindings(
          lockedEnvs,
          targets,
          allowSupersetRescope
        )
        if (targets.length === 1 && targets[0] === 'production') {
          await assertProdEndpointSwitchAllowed(lockedInspect)
        }
        const {
          priorUrlEntry,
          priorTokEntry,
          priorUrlVal,
          rescopeUrlSpec,
          rescopeTokSpec,
          hasSameTargets,
        } = lockedInspect
        const targetUrlEnvType =
          priorUrlEntry && (priorUrlEntry.type === 'sensitive' || priorUrlEntry.type === 'encrypted')
            ? priorUrlEntry.type
            : 'plain'
        const priorTokUpdatedAt =
          priorTokEntry && typeof priorTokEntry.updatedAt === 'number' ? priorTokEntry.updatedAt : null
        const findSingleTargetBinding = (envs, keyName) => {
          const matches = envs.filter(
            (e) => e?.key === keyName && !e.gitBranch && hasSameTargets(e.target) && e.id
          )
          return matches.length === 1 ? matches[0] : null
        }
        const canSafelyMutateRollback = async () => {
          try {
            localLock.assertHeld()
          } catch {
            return false
          }
          const [upstashHeld, vercelHeld] = await Promise.all([
            remoteLease ? remoteLease.verifyHeld() : Promise.resolve(false),
            vercelDestLease ? vercelDestLease.verifyHeld() : Promise.resolve(false),
          ])
          return upstashHeld && vercelHeld
        }

        const rescopedApplied = []
        const restoreRescopedTargetsIfOwned = async () => {
          if (rescopedApplied.length === 0) return { attempted: false, ok: true, failedKeys: [] }
          if (!(await canSafelyMutateRollback())) {
            return {
              attempted: true,
              ok: false,
              failedKeys: rescopedApplied.map((item) => item.entry.key),
            }
          }
          const liveNow = await listAllVercelEnvs().catch(() => null)
          if (!liveNow) {
            return {
              attempted: true,
              ok: false,
              failedKeys: rescopedApplied.map((item) => item.entry.key),
            }
          }
          const failedKeys = []
          for (let i = rescopedApplied.length - 1; i >= 0; i -= 1) {
            const item = rescopedApplied[i]
            const liveRow = liveNow.find((e) => e?.id === item.entry.id)
            if (!liveRow) {
              failedKeys.push(item.entry.key)
              continue
            }
            const sameRev =
              item.updatedAt === null ||
              typeof liveRow.updatedAt !== 'number' ||
              liveRow.updatedAt === item.updatedAt
            if (sameRev) {
              const restoreRes = await patchVercelEnvTargetsOnly(item.entry.id, item.originalTargets)
              if (!restoreRes.ok) failedKeys.push(item.entry.key)
            } else {
              failedKeys.push(item.entry.key)
            }
          }
          return { attempted: true, ok: failedKeys.length === 0, failedKeys }
        }
        const formatRescopeRestoreNote = (rest) =>
          !rest || !rest.attempted
            ? ''
            : rest.ok
              ? ' Restored rescoped target bindings.'
              : \` Failed to restore rescoped target binding(s): \${rest.failedKeys.join(', ')}.\`
        let phaseCreatedTokId = ''
        let phaseCreatedTokUpdatedAt = null
        let phaseAdoptedTokBinding = false
        let phaseMutatedUrlId = ''
        let phaseMutatedUrlUpdatedAt = null
        let companionWriteIndeterminate = false
        let attemptedCompanionTokWrite = false
        let hadIndeterminateTokWrite = false
        const ensureForwardBudgetOrRecoverPhase = async (remainingRequests = 1) => {
          if (vercelDestLease.hasForwardWriteBudget(remainingRequests)) return
          const baseBudgetMsg = \`Exhausted Vercel destination Upstash sync lease write budget on project '\${projectRef}'; refusing further mutations so in-flight requests cannot cross lease expiry.\`
          if (
            rescopedApplied.length === 0 &&
            !phaseCreatedTokId &&
            !phaseAdoptedTokBinding &&
            !phaseMutatedUrlId &&
            !companionWriteIndeterminate
          ) {
            throw new Error(baseBudgetMsg)
          }
          let phaseNote =
            ' Withhold deployment until UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are verified together on Vercel.'
          if (companionWriteIndeterminate || phaseAdoptedTokBinding) {
            throw new Error(\`\${baseBudgetMsg}\${phaseNote}\`)
          }
          if (phaseCreatedTokId) {
            if (
              vercelDestLease.hasRecoveryWriteBudget(1 + rescopedApplied.length) &&
              (await canSafelyMutateRollback())
            ) {
              const snap = await listAllVercelEnvs().catch(() => null)
              const liveTok = snap ? findSingleTargetBinding(snap, 'UPSTASH_REDIS_REST_TOKEN') : null
              const liveUrl = snap ? findSingleTargetBinding(snap, 'UPSTASH_REDIS_REST_URL') : null
              const liveUrlVal = liveUrl ? await readReadableVercelEnv(liveUrl) : null
              const urlUnchanged = !priorUrlEntry
                ? !liveUrl
                : Boolean(
                    liveUrl &&
                      liveUrl.id === priorUrlEntry.id &&
                      (priorUrlEntry.type === 'sensitive'
                        ? typeof priorUrlEntry.updatedAt !== 'number' ||
                          typeof liveUrl.updatedAt !== 'number' ||
                          liveUrl.updatedAt === priorUrlEntry.updatedAt
                        : liveUrlVal === priorUrlVal)
                  )
              const tokOwned = Boolean(
                liveTok &&
                  liveTok.id === phaseCreatedTokId &&
                  (phaseCreatedTokUpdatedAt === null ||
                    typeof liveTok.updatedAt !== 'number' ||
                    liveTok.updatedAt === phaseCreatedTokUpdatedAt)
              )
              if (urlUnchanged && tokOwned) {
                const delRes = await fetch(
                  \`https://api.vercel.com/v9/projects/\${encodeURIComponent(projectRef)}/env/\${encodeURIComponent(phaseCreatedTokId)}\${teamOnlyQs}\`,
                  {
                    method: 'DELETE',
                    headers: vercelHeaders,
                    redirect: 'error',
                    signal: AbortSignal.timeout(10_000),
                  }
                ).catch(() => null)
                if (delRes?.ok) {
                  const rescopeRest = await restoreRescopedTargetsIfOwned()
                  if (!rescopeRest.attempted || rescopeRest.ok) {
                    phaseNote = \` Rolled back newly written UPSTASH_REDIS_REST_TOKEN.\${formatRescopeRestoreNote(rescopeRest)}\`
                  } else {
                    phaseNote = \`\${formatRescopeRestoreNote(rescopeRest)} Withhold deployment until UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are verified together on Vercel.\`
                  }
                }
              }
            }
            throw new Error(\`\${baseBudgetMsg}\${phaseNote}\`)
          }
          if (phaseMutatedUrlId) {
            if (
              !priorUrlEntry &&
              vercelDestLease.hasRecoveryWriteBudget(1 + rescopedApplied.length) &&
              (await canSafelyMutateRollback())
            ) {
              const snap = await listAllVercelEnvs().catch(() => null)
              const liveUrl = snap ? findSingleTargetBinding(snap, 'UPSTASH_REDIS_REST_URL') : null
              const liveTok = snap ? findSingleTargetBinding(snap, 'UPSTASH_REDIS_REST_TOKEN') : null
              const liveUrlVal = liveUrl ? await readReadableVercelEnv(liveUrl) : null
              const urlOwned = Boolean(
                liveUrl &&
                  liveUrl.id === phaseMutatedUrlId &&
                  (targetUrlEnvType === 'sensitive' || liveUrlVal === urlVal) &&
                  (phaseMutatedUrlUpdatedAt === null ||
                    typeof liveUrl.updatedAt !== 'number' ||
                    liveUrl.updatedAt === phaseMutatedUrlUpdatedAt)
              )
              const tokUnchanged = Boolean(
                priorTokEntry &&
                  liveTok &&
                  liveTok.id === priorTokEntry.id &&
                  (priorTokUpdatedAt !== null
                    ? typeof liveTok.updatedAt === 'number' && liveTok.updatedAt === priorTokUpdatedAt
                    : !attemptedCompanionTokWrite)
              )
              if (urlOwned && tokUnchanged) {
                const delRes = await fetch(
                  \`https://api.vercel.com/v9/projects/\${encodeURIComponent(projectRef)}/env/\${encodeURIComponent(phaseMutatedUrlId)}\${teamOnlyQs}\`,
                  {
                    method: 'DELETE',
                    headers: vercelHeaders,
                    redirect: 'error',
                    signal: AbortSignal.timeout(10_000),
                  }
                ).catch(() => null)
                if (delRes?.ok) {
                  const rescopeRest = await restoreRescopedTargetsIfOwned()
                  if (!rescopeRest.attempted || rescopeRest.ok) {
                    phaseNote = \` Rolled back newly written UPSTASH_REDIS_REST_URL.\${formatRescopeRestoreNote(rescopeRest)}\`
                  } else {
                    phaseNote = \`\${formatRescopeRestoreNote(rescopeRest)} Withhold deployment until UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are verified together on Vercel.\`
                  }
                }
              }
            } else if (
              rescopedApplied.length > 0 &&
              vercelDestLease.hasRecoveryWriteBudget(rescopedApplied.length)
            ) {
              const rescopeRest = await restoreRescopedTargetsIfOwned()
              phaseNote = \`\${formatRescopeRestoreNote(rescopeRest)} Withhold deployment until UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are verified together on Vercel.\`
            }
            throw new Error(\`\${baseBudgetMsg}\${phaseNote}\`)
          }
          const rescopeRest = vercelDestLease.hasRecoveryWriteBudget(rescopedApplied.length)
            ? await restoreRescopedTargetsIfOwned()
            : {
                attempted: true,
                ok: false,
                failedKeys: rescopedApplied.map((item) => item.entry.key),
              }
          phaseNote =
            !rescopeRest.attempted || rescopeRest.ok
              ? formatRescopeRestoreNote(rescopeRest)
              : \`\${formatRescopeRestoreNote(rescopeRest)} Withhold deployment until UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are verified together on Vercel.\`
          throw new Error(\`\${baseBudgetMsg}\${phaseNote}\`)
        }
        const hasExactTargetsList = (arr, expected) =>
          Array.isArray(arr) &&
          arr.length === expected.length &&
          expected.every((t) => arr.includes(t))
        const remainingRescopes = [rescopeUrlSpec, rescopeTokSpec].filter(Boolean)
        for (let rIdx = 0; rIdx < remainingRescopes.length; rIdx += 1) {
          const spec = remainingRescopes[rIdx]
          await ensureForwardBudgetOrRecoverPhase(remainingRescopes.length - rIdx + 2)
          const patchRes = await patchVercelEnvTargetsOnly(spec.entry.id, spec.remainingTargets)
          if (!patchRes.ok) {
            if (!patchRes.confirmedRejected) {
              const afterIndetRescope = await listAllVercelEnvs().catch(() => null)
              const liveSpec = afterIndetRescope
                ? afterIndetRescope.find((e) => e?.id === spec.entry.id)
                : null
              if (liveSpec && hasExactTargetsList(liveSpec.target, spec.remainingTargets)) {
                rescopedApplied.push({
                  ...spec,
                  updatedAt: typeof liveSpec.updatedAt === 'number' ? liveSpec.updatedAt : null,
                })
                continue
              }
              if (liveSpec && !hasExactTargetsList(liveSpec.target, spec.originalTargets)) {
                rescopedApplied.push({
                  ...spec,
                  updatedAt: typeof liveSpec.updatedAt === 'number' ? liveSpec.updatedAt : null,
                })
              }
            }
            const rescopeRest = await restoreRescopedTargetsIfOwned()
            const withholdNote =
              !patchRes.confirmedRejected || (rescopeRest.attempted && !rescopeRest.ok)
                ? ' Withhold deployment until UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are verified together on Vercel.'
                : ''
            throw new Error(
              \`Failed to rescope overlapping Vercel '\${spec.entry.key}' binding (id=\${spec.entry.id}) to [\${spec.remainingTargets.join(',')}] on project '\${projectRef}' (HTTP \${patchRes.status || 'network'}).\${formatRescopeRestoreNote(rescopeRest)}\${withholdNote}\`
            )
          }
          rescopedApplied.push({ ...spec, updatedAt: patchRes.updatedAt })
        }

        let committedUrlId = priorUrlEntry?.id || ''
        let committedUrlUpdatedAt =
          priorUrlEntry && typeof priorUrlEntry.updatedAt === 'number' ? priorUrlEntry.updatedAt : null
        let committedTokId = priorTokEntry?.id || ''
        let committedTokUpdatedAt = priorTokUpdatedAt

        if (!priorTokEntry) {
          await ensureForwardBudgetOrRecoverPhase(2)
          let tokWrite = await writeSingleVercelEnv(
            'UPSTASH_REDIS_REST_TOKEN',
            tokVal,
            'sensitive',
            targets,
            ''
          )
          let tokCreatedDirectlyByThisRun = Boolean(tokWrite.ok && tokWrite.recordId)
          if (!tokWrite.ok && !tokWrite.confirmedRejected) {
            const afterIndetTok = await listAllVercelEnvs().catch(() => null)
            const liveTok = afterIndetTok ? findSingleTargetBinding(afterIndetTok, 'UPSTASH_REDIS_REST_TOKEN') : null
            if (liveTok?.id) {
              phaseAdoptedTokBinding = true
              await ensureForwardBudgetOrRecoverPhase(2)
              tokWrite = await writeSingleVercelEnv(
                'UPSTASH_REDIS_REST_TOKEN',
                tokVal,
                'sensitive',
                targets,
                liveTok.id
              )
              tokCreatedDirectlyByThisRun = false
            }
          }
          if (!tokWrite.ok) {
            const rescopeRest =
              tokWrite.confirmedRejected && !phaseAdoptedTokBinding
                ? await restoreRescopedTargetsIfOwned()
                : { attempted: false, ok: false, failedKeys: [] }
            const withholdTokNote =
              !tokWrite.confirmedRejected ||
              phaseAdoptedTokBinding ||
              (rescopeRest.attempted && !rescopeRest.ok)
                ? ' Withhold deployment until UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are verified together on Vercel.'
                : ''
            throw new Error(
              \`Failed to sync 'UPSTASH_REDIS_REST_TOKEN' [\${targets.join(',')}] to Vercel project '\${projectRef}' (HTTP \${tokWrite.status || 'network'}).\${formatRescopeRestoreNote(rescopeRest)}\${withholdTokNote}\`
            )
          }
          committedTokId = tokWrite.recordId
          committedTokUpdatedAt = tokWrite.updatedAt
          if (tokCreatedDirectlyByThisRun) {
            phaseCreatedTokId = tokWrite.recordId
            phaseCreatedTokUpdatedAt = tokWrite.updatedAt
          }
          await ensureForwardBudgetOrRecoverPhase(1)
          let urlWrite = await writeSingleVercelEnv(
            'UPSTASH_REDIS_REST_URL',
            urlVal,
            targetUrlEnvType,
            targets,
            priorUrlEntry?.id || ''
          )
          if (!urlWrite.ok && !urlWrite.confirmedRejected) {
            companionWriteIndeterminate = true
            const afterIndetUrl = await listAllVercelEnvs().catch(() => null)
            const liveUrl = afterIndetUrl ? findSingleTargetBinding(afterIndetUrl, 'UPSTASH_REDIS_REST_URL') : null
            const liveUrlVal = liveUrl ? await readReadableVercelEnv(liveUrl) : null
            if (liveUrl && targetUrlEnvType !== 'sensitive' && liveUrlVal === urlVal) {
              urlWrite = {
                ok: true,
                status: 200,
                recordId: liveUrl.id,
                updatedAt: typeof liveUrl.updatedAt === 'number' ? liveUrl.updatedAt : null,
                confirmedRejected: false,
              }
              companionWriteIndeterminate = false
            } else {
              await ensureForwardBudgetOrRecoverPhase(1)
              urlWrite = await writeSingleVercelEnv(
                'UPSTASH_REDIS_REST_URL',
                urlVal,
                targetUrlEnvType,
                targets,
                liveUrl?.id || priorUrlEntry?.id || ''
              )
              if (urlWrite.ok || urlWrite.confirmedRejected) {
                companionWriteIndeterminate = false
              }
            }
          }
          if (!urlWrite.ok) {
            let rollbackOk = false
            let rescopeRest = null
            if (
              urlWrite.confirmedRejected &&
              !companionWriteIndeterminate &&
              tokCreatedDirectlyByThisRun &&
              !phaseAdoptedTokBinding &&
              tokWrite.recordId &&
              (await canSafelyMutateRollback())
            ) {
              const afterFail = await listAllVercelEnvs().catch(() => null)
              const liveTok = afterFail ? findSingleTargetBinding(afterFail, 'UPSTASH_REDIS_REST_TOKEN') : null
              const liveUrl = afterFail ? findSingleTargetBinding(afterFail, 'UPSTASH_REDIS_REST_URL') : null
              const liveUrlVal = liveUrl ? await readReadableVercelEnv(liveUrl) : null
              const urlUnchanged = !priorUrlEntry
                ? !liveUrl
                : Boolean(
                    liveUrl &&
                      liveUrl.id === priorUrlEntry.id &&
                      (priorUrlEntry.type === 'sensitive'
                        ? typeof priorUrlEntry.updatedAt !== 'number' ||
                          typeof liveUrl.updatedAt !== 'number' ||
                          liveUrl.updatedAt === priorUrlEntry.updatedAt
                        : liveUrlVal === priorUrlVal)
                  )
              const tokStillOwned = Boolean(
                liveTok &&
                  liveTok.id === tokWrite.recordId &&
                  (tokWrite.updatedAt === null ||
                    typeof liveTok.updatedAt !== 'number' ||
                    liveTok.updatedAt === tokWrite.updatedAt)
              )
              if (urlUnchanged && tokStillOwned) {
                const delRes = await fetch(
                  \`https://api.vercel.com/v9/projects/\${encodeURIComponent(projectRef)}/env/\${encodeURIComponent(tokWrite.recordId)}\${teamOnlyQs}\`,
                  {
                    method: 'DELETE',
                    headers: vercelHeaders,
                    redirect: 'error',
                    signal: AbortSignal.timeout(10_000),
                  }
                ).catch(() => null)
                rollbackOk = Boolean(delRes?.ok)
                if (rollbackOk) {
                  rescopeRest = await restoreRescopedTargetsIfOwned()
                }
              }
            }
            const rescopeFailed = Boolean(rescopeRest && rescopeRest.attempted && !rescopeRest.ok)
            throw new Error(
              \`Failed to sync 'UPSTASH_REDIS_REST_URL' [\${targets.join(',')}] to Vercel project '\${projectRef}' (HTTP \${urlWrite.status || 'network'}).\${rollbackOk && !rescopeFailed ? \` Rolled back newly written UPSTASH_REDIS_REST_TOKEN.\${formatRescopeRestoreNote(rescopeRest)}\` : \`\${formatRescopeRestoreNote(rescopeRest)} Withhold deployment until UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are verified together on Vercel.\`}\`
            )
          }
          committedUrlId = urlWrite.recordId || priorUrlEntry?.id || ''
          committedUrlUpdatedAt = urlWrite.updatedAt
        } else {
          const urlChanged = !priorUrlEntry || priorUrlEntry.type === 'sensitive' || priorUrlVal !== urlVal
          let writtenUrlId = priorUrlEntry?.id || ''
          let writtenUrlUpdatedAt =
            priorUrlEntry && typeof priorUrlEntry.updatedAt === 'number' ? priorUrlEntry.updatedAt : null
          if (urlChanged) {
            await ensureForwardBudgetOrRecoverPhase(2)
            let urlWrite = await writeSingleVercelEnv(
              'UPSTASH_REDIS_REST_URL',
              urlVal,
              targetUrlEnvType,
              targets,
              priorUrlEntry?.id || ''
            )
            if (!urlWrite.ok && !urlWrite.confirmedRejected) {
              const afterIndetUrl = await listAllVercelEnvs().catch(() => null)
              const liveUrl = afterIndetUrl ? findSingleTargetBinding(afterIndetUrl, 'UPSTASH_REDIS_REST_URL') : null
              const liveUrlVal = liveUrl ? await readReadableVercelEnv(liveUrl) : null
              if (liveUrl && targetUrlEnvType !== 'sensitive' && liveUrlVal === urlVal) {
                urlWrite = {
                  ok: true,
                  status: 200,
                  recordId: liveUrl.id,
                  updatedAt: typeof liveUrl.updatedAt === 'number' ? liveUrl.updatedAt : null,
                  confirmedRejected: false,
                }
              } else if (
                afterIndetUrl &&
                (!priorUrlEntry
                  ? !liveUrl
                  : Boolean(
                      liveUrl &&
                        liveUrl.id === priorUrlEntry.id &&
                        (priorUrlEntry.type === 'sensitive'
                          ? typeof priorUrlEntry.updatedAt === 'number' &&
                            liveUrl.updatedAt === priorUrlEntry.updatedAt
                          : liveUrlVal === priorUrlVal)
                    ))
              ) {
                const rescopeRest = await restoreRescopedTargetsIfOwned()
                throw new Error(
                  \`Failed to sync 'UPSTASH_REDIS_REST_URL' [\${targets.join(',')}] to Vercel project '\${projectRef}' (HTTP \${urlWrite.status || 'network'}).\${formatRescopeRestoreNote(rescopeRest)}\`
                )
              } else {
                throw new Error(
                  \`Indeterminate 'UPSTASH_REDIS_REST_URL' [\${targets.join(',')}] update on Vercel project '\${projectRef}'; withhold deployment until UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are verified together on Vercel.\`
                )
              }
            }
            if (!urlWrite.ok) {
              const rescopeRest = urlWrite.confirmedRejected
                ? await restoreRescopedTargetsIfOwned()
                : null
              throw new Error(
                \`Failed to sync 'UPSTASH_REDIS_REST_URL' [\${targets.join(',')}] to Vercel project '\${projectRef}' (HTTP \${urlWrite.status || 'network'}).\${formatRescopeRestoreNote(rescopeRest)}\`
              )
            }
            writtenUrlId = urlWrite.recordId || priorUrlEntry?.id || ''
            writtenUrlUpdatedAt = urlWrite.updatedAt
            phaseMutatedUrlId = writtenUrlId
            phaseMutatedUrlUpdatedAt = writtenUrlUpdatedAt
          }
          committedUrlId = writtenUrlId
          committedUrlUpdatedAt = writtenUrlUpdatedAt

          await ensureForwardBudgetOrRecoverPhase(1)
          attemptedCompanionTokWrite = true
          let tokWrite = await writeSingleVercelEnv(
            'UPSTASH_REDIS_REST_TOKEN',
            tokVal,
            'sensitive',
            targets,
            priorTokEntry.id
          )
          if (!tokWrite.ok && !tokWrite.confirmedRejected) {
            // Indeterminate token write: Vercel may have already committed Token B.
            // Reconcile the (URL B, Token B) pair forward rather than restoring URL A over Token B.
            companionWriteIndeterminate = true
            hadIndeterminateTokWrite = true
            await ensureForwardBudgetOrRecoverPhase(1)
            tokWrite = await writeSingleVercelEnv(
              'UPSTASH_REDIS_REST_TOKEN',
              tokVal,
              'sensitive',
              targets,
              priorTokEntry.id
            )
            if (tokWrite.ok || tokWrite.confirmedRejected) {
              companionWriteIndeterminate = false
            }
          }
          if (!tokWrite.ok) {
            let rollbackNote =
              ' Withhold deployment until UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are verified together on Vercel.'
            if (tokWrite.confirmedRejected && !companionWriteIndeterminate) {
              if (!urlChanged) {
                const rescopeRest = !hadIndeterminateTokWrite
                  ? await restoreRescopedTargetsIfOwned()
                  : { attempted: false, ok: false, failedKeys: [] }
                if (rescopeRest.attempted) {
                  rollbackNote = rescopeRest.ok
                    ? ' Restored rescoped target bindings.'
                    : \` Failed to restore rescoped target binding(s): \${rescopeRest.failedKeys.join(', ')}; withhold deployment until UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are verified together on Vercel.\`
                }
              } else if (writtenUrlId && (await canSafelyMutateRollback())) {
                const afterFail = await listAllVercelEnvs().catch(() => null)
                const liveUrl = afterFail ? findSingleTargetBinding(afterFail, 'UPSTASH_REDIS_REST_URL') : null
                const liveTok = afterFail ? findSingleTargetBinding(afterFail, 'UPSTASH_REDIS_REST_TOKEN') : null
                const liveUrlVal = liveUrl ? await readReadableVercelEnv(liveUrl) : null
                const urlStillOwned = Boolean(
                  liveUrl &&
                    liveUrl.id === writtenUrlId &&
                    (targetUrlEnvType === 'sensitive' || liveUrlVal === urlVal) &&
                    (writtenUrlUpdatedAt === null ||
                      typeof liveUrl.updatedAt !== 'number' ||
                      liveUrl.updatedAt === writtenUrlUpdatedAt)
                )
                const tokUnchangedSinceSnapshot = Boolean(
                  liveTok &&
                    liveTok.id === priorTokEntry.id &&
                    (targetUrlEnvType === 'sensitive' || hadIndeterminateTokWrite
                      ? priorTokUpdatedAt !== null &&
                        typeof liveTok.updatedAt === 'number' &&
                        liveTok.updatedAt === priorTokUpdatedAt
                      : priorTokUpdatedAt !== null
                        ? typeof liveTok.updatedAt === 'number' &&
                          liveTok.updatedAt === priorTokUpdatedAt
                        : true)
                )
                if (urlStillOwned && tokUnchangedSinceSnapshot) {
                  if (!priorUrlEntry) {
                    const delRes = await fetch(
                      \`https://api.vercel.com/v9/projects/\${encodeURIComponent(projectRef)}/env/\${encodeURIComponent(writtenUrlId)}\${teamOnlyQs}\`,
                      {
                        method: 'DELETE',
                        headers: vercelHeaders,
                        redirect: 'error',
                        signal: AbortSignal.timeout(10_000),
                      }
                    ).catch(() => null)
                    if (delRes?.ok) {
                      const rescopeRest = await restoreRescopedTargetsIfOwned()
                      rollbackNote =
                        !rescopeRest.attempted || rescopeRest.ok
                          ? \` Rolled back newly written UPSTASH_REDIS_REST_URL.\${formatRescopeRestoreNote(rescopeRest)}\`
                          : \` Rolled back newly written UPSTASH_REDIS_REST_URL, but failed to restore rescoped target binding(s): \${rescopeRest.failedKeys.join(', ')}; withhold deployment until verified.\`
                    }
                  } else {
                    // Vercel's env PATCH endpoint offers no provider-enforced revision precondition;
                    // do not send an unconditional PATCH over an existing binding that could clobber a newer dashboard pair.
                    const rescopeRest = await restoreRescopedTargetsIfOwned()
                    if (rescopeRest.attempted) {
                      rollbackNote = \`\${formatRescopeRestoreNote(rescopeRest)} Withhold deployment until UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are verified together on Vercel.\`
                    }
                  }
                }
              }
            }
            throw new Error(
              \`Failed to sync 'UPSTASH_REDIS_REST_TOKEN' [\${targets.join(',')}] to Vercel project '\${projectRef}' (HTTP \${tokWrite.status || 'network'}).\${rollbackNote}\`
            )
          }
          committedTokId = tokWrite.recordId || priorTokEntry.id
          committedTokUpdatedAt = tokWrite.updatedAt
        }

        const verifiedEnvs = await listAllVercelEnvs()
        if (!vercelDestLease.matchesEnvSnapshot(verifiedEnvs)) {
          throw new Error(
            \`Lost Vercel destination Upstash sync lease on project '\${projectRef}' during verification; withhold deployment until both settings are verified together.\`
          )
        }
        const verifiedUrlEntry = verifiedEnvs.find(
          (e) =>
            e?.key === 'UPSTASH_REDIS_REST_URL' &&
            !e.gitBranch &&
            hasSameTargets(e.target) &&
            (!committedUrlId || e.id === committedUrlId) &&
            (committedUrlUpdatedAt === null ||
              typeof e.updatedAt !== 'number' ||
              e.updatedAt === committedUrlUpdatedAt)
        )
        const verifiedUrlReadable =
          verifiedUrlEntry && verifiedUrlEntry.type !== 'sensitive'
            ? await readReadableVercelEnv(verifiedUrlEntry)
            : null
        const hasVerifiedUrl = Boolean(
          verifiedUrlEntry &&
            (verifiedUrlEntry.type === 'sensitive' || verifiedUrlReadable === urlVal)
        )
        const hasVerifiedTok = verifiedEnvs.some(
          (e) =>
            e?.key === 'UPSTASH_REDIS_REST_TOKEN' &&
            !e.gitBranch &&
            hasSameTargets(e.target) &&
            e.type === 'sensitive' &&
            (!committedTokId || e.id === committedTokId) &&
            (committedTokUpdatedAt === null ||
              typeof e.updatedAt !== 'number' ||
              e.updatedAt === committedTokUpdatedAt)
        )
        if (!hasVerifiedUrl || !hasVerifiedTok) {
          throw new Error(
            \`Could not verify paired UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN [\${targets.join(',')}] on Vercel project '\${projectRef}'; withhold deployment until both settings are verified together.\`
          )
        }
      } finally {
        if (vercelDestLease) {
          await vercelDestLease.release().catch(() => undefined)
        }
        if (remoteLease) {
          await remoteLease.release().catch(() => undefined)
        }
        localLock.release()
      }
    }

    vercelSyncHelpers = { syncPairedUpstashToVercel }
  }

  const bootstrapOwnerEmail = willSyncVercel ? vercelOwnerEmail : localActiveOwnerEmail
  const bootstrapBackofficeUrl = willSyncVercel ? vercelBackofficeUrl : localActiveBackofficeUrl
  const bootstrapVpnSecret = willSyncVercel ? vercelVpnHeaderSecret : localActiveVpnSecret
  let ownerBootstrapped = false
  let ownerEmailDelivered = false
  let reusedExistingUpstashOwner = false
  if (!dryRun && bootstrapOwner && existsSync(BOOTSTRAP_SCRIPT)) {
    const bootArgs = [
      BOOTSTRAP_SCRIPT,
      '--email',
      bootstrapOwnerEmail,
      '--backoffice-url',
      bootstrapBackofficeUrl,
    ]
    if (willSyncVercel || activeLocalMode === 'production') bootArgs.push('--production')
    if (resetOwner) bootArgs.push('--reset')
    const activeBootstrapSources = willSyncVercel ? vercelProdSources : localActiveSources
    const bootstrapStaffStorePath = pickFrom(
      activeBootstrapSources,
      'BACKOFFICE_STAFF_STORE_PATH'
    )
    const bootstrapOwnerId = pickFrom(activeBootstrapSources, 'BACKOFFICE_OWNER_ID')
    const bootEnv = {
      ...process.env,
      BACKOFFICE_VPN_HEADER_SECRET: bootstrapVpnSecret,
      BACKOFFICE_STAFF_STORE_PATH: bootstrapStaffStorePath || '.eggy-backoffice-staff.json',
      BACKOFFICE_OWNER_ID: bootstrapOwnerId,
      ...(willSyncVercel && hasVercelUpstash
        ? {
            UPSTASH_REDIS_REST_URL: vercelUpstashUrl,
            UPSTASH_REDIS_REST_TOKEN: vercelUpstashToken,
          }
        : {}),
    }
    const out = execFileSync(process.execPath, bootArgs, {
      cwd: ROOT,
      env: bootEnv,
      encoding: 'utf8',
    })
    ownerBootstrapped = true
    try {
      const parsed = JSON.parse(out.trim().split(/\\r?\\n/).pop() || '{}')
      ownerEmailDelivered = Boolean(parsed?.emailDelivered)
      reusedExistingUpstashOwner = Boolean(parsed?.reusedExistingUpstashOwner)
    } catch {
      ownerEmailDelivered = false
    }
  }

  const rawProcessCanonicalCgnat = process.env.BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN
  const explicitProcessCgnat = (
    rawProcessCanonicalCgnat !== undefined && rawProcessCanonicalCgnat.trim() !== ''
      ? rawProcessCanonicalCgnat
      : process.env.EGGY_BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN ?? ''
  ).trim()
  const rawProcessCanonicalStrict = process.env.BACKOFFICE_TAILSCALE_STRICT_EXACT_IP
  const explicitProcessStrict = (
    rawProcessCanonicalStrict !== undefined && rawProcessCanonicalStrict.trim() !== ''
      ? rawProcessCanonicalStrict
      : process.env.EGGY_BACKOFFICE_TAILSCALE_STRICT_EXACT_IP ?? ''
  ).trim()
  const resolveScopedVpnFlag = (sources, disableFlag, enableFlag, ...keys) => {
    if (disableFlag) return '0'
    if (enableFlag) return '1'
    return pickFrom(sources, ...keys)
  }
  const generalAllowCgnat = resolveScopedVpnFlag(
    generalVpnSources,
    disallowCgnatAsnFlag,
    allowCgnatAsnFlag,
    'BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN',
    'EGGY_BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN'
  )
  const prodAllowCgnat = resolveScopedVpnFlag(
    prodVpnSources,
    disallowCgnatAsnFlag,
    allowCgnatAsnFlag,
    'BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN',
    'EGGY_BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN'
  )
  const generalStrictExactIp = resolveScopedVpnFlag(
    generalVpnSources,
    noStrictExactIpFlag,
    strictExactIpFlag,
    'BACKOFFICE_TAILSCALE_STRICT_EXACT_IP',
    'EGGY_BACKOFFICE_TAILSCALE_STRICT_EXACT_IP'
  )
  const prodStrictExactIp = resolveScopedVpnFlag(
    prodVpnSources,
    noStrictExactIpFlag,
    strictExactIpFlag,
    'BACKOFFICE_TAILSCALE_STRICT_EXACT_IP',
    'EGGY_BACKOFFICE_TAILSCALE_STRICT_EXACT_IP'
  )
  const validOwnerIdRe = /^bo_(?!.*__)[A-Za-z0-9-](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9-])?$/
  const ownerEnvRaw = existsSync(OWNER_ENV_PATH) ? readFileSync(OWNER_ENV_PATH, 'utf8') : ''
  const ownerEnvFileIsUpstash =
    /Upstash Redis authoritative store/i.test(ownerEnvRaw) ||
    /^#\\s*eggy-upstash-bootstrap-target:/m.test(ownerEnvRaw)
  const ownerEnvFileIsProduction =
    ownerEnvFileIsUpstash ||
    /^#\\s*eggy-owner-bootstrap-scope:\\s*production\\s*$/m.test(ownerEnvRaw)
  const ownerEnvUpstashTarget =
    (/^#\\s*eggy-upstash-bootstrap-target:\\s*([a-f0-9]{16,64})\\s*$/m.exec(ownerEnvRaw)?.[1]) || ''
  const ownerEnvIsProductionScoped = ownerEnvFileIsProduction || willSyncVercel
  const ownerEnv = readEnvFile(OWNER_ENV_PATH)
  const ownerEnvEmail = (ownerEnv.get('BACKOFFICE_OWNER_EMAIL') || '').trim().toLowerCase()
  const emptyOwnerEnv = { matches: false, hash: '', totp: '', id: '' }
  const extractOwnerEnvForEmail = (targetEmail) => {
    const matches = ownerEnvEmail
      ? ownerEnvEmail === targetEmail
      : vercelOwnerEmail === ownerEmail
    const rawHash = matches ? (ownerEnv.get('BACKOFFICE_OWNER_PASSWORD_HASH') || '').trim() : ''
    return {
      matches,
      hash: rawHash.startsWith('scrypt$') ? rawHash : '',
      totp: matches ? (ownerEnv.get('BACKOFFICE_OWNER_TOTP_SECRET_HEX') || '').trim() : '',
      id: matches ? (ownerEnv.get('BACKOFFICE_OWNER_ID') || '').trim() : '',
    }
  }
  const generalOwnerEnv = ownerEnvIsProductionScoped
    ? emptyOwnerEnv
    : extractOwnerEnvForEmail(ownerEmail)
  const vercelOwnerEnv = extractOwnerEnvForEmail(vercelOwnerEmail)
  const rawPickedOwnerHash = pick('BACKOFFICE_OWNER_PASSWORD_HASH')
  if (!ownerBootstrapped && rawPickedOwnerHash && !rawPickedOwnerHash.startsWith('scrypt$')) {
    throw new Error('Invalid BACKOFFICE_OWNER_PASSWORD_HASH: expected an scrypt$ password verifier.')
  }
  const pickedOwnerHash = rawPickedOwnerHash.startsWith('scrypt$') ? rawPickedOwnerHash : ''
  const pickedOwnerTotp = pick('BACKOFFICE_OWNER_TOTP_SECRET_HEX')
  const pickedOwnerId = pick('BACKOFFICE_OWNER_ID')
  const stageHasProdOwnerIdentity = hasProdStageValue(
    'BACKOFFICE_OWNER_EMAIL',
    'BACKOFFICE_SUPERADMIN_EMAILS',
    'BACKOFFICE_OWNER_PASSWORD_HASH',
    'BACKOFFICE_OWNER_TOTP_SECRET_HEX',
    'BACKOFFICE_OWNER_ID'
  )
  const includeGeneralOwnerInShared =
    Boolean(
      cliOwnerEmail ||
        generalPickedOwnerEmail ||
        pickedOwnerHash ||
        pickedOwnerTotp ||
        pickedOwnerId
    ) || !stageHasProdOwnerIdentity
  const includeGeneralOwnerCredsInShared =
    !localUpstashActive &&
    includeGeneralOwnerInShared &&
    (!stageHasProdOwnerIdentity ||
      Boolean(
        pickedOwnerHash ||
          pickedOwnerTotp ||
          pickedOwnerId ||
          generalOwnerEnv.hash ||
          generalOwnerEnv.totp ||
          generalOwnerEnv.id
      ) ||
      (ownerBootstrapped && !willSyncVercel))
  const resolvedOwnerHash = includeGeneralOwnerCredsInShared
    ? ownerBootstrapped && !willSyncVercel
      ? generalOwnerEnv.hash || pickedOwnerHash
      : pickedOwnerHash || generalOwnerEnv.hash
    : ''
  const resolvedOwnerTotp = includeGeneralOwnerCredsInShared
    ? ownerBootstrapped && !willSyncVercel
      ? generalOwnerEnv.totp || pickedOwnerTotp
      : pickedOwnerTotp || generalOwnerEnv.totp
    : ''
  const rawResolvedOwnerId = includeGeneralOwnerCredsInShared
    ? ownerBootstrapped && !willSyncVercel
      ? generalOwnerEnv.id || pickedOwnerId
      : pickedOwnerId || generalOwnerEnv.id
    : ''
  const resolvedOwnerId = validOwnerIdRe.test(rawResolvedOwnerId) ? rawResolvedOwnerId : ''
  const includeGeneralUrlInShared =
    Boolean(cliBackofficeUrl || generalPickedBackofficeUrl) ||
    !hasProdStageValue('NEXT_PUBLIC_BACKOFFICE_URL', 'BACKOFFICE_URL')
  const includeGeneralTailnetInShared =
    Boolean(generalPickedTailnet) ||
    !hasProdStageValue('BACKOFFICE_TAILSCALE_TAILNET', 'TAILSCALE_TAILNET')
  const includeGeneralVpnHeaderNameInShared =
    Boolean(generalPickedVpnHeaderName) || !hasProdStageValue('BACKOFFICE_VPN_HEADER_NAME')
  const includeGeneralVpnSecretInShared =
    existingVpnSecret.length >= 32 || !hasProdStageValue('BACKOFFICE_VPN_HEADER_SECRET')
  const generalStaffStorePath = pick('BACKOFFICE_STAFF_STORE_PATH')
  const includeGeneralStaffStorePath =
    Boolean(generalStaffStorePath) && !hasProdStageValue('BACKOFFICE_STAFF_STORE_PATH')
  const envToSync = {
    ...(includeGeneralUrlInShared ? { NEXT_PUBLIC_BACKOFFICE_URL: backofficeUrl } : {}),
    ...(includeGeneralStaffStorePath
      ? { BACKOFFICE_STAFF_STORE_PATH: generalStaffStorePath }
      : {}),
    ...(includeGeneralOwnerInShared
      ? {
          BACKOFFICE_OWNER_EMAIL: ownerEmail,
          BACKOFFICE_SUPERADMIN_EMAILS: ownerEmail,
        }
      : {}),
    ...(resolvedOwnerId ? { BACKOFFICE_OWNER_ID: resolvedOwnerId } : {}),
    BACKOFFICE_REQUIRE_VPN: '1',
    ...(includeGeneralVpnHeaderNameInShared ? { BACKOFFICE_VPN_HEADER_NAME: vpnHeaderName } : {}),
    ...(includeGeneralVpnSecretInShared ? { BACKOFFICE_VPN_HEADER_SECRET: vpnHeaderSecret } : {}),
    ...(includeGeneralTailnetInShared ? { BACKOFFICE_TAILSCALE_TAILNET: tailnet } : {}),
    ...(generalStrictExactIp ? { BACKOFFICE_TAILSCALE_STRICT_EXACT_IP: generalStrictExactIp } : {}),
    ...(oauthClientId ? { BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID: oauthClientId } : {}),
    ...(oauthSecret ? { BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET: oauthSecret } : {}),
    ...(apiKey ? { BACKOFFICE_TAILSCALE_API_KEY: apiKey } : {}),
    ...(resolvedOwnerHash ? { BACKOFFICE_OWNER_PASSWORD_HASH: resolvedOwnerHash } : {}),
    ...(resolvedOwnerTotp ? { BACKOFFICE_OWNER_TOTP_SECRET_HEX: resolvedOwnerTotp } : {}),
    BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS: '1',
    ...(generalAllowCgnat ? { BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN: generalAllowCgnat } : {}),
  }

  const canWriteToBoLocal = (explicitOverride, ...keys) =>
    explicitOverride || !hasStageValue(...keys) || hasLocalExplicitValue(...keys)
  const boLocalEnvToSync = {
    ...(envToSync.NEXT_PUBLIC_BACKOFFICE_URL &&
    canWriteToBoLocal(Boolean(cliBackofficeUrl), 'NEXT_PUBLIC_BACKOFFICE_URL', 'BACKOFFICE_URL')
      ? { NEXT_PUBLIC_BACKOFFICE_URL: envToSync.NEXT_PUBLIC_BACKOFFICE_URL }
      : {}),
    ...(envToSync.BACKOFFICE_OWNER_EMAIL &&
    canWriteToBoLocal(
      Boolean(cliOwnerEmail),
      'BACKOFFICE_OWNER_EMAIL',
      'BACKOFFICE_SUPERADMIN_EMAILS'
    )
      ? {
          BACKOFFICE_OWNER_EMAIL: envToSync.BACKOFFICE_OWNER_EMAIL,
          BACKOFFICE_SUPERADMIN_EMAILS: envToSync.BACKOFFICE_SUPERADMIN_EMAILS,
        }
      : {}),
    ...(envToSync.BACKOFFICE_OWNER_ID &&
    canWriteToBoLocal(ownerBootstrapped && !willSyncVercel, 'BACKOFFICE_OWNER_ID')
      ? { BACKOFFICE_OWNER_ID: envToSync.BACKOFFICE_OWNER_ID }
      : {}),
    BACKOFFICE_REQUIRE_VPN: '1',
    ...(envToSync.BACKOFFICE_VPN_HEADER_NAME &&
    canWriteToBoLocal(false, 'BACKOFFICE_VPN_HEADER_NAME')
      ? { BACKOFFICE_VPN_HEADER_NAME: envToSync.BACKOFFICE_VPN_HEADER_NAME }
      : {}),
    ...(envToSync.BACKOFFICE_VPN_HEADER_SECRET &&
    canWriteToBoLocal(false, 'BACKOFFICE_VPN_HEADER_SECRET')
      ? { BACKOFFICE_VPN_HEADER_SECRET: envToSync.BACKOFFICE_VPN_HEADER_SECRET }
      : {}),
    ...(envToSync.BACKOFFICE_TAILSCALE_TAILNET &&
    canWriteToBoLocal(false, 'BACKOFFICE_TAILSCALE_TAILNET', 'TAILSCALE_TAILNET')
      ? { BACKOFFICE_TAILSCALE_TAILNET: envToSync.BACKOFFICE_TAILSCALE_TAILNET }
      : {}),
    ...(envToSync.BACKOFFICE_TAILSCALE_STRICT_EXACT_IP &&
    canWriteToBoLocal(
      noStrictExactIpFlag || strictExactIpFlag,
      'BACKOFFICE_TAILSCALE_STRICT_EXACT_IP',
      'EGGY_BACKOFFICE_TAILSCALE_STRICT_EXACT_IP'
    )
      ? { BACKOFFICE_TAILSCALE_STRICT_EXACT_IP: envToSync.BACKOFFICE_TAILSCALE_STRICT_EXACT_IP }
      : {}),
    ...(() => {
      const oauthIdKeys = [
        'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID',
        'EGGY_BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID',
        'TAILSCALE_OAUTH_CLIENT_ID',
      ]
      const oauthSecretKeys = [
        'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET',
        'EGGY_BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET',
        'TAILSCALE_OAUTH_CLIENT_SECRET',
        'TAILSCALE_OAUTH_SECRET',
      ]
      const allOauthKeys = [...oauthIdKeys, ...oauthSecretKeys]
      const hasHigherStageLocalOauth = Boolean(
        pickFrom([boProdLocalEnv, prodLocalEnv, boDevLocalEnv, devLocalEnv], ...allOauthKeys)
      )
      const canWriteOauthPair =
        !hasHigherStageLocalOauth &&
        (!hasStageValue(...allOauthKeys) ||
          hasLocalExplicitValue(...oauthSecretKeys) ||
          (!oauthSecret &&
            !hasStageValue(...oauthSecretKeys) &&
            hasLocalExplicitValue(...oauthIdKeys)))
      if (!canWriteOauthPair) return {}
      return {
        ...(envToSync.BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID
          ? { BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID: envToSync.BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID }
          : {}),
        ...(envToSync.BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET
          ? {
              BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET:
                envToSync.BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET,
            }
          : {}),
      }
    })(),
    ...(envToSync.BACKOFFICE_TAILSCALE_API_KEY &&
    canWriteToBoLocal(false, 'BACKOFFICE_TAILSCALE_API_KEY', 'TAILSCALE_API_KEY')
      ? { BACKOFFICE_TAILSCALE_API_KEY: envToSync.BACKOFFICE_TAILSCALE_API_KEY }
      : {}),
    ...(generalStaffStorePath && canWriteToBoLocal(false, 'BACKOFFICE_STAFF_STORE_PATH')
      ? { BACKOFFICE_STAFF_STORE_PATH: generalStaffStorePath }
      : {}),
    ...(envToSync.BACKOFFICE_OWNER_PASSWORD_HASH &&
    canWriteToBoLocal(ownerBootstrapped && !willSyncVercel, 'BACKOFFICE_OWNER_PASSWORD_HASH')
      ? { BACKOFFICE_OWNER_PASSWORD_HASH: envToSync.BACKOFFICE_OWNER_PASSWORD_HASH }
      : {}),
    ...(envToSync.BACKOFFICE_OWNER_TOTP_SECRET_HEX &&
    canWriteToBoLocal(ownerBootstrapped && !willSyncVercel, 'BACKOFFICE_OWNER_TOTP_SECRET_HEX')
      ? { BACKOFFICE_OWNER_TOTP_SECRET_HEX: envToSync.BACKOFFICE_OWNER_TOTP_SECRET_HEX }
      : {}),
    BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS: '1',
    ...(envToSync.BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN &&
    canWriteToBoLocal(
      disallowCgnatAsnFlag || allowCgnatAsnFlag,
      'BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN',
      'EGGY_BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN'
    )
      ? { BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN: envToSync.BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN }
      : {}),
  }

  if (!dryRun) {
    upsertEnvFile(ENV_PATH, envToSync)
    if (existsSync(join(ROOT, 'apps', 'backoffice'))) {
      const boBaseEnvToSync = {
        ...envToSync,
        ...(generalStaffStorePath && !boEnv.has('BACKOFFICE_STAFF_STORE_PATH')
          ? { BACKOFFICE_STAFF_STORE_PATH: generalStaffStorePath }
          : {}),
      }
      const cliExplicitBaseOverrideKeys = new Set([
        ...(cliOwnerEmail ? ['BACKOFFICE_OWNER_EMAIL', 'BACKOFFICE_SUPERADMIN_EMAILS'] : []),
      ])
      const boBaseNonOverridden = Object.fromEntries(
        Object.entries(boBaseEnvToSync).filter(
          ([k]) => !boEnv.has(k) || cliExplicitBaseOverrideKeys.has(k)
        )
      )
      upsertMirroredBoEnvFile(
        BO_ENV_PATH,
        boBaseNonOverridden,
        boEnvMirroredDigests,
        cliExplicitBaseOverrideKeys
      )
      const cliExplicitLocalOverrideKeys = new Set([
        ...(disallowCgnatAsnFlag || allowCgnatAsnFlag
          ? ['BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN']
          : []),
        ...(strictExactIpFlag || noStrictExactIpFlag
          ? ['BACKOFFICE_TAILSCALE_STRICT_EXACT_IP']
          : []),
        ...(cliBackofficeUrl ? ['NEXT_PUBLIC_BACKOFFICE_URL'] : []),
        ...(cliOwnerEmail ? ['BACKOFFICE_OWNER_EMAIL', 'BACKOFFICE_SUPERADMIN_EMAILS'] : []),
      ])
      const boLocalNonOverridden = Object.fromEntries(
        Object.entries(boLocalEnvToSync).filter(
          ([k]) => !boLocalEnv.has(k) || cliExplicitLocalOverrideKeys.has(k)
        )
      )
      upsertMirroredBoEnvFile(
        BO_LOCAL_ENV_PATH,
        boLocalNonOverridden,
        boLocalMirroredDigests,
        cliExplicitLocalOverrideKeys
      )
      const mirrorStageToBoApp = (
        rootStageMap,
        boStageMap,
        boStagePath,
        prevDigests
      ) => {
        const hasKey = (map, ...keys) => Boolean(pickFrom([map], ...keys))
        const nextStage = {}
        const rawStageCgnat = pickFrom(
          [rootStageMap],
          'BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN',
          'EGGY_BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN'
        )
        const stageAllowCgnat =
          rawStageCgnat === '0' || rawStageCgnat === '1'
            ? disallowCgnatAsnFlag
              ? '0'
              : allowCgnatAsnFlag
                ? '1'
                : rawStageCgnat
            : ''
        const rawStageStrict = pickFrom(
          [rootStageMap],
          'BACKOFFICE_TAILSCALE_STRICT_EXACT_IP',
          'EGGY_BACKOFFICE_TAILSCALE_STRICT_EXACT_IP'
        )
        const stageStrictExactIp =
          rawStageStrict === '0' || rawStageStrict === '1'
            ? noStrictExactIpFlag
              ? '0'
              : strictExactIpFlag
                ? '1'
                : rawStageStrict
            : ''
        if (
          stageAllowCgnat &&
          !hasKey(
            boStageMap,
            'BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN',
            'EGGY_BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN'
          )
        ) {
          nextStage.BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN = stageAllowCgnat
        }
        if (
          stageStrictExactIp &&
          !hasKey(
            boStageMap,
            'BACKOFFICE_TAILSCALE_STRICT_EXACT_IP',
            'EGGY_BACKOFFICE_TAILSCALE_STRICT_EXACT_IP'
          )
        ) {
          nextStage.BACKOFFICE_TAILSCALE_STRICT_EXACT_IP = stageStrictExactIp
        }
        const stageStorePath = pickFrom([rootStageMap], 'BACKOFFICE_STAFF_STORE_PATH')
        if (stageStorePath && !hasKey(boStageMap, 'BACKOFFICE_STAFF_STORE_PATH')) {
          nextStage.BACKOFFICE_STAFF_STORE_PATH = stageStorePath
        }
        const stageUrl = pickFrom([rootStageMap], 'NEXT_PUBLIC_BACKOFFICE_URL', 'BACKOFFICE_URL')
        if (stageUrl && !hasKey(boStageMap, 'NEXT_PUBLIC_BACKOFFICE_URL', 'BACKOFFICE_URL')) {
          nextStage.NEXT_PUBLIC_BACKOFFICE_URL = stageUrl
        }
        const stageEmail =
          pickFrom(
            [rootStageMap],
            'BACKOFFICE_OWNER_EMAIL',
            'BACKOFFICE_SUPERADMIN_EMAILS',
            'RESEND_INBOUND_FORWARD_TO'
          )
            .split(',')[0]
            ?.trim()
            .toLowerCase() || ''
        if (stageEmail && !hasKey(boStageMap, 'BACKOFFICE_OWNER_EMAIL')) {
          nextStage.BACKOFFICE_OWNER_EMAIL = stageEmail
        }
        const stageSuperadmins =
          pickFrom([rootStageMap], 'BACKOFFICE_SUPERADMIN_EMAILS') || stageEmail
        if (stageSuperadmins && !hasKey(boStageMap, 'BACKOFFICE_SUPERADMIN_EMAILS')) {
          nextStage.BACKOFFICE_SUPERADMIN_EMAILS = stageSuperadmins
        }
        const stageOwnerId = pickFrom([rootStageMap], 'BACKOFFICE_OWNER_ID')
        if (
          validOwnerIdRe.test(stageOwnerId) &&
          !hasKey(boStageMap, 'BACKOFFICE_OWNER_ID')
        ) {
          nextStage.BACKOFFICE_OWNER_ID = stageOwnerId
        }
        const stageHash = pickFrom([rootStageMap], 'BACKOFFICE_OWNER_PASSWORD_HASH')
        if (
          stageHash.startsWith('scrypt$') &&
          !hasKey(boStageMap, 'BACKOFFICE_OWNER_PASSWORD_HASH')
        ) {
          nextStage.BACKOFFICE_OWNER_PASSWORD_HASH = stageHash
        }
        const stageTotp = pickFrom([rootStageMap], 'BACKOFFICE_OWNER_TOTP_SECRET_HEX')
        if (stageTotp && !hasKey(boStageMap, 'BACKOFFICE_OWNER_TOTP_SECRET_HEX')) {
          nextStage.BACKOFFICE_OWNER_TOTP_SECRET_HEX = stageTotp
        }
        const stageVpnName = pickFrom([rootStageMap], 'BACKOFFICE_VPN_HEADER_NAME').toLowerCase()
        if (stageVpnName && !hasKey(boStageMap, 'BACKOFFICE_VPN_HEADER_NAME')) {
          nextStage.BACKOFFICE_VPN_HEADER_NAME = stageVpnName
        }
        const stageVpnSecret = pickFrom([rootStageMap], 'BACKOFFICE_VPN_HEADER_SECRET')
        if (stageVpnSecret.length >= 32 && !hasKey(boStageMap, 'BACKOFFICE_VPN_HEADER_SECRET')) {
          nextStage.BACKOFFICE_VPN_HEADER_SECRET = stageVpnSecret
        }
        const stageTailnet = pickFrom(
          [rootStageMap],
          'BACKOFFICE_TAILSCALE_TAILNET',
          'TAILSCALE_TAILNET'
        )
        if (
          stageTailnet &&
          !hasKey(boStageMap, 'BACKOFFICE_TAILSCALE_TAILNET', 'TAILSCALE_TAILNET')
        ) {
          nextStage.BACKOFFICE_TAILSCALE_TAILNET = stageTailnet
        }
        const stageApiKey = pickFrom(
          [rootStageMap],
          'BACKOFFICE_TAILSCALE_API_KEY',
          'TAILSCALE_API_KEY'
        )
        if (
          stageApiKey &&
          !hasKey(boStageMap, 'BACKOFFICE_TAILSCALE_API_KEY', 'TAILSCALE_API_KEY')
        ) {
          nextStage.BACKOFFICE_TAILSCALE_API_KEY = stageApiKey
        }
        const boHasOauthSecret = hasKey(
          boStageMap,
          'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET',
          'EGGY_BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET',
          'TAILSCALE_OAUTH_CLIENT_SECRET',
          'TAILSCALE_OAUTH_SECRET'
        )
        const boHasOauthId = hasKey(
          boStageMap,
          'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID',
          'EGGY_BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID',
          'TAILSCALE_OAUTH_CLIENT_ID'
        )
        if (boHasOauthSecret && !boHasOauthId) {
          const boPair = resolveTailscaleOAuthPair([boStageMap])
          if (boPair.oauthClientId) {
            nextStage.BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID = boPair.oauthClientId
          }
        } else if (!boHasOauthSecret && !boHasOauthId) {
          const rootPair = resolveTailscaleOAuthPair([rootStageMap])
          if (rootPair.oauthClientId) {
            nextStage.BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID = rootPair.oauthClientId
          }
          if (rootPair.oauthSecret) {
            nextStage.BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET = rootPair.oauthSecret
          }
        }
        if (Object.keys(nextStage).length > 0 || (prevDigests && prevDigests.size > 0)) {
          upsertMirroredBoEnvFile(boStagePath, nextStage, prevDigests)
        }
      }
      mirrorStageToBoApp(
        devEnv,
        boDevEnv,
        BO_DEV_ENV_PATH,
        boDevMirroredDigests
      )
      mirrorStageToBoApp(
        devLocalEnv,
        boDevLocalEnv,
        BO_DEV_LOCAL_ENV_PATH,
        boDevLocalMirroredDigests
      )
      mirrorStageToBoApp(
        prodEnv,
        boProdEnv,
        BO_PROD_ENV_PATH,
        boProdMirroredDigests
      )
      mirrorStageToBoApp(
        prodLocalEnv,
        boProdLocalEnv,
        BO_PROD_LOCAL_ENV_PATH,
        boProdLocalMirroredDigests
      )
    }
    const explicitCliAllowCgnat = disallowCgnatAsnFlag ? '0' : allowCgnatAsnFlag ? '1' : ''
    const explicitCliStrictExact = noStrictExactIpFlag ? '0' : strictExactIpFlag ? '1' : ''
    const mirroredDigestByFile = new Map([
      [BO_ENV_PATH, boEnvMirroredDigests],
      [BO_LOCAL_ENV_PATH, boLocalMirroredDigests],
      [BO_DEV_ENV_PATH, boDevMirroredDigests],
      [BO_DEV_LOCAL_ENV_PATH, boDevLocalMirroredDigests],
      [BO_PROD_ENV_PATH, boProdMirroredDigests],
      [BO_PROD_LOCAL_ENV_PATH, boProdLocalMirroredDigests],
    ])
    const allEnvFiles = [
      ENV_PATH,
      LOCAL_ENV_PATH,
      BO_ENV_PATH,
      BO_LOCAL_ENV_PATH,
      DEV_ENV_PATH,
      DEV_LOCAL_ENV_PATH,
      BO_DEV_ENV_PATH,
      BO_DEV_LOCAL_ENV_PATH,
      PROD_ENV_PATH,
      PROD_LOCAL_ENV_PATH,
      BO_PROD_ENV_PATH,
      BO_PROD_LOCAL_ENV_PATH,
    ]
    for (const filePath of allEnvFiles) {
      const fileDigests = mirroredDigestByFile.get(filePath)
      reconcileEnvOverrideInExistingFile(
        filePath,
        'BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN',
        'EGGY_BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN',
        explicitCliAllowCgnat,
        fileDigests
      )
      reconcileEnvOverrideInExistingFile(
        filePath,
        'BACKOFFICE_TAILSCALE_STRICT_EXACT_IP',
        'EGGY_BACKOFFICE_TAILSCALE_STRICT_EXACT_IP',
        explicitCliStrictExact,
        fileDigests
      )
    }
  }

  const vercelAllowCgnat = disallowCgnatAsnFlag
    ? '0'
    : allowCgnatAsnFlag
      ? '1'
      : explicitProcessCgnat === '0' || explicitProcessCgnat === '1'
        ? explicitProcessCgnat
        : prodAllowCgnat === '0' || prodAllowCgnat === '1'
          ? prodAllowCgnat
          : ''
  const vercelStrictExactIp = noStrictExactIpFlag
    ? '0'
    : strictExactIpFlag
      ? '1'
      : explicitProcessStrict === '0' || explicitProcessStrict === '1'
        ? explicitProcessStrict
        : prodStrictExactIp === '0' || prodStrictExactIp === '1'
          ? prodStrictExactIp
          : ''
  const vercelRawOwnerHash = pickFrom(vercelProdSources, 'BACKOFFICE_OWNER_PASSWORD_HASH')
  if (
    willSyncVercel &&
    !ownerBootstrapped &&
    vercelRawOwnerHash &&
    !vercelRawOwnerHash.startsWith('scrypt$')
  ) {
    throw new Error('Invalid BACKOFFICE_OWNER_PASSWORD_HASH: expected an scrypt$ password verifier.')
  }
  const vercelPickedOwnerHash = vercelRawOwnerHash.startsWith('scrypt$') ? vercelRawOwnerHash : ''
  const vercelPickedOwnerTotp = pickFrom(vercelProdSources, 'BACKOFFICE_OWNER_TOTP_SECRET_HEX')
  const vercelPickedOwnerId = pickFrom(vercelProdSources, 'BACKOFFICE_OWNER_ID')
  const canUseOwnerEnvForVercel =
    hasVercelUpstash || ownerEnvFileIsUpstash
      ? ownerBootstrapped &&
        !reusedExistingUpstashOwner &&
        hasVercelUpstash &&
        ownerEnvFileIsUpstash &&
        ownerEnvUpstashTarget === vercelUpstashTargetId &&
        vercelOwnerEnv.matches
      : !reusedExistingUpstashOwner && vercelOwnerEnv.matches
  const vercelResolvedOwnerHash =
    ownerBootstrapped && canUseOwnerEnvForVercel
      ? vercelOwnerEnv.hash || vercelPickedOwnerHash
      : vercelPickedOwnerHash || (canUseOwnerEnvForVercel ? vercelOwnerEnv.hash : '')
  const vercelResolvedOwnerTotp =
    ownerBootstrapped && canUseOwnerEnvForVercel
      ? vercelOwnerEnv.totp || vercelPickedOwnerTotp
      : vercelPickedOwnerTotp || (canUseOwnerEnvForVercel ? vercelOwnerEnv.totp : '')
  const vercelRawOwnerId =
    ownerBootstrapped && canUseOwnerEnvForVercel
      ? vercelOwnerEnv.id || vercelPickedOwnerId
      : vercelPickedOwnerId || (canUseOwnerEnvForVercel ? vercelOwnerEnv.id : '')
  const vercelResolvedOwnerId = validOwnerIdRe.test(vercelRawOwnerId) ? vercelRawOwnerId : ''
  const vercelEnvToSync = {
    NEXT_PUBLIC_BACKOFFICE_URL: vercelBackofficeUrl,
    BACKOFFICE_OWNER_EMAIL: vercelOwnerEmail,
    ...(vercelResolvedOwnerId ? { BACKOFFICE_OWNER_ID: vercelResolvedOwnerId } : {}),
    BACKOFFICE_SUPERADMIN_EMAILS: vercelOwnerEmail,
    BACKOFFICE_REQUIRE_VPN: '1',
    BACKOFFICE_VPN_HEADER_NAME: vercelVpnHeaderName,
    BACKOFFICE_VPN_HEADER_SECRET: vercelVpnHeaderSecret,
    BACKOFFICE_TAILSCALE_TAILNET: vercelTailnet,
    ...(vercelStrictExactIp ? { BACKOFFICE_TAILSCALE_STRICT_EXACT_IP: vercelStrictExactIp } : {}),
    ...(vercelOauthClientId ? { BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID: vercelOauthClientId } : {}),
    ...(vercelOauthSecret ? { BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET: vercelOauthSecret } : {}),
    ...(vercelApiKey ? { BACKOFFICE_TAILSCALE_API_KEY: vercelApiKey } : {}),
    ...(vercelResolvedOwnerHash ? { BACKOFFICE_OWNER_PASSWORD_HASH: vercelResolvedOwnerHash } : {}),
    ...(vercelResolvedOwnerTotp ? { BACKOFFICE_OWNER_TOTP_SECRET_HEX: vercelResolvedOwnerTotp } : {}),
    BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS: '1',
    ...(vercelAllowCgnat ? { BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN: vercelAllowCgnat } : {}),
  }
  const vercelNonProdAllowCgnat = disallowCgnatAsnFlag
    ? '0'
    : allowCgnatAsnFlag
      ? '1'
      : explicitProcessCgnat === '0' || explicitProcessCgnat === '1'
        ? explicitProcessCgnat
        : generalAllowCgnat === '0' || generalAllowCgnat === '1'
          ? generalAllowCgnat
          : ''
  const vercelNonProdStrictExactIp = noStrictExactIpFlag
    ? '0'
    : strictExactIpFlag
      ? '1'
      : explicitProcessStrict === '0' || explicitProcessStrict === '1'
        ? explicitProcessStrict
        : generalStrictExactIp === '0' || generalStrictExactIp === '1'
          ? generalStrictExactIp
          : ''
  const vercelNonProdEnvToSync = {
    ...(includeGeneralUrlInShared ? { NEXT_PUBLIC_BACKOFFICE_URL: backofficeUrl } : {}),
    ...(includeGeneralOwnerInShared
      ? {
          BACKOFFICE_OWNER_EMAIL: ownerEmail,
          BACKOFFICE_SUPERADMIN_EMAILS: ownerEmail,
        }
      : {}),
    ...(resolvedOwnerId ? { BACKOFFICE_OWNER_ID: resolvedOwnerId } : {}),
    BACKOFFICE_REQUIRE_VPN: '1',
    ...(includeGeneralVpnHeaderNameInShared ? { BACKOFFICE_VPN_HEADER_NAME: vpnHeaderName } : {}),
    ...(includeGeneralVpnSecretInShared ? { BACKOFFICE_VPN_HEADER_SECRET: vpnHeaderSecret } : {}),
    ...(includeGeneralTailnetInShared ? { BACKOFFICE_TAILSCALE_TAILNET: tailnet } : {}),
    ...(vercelNonProdStrictExactIp
      ? { BACKOFFICE_TAILSCALE_STRICT_EXACT_IP: vercelNonProdStrictExactIp }
      : {}),
    ...(oauthClientId ? { BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID: oauthClientId } : {}),
    ...(oauthSecret ? { BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET: oauthSecret } : {}),
    ...(apiKey ? { BACKOFFICE_TAILSCALE_API_KEY: apiKey } : {}),
    ...(resolvedOwnerHash ? { BACKOFFICE_OWNER_PASSWORD_HASH: resolvedOwnerHash } : {}),
    ...(resolvedOwnerTotp ? { BACKOFFICE_OWNER_TOTP_SECRET_HEX: resolvedOwnerTotp } : {}),
    BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS: '1',
    ...(vercelNonProdAllowCgnat
      ? { BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN: vercelNonProdAllowCgnat }
      : {}),
  }

  if (willSyncVercel && vercelSyncHelpers) {
    if (hasDistinctNonProdUpstash) {
      await vercelSyncHelpers.syncPairedUpstashToVercel(
        generalUpstashUrl,
        generalUpstashToken,
        ['preview', 'development'],
        hasVercelUpstash
      )
    }
    for (const [key, value] of Object.entries(vercelNonProdEnvToSync)) {
      if (!value) continue
      const isPlainKey = PLAIN_KEYS.has(key) || key.startsWith('NEXT_PUBLIC_')
      if (isPlainKey && vercelEnvToSync[key] === value) continue
      await upsertVercelSensitiveEnv({
        token: vercelToken,
        projectRef,
        teamId,
        key,
        value,
        targets: ['preview', 'development'],
      })
    }
    let prodUpstashCommitted = false
    try {
      if (hasVercelUpstash) {
        await vercelSyncHelpers.syncPairedUpstashToVercel(
          vercelUpstashUrl,
          vercelUpstashToken,
          ['production'],
          hasDistinctNonProdUpstash
        )
        prodUpstashCommitted = true
        syncedVercelKeys.push('UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN')
      }
      for (const [key, value] of Object.entries(vercelEnvToSync)) {
        if (!value) continue
        const isPlainKey = PLAIN_KEYS.has(key) || key.startsWith('NEXT_PUBLIC_')
        const sameAcrossAllTargets = isPlainKey && vercelNonProdEnvToSync[key] === value
        await upsertVercelSensitiveEnv({
          token: vercelToken,
          projectRef,
          teamId,
          key,
          value,
          targets: sameAcrossAllTargets ? ['production', 'preview', 'development'] : ['production'],
        })
        syncedVercelKeys.push(key)
      }
    } catch (prodSyncErr) {
      if (prodUpstashCommitted) {
        const baseMsg = prodSyncErr instanceof Error ? prodSyncErr.message : String(prodSyncErr)
        throw new Error(
          \`\${baseMsg} Production Upstash store binding was already updated before Production owner settings completed; withhold Production deployment until the Production Upstash store and owner settings are verified together on Vercel (or restore the previous Production Upstash binding).\`
        )
      }
      throw prodSyncErr
    }
  }

  const effectiveBackofficeUrl = willSyncVercel ? vercelBackofficeUrl : localActiveBackofficeUrl
  const effectiveOwnerEmail = willSyncVercel ? vercelOwnerEmail : localActiveOwnerEmail
  let liveProbe = null
  if (!dryRun && verifyLive && /^https?:\\/\\//i.test(effectiveBackofficeUrl)) {
    const cleanBase = effectiveBackofficeUrl.replace(/\\/+$/, '')
    const healthRes = await fetch(\`\${cleanBase}/api/health\`, {
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null)
    const loginRes = await fetch(\`\${cleanBase}/login\`, {
      redirect: 'manual',
      headers: { 'User-Agent': 'eggy-backoffice-probe/1.0' },
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null)
    liveProbe = {
      healthStatus: healthRes?.status ?? 0,
      unauthenticatedLoginStatus: loginRes?.status ?? 0,
      failClosedVerified: loginRes?.status === 403,
    }
  }

  const summary = {
    ok: true,
    brand: BRAND_NAME,
    dryRun,
    backofficeUrl: effectiveBackofficeUrl,
    ownerEmail: effectiveOwnerEmail,
    tailscale: tailscaleStatus,
    ownerBootstrapped,
    ownerEmailDelivered,
    syncedVercelKeys,
    liveProbe,
  }
  if (jsonMode) {
    console.log(JSON.stringify(summary, null, 2))
  } else {
    console.log(JSON.stringify(summary))
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})
`
}

export function buildBackofficeVpnModuleTs(): string {
  return `import { timingSafeEqual } from 'node:crypto'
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
    if (!/^\\d{1,3}$/.test(part)) return null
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
    clean = \`\${clean.slice(0, lastColon + 1)}\${hi}:\${lo}\`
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
  } else if (/^\\d{1,3}(?:\\.\\d{1,3}){3}:\\d+$/.test(clean)) {
    clean = clean.slice(0, clean.lastIndexOf(':'))
  }
  if (/^::ffff:\\d{1,3}(?:\\.\\d{1,3}){3}$/i.test(clean)) {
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
    return \`\${parts[0]}.\${parts[1]}.\${parts[2]}.x\`
  }
  const parts = norm.split(':').filter(Boolean)
  return \`\${parts.slice(0, 3).join(':') || '::'}:xxxx\`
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
  if (env.TRUST_CLOUDFLARE_PROXY === '1') {
    const cfIp = readHeaderValue(headers, 'cf-connecting-ip')?.split(',')[0]?.trim()
    return normalizeClientIp(cfIp)
  }
  if (env.TRUST_FLY_PROXY === '1' || Boolean(env.FLY_APP_NAME)) {
    const flyIp = readHeaderValue(headers, 'fly-client-ip')?.split(',')[0]?.trim()
    return normalizeClientIp(flyIp)
  }
  if (env.TRUST_PROXY === '1') {
    const realIp = readHeaderValue(headers, 'x-real-ip')?.split(',')[0]?.trim()
    const normReal = normalizeClientIp(realIp)
    if (normReal) return normReal
    const xff = readHeaderValue(headers, 'x-forwarded-for')
    if (xff) {
      const hops = xff
        .split(',')
        .map((s) => normalizeClientIp(s))
        .filter((s): s is string => Boolean(s))
      if (hops.length > 0) {
        const trustedHops = Math.max(1, Number(env.TRUSTED_PROXY_HOPS ?? 1) || 1)
        const idx = Math.max(0, hops.length - trustedHops)
        return hops[idx] ?? hops[0] ?? null
      }
    }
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

  const customCidrs = readEnvFallback(env, 'BACKOFFICE_VPN_ALLOWED_CIDRS', 'EGGY_BACKOFFICE_VPN_ALLOWED_CIDRS')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  const runtimeNodeEnv = String(env.NODE_ENV ?? '').trim().toLowerCase()
  const isHostedOrProd =
    runtimeNodeEnv === 'production' ||
    env.VERCEL === '1' ||
    Boolean(env.VERCEL_ENV?.trim()) ||
    Boolean(env.FLY_APP_NAME?.trim()) ||
    Boolean(env.RAILWAY_ENVIRONMENT?.trim()) ||
    Boolean(env.COOLIFY_FQDN?.trim()) ||
    Boolean(env.COOLIFY_CONTAINER_NAME?.trim())

  let hostIsLocal = false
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
    const rawHost = (readHeaderValue(request.headers, 'host') ?? '').trim().toLowerCase()
    const bareHost = rawHost.startsWith('[')
      ? rawHost.slice(0, rawHost.indexOf(']') + 1)
      : (rawHost.split(':')[0] ?? '')
    hostIsLocal =
      bareHost === 'localhost' ||
      bareHost === '127.0.0.1' ||
      bareHost === '::1' ||
      bareHost === '[::1]'
  }

  const checkLocalInterfaces =
    !env.NODE_TEST_CONTEXT ||
    env.BACKOFFICE_CHECK_LOCAL_VPN_INTERFACES === '1' ||
    env.EGGY_BACKOFFICE_CHECK_LOCAL_VPN_INTERFACES === '1'
  if (
    !isHostedOrProd &&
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

  for (const cidr of customCidrs) {
    if (ipMatchesCidr(clientIp, cidr)) {
      return { allowed: true, enforced: true, reason: 'allowed_cidr', clientIp, maskedClientIp }
    }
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
      cacheKey: \`4:\${o1}.\${o2}.\${o3}\`,
      hostname: \`\${o3}.\${o2}.\${o1}.origin.asn.cymru.com\`,
    }
  }
  const hex32 = parsed.value.toString(16).padStart(32, '0')
  const prefix12 = hex32.slice(0, 12)
  const reversed = prefix12.split('').reverse().join('.')
  return {
    cacheKey: \`6:\${prefix12}\`,
    hostname: \`\${reversed}.origin6.asn.cymru.com\`,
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
    const asnMatches = cols[0]?.match(/\\b\\d+\\b/g) || []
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
    if (/\\b(?:iphone|ipad|ipod)\\b/i.test(ua)) return 'ios'
    if (/\\b(?:macintosh|mac os x)\\b/i.test(ua)) return 'macos'
    if (/\\bwindows(?:\\s+nt|\\s+phone)?\\b/i.test(ua)) return 'windows'
    if (/\\bandroid\\b/i.test(ua)) return 'android'
    if (/\\b(?:linux|cros|x11|freebsd|openbsd)\\b/i.test(ua)) return 'linux'
  }
  return null
}

function parseCsvLowerSet(raw: string): Set<string> {
  const out = new Set<string>()
  for (const part of raw.split(/[\\s,;]+/)) {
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
      const ipKey = \`\${parsed.version}:\${parsed.value.toString(16)}\`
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
    const oauthCacheKey = \`\${creds.oauthClientId}\\0\${creds.oauthClientSecret}\`
    const cached = tailscaleOAuthTokenCache.get(oauthCacheKey)
    if (cached && cached.expiresAtMs > nowMs) {
      return { token: cached.accessToken, oauthCacheKey }
    }
    try {
      const res = await fetchFn(\`\${TAILSCALE_API_BASE}/oauth/token\`, {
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
        \`\${TAILSCALE_API_BASE}/tailnet/\${encodeURIComponent(creds.tailnet)}/devices?fields=all\`,
        {
          method: 'GET',
          headers: { Authorization: \`Bearer \${auth.token}\`, Accept: 'application/json' },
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
  headers: Headers | Record<string, string | string[] | undefined>,
  env: Record<string, string | undefined>,
  resolveTxtFn: ((hostname: string) => Promise<string[][]>) | null,
  nowMs: number
): Promise<'tailscale_control_plane_endpoint' | 'tailscale_control_plane_cgnat_asn' | null> {
  const ipKey = \`\${parsedClient.version}:\${parsedClient.value.toString(16)}\`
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
    if (!epBgp || epBgp.country !== clientBgp.country) continue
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
  ].join('\\0')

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
`
}

export function buildBackofficeBlueprintMarkdown(params: {
  brandName: string
  repoName: string
  presetCode: string
  defaultTheme: 'dark' | 'light'
  backofficeOrigin?: string
}): string {
  const origin = params.backofficeOrigin || 'http://localhost:3005'
  return `# Backoffice Operations Console Blueprint — ${params.brandName} (\`apps/backoffice\`)

> Generated by Eggy as the complete internal operations portal specification for **${params.brandName}** (\`${params.repoName}\`, local port \`3005\`, configured origin \`${origin}\`).

---

## 1. Mandatory Default Login Hierarchy (Passkey Primary + Google + Email & Password)

Every Backoffice \`/login\` page **MUST ALWAYS** ship with all 3 default login methods active out of the box (regardless of customer-facing OAuth selections in \`apps/web\`):

1. **Passkey (WebAuthn / FIDO2) — #1 Default Sign-In Method (Primary Button):**
   - Rendered at the **top** of the Backoffice login card with **primary button styling (\`variant="default"\`)**.
   - In 2FA/MFA step-up challenges, \`Verify with Passkey\` also uses \`variant="default"\` (primary) whenever a Passkey is registered.
2. **Google OAuth 2.0 + PKCE — #2 Sign-In Method (Non-Primary Button):**
   - Rendered second with **non-primary styling (\`variant="outline"\`)**.
3. **Email / Username + Password (\`scrypt\`) — #3 Sign-In Method (Non-Primary Submit Button):**
   - Rendered beneath a divider (\`or continue with email & password\`) with a \`Forgot password?\` link (\`/forgot\` -> \`/reset\`), and the submit button below the password field styled **non-primary (\`variant="secondary"\`)**.

---

## 2. 100% End-User Dashboard vs. Backoffice Auth/2FA/MFA Isolation & First-Time Owner Bootstrap

- **Strict Identity & Session Isolation (Even for the Same Owner Email):**
  - Backoffice staff accounts, sessions (\`bo_session\` / \`bo_mfa_pending\`), passwords, Passkeys, 2FA/MFA secrets, and 3-channel Phone OTP verifications are **100% isolated** from end-user Dashboard (\`apps/web\`) accounts.
  - Even if the project owner already signed up and configured 2FA/MFA or Passkeys in \`apps/web\` using the exact same email address, Backoffice requires its own separate credentials, 2FA/MFA enrollment, and Passkeys.
  - **Distinct Backoffice 2FA QR Code Issuer:** The TOTP provisioning URI (\`otpauth://totp/${encodeURIComponent(`${params.brandName} Backoffice`)}:<email>?...&issuer=${encodeURIComponent(`${params.brandName} Backoffice`)}\`) **MUST** explicitly label the account as **\`${params.brandName} Backoffice\`** when scanned in an authenticator app.
- **First-Time Owner Secure Generated Password & 4-Step Recommended Security Onboarding:**
  - **Storage Deployment Contract:** File-backed \`BACKOFFICE_STAFF_STORE_PATH\` (default \`.eggy-backoffice-staff.json\`) is strictly limited to a **single-host, single-PID-namespace local filesystem** (shared/network mounts and cross-container bind mounts are refused fail-closed). Multi-container, serverless, and multi-host deployments **MUST** configure \`UPSTASH_REDIS_REST_URL\` and \`UPSTASH_REDIS_REST_TOKEN\`.
  - Run \`pnpm backoffice:bootstrap-owner\` (\`node scripts/bootstrap-backoffice-owner.mjs\`) to provision the initial Superadmin Owner with a CSPRNG-generated temporary password (\`mustChangePassword: true\`), delivered securely via Resend email and gitignored \`chmod 0600\` \`.env.backoffice-owner.local\`.
  - After first login with the generated password, Backoffice guides the owner through the 4-step recommended onboarding checklist in exact order:
    1. **Change the Eggy-generated initial password**
    2. **Configure 3-channel Phone OTP (\`SMS + WhatsApp + Telegram\`)**
    3. **Enable 2FA / MFA Authenticator (\`${params.brandName} Backoffice\` QR + 10 Backup Recovery Codes)**
    4. **Register a Passkey (\`WebAuthn / FIDO2\`) for future 1-tap primary default login**

---

## 3. Full Staff Auth Security Parity & Zero-Trust VPN-Only Access Gate

- **Fail-Closed 2-Tier VPN-Only Gate (\`apps/backoffice/proxy.ts\` & \`evaluateBackofficeVpnAccessAsync\`):**
  - Blocks public non-VPN internet traffic with HTTP \`403\` (\`/vpn-required\` for browsers, JSON \`{ ok: false, error: "vpn_required" }\` for \`/api/*\`).
  - Supports **\`$0\` Serverless Tailscale Control-Plane Mode (Zero VPS / Zero Exit Node on Vercel)**:
    - Validates read-only Tailscale OAuth (\`devices:core:read\`, \`BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET\`) or API key against the Tailscale Control Plane with a **4-second snapshot cache TTL** (\`2s\` refresh debounce).
    - **Tier 1 (0ms, zero DNS):** Exact public STUN IPv4/IPv6 endpoint + strict **Per-OS Family Isolation** (\`macOS\`, \`iOS\`, \`Windows\`, \`Linux\`, \`Android\`) — disconnecting Tailscale on a laptop revokes access within 4 seconds even when a phone stays connected on the same Wi-Fi.
    - **Tier 2 (Opt-In CGNAT, Dual-SIM & IPv6 DNS64/NAT64 Continuity):** Privacy-preserving anonymized \`/24\` IPv4 and \`/48\` IPv6 BGP ASN + country prefix continuity (never transmitting host IP octets or \`/64\`/\`/128\` interface IDs over DNS), enabled via explicit opt-in \`BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN=1\` (or \`pnpm backoffice:provision --allow-cgnat-asn\`) ahead of mandatory Passkey/2FA + Staff RBAC for mobile/fiber CGNAT and IPv6 NAT64 gateways (and hard-disabled whenever \`BACKOFFICE_TAILSCALE_STRICT_EXACT_IP=1\`).
  - Also allows Tailscale overlay ranges (\`100.64.0.0/10\`, \`fd7a:115c:a1e0::/48\`), active local VPN tunnel interfaces (\`utun\`/\`wg\`/\`tailscale\` for local \`localhost:3005\` WebAuthn compatibility), WireGuard private RFC1918/ULA ranges, explicit \`BACKOFFICE_VPN_ALLOWED_CIDRS\` / \`BACKOFFICE_VPN_ALLOWED_IPS\`, or a constant-time \`x-backoffice-vpn-token\` (\`BACKOFFICE_VPN_HEADER_SECRET\`) tunnel header.
  - Keeps \`/api/health\`, \`/health\`, \`/terms\`, \`/privacy\`, \`/vpn-required\`, and static metadata routes reachable for uptime probes.
- **Complete 4-Method 2FA / MFA & Account Security:**
  - Supports **Passkey step-up**, **6-digit Authenticator App (TOTP)** with auto-verify, **3-Channel Phone OTP (\`WhatsApp + Telegram + SMS\`)**, **10 Backup Recovery Codes**, **Forgot/Reset Password (\`/forgot\`, \`/reset\`)**, and an in-console **Account Security** (\`security\`) staff tab.
- **Strict Private \`noindex\` SEO Shield:**
  - \`robots.ts\` disallows \`/\`, \`sitemap.ts\` returns \`[]\`, and \`next.config.ts\` emits \`X-Robots-Tag: noindex, nofollow, noarchive\`.

---

## 4. Turnkey Automated Backoffice + Tailscale Provisioning & Daily Usage Guide

Even if you have never used a VPN before, connecting and automating Backoffice takes less than 2 minutes with zero extra VPS cost:

### Option A (Recommended — \`$0\` Serverless Automated Setup): Tailscale Control-Plane OAuth
1. Create a free account at \`https://tailscale.com\` (sign in with Google or GitHub) and install the official **Tailscale** app on macOS, Windows, Linux, iOS, or Android.
2. In the Tailscale Admin Console (\`Settings -> OAuth clients\`), create a read-only OAuth client with **\`devices:core:read\`** scope and export \`TAILSCALE_OAUTH_CLIENT_SECRET\` (Eggy automatically derives \`client_id\` from the secret prefix).
3. Run **1 turnkey command**:
   - \`pnpm backoffice:provision --vercel --verify-live\` (or \`npx @eggysh/cli@latest vercel\` during cloud provisioning).
   - Eggy automatically verifies your Tailscale tailnet & connected devices, generates \`BACKOFFICE_VPN_HEADER_SECRET\`, bootstraps your Superadmin Owner (\`BACKOFFICE_OWNER_PASSWORD_HASH\`), delivers the First-Time Owner Access email via Resend, and syncs all secrets to Vercel as **Sensitive** environment variables.
4. **Daily Usage (Local & Production):**
   - **Connect Tailscale:** Open the Tailscale app and click **Connect** (or \`tailscale up\`). Both \`http://localhost:3005/login\` and your production Vercel \`https://backoffice.<domain>/login\` immediately unlock with **HTTP 200** — even on mobile CGNAT, Dual-SIM, or IPv6 DNS64/NAT64 networks, with **zero Exit Node VPS required**.
   - **Disconnect Tailscale:** Turning Tailscale OFF on your laptop re-locks Backoffice with **HTTP 403** within **4 seconds** (per-OS header matching filters out unspoofed cross-OS browsers on shared Wi-Fi/CGNAT; note that client \`Sec-CH-UA-Platform\`/\`User-Agent\` headers are a coarse pre-filter rather than cryptographic device authentication — strict device/staff isolation is enforced by mandatory Passkey/2FA + RBAC, cryptographic tunnel ingress, or \`BACKOFFICE_TAILSCALE_STRICT_EXACT_IP=1\`).
   - **Self-hosted VPS / Coolify:** You can alternatively install Tailscale on the VPS (\`curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up\`) and serve Backoffice privately via \`tailscale serve --bg 3005\` (zero public ports open).

### Option B (Self-Hosted Open-Source): WireGuard
1. Install the official **WireGuard** client app (macOS App Store, Windows, iOS, Android, or Linux \`wireguard-tools\`).
2. Deploy WireGuard on a private VPS (for example, \`wg-easy\` via Docker which provides a web UI to generate client \`.conf\` files and QR codes).
3. Import the \`.conf\` file (or scan the QR code on mobile) into the WireGuard app and click **Activate**.
4. Add your WireGuard VPS public IP to \`BACKOFFICE_VPN_ALLOWED_IPS\` (or allow your private subnet in \`BACKOFFICE_VPN_ALLOWED_CIDRS\`).

### Option C (Zero-Trust Cloud Proxy Without Static IPs): Cryptographic Tunnel Header
- Place Cloudflare Zero Trust Tunnel (\`cloudflared\`) or a private reverse proxy in front of \`apps/backoffice\` and inject the secret header configured in \`BACKOFFICE_VPN_HEADER_NAME\` + \`BACKOFFICE_VPN_HEADER_SECRET\` (verified in constant time).

---

## 5. Standardized Eggy UI Shell, Universal Scrollability & Operational Views

- **Design System Lock:** \`shadcn/ui\` preset \`${params.presetCode}\`, default theme \`${params.defaultTheme}\`, zero raw HTML controls or hardcoded Tailwind palettes.
- **Shell Invariants:**
  - Root \`apps/backoffice/app/layout.tsx\` applies \`has-data-[variant=inset]:bg-sidebar\` to **both** \`<html>\` and \`<body>\`.
  - Left \`<Sidebar variant="inset">\` contains **zero redundant \`Surfaces\` / \`Ecosystem\` groups** and **does not duplicate \`Account Security\` in the main navigation**; clicking the top-left Brand Mark navigates directly to the main Landing Page; bottom \`<SidebarFooter>\` holds the full-circle staff avatar + account dropdown (\`Account Security\`, Theme Toggle, Sign out) and \`v<version>\` + lowercase stage (hidden on \`PROD\`).
  - Top sticky \`<header className="... md:rounded-t-xl">\` inside \`<SidebarInset className="min-w-0">\` contains **zero environment/stage badges** and **zero Backoffice double naming** in the breadcrumb.
  - Default-collapsed (\`defaultOpen={false}\`) **Right Activity Sidebar** renders **Notifications** at the top and **AI Chat** (\`Soon\`) at the bottom, paired with \`<MobileRightActivityTrigger />\` in the header.
  - Standardized \`<SiteLegalFooter />\` renders across every page and error boundary (\`not-found.tsx\`, \`error.tsx\`, \`global-error.tsx\`) with \`Docs\`, \`Support\`, \`Status\`, \`Terms of Service\`, \`Privacy Policy\`, interactive \`Feedback\` modal (\`/api/feedback\`), and \`Cookie\` preferences (no \`Studio\` link).
  - Every data \`<Table>\` is wrapped in \`w-full min-w-0 max-w-full overflow-hidden rounded-xl border\` inside \`grid min-w-0 grid-cols-1\` parents so horizontal scrolling works cleanly without clipping.
- **Left-Sidebar Operations Views + Profile Menu \`Account Security\` (Zero Dummy Data & Strict Non-Primary Focus Hierarchy):**
  - Completed and passive badges (\`4 / 4 Complete\`, \`Done\`, \`3 / 3 Channels\`, \`Active (10/10 codes)\`, \`1 Registered\`, \`2FA Active\`, \`Inbound\`, \`Free\`) always use non-primary styling (\`secondary\` / \`outline\`); action buttons such as \`Verify via SMS / WhatsApp / Telegram\` use primary color (\`default\`) **only** when that channel or onboarding step is still incomplete.
  - All views display live operational records only (zero dummy customers, tickets, or incidents) and render clear explanations whenever a list or optional field is empty.
  1. \`Overview\` — KPI cards, plan distribution, and recent audit activity.
  2. \`Users & Subscriptions\` — Complete signed-up user directory showing profile photo, verified email & E.164 phone (\`WA\`/\`TG\`/\`SMS\`), GitHub handle & connected repository count, Free vs Paid plan tier, payment status, remaining subscription days, cookie consent status, client pagination, and slide-over User Detail \`<Sheet>\` with subscription/period/role controls.
  3. \`Staff & Access\` — Invite isolated Backoffice staff members by role (\`Support\`, \`Admin\`, \`Superadmin\`) with 24-char CSPRNG temporary credentials, 1-click \`#bo_setup=1\` setup links, role updates, invite resends, session revocation, and removal.
  4. \`Workspaces & Billing\` — Tenant workspaces/installations table and billing/seat override controls.
  5. \`Cookies & Consent\` — Real-time CJEU *Planet49* user cookie consents (\`eggy_cookie_consent\` with \`Sec-GPC: 1\` honoring), active first-party session cookies (\`app_session\` & \`bo_session\`), and zero-PII signed-out visitor consent receipts.
  6. \`Emails & Resend\` — Unified Resend inbound & outbound mailbox (\`RESEND_RECEIVING_API_KEY\` / \`RESEND_API_KEY\`) with smart Gmail detection (\`Open Thread in Gmail\` / \`Reply in Gmail\`) and automatic fallback to \`Resend Advanced Mode\` reply & compose.
  7. \`3rd-Party Alerts\` — Live third-party integration watchdog & historical provider alert reports cross-linked directly to categorized Backoffice tabs.
  8. \`Support Tickets\` — Customer support inbox with priority/status filters and reply actions.
  9. \`Status Incidents\` — Active incidents and scheduled maintenance windows.
  10. \`Broadcasts\` — System-wide in-app and email announcements.
  11. \`Audit Logs\` — Unified security, RBAC, billing, and auth audit explorer.
  - \`Account Security\` (accessed via the bottom-left Staff Profile menu or \`?tab=security\`) — Staff Passkey registration, 2FA TOTP + 10 Backup Recovery Codes (with Copy/Download save gate), 3-Channel Phone OTP (\`WhatsApp + Telegram + SMS\`), and Password management.
`
}

export function buildBackofficeScaffoldingBlocksTsx(params: {
  brandName: string
  iconImportSource?: string
}): string {
  const iconImport = params.iconImportSource ?? 'lucide-react'
  return `"use client"

import * as React from 'react'
import { ArrowRight, Fingerprint } from '${iconImport}'
import { Button } from '@workspace/ui/components/button'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import { Separator } from '@workspace/ui/components/separator'

export const BACKOFFICE_DEFAULT_LOGIN_METHODS = ['passkey', 'google', 'email-password'] as const

function GoogleMonoIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z" />
    </svg>
  )
}

/**
 * Canonical Backoffice default login block:
 * - #1 Passkey (WebAuthn): DEFAULT login method, PRIMARY button (variant="default").
 * - #2 Google OAuth: NON-primary button (variant="outline").
 * - #3 Email + Password: NON-primary submit button (variant="secondary").
 */
export function BackofficeDefaultLoginButtons({
  googleHref = '/api/auth/google',
  onPasskeySignIn,
  onPasswordSubmit,
  submitting = false,
  passkeySubmitting = false,
}: {
  googleHref?: string
  onPasskeySignIn: () => void | Promise<void>
  onPasswordSubmit: (credentials: { identifier: string; password: string }) => void | Promise<void>
  submitting?: boolean
  passkeySubmitting?: boolean
}) {
  const [identifier, setIdentifier] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [oauthRedirecting, setOauthRedirecting] = React.useState(false)

  React.useEffect(() => {
    const resetRedirect = () => setOauthRedirecting(false)
    window.addEventListener('pageshow', resetRedirect)
    return () => window.removeEventListener('pageshow', resetRedirect)
  }, [])

  const anyAuthBusy = submitting || passkeySubmitting || oauthRedirecting

  return (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      <Button
        type="button"
        variant="default"
        className="w-full"
        disabled={anyAuthBusy}
        onClick={() => void onPasskeySignIn()}
      >
        <Fingerprint className="h-4 w-4" />
        {passkeySubmitting ? 'Waiting for Passkey...' : 'Sign in with a Passkey'}
      </Button>

      <a
        href={googleHref}
        aria-disabled={anyAuthBusy || undefined}
        tabIndex={anyAuthBusy ? -1 : undefined}
        className={anyAuthBusy ? 'pointer-events-none block w-full opacity-50' : 'block w-full'}
        onClick={(e) => {
          if (anyAuthBusy) {
            e.preventDefault()
            return
          }
          setOauthRedirecting(true)
        }}
      >
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={anyAuthBusy}
        >
          <GoogleMonoIcon className="h-4 w-4" />
          {oauthRedirecting ? 'Redirecting to Google...' : 'Continue with Google'}
        </Button>
      </a>

      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <Separator className="flex-1" />
        <span>or continue with email &amp; password</span>
        <Separator className="flex-1" />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          void onPasswordSubmit({ identifier: identifier.trim(), password })
        }}
        className="grid min-w-0 grid-cols-1 gap-4"
      >
        <div className="grid min-w-0 content-start gap-1.5">
          <Label htmlFor="bo-login-id" className="min-h-5">
            Email or username
          </Label>
          <Input
            id="bo-login-id"
            type="text"
            autoComplete="username webauthn"
            required
            placeholder="ops@acme.example"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
          />
        </div>
        <div className="grid min-w-0 content-start gap-1.5">
          <Label htmlFor="bo-login-pw" className="min-h-5">
            Password
          </Label>
          <Input
            id="bo-login-pw"
            type="password"
            autoComplete="current-password"
            required
            placeholder="Enter staff password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <Button
          type="submit"
          variant="secondary"
          disabled={submitting || passkeySubmitting}
          className="w-full"
        >
          {submitting ? 'Signing in...' : 'Continue to Backoffice'}
          <ArrowRight className="h-4 w-4" />
        </Button>
      </form>
    </div>
  )
}
`
}

function buildBackofficeComponentsJson(shadcn: ShadcnUiConfiguration): string {
  return `${JSON.stringify(
    {
      $schema: 'https://ui.shadcn.com/schema.json',
      style: `${shadcn.base}-${shadcn.style}`,
      rsc: shadcn.template === 'next',
      tsx: true,
      tailwind: {
        config: '',
        css: '../../packages/ui/src/styles/globals.css',
        baseColor: shadcn.baseColor,
        cssVariables: true,
        prefix: '',
      },
      iconLibrary: shadcn.iconLibrary,
      rtl: shadcn.rtl,
      menuColor: shadcn.menuColor,
      menuAccent: shadcn.menuAccent,
      aliases: {
        components: '@/components',
        hooks: '@/hooks',
        lib: '@/lib',
        utils: '@workspace/ui/lib/utils',
        ui: '@workspace/ui/components',
      },
    },
    null,
    2
  )}\n`
}

export function buildRunnableBackofficeAppFiles(
  params: BackofficeScaffoldParams
): Array<[string, string]> {
  const brandName = params.brandName.trim() || 'Starter App'
  const backofficeTitle = `${brandName} Backoffice`
  const brandInitial = brandName.charAt(0).toUpperCase() || 'A'
  const defaultTheme = params.defaultTheme ?? 'dark'
  const iconPkgName = params.iconPackageName ?? 'lucide-react'
  const iconPkgVersion = params.iconPackageVersion ?? '^1.88.0'
  const iconImport = params.iconImportSource ?? 'lucide-react'
  const prodOrigin = params.prodOrigin || 'http://localhost:3000'
  const backofficeOrigin = params.backofficeOrigin || 'http://localhost:3005'
  const mainBranch = params.mainBranch || 'main'
  const devBranch = params.devBranch || 'dev'
  const hotfixBranch = params.hotfixBranch === null ? null : (params.hotfixBranch || 'hotfix')
  const htmlClass =
    defaultTheme === 'light'
      ? 'has-data-[variant=inset]:bg-sidebar'
      : 'dark has-data-[variant=inset]:bg-sidebar'

  const vercelDeploymentEnabled: Record<string, boolean> = {
    '*': false,
    [mainBranch]: true,
    [devBranch]: true,
    'release/*': true,
    ...(hotfixBranch ? { [`${hotfixBranch}/*`]: true } : {}),
  }

  return [
    [
      'scripts/bootstrap-backoffice-owner.mjs',
      buildBackofficeOwnerBootstrapScriptMjs({ brandName, backofficeOrigin }),
    ],
    [
      'scripts/provision-backoffice.mjs',
      buildBackofficeProvisionScriptMjs({
        brandName,
        repoName: params.repoName,
        backofficeOrigin,
      }),
    ],
    [
      'apps/backoffice/package.json',
      `${JSON.stringify(
        {
          name: 'backoffice',
          version: '0.1.0',
          private: true,
          type: 'module',
          scripts: {
            dev: 'next dev --port 3005',
            build: 'next build',
            start: 'next start --port 3005',
            typecheck: 'tsc --noEmit',
            test: 'node --test test/backoffice.test.mjs',
          },
          dependencies: {
            '@workspace/core': 'workspace:*',
            '@workspace/ui': 'workspace:*',
            [iconPkgName]: iconPkgVersion,
            next: '^16.4.6',
            react: '^19.3.1',
            'react-dom': '^19.3.1',
            'server-only': '^0.0.1',
          },
          devDependencies: {
            '@tailwindcss/postcss': '^4.1.0',
            '@types/node': '^24.0.0',
            '@types/react': '^19.0.0',
            '@types/react-dom': '^19.0.0',
            tailwindcss: '^4.1.0',
            typescript: '^5.8.2',
          },
        },
        null,
        2
      )}\n`,
    ],
    ['apps/backoffice/components.json', buildBackofficeComponentsJson(params.shadcn)],
    [
      'apps/backoffice/postcss.config.mjs',
      `export default {
  plugins: {
    '@tailwindcss/postcss': {}
  }
}
`,
    ],
    [
      'apps/backoffice/tsconfig.json',
      `${JSON.stringify(
        {
          compilerOptions: {
            target: 'ES2023',
            lib: ['dom', 'dom.iterable', 'esnext'],
            allowJs: false,
            skipLibCheck: true,
            strict: true,
            noEmit: true,
            esModuleInterop: true,
            module: 'esnext',
            moduleResolution: 'bundler',
            resolveJsonModule: true,
            isolatedModules: true,
            jsx: 'preserve',
            incremental: true,
            paths: {
              '@/*': ['./*'],
            },
          },
          include: ['next-env.d.ts', '**/*.ts', '**/*.tsx'],
          exclude: ['node_modules'],
        },
        null,
        2
      )}\n`,
    ],
    [
      'apps/backoffice/vercel.json',
      `${JSON.stringify(
        {
          $schema: 'https://openapi.vercel.sh/vercel.json',
          framework: 'nextjs',
          git: {
            deploymentEnabled: params.vercelDedupeBuilds
              ? { '*': false }
              : vercelDeploymentEnabled,
          },
        },
        null,
        2
      )}\n`,
    ],
    [
      'apps/backoffice/AGENTS.md',
      `@../../AGENTS.md
@../../eggy/DESIGN_SYSTEM.md
@../../eggy/NEXTJS_BEST_PRACTICES.md
@../../eggy/BACKOFFICE_BLUEPRINT.md

# Backoffice Application Rules (\`apps/backoffice\`)

1. **Mandatory Default Login Hierarchy:** Always keep **Passkey** (\`variant="default"\`, primary #1), **Google** (\`variant="outline"\`, non-primary #2), and **Email + Password** (\`variant="secondary"\`, non-primary #3 submit button) active by default on \`/login\`, plus 4-method MFA (Passkey, 2FA TOTP, WhatsApp/Telegram/SMS Phone OTP, Recovery Codes) and Forgot/Reset Password (\`/forgot\`, \`/reset\`).
2. **Zero-Trust VPN-Only Gate:** Preserve \`proxy.ts\` and \`evaluateBackofficeVpnAccess\` fail-closed HTTP \`403\` enforcement for public non-VPN traffic in hosted/production environments.
3. **Standardized Eggy Shell & Universal Scrollability:** Preserve \`has-data-[variant=inset]:bg-sidebar\` on \`<html>\` and \`<body>\`, zero env/stage badges and zero double naming in \`<header>\`, zero \`Surfaces\` group in Left \`<Sidebar>\`, top-left Brand -> Landing Page, default-collapsed Right Activity Sidebar (\`Notifications\` + \`AI Chat\`), standardized \`<SiteLegalFooter />\`, and anti-clipping \`<Table>\` wrappers.
4. **Verification & Local Auto-Commit:** Pass \`node scripts/verify-design-system.mjs\`, \`node scripts/verify-nextjs-best-practices.mjs\`, \`node scripts/verify-production-readiness.mjs\`, and \`pnpm test\`, then run \`eggy commit --check\` without pushing.
`,
    ],
    [
      'apps/backoffice/next.config.ts',
      `import type { NextConfig } from 'next'

const isDev = process.env.NODE_ENV !== 'production'
const RESOLVED_APP_VERSION = (
  process.env.APP_VERSION ||
  process.env.NEXT_PUBLIC_APP_VERSION ||
  'v0.0.1'
).trim()

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  env: {
    NEXT_PUBLIC_APP_VERSION: RESOLVED_APP_VERSION,
    APP_VERSION: RESOLVED_APP_VERSION,
  },
  transpilePackages: ['@workspace/ui', '@workspace/core'],
  images: {
    formats: ['image/avif', 'image/webp'],
  },
  experimental: {
    turbopackFileSystemCacheForDev: false,
    optimizePackageImports: [${JSON.stringify(iconPkgName)}],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          {
            key: 'Content-Security-Policy',
            value: \`default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com\${isDev ? " 'unsafe-eval'" : ''}; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https:; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'\`,
          },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-DNS-Prefetch-Control', value: 'off' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
        ],
      },
      {
        source: '/api/:path*',
        headers: [{ key: 'Cache-Control', value: 'no-store' }],
      },
    ]
  },
}

export default nextConfig
`,
    ],
    ['apps/backoffice/lib/vpn-access.ts', buildBackofficeVpnModuleTs()],
    [
      'apps/backoffice/lib/owner-onboarding-handoff.ts',
      `export const OWNER_SETUP_SESSION_STORAGE_KEY = 'eggy_bo_owner_setup_v1'
export const MAX_OWNER_SETUP_TTL_MS = 30 * 60 * 1000

export interface OwnerOnboardingSetupPayload {
  email: string
  tempPassword: string
  fromHash: boolean
}

export function parseOwnerSetupLocationHash(
  rawHash: string
): { email: string; tempPassword: string } | null {
  const clean = String(rawHash ?? '').trim().replace(/^#/, '')
  if (!clean) return null
  const params = new URLSearchParams(clean)
  if (params.get('bo_setup') !== '1') return null
  const email = (params.get('email') ?? '').trim()
  const tempPassword = (params.get('pw') ?? '').trim()
  if (email.length < 3 || email.length > 254 || !email.includes('@')) return null
  if (tempPassword.length < 8 || tempPassword.length > 128) return null
  return { email, tempPassword }
}

export function consumeOwnerSetupFromWindow(): OwnerOnboardingSetupPayload | null {
  if (typeof window === 'undefined') return null
  const now = Date.now()
  const parsedFromHash = parseOwnerSetupLocationHash(window.location.hash)
  if (parsedFromHash) {
    try {
      window.history.replaceState(
        null,
        '',
        \`\${window.location.pathname}\${window.location.search}\`
      )
    } catch {
      // Ignore restricted history state environments
    }
    try {
      window.sessionStorage.setItem(
        OWNER_SETUP_SESSION_STORAGE_KEY,
        JSON.stringify({
          email: parsedFromHash.email,
          tempPassword: parsedFromHash.tempPassword,
          capturedAt: now,
        })
      )
    } catch {
      // Ignore storage quota / privacy mode errors
    }
    return {
      email: parsedFromHash.email,
      tempPassword: parsedFromHash.tempPassword,
      fromHash: true,
    }
  }

  try {
    const raw = window.sessionStorage.getItem(OWNER_SETUP_SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as {
      email?: unknown
      tempPassword?: unknown
      capturedAt?: unknown
    }
    const email = typeof parsed.email === 'string' ? parsed.email.trim() : ''
    const tempPassword =
      typeof parsed.tempPassword === 'string' ? parsed.tempPassword.trim() : ''
    const capturedAt = typeof parsed.capturedAt === 'number' ? parsed.capturedAt : 0
    if (
      !email ||
      !email.includes('@') ||
      tempPassword.length < 8 ||
      now - capturedAt > MAX_OWNER_SETUP_TTL_MS
    ) {
      window.sessionStorage.removeItem(OWNER_SETUP_SESSION_STORAGE_KEY)
      return null
    }
    return { email, tempPassword, fromHash: false }
  } catch {
    return null
  }
}

export function clearOwnerSetupHandoff(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.removeItem(OWNER_SETUP_SESSION_STORAGE_KEY)
  } catch {
    // Ignore storage cleanup errors
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to legacy selection fallback
    }
  }
  if (typeof document === 'undefined') return false
  try {
    const el = document.createElement('textarea')
    el.value = text
    el.setAttribute('readonly', '')
    el.style.position = 'fixed'
    el.style.opacity = '0'
    el.style.pointerEvents = 'none'
    document.body.appendChild(el)
    el.select()
    const copied = document.execCommand('copy')
    document.body.removeChild(el)
    return copied
  } catch {
    return false
  }
}
`,
    ],
    [
      'apps/backoffice/lib/site-config.ts',
      `export type RuntimeStageLabel = 'LOCAL' | 'DEV' | 'STG' | 'HOT' | 'PROD'

export const BRAND_NAME = ${JSON.stringify(brandName)}
export const SITE_NAME = ${JSON.stringify(backofficeTitle)}
export const APP_VERSION = (
  process.env.NEXT_PUBLIC_APP_VERSION ||
  process.env.APP_VERSION ||
  'v0.0.1'
).trim()

export const BACKOFFICE_DEFAULT_LOGIN_METHODS = [
  'passkey',
  'google',
  'email-password',
] as const

export function resolveRuntimeStageLabel(host?: string | null): RuntimeStageLabel {
  const rawHost = String(host ?? '').trim().toLowerCase()
  const rawEnv = String(
    process.env.APP_ENV || process.env.NEXT_PUBLIC_APP_ENV || process.env.NODE_ENV || 'development'
  )
    .trim()
    .toLowerCase()
  if (rawHost.includes('localhost') || rawHost.includes('127.0.0.1') || rawEnv === 'development') {
    return 'LOCAL'
  }
  if (rawHost.includes('-dev.') || rawHost.startsWith('dev.') || rawEnv === 'dev') return 'DEV'
  if (rawHost.includes('-stg.') || rawHost.startsWith('stg.') || rawEnv === 'staging') return 'STG'
  if (rawHost.includes('-hot.') || rawHost.startsWith('hot.') || rawEnv === 'hotfix') return 'HOT'
  return 'PROD'
}

export function resolveBackofficeOrigin(): string {
  const configured = String(
    process.env.NEXT_PUBLIC_BACKOFFICE_URL || process.env.BACKOFFICE_URL || ''
  ).trim()
  if (configured.startsWith('https://') || configured.startsWith('http://')) {
    return configured.replace(/\\/+$/, '')
  }
  return ${JSON.stringify(backofficeOrigin)}
}

/**
 * Top-left Brand Mark click ALWAYS navigates to the main application Landing Page.
 */
export function resolveMainLandingUrl(): string {
  const configured = String(
    process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || ''
  ).trim()
  if (configured.startsWith('https://') || configured.startsWith('http://')) {
    return configured.replace(/\\/+$/, '')
  }
  return ${JSON.stringify(prodOrigin)}
}

function resolveSiblingSurfaceOrigin(
  surface: 'docs' | 'support' | 'status',
  explicitEnv: string | undefined,
  localPort: number,
  stageOrHost?: RuntimeStageLabel | string
): string {
  const configured = String(explicitEnv ?? '').trim()
  if (configured.startsWith('https://') || configured.startsWith('http://')) {
    return configured.replace(/\\/+$/, '')
  }
  const stage =
    stageOrHost === 'LOCAL' ||
    stageOrHost === 'DEV' ||
    stageOrHost === 'STG' ||
    stageOrHost === 'HOT' ||
    stageOrHost === 'PROD'
      ? stageOrHost
      : resolveRuntimeStageLabel(stageOrHost)
  if (stage === 'LOCAL') {
    return \`http://localhost:\${localPort}\`
  }
  try {
    const main = new URL(${JSON.stringify(prodOrigin)})
    const rootHost = main.hostname.replace(/^(?:www|app|docs|support|status|backoffice)(?:-(?:dev|stg|hot))?\\./i, '')
    const stageSuffix =
      stage === 'DEV' ? '-dev' : stage === 'STG' ? '-stg' : stage === 'HOT' ? '-hot' : ''
    return \`\${main.protocol}//\${surface}\${stageSuffix}.\${rootHost}\`
  } catch {
    return \`http://localhost:\${localPort}\`
  }
}

function joinSurfacePath(origin: string, pathAndHash = '/'): string {
  const raw = String(pathAndHash ?? '').trim()
  if (!raw || raw === '/') return origin
  if (raw.startsWith('#')) return \`\${origin}/\${raw}\`
  return \`\${origin}\${raw.startsWith('/') ? raw : \`/\${raw}\`}\`
}

export function resolveDocsUrl(
  pathAndHash = '/',
  stageOrHost?: RuntimeStageLabel | string
): string {
  return joinSurfacePath(
    resolveSiblingSurfaceOrigin(
      'docs',
      process.env.NEXT_PUBLIC_DOCS_URL || process.env.DOCS_URL,
      3002,
      stageOrHost
    ),
    pathAndHash
  )
}

export function resolveSupportUrl(
  pathAndHash = '/',
  stageOrHost?: RuntimeStageLabel | string
): string {
  return joinSurfacePath(
    resolveSiblingSurfaceOrigin(
      'support',
      process.env.NEXT_PUBLIC_SUPPORT_URL || process.env.SUPPORT_URL,
      3003,
      stageOrHost
    ),
    pathAndHash
  )
}

export function resolveStatusUrl(
  pathAndHash = '/',
  stageOrHost?: RuntimeStageLabel | string
): string {
  return joinSurfacePath(
    resolveSiblingSurfaceOrigin(
      'status',
      process.env.NEXT_PUBLIC_STATUS_URL || process.env.STATUS_URL,
      3004,
      stageOrHost
    ),
    pathAndHash
  )
}
`,
    ],
    [
      'apps/backoffice/lib/backoffice-types.ts',
      `export type StaffRole = 'user' | 'support' | 'admin' | 'superadmin'
export type PlanTier = 'free' | 'pro' | 'enterprise'
export type PaymentStatus = 'free' | 'active' | 'trialing' | 'past_due' | 'canceled'
export type PhoneOtpChannel = 'whatsapp' | 'telegram' | 'sms'

export interface BackofficeViewer {
  authenticated: boolean
  authorized: boolean
  role: StaffRole
  user: {
    id: string
    name: string
    username: string
    email: string
    avatarUrl?: string | null
    mustChangePassword: boolean
    totpIssuer: string
    totpOtpAuthUri: string
    passkeys: Array<{ id: string; label: string; createdAt: string; credentialId?: string }>
    totpEnabled: boolean
    recoveryCodesRemaining: number
    phoneE164: string
    verifiedPhoneChannels: PhoneOtpChannel[]
  } | null
}

export interface BackofficeUserRow {
  id: string
  name: string
  username: string
  email: string
  avatarUrl?: string | null
  emailVerified: boolean
  phoneNumber: string | null
  phoneVerifiedChannels: PhoneOtpChannel[]
  githubLogin: string | null
  connectedReposCount: number
  connectedRepositories: Array<{ fullName: string; visibility: 'public' | 'private' }>
  plan: PlanTier
  isPaidPlan: boolean
  paymentStatus: PaymentStatus
  currentPeriodEnd: string | null
  subscriptionRemainingDays: number | null
  role: StaffRole
  activeSessionsCount: number
  totpEnabled: boolean
  passkeysCount: number
  cookieConsent?: {
    confirmed: boolean
    preferences: boolean
    analytics: boolean
    gpcHonored: boolean
    updatedAt: string | null
  } | null
  createdAt: string
}

export interface BackofficeWorkspaceRow {
  id: string
  name: string
  ownerHandle: string
  plan: PlanTier
  seatLimit: number
  connectedReposCount: number
  suspended: boolean
}

export interface BackofficeTicketRow {
  id: string
  subject: string
  requesterEmail: string
  priority: 'low' | 'normal' | 'high' | 'urgent'
  status: 'open' | 'in_progress' | 'resolved'
  createdAt: string
}

export interface BackofficeIncidentRow {
  id: string
  title: string
  severity: 'minor' | 'major' | 'critical'
  status: 'investigating' | 'monitoring' | 'resolved'
  updatedAt: string
}

export interface BackofficeAuditRow {
  id: string
  actorEmail: string
  action: string
  target: string
  createdAt: string
}

export interface BackofficeStaffRow {
  id: string
  name: string
  username: string
  email: string
  avatarUrl?: string | null
  role: StaffRole
  mustChangePassword: boolean
  totpEnabled: boolean
  passkeysCount: number
  phoneVerifiedChannels?: PhoneOtpChannel[]
  activeSessionsCount?: number
  createdAt: string
}

export interface BackofficeEmailRow {
  id: string
  direction: 'inbound' | 'outbound'
  from: string
  to: string[]
  cc?: string[]
  replyTo?: string[]
  subject: string
  status: string
  messageId?: string | null
  providerLabel: string
  gmailMode: 'direct_thread' | 'compose_via_gmail' | 'resend_only'
  gmailThreadUrl: string | null
  gmailReplyUrl: string | null
  resendDashboardUrl: string
  bodyPreview: string
  createdAt: string
}

export interface BackofficeThirdPartyAlertRow {
  id: string
  providerLabel: string
  category: string
  severity: 'critical' | 'warning' | 'info' | 'healthy'
  title: string
  summary: string
  linkedTab: 'emails' | 'workspaces' | 'incidents' | 'tickets' | 'users' | 'audit'
  linkedTabLabel: string
  emailId: string | null
  gmailThreadUrl: string | null
  createdAt: string
}

export interface BackofficeThirdPartyWatchdogRow {
  id: string
  name: string
  category: string
  configured: boolean
  state: 'healthy' | 'standby' | 'warning'
  detail: string
  consoleUrl: string
  linkedTab: 'emails' | 'workspaces' | 'incidents' | 'tickets' | 'users' | 'audit'
  linkedTabLabel: string
}

export interface BackofficeCookieConsentRow {
  userId: string
  name: string
  email: string
  confirmed: boolean
  preferences: boolean
  analytics: boolean
  gpcHonored: boolean
  surface: string
  browserSummary: string | null
  updatedAt: string | null
}

export interface BackofficeActiveSessionCookieRow {
  id: string
  cookieName: 'app_session' | 'bo_session'
  realm: 'web' | 'backoffice'
  actorName: string
  actorEmail: string
  browserSummary: string | null
  ipMasked: string | null
  createdAt: string
  expiresAt: string
}

export interface BackofficeCookieReceiptRow {
  id: string
  actorType: 'user' | 'visitor'
  actorLabel: string
  surface: string
  preferences: boolean
  analytics: boolean
  gpcHonored: boolean
  browserSummary: string | null
  recordedAt: string
}

export interface BackofficeSnapshot {
  users: BackofficeUserRow[]
  staff: BackofficeStaffRow[]
  workspaces: BackofficeWorkspaceRow[]
  cookies: BackofficeCookieConsentRow[]
  cookieSessions: BackofficeActiveSessionCookieRow[]
  cookieReceipts: BackofficeCookieReceiptRow[]
  emails: BackofficeEmailRow[]
  alerts: BackofficeThirdPartyAlertRow[]
  watchdogServices: BackofficeThirdPartyWatchdogRow[]
  tickets: BackofficeTicketRow[]
  incidents: BackofficeIncidentRow[]
  audits: BackofficeAuditRow[]
  notifications: Array<{ id: string; title: string; message: string; read: boolean }>
}

export function createInitialBackofficeSnapshot(): BackofficeSnapshot {
  return {
    users: [],
    staff: [],
    workspaces: [],
    cookies: [],
    cookieSessions: [],
    cookieReceipts: [],
    emails: [],
    alerts: [],
    watchdogServices: [],
    tickets: [],
    incidents: [],
    audits: [],
    notifications: [],
  }
}
`,
    ],
    [
      'apps/backoffice/lib/backoffice-session-server.ts',
      `import 'server-only'
import { spawnSync } from 'node:child_process'
import {
  createHash,
  createHmac,
  createPublicKey,
  randomBytes,
  randomUUID,
  timingSafeEqual,
  verify as verifyCryptoSignature,
} from 'node:crypto'
import { resolveMx as dnsResolveMx } from 'node:dns/promises'
import {
  chmodSync,
  closeSync,
  constants as fsConstants,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  statSync,
  statfsSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer as createNetServer } from 'node:net'
import { hostname } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { cache } from 'react'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import {
  generateNumericOtpCode,
  generateRecoveryCodes,
  generateTotpSecretHex,
  hashPasswordScrypt,
  hashRecoveryCode,
  isSameOriginRequest,
  signHmacSessionToken,
  verifyHmacSessionToken,
  verifyPasswordScrypt,
  verifyTotpCode,
} from '@workspace/core'
import {
  createInitialBackofficeSnapshot,
  type BackofficeActiveSessionCookieRow,
  type BackofficeAuditRow,
  type BackofficeCookieConsentRow,
  type BackofficeCookieReceiptRow,
  type BackofficeEmailRow,
  type BackofficeSnapshot,
  type BackofficeStaffRow,
  type BackofficeThirdPartyAlertRow,
  type BackofficeThirdPartyWatchdogRow,
  type BackofficeUserRow,
  type BackofficeViewer,
  type PhoneOtpChannel,
  type StaffRole,
} from './backoffice-types'
import { resolveBackofficeOrigin, SITE_NAME } from './site-config'

export const BACKOFFICE_SESSION_COOKIE = 'bo_session'
export const BACKOFFICE_MFA_COOKIE = 'bo_mfa_pending'
export const BACKOFFICE_PHONE_ENROLL_COOKIE = 'bo_phone_enroll'
export const BACKOFFICE_OAUTH_PKCE_COOKIE = 'bo_oauth_pkce'
export const BACKOFFICE_PASSKEY_CHALLENGE_COOKIE = 'bo_passkey_chal'
export const BACKOFFICE_TOTP_ISSUER = SITE_NAME
const EPHEMERAL_SECRET = randomBytes(32).toString('hex')
function resolveBackofficeWorkspaceRoot(startDir: string): string {
  const norm = resolve(startDir)
  if (basename(norm) === 'backoffice' && basename(dirname(norm)) === 'apps') {
    return resolve(norm, '..', '..')
  }
  return norm
}

function resolveBackofficeRealWithTail(targetPath: string): string {
  let cur = resolve(targetPath)
  const tail: string[] = []
  while (!existsSync(cur)) {
    const parent = dirname(cur)
    if (parent === cur) break
    tail.unshift(basename(cur))
    cur = parent
  }
  const realBase = existsSync(cur) ? realpathSync(cur) : cur
  return tail.length > 0 ? join(realBase, ...tail) : realBase
}

function hasInRepoSymlinkComponent(rootDir: string, targetPath: string): boolean {
  const absRoot = resolve(rootDir)
  const absTarget = resolve(targetPath)
  const normSep = (p: string) => (process.platform === 'win32' ? p.replace(/\\\\/g, '/') : p)
  const lexRel = normSep(relative(absRoot, absTarget))
  if (!lexRel || lexRel === '.' || lexRel === '..' || lexRel.startsWith('../') || isAbsolute(lexRel)) {
    return false
  }
  let cur = absRoot
  for (const seg of lexRel.split('/')) {
    if (!seg || seg === '.') continue
    cur = join(cur, seg)
    try {
      if (lstatSync(cur).isSymbolicLink()) return true
    } catch {
      break
    }
  }
  return false
}

function assertStaffStoreExcludedFromDockerContext(rootDir: string, storePath: string): void {
  const hasPathEntry = (p: string): boolean => {
    if (existsSync(p)) return true
    try {
      lstatSync(p)
      return true
    } catch {
      return false
    }
  }
  const dockerfilePath = join(rootDir, 'Dockerfile')
  const overrideDockerignorePath = join(rootDir, 'Dockerfile.dockerignore')
  const rootDockerignorePath = join(rootDir, '.dockerignore')
  const useOverrideIgnore = hasPathEntry(overrideDockerignorePath)
  const dockerignorePath = useOverrideIgnore ? overrideDockerignorePath : rootDockerignorePath
  const dockerignoreLabel = useOverrideIgnore ? 'Dockerfile.dockerignore' : '.dockerignore'
  if (!hasPathEntry(dockerfilePath) && !useOverrideIgnore && !hasPathEntry(rootDockerignorePath)) return
  const realRoot = resolveBackofficeRealWithTail(rootDir)
  const realParent = resolveBackofficeRealWithTail(dirname(storePath))
  const writeDest = join(realParent, basename(storePath))
  const normSep = (p: string) => (process.platform === 'win32' ? p.replace(/\\\\/g, '/') : p)
  const rel = normSep(relative(realRoot, writeDest))
  if (rel === '' || rel === '.') {
    throw new Error('BACKOFFICE_STAFF_STORE_PATH must not resolve to the repository root.')
  }
  let leafIsSymlink = false
  try {
    leafIsSymlink = lstatSync(storePath).isSymbolicLink()
  } catch {
    leafIsSymlink = false
  }
  const isInsideContext = rel !== '..' && !rel.startsWith('../') && !isAbsolute(rel)
  if ((isInsideContext && leafIsSymlink) || hasInRepoSymlinkComponent(rootDir, storePath)) {
    throw new Error(
      'BACKOFFICE_STAFF_STORE_PATH must not traverse or target a symbolic link inside the Docker build context; configure the real path directly.'
    )
  }
  if (!isInsideContext) return
  if (!existsSync(dockerignorePath)) {
    throw new Error(
      \`Refusing to write Backoffice staff store inside Docker build context ('\${rel}') without a \${dockerignoreLabel} excluding '\${rel}' and '\${rel}.*'.\`
    )
  }
  if (/[\\r\\n*?[\\]\\\\^]/.test(rel) || rel.startsWith('!') || rel.startsWith('#') || rel.trim() !== rel) {
    throw new Error(
      \`Refusing to write Backoffice staff store inside Docker build context ('\${rel}') because the path cannot be safely excluded in \${dockerignoreLabel}.\`
    )
  }
  const rules = readFileSync(dockerignorePath, 'utf8')
    .split(/\\r?\\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
  const buildGlobDp = (
    p: string,
    s: string
  ): { dp: boolean[][]; pChars: string[]; sChars: string[] } => {
    const pChars = Array.from(p)
    const sChars = Array.from(s)
    const dp: boolean[][] = Array.from({ length: pChars.length + 1 }, () =>
      new Array<boolean>(sChars.length + 1).fill(false)
    )
    dp[0]![0] = true
    for (let i = 1; i <= pChars.length; i += 1) {
      if (pChars[i - 1] === '*') dp[i]![0] = dp[i - 1]![0]!
    }
    for (let i = 1; i <= pChars.length; i += 1) {
      for (let j = 1; j <= sChars.length; j += 1) {
        if (pChars[i - 1] === '*') {
          dp[i]![j] = dp[i - 1]![j]! || dp[i]![j - 1]!
        } else if (pChars[i - 1] === '?' || pChars[i - 1] === sChars[j - 1]) {
          dp[i]![j] = dp[i - 1]![j - 1]!
        }
      }
    }
    return { dp, pChars, sChars }
  }
  const matchSegExact = (p: string, s: string): boolean => {
    const { dp, pChars, sChars } = buildGlobDp(p, s)
    return dp[pChars.length]![sChars.length]!
  }
  const matchSegAnySidecar = (p: string, prefix: string): boolean => {
    const { dp, pChars, sChars } = buildGlobDp(p, prefix)
    for (let k = 0; k < pChars.length; k += 1) {
      if (dp[k]![sChars.length]) return true
    }
    return Boolean(dp[pChars.length]![sChars.length] && pChars[pChars.length - 1] === '*')
  }
  const matchSegAllSidecars = (p: string, prefix: string): boolean => {
    const { dp, pChars, sChars } = buildGlobDp(p, prefix)
    for (let k = 1; k <= pChars.length; k += 1) {
      if (pChars[k - 1] === '*' && dp[k]![sChars.length]) {
        let restAllStars = true
        for (let r = k; r < pChars.length; r += 1) {
          if (pChars[r] !== '*') {
            restAllStars = false
            break
          }
        }
        if (restAllStars) return true
      }
    }
    return false
  }
  const parseDockerignoreRuleSegments = (
    rawPat: string
  ): { status: 'empty' | 'unsupported' | 'ok'; patSegs: string[] } => {
    if (!rawPat) return { status: 'empty', patSegs: [] }
    if (rawPat.includes('[') || rawPat.includes(']') || rawPat.includes('\\\\') || rawPat.includes('^')) {
      return { status: 'unsupported', patSegs: [] }
    }
    const patSegs: string[] = []
    for (const seg of rawPat.replace(/^\\/+|\\/+$/g, '').split('/')) {
      if (!seg || seg === '.') continue
      if (seg === '..') {
        if (patSegs.length === 0) return { status: 'unsupported', patSegs: [] }
        patSegs.pop()
        continue
      }
      patSegs.push(seg)
    }
    if (patSegs.length === 0) return { status: 'unsupported', patSegs: [] }
    if (patSegs.some((seg) => seg.includes('**') && seg !== '**')) {
      return { status: 'unsupported', patSegs: [] }
    }
    return { status: 'ok', patSegs }
  }
  const buildSegDp = (patSegs: string[], relSegs: string[]): boolean[][] => {
    const pLen = patSegs.length
    const m = relSegs.length
    const segDp: boolean[][] = Array.from({ length: pLen + 1 }, () =>
      new Array<boolean>(m + 1).fill(false)
    )
    segDp[0]![0] = true
    for (let a = 1; a <= pLen; a += 1) {
      for (let b = 0; b <= m; b += 1) {
        if (patSegs[a - 1] === '**') {
          segDp[a]![b] = segDp[a - 1]![b]! || (b > 0 && segDp[a]![b - 1]!)
        } else if (b > 0 && segDp[a - 1]![b - 1]) {
          segDp[a]![b] = matchSegExact(patSegs[a - 1]!, relSegs[b - 1]!)
        }
      }
    }
    return segDp
  }
  const relSegs = rel.split('/').filter(Boolean)
  const m = relSegs.length
  let storeExcluded = false
  let sidecarsExcluded = false
  for (const rawRule of rules) {
    let invert = false
    let body = rawRule.trim()
    if (body.startsWith('!')) {
      invert = true
      body = body.slice(1).trim()
    }
    if (!body) continue
    const preParsed = parseDockerignoreRuleSegments(body)
    if (preParsed.status === 'empty') continue
    if (preParsed.status === 'unsupported') {
      if (invert || body.includes('!')) {
        storeExcluded = false
        sidecarsExcluded = false
      }
      continue
    }
    const effectiveRule = invert ? \`!\${preParsed.patSegs.join('/')}\` : preParsed.patSegs.join('/')
    if (effectiveRule.startsWith('!')) {
      const parsed = parseDockerignoreRuleSegments(effectiveRule.slice(1).trim())
      if (parsed.status === 'empty') continue
      if (parsed.status === 'unsupported') {
        storeExcluded = false
        sidecarsExcluded = false
        continue
      }
      const { patSegs } = parsed
      const pLen = patSegs.length
      const segDp = buildSegDp(patSegs, relSegs)
      let matchesException = false
      for (let b = 1; b <= m; b += 1) {
        if (segDp[pLen]![b]) {
          matchesException = true
          break
        }
      }
      if (!matchesException) {
        const lastPat = patSegs[pLen - 1]!
        if (lastPat !== '**' && segDp[pLen - 1]![m - 1] && matchSegAnySidecar(lastPat, \`\${relSegs[m - 1]!}.\`)) {
          matchesException = true
        }
      }
      if (matchesException) {
        storeExcluded = false
        sidecarsExcluded = false
      }
      continue
    }
    const { patSegs } = preParsed
    const pLen = patSegs.length
    const segDp = buildSegDp(patSegs, relSegs)
    const lastPat = patSegs[pLen - 1]!
    const isTrailingGlobstar = lastPat === '**'
    let matchesAncestorDir = false
    if (isTrailingGlobstar) {
      if (pLen === 1) {
        matchesAncestorDir = true
      } else {
        for (let b = 1; b < m; b += 1) {
          if (segDp[pLen - 1]![b]) {
            matchesAncestorDir = true
            break
          }
        }
      }
    } else {
      for (let b = 1; b < m; b += 1) {
        if (segDp[pLen]![b]) {
          matchesAncestorDir = true
          break
        }
      }
    }
    const coversStore = matchesAncestorDir || (!isTrailingGlobstar && Boolean(segDp[pLen]![m]))
    const coversAllSidecars =
      matchesAncestorDir ||
      (!isTrailingGlobstar && Boolean(segDp[pLen - 1]![m - 1]) && matchSegAllSidecars(lastPat, \`\${relSegs[m - 1]!}.\`))
    if (coversStore) storeExcluded = true
    if (coversAllSidecars) sidecarsExcluded = true
  }
  const covered = m > 0 && storeExcluded && sidecarsExcluded
  if (!covered) {
    throw new Error(
      \`Refusing to write Backoffice staff store inside Docker build context ('\${rel}') because \${dockerignoreLabel} does not exclude '\${rel}' and '\${rel}.*'.\`
    )
  }
}

const WORKSPACE_ROOT = resolveBackofficeWorkspaceRoot(process.cwd())
const STAFF_STORE_PATH = resolve(
  WORKSPACE_ROOT,
  (process.env.BACKOFFICE_STAFF_STORE_PATH ?? '').trim() || '.eggy-backoffice-staff.json'
)
const WEBAUTHN_STORE_PATH = \`\${STAFF_STORE_PATH}.webauthn.json\`
const MFA_STATE_STORE_PATH = \`\${STAFF_STORE_PATH}.mfa.json\`
const BOOTSTRAP_COMMIT_MARKER_PATH = \`\${STAFF_STORE_PATH}.commit.json\`
const OWNER_BOOTSTRAP_ENV_PATH = join(WORKSPACE_ROOT, '.env.backoffice-owner.local')
const TELEMETRY_STORE_PATH = join(WORKSPACE_ROOT, '.eggy-platform-telemetry.json')

function isPendingBootstrapMarkerError(err: unknown): boolean {
  return err instanceof Error && err.message.includes('ERR_PENDING_BOOTSTRAP_')
}

export function resolveBackofficeSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim() ?? ''
  if (configured.length >= 32) return configured
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET (>= 32 chars) must be set in production.')
  }
  return EPHEMERAL_SECRET
}

interface StaffWebAuthnPasskeyRecord {
  id: string
  label: string
  createdAt: string
  credentialId: string
  publicKeySpkiBase64: string
  signCount: number
  accountEmail?: string
  accountCreatedAt?: string
}

interface StaffAccountRecord {
  id: string
  name: string
  username: string
  email: string
  avatarUrl?: string | null
  role: StaffRole
  passwordHash: string
  mustChangePassword: boolean
  totpIssuer: string
  passkeys: Array<{
    id: string
    label: string
    createdAt: string
    credentialId?: string
    publicKeySpkiBase64?: string
    signCount?: number
  }>
  totpEnabled: boolean
  totpSecretHex: string
  totpLastUsedStep?: number | null
  recoveryCodeHashes: string[]
  phoneE164: string
  verifiedPhoneChannels: PhoneOtpChannel[]
  createdAt: string
}

interface ActiveBackofficeSessionMeta {
  sid: string
  staffId: string
  createdAt: string
  expiresAt: string
  mfaVerified?: boolean
}

interface SharedPlatformTelemetryFile {
  users?: Array<{
    id: string
    name: string
    username: string
    email: string
    avatarUrl?: string | null
    phoneNumber?: string | null
    phoneVerifiedChannels?: PhoneOtpChannel[]
    totpEnabled?: boolean
    passkeysCount?: number
    createdAt?: string
  }>
  consents?: Record<
    string,
    {
      userId: string
      name: string
      email: string
      confirmed: boolean
      preferences: boolean
      analytics: boolean
      gpcHonored: boolean
      surface: string
      browserSummary: string | null
      updatedAt: string | null
    }
  >
  sessions?: BackofficeActiveSessionCookieRow[]
  receipts?: BackofficeCookieReceiptRow[]
}

function normalizeStaffRecord(
  parsed: Partial<StaffAccountRecord>,
  fallbackId = 'bo_owner_01'
): StaffAccountRecord {
  return {
    id: parsed.id || fallbackId,
    name: parsed.name || 'Project Owner',
    username: parsed.username || 'owner',
    email: (parsed.email || 'ops@acme.example').trim().toLowerCase(),
    avatarUrl:
      typeof parsed.avatarUrl === 'string' && parsed.avatarUrl.trim()
        ? parsed.avatarUrl.trim()
        : null,
    role: parsed.role || 'superadmin',
    passwordHash:
      parsed.passwordHash || hashPasswordScrypt(randomBytes(18).toString('base64url')),
    mustChangePassword: parsed.mustChangePassword !== false,
    totpIssuer: parsed.totpIssuer || BACKOFFICE_TOTP_ISSUER,
    passkeys: Array.isArray(parsed.passkeys) ? parsed.passkeys : [],
    totpEnabled: Boolean(parsed.totpEnabled),
    totpSecretHex: parsed.totpSecretHex || generateTotpSecretHex(),
    totpLastUsedStep:
      typeof parsed.totpLastUsedStep === 'number' && Number.isInteger(parsed.totpLastUsedStep)
        ? parsed.totpLastUsedStep
        : null,
    recoveryCodeHashes: Array.isArray(parsed.recoveryCodeHashes)
      ? parsed.recoveryCodeHashes
      : [],
    phoneE164: parsed.phoneE164 || '',
    verifiedPhoneChannels: Array.isArray(parsed.verifiedPhoneChannels)
      ? parsed.verifiedPhoneChannels
      : [],
    createdAt: parsed.createdAt || new Date().toISOString(),
  }
}

function loadOrInitStaffAccounts(): StaffAccountRecord[] {
  if (!hasUpstashStaffStore() && existsSync(STAFF_STORE_PATH)) {
    try {
      const parsed = JSON.parse(readFileSync(STAFF_STORE_PATH, 'utf8')) as
        | Partial<StaffAccountRecord>
        | { staff?: Partial<StaffAccountRecord>[] }
        | Partial<StaffAccountRecord>[]
      if (Array.isArray(parsed)) {
        const list = parsed
          .filter((item) => Boolean(item?.email && item?.passwordHash))
          .map((item, idx) => normalizeStaffRecord(item, \`bo_staff_\${idx + 1}\`))
        if (list.length > 0) return list
      } else if (parsed && typeof parsed === 'object' && 'staff' in parsed && Array.isArray(parsed.staff)) {
        const list = parsed.staff
          .filter((item) => Boolean(item?.email && item?.passwordHash))
          .map((item, idx) => normalizeStaffRecord(item, \`bo_staff_\${idx + 1}\`))
        if (list.length > 0) return list
      } else if (parsed && typeof parsed === 'object' && 'email' in parsed && parsed.email && parsed.passwordHash) {
        return [normalizeStaffRecord(parsed)]
      }
    } catch {
      // Fallback to isolated in-memory bootstrap account when file is unreadable
    }
  }
  const envOwnerEmail = (
    process.env.BACKOFFICE_OWNER_EMAIL ||
    String(process.env.BACKOFFICE_SUPERADMIN_EMAILS ?? '').split(',')[0] ||
    ''
  )
    .trim()
    .toLowerCase()
  const envPasswordHash = String(process.env.BACKOFFICE_OWNER_PASSWORD_HASH ?? '').trim()
  const envTotpSecret = String(process.env.BACKOFFICE_OWNER_TOTP_SECRET_HEX ?? '').trim()
  const rawEnvOwnerId = String(process.env.BACKOFFICE_OWNER_ID ?? '').trim()
  const envOwnerId = /^bo_(?!.*__)[A-Za-z0-9-](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9-])?$/.test(rawEnvOwnerId) ? rawEnvOwnerId : ''
  if (envOwnerEmail || envPasswordHash.startsWith('scrypt$')) {
    return [
      normalizeStaffRecord({
        ...(envOwnerId ? { id: envOwnerId } : {}),
        email: envOwnerEmail || 'ops@acme.example',
        ...(envPasswordHash.startsWith('scrypt$') ? { passwordHash: envPasswordHash } : {}),
        ...(envTotpSecret ? { totpSecretHex: envTotpSecret } : {}),
      }),
    ]
  }
  return [normalizeStaffRecord({})]
}

const revokedStaffBeforeMs = new Map<string, number>()
const revokedSessionIds = new Set<string>()
const removedStaffIds = new Set<string>()
let staffStoreWritable = false

function evictRevokedLocalSessions(): void {
  for (const [sid, meta] of activeSessions.entries()) {
    const revokedAt = revokedStaffBeforeMs.get(meta.staffId)
    const createdAtMs = Date.parse(meta.createdAt)
    if (
      revokedSessionIds.has(sid) ||
      removedStaffIds.has(meta.staffId) ||
      (revokedAt !== undefined && Number.isFinite(createdAtMs) && createdAtMs <= revokedAt)
    ) {
      activeSessions.delete(sid)
    }
  }
}

function applySerializedStaffSnapshot(parsed: unknown): void {
  if (!parsed || typeof parsed !== 'object') return
  const obj = parsed as {
    staff?: Partial<StaffAccountRecord>[]
    removedStaffIds?: string[]
    revokedStaffBefore?: Record<string, number>
    revokedSessionIds?: string[]
  }
  if (Array.isArray(obj.removedStaffIds)) {
    removedStaffIds.clear()
    for (const id of obj.removedStaffIds) {
      if (typeof id === 'string' && id) removedStaffIds.add(id)
    }
  }
  if (Array.isArray(obj.staff)) {
    const loadedStaff: StaffAccountRecord[] = []
    for (const item of obj.staff) {
      if (!item?.email || !item?.passwordHash) continue
      const normalized = normalizeStaffRecord(item)
      if (removedStaffIds.has(normalized.id)) continue
      loadedStaff.push(normalized)
    }
    if (loadedStaff.length > 0) {
      staffAccounts.splice(0, staffAccounts.length, ...loadedStaff)
    }
  }
  if (removedStaffIds.size > 0 && staffAccounts.length > 1) {
    const filtered = staffAccounts.filter((s) => !removedStaffIds.has(s.id))
    if (filtered.length > 0) {
      staffAccounts.splice(0, staffAccounts.length, ...filtered)
    }
  }
  if (obj.revokedStaffBefore && typeof obj.revokedStaffBefore === 'object') {
    for (const [staffId, ts] of Object.entries(obj.revokedStaffBefore)) {
      if (typeof ts === 'number' && Number.isFinite(ts)) {
        const prev = revokedStaffBeforeMs.get(staffId) ?? 0
        if (ts > prev) revokedStaffBeforeMs.set(staffId, ts)
      }
    }
  }
  if (Array.isArray(obj.revokedSessionIds)) {
    for (const sid of obj.revokedSessionIds) {
      if (typeof sid === 'string' && sid) revokedSessionIds.add(sid)
    }
  }
  const nowMs = Date.now()
  const rawConsumedMfa = (obj as { consumedMfaChallenges?: Record<string, unknown> })
    .consumedMfaChallenges
  if (rawConsumedMfa && typeof rawConsumedMfa === 'object') {
    for (const [chalId, rawExp] of Object.entries(rawConsumedMfa)) {
      if (chalId && typeof rawExp === 'number' && Number.isFinite(rawExp) && rawExp > nowMs) {
        const prev = consumedMfaChallenges.get(chalId) ?? 0
        if (rawExp > prev) consumedMfaChallenges.set(chalId, rawExp)
      }
    }
  }
  const rawReceipts = (
    obj as {
      consumedRecoveryReceipts?: Record<
        string,
        { staffId?: unknown; codeHash?: unknown; sid?: unknown; expiresAtMs?: unknown }
      >
    }
  ).consumedRecoveryReceipts
  if (rawReceipts && typeof rawReceipts === 'object') {
    consumedRecoveryReceipts.clear()
    for (const [chalId, rec] of Object.entries(rawReceipts)) {
      if (
        chalId &&
        rec &&
        typeof rec.staffId === 'string' &&
        !removedStaffIds.has(rec.staffId) &&
        typeof rec.codeHash === 'string' &&
        typeof rec.sid === 'string' &&
        typeof rec.expiresAtMs === 'number' &&
        rec.expiresAtMs > nowMs
      ) {
        consumedRecoveryReceipts.set(chalId, {
          staffId: rec.staffId,
          codeHash: rec.codeHash,
          sid: rec.sid,
          expiresAtMs: rec.expiresAtMs,
        })
      }
    }
  }
  for (const [chalId, rec] of consumedRecoveryReceipts.entries()) {
    if (rec.expiresAtMs <= nowMs || removedStaffIds.has(rec.staffId)) {
      consumedRecoveryReceipts.delete(chalId)
    }
  }
  const rawResetJtis = (obj as { usedPasswordResetJtis?: Record<string, unknown> })
    .usedPasswordResetJtis
  if (rawResetJtis && typeof rawResetJtis === 'object') {
    for (const [jti, rawExp] of Object.entries(rawResetJtis)) {
      if (jti && typeof rawExp === 'number' && Number.isFinite(rawExp) && rawExp > nowMs) {
        const prev = usedPasswordResetJtis.get(jti) ?? 0
        if (rawExp > prev) usedPasswordResetJtis.set(jti, rawExp)
      }
    }
  }
  evictRevokedLocalSessions()
}

function hasUpstashStaffStore(): boolean {
  return Boolean(
    process.env.UPSTASH_REDIS_REST_URL?.trim() && process.env.UPSTASH_REDIS_REST_TOKEN?.trim()
  )
}

function resolveValidatedRuntimeUpstashBaseUrl(): string | null {
  const rawUrl = process.env.UPSTASH_REDIS_REST_URL?.trim() ?? ''
  const rawToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ?? ''
  if (!rawUrl || !rawToken) return null
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return null
  }
  const bareHost = parsed.hostname.replace(/^\\[|\\]$/g, '').toLowerCase()
  const isLoopback = bareHost === 'localhost' || bareHost === '127.0.0.1' || bareHost === '::1'
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    return null
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return null
  }
  return rawUrl.replace(/\\/+$/, '')
}

function hasDurableStaffStore(): boolean {
  return (
    hasUpstashStaffStore() ||
    staffStoreWritable ||
    existsSync(STAFF_STORE_PATH) ||
    existsSync(WEBAUTHN_STORE_PATH)
  )
}

function computeStaffCredTag(account: StaffAccountRecord): string {
  return createHmac('sha256', resolveBackofficeSecret())
    .update(\`\${account.id}:\${account.passwordHash}:\${account.role}\`)
    .digest('hex')
    .slice(0, 16)
}

function parseRedisHashPairs(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (Array.isArray(raw)) {
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const k = String(raw[i] ?? '')
      const v = String(raw[i + 1] ?? '')
      if (k) out[k] = v
    }
  } else if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (k && typeof v === 'string') out[k] = v
    }
  }
  return out
}

async function runUpstashPipeline(
  commands: unknown[][]
): Promise<{ ok: boolean; results: Array<{ result?: unknown; error?: string }> }> {
  const base = resolveValidatedRuntimeUpstashBaseUrl()
  if (!base || commands.length === 0) {
    return { ok: false, results: [] }
  }
  try {
    const res = await fetch(\`\${base}/pipeline\`, {
      method: 'POST',
      headers: {
        Authorization: \`Bearer \${process.env.UPSTASH_REDIS_REST_TOKEN!.trim()}\`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(commands),
      redirect: 'error',
      signal: AbortSignal.timeout(4_000),
    })
    if (!res.ok) return { ok: false, results: [] }
    const results = (await res.json().catch(() => null)) as Array<{
      result?: unknown
      error?: string
    }> | null
    if (!Array.isArray(results) || results.length !== commands.length) {
      return { ok: false, results: [] }
    }
    if (results.some((item) => Boolean(item?.error))) {
      return { ok: false, results }
    }
    return { ok: true, results }
  } catch {
    return { ok: false, results: [] }
  }
}

const STAFF_MUTATION_LUA = \`
local accountsKey = KEYS[1]
local removedKey = KEYS[2]
local revokedBeforeKey = KEYS[3]
local revokedSidsKey = KEYS[4]

local function checkType(k, expected)
  local t = redis.call('TYPE', k)
  local name = type(t) == 'table' and t['ok'] or t
  return name == 'none' or name == expected
end

local function encodeCleanStaffRecord(rec, emptySentinel)
  for _, arrField in ipairs({ 'passkeys', 'recoveryCodeHashes', 'verifiedPhoneChannels' }) do
    if type(rec[arrField]) ~= 'table' or next(rec[arrField]) == nil then
      rec[arrField] = { emptySentinel }
    end
  end
  local encoded = cjson.encode(rec)
  local sentinelJson = cjson.encode({ emptySentinel })
  local escapedPattern = string.gsub(sentinelJson, '([%^%$%(%)%%%.%[%]%*%+%-%?])', '%%%1')
  return string.gsub(encoded, escapedPattern, '[]')
end

local function encodeCleanArray(arr, emptySentinel)
  if type(arr) ~= 'table' or next(arr) == nil then
    return '[]'
  end
  return cjson.encode(arr)
end

local function releaseMfaAttemptKeys(acctKey, chalKey)
  if acctKey and acctKey ~= '' then
    local curAcct = tonumber(redis.call('GET', acctKey)) or 0
    if curAcct <= 1 then
      redis.call('DEL', acctKey)
    else
      redis.call('DECR', acctKey)
    end
  end
  if chalKey and chalKey ~= '' then
    local curChal = tonumber(redis.call('GET', chalKey)) or 0
    if curChal <= 1 then
      redis.call('DEL', chalKey)
    else
      redis.call('DECR', chalKey)
    end
  end
end

local function setMonotonicCutoff(revKey, id, rawCutoff)
  if not rawCutoff or rawCutoff == '' then return end
  local nextTs = tonumber(rawCutoff)
  if not nextTs or nextTs <= 0 then return end
  local prevTs = tonumber(redis.call('HGET', revKey, id)) or 0
  if nextTs > prevTs then
    redis.call('HSET', revKey, id, rawCutoff)
  end
end

if not checkType(accountsKey, 'hash') or not checkType(removedKey, 'set') or not checkType(revokedBeforeKey, 'hash') or not checkType(revokedSidsKey, 'set') then
  return redis.error_reply('ERR_STAFF_STORE_KEY_TYPE_MISMATCH')
end

local op = ARGV[1]
local staffId = ARGV[2]
local payload = ARGV[3]
local cutoffMs = ARGV[4]
local emailCheck = ARGV[5]

local function verifyActorAndResolveRole(fallbackRole, actorId, actorHash, actorStoredRole, actorAllowSuper, actorSid, actorIssuedRaw, bootstrapOwnerId, bootstrapBaselineRaw)
  if not actorId or actorId == '' then
    return true, (fallbackRole ~= '' and fallbackRole or 'superadmin')
  end
  if redis.call('SISMEMBER', removedKey, actorId) == 1 then
    return false, 'ERR_AUTH_STALE'
  end
  if actorSid and actorSid ~= '' and redis.call('SISMEMBER', revokedSidsKey, actorSid) == 1 then
    return false, 'ERR_AUTH_STALE'
  end
  local actorCutoff = tonumber(redis.call('HGET', revokedBeforeKey, actorId)) or 0
  local actorIssued = tonumber(actorIssuedRaw) or 0
  if actorIssued > 0 and actorIssued <= actorCutoff then
    return false, 'ERR_AUTH_STALE'
  end
  local actorRaw = redis.call('HGET', accountsKey, actorId)
  local liveStoredRole = actorStoredRole
  if actorRaw and actorRaw ~= '' then
    local okAct, actRec = pcall(cjson.decode, actorRaw)
    if not okAct or type(actRec) ~= 'table' then
      return false, 'ERR_AUTH_STALE'
    end
    if actorHash ~= '' and actRec['passwordHash'] ~= actorHash then
      return false, 'ERR_AUTH_STALE'
    end
    if actorStoredRole ~= '' and actRec['role'] ~= actorStoredRole then
      return false, 'ERR_AUTH_STALE'
    end
    if type(actRec['role']) == 'string' then
      liveStoredRole = actRec['role']
    end
  elseif bootstrapOwnerId ~= '' and actorId == bootstrapOwnerId then
    if bootstrapBaselineRaw and bootstrapBaselineRaw ~= '' then
      local okBase, baseRec = pcall(cjson.decode, bootstrapBaselineRaw)
      if not okBase or type(baseRec) ~= 'table' then
        return false, 'ERR_AUTH_STALE'
      end
      if actorHash ~= '' and baseRec['passwordHash'] ~= actorHash then
        return false, 'ERR_AUTH_STALE'
      end
      if actorStoredRole ~= '' and baseRec['role'] ~= actorStoredRole then
        return false, 'ERR_AUTH_STALE'
      end
      if type(baseRec['role']) == 'string' then
        liveStoredRole = baseRec['role']
      end
    elseif actorStoredRole ~= '' and actorStoredRole ~= 'superadmin' then
      return false, 'ERR_AUTH_STALE'
    else
      liveStoredRole = 'superadmin'
    end
  else
    return false, 'ERR_AUTH_STALE'
  end
  local effRole = (actorAllowSuper == '1') and 'superadmin' or liveStoredRole
  if effRole ~= 'admin' and effRole ~= 'superadmin' then
    return false, 'ERR_AUTH_STALE'
  end
  return true, effRole
end

if op == 'invite' then
  local okActor, effActorRole = verifyActorAndResolveRole(
    ARGV[6] or '',
    ARGV[7] or '',
    ARGV[8] or '',
    ARGV[9] or '',
    ARGV[10] or '0',
    ARGV[11] or '',
    ARGV[12] or '0',
    ARGV[13] or '',
    ARGV[14] or ''
  )
  if not okActor then
    return redis.error_reply(effActorRole)
  end
  local okInv, invRec = pcall(cjson.decode, payload)
  if okInv and type(invRec) == 'table' and invRec['role'] == 'superadmin' and effActorRole ~= 'superadmin' then
    return redis.error_reply('ERR_SUPERADMIN_REQUIRED')
  end
  if emailCheck and emailCheck ~= '' then
    local targetEmail = string.lower(emailCheck)
    local existing = redis.call('HVALS', accountsKey)
    for _, raw in ipairs(existing) do
      local ok, decoded = pcall(cjson.decode, raw)
      if ok and type(decoded) == 'table' and type(decoded['email']) == 'string' then
        if string.lower(decoded['email']) == targetEmail then
          return redis.error_reply('ERR_DUPLICATE_STAFF_EMAIL')
        end
      end
    end
  end
  redis.call('HSET', accountsKey, staffId, payload)
  redis.call('SREM', removedKey, staffId)
elseif op == 'upsert_account' then
  if redis.call('SISMEMBER', removedKey, staffId) == 1 then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local patchMode = ARGV[5]
  local expectedHash = ARGV[6] or ''
  local expectedRole = ARGV[7] or ''
  local authSid = ARGV[8] or ''
  local authIssued = tonumber(ARGV[9]) or 0
  local bootstrapId = ARGV[10] or ''
  local bootstrapBaselineJson = ARGV[11] or ''
  local existingRaw = redis.call('HGET', accountsKey, staffId)
  local okIn, incomingRec = pcall(cjson.decode, payload)
  if not okIn or type(incomingRec) ~= 'table' then
    return redis.error_reply('ERR_STAFF_RECORD_CORRUPT')
  end
  local liveRec = nil
  if existingRaw and existingRaw ~= '' then
    local okLive, parsedLive = pcall(cjson.decode, existingRaw)
    if not okLive or type(parsedLive) ~= 'table' then
      return redis.error_reply('ERR_STAFF_RECORD_CORRUPT')
    end
    liveRec = parsedLive
  elseif bootstrapId ~= '' and staffId == bootstrapId and bootstrapBaselineJson ~= '' then
    local okBase, parsedBase = pcall(cjson.decode, bootstrapBaselineJson)
    if not okBase or type(parsedBase) ~= 'table' then
      return redis.error_reply('ERR_STAFF_RECORD_CORRUPT')
    end
    liveRec = parsedBase
  else
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  if patchMode == 'replace_password' or patchMode == 'replace_totp' then
    if expectedHash ~= '' and (liveRec['passwordHash'] ~= expectedHash or (expectedRole ~= '' and liveRec['role'] ~= expectedRole)) then
      return redis.error_reply('ERR_AUTH_STALE')
    end
    if authSid ~= '' and redis.call('SISMEMBER', revokedSidsKey, authSid) == 1 then
      return redis.error_reply('ERR_AUTH_STALE')
    end
    local curCutoff = tonumber(redis.call('HGET', revokedBeforeKey, staffId)) or 0
    if authIssued > 0 and authIssued <= curCutoff then
      return redis.error_reply('ERR_AUTH_STALE')
    end
  end
  if patchMode == 'replace_role' then
    local actorRoleArg = ARGV[12] or ''
    local actorIdArg = ARGV[13] or ''
    if actorIdArg ~= '' and actorIdArg == staffId then
      return redis.error_reply('ERR_SELF_ROLE_CHANGE')
    end
    local okActor, effActorRole = verifyActorAndResolveRole(
      actorRoleArg,
      actorIdArg,
      ARGV[14] or '',
      ARGV[15] or '',
      ARGV[16] or '0',
      ARGV[17] or '',
      ARGV[18] or '0',
      bootstrapId,
      bootstrapBaselineJson
    )
    if not okActor then
      return redis.error_reply(effActorRole)
    end
    local curTargetRole = type(liveRec['role']) == 'string' and liveRec['role'] or ''
    local nextRole = incomingRec['role']
    if effActorRole ~= 'superadmin' and (curTargetRole == 'superadmin' or nextRole == 'superadmin') then
      return redis.error_reply('ERR_SUPERADMIN_REQUIRED')
    end
    if nextRole ~= 'admin' and nextRole ~= 'superadmin' then
      local remainingAdmins = 0
      local allEntries = redis.call('HGETALL', accountsKey)
      local bootstrapInHash = false
      for i = 1, #allEntries, 2 do
        local eid = allEntries[i]
        local eraw = allEntries[i + 1]
        if eid == bootstrapId then bootstrapInHash = true end
        if eid ~= staffId and redis.call('SISMEMBER', removedKey, eid) == 0 then
          local okE, recE = pcall(cjson.decode, eraw)
          if okE and type(recE) == 'table' and (recE['role'] == 'admin' or recE['role'] == 'superadmin') then
            remainingAdmins = remainingAdmins + 1
          end
        end
      end
      if bootstrapId ~= '' and not bootstrapInHash and bootstrapId ~= staffId and redis.call('SISMEMBER', removedKey, bootstrapId) == 0 then
        remainingAdmins = remainingAdmins + 1
      end
      if remainingAdmins < 1 then
        return redis.error_reply('ERR_CANNOT_REMOVE_LAST_ADMIN')
      end
    end
  end
  if patchMode == 'replace_totp' then
    local expectedTotpSecret = ARGV[12] or ''
    local expectedTotpFlag = ARGV[13] or ''
    if expectedTotpFlag ~= '' then
      local liveTotpFlag = liveRec['totpEnabled'] == true and '1' or '0'
      if liveTotpFlag ~= expectedTotpFlag then
        return redis.error_reply('ERR_AUTH_STALE')
      end
    end
    if expectedTotpSecret ~= '' then
      local liveTotpSecret = type(liveRec['totpSecretHex']) == 'string' and liveRec['totpSecretHex'] or ''
      if liveTotpSecret ~= expectedTotpSecret then
        return redis.error_reply('ERR_AUTH_STALE')
      end
    end
    local matchedTotpStep = tonumber(ARGV[14])
    if matchedTotpStep then
      local prevTotpStep = tonumber(liveRec['totpLastUsedStep'])
      if prevTotpStep and matchedTotpStep <= prevTotpStep then
        return redis.error_reply('ERR_TOTP_STEP_REPLAY')
      end
    end
    if (ARGV[15] or '') == '1' then
      local liveChans = type(liveRec['verifiedPhoneChannels']) == 'table' and #liveRec['verifiedPhoneChannels'] or 0
      local livePhone = (liveChans > 0 and type(liveRec['phoneE164']) == 'string') and liveRec['phoneE164'] or ''
      local liveLegacyPks = type(liveRec['passkeys']) == 'table' and #liveRec['passkeys'] or 0
      local liveWaCount = 0
      local waKey = KEYS[5]
      if waKey and waKey ~= '' and checkType(waKey, 'hash') then
        local liveWaRaw = redis.call('HGET', waKey, staffId)
        if liveWaRaw and liveWaRaw ~= '' then
          local okW, parsedW = pcall(cjson.decode, liveWaRaw)
          if okW and type(parsedW) == 'table' then liveWaCount = #parsedW end
        end
      end
      if livePhone ~= '' or liveLegacyPks > 0 or liveWaCount > 0 then
        return redis.error_reply('ERR_AUTH_STALE')
      end
    end
    if incomingRec['totpEnabled'] == false and (ARGV[16] or '') == '1' then
      local liveChans = type(liveRec['verifiedPhoneChannels']) == 'table' and #liveRec['verifiedPhoneChannels'] or 0
      local livePhone = (liveChans > 0 and type(liveRec['phoneE164']) == 'string') and liveRec['phoneE164'] or ''
      local liveLegacyPks = type(liveRec['passkeys']) == 'table' and #liveRec['passkeys'] or 0
      local liveWaCount = 0
      local waKey = KEYS[5]
      if waKey and waKey ~= '' and checkType(waKey, 'hash') then
        local liveWaRaw = redis.call('HGET', waKey, staffId)
        if liveWaRaw and liveWaRaw ~= '' then
          local okW, parsedW = pcall(cjson.decode, liveWaRaw)
          if okW and type(parsedW) == 'table' then liveWaCount = #parsedW end
        end
      end
      if livePhone == '' and liveLegacyPks == 0 and liveWaCount == 0 then
        return redis.error_reply('ERR_COARSE_VPN_FACTOR_REQUIRED')
      end
    end
    liveRec['totpEnabled'] = incomingRec['totpEnabled']
    liveRec['totpSecretHex'] = incomingRec['totpSecretHex']
    liveRec['recoveryCodeHashes'] = incomingRec['recoveryCodeHashes']
    if incomingRec['totpEnabled'] == true and matchedTotpStep then
      liveRec['totpLastUsedStep'] = matchedTotpStep
    else
      liveRec['totpLastUsedStep'] = cjson.null
    end
  elseif patchMode == 'replace_password' then
    liveRec['passwordHash'] = incomingRec['passwordHash']
    liveRec['mustChangePassword'] = incomingRec['mustChangePassword']
  elseif patchMode == 'replace_role' then
    liveRec['role'] = incomingRec['role']
  else
    for _, field in ipairs({
      'name',
      'username',
      'email',
      'avatarUrl',
      'role',
      'passwordHash',
      'mustChangePassword',
      'totpIssuer',
    }) do
      if incomingRec[field] ~= nil then
        liveRec[field] = incomingRec[field]
      end
    end
  end
  local finalPayload = encodeCleanStaffRecord(liveRec, '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__')
  redis.call('HSET', accountsKey, staffId, finalPayload)
  setMonotonicCutoff(revokedBeforeKey, staffId, cutoffMs)
elseif op == 'append_passkey' then
  if redis.call('SISMEMBER', removedKey, staffId) == 1 then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local webauthnKey = KEYS[5]
  if not webauthnKey or webauthnKey == '' or not checkType(webauthnKey, 'hash') then
    return redis.error_reply('ERR_STAFF_STORE_KEY_TYPE_MISMATCH')
  end
  local okEntry, newEntry = pcall(cjson.decode, ARGV[5] or '')
  if not okEntry or type(newEntry) ~= 'table' or type(newEntry['credentialId']) ~= 'string' or newEntry['credentialId'] == '' then
    return redis.error_reply('ERR_INVALID_PASSKEY_PAYLOAD')
  end
  local liveRaw = redis.call('HGET', accountsKey, staffId)
  if (not liveRaw or liveRaw == '') and payload and payload ~= '' then
    liveRaw = payload
  end
  if not liveRaw or liveRaw == '' then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local okLiveRec, liveRec = pcall(cjson.decode, liveRaw)
  if not okLiveRec or type(liveRec) ~= 'table' then
    return redis.error_reply('ERR_STAFF_RECORD_CORRUPT')
  end
  if liveRec['mustChangePassword'] == true then
    return redis.error_reply('ERR_PASSKEY_REQUIRES_PERMANENT_PASSWORD')
  end
  local expectedHash = ARGV[6] or ''
  local expectedRole = ARGV[7] or ''
  local authSid = ARGV[8] or ''
  local authIssued = tonumber(ARGV[9]) or 0
  local expTotpFlag = ARGV[10] or ''
  local expTotpHex = ARGV[11] or ''
  local expPkCount = tonumber(ARGV[12])
  local expPhone = ARGV[13] or ''
  local expLegacyPkCount = tonumber(ARGV[14])
  if expectedHash ~= '' and (liveRec['passwordHash'] ~= expectedHash or (expectedRole ~= '' and liveRec['role'] ~= expectedRole)) then
    return redis.error_reply('ERR_PASSKEY_AUTH_STALE')
  end
  if expTotpFlag ~= '' then
    local liveTotpFlag = liveRec['totpEnabled'] == true and '1' or '0'
    local liveTotpHex = (liveRec['totpEnabled'] == true and type(liveRec['totpSecretHex']) == 'string') and liveRec['totpSecretHex'] or ''
    local liveChans = type(liveRec['verifiedPhoneChannels']) == 'table' and #liveRec['verifiedPhoneChannels'] or 0
    local livePhone = (liveChans > 0 and type(liveRec['phoneE164']) == 'string') and liveRec['phoneE164'] or ''
    local liveLegacyPkCount = type(liveRec['passkeys']) == 'table' and #liveRec['passkeys'] or 0
    if liveTotpFlag ~= expTotpFlag or liveTotpHex ~= expTotpHex or livePhone ~= expPhone then
      return redis.error_reply('ERR_PASSKEY_AUTH_STALE')
    end
    if expLegacyPkCount ~= nil and liveLegacyPkCount ~= expLegacyPkCount then
      return redis.error_reply('ERR_PASSKEY_AUTH_STALE')
    end
  end
  if authSid ~= '' and redis.call('SISMEMBER', revokedSidsKey, authSid) == 1 then
    return redis.error_reply('ERR_PASSKEY_AUTH_STALE')
  end
  local cutoff = tonumber(redis.call('HGET', revokedBeforeKey, staffId)) or 0
  if authIssued > 0 and authIssued <= cutoff then
    return redis.error_reply('ERR_PASSKEY_AUTH_STALE')
  end
  local targetCredId = newEntry['credentialId']
  local waAll = redis.call('HGETALL', webauthnKey)
  for i = 1, #waAll, 2 do
    local ownerId = waAll[i]
    local rawList = waAll[i + 1]
    if ownerId and redis.call('SISMEMBER', removedKey, ownerId) == 0 then
      local okList, list = pcall(cjson.decode, rawList)
      if okList and type(list) == 'table' then
        for _, pk in ipairs(list) do
          if type(pk) == 'table' and pk['credentialId'] == targetCredId then
            return redis.error_reply('ERR_DUPLICATE_PASSKEY')
          end
        end
      end
    end
  end
  local existingAll = redis.call('HVALS', accountsKey)
  for _, rawAll in ipairs(existingAll) do
    local okAll, recAll = pcall(cjson.decode, rawAll)
    if okAll and type(recAll) == 'table' then
      local recId = type(recAll['id']) == 'string' and recAll['id'] or ''
      if recId == '' or redis.call('SISMEMBER', removedKey, recId) == 0 then
        local pks = recAll['passkeys']
        if type(pks) == 'table' then
          for _, pk in ipairs(pks) do
            if type(pk) == 'table' and pk['credentialId'] == targetCredId then
              return redis.error_reply('ERR_DUPLICATE_PASSKEY')
            end
          end
        end
      end
    end
  end
  local rawWa = redis.call('HGET', webauthnKey, staffId)
  local liveWebauthn = {}
  if rawWa and rawWa ~= '' then
    local okWa, parsedWa = pcall(cjson.decode, rawWa)
    if okWa and type(parsedWa) == 'table' then
      liveWebauthn = parsedWa
    end
  end
  if expPkCount ~= nil and #liveWebauthn ~= expPkCount then
    return redis.error_reply('ERR_PASSKEY_AUTH_STALE')
  end
  table.insert(liveWebauthn, newEntry)
  local encodedWa = encodeCleanArray(liveWebauthn, '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__')
  redis.call('HSET', webauthnKey, staffId, encodedWa)
  return encodedWa
elseif op == 'update_passkey_sign_count' then
  if redis.call('SISMEMBER', removedKey, staffId) == 1 then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local webauthnKey = KEYS[5]
  if not webauthnKey or webauthnKey == '' or not checkType(webauthnKey, 'hash') then
    return redis.error_reply('ERR_STAFF_STORE_KEY_TYPE_MISMATCH')
  end
  local targetCredId = ARGV[5] or ''
  local nextCount = tonumber(ARGV[6]) or 0
  local expectedHash = ARGV[7] or ''
  local expectedRole = ARGV[8] or ''
  local sessionIssued = tonumber(ARGV[9]) or 0
  local chalIssued = tonumber(ARGV[10]) or 0
  local raw = redis.call('HGET', accountsKey, staffId)
  if (not raw or raw == '') and payload and payload ~= '' then
    raw = payload
  end
  if not raw or raw == '' then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local okLive, liveRec = pcall(cjson.decode, raw)
  if not okLive or type(liveRec) ~= 'table' then
    return redis.error_reply('ERR_STAFF_RECORD_CORRUPT')
  end
  if expectedHash ~= '' and (liveRec['passwordHash'] ~= expectedHash or (expectedRole ~= '' and liveRec['role'] ~= expectedRole)) then
    return redis.error_reply('ERR_PASSKEY_AUTH_STALE')
  end
  local curCutoff = tonumber(redis.call('HGET', revokedBeforeKey, staffId)) or 0
  if (chalIssued > 0 and chalIssued <= curCutoff) or (sessionIssued > 0 and sessionIssued <= curCutoff) then
    return redis.error_reply('ERR_PASSKEY_AUTH_STALE')
  end
  local rawWa = redis.call('HGET', webauthnKey, staffId)
  if rawWa and rawWa ~= '' then
    local okWa, list = pcall(cjson.decode, rawWa)
    if okWa and type(list) == 'table' then
      for _, pk in ipairs(list) do
        if type(pk) == 'table' and pk['credentialId'] == targetCredId then
          local curCount = tonumber(pk['signCount']) or 0
          if curCount > 0 and nextCount <= curCount then
            return redis.error_reply('ERR_PASSKEY_SIGN_COUNT_STALE')
          end
          if nextCount > curCount then
            pk['signCount'] = nextCount
            local encodedWa = encodeCleanArray(list, '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__')
            redis.call('HSET', webauthnKey, staffId, encodedWa)
            return encodedWa
          end
          return rawWa
        end
      end
    end
  end
  local legacyList = type(liveRec['passkeys']) == 'table' and liveRec['passkeys'] or {}
  local foundLegacy = false
  local legacyChanged = false
  for _, pk in ipairs(legacyList) do
    if type(pk) == 'table' and pk['credentialId'] == targetCredId then
      foundLegacy = true
      local curCount = tonumber(pk['signCount']) or 0
      if curCount > 0 and nextCount <= curCount then
        return redis.error_reply('ERR_PASSKEY_SIGN_COUNT_STALE')
      end
      if nextCount > curCount then
        pk['signCount'] = nextCount
        legacyChanged = true
      end
      break
    end
  end
  if not foundLegacy then
    return redis.error_reply('ERR_PASSKEY_NOT_FOUND')
  end
  if legacyChanged then
    local finalPayload = encodeCleanStaffRecord(liveRec, '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__')
    redis.call('HSET', accountsKey, staffId, finalPayload)
    return finalPayload
  end
  return raw
elseif op == 'enroll_phone_channel' then
  if redis.call('SISMEMBER', removedKey, staffId) == 1 then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local targetPhone = ARGV[5] or ''
  local targetChannel = ARGV[6] or ''
  local expectedHash = ARGV[7] or ''
  local expectedRole = ARGV[8] or ''
  local consumedTtl = tonumber(ARGV[9]) or 360
  local authSid = ARGV[10] or ''
  local authIssued = tonumber(ARGV[11]) or 0
  local expectedTotpFlag = ARGV[12] or ''
  local expectedPasskeyFlag = ARGV[13] or ''
  local expectedVerifiedPhone = ARGV[14] or ''
  local expectedTotpSecret = ARGV[15] or ''
  local consumedKey = KEYS[5]
  local acctFailKey = KEYS[6]
  local chalFailKey = KEYS[7]
  local webauthnKey = KEYS[8]
  local raw = redis.call('HGET', accountsKey, staffId)
  if (not raw or raw == '') and payload and payload ~= '' then
    raw = payload
  end
  if not raw or raw == '' then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local okLive, liveRec = pcall(cjson.decode, raw)
  if not okLive or type(liveRec) ~= 'table' then
    return redis.error_reply('ERR_STAFF_RECORD_CORRUPT')
  end
  if expectedHash ~= '' and (liveRec['passwordHash'] ~= expectedHash or (expectedRole ~= '' and liveRec['role'] ~= expectedRole)) then
    return redis.error_reply('ERR_ENROLL_AUTH_STALE')
  end
  if authSid ~= '' and redis.call('SISMEMBER', revokedSidsKey, authSid) == 1 then
    return redis.error_reply('ERR_ENROLL_AUTH_STALE')
  end
  local curCutoff = tonumber(redis.call('HGET', revokedBeforeKey, staffId)) or 0
  if authIssued > 0 and authIssued <= curCutoff then
    return redis.error_reply('ERR_ENROLL_AUTH_STALE')
  end
  if expectedTotpFlag ~= '' then
    local liveTotpFlag = liveRec['totpEnabled'] == true and '1' or '0'
    if liveTotpFlag ~= expectedTotpFlag then
      return redis.error_reply('ERR_ENROLL_AUTH_STALE')
    end
  end
  if expectedTotpFlag == '1' and expectedTotpSecret ~= '' then
    local liveTotpSecret = type(liveRec['totpSecretHex']) == 'string' and liveRec['totpSecretHex'] or ''
    if liveTotpSecret ~= expectedTotpSecret then
      return redis.error_reply('ERR_ENROLL_AUTH_STALE')
    end
  end
  if expectedPasskeyFlag ~= '' then
    local hasLivePasskeys = false
    if webauthnKey and webauthnKey ~= '' then
      local waRaw = redis.call('HGET', webauthnKey, staffId)
      if waRaw and waRaw ~= '' then
        local okWa, waArr = pcall(cjson.decode, waRaw)
        if okWa and type(waArr) == 'table' and #waArr > 0 then
          hasLivePasskeys = true
        end
      end
    end
    if not hasLivePasskeys and type(liveRec['passkeys']) == 'table' and #liveRec['passkeys'] > 0 then
      hasLivePasskeys = true
    end
    local livePasskeyFlag = hasLivePasskeys and '1' or '0'
    if livePasskeyFlag ~= expectedPasskeyFlag then
      return redis.error_reply('ERR_ENROLL_AUTH_STALE')
    end
  end
  if expectedTotpFlag ~= '' or expectedPasskeyFlag ~= '' then
    local liveChannelsForGuard = type(liveRec['verifiedPhoneChannels']) == 'table' and liveRec['verifiedPhoneChannels'] or {}
    local livePhoneForGuard = (#liveChannelsForGuard > 0 and type(liveRec['phoneE164']) == 'string') and liveRec['phoneE164'] or ''
    if livePhoneForGuard ~= expectedVerifiedPhone then
      return redis.error_reply('ERR_ENROLL_AUTH_STALE')
    end
  end
  if consumedKey and consumedKey ~= '' then
    if not redis.call('SET', consumedKey, '1', 'EX', consumedTtl, 'NX') then
      return redis.error_reply('ERR_CHALLENGE_REPLAY')
    end
  end
  local livePhone = type(liveRec['phoneE164']) == 'string' and liveRec['phoneE164'] or ''
  if livePhone == targetPhone then
    local liveChannels = type(liveRec['verifiedPhoneChannels']) == 'table' and liveRec['verifiedPhoneChannels'] or {}
    local exists = false
    for _, ch in ipairs(liveChannels) do
      if ch == targetChannel then
        exists = true
        break
      end
    end
    if not exists and targetChannel ~= '' then
      table.insert(liveChannels, targetChannel)
    end
    liveRec['verifiedPhoneChannels'] = liveChannels
  else
    liveRec['phoneE164'] = targetPhone
    liveRec['verifiedPhoneChannels'] = targetChannel ~= '' and { targetChannel } or {}
  end
  local finalPayload = encodeCleanStaffRecord(liveRec, '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__')
  redis.call('HSET', accountsKey, staffId, finalPayload)
  releaseMfaAttemptKeys(acctFailKey, chalFailKey)
  return finalPayload
elseif op == 'remove_phone_channel' then
  if redis.call('SISMEMBER', removedKey, staffId) == 1 then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local targetChannel = ARGV[5] or ''
  local expectedPhone = ARGV[6] or ''
  local expectedHash = ARGV[7] or ''
  local expectedRole = ARGV[8] or ''
  local authSid = ARGV[9] or ''
  local authIssued = tonumber(ARGV[10]) or 0
  local expectedTotpFlag = ARGV[11] or ''
  local expectedTotpSecret = ARGV[12] or ''
  local raw = redis.call('HGET', accountsKey, staffId)
  if (not raw or raw == '') and payload and payload ~= '' then
    raw = payload
  end
  if not raw or raw == '' then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local okLive, liveRec = pcall(cjson.decode, raw)
  if not okLive or type(liveRec) ~= 'table' then
    return redis.error_reply('ERR_STAFF_RECORD_CORRUPT')
  end
  if expectedHash ~= '' and (liveRec['passwordHash'] ~= expectedHash or (expectedRole ~= '' and liveRec['role'] ~= expectedRole)) then
    return redis.error_reply('ERR_AUTH_STALE')
  end
  if authSid ~= '' and redis.call('SISMEMBER', revokedSidsKey, authSid) == 1 then
    return redis.error_reply('ERR_AUTH_STALE')
  end
  local curCutoff = tonumber(redis.call('HGET', revokedBeforeKey, staffId)) or 0
  if authIssued > 0 and authIssued <= curCutoff then
    return redis.error_reply('ERR_AUTH_STALE')
  end
  if expectedTotpFlag ~= '' then
    local liveTotpFlag = liveRec['totpEnabled'] == true and '1' or '0'
    if liveTotpFlag ~= expectedTotpFlag then
      return redis.error_reply('ERR_AUTH_STALE')
    end
  end
  if expectedTotpSecret ~= '' then
    local liveTotpSecret = type(liveRec['totpSecretHex']) == 'string' and liveRec['totpSecretHex'] or ''
    if liveTotpSecret ~= expectedTotpSecret then
      return redis.error_reply('ERR_AUTH_STALE')
    end
  end
  local livePhone = type(liveRec['phoneE164']) == 'string' and liveRec['phoneE164'] or ''
  if expectedPhone == '' or livePhone == expectedPhone then
    local liveChannels = type(liveRec['verifiedPhoneChannels']) == 'table' and liveRec['verifiedPhoneChannels'] or {}
    local nextChannels = {}
    for _, ch in ipairs(liveChannels) do
      if ch ~= targetChannel then
        table.insert(nextChannels, ch)
      end
    end
    if (ARGV[13] or '') == '1' and (#nextChannels == 0 or livePhone == '') and liveRec['totpEnabled'] ~= true then
      local liveLegacyPks = type(liveRec['passkeys']) == 'table' and #liveRec['passkeys'] or 0
      local liveWaCount = 0
      local waKey = KEYS[5]
      if waKey and waKey ~= '' and checkType(waKey, 'hash') then
        local liveWaRaw = redis.call('HGET', waKey, staffId)
        if liveWaRaw and liveWaRaw ~= '' then
          local okW, parsedW = pcall(cjson.decode, liveWaRaw)
          if okW and type(parsedW) == 'table' then liveWaCount = #parsedW end
        end
      end
      if liveLegacyPks == 0 and liveWaCount == 0 then
        return redis.error_reply('ERR_COARSE_VPN_FACTOR_REQUIRED')
      end
    end
    liveRec['verifiedPhoneChannels'] = nextChannels
  end
  local finalPayload = encodeCleanStaffRecord(liveRec, '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__')
  redis.call('HSET', accountsKey, staffId, finalPayload)
  return finalPayload
elseif op == 'reset_password' then
  if redis.call('SISMEMBER', removedKey, staffId) == 1 then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local usedKey = KEYS[5]
  if not usedKey or usedKey == '' or redis.call('EXISTS', usedKey) == 1 then
    return redis.error_reply('ERR_RESET_TOKEN_USED')
  end
  local expectedHash = ARGV[5] or ''
  local expectedRole = ARGV[6] or ''
  local fallbackLiveJson = ARGV[7] or ''
  local usedTtl = tonumber(ARGV[8]) or 960
  local raw = redis.call('HGET', accountsKey, staffId)
  if (not raw or raw == '') and fallbackLiveJson ~= '' then
    raw = fallbackLiveJson
  end
  if not raw or raw == '' then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local okLive, liveRec = pcall(cjson.decode, raw)
  local okIn, incomingRec = pcall(cjson.decode, payload)
  if not okLive or type(liveRec) ~= 'table' or not okIn or type(incomingRec) ~= 'table' then
    return redis.error_reply('ERR_STAFF_RECORD_CORRUPT')
  end
  if liveRec['passwordHash'] ~= expectedHash or liveRec['role'] ~= expectedRole then
    return redis.error_reply('ERR_RESET_TOKEN_STALE')
  end
  liveRec['passwordHash'] = incomingRec['passwordHash']
  liveRec['mustChangePassword'] = false
  local finalPayload = encodeCleanStaffRecord(liveRec, '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__')
  redis.call('SET', usedKey, '1', 'EX', usedTtl)
  redis.call('HSET', accountsKey, staffId, finalPayload)
  setMonotonicCutoff(revokedBeforeKey, staffId, cutoffMs)
  for i = 9, #ARGV do
    if ARGV[i] and ARGV[i] ~= '' then
      redis.call('SADD', revokedSidsKey, ARGV[i])
    end
  end
  return 'OK'
elseif op == 'remove_account' then
  local bootstrapId = ARGV[5] or ''
  local actorIdArg = ARGV[7] or ''
  if actorIdArg ~= '' and actorIdArg == staffId then
    return redis.error_reply('ERR_SELF_REMOVE')
  end
  local okActor, effActorRole = verifyActorAndResolveRole(
    ARGV[6] or '',
    actorIdArg,
    ARGV[8] or '',
    ARGV[9] or '',
    ARGV[10] or '0',
    ARGV[11] or '',
    ARGV[12] or '0',
    bootstrapId,
    ARGV[13] or ''
  )
  if not okActor then
    return redis.error_reply(effActorRole)
  end
  local activeCount = tonumber(redis.call('HLEN', accountsKey)) or 0
  local targetRaw = redis.call('HGET', accountsKey, staffId)
  local targetInHash = targetRaw and targetRaw ~= ''
  local bootstrapActiveOutsideHash = false
  if bootstrapId and bootstrapId ~= '' then
    if redis.call('HEXISTS', accountsKey, bootstrapId) == 0 and redis.call('SISMEMBER', removedKey, bootstrapId) == 0 then
      bootstrapActiveOutsideHash = true
      activeCount = activeCount + 1
    end
  end
  local targetActive = targetInHash or (bootstrapActiveOutsideHash and staffId == bootstrapId)
  if not targetActive then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local targetRole = ''
  if targetInHash then
    local okT, tRec = pcall(cjson.decode, targetRaw)
    if okT and type(tRec) == 'table' and type(tRec['role']) == 'string' then
      targetRole = tRec['role']
    end
  elseif bootstrapActiveOutsideHash and staffId == bootstrapId then
    targetRole = 'superadmin'
  end
  if effActorRole ~= 'superadmin' and targetRole == 'superadmin' then
    return redis.error_reply('ERR_SUPERADMIN_REQUIRED')
  end
  if activeCount <= 1 then
    return redis.error_reply('ERR_CANNOT_REMOVE_LAST_STAFF')
  end
  local remainingAdmins = 0
  local allEntries = redis.call('HGETALL', accountsKey)
  for i = 1, #allEntries, 2 do
    local eid = allEntries[i]
    local eraw = allEntries[i + 1]
    if eid ~= staffId and redis.call('SISMEMBER', removedKey, eid) == 0 then
      local okE, recE = pcall(cjson.decode, eraw)
      if okE and type(recE) == 'table' and (recE['role'] == 'admin' or recE['role'] == 'superadmin') then
        remainingAdmins = remainingAdmins + 1
      end
    end
  end
  if bootstrapActiveOutsideHash and bootstrapId ~= staffId then
    remainingAdmins = remainingAdmins + 1
  end
  if remainingAdmins < 1 then
    return redis.error_reply('ERR_CANNOT_REMOVE_LAST_ADMIN')
  end
  redis.call('HDEL', accountsKey, staffId)
  if KEYS[5] and KEYS[5] ~= '' then
    redis.call('HDEL', KEYS[5], staffId)
  end
  redis.call('SADD', removedKey, staffId)
  setMonotonicCutoff(revokedBeforeKey, staffId, cutoffMs)
elseif op == 'consume_totp_challenge' then
  if redis.call('SISMEMBER', removedKey, staffId) == 1 then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local expectedHash = ARGV[5] or ''
  local expectedRole = ARGV[6] or ''
  local chalIssued = tonumber(ARGV[7]) or 0
  local consumedTtl = tonumber(ARGV[8]) or 3600
  local expectedTotpFlag = ARGV[9] or ''
  local expectedTotpSecret = ARGV[10] or ''
  local sessionIssued = tonumber(ARGV[11]) or 0
  local consumedKey = KEYS[5]
  local acctFailKey = KEYS[6]
  local chalFailKey = KEYS[7]
  local raw = redis.call('HGET', accountsKey, staffId)
  if (not raw or raw == '') and payload and payload ~= '' then
    raw = payload
  end
  if not raw or raw == '' then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local okLive, liveRec = pcall(cjson.decode, raw)
  if not okLive or type(liveRec) ~= 'table' then
    return redis.error_reply('ERR_STAFF_RECORD_CORRUPT')
  end
  if expectedHash ~= '' and (liveRec['passwordHash'] ~= expectedHash or (expectedRole ~= '' and liveRec['role'] ~= expectedRole)) then
    return redis.error_reply('ERR_MFA_AUTH_STALE')
  end
  if expectedTotpFlag == '1' and liveRec['totpEnabled'] ~= true then
    return redis.error_reply('ERR_MFA_AUTH_STALE')
  end
  if expectedTotpSecret ~= '' then
    local liveTotpSecret = type(liveRec['totpSecretHex']) == 'string' and liveRec['totpSecretHex'] or ''
    if liveTotpSecret ~= expectedTotpSecret then
      return redis.error_reply('ERR_MFA_AUTH_STALE')
    end
  end
  local curCutoff = tonumber(redis.call('HGET', revokedBeforeKey, staffId)) or 0
  if (chalIssued > 0 and chalIssued <= curCutoff) or (sessionIssued > 0 and sessionIssued <= curCutoff) then
    return redis.error_reply('ERR_MFA_AUTH_STALE')
  end
  local matchedTotpStep = tonumber(ARGV[12])
  if matchedTotpStep then
    local prevTotpStep = tonumber(liveRec['totpLastUsedStep'])
    if prevTotpStep and matchedTotpStep <= prevTotpStep then
      return redis.error_reply('ERR_TOTP_STEP_REPLAY')
    end
  end
  if not consumedKey or consumedKey == '' or not redis.call('SET', consumedKey, '1', 'EX', consumedTtl, 'NX') then
    return redis.error_reply('ERR_CHALLENGE_REPLAY')
  end
  if matchedTotpStep then
    liveRec['totpLastUsedStep'] = matchedTotpStep
    local cleanJson = encodeCleanStaffRecord(liveRec, '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__')
    redis.call('HSET', accountsKey, staffId, cleanJson)
  end
  releaseMfaAttemptKeys(acctFailKey, chalFailKey)
  return 'OK'
elseif op == 'consume_phone_otp_challenge' then
  if redis.call('SISMEMBER', removedKey, staffId) == 1 then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local expectedPhone = ARGV[5] or ''
  local expectedChannel = ARGV[6] or ''
  local consumedTtl = tonumber(ARGV[7]) or 360
  local expectedHash = ARGV[8] or ''
  local expectedRole = ARGV[9] or ''
  local chalIssued = tonumber(ARGV[10]) or 0
  local sessionIssued = tonumber(ARGV[11]) or 0
  local consumedKey = KEYS[5]
  local acctFailKey = KEYS[6]
  local chalFailKey = KEYS[7]
  local raw = redis.call('HGET', accountsKey, staffId)
  if (not raw or raw == '') and payload and payload ~= '' then
    raw = payload
  end
  if not raw or raw == '' then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local okLive, liveRec = pcall(cjson.decode, raw)
  if not okLive or type(liveRec) ~= 'table' then
    return redis.error_reply('ERR_STAFF_RECORD_CORRUPT')
  end
  if expectedHash ~= '' and (liveRec['passwordHash'] ~= expectedHash or (expectedRole ~= '' and liveRec['role'] ~= expectedRole)) then
    return redis.error_reply('ERR_PHONE_OTP_RETIRED')
  end
  local curCutoff = tonumber(redis.call('HGET', revokedBeforeKey, staffId)) or 0
  if (chalIssued > 0 and chalIssued <= curCutoff) or (sessionIssued > 0 and sessionIssued <= curCutoff) then
    return redis.error_reply('ERR_PHONE_OTP_RETIRED')
  end
  local livePhone = type(liveRec['phoneE164']) == 'string' and liveRec['phoneE164'] or ''
  local liveChannels = type(liveRec['verifiedPhoneChannels']) == 'table' and liveRec['verifiedPhoneChannels'] or {}
  local channelStillVerified = false
  for _, ch in ipairs(liveChannels) do
    if ch == expectedChannel then
      channelStillVerified = true
      break
    end
  end
  if expectedPhone == '' or expectedChannel == '' or livePhone ~= expectedPhone or not channelStillVerified then
    return redis.error_reply('ERR_PHONE_OTP_RETIRED')
  end
  if not consumedKey or consumedKey == '' or not redis.call('SET', consumedKey, '1', 'EX', consumedTtl, 'NX') then
    return redis.error_reply('ERR_CHALLENGE_REPLAY')
  end
  releaseMfaAttemptKeys(acctFailKey, chalFailKey)
  return 'OK'
elseif op == 'consume_recovery_code' then
  if redis.call('SISMEMBER', removedKey, staffId) == 1 then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local targetHash = ARGV[3]
  local emptySentinel = ARGV[4]
  local fallbackJson = ARGV[5]
  local receiptKey = KEYS[5]
  local consumedKey = KEYS[6]
  local acctFailKey = KEYS[7]
  local chalFailKey = KEYS[8]
  local receiptTtl = tonumber(ARGV[6]) or 3600
  local candidateSid = ARGV[7] or ''
  local consumedTtl = tonumber(ARGV[8]) or 3600
  local expectedHash = ARGV[9] or ''
  local expectedRole = ARGV[10] or ''
  local chalIssued = tonumber(ARGV[11]) or 0
  local sessionIssued = tonumber(ARGV[12]) or 0
  local prefix = staffId .. ':' .. targetHash .. ':'
  local raw = redis.call('HGET', accountsKey, staffId)
  if (not raw or raw == '') and fallbackJson and fallbackJson ~= '' then
    raw = fallbackJson
  end
  if not raw or raw == '' then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local ok, decoded = pcall(cjson.decode, raw)
  if not ok or type(decoded) ~= 'table' then
    return redis.error_reply('ERR_STAFF_RECORD_CORRUPT')
  end
  if receiptKey and receiptKey ~= '' then
    local existingReceipt = redis.call('GET', receiptKey)
    if existingReceipt and string.sub(existingReceipt, 1, #prefix) == prefix then
      local recSid = string.sub(existingReceipt, #prefix + 1)
      if recSid == '' or redis.call('SISMEMBER', revokedSidsKey, recSid) == 1 then
        return redis.error_reply('ERR_RECOVERY_CODE_INVALID')
      end
      if consumedKey and consumedKey ~= '' then
        redis.call('SET', consumedKey, '1', 'EX', consumedTtl)
      end
      releaseMfaAttemptKeys(acctFailKey, chalFailKey)
      return 'OK_IDEMPOTENT:' .. recSid
    end
  end
  if expectedHash ~= '' and (decoded['passwordHash'] ~= expectedHash or (expectedRole ~= '' and decoded['role'] ~= expectedRole)) then
    return redis.error_reply('ERR_MFA_AUTH_STALE')
  end
  local curCutoff = tonumber(redis.call('HGET', revokedBeforeKey, staffId)) or 0
  if (chalIssued > 0 and chalIssued <= curCutoff) or (sessionIssued > 0 and sessionIssued <= curCutoff) then
    return redis.error_reply('ERR_MFA_AUTH_STALE')
  end
  if consumedKey and consumedKey ~= '' and redis.call('EXISTS', consumedKey) == 1 then
    return redis.error_reply('ERR_RECOVERY_CODE_INVALID')
  end
  local hashes = decoded['recoveryCodeHashes']
  if type(hashes) ~= 'table' then
    return redis.error_reply('ERR_RECOVERY_CODE_INVALID')
  end
  local nextHashes = {}
  local consumed = false
  for _, h in ipairs(hashes) do
    if not consumed and h == targetHash then
      consumed = true
    else
      table.insert(nextHashes, h)
    end
  end
  if not consumed then
    return redis.error_reply('ERR_RECOVERY_CODE_INVALID')
  end
  decoded['recoveryCodeHashes'] = nextHashes
  local cleanJson = encodeCleanStaffRecord(decoded, emptySentinel)
  redis.call('HSET', accountsKey, staffId, cleanJson)
  if receiptKey and receiptKey ~= '' and candidateSid ~= '' then
    redis.call('SET', receiptKey, prefix .. candidateSid, 'EX', receiptTtl)
  end
  if consumedKey and consumedKey ~= '' then
    redis.call('SET', consumedKey, '1', 'EX', consumedTtl)
  end
  releaseMfaAttemptKeys(acctFailKey, chalFailKey)
  return 'OK:' .. candidateSid
elseif op == 'revoke_staff' then
  local bootstrapId = ARGV[5] or ''
  local okActor, effActorRole = verifyActorAndResolveRole(
    ARGV[6] or '',
    ARGV[7] or '',
    ARGV[8] or '',
    ARGV[9] or '',
    ARGV[10] or '0',
    ARGV[11] or '',
    ARGV[12] or '0',
    bootstrapId,
    ARGV[13] or ''
  )
  if not okActor then
    return redis.error_reply(effActorRole)
  end
  local targetRaw = redis.call('HGET', accountsKey, staffId)
  local targetRole = ''
  if targetRaw and targetRaw ~= '' then
    local okT, tRec = pcall(cjson.decode, targetRaw)
    if okT and type(tRec) == 'table' and type(tRec['role']) == 'string' then
      targetRole = tRec['role']
    end
  elseif bootstrapId ~= '' and staffId == bootstrapId and redis.call('SISMEMBER', removedKey, bootstrapId) == 0 then
    targetRole = 'superadmin'
  end
  if effActorRole ~= 'superadmin' and targetRole == 'superadmin' then
    return redis.error_reply('ERR_SUPERADMIN_REQUIRED')
  end
  setMonotonicCutoff(revokedBeforeKey, staffId, cutoffMs)
elseif op == 'revoke_sid' then
  -- handled below via ARGV[6..]
end

if op == 'revoke_sid' then
  for i = 6, #ARGV do
    if ARGV[i] and ARGV[i] ~= '' then
      redis.call('SADD', revokedSidsKey, ARGV[i])
    end
  end
elseif op == 'revoke_staff' or op == 'remove_account' then
  for i = 14, #ARGV do
    if ARGV[i] and ARGV[i] ~= '' then
      redis.call('SADD', revokedSidsKey, ARGV[i])
    end
  end
elseif op == 'upsert_account' and ARGV[5] == 'replace_password' then
  for i = 12, #ARGV do
    if ARGV[i] and ARGV[i] ~= '' then
      redis.call('SADD', revokedSidsKey, ARGV[i])
    end
  end
end
return 'OK'
\`

const STAFF_MIGRATE_LEGACY_LUA = \`
local accountsKey = KEYS[1]
local removedKey = KEYS[2]
local revokedBeforeKey = KEYS[3]
local revokedSidsKey = KEYS[4]
local legacyKey = KEYS[5]

if redis.call('EXISTS', legacyKey) == 0 then
  return 'ALREADY_MIGRATED'
end

local ok, data = pcall(cjson.decode, ARGV[1])
if not ok or type(data) ~= 'table' then
  return redis.error_reply('ERR_INVALID_LEGACY_MIGRATION_PAYLOAD')
end

if type(data['removedStaffIds']) == 'table' then
  for _, rid in ipairs(data['removedStaffIds']) do
    if type(rid) == 'string' and rid ~= '' then
      redis.call('SADD', removedKey, rid)
    end
  end
end

if type(data['staff']) == 'table' then
  for _, rec in ipairs(data['staff']) do
    if type(rec) == 'table' and type(rec['id']) == 'string' and rec['id'] ~= '' then
      local id = rec['id']
      if redis.call('SISMEMBER', removedKey, id) == 0 and redis.call('HEXISTS', accountsKey, id) == 0 then
        redis.call('HSET', accountsKey, id, cjson.encode(rec))
      end
    end
  end
end

if type(data['revokedStaffBefore']) == 'table' then
  for staffId, ts in pairs(data['revokedStaffBefore']) do
    local nextTs = tonumber(ts)
    if nextTs and nextTs > 0 then
      local prevTs = tonumber(redis.call('HGET', revokedBeforeKey, staffId)) or 0
      if nextTs > prevTs then
        redis.call('HSET', revokedBeforeKey, staffId, tostring(nextTs))
      end
    end
  end
end

if type(data['revokedSessionIds']) == 'table' then
  for _, sid in ipairs(data['revokedSessionIds']) do
    if type(sid) == 'string' and sid ~= '' then
      redis.call('SADD', revokedSidsKey, sid)
    end
  end
end

redis.call('DEL', legacyKey)
return 'MIGRATED'
\`

const STAFF_MFA_ATTEMPT_LUA = \`
local acctKey = KEYS[1]
local chalKey = KEYS[2]
local op = ARGV[1]
local maxAcct = tonumber(ARGV[2]) or 5
local acctTtl = tonumber(ARGV[3]) or 900
local maxChal = tonumber(ARGV[4]) or 3
local chalTtl = tonumber(ARGV[5]) or 300
local hasChal = ARGV[6] == '1'

if op == 'check' then
  local acct = tonumber(redis.call('GET', acctKey)) or 0
  if acct >= maxAcct then return 'LOCKED' end
  if hasChal then
    local chal = tonumber(redis.call('GET', chalKey)) or 0
    if chal >= maxChal then return 'LOCKED' end
  end
  return 'OK'
elseif op == 'reserve' then
  local curAcct = tonumber(redis.call('GET', acctKey)) or 0
  if curAcct >= maxAcct then return 'LOCKED' end
  if hasChal then
    local curChal = tonumber(redis.call('GET', chalKey)) or 0
    if curChal >= maxChal then return 'LOCKED' end
  end
  local acct = redis.call('INCR', acctKey)
  if acct == 1 or redis.call('TTL', acctKey) < 0 then
    redis.call('EXPIRE', acctKey, acctTtl)
  end
  local chal = 0
  if hasChal then
    chal = redis.call('INCR', chalKey)
    if chal == 1 or redis.call('TTL', chalKey) < 0 then
      redis.call('EXPIRE', chalKey, chalTtl)
    end
  end
  if acct >= maxAcct or (hasChal and chal >= maxChal) then
    return 'RESERVED_LAST'
  end
  return 'RESERVED'
elseif op == 'release' then
  local curAcct = tonumber(redis.call('GET', acctKey)) or 0
  if curAcct <= 1 then
    redis.call('DEL', acctKey)
  else
    redis.call('DECR', acctKey)
  end
  if hasChal then
    local curChal = tonumber(redis.call('GET', chalKey)) or 0
    if curChal <= 1 then
      redis.call('DEL', chalKey)
    else
      redis.call('DECR', chalKey)
    end
  end
  return 'OK'
end
return 'OK'
\`

const STAFF_OTP_SEND_LUA = \`
local cdKey = KEYS[1]
local budgetKey = KEYS[2]
local cdSec = tonumber(ARGV[1]) or 30
local maxBudget = tonumber(ARGV[2]) or 5
local budgetTtl = tonumber(ARGV[3]) or 900

if redis.call('EXISTS', cdKey) == 1 then
  return 'COOLDOWN'
end
local used = tonumber(redis.call('GET', budgetKey)) or 0
if used >= maxBudget then
  return 'BUDGET'
end
redis.call('SET', cdKey, '1', 'EX', cdSec)
local nextUsed = redis.call('INCR', budgetKey)
if nextUsed == 1 or redis.call('TTL', budgetKey) < 0 then
  redis.call('EXPIRE', budgetKey, budgetTtl)
end
return 'OK'
\`

const STAFF_MFA_CONSUME_CHALLENGE_LUA = \`
local consumedKey = KEYS[1]
local ttlSec = tonumber(ARGV[1]) or 360
if redis.call('SET', consumedKey, '1', 'EX', ttlSec, 'NX') then
  return 'CONSUMED'
end
return 'REPLAY'
\`

const STAFF_CHECK_RECOVERY_RECEIPT_LUA = \`
local receiptKey = KEYS[1]
local revokedSidsKey = KEYS[2]
local consumedKey = KEYS[3]
local staffId = ARGV[1] or ''
local targetHash = ARGV[2] or ''
local consumedTtl = tonumber(ARGV[3]) or 3600
local prefix = staffId .. ':' .. targetHash .. ':'
local raw = redis.call('GET', receiptKey)
if not raw or raw == '' then
  return ''
end
if string.sub(raw, 1, #prefix) ~= prefix then
  return 'MISMATCH'
end
local recSid = string.sub(raw, #prefix + 1)
if recSid == '' or redis.call('SISMEMBER', revokedSidsKey, recSid) == 1 then
  return 'REVOKED'
end
if consumedKey and consumedKey ~= '' then
  redis.call('SET', consumedKey, '1', 'EX', consumedTtl)
end
return recSid
\`

const MFA_MAX_ACCOUNT_FAILURES = 5
const MFA_ACCOUNT_WINDOW_SEC = 900
const MFA_MAX_CHALLENGE_FAILURES = 3
const MFA_CHALLENGE_WINDOW_SEC = 300
const MFA_RECOVERY_RECEIPT_TTL_SEC = 3600
const OTP_SEND_COOLDOWN_SEC = 30
const OTP_SEND_MAX_BUDGET = 5
const OTP_SEND_WINDOW_SEC = 900
const MFA_CHALLENGE_CONSUMED_TTL_SEC = 3600
const PW_RESET_TOKEN_USED_TTL_SEC = 960
const mfaAccountFailures = new Map<string, { count: number; resetAtMs: number }>()
const mfaChallengeFailures = new Map<string, { count: number; resetAtMs: number }>()
const otpSendCooldowns = new Map<string, number>()
const otpSendBudgets = new Map<string, { count: number; resetAtMs: number }>()
const passwordResetSendCooldowns = new Map<string, number>()
const passwordResetSendBudgets = new Map<string, { count: number; resetAtMs: number }>()
const consumedMfaChallenges = new Map<string, number>()
const usedPasswordResetJtis = new Map<string, number>()
const consumedRecoveryReceipts = new Map<
  string,
  { staffId: string; codeHash: string; sid: string; expiresAtMs: number }
>()
const staffWebauthnPasskeys = new Map<string, StaffWebAuthnPasskeyRecord[]>()

let staffMutationChain: Promise<void> = Promise.resolve()

async function runSerializedStaffMutation<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void
  const prev = staffMutationChain
  staffMutationChain = new Promise<void>((r) => {
    release = r
  })
  await prev
  try {
    return await fn()
  } finally {
    release()
  }
}

async function runUpstashEval(
  argv: string[],
  options?: { script?: string; keys?: string[] }
): Promise<{ ok: boolean; result?: unknown; error?: string; uncertain?: boolean }> {
  if (!hasUpstashStaffStore()) return { ok: false, error: 'redis_not_configured' }
  const base = resolveValidatedRuntimeUpstashBaseUrl()
  if (!base) return { ok: false, error: 'insecure_or_invalid_upstash_url', uncertain: false }
  const script = options?.script ?? STAFF_MUTATION_LUA
  const keys = options?.keys ?? [
    'bo:staff:accounts',
    'bo:staff:removed_ids',
    'bo:staff:revoked_before',
    'bo:staff:revoked_sids',
  ]
  try {
    const res = await fetch(base, {
      method: 'POST',
      headers: {
        Authorization: \`Bearer \${process.env.UPSTASH_REDIS_REST_TOKEN!.trim()}\`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(['EVAL', script, String(keys.length), ...keys, ...argv]),
      redirect: 'error',
      signal: AbortSignal.timeout(4_000),
    })
    const parsed = (await res.json().catch(() => null)) as { result?: unknown; error?: string } | null
    if (!res.ok || parsed?.error) {
      return { ok: false, error: parsed?.error || \`http_\${res.status}\`, uncertain: res.status >= 500 }
    }
    return { ok: true, result: parsed?.result }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'redis_network_error',
      uncertain: true,
    }
  }
}

function normalizeWebauthnPasskeyList(raw: unknown): StaffWebAuthnPasskeyRecord[] {
  if (!Array.isArray(raw)) return []
  const out: StaffWebAuthnPasskeyRecord[] = []
  for (const item of raw) {
    if (
      item &&
      typeof item === 'object' &&
      typeof (item as Partial<StaffWebAuthnPasskeyRecord>).credentialId === 'string' &&
      (item as Partial<StaffWebAuthnPasskeyRecord>).credentialId &&
      typeof (item as Partial<StaffWebAuthnPasskeyRecord>).publicKeySpkiBase64 === 'string' &&
      (item as Partial<StaffWebAuthnPasskeyRecord>).publicKeySpkiBase64
    ) {
      const rec = item as Partial<StaffWebAuthnPasskeyRecord>
      out.push({
        id: typeof rec.id === 'string' && rec.id ? rec.id : \`pk_\${randomUUID().slice(0, 10)}\`,
        label: typeof rec.label === 'string' && rec.label ? rec.label : 'Backoffice Passkey',
        createdAt:
          typeof rec.createdAt === 'string' && rec.createdAt ? rec.createdAt : new Date().toISOString(),
        credentialId: rec.credentialId!,
        publicKeySpkiBase64: rec.publicKeySpkiBase64!,
        signCount: typeof rec.signCount === 'number' && Number.isFinite(rec.signCount) ? rec.signCount : 0,
        ...(typeof rec.accountEmail === 'string' && rec.accountEmail
          ? { accountEmail: rec.accountEmail.trim().toLowerCase() }
          : {}),
        ...(typeof rec.accountCreatedAt === 'string' && rec.accountCreatedAt
          ? { accountCreatedAt: rec.accountCreatedAt }
          : {}),
      })
    }
  }
  return out
}

function loadLocalWebauthnPasskeysFromDisk(strict = false): void {
  if (!existsSync(WEBAUTHN_STORE_PATH)) {
    staffWebauthnPasskeys.clear()
    return
  }
  try {
    const parsed = JSON.parse(readFileSync(WEBAUTHN_STORE_PATH, 'utf8')) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      if (strict) throw new Error('Invalid local WebAuthn sidecar format.')
      return
    }
    staffWebauthnPasskeys.clear()
    for (const [staffId, rawList] of Object.entries(parsed)) {
      if (!staffId || removedStaffIds.has(staffId)) continue
      const normalized = normalizeWebauthnPasskeyList(rawList)
      if (normalized.length > 0) staffWebauthnPasskeys.set(staffId, normalized)
    }
  } catch (err) {
    if (strict) throw err
    // Ignore malformed local webauthn sidecar file in non-strict read path
  }
}

function serializeWebauthnPasskeys(): string {
  return \`\${JSON.stringify(Object.fromEntries(staffWebauthnPasskeys.entries()), null, 2)}\\n\`
}

export async function ensureStaffStateHydrated(): Promise<void> {
  if (!hasUpstashStaffStore()) {
    const isStrictDurable = Boolean(
      process.env.NODE_ENV === 'production' || Boolean(process.env.BACKOFFICE_OWNER_PASSWORD_HASH?.trim())
    )
    const didReconcile = reconcilePendingBootstrapCommitSync()
    if (didReconcile) {
      removedStaffIds.clear()
      revokedStaffBeforeMs.clear()
      revokedSessionIds.clear()
      staffWebauthnPasskeys.clear()
      staffAccounts.splice(0, staffAccounts.length, ...loadOrInitStaffAccounts())
    }
    if (existsSync(STAFF_STORE_PATH)) {
      try {
        const parsed = JSON.parse(readFileSync(STAFF_STORE_PATH, 'utf8')) as unknown
        applySerializedStaffSnapshot(parsed)
      } catch (err) {
        if (isStrictDurable) {
          throw new Error('Unable to read Backoffice staff store from disk.', { cause: err })
        }
      }
    }
    loadLocalMfaReplayStateFromDisk(isStrictDurable)
    loadLocalWebauthnPasskeysFromDisk(isStrictDurable)
    if (didReconcile) {
      evictRevokedLocalSessions()
    }
    return
  }

  const pipe = await runUpstashPipeline([
    ['HGETALL', 'bo:staff:accounts'],
    ['SMEMBERS', 'bo:staff:removed_ids'],
    ['HGETALL', 'bo:staff:revoked_before'],
    ['SMEMBERS', 'bo:staff:revoked_sids'],
    ['GET', 'bo:staff_state'],
    ['HGETALL', 'bo:staff:webauthn_passkeys'],
  ])
  if (!pipe.ok) {
    throw new Error('Unable to read Backoffice staff state from Upstash Redis.')
  }

  let accountsMap = parseRedisHashPairs(pipe.results[0]?.result)
  let removedList = Array.isArray(pipe.results[1]?.result)
    ? (pipe.results[1]!.result as unknown[]).map((v) => String(v || '')).filter(Boolean)
    : []
  let revokedBeforeMap = parseRedisHashPairs(pipe.results[2]?.result)
  let revokedSidList = Array.isArray(pipe.results[3]?.result)
    ? (pipe.results[3]!.result as unknown[]).map((v) => String(v || '')).filter(Boolean)
    : []
  const legacyRaw = typeof pipe.results[4]?.result === 'string' ? pipe.results[4]!.result : null
  let webauthnMap = parseRedisHashPairs(pipe.results[5]?.result)

  // Atomic Redis-side migration of legacy whole-state 'bo:staff_state' snapshot into per-key structures
  if (legacyRaw) {
    let legacy: {
      staff?: Partial<StaffAccountRecord>[]
      removedStaffIds?: string[]
      revokedStaffBefore?: Record<string, number>
      revokedSessionIds?: string[]
    } | null = null
    try {
      const parsedLegacy = JSON.parse(legacyRaw)
      if (parsedLegacy && typeof parsedLegacy === 'object' && !Array.isArray(parsedLegacy)) {
        legacy = parsedLegacy as {
          staff?: Partial<StaffAccountRecord>[]
          removedStaffIds?: string[]
          revokedStaffBefore?: Record<string, number>
          revokedSessionIds?: string[]
        }
      }
    } catch {
      // Ignore malformed legacy snapshot
    }
    if (legacy) {
      const legacyStaff: StaffAccountRecord[] = []
      if (Array.isArray(legacy.staff)) {
        for (let idx = 0; idx < legacy.staff.length; idx += 1) {
          const item = legacy.staff[idx]
          if (!item?.email || !item?.passwordHash) continue
          legacyStaff.push(normalizeStaffRecord(item, \`bo_staff_\${idx + 1}\`))
        }
      }
      const legacyRemovedIds = Array.isArray(legacy.removedStaffIds)
        ? legacy.removedStaffIds
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .map((id) => id.trim())
        : []
      const legacyRevokedBefore: Record<string, number> = {}
      if (legacy.revokedStaffBefore && typeof legacy.revokedStaffBefore === 'object') {
        for (const [staffId, ts] of Object.entries(legacy.revokedStaffBefore)) {
          if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
            legacyRevokedBefore[staffId] = ts
          }
        }
      }
      const legacyRevokedSids = Array.isArray(legacy.revokedSessionIds)
        ? legacy.revokedSessionIds.filter((s): s is string => typeof s === 'string' && s.length > 0)
        : []
      const migRes = await runUpstashEval(
        [
          JSON.stringify({
            removedStaffIds: legacyRemovedIds,
            staff: legacyStaff,
            revokedStaffBefore: legacyRevokedBefore,
            revokedSessionIds: legacyRevokedSids,
          }),
        ],
        {
          script: STAFF_MIGRATE_LEGACY_LUA,
          keys: [
            'bo:staff:accounts',
            'bo:staff:removed_ids',
            'bo:staff:revoked_before',
            'bo:staff:revoked_sids',
            'bo:staff_state',
          ],
        }
      )
      if (!migRes.ok) {
        throw new Error('Unable to migrate legacy Backoffice staff state in Upstash Redis.')
      }
      const refreshed = await runUpstashPipeline([
        ['HGETALL', 'bo:staff:accounts'],
        ['SMEMBERS', 'bo:staff:removed_ids'],
        ['HGETALL', 'bo:staff:revoked_before'],
        ['SMEMBERS', 'bo:staff:revoked_sids'],
        ['HGETALL', 'bo:staff:webauthn_passkeys'],
      ])
      if (!refreshed.ok) {
        throw new Error('Unable to refresh migrated Backoffice staff state from Upstash Redis.')
      }
      accountsMap = parseRedisHashPairs(refreshed.results[0]?.result)
      removedList = Array.isArray(refreshed.results[1]?.result)
        ? (refreshed.results[1]!.result as unknown[]).map((v) => String(v || '')).filter(Boolean)
        : []
      revokedBeforeMap = parseRedisHashPairs(refreshed.results[2]?.result)
      revokedSidList = Array.isArray(refreshed.results[3]?.result)
        ? (refreshed.results[3]!.result as unknown[]).map((v) => String(v || '')).filter(Boolean)
        : []
      webauthnMap = parseRedisHashPairs(refreshed.results[4]?.result)
    }
  }

  for (const id of removedList) removedStaffIds.add(id)

  const loadedRedisStaff: StaffAccountRecord[] = []
  const loadedRedisIds = new Set<string>()
  for (const [id, rawJson] of Object.entries(accountsMap)) {
    if (removedStaffIds.has(id)) continue
    try {
      const parsed = JSON.parse(rawJson) as Partial<StaffAccountRecord>
      if (!parsed?.email || !parsed?.passwordHash) continue
      const normalized = normalizeStaffRecord({ ...parsed, id })
      loadedRedisStaff.push(normalized)
      loadedRedisIds.add(normalized.id)
    } catch {
      // Ignore malformed Redis staff entry
    }
  }
  if (loadedRedisStaff.length > 0) {
    const invitedStaffUuidRe = /^bo_[0-9a-f]{8}-[0-9a-f]$/i
    const isOwnerSlotStaff = (rec: { id: string; role: StaffRole }): boolean =>
      /^bo_owner_\\d+$/.test(rec.id) ||
      (rec.role === 'superadmin' && !invitedStaffUuidRe.test(rec.id))
    const hasRedisOwner = loadedRedisStaff.some(isOwnerSlotStaff)
    const redisEmails = new Set(loadedRedisStaff.map((r) => r.email.toLowerCase()))
    const retained = staffAccounts.filter((s) => {
      if (removedStaffIds.has(s.id)) return false
      if (loadedRedisIds.has(s.id)) return false
      if (redisEmails.has(s.email.toLowerCase())) return false
      if (hasRedisOwner && isOwnerSlotStaff(s)) return false
      return true
    })
    staffAccounts.splice(0, staffAccounts.length, ...retained, ...loadedRedisStaff)
  } else if (removedStaffIds.size > 0 && staffAccounts.length > 1) {
    const filtered = staffAccounts.filter((s) => !removedStaffIds.has(s.id))
    if (filtered.length > 0) {
      staffAccounts.splice(0, staffAccounts.length, ...filtered)
    }
  }
  for (const [staffId, rawTs] of Object.entries(revokedBeforeMap)) {
    const ts = Number(rawTs)
    if (Number.isFinite(ts) && ts > 0) {
      const prev = revokedStaffBeforeMs.get(staffId) ?? 0
      if (ts > prev) revokedStaffBeforeMs.set(staffId, ts)
    }
  }
  for (const sid of revokedSidList) {
    revokedSessionIds.add(sid)
  }
  staffWebauthnPasskeys.clear()
  for (const [staffId, rawWaJson] of Object.entries(webauthnMap)) {
    if (!staffId || removedStaffIds.has(staffId)) continue
    try {
      const normalized = normalizeWebauthnPasskeyList(JSON.parse(rawWaJson))
      if (normalized.length > 0) staffWebauthnPasskeys.set(staffId, normalized)
    } catch {
      // Ignore malformed Redis webauthn entry
    }
  }
  evictRevokedLocalSessions()
}

function serializeMfaReplayState(): string {
  const nowMs = Date.now()
  for (const [chalId, exp] of consumedMfaChallenges.entries()) {
    if (exp <= nowMs) consumedMfaChallenges.delete(chalId)
  }
  for (const [chalId, rec] of consumedRecoveryReceipts.entries()) {
    if (rec.expiresAtMs <= nowMs || removedStaffIds.has(rec.staffId)) {
      consumedRecoveryReceipts.delete(chalId)
    }
  }
  for (const [jti, exp] of usedPasswordResetJtis.entries()) {
    if (exp <= nowMs) usedPasswordResetJtis.delete(jti)
  }
  return \`\${JSON.stringify(
    {
      consumedMfaChallenges: Object.fromEntries(consumedMfaChallenges.entries()),
      consumedRecoveryReceipts: Object.fromEntries(consumedRecoveryReceipts.entries()),
      usedPasswordResetJtis: Object.fromEntries(usedPasswordResetJtis.entries()),
    },
    null,
    2
  )}\\n\`
}

function loadLocalMfaReplayStateFromDisk(strict = false): void {
  const pruneNowMs = Date.now()
  for (const [chalId, rec] of consumedRecoveryReceipts.entries()) {
    if (rec.expiresAtMs <= pruneNowMs || removedStaffIds.has(rec.staffId)) {
      consumedRecoveryReceipts.delete(chalId)
    }
  }
  if (!existsSync(MFA_STATE_STORE_PATH)) return
  try {
    const parsed = JSON.parse(readFileSync(MFA_STATE_STORE_PATH, 'utf8')) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      if (strict) throw new Error('Invalid local MFA replay state sidecar format.')
      return
    }
    const obj = parsed as {
      consumedMfaChallenges?: Record<string, unknown>
      consumedRecoveryReceipts?: Record<
        string,
        { staffId?: unknown; codeHash?: unknown; sid?: unknown; expiresAtMs?: unknown }
      >
      usedPasswordResetJtis?: Record<string, unknown>
    }
    const nowMs = Date.now()
    if (obj.consumedMfaChallenges && typeof obj.consumedMfaChallenges === 'object') {
      for (const [chalId, rawExp] of Object.entries(obj.consumedMfaChallenges)) {
        if (chalId && typeof rawExp === 'number' && Number.isFinite(rawExp) && rawExp > nowMs) {
          const prev = consumedMfaChallenges.get(chalId) ?? 0
          if (rawExp > prev) consumedMfaChallenges.set(chalId, rawExp)
        }
      }
    }
    if (obj.consumedRecoveryReceipts && typeof obj.consumedRecoveryReceipts === 'object') {
      for (const [chalId, rec] of Object.entries(obj.consumedRecoveryReceipts)) {
        if (
          chalId &&
          rec &&
          typeof rec.staffId === 'string' &&
          !removedStaffIds.has(rec.staffId) &&
          typeof rec.codeHash === 'string' &&
          typeof rec.sid === 'string' &&
          typeof rec.expiresAtMs === 'number' &&
          rec.expiresAtMs > nowMs &&
          !consumedRecoveryReceipts.has(chalId)
        ) {
          consumedRecoveryReceipts.set(chalId, {
            staffId: rec.staffId,
            codeHash: rec.codeHash,
            sid: rec.sid,
            expiresAtMs: rec.expiresAtMs,
          })
        }
      }
    }
    if (obj.usedPasswordResetJtis && typeof obj.usedPasswordResetJtis === 'object') {
      for (const [jti, rawExp] of Object.entries(obj.usedPasswordResetJtis)) {
        if (jti && typeof rawExp === 'number' && Number.isFinite(rawExp) && rawExp > nowMs) {
          const prev = usedPasswordResetJtis.get(jti) ?? 0
          if (rawExp > prev) usedPasswordResetJtis.set(jti, rawExp)
        }
      }
    }
  } catch (err) {
    if (strict) throw err
  }
}

function serializeStaffState(): string {
  const nowMs = Date.now()
  for (const [chalId, exp] of consumedMfaChallenges.entries()) {
    if (exp <= nowMs) consumedMfaChallenges.delete(chalId)
  }
  for (const [chalId, rec] of consumedRecoveryReceipts.entries()) {
    if (rec.expiresAtMs <= nowMs || removedStaffIds.has(rec.staffId)) {
      consumedRecoveryReceipts.delete(chalId)
    }
  }
  for (const [jti, exp] of usedPasswordResetJtis.entries()) {
    if (exp <= nowMs) usedPasswordResetJtis.delete(jti)
  }
  return \`\${JSON.stringify(
    {
      staff: staffAccounts,
      removedStaffIds: [...removedStaffIds],
      revokedStaffBefore: Object.fromEntries(revokedStaffBeforeMs.entries()),
      revokedSessionIds: [...revokedSessionIds],
      consumedMfaChallenges: Object.fromEntries(consumedMfaChallenges.entries()),
      consumedRecoveryReceipts: Object.fromEntries(consumedRecoveryReceipts.entries()),
      usedPasswordResetJtis: Object.fromEntries(usedPasswordResetJtis.entries()),
    },
    null,
    2
  )}\\n\`
}

function isLockOwnerPidDead(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return false
  } catch (err) {
    return (err as NodeJS.ErrnoException | null)?.code === 'ESRCH'
  }
}

const RUNTIME_SHARED_NETWORK_FS_MAGICS = new Set([
  0x6969,
  0xff534d42,
  0xfe534d42,
  0x517b,
  0x65735546,
  0x65735543,
  0x00c36400,
  0x0bd00bd0,
  0x01021997,
])
const RUNTIME_SHARED_NETWORK_FS_TYPES_RE =
  /^(?:nfs|nfs4|cifs|smb|smb2|smb3|smbfs|efs|ceph|lustre|glusterfs|9p|afs|ncpfs|coda|ocfs2|gfs2|fuse\\.(?:sshfs|s3fs|gcsfuse|rclone|glusterfs|ceph))$/i

function assertSingleHostRuntimeStorePath(targetPath: string): void {
  const dir = dirname(resolve(targetPath))
  try {
    if (typeof statfsSync === 'function' && existsSync(dir)) {
      const info = statfsSync(dir)
      if (info && typeof info.type === 'number' && RUNTIME_SHARED_NETWORK_FS_MAGICS.has(info.type >>> 0)) {
        throw new Error('ERR_SHARED_FS')
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'ERR_SHARED_FS') {
      throw new Error(
        'Refusing file-backed BACKOFFICE_STAFF_STORE_PATH on a shared/network filesystem. File-backed Backoffice state requires a single-host, single-PID-namespace local filesystem; configure UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN for multi-host or multi-container deployments.'
      )
    }
  }
  try {
    if (existsSync('/proc/self/mountinfo') && existsSync(dir)) {
      const realDir = realpathSync(dir)
      let bestMountLen = -1
      let bestFsType = ''
      for (const line of readFileSync('/proc/self/mountinfo', 'utf8').split(/\\r?\\n/)) {
        if (!line) continue
        const sepIdx = line.indexOf(' - ')
        if (sepIdx <= 0) continue
        const left = line.slice(0, sepIdx).split(' ')
        const right = line.slice(sepIdx + 3).split(' ')
        const mountPoint = (left[4] || '').replace(/\\\\040/g, ' ')
        const fsType = right[0] || ''
        if (
          mountPoint &&
          (realDir === mountPoint ||
            realDir.startsWith(mountPoint === '/' ? '/' : \`\${mountPoint}/\`)) &&
          mountPoint.length > bestMountLen
        ) {
          bestMountLen = mountPoint.length
          bestFsType = fsType
        }
      }
      if (bestFsType && RUNTIME_SHARED_NETWORK_FS_TYPES_RE.test(bestFsType)) {
        throw new Error(
          \`Refusing file-backed BACKOFFICE_STAFF_STORE_PATH on shared mount type '\${bestFsType}'. File-backed Backoffice state requires a single-host, single-PID-namespace local filesystem; configure UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN for multi-host or multi-container deployments.\`
        )
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Refusing file-backed BACKOFFICE_STAFF_STORE_PATH')) {
      throw err
    }
  }
}

function readRuntimeLockHostBootId(): string {
  let baseId = ''
  try {
    baseId = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8')
      .trim()
      .replace(/[:~\\s]/g, '_')
  } catch {
    // Non-Linux or inaccessible /proc
  }
  if (!baseId) {
    baseId = (hostname() || 'host').replace(/[:~\\s]/g, '_')
  }
  try {
    const pidNs = readlinkSync('/proc/self/ns/pid').trim().replace(/[:~[\\]\\s]/g, '_')
    if (pidNs) return \`\${baseId}~\${pidNs}\`
  } catch {
    // Non-Linux or inaccessible /proc/self/ns/pid
  }
  return baseId
}

function readRuntimeLockProcStartTicks(pid: number): string {
  if (!Number.isInteger(pid) || pid <= 0) return 'na'
  try {
    const stat = readFileSync(\`/proc/\${pid}/stat\`, 'utf8')
    const closeIdx = stat.lastIndexOf(') ')
    if (closeIdx < 0) return 'na'
    const fields = stat.slice(closeIdx + 2).trim().split(/\\s+/)
    const startTicks = fields[19]
    return startTicks && /^\\d+$/.test(startTicks) ? startTicks : 'na'
  } catch {
    return 'na'
  }
}

const RUNTIME_LOCK_SOCKET_PROBE_JS =
  'const net=require("node:net");const s=net.connect(process.argv[1]);const t=setTimeout(()=>{s.destroy();process.stdout.write("ERR:TIMEOUT");process.exit(0)},1200);s.on("connect",()=>{clearTimeout(t);s.destroy();process.stdout.write("LIVE");process.exit(0)});s.on("error",(e)=>{clearTimeout(t);process.stdout.write("ERR:"+String(e&&e.code||"UNKNOWN"));process.exit(0)});'

function bindRuntimeLockLivenessSocket(lockPath: string): { marker: string; close: () => void } {
  const lockDir = dirname(resolve(lockPath))
  const nonce = randomBytes(6).toString('hex')
  const sockName = \`.bo-lck-\${nonce}.sock\`
  const fullSockPath = join(lockDir, sockName)
  const srv = createNetServer()
  srv.on('error', () => {})
  srv.unref()
  let dirFd = -1
  let bound = false
  try {
    if (existsSync('/proc/self/fd')) {
      dirFd = openSync(lockDir, fsConstants.O_RDONLY | (fsConstants.O_DIRECTORY ?? 0))
      srv.listen(\`/proc/self/fd/\${dirFd}/\${sockName}\`)
      bound = true
    }
  } catch {
    bound = false
  } finally {
    if (dirFd >= 0) {
      try {
        closeSync(dirFd)
      } catch {}
    }
  }
  if (!bound) {
    try {
      srv.listen(fullSockPath)
      bound = true
    } catch {
      bound = false
    }
  }
  return {
    marker: bound ? \`s1-\${nonce}\` : \`n0-\${nonce}\`,
    close: () => {
      try {
        srv.close()
      } catch {}
      if (bound) {
        try {
          unlinkSync(fullSockPath)
        } catch {}
      }
    },
  }
}

function unlinkDeadRuntimeLockTokenSocket(targetLockPath: string, rawToken: string): void {
  const parts = String(rawToken || '').trim().split(':')
  if ((parts[2] !== 'v2' && parts[0] !== 'v2') || parts.length < 7) return
  const marker = parts[6] || ''
  if (!/^s1-[0-9a-f]{12}$/.test(marker)) return
  try {
    unlinkSync(join(dirname(resolve(targetLockPath)), \`.bo-lck-\${marker.slice(3)}.sock\`))
  } catch {}
}

function isRuntimeLockTokenStale(
  raw: string,
  fallbackMtimeMs: number,
  defaultLeaseMs: number,
  currentBootId: string,
  lockPath?: string
): boolean {
  const parts = String(raw || '').trim().split(':')
  let ownerPid = Number.NaN
  let createdMs = Number.NaN
  let ownerLeaseMs = defaultLeaseMs
  let ownerBootId = ''
  let ownerProcStart = 'na'
  let ownerSockMarker = ''
  if (parts[2] === 'v2' && parts.length >= 7) {
    ownerPid = Number.parseInt(parts[0] || '', 10)
    createdMs = Number.parseInt(parts[1] || '', 10)
    const parsedLease = Number.parseInt(parts[3] || '', 10)
    if (Number.isFinite(parsedLease) && parsedLease > 0) ownerLeaseMs = parsedLease
    ownerBootId = parts[4] || ''
    ownerProcStart = parts[5] || 'na'
    ownerSockMarker = parts[6] || ''
  } else if (parts[0] === 'v2' && parts.length >= 7) {
    ownerPid = Number.parseInt(parts[1] || '', 10)
    createdMs = Number.parseInt(parts[2] || '', 10)
    const parsedLease = Number.parseInt(parts[3] || '', 10)
    if (Number.isFinite(parsedLease) && parsedLease > 0) ownerLeaseMs = parsedLease
    ownerBootId = parts[4] || ''
    ownerProcStart = parts[5] || 'na'
    ownerSockMarker = parts[6] || ''
  } else {
    ownerPid = Number.parseInt(parts[0] || '', 10)
    createdMs = Number.parseInt(parts[1] || '', 10)
  }
  const ageMs =
    Number.isFinite(createdMs) && createdMs > 0
      ? Date.now() - createdMs
      : Date.now() - fallbackMtimeMs
  if (ownerBootId && currentBootId && ownerBootId !== currentBootId) {
    const [ownerHost, ownerNs = ''] = ownerBootId.split('~')
    const [curHost, curNs = ''] = currentBootId.split('~')
    if (ownerHost && curHost && ownerHost === curHost && ownerNs && curNs && ownerNs !== curNs) {
      if (ageMs > ownerLeaseMs && lockPath && /^s1-[0-9a-f]{12}$/.test(ownerSockMarker)) {
        const lockDir = dirname(resolve(lockPath))
        const probeSockName = \`.bo-lck-\${ownerSockMarker.slice(3)}.sock\`
        const probeRes = spawnSync(
          process.execPath,
          ['-e', RUNTIME_LOCK_SOCKET_PROBE_JS, \`./\${probeSockName}\`],
          { cwd: lockDir, encoding: 'utf8', timeout: 1500 }
        )
        const probeOut = String(probeRes?.stdout || '').trim()
        if (probeOut === 'ERR:ECONNREFUSED') {
          return true
        }
      }
      throw new Error(
        'Refusing concurrent access to file-backed BACKOFFICE_STAFF_STORE_PATH across multiple containers/PID namespaces. File-backed Backoffice state requires a single-host, single-PID-namespace deployment; configure UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN for multi-container deployments.'
      )
    }
    return ageMs > ownerLeaseMs
  }
  const hasValidOwnerPid = Number.isInteger(ownerPid) && ownerPid > 0
  if (!hasValidOwnerPid) return ageMs > ownerLeaseMs
  if (isLockOwnerPidDead(ownerPid)) return true
  if (ownerProcStart !== 'na') {
    const liveProcStart = readRuntimeLockProcStartTicks(ownerPid)
    if (liveProcStart !== 'na' && liveProcStart !== ownerProcStart) return true
  }
  return false
}

function withExclusiveFileLockSync<T>(lockPath: string, fn: (assertHeld: () => void) => T): T {
  assertSingleHostRuntimeStorePath(lockPath)
  const waitBuf = new Int32Array(new SharedArrayBuffer(4))
  const leaseMs = 30_000
  const currentBootId = readRuntimeLockHostBootId()
  const selfProcStart = readRuntimeLockProcStartTicks(process.pid)
  const reapPath = \`\${lockPath}.reap\`
  const deadline = Date.now() + 5_000
  const livenessSock = bindRuntimeLockLivenessSocket(lockPath)
  let acquired = false
  let acquiredAtMs = 0
  let lockToken = ''
  try {
    while (!acquired) {
      acquiredAtMs = Date.now()
      lockToken = \`\${process.pid}:\${acquiredAtMs}:v2:\${leaseMs}:\${currentBootId}:\${selfProcStart}:\${livenessSock.marker}\`
      try {
        const fd = openSync(lockPath, 'wx', 0o600)
        try {
          writeFileSync(fd, lockToken, 'utf8')
        } finally {
          closeSync(fd)
        }
        acquired = true
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | null)?.code
        if (code === 'EEXIST') {
          let fatalRuntimeLockErr: Error | null = null
          try {
            const st = statSync(lockPath)
            const raw = readFileSync(lockPath, 'utf8').trim()
            if (isRuntimeLockTokenStale(raw, st.mtimeMs, leaseMs, currentBootId, lockPath)) {
              const reapSock = bindRuntimeLockLivenessSocket(reapPath)
              const reapToken = \`\${process.pid}:\${Date.now()}:v2:5000:\${currentBootId}:\${selfProcStart}:\${reapSock.marker}\`
              let reapAcquired = false
              try {
                const rfd = openSync(reapPath, 'wx', 0o600)
                try {
                  writeFileSync(rfd, reapToken, 'utf8')
                } finally {
                  closeSync(rfd)
                }
                reapAcquired = true
              } catch (reapErr) {
                reapSock.close()
                if ((reapErr as NodeJS.ErrnoException | null)?.code === 'EEXIST') {
                  try {
                    const rst = statSync(reapPath)
                    const rraw = readFileSync(reapPath, 'utf8').trim()
                    if (isRuntimeLockTokenStale(rraw, rst.mtimeMs, 5_000, currentBootId, reapPath)) {
                      const rstNow = statSync(reapPath)
                      if (rstNow.ino === rst.ino && readFileSync(reapPath, 'utf8').trim() === rraw) {
                        unlinkSync(reapPath)
                        unlinkDeadRuntimeLockTokenSocket(reapPath, rraw)
                      }
                    }
                  } catch {
                    // Concurrent reaper release
                  }
                }
              }
              if (reapAcquired) {
                try {
                  const stNow = statSync(lockPath)
                  const rawNow = readFileSync(lockPath, 'utf8').trim()
                  if (stNow.ino === st.ino && rawNow === raw) {
                    unlinkSync(lockPath)
                    unlinkDeadRuntimeLockTokenSocket(lockPath, raw)
                  }
                } catch {
                  // Concurrent unlock
                } finally {
                  try {
                    if (readFileSync(reapPath, 'utf8').trim() === reapToken) {
                      unlinkSync(reapPath)
                    }
                  } catch {
                    // Reaper lock already cleaned up
                  }
                  reapSock.close()
                }
              }
            }
          } catch (reapCheckErr) {
            if (
              reapCheckErr instanceof Error &&
              reapCheckErr.message.startsWith(
                'Refusing concurrent access to file-backed BACKOFFICE_STAFF_STORE_PATH'
              )
            ) {
              fatalRuntimeLockErr = reapCheckErr
            }
          }
          if (fatalRuntimeLockErr) throw fatalRuntimeLockErr
          if (Date.now() >= deadline) {
            throw new Error(\`Timed out waiting for exclusive file lock \${lockPath}\`)
          }
          Atomics.wait(waitBuf, 0, 0, 10)
          continue
        }
        throw err
      }
    }
  } catch (acquireErr) {
    if (!acquired) livenessSock.close()
    throw acquireErr
  }
  const assertHeld = (): void => {
    if (!existsSync(lockPath) || readFileSync(lockPath, 'utf8') !== lockToken) {
      throw new Error(\`Lost exclusive file lock ownership on \${lockPath}\`)
    }
  }
  try {
    return fn(assertHeld)
  } finally {
    try {
      if (readFileSync(lockPath, 'utf8') === lockToken) {
        unlinkSync(lockPath)
      }
    } catch {
      // Lock already cleaned up
    } finally {
      livenessSock.close()
    }
  }
}

function writeFileAtomicSync(targetPath: string, content: string): void {
  const tmpPath = \`\${targetPath}.tmp.\${process.pid}.\${randomUUID().slice(0, 8)}\`
  try {
    writeFileSync(tmpPath, content, { mode: 0o600 })
    chmodSync(tmpPath, 0o600)
    renameSync(tmpPath, targetPath)
    chmodSync(targetPath, 0o600)
  } catch (err) {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath)
    } catch {
      // Ignore cleanup error
    }
    throw err
  }
}

function restoreFileAtomic0600Sync(targetPath: string, prevRaw: string | null): void {
  if (prevRaw === null) {
    if (existsSync(targetPath)) unlinkSync(targetPath)
    return
  }
  writeFileAtomicSync(targetPath, prevRaw)
}

function reconcilePendingBootstrapCommitSync(heldLocks?: {
  assertStaffHeld: () => void
  assertWebauthnHeld?: () => void
}): boolean {
  if (hasUpstashStaffStore() || !existsSync(BOOTSTRAP_COMMIT_MARKER_PATH)) {
    return false
  }
  assertStaffStoreExcludedFromDockerContext(WORKSPACE_ROOT, STAFF_STORE_PATH)
  mkdirSync(dirname(STAFF_STORE_PATH), { recursive: true })
  const runUnderBothLocks = (assertBothHeld: () => void): boolean => {
    if (!existsSync(BOOTSTRAP_COMMIT_MARKER_PATH)) return false
    type CommitMarkerPayload = {
      staffRaw: string
      mfaRaw: string
      ownerEnvRaw: string
      webauthnRaw: string | null
      prunedStaffIds: string[]
      prevStaffRaw: string | null
      prevMfaRaw: string | null
      prevOwnerEnvRaw: string | null
      prevWebauthnRaw: string | null
    }
    let marker: CommitMarkerPayload | null = null
    try {
      const parsedMarker = JSON.parse(readFileSync(BOOTSTRAP_COMMIT_MARKER_PATH, 'utf8')) as Record<
        string,
        unknown
      >
      if (
        parsedMarker &&
        typeof parsedMarker === 'object' &&
        !Array.isArray(parsedMarker) &&
        typeof parsedMarker.staffRaw === 'string' &&
        typeof parsedMarker.mfaRaw === 'string' &&
        typeof parsedMarker.ownerEnvRaw === 'string' &&
        (parsedMarker.webauthnRaw === null || typeof parsedMarker.webauthnRaw === 'string') &&
        (parsedMarker.prevStaffRaw === null || typeof parsedMarker.prevStaffRaw === 'string') &&
        (parsedMarker.prevMfaRaw === null || typeof parsedMarker.prevMfaRaw === 'string') &&
        (parsedMarker.prevOwnerEnvRaw === null || typeof parsedMarker.prevOwnerEnvRaw === 'string') &&
        (parsedMarker.prevWebauthnRaw === null || typeof parsedMarker.prevWebauthnRaw === 'string')
      ) {
        marker = {
          staffRaw: parsedMarker.staffRaw,
          mfaRaw: parsedMarker.mfaRaw,
          ownerEnvRaw: parsedMarker.ownerEnvRaw,
          webauthnRaw: parsedMarker.webauthnRaw,
          prunedStaffIds: Array.isArray(parsedMarker.prunedStaffIds)
            ? parsedMarker.prunedStaffIds.filter(
                (id): id is string => typeof id === 'string' && id.length > 0
              )
            : [],
          prevStaffRaw: parsedMarker.prevStaffRaw,
          prevMfaRaw: parsedMarker.prevMfaRaw,
          prevOwnerEnvRaw: parsedMarker.prevOwnerEnvRaw,
          prevWebauthnRaw: parsedMarker.prevWebauthnRaw,
        }
      }
    } catch {
      marker = null
    }
    if (!marker) {
      throw new Error(
        \`ERR_PENDING_BOOTSTRAP_MARKER_UNREADABLE: Incomplete owner bootstrap commit marker (\${BOOTSTRAP_COMMIT_MARKER_PATH}) is unreadable; reconcile \${STAFF_STORE_PATH} and sidecars before retrying.\`
      )
    }
    const parsePlainObjectOrThrow = (raw: string, label: string): Record<string, unknown> => {
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch (parseErr) {
        throw new Error(
          \`ERR_PENDING_BOOTSTRAP_SIDECAR_INVALID: Sidecar file (\${label}) is unreadable during bootstrap commit recovery; reconcile manually before retrying.\`,
          { cause: parseErr }
        )
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(
          \`ERR_PENDING_BOOTSTRAP_SIDECAR_INVALID: Sidecar file (\${label}) has invalid JSON structure during bootstrap commit recovery; reconcile manually before retrying.\`
        )
      }
      return parsed as Record<string, unknown>
    }
    const mergeNumericMapsMax = (baseObj: unknown, liveObj: unknown): Record<string, number> => {
      const out: Record<string, number> = {}
      for (const src of [baseObj, liveObj]) {
        if (!src || typeof src !== 'object' || Array.isArray(src)) continue
        for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
          if (typeof v === 'number' && v > (Number(out[k]) || 0)) out[k] = v
        }
      }
      return out
    }
    const prunedSet = new Set(marker.prunedStaffIds)
    const diskStaffRaw = existsSync(STAFF_STORE_PATH) ? readFileSync(STAFF_STORE_PATH, 'utf8') : null
    const diskMfaRaw = existsSync(MFA_STATE_STORE_PATH)
      ? readFileSync(MFA_STATE_STORE_PATH, 'utf8')
      : null
    const diskWebauthnRaw = existsSync(WEBAUTHN_STORE_PATH)
      ? readFileSync(WEBAUTHN_STORE_PATH, 'utf8')
      : null
    const diskOwnerEnvRaw = existsSync(OWNER_BOOTSTRAP_ENV_PATH)
      ? readFileSync(OWNER_BOOTSTRAP_ENV_PATH, 'utf8')
      : null

    if (diskStaffRaw === marker.staffRaw) {
      if (diskMfaRaw === marker.mfaRaw) {
        // Already committed and unchanged
      } else if (diskMfaRaw === marker.prevMfaRaw) {
        assertBothHeld()
        writeFileAtomicSync(MFA_STATE_STORE_PATH, marker.mfaRaw)
      } else {
        const targetMfa = parsePlainObjectOrThrow(marker.mfaRaw, MFA_STATE_STORE_PATH)
        const liveMfa =
          diskMfaRaw !== null ? parsePlainObjectOrThrow(diskMfaRaw, MFA_STATE_STORE_PATH) : {}
        const mergedReceipts: Record<string, unknown> = {}
        for (const src of [targetMfa.consumedRecoveryReceipts, liveMfa.consumedRecoveryReceipts]) {
          if (!src || typeof src !== 'object' || Array.isArray(src)) continue
          for (const [chalId, rec] of Object.entries(src as Record<string, unknown>)) {
            if (!rec || typeof rec !== 'object') continue
            if (prunedSet.has(String((rec as { staffId?: unknown }).staffId || ''))) continue
            mergedReceipts[chalId] = rec
          }
        }
        const mergedMfa = {
          consumedMfaChallenges: mergeNumericMapsMax(
            targetMfa.consumedMfaChallenges,
            liveMfa.consumedMfaChallenges
          ),
          consumedRecoveryReceipts: mergedReceipts,
          usedPasswordResetJtis: mergeNumericMapsMax(
            targetMfa.usedPasswordResetJtis,
            liveMfa.usedPasswordResetJtis
          ),
        }
        assertBothHeld()
        writeFileAtomicSync(MFA_STATE_STORE_PATH, \`\${JSON.stringify(mergedMfa, null, 2)}\\n\`)
      }
      const expectedPostWa =
        marker.webauthnRaw !== null ? marker.webauthnRaw : marker.prevWebauthnRaw
      if (diskWebauthnRaw === expectedPostWa) {
        // Already committed and unchanged
      } else if (diskWebauthnRaw === marker.prevWebauthnRaw) {
        if (marker.webauthnRaw !== null) {
          assertBothHeld()
          writeFileAtomicSync(WEBAUTHN_STORE_PATH, marker.webauthnRaw)
        }
      } else if (diskWebauthnRaw === null) {
        if (expectedPostWa !== null) {
          assertBothHeld()
          writeFileAtomicSync(WEBAUTHN_STORE_PATH, expectedPostWa)
        }
      } else {
        const liveWa = parsePlainObjectOrThrow(diskWebauthnRaw, WEBAUTHN_STORE_PATH)
        let waChanged = false
        for (const id of marker.prunedStaffIds) {
          if (id in liveWa) {
            delete liveWa[id]
            waChanged = true
          }
        }
        if (waChanged) {
          assertBothHeld()
          writeFileAtomicSync(WEBAUTHN_STORE_PATH, \`\${JSON.stringify(liveWa, null, 2)}\\n\`)
        }
      }
      if (
        diskOwnerEnvRaw === marker.prevOwnerEnvRaw ||
        (diskOwnerEnvRaw === null && marker.prevOwnerEnvRaw !== null)
      ) {
        assertBothHeld()
        writeFileAtomicSync(OWNER_BOOTSTRAP_ENV_PATH, marker.ownerEnvRaw)
      }
      assertBothHeld()
      unlinkSync(BOOTSTRAP_COMMIT_MARKER_PATH)
      return true
    }

    if (diskStaffRaw === marker.prevStaffRaw) {
      if (diskOwnerEnvRaw === marker.ownerEnvRaw) {
        assertBothHeld()
        restoreFileAtomic0600Sync(OWNER_BOOTSTRAP_ENV_PATH, marker.prevOwnerEnvRaw)
      }
      if (diskWebauthnRaw === marker.prevWebauthnRaw) {
        // Untouched pre-commit sidecar
      } else if (marker.webauthnRaw !== null && diskWebauthnRaw === marker.webauthnRaw) {
        assertBothHeld()
        restoreFileAtomic0600Sync(WEBAUTHN_STORE_PATH, marker.prevWebauthnRaw)
      } else if (diskWebauthnRaw === null) {
        if (marker.prevWebauthnRaw !== null) {
          throw new Error(
            \`ERR_PENDING_BOOTSTRAP_SIDECAR_INVALID: Sidecar file (\${WEBAUTHN_STORE_PATH}) is missing during bootstrap commit rollback; reconcile manually before retrying.\`
          )
        }
      } else {
        const liveWa = parsePlainObjectOrThrow(diskWebauthnRaw, WEBAUTHN_STORE_PATH)
        if (marker.prevWebauthnRaw !== null && marker.prunedStaffIds.length > 0) {
          const prevWa = parsePlainObjectOrThrow(marker.prevWebauthnRaw, WEBAUTHN_STORE_PATH)
          let restored = false
          for (const id of marker.prunedStaffIds) {
            if (id in prevWa && !(id in liveWa)) {
              liveWa[id] = prevWa[id]
              restored = true
            }
          }
          if (restored) {
            assertBothHeld()
            writeFileAtomicSync(WEBAUTHN_STORE_PATH, \`\${JSON.stringify(liveWa, null, 2)}\\n\`)
          }
        }
      }
      if (diskMfaRaw === marker.prevMfaRaw) {
        // Untouched pre-commit MFA sidecar
      } else if (diskMfaRaw === marker.mfaRaw) {
        assertBothHeld()
        restoreFileAtomic0600Sync(MFA_STATE_STORE_PATH, marker.prevMfaRaw)
      } else {
        const liveMfa = parsePlainObjectOrThrow(diskMfaRaw ?? '', MFA_STATE_STORE_PATH)
        if (marker.prevMfaRaw !== null) {
          const prevMfa = parsePlainObjectOrThrow(marker.prevMfaRaw, MFA_STATE_STORE_PATH)
          const mergedReceipts: Record<string, unknown> = {}
          for (const src of [prevMfa.consumedRecoveryReceipts, liveMfa.consumedRecoveryReceipts]) {
            if (!src || typeof src !== 'object' || Array.isArray(src)) continue
            for (const [chalId, rec] of Object.entries(src as Record<string, unknown>)) {
              if (rec && typeof rec === 'object') mergedReceipts[chalId] = rec
            }
          }
          const mergedMfa = {
            consumedMfaChallenges: mergeNumericMapsMax(
              prevMfa.consumedMfaChallenges,
              liveMfa.consumedMfaChallenges
            ),
            consumedRecoveryReceipts: mergedReceipts,
            usedPasswordResetJtis: mergeNumericMapsMax(
              prevMfa.usedPasswordResetJtis,
              liveMfa.usedPasswordResetJtis
            ),
          }
          assertBothHeld()
          writeFileAtomicSync(MFA_STATE_STORE_PATH, \`\${JSON.stringify(mergedMfa, null, 2)}\\n\`)
        }
      }
      assertBothHeld()
      unlinkSync(BOOTSTRAP_COMMIT_MARKER_PATH)
      return true
    }

    throw new Error(
      \`ERR_PENDING_BOOTSTRAP_DIVERGED: Detected incomplete owner bootstrap commit marker (\${BOOTSTRAP_COMMIT_MARKER_PATH}) whose staff store no longer matches pre-commit or post-commit state; reconcile files manually before retrying.\`
    )
  }

  const runWithOwnerEnvLock = (assertStoreLocksHeld: () => void): boolean =>
    withExclusiveFileLockSync(\`\${OWNER_BOOTSTRAP_ENV_PATH}.lock\`, (assertOwnerEnvHeld) =>
      runUnderBothLocks(() => {
        assertStoreLocksHeld()
        assertOwnerEnvHeld()
      })
    )

  if (heldLocks) {
    if (heldLocks.assertWebauthnHeld) {
      return runWithOwnerEnvLock(() => {
        heldLocks.assertStaffHeld()
        heldLocks.assertWebauthnHeld!()
      })
    }
    return withExclusiveFileLockSync(\`\${WEBAUTHN_STORE_PATH}.lock\`, (assertWebauthnHeld) =>
      runWithOwnerEnvLock(() => {
        heldLocks.assertStaffHeld()
        assertWebauthnHeld()
      })
    )
  }
  return withExclusiveFileLockSync(\`\${STAFF_STORE_PATH}.lock\`, (assertStaffHeld) =>
    withExclusiveFileLockSync(\`\${WEBAUTHN_STORE_PATH}.lock\`, (assertWebauthnHeld) =>
      runWithOwnerEnvLock(() => {
        assertStaffHeld()
        assertWebauthnHeld()
      })
    )
  )
}

async function commitDurableStaffMutation(
  evalArgv: string[],
  applyLocalMutation: () => void,
  options?: {
    strict?: boolean
    extraKeys?: string[]
    onRedisResult?: (rawResult: unknown) => void
    localStore?: 'staff' | 'webauthn'
    localCleanupWebauthnStaffId?: string
    reloadWebauthnUnderLock?: boolean
  }
): Promise<boolean> {
  const hasRedis = hasUpstashStaffStore()
  if (hasRedis) {
    const res = await runUpstashEval(
      evalArgv,
      options?.extraKeys?.length
        ? {
            keys: [
              'bo:staff:accounts',
              'bo:staff:removed_ids',
              'bo:staff:revoked_before',
              'bo:staff:revoked_sids',
              ...options.extraKeys,
            ],
          }
        : undefined
    )
    if (!res.ok) {
      if (res.uncertain) {
        await ensureStaffStateHydrated().catch(() => undefined)
      }
      if (res.error?.includes('ERR_DUPLICATE_STAFF_EMAIL')) {
        throw new Error('A Backoffice staff account with this email already exists.')
      }
      if (res.error?.includes('ERR_CANNOT_REMOVE_LAST_STAFF')) {
        throw new Error('Cannot remove the last remaining Backoffice staff account.')
      }
      if (res.error?.includes('ERR_CANNOT_REMOVE_LAST_ADMIN')) {
        throw new Error('ERR_CANNOT_REMOVE_LAST_ADMIN')
      }
      if (res.error?.includes('ERR_SUPERADMIN_REQUIRED')) {
        throw new Error('ERR_SUPERADMIN_REQUIRED')
      }
      if (res.error?.includes('ERR_SELF_ROLE_CHANGE')) {
        throw new Error('You cannot change your own Backoffice role.')
      }
      if (res.error?.includes('ERR_SELF_REMOVE')) {
        throw new Error('You cannot remove your own Backoffice account.')
      }
      if (res.error?.includes('ERR_STAFF_NOT_FOUND')) {
        throw new Error('Staff account not found.')
      }
      if (res.error?.includes('ERR_RECOVERY_CODE_INVALID')) {
        throw new Error('ERR_RECOVERY_CODE_INVALID')
      }
      if (res.error?.includes('ERR_DUPLICATE_PASSKEY')) {
        throw new Error('ERR_DUPLICATE_PASSKEY')
      }
      if (res.error?.includes('ERR_PASSKEY_SIGN_COUNT_STALE')) {
        throw new Error('ERR_PASSKEY_SIGN_COUNT_STALE')
      }
      if (res.error?.includes('ERR_PASSKEY_NOT_FOUND')) {
        throw new Error('ERR_PASSKEY_NOT_FOUND')
      }
      if (res.error?.includes('ERR_RESET_TOKEN_USED')) {
        throw new Error('ERR_RESET_TOKEN_USED')
      }
      if (res.error?.includes('ERR_RESET_TOKEN_STALE')) {
        throw new Error('ERR_RESET_TOKEN_STALE')
      }
      if (res.error?.includes('ERR_PHONE_OTP_RETIRED')) {
        throw new Error('ERR_PHONE_OTP_RETIRED')
      }
      if (res.error?.includes('ERR_ENROLL_AUTH_STALE')) {
        throw new Error('ERR_ENROLL_AUTH_STALE')
      }
      if (res.error?.includes('ERR_PASSKEY_AUTH_STALE')) {
        throw new Error('ERR_PASSKEY_AUTH_STALE')
      }
      if (res.error?.includes('ERR_AUTH_STALE')) {
        throw new Error('ERR_AUTH_STALE')
      }
      if (res.error?.includes('ERR_MFA_AUTH_STALE')) {
        throw new Error('ERR_MFA_AUTH_STALE')
      }
      if (res.error?.includes('ERR_PASSKEY_REQUIRES_PERMANENT_PASSWORD')) {
        throw new Error('ERR_PASSKEY_REQUIRES_PERMANENT_PASSWORD')
      }
      if (res.error?.includes('ERR_CHALLENGE_REPLAY')) {
        throw new Error('ERR_CHALLENGE_REPLAY')
      }
      if (res.error?.includes('ERR_TOTP_STEP_REPLAY')) {
        throw new Error('ERR_TOTP_STEP_REPLAY')
      }
      if (res.error?.includes('ERR_COARSE_VPN_FACTOR_REQUIRED')) {
        throw new Error('ERR_COARSE_VPN_FACTOR_REQUIRED')
      }
      throw new Error(\`Failed to commit Backoffice staff mutation to Upstash Redis (\${res.error || 'unknown'}).\`)
    }
    options?.onRedisResult?.(res.result)
    applyLocalMutation()
    return true
  }
  let fileOk = false
  let localMutated = false
  let domainError: unknown = null
  const isStrictDurable = Boolean(
    options?.strict ||
      process.env.NODE_ENV === 'production' ||
      Boolean(process.env.BACKOFFICE_OWNER_PASSWORD_HASH?.trim())
  )
  const needsWebauthnLock =
    options?.localStore === 'webauthn' ||
    Boolean(options?.localCleanupWebauthnStaffId) ||
    Boolean(options?.reloadWebauthnUnderLock)
  const commitLocalStaffAndSidecarsSync = (params: {
    assertHeld: () => void
    prevStaffRaw: string | null
    prevMfaRaw: string | null
    nextStaffContent: string
    nextMfaContent: string
    hasMfaEntries: boolean
    prevWebauthnRaw?: string | null
    nextWebauthnContent?: string | null
  }): void => {
    const suffix = \`\${process.pid}.\${randomUUID().slice(0, 8)}\`
    const staffTmp = \`\${STAFF_STORE_PATH}.tmp.\${suffix}\`
    const mfaTmp = \`\${MFA_STATE_STORE_PATH}.tmp.\${suffix}\`
    const waTmp = \`\${WEBAUTHN_STORE_PATH}.tmp.\${suffix}\`
    const shouldWriteMfa =
      params.prevMfaRaw === null ? params.hasMfaEntries : params.prevMfaRaw !== params.nextMfaContent
    let staffTmpReady = false
    let mfaTmpReady = false
    let waTmpReady = false
    let mfaRenamed = false
    try {
      // Phase 1: stage all temp files before any target renameSync so ENOSPC/EACCES/EROFS leaves disk untouched
      writeFileSync(staffTmp, params.nextStaffContent, { mode: 0o600 })
      staffTmpReady = true
      if (shouldWriteMfa) {
        writeFileSync(mfaTmp, params.nextMfaContent, { mode: 0o600 })
        mfaTmpReady = true
      }
      if (params.nextWebauthnContent !== undefined && params.nextWebauthnContent !== null) {
        writeFileSync(waTmp, params.nextWebauthnContent, { mode: 0o600 })
        waTmpReady = true
      }

      // Phase 2: commit authoritative STAFF_STORE_PATH first (atomically committing staff, recoveryCodeHashes,
      // removedStaffIds, and receipts together), then update changed sidecars; roll back on sidecar error and throw.
      params.assertHeld()
      renameSync(staffTmp, STAFF_STORE_PATH)
      staffTmpReady = false
      if (!mfaTmpReady && !waTmpReady) return
      try {
        if (mfaTmpReady) {
          params.assertHeld()
          renameSync(mfaTmp, MFA_STATE_STORE_PATH)
          mfaTmpReady = false
          mfaRenamed = true
        }
        if (waTmpReady) {
          params.assertHeld()
          renameSync(waTmp, WEBAUTHN_STORE_PATH)
          waTmpReady = false
        }
      } catch (sidecarErr) {
        try {
          if (mfaRenamed) {
            params.assertHeld()
            if (params.prevMfaRaw === null) {
              if (existsSync(MFA_STATE_STORE_PATH)) unlinkSync(MFA_STATE_STORE_PATH)
            } else {
              writeFileAtomicSync(MFA_STATE_STORE_PATH, params.prevMfaRaw)
            }
          }
          params.assertHeld()
          if (params.prevStaffRaw === null) {
            if (existsSync(STAFF_STORE_PATH)) unlinkSync(STAFF_STORE_PATH)
          } else {
            writeFileAtomicSync(STAFF_STORE_PATH, params.prevStaffRaw)
          }
        } catch (rollbackErr) {
          const aggErr = new AggregateError(
            [sidecarErr, rollbackErr],
            'Unable to roll back Backoffice staff and sidecar stores.'
          )
          Object.assign(aggErr, { staffStoreCommitted: true })
          throw aggErr
        }
        throw sidecarErr
      }
    } finally {
      if (staffTmpReady) {
        try { if (existsSync(staffTmp)) unlinkSync(staffTmp) } catch {}
      }
      if (mfaTmpReady) {
        try { if (existsSync(mfaTmp)) unlinkSync(mfaTmp) } catch {}
      }
      if (waTmpReady) {
        try { if (existsSync(waTmp)) unlinkSync(waTmp) } catch {}
      }
    }
  }

  const runLockedLocalStore = (
    assertStaffHeld: () => void,
    assertWebauthnHeld?: () => void
  ) => {
    const assertLocksHeld = () => {
      assertStaffHeld()
      assertWebauthnHeld?.()
    }
    reconcilePendingBootstrapCommitSync({ assertStaffHeld, assertWebauthnHeld })
    const prevStaffRaw = existsSync(STAFF_STORE_PATH) ? readFileSync(STAFF_STORE_PATH, 'utf8') : null
    if (prevStaffRaw !== null) {
      try {
        applySerializedStaffSnapshot(JSON.parse(prevStaffRaw))
      } catch (parseErr) {
        if (isStrictDurable) throw parseErr
      }
    }
    const prevMfaRaw = existsSync(MFA_STATE_STORE_PATH) ? readFileSync(MFA_STATE_STORE_PATH, 'utf8') : null
    loadLocalMfaReplayStateFromDisk(isStrictDurable)
    let prevWebauthnRaw: string | null = null
    if (needsWebauthnLock) {
      prevWebauthnRaw = existsSync(WEBAUTHN_STORE_PATH) ? readFileSync(WEBAUTHN_STORE_PATH, 'utf8') : null
      loadLocalWebauthnPasskeysFromDisk(isStrictDurable)
    }
    try {
      applyLocalMutation()
      localMutated = true
    } catch (mutErr) {
      domainError = mutErr
      throw mutErr
    }
    if (options?.localStore === 'webauthn') {
      assertLocksHeld()
      writeFileAtomicSync(WEBAUTHN_STORE_PATH, serializeWebauthnPasskeys())
      return
    }
    let nextWebauthnContent: string | null = null
    const cleanupStaffId = options?.localCleanupWebauthnStaffId
    const prevCleanupPasskeys =
      cleanupStaffId && prevWebauthnRaw !== null ? staffWebauthnPasskeys.get(cleanupStaffId) : undefined
    if (cleanupStaffId && prevWebauthnRaw !== null) {
      staffWebauthnPasskeys.delete(cleanupStaffId)
      nextWebauthnContent = serializeWebauthnPasskeys()
    }
    try {
      const nextMfaContent = serializeMfaReplayState()
      commitLocalStaffAndSidecarsSync({
        assertHeld: assertLocksHeld,
        prevStaffRaw,
        prevMfaRaw,
        nextStaffContent: serializeStaffState(),
        nextMfaContent,
        hasMfaEntries:
          consumedMfaChallenges.size > 0 ||
          consumedRecoveryReceipts.size > 0 ||
          usedPasswordResetJtis.size > 0,
        prevWebauthnRaw,
        nextWebauthnContent,
      })
    } catch (commitWriteErr) {
      if (cleanupStaffId && prevCleanupPasskeys !== undefined) {
        staffWebauthnPasskeys.set(cleanupStaffId, prevCleanupPasskeys)
      }
      throw commitWriteErr
    }
  }
  assertStaffStoreExcludedFromDockerContext(WORKSPACE_ROOT, STAFF_STORE_PATH)
  mkdirSync(dirname(STAFF_STORE_PATH), { recursive: true })
  let lastWriteErr: unknown = null
  try {
    withExclusiveFileLockSync(\`\${STAFF_STORE_PATH}.lock\`, (assertStaffHeld) => {
      if (needsWebauthnLock) {
        withExclusiveFileLockSync(\`\${WEBAUTHN_STORE_PATH}.lock\`, (assertWebauthnHeld) =>
          runLockedLocalStore(assertStaffHeld, assertWebauthnHeld)
        )
      } else {
        runLockedLocalStore(assertStaffHeld)
      }
    })
    fileOk = true
    staffStoreWritable = true
  } catch (err) {
    lastWriteErr = err
    if (domainError !== null) {
      throw domainError
    }
    if (err instanceof AggregateError || isPendingBootstrapMarkerError(err)) {
      throw err
    }
    if (!localMutated && !isStrictDurable) {
      applyLocalMutation()
    }
    fileOk = false
    if (isStrictDurable && err instanceof Error && err.message.includes('ERR_')) {
      throw err
    }
  }
  if (!fileOk && isStrictDurable) {
    throw new Error(
      'Durable staff storage (UPSTASH_REDIS_REST_URL/TOKEN or writable BACKOFFICE_STAFF_STORE_PATH) is required to persist password, staff, or revocation changes across serverless instances; rotate BACKOFFICE_OWNER_PASSWORD_HASH via pnpm backoffice:provision --vercel.',
      { cause: lastWriteErr }
    )
  }
  return fileOk
}

if (!hasUpstashStaffStore() && existsSync(BOOTSTRAP_COMMIT_MARKER_PATH)) {
  try {
    reconcilePendingBootstrapCommitSync()
  } catch {
    // Enforced fail-closed on request hydration and mutations
  }
}
const staffAccounts: StaffAccountRecord[] = loadOrInitStaffAccounts()
const initialBootstrapOwnerRecord: StaffAccountRecord | null = staffAccounts[0]
  ? {
      ...staffAccounts[0],
      passkeys: [...staffAccounts[0].passkeys],
      recoveryCodeHashes: [...staffAccounts[0].recoveryCodeHashes],
      verifiedPhoneChannels: [...staffAccounts[0].verifiedPhoneChannels],
    }
  : null
const initialBootstrapOwnerId = initialBootstrapOwnerRecord?.id || 'bo_owner_01'
const initialBootstrapOwnerBaselineJson = initialBootstrapOwnerRecord
  ? JSON.stringify(initialBootstrapOwnerRecord)
  : ''
if (!hasUpstashStaffStore()) {
  if (existsSync(STAFF_STORE_PATH)) {
    try {
      applySerializedStaffSnapshot(JSON.parse(readFileSync(STAFF_STORE_PATH, 'utf8')))
    } catch {
      // Ignore malformed revocation metadata
    }
  }
  loadLocalMfaReplayStateFromDisk(false)
  loadLocalWebauthnPasskeysFromDisk()
}

function generateTempStaffPassword(length = 24): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  const bytes = randomBytes(length)
  let out = ''
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i]! % alphabet.length]!
  }
  return out
}

const TOTP_BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function encodeBytesToTotpBase32(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += TOTP_BASE32_ALPHABET[(value >>> (bits - 5)) & 31]!
      bits -= 5
    }
  }
  if (bits > 0) {
    out += TOTP_BASE32_ALPHABET[(value << (5 - bits)) & 31]!
  }
  return out
}

export function deriveStaffTotpBase32Secret(rawSecret: string): string {
  const rawTrimmed = String(rawSecret ?? '').trim()
  if (/^base32:/i.test(rawTrimmed)) {
    const stripped = rawTrimmed.slice(7).trim().replace(/[\\s=-]+/g, '')
    return stripped.length >= 2 && /^[A-Z2-7]+$/i.test(stripped) ? stripped.toUpperCase() : ''
  }
  const clean = rawTrimmed.replace(/[\\s=-]+/g, '')
  if (!clean) {
    return ''
  }
  if (/^[0-9a-f]+$/i.test(clean) && clean.length % 2 === 0 && clean.length >= 20) {
    return encodeBytesToTotpBase32(Buffer.from(clean, 'hex'))
  }
  if (clean.length >= 2 && /^[A-Z2-7]+$/i.test(clean)) {
    return clean.toUpperCase()
  }
  return ''
}

export function buildBackofficeTotpUri(account = staffAccounts[0]!): string {
  const issuer = account.totpIssuer || BACKOFFICE_TOTP_ISSUER
  const label = \`\${encodeURIComponent(issuer)}:\${encodeURIComponent(account.email)}\`
  const secret = deriveStaffTotpBase32Secret(account.totpSecretHex)
  if (!secret) {
    return ''
  }
  const query = [
    \`secret=\${encodeURIComponent(secret)}\`,
    \`issuer=\${encodeURIComponent(issuer)}\`,
    'algorithm=SHA1',
    'digits=6',
    'period=30',
  ].join('&')
  return \`otpauth://totp/\${label}?\${query}\`
}

const activeSessions = new Map<string, ActiveBackofficeSessionMeta>()
const snapshotStore: BackofficeSnapshot = createInitialBackofficeSnapshot()

function appendBackofficeAudit(actorEmail: string, action: string, target: string): BackofficeAuditRow {
  const entry: BackofficeAuditRow = {
    id: \`aud_\${randomUUID().slice(0, 10)}\`,
    actorEmail,
    action,
    target,
    createdAt: new Date().toISOString(),
  }
  snapshotStore.audits.unshift(entry)
  if (snapshotStore.audits.length > 200) snapshotStore.audits.length = 200
  return entry
}

function readSharedPlatformTelemetry(): SharedPlatformTelemetryFile {
  if (!existsSync(TELEMETRY_STORE_PATH)) return {}
  try {
    const raw = JSON.parse(readFileSync(TELEMETRY_STORE_PATH, 'utf8')) as SharedPlatformTelemetryFile
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

function buildLiveWatchdogServices(): BackofficeThirdPartyWatchdogRow[] {
  const env = process.env
  const checks: Array<{
    id: string
    name: string
    category: string
    configured: boolean
    detail: string
    consoleUrl: string
    linkedTab: BackofficeThirdPartyWatchdogRow['linkedTab']
    linkedTabLabel: string
  }> = [
    {
      id: 'database',
      name: 'Primary Database',
      category: 'Data & Storage',
      configured: Boolean(env.DATABASE_URL?.trim()),
      detail: env.DATABASE_URL?.trim()
        ? 'DATABASE_URL configured for persistent storage'
        : 'Running in local fallback mode (set DATABASE_URL for production DB)',
      consoleUrl: 'https://supabase.com/dashboard',
      linkedTab: 'users',
      linkedTabLabel: 'Users & Subscriptions',
    },
    {
      id: 'resend',
      name: 'Resend Email & Inbound',
      category: 'Email & Deliverability',
      configured: Boolean(env.RESEND_RECEIVING_API_KEY?.trim() || env.RESEND_API_KEY?.trim()),
      detail: env.RESEND_RECEIVING_API_KEY?.trim()
        ? 'Full-access Resend key configured (inbound + outbound mailbox active)'
        : env.RESEND_API_KEY?.trim()
          ? 'Resend sending key configured (add RESEND_RECEIVING_API_KEY for full mailbox read)'
          : 'Set RESEND_API_KEY / RESEND_RECEIVING_API_KEY to enable live mailbox & invites',
      consoleUrl: 'https://resend.com/emails',
      linkedTab: 'emails',
      linkedTabLabel: 'Emails & Resend',
    },
    {
      id: 'redis',
      name: 'Upstash Redis',
      category: 'Cache & Rate Limit',
      configured: Boolean(env.UPSTASH_REDIS_REST_URL?.trim() && env.UPSTASH_REDIS_REST_TOKEN?.trim()),
      detail:
        env.UPSTASH_REDIS_REST_URL?.trim() && env.UPSTASH_REDIS_REST_TOKEN?.trim()
          ? 'Distributed rate-limit & session cache configured'
          : 'Using local in-memory rate limits (optional Upstash Redis not set)',
      consoleUrl: 'https://console.upstash.com',
      linkedTab: 'audit',
      linkedTabLabel: 'Audit Logs',
    },
    {
      id: 'google-oauth',
      name: 'Google OAuth 2.0',
      category: 'Identity & SSO',
      configured: Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()),
      detail:
        env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()
          ? 'Google OAuth PKCE credentials configured'
          : 'Configure GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET for live Google SSO',
      consoleUrl: 'https://console.cloud.google.com/apis/credentials',
      linkedTab: 'users',
      linkedTabLabel: 'Users & Subscriptions',
    },
    {
      id: 'billing',
      name: 'Billing & Subscriptions',
      category: 'Payments',
      configured: Boolean(env.STRIPE_SECRET_KEY?.trim() || env.POLAR_ACCESS_TOKEN?.trim()),
      detail:
        env.STRIPE_SECRET_KEY?.trim() || env.POLAR_ACCESS_TOKEN?.trim()
          ? 'Payment provider credentials configured'
          : 'Standby — configure Stripe or Polar credentials when enabling paid plans',
      consoleUrl: 'https://dashboard.stripe.com',
      linkedTab: 'workspaces',
      linkedTabLabel: 'Workspaces & Billing',
    },
    {
      id: 'tailscale-vpn',
      name: 'Tailscale Zero-Trust VPN Control Plane',
      category: 'Zero-Trust Access',
      configured: Boolean(
        env.BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET?.trim() ||
          env.BACKOFFICE_TAILSCALE_API_KEY?.trim() ||
          env.BACKOFFICE_VPN_HEADER_SECRET?.trim()
      ),
      detail:
        env.BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET?.trim() ||
        env.BACKOFFICE_TAILSCALE_API_KEY?.trim()
          ? '$0 Serverless Tailscale Control-Plane (2-Tier CGNAT/NAT64 + Per-OS 4s gate) active'
          : env.BACKOFFICE_VPN_HEADER_SECRET?.trim()
            ? 'Cryptographic VPN tunnel header gate active (add Tailscale OAuth for $0 serverless mode)'
            : 'Run pnpm backoffice:provision or eggy vercel with TAILSCALE_OAUTH_CLIENT_SECRET',
      consoleUrl: 'https://login.tailscale.com/admin/settings/oauth',
      linkedTab: 'audit',
      linkedTabLabel: 'Audit Logs',
    },
    {
      id: 'phone-otp',
      name: '3-Channel Phone OTP (WA/TG/SMS)',
      category: 'Messaging & MFA',
      configured: Boolean(
        env.WHATSAPP_ACCESS_TOKEN?.trim() ||
          env.TELEGRAM_BOT_TOKEN?.trim() ||
          env.TWILIO_ACCOUNT_SID?.trim()
      ),
      detail:
        env.WHATSAPP_ACCESS_TOKEN?.trim() ||
        env.TELEGRAM_BOT_TOKEN?.trim() ||
        env.TWILIO_ACCOUNT_SID?.trim()
          ? 'Messaging OTP gateway configured'
          : 'Standby — configure WhatsApp Cloud, Telegram Bot, or Twilio SMS credentials',
      consoleUrl: 'https://developers.facebook.com',
      linkedTab: 'audit',
      linkedTabLabel: 'Audit Logs',
    },
  ]

  return checks.map((c) => ({
    ...c,
    state: c.configured ? 'healthy' : 'standby',
  }))
}

function extractBareEmail(raw: string): string | null {
  const m = /<([^>\\s]+@[^>\\s]+)>/.exec(raw) || /([^\\s<>]+@[^\\s<>]+)/.exec(raw)
  return m?.[1] ? m[1].trim().toLowerCase() : null
}

const GMAIL_MX_CACHE_TTL_MS = 10 * 60 * 1_000
const GMAIL_MX_MAX_CACHE_ENTRIES = 512
const GMAIL_MX_PER_DOMAIN_TIMEOUT_MS = 750
const GMAIL_MX_ENRICHMENT_BUDGET_MS = 1_500
const GMAIL_MX_CONCURRENCY = 4
const gmailMxCache = new Map<string, { usesGmail: boolean; expiresAt: number }>()

async function domainUsesGmailWithTimeout(domain: string, remainingBudgetMs: number): Promise<boolean> {
  if (domain === 'gmail.com' || domain === 'googlemail.com') return true
  const now = Date.now()
  const cached = gmailMxCache.get(domain)
  if (cached && cached.expiresAt > now) {
    return cached.usesGmail
  }
  if (remainingBudgetMs <= 25) {
    return false
  }
  const timeoutMs = Math.min(GMAIL_MX_PER_DOMAIN_TIMEOUT_MS, remainingBudgetMs)
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    const mx = await Promise.race([
      dnsResolveMx(domain),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs)
        timer.unref?.()
      }),
    ])
    if (mx === null) {
      return false
    }
    const usesGmail = mx.some((r) => /google\\.com$|googlemail\\.com$/i.test(r.exchange))
    if (gmailMxCache.size >= GMAIL_MX_MAX_CACHE_ENTRIES) {
      const oldestKey = gmailMxCache.keys().next().value
      if (typeof oldestKey === 'string') gmailMxCache.delete(oldestKey)
    }
    gmailMxCache.set(domain, { usesGmail, expiresAt: Date.now() + GMAIL_MX_CACHE_TTL_MS })
    return usesGmail
  } catch {
    gmailMxCache.set(domain, { usesGmail: false, expiresAt: Date.now() + 60_000 })
    return false
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function fetchLiveResendMailboxAndAlerts(): Promise<{
  emails: BackofficeEmailRow[]
  alerts: BackofficeThirdPartyAlertRow[]
}> {
  const keys = [
    process.env.RESEND_RECEIVING_API_KEY?.trim(),
    process.env.RESEND_API_KEY?.trim(),
  ].filter((k, idx, arr): k is string => Boolean(k) && arr.indexOf(k) === idx)
  if (keys.length === 0) return { emails: [], alerts: [] }

  async function callResend(path: string): Promise<{ data?: Array<Record<string, unknown>> } | null> {
    for (const key of keys) {
      try {
        const res = await fetch(\`https://api.resend.com\${path}\`, {
          headers: { Authorization: \`Bearer \${key}\`, Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(6000),
        })
        if (res.ok) {
          return (await res.json()) as { data?: Array<Record<string, unknown>> }
        }
        if (res.status === 401 || res.status === 403) continue
        return null
      } catch {
        return null
      }
    }
    return null
  }

  const [inPayload, outPayload] = await Promise.all([
    callResend('/emails/receiving?limit=50'),
    callResend('/emails?limit=50'),
  ])

  const forwardGmail = extractBareEmail(process.env.RESEND_INBOUND_FORWARD_TO?.trim() || '')
  const rows: BackofficeEmailRow[] = []
  const alerts: BackofficeThirdPartyAlertRow[] = []

  const combined: Array<{ item: Record<string, unknown>; direction: 'inbound' | 'outbound' }> = [
    ...(inPayload?.data ?? []).map((item) => ({ item, direction: 'inbound' as const })),
    ...(outPayload?.data ?? []).map((item) => ({ item, direction: 'outbound' as const })),
  ]

  const gmailByDomain = new Map<string, boolean>()
  if (!forwardGmail) {
    const domainsToCheck: string[] = []
    const seenDomains = new Set<string>()
    for (const { item, direction } of combined) {
      if (!String(item.id || '')) continue
      const from = String(item.from || 'unknown@example.com')
      const toFirst = Array.isArray(item.to)
        ? String(item.to[0] ?? '')
        : typeof item.to === 'string'
          ? item.to
          : ''
      const target = direction === 'inbound' ? extractBareEmail(from) : extractBareEmail(toFirst)
      const domain = target?.split('@')[1]?.toLowerCase() || ''
      if (!domain || seenDomains.has(domain)) continue
      seenDomains.add(domain)
      if (domain === 'gmail.com' || domain === 'googlemail.com') {
        gmailByDomain.set(domain, true)
      } else {
        const hit = gmailMxCache.get(domain)
        if (hit && hit.expiresAt > Date.now()) {
          gmailByDomain.set(domain, hit.usesGmail)
        } else {
          domainsToCheck.push(domain)
        }
      }
    }
    if (domainsToCheck.length > 0) {
      const mxDeadline = Date.now() + GMAIL_MX_ENRICHMENT_BUDGET_MS
      let cursor = 0
      const workers = Array.from(
        { length: Math.min(GMAIL_MX_CONCURRENCY, domainsToCheck.length) },
        async () => {
          while (cursor < domainsToCheck.length) {
            const remaining = mxDeadline - Date.now()
            if (remaining <= 25) break
            const idx = cursor
            cursor += 1
            const domain = domainsToCheck[idx]!
            const usesGmail = await domainUsesGmailWithTimeout(domain, remaining)
            gmailByDomain.set(domain, usesGmail)
          }
        }
      )
      await Promise.all(workers)
    }
  }

  for (const { item, direction } of combined) {
    const id = String(item.id || '')
    if (!id) continue
    const from = String(item.from || 'unknown@example.com')
    const to = Array.isArray(item.to)
      ? item.to.map((v) => String(v))
      : typeof item.to === 'string'
        ? [item.to]
        : []
    const subject = String(item.subject || '(No subject)')
    const createdAt = String(item.created_at || new Date().toISOString())
    const status = direction === 'inbound' ? 'received' : String(item.last_event || 'sent')
    const fromBare = extractBareEmail(from)
    const replyTarget = direction === 'inbound' ? fromBare : extractBareEmail(to[0] || '')
    const replyDomain = replyTarget?.split('@')[1]?.toLowerCase() || ''
    const isForwardedToGmail = direction === 'inbound' && Boolean(forwardGmail)
    const targetIsGmail = forwardGmail ? true : Boolean(gmailByDomain.get(replyDomain))
    const gmailMode: BackofficeEmailRow['gmailMode'] = isForwardedToGmail
      ? 'direct_thread'
      : forwardGmail || targetIsGmail
        ? 'compose_via_gmail'
        : 'resend_only'
    const gmailThreadUrl =
      gmailMode === 'direct_thread'
        ? \`https://mail.google.com/mail/u/0/#search/\${encodeURIComponent(\`subject:"\${subject.replace(/"/g, '')}"\`)}\`
        : null
    const gmailReplyUrl =
      gmailMode !== 'resend_only'
        ? \`https://mail.google.com/mail/?view=cm&fs=1&tf=1&to=\${encodeURIComponent(replyTarget || '')}&su=\${encodeURIComponent(subject.startsWith('Re:') ? subject : \`Re: \${subject}\`)}\`
        : null
    const resendDashboardUrl =
      direction === 'inbound'
        ? \`https://resend.com/emails/receiving/\${encodeURIComponent(id)}\`
        : \`https://resend.com/emails/\${encodeURIComponent(id)}\`

    const lowerFrom = from.toLowerCase()
    const lowerSubj = subject.toLowerCase()
    let providerLabel = 'Resend'
    let isAlert = false
    let linkedTab: BackofficeThirdPartyAlertRow['linkedTab'] = 'emails'
    let linkedTabLabel = 'Emails & Resend'

    if (lowerFrom.includes('dmarc') || lowerSubj.includes('dmarc')) {
      providerLabel = 'Google DMARC Reports'
      isAlert = true
    } else if (lowerFrom.includes('github.com')) {
      providerLabel = 'GitHub'
      isAlert = true
      linkedTab = 'workspaces'
      linkedTabLabel = 'Workspaces & Billing'
    } else if (lowerFrom.includes('google.com')) {
      providerLabel = 'Google'
      isAlert = true
    } else if (lowerFrom.includes('stripe.com') || lowerFrom.includes('polar.sh')) {
      providerLabel = 'Billing Provider'
      isAlert = true
      linkedTab = 'workspaces'
      linkedTabLabel = 'Workspaces & Billing'
    } else if (lowerSubj.includes('alert') || lowerSubj.includes('watchdog') || lowerSubj.includes('incident')) {
      providerLabel = 'Operations Alert'
      isAlert = true
      linkedTab = 'incidents'
      linkedTabLabel = 'Status Incidents'
    }

    rows.push({
      id,
      direction,
      from,
      to,
      subject,
      status,
      messageId: typeof item.message_id === 'string' ? item.message_id : null,
      providerLabel,
      gmailMode,
      gmailThreadUrl,
      gmailReplyUrl,
      resendDashboardUrl,
      bodyPreview: \`\${direction === 'inbound' ? 'Inbound' : 'Outbound'} email via Resend (\${status}).\`,
      createdAt,
    })

    if (isAlert) {
      alerts.push({
        id: \`al_\${direction}_\${id}\`,
        providerLabel,
        category: linkedTabLabel,
        severity: lowerSubj.includes('fail') || lowerSubj.includes('critical') ? 'warning' : 'info',
        title: subject,
        summary: \`From \${from} — linked to \${linkedTabLabel}.\`,
        linkedTab,
        linkedTabLabel,
        emailId: id,
        gmailThreadUrl,
        createdAt,
      })
    }
  }

  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  alerts.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return { emails: rows, alerts }
}

function listVerifiedStaffWebAuthnPasskeys(
  account: StaffAccountRecord
): StaffWebAuthnPasskeyRecord[] {
  const seen = new Set<string>()
  const out: StaffWebAuthnPasskeyRecord[] = []
  const expectedEmail = account.email.trim().toLowerCase()
  for (const pk of staffWebauthnPasskeys.get(account.id) ?? []) {
    if (!pk.credentialId || !pk.publicKeySpkiBase64 || seen.has(pk.credentialId)) continue
    if (pk.accountEmail && pk.accountEmail !== expectedEmail) continue
    if (pk.accountCreatedAt && pk.accountCreatedAt !== account.createdAt) continue
    seen.add(pk.credentialId)
    out.push(pk)
  }
  for (const pk of account.passkeys) {
    if (!pk.credentialId || !pk.publicKeySpkiBase64 || seen.has(pk.credentialId)) continue
    seen.add(pk.credentialId)
    out.push({
      id: pk.id,
      label: pk.label,
      createdAt: pk.createdAt,
      credentialId: pk.credentialId,
      publicKeySpkiBase64: pk.publicKeySpkiBase64,
      signCount: pk.signCount ?? 0,
    })
  }
  return out
}

export function listStaffRoster(): BackofficeStaffRow[] {
  const nowMs = Date.now()
  return staffAccounts.map((s) => ({
    id: s.id,
    name: s.name,
    username: s.username,
    email: s.email,
    avatarUrl: s.avatarUrl ?? null,
    role: s.role,
    mustChangePassword: s.mustChangePassword,
    totpEnabled: s.totpEnabled,
    passkeysCount: listVerifiedStaffWebAuthnPasskeys(s).length,
    phoneVerifiedChannels: [...s.verifiedPhoneChannels],
    activeSessionsCount: [...activeSessions.values()].filter(
      (sess) => sess.staffId === s.id && Date.parse(sess.expiresAt) > nowMs
    ).length,
    createdAt: s.createdAt,
  }))
}

export function isValidStaffRole(value: unknown): value is StaffRole {
  return value === 'support' || value === 'admin' || value === 'superadmin'
}

export interface StaffAuthGuard {
  expectedPasswordHash: string
  expectedRole: StaffRole
  authorizingSid?: string
  authorizingIssuedAtMs?: number
  expectedTotpEnabled?: boolean
  expectedTotpSecretHex?: string
  currentPassword?: string
  requireRetainedStrongFactor?: boolean
}

function computeStaffTotpFactorTag(account: StaffAccountRecord): string {
  const cleanSecret = account.totpSecretHex.trim()
  if (!account.totpEnabled || !cleanSecret) return '0'
  return createHmac('sha256', resolveBackofficeSecret())
    .update(\`bo_totp_factor:\${account.id}:\${cleanSecret}\`)
    .digest('hex')
    .slice(0, 16)
}

function assertLocalAuthGuardValid(current: StaffAccountRecord, authGuard?: StaffAuthGuard): void {
  if (!authGuard) return
  if (
    current.passwordHash !== authGuard.expectedPasswordHash ||
    current.role !== authGuard.expectedRole
  ) {
    throw new Error('ERR_AUTH_STALE')
  }
  if (
    authGuard.expectedTotpEnabled !== undefined &&
    current.totpEnabled !== authGuard.expectedTotpEnabled
  ) {
    throw new Error('ERR_AUTH_STALE')
  }
  if (
    authGuard.expectedTotpSecretHex !== undefined &&
    authGuard.expectedTotpSecretHex !== '' &&
    current.totpSecretHex.trim() !== authGuard.expectedTotpSecretHex.trim()
  ) {
    throw new Error('ERR_AUTH_STALE')
  }
  if (authGuard.authorizingSid && revokedSessionIds.has(authGuard.authorizingSid)) {
    throw new Error('ERR_AUTH_STALE')
  }
  const cutoff = revokedStaffBeforeMs.get(current.id) ?? 0
  if ((authGuard.authorizingIssuedAtMs ?? 0) > 0 && (authGuard.authorizingIssuedAtMs ?? 0) <= cutoff) {
    throw new Error('ERR_AUTH_STALE')
  }
}

export interface StaffActorAuthGuard {
  actorId: string
  expectedPasswordHash: string
  expectedStoredRole: StaffRole
  allowlistedSuperadmin?: boolean
  authorizingSid?: string
  authorizingIssuedAtMs?: number
}

function resolveValidatedLocalActorRole(
  fallbackRole: StaffRole,
  actorGuard?: StaffActorAuthGuard
): StaffRole {
  if (!actorGuard) return fallbackRole
  const liveActor = staffAccounts.find((s) => s.id === actorGuard.actorId)
  if (!liveActor || removedStaffIds.has(liveActor.id)) {
    throw new Error('ERR_AUTH_STALE')
  }
  assertLocalAuthGuardValid(liveActor, {
    expectedPasswordHash: actorGuard.expectedPasswordHash,
    expectedRole: actorGuard.expectedStoredRole,
    authorizingSid: actorGuard.authorizingSid,
    authorizingIssuedAtMs: actorGuard.authorizingIssuedAtMs,
  })
  const effectiveRole: StaffRole = actorGuard.allowlistedSuperadmin ? 'superadmin' : liveActor.role
  if (effectiveRole !== 'admin' && effectiveRole !== 'superadmin') {
    throw new Error('ERR_AUTH_STALE')
  }
  return effectiveRole
}

export async function inviteStaffMember(
  input: { name: string; email: string; role: StaffRole },
  actorEmail: string,
  actorRole: StaffRole = 'superadmin',
  actorGuard?: StaffActorAuthGuard
): Promise<{
  staff: BackofficeStaffRow
  tempPassword: string
  setupLoginUrl: string
  emailSent: boolean
}> {
  const cleanEmail = input.email.trim().toLowerCase()
  const cleanName = input.name.trim()
  if (!cleanName || !cleanEmail.includes('@')) {
    throw new Error('Valid staff name and email are required.')
  }
  const { record, tempPassword } = await runSerializedStaffMutation(async () => {
    await ensureStaffStateHydrated()
    const effectiveActorRole = resolveValidatedLocalActorRole(actorRole, actorGuard)
    if (input.role === 'superadmin' && effectiveActorRole !== 'superadmin') {
      throw new Error('ERR_SUPERADMIN_REQUIRED')
    }
    if (staffAccounts.some((s) => s.email.toLowerCase() === cleanEmail)) {
      throw new Error('A Backoffice staff account with this email already exists.')
    }
    const generatedPassword = generateTempStaffPassword(24)
    const nextRecord: StaffAccountRecord = {
      id: \`bo_\${randomUUID().slice(0, 10)}\`,
      name: cleanName,
      username: cleanEmail.split('@')[0]?.replace(/[^a-z0-9._-]/gi, '') || 'staff',
      email: cleanEmail,
      avatarUrl: null,
      role: input.role,
      passwordHash: hashPasswordScrypt(generatedPassword),
      mustChangePassword: true,
      totpIssuer: BACKOFFICE_TOTP_ISSUER,
      passkeys: [],
      totpEnabled: false,
      totpSecretHex: generateTotpSecretHex(),
      recoveryCodeHashes: [],
      phoneE164: '',
      verifiedPhoneChannels: [],
      createdAt: new Date().toISOString(),
    }
    let didMutateInvite = false
    try {
      await commitDurableStaffMutation(
        [
          'invite',
          nextRecord.id,
          JSON.stringify(nextRecord),
          '',
          cleanEmail,
          effectiveActorRole,
          actorGuard?.actorId ?? '',
          actorGuard?.expectedPasswordHash ?? '',
          actorGuard?.expectedStoredRole ?? '',
          actorGuard?.allowlistedSuperadmin ? '1' : '0',
          actorGuard?.authorizingSid ?? '',
          String(actorGuard?.authorizingIssuedAtMs ?? 0),
          initialBootstrapOwnerId,
          initialBootstrapOwnerBaselineJson,
        ],
        () => {
          if (!hasUpstashStaffStore()) {
            const lockedActorRole = resolveValidatedLocalActorRole(actorRole, actorGuard)
            if (input.role === 'superadmin' && lockedActorRole !== 'superadmin') {
              throw new Error('ERR_SUPERADMIN_REQUIRED')
            }
            if (
              staffAccounts.some(
                (s) => !removedStaffIds.has(s.id) && s.email.toLowerCase() === cleanEmail
              )
            ) {
              throw new Error('A Backoffice staff account with this email already exists.')
            }
          }
          const existingIdx = staffAccounts.findIndex((s) => s.id === nextRecord.id)
          if (existingIdx >= 0) staffAccounts[existingIdx] = nextRecord
          else staffAccounts.push(nextRecord)
          removedStaffIds.delete(nextRecord.id)
          didMutateInvite = true
        },
        { strict: true }
      )
    } catch (err) {
      const staffCommitted = Boolean(
        err instanceof AggregateError &&
          (err as AggregateError & { staffStoreCommitted?: boolean }).staffStoreCommitted
      )
      if (!hasUpstashStaffStore() && didMutateInvite && !staffCommitted) {
        const rIdx = staffAccounts.findIndex((s) => s.id === nextRecord.id)
        if (rIdx >= 0) staffAccounts.splice(rIdx, 1)
      }
      throw err
    }
    return { record: nextRecord, tempPassword: generatedPassword }
  })
  appendBackofficeAudit(actorEmail, 'staff.invited', cleanEmail)

  const origin = resolveBackofficeOrigin().replace(/\\/+$/, '')
  const setupLoginUrl = \`\${origin}/login#bo_setup=1&email=\${encodeURIComponent(cleanEmail)}&pw=\${encodeURIComponent(tempPassword)}\`
  let emailSent = false
  const resendKey = process.env.RESEND_API_KEY?.trim()
  if (resendKey) {
    try {
      const fromAddr = process.env.RESEND_FROM_EMAIL?.trim() || \`\${SITE_NAME} <onboarding@resend.dev>\`
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: \`Bearer \${resendKey}\`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddr,
          to: [cleanEmail],
          subject: \`[Action Required] Your \${SITE_NAME} Staff Invite (\${input.role})\`,
          headers: { Importance: 'high', 'X-Priority': '1 (Highest)', Priority: 'urgent' },
          text: \`You have been invited to \${SITE_NAME} as \${input.role}.\\n\\nOne-click setup link: \${setupLoginUrl}\\nTemporary password: \${tempPassword}\\n\\nReplace your temporary password and enable 2FA & Passkey after first sign-in.\`,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(6000),
      })
      emailSent = res.ok
    } catch {
      emailSent = false
    }
  }

  return {
    staff: listStaffRoster().find((s) => s.id === record.id)!,
    tempPassword,
    setupLoginUrl,
    emailSent,
  }
}

export async function updateStaffMemberRole(
  staffId: string,
  role: StaffRole,
  actorEmail: string,
  actorRole: StaffRole = 'superadmin',
  actorGuard?: StaffActorAuthGuard
): Promise<BackofficeStaffRow> {
  if (!isValidStaffRole(role)) {
    throw new Error('Invalid staff role.')
  }
  const updatedEmail = await runSerializedStaffMutation(async () => {
    await ensureStaffStateHydrated()
    const effectiveActorRole = resolveValidatedLocalActorRole(actorRole, actorGuard)
    if (actorGuard?.actorId && actorGuard.actorId === staffId) {
      throw new Error('You cannot change your own Backoffice role.')
    }
    const target = staffAccounts.find((s) => s.id === staffId)
    if (!target || removedStaffIds.has(target.id)) throw new Error('Staff account not found.')
    if (effectiveActorRole !== 'superadmin' && (target.role === 'superadmin' || role === 'superadmin')) {
      throw new Error('ERR_SUPERADMIN_REQUIRED')
    }
    let prevRole: StaffRole = target.role
    let didMutateRole = false
    const nextRecord: StaffAccountRecord = { ...target, role }
    try {
      await commitDurableStaffMutation(
        [
          'upsert_account',
          nextRecord.id,
          JSON.stringify(nextRecord),
          '',
          'replace_role',
          '',
          '',
          '',
          '0',
          initialBootstrapOwnerId,
          initialBootstrapOwnerBaselineJson,
          effectiveActorRole,
          actorGuard?.actorId ?? '',
          actorGuard?.expectedPasswordHash ?? '',
          actorGuard?.expectedStoredRole ?? '',
          actorGuard?.allowlistedSuperadmin ? '1' : '0',
          actorGuard?.authorizingSid ?? '',
          String(actorGuard?.authorizingIssuedAtMs ?? 0),
        ],
        () => {
          const liveIdx = staffAccounts.findIndex((s) => s.id === staffId)
          if (liveIdx < 0 || removedStaffIds.has(staffId)) {
            throw new Error('Staff account not found.')
          }
          const current = staffAccounts[liveIdx]!
          if (!hasUpstashStaffStore()) {
            const lockedActorRole = resolveValidatedLocalActorRole(actorRole, actorGuard)
            if (actorGuard?.actorId && actorGuard.actorId === staffId) {
              throw new Error('You cannot change your own Backoffice role.')
            }
            if (lockedActorRole !== 'superadmin' && (current.role === 'superadmin' || role === 'superadmin')) {
              throw new Error('ERR_SUPERADMIN_REQUIRED')
            }
            if (role !== 'admin' && role !== 'superadmin') {
              const remainingAdmins = staffAccounts.filter(
                (s) =>
                  s.id !== staffId &&
                  !removedStaffIds.has(s.id) &&
                  (s.role === 'admin' || s.role === 'superadmin')
              ).length
              if (remainingAdmins < 1) {
                throw new Error('ERR_CANNOT_REMOVE_LAST_ADMIN')
              }
            }
          }
          prevRole = current.role
          staffAccounts[liveIdx] = { ...current, role }
          didMutateRole = true
        },
        { strict: true }
      )
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutateRole) {
        const live = staffAccounts.find((s) => s.id === staffId)
        if (live) live.role = prevRole
      }
      throw err
    }
    return nextRecord.email
  })
  appendBackofficeAudit(actorEmail, 'staff.role_updated', \`\${updatedEmail} -> \${role}\`)
  return listStaffRoster().find((s) => s.id === staffId)!
}

export async function revokeStaffMemberSessions(
  staffId: string,
  actorEmail: string,
  actorRole: StaffRole = 'superadmin',
  actorGuard?: StaffActorAuthGuard
): Promise<number> {
  const cleanStaffId = staffId.trim()
  if (!cleanStaffId) {
    throw new Error('Staff account not found.')
  }
  const revokedCount = await runSerializedStaffMutation(async () => {
    await ensureStaffStateHydrated()
    const effectiveActorRole = resolveValidatedLocalActorRole(actorRole, actorGuard)
    const target = staffAccounts.find((s) => s.id === cleanStaffId)
    if (effectiveActorRole !== 'superadmin' && target?.role === 'superadmin') {
      throw new Error('ERR_SUPERADMIN_REQUIRED')
    }
    let prevCutoff = revokedStaffBeforeMs.get(cleanStaffId)
    let didMutateRevoke = false
    const cutoffMs = Date.now()
    const revokedLocal: Array<[string, ActiveBackofficeSessionMeta]> = []
    for (const [sid, meta] of activeSessions.entries()) {
      if (meta.staffId === cleanStaffId) {
        revokedLocal.push([sid, meta])
      }
    }
    try {
      await commitDurableStaffMutation(
        [
          'revoke_staff',
          cleanStaffId,
          '',
          String(cutoffMs),
          initialBootstrapOwnerId,
          effectiveActorRole,
          actorGuard?.actorId ?? '',
          actorGuard?.expectedPasswordHash ?? '',
          actorGuard?.expectedStoredRole ?? '',
          actorGuard?.allowlistedSuperadmin ? '1' : '0',
          actorGuard?.authorizingSid ?? '',
          String(actorGuard?.authorizingIssuedAtMs ?? 0),
          initialBootstrapOwnerBaselineJson,
          ...revokedLocal.map(([sid]) => sid),
        ],
        () => {
          if (!hasUpstashStaffStore()) {
            const lockedActorRole = resolveValidatedLocalActorRole(actorRole, actorGuard)
            const lockedTarget = staffAccounts.find((s) => s.id === cleanStaffId)
            if (lockedActorRole !== 'superadmin' && lockedTarget?.role === 'superadmin') {
              throw new Error('ERR_SUPERADMIN_REQUIRED')
            }
          }
          prevCutoff = revokedStaffBeforeMs.get(cleanStaffId)
          revokedStaffBeforeMs.set(cleanStaffId, Math.max(revokedStaffBeforeMs.get(cleanStaffId) ?? 0, cutoffMs))
          for (const [sid] of revokedLocal) {
            activeSessions.delete(sid)
            revokedSessionIds.add(sid)
          }
          didMutateRevoke = true
        },
        { strict: true }
      )
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutateRevoke) {
        if (prevCutoff === undefined) revokedStaffBeforeMs.delete(cleanStaffId)
        else revokedStaffBeforeMs.set(cleanStaffId, prevCutoff)
        for (const [sid, meta] of revokedLocal) {
          activeSessions.set(sid, meta)
          revokedSessionIds.delete(sid)
        }
      }
      throw err
    }
    return revokedLocal.length
  })
  appendBackofficeAudit(actorEmail, 'staff.sessions_revoked', cleanStaffId)
  return revokedCount
}

export async function removeStaffMember(
  staffId: string,
  actorEmail: string,
  actorRole: StaffRole = 'superadmin',
  actorGuard?: StaffActorAuthGuard
): Promise<void> {
  const removedEmail = await runSerializedStaffMutation(async () => {
    await ensureStaffStateHydrated()
    const effectiveActorRole = resolveValidatedLocalActorRole(actorRole, actorGuard)
    if (actorGuard?.actorId && actorGuard.actorId === staffId) {
      throw new Error('You cannot remove your own Backoffice account.')
    }
    const idx = staffAccounts.findIndex((s) => s.id === staffId)
    if (idx < 0 || removedStaffIds.has(staffId)) {
      if (!hasUpstashStaffStore() && removedStaffIds.has(staffId) && existsSync(WEBAUTHN_STORE_PATH)) {
        assertStaffStoreExcludedFromDockerContext(WORKSPACE_ROOT, STAFF_STORE_PATH)
        mkdirSync(dirname(STAFF_STORE_PATH), { recursive: true })
        const pruned = withExclusiveFileLockSync(\`\${STAFF_STORE_PATH}.lock\`, (assertStaffHeld) =>
          withExclusiveFileLockSync(\`\${WEBAUTHN_STORE_PATH}.lock\`, (assertWebauthnHeld) => {
            reconcilePendingBootstrapCommitSync({ assertStaffHeld, assertWebauthnHeld })
            if (!existsSync(WEBAUTHN_STORE_PATH)) return false
            const parsedWa = JSON.parse(readFileSync(WEBAUTHN_STORE_PATH, 'utf8')) as unknown
            if (!parsedWa || typeof parsedWa !== 'object' || Array.isArray(parsedWa)) return false
            if (!Object.prototype.hasOwnProperty.call(parsedWa, staffId)) return false
            delete (parsedWa as Record<string, unknown>)[staffId]
            staffWebauthnPasskeys.delete(staffId)
            assertStaffHeld()
            assertWebauthnHeld()
            writeFileAtomicSync(WEBAUTHN_STORE_PATH, \`\${JSON.stringify(parsedWa, null, 2)}\\n\`)
            return true
          })
        )
        if (pruned) return staffId
      }
      throw new Error('Staff account not found.')
    }
    const target = staffAccounts[idx]!
    if (effectiveActorRole !== 'superadmin' && target.role === 'superadmin') {
      throw new Error('ERR_SUPERADMIN_REQUIRED')
    }
    if (staffAccounts.length <= 1) {
      throw new Error('Cannot remove the last remaining Backoffice staff account.')
    }
    let prevIdx = idx
    let prevTarget: StaffAccountRecord = target
    let prevWebauthn = staffWebauthnPasskeys.get(staffId)
    const cutoffMs = Date.now()
    let prevCutoff = revokedStaffBeforeMs.get(staffId)
    let didMutateRemove = false
    const revokedLocal: Array<[string, ActiveBackofficeSessionMeta]> = []
    for (const [sid, meta] of activeSessions.entries()) {
      if (meta.staffId === staffId) {
        revokedLocal.push([sid, meta])
      }
    }
    try {
      await commitDurableStaffMutation(
        [
          'remove_account',
          staffId,
          '',
          String(cutoffMs),
          initialBootstrapOwnerId,
          effectiveActorRole,
          actorGuard?.actorId ?? '',
          actorGuard?.expectedPasswordHash ?? '',
          actorGuard?.expectedStoredRole ?? '',
          actorGuard?.allowlistedSuperadmin ? '1' : '0',
          actorGuard?.authorizingSid ?? '',
          String(actorGuard?.authorizingIssuedAtMs ?? 0),
          initialBootstrapOwnerBaselineJson,
          ...revokedLocal.map(([sid]) => sid),
        ],
        () => {
          const liveIdx = staffAccounts.findIndex((s) => s.id === staffId)
          if (liveIdx < 0 || removedStaffIds.has(staffId)) {
            throw new Error('Staff account not found.')
          }
          const current = staffAccounts[liveIdx]!
          if (!hasUpstashStaffStore()) {
            const lockedActorRole = resolveValidatedLocalActorRole(actorRole, actorGuard)
            if (actorGuard?.actorId && actorGuard.actorId === staffId) {
              throw new Error('You cannot remove your own Backoffice account.')
            }
            if (lockedActorRole !== 'superadmin' && current.role === 'superadmin') {
              throw new Error('ERR_SUPERADMIN_REQUIRED')
            }
            const remainingActive = staffAccounts.filter(
              (s) => s.id !== staffId && !removedStaffIds.has(s.id)
            )
            if (remainingActive.length < 1) {
              throw new Error('Cannot remove the last remaining Backoffice staff account.')
            }
            const remainingAdmins = remainingActive.filter(
              (s) => s.role === 'admin' || s.role === 'superadmin'
            )
            if (remainingAdmins.length < 1) {
              throw new Error('ERR_CANNOT_REMOVE_LAST_ADMIN')
            }
          }
          prevIdx = liveIdx
          prevTarget = current
          prevWebauthn = staffWebauthnPasskeys.get(staffId)
          prevCutoff = revokedStaffBeforeMs.get(staffId)
          staffAccounts.splice(liveIdx, 1)
          staffWebauthnPasskeys.delete(staffId)
          removedStaffIds.add(staffId)
          revokedStaffBeforeMs.set(staffId, Math.max(revokedStaffBeforeMs.get(staffId) ?? 0, cutoffMs))
          for (const [sid] of revokedLocal) {
            activeSessions.delete(sid)
            revokedSessionIds.add(sid)
          }
          didMutateRemove = true
        },
        {
          strict: true,
          extraKeys: ['bo:staff:webauthn_passkeys'],
          localCleanupWebauthnStaffId: staffId,
        }
      )
    } catch (err) {
      const staffCommitted = Boolean(
        err instanceof AggregateError &&
          (err as AggregateError & { staffStoreCommitted?: boolean }).staffStoreCommitted
      )
      if (!hasUpstashStaffStore() && didMutateRemove && !staffCommitted) {
        if (!staffAccounts.some((s) => s.id === staffId)) {
          staffAccounts.splice(Math.min(prevIdx, staffAccounts.length), 0, prevTarget)
        }
        if (prevWebauthn) staffWebauthnPasskeys.set(staffId, prevWebauthn)
        removedStaffIds.delete(staffId)
        if (prevCutoff === undefined) revokedStaffBeforeMs.delete(staffId)
        else revokedStaffBeforeMs.set(staffId, prevCutoff)
        for (const [sid, meta] of revokedLocal) {
          activeSessions.set(sid, meta)
          revokedSessionIds.delete(sid)
        }
      }
      throw err
    }
    return prevTarget.email || staffId
  })
  appendBackofficeAudit(actorEmail, 'staff.removed', removedEmail)
}

export async function sendBackofficeResendEmail(
  input: {
    to: string
    cc?: string
    replyTo?: string
    subject: string
    body: string
    important?: boolean
    inReplyToMessageId?: string | null
  },
  actorEmail: string
): Promise<{ email: BackofficeEmailRow; deliveredViaResend: boolean }> {
  const toList = input.to
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  if (toList.length === 0 || !input.subject.trim() || !input.body.trim()) {
    throw new Error('Recipient, subject, and message body are required.')
  }
  const ccList = (input.cc || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  let deliveredViaResend = false
  let sentId = \`em_out_\${randomUUID().slice(0, 10)}\`
  const resendKey = process.env.RESEND_API_KEY?.trim()
  if (resendKey) {
    const headers: Record<string, string> = {}
    if (input.important) {
      headers.Importance = 'high'
      headers['X-Priority'] = '1 (Highest)'
      headers.Priority = 'urgent'
    }
    if (input.inReplyToMessageId) {
      headers['In-Reply-To'] = input.inReplyToMessageId
      headers.References = input.inReplyToMessageId
    }
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: \`Bearer \${resendKey}\`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.RESEND_FROM_EMAIL?.trim() || \`\${SITE_NAME} <onboarding@resend.dev>\`,
        to: toList,
        ...(ccList.length > 0 ? { cc: ccList } : {}),
        ...(input.replyTo?.trim() ? { reply_to: input.replyTo.trim() } : {}),
        subject: input.subject.trim(),
        text: input.body.trim(),
        ...(Object.keys(headers).length > 0 ? { headers } : {}),
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    if (res.ok) {
      const parsed = (await res.json().catch(() => ({}))) as { id?: string }
      if (parsed.id) sentId = parsed.id
      deliveredViaResend = true
    }
  }

  const record: BackofficeEmailRow = {
    id: sentId,
    direction: 'outbound',
    from: actorEmail,
    to: toList,
    cc: ccList,
    subject: input.subject.trim(),
    status: deliveredViaResend ? 'sent' : 'queued_local',
    providerLabel: 'Resend',
    gmailMode: 'resend_only',
    gmailThreadUrl: null,
    gmailReplyUrl: null,
    resendDashboardUrl: \`https://resend.com/emails/\${encodeURIComponent(sentId)}\`,
    bodyPreview: input.body.trim().slice(0, 240),
    createdAt: new Date().toISOString(),
  }
  snapshotStore.emails.unshift(record)
  appendBackofficeAudit(actorEmail, 'email.sent', toList.join(', '))
  return { email: record, deliveredViaResend }
}

export function getBackofficeSnapshot(): BackofficeSnapshot {
  const telemetry = readSharedPlatformTelemetry()
  const nowMs = Date.now()
  const userMap = new Map<string, BackofficeUserRow>(
    snapshotStore.users.map((u) => [u.email.toLowerCase(), u])
  )
  for (const tu of telemetry.users ?? []) {
    const key = tu.email.toLowerCase()
    const consent = telemetry.consents?.[tu.id] ?? telemetry.consents?.[key] ?? null
    const existing = userMap.get(key)
    userMap.set(key, {
      id: tu.id,
      name: tu.name,
      username: tu.username,
      email: tu.email,
      avatarUrl: tu.avatarUrl ?? existing?.avatarUrl ?? null,
      emailVerified: true,
      phoneNumber: tu.phoneNumber ?? existing?.phoneNumber ?? null,
      phoneVerifiedChannels: tu.phoneVerifiedChannels ?? existing?.phoneVerifiedChannels ?? [],
      githubLogin: existing?.githubLogin ?? null,
      connectedReposCount: existing?.connectedReposCount ?? 0,
      connectedRepositories: existing?.connectedRepositories ?? [],
      plan: existing?.plan ?? 'free',
      isPaidPlan: existing?.isPaidPlan ?? false,
      paymentStatus: existing?.paymentStatus ?? 'free',
      currentPeriodEnd: existing?.currentPeriodEnd ?? null,
      subscriptionRemainingDays: existing?.subscriptionRemainingDays ?? null,
      role: existing?.role ?? 'user',
      activeSessionsCount:
        (telemetry.sessions ?? []).filter(
          (s) => s.actorEmail.toLowerCase() === key && Date.parse(s.expiresAt) > nowMs
        ).length || existing?.activeSessionsCount || 0,
      totpEnabled: Boolean(tu.totpEnabled ?? existing?.totpEnabled),
      passkeysCount: tu.passkeysCount ?? existing?.passkeysCount ?? 0,
      cookieConsent: consent
        ? {
            confirmed: Boolean(consent.confirmed),
            preferences: Boolean(consent.preferences),
            analytics: Boolean(consent.analytics),
            gpcHonored: Boolean(consent.gpcHonored),
            updatedAt: consent.updatedAt ?? null,
          }
        : existing?.cookieConsent ?? null,
      createdAt: tu.createdAt || existing?.createdAt || new Date().toISOString(),
    })
  }

  const users = [...userMap.values()]
  const cookies: BackofficeCookieConsentRow[] = users.map((u) => {
    const rawConsent = telemetry.consents?.[u.id] ?? telemetry.consents?.[u.email.toLowerCase()]
    return {
      userId: u.id,
      name: u.name,
      email: u.email,
      confirmed: Boolean(rawConsent?.confirmed ?? u.cookieConsent?.confirmed),
      preferences: Boolean(rawConsent?.preferences ?? u.cookieConsent?.preferences),
      analytics: Boolean(rawConsent?.analytics ?? u.cookieConsent?.analytics),
      gpcHonored: Boolean(rawConsent?.gpcHonored ?? u.cookieConsent?.gpcHonored),
      surface: rawConsent?.surface || 'web',
      browserSummary: rawConsent?.browserSummary ?? null,
      updatedAt: rawConsent?.updatedAt ?? u.cookieConsent?.updatedAt ?? null,
    }
  })

  const boSessions: BackofficeActiveSessionCookieRow[] = [...activeSessions.values()]
    .filter((s) => Date.parse(s.expiresAt) > nowMs)
    .flatMap((s) => {
      const owner = staffAccounts.find((st) => st.id === s.staffId)
      if (!owner) return []
      return [{
        id: s.sid,
        cookieName: 'bo_session' as const,
        realm: 'backoffice' as const,
        actorName: owner.name,
        actorEmail: owner.email,
        browserSummary: null,
        ipMasked: null,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
      }]
    })

  const webSessions = (telemetry.sessions ?? []).filter(
    (s) => Date.parse(s.expiresAt) > nowMs
  )

  return {
    ...snapshotStore,
    users,
    staff: listStaffRoster(),
    cookies,
    cookieSessions: [...webSessions, ...boSessions].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    ),
    cookieReceipts: [...(telemetry.receipts ?? [])].slice(0, 100),
    watchdogServices: buildLiveWatchdogServices(),
  }
}

export async function getBackofficeSnapshotAsync(): Promise<BackofficeSnapshot> {
  const base = getBackofficeSnapshot()
  const live = await fetchLiveResendMailboxAndAlerts()
  const mergedEmails = [
    ...live.emails,
    ...base.emails.filter((local) => !live.emails.some((e) => e.id === local.id)),
  ]
  const mergedAlerts = [
    ...live.alerts,
    ...base.alerts.filter((local) => !live.alerts.some((a) => a.id === local.id)),
  ]
  return {
    ...base,
    emails: mergedEmails,
    alerts: mergedAlerts,
  }
}

export function getStaffAccountRecord(identifier?: string): StaffAccountRecord | null {
  if (identifier && identifier.trim()) {
    const clean = identifier.trim().toLowerCase()
    return (
      staffAccounts.find(
        (s) =>
          !removedStaffIds.has(s.id) &&
          (s.email.toLowerCase() === clean || s.username.toLowerCase() === clean || s.id === identifier)
      ) ?? null
    )
  }
  return staffAccounts.find((s) => !removedStaffIds.has(s.id)) ?? null
}

export function getStaffAccountByEmail(email: string): StaffAccountRecord | null {
  const clean = String(email ?? '').trim().toLowerCase()
  if (!clean || !clean.includes('@')) return null
  return (
    staffAccounts.find((s) => s.email.toLowerCase() === clean && !removedStaffIds.has(s.id)) ??
    null
  )
}

export function verifyStaffPassword(password: string, account = staffAccounts[0]!): boolean {
  return verifyPasswordScrypt(password, account.passwordHash)
}

export async function updateStaffPassword(
  nextPassword: string,
  account?: StaffAccountRecord,
  authGuard?: StaffAuthGuard,
  sessionOptions?: { mfaVerified?: boolean }
): Promise<string> {
  const requestedId = (account ?? staffAccounts[0])?.id
  if (!requestedId) throw new Error('Staff account not found.')
  return runSerializedStaffMutation(async () => {
    await ensureStaffStateHydrated()
    const liveAccount = staffAccounts.find((s) => s.id === requestedId)
    if (!liveAccount || removedStaffIds.has(liveAccount.id)) {
      throw new Error('Staff account not found.')
    }
    assertLocalAuthGuardValid(liveAccount, authGuard)
    let prevHash = liveAccount.passwordHash
    let prevMustChange = liveAccount.mustChangePassword
    let prevCutoff = revokedStaffBeforeMs.get(liveAccount.id)
    let didMutatePassword = false
    const nextHash = hashPasswordScrypt(nextPassword)
    const cutoffMs = Date.now()
    const nextIssuedAtMs = cutoffMs + 1
    let allocatedNextSid = ''
    const revokedLocal: Array<[string, ActiveBackofficeSessionMeta]> = []
    for (const [sid, meta] of activeSessions.entries()) {
      if (meta.staffId === liveAccount.id) {
        revokedLocal.push([sid, meta])
      }
    }
    const nextRecord: StaffAccountRecord = {
      ...liveAccount,
      passwordHash: nextHash,
      mustChangePassword: false,
    }
    try {
      await commitDurableStaffMutation(
        [
          'upsert_account',
          liveAccount.id,
          JSON.stringify(nextRecord),
          String(cutoffMs),
          'replace_password',
          authGuard?.expectedPasswordHash ?? '',
          authGuard?.expectedRole ?? '',
          authGuard?.authorizingSid ?? '',
          String(authGuard?.authorizingIssuedAtMs ?? 0),
          initialBootstrapOwnerId,
          initialBootstrapOwnerBaselineJson,
          ...revokedLocal.map(([sid]) => sid),
        ],
        () => {
          const liveIdx = staffAccounts.findIndex((s) => s.id === liveAccount.id)
          if (liveIdx < 0 || removedStaffIds.has(liveAccount.id)) {
            throw new Error('Staff account not found.')
          }
          const current = staffAccounts[liveIdx]!
          if (!hasUpstashStaffStore()) {
            assertLocalAuthGuardValid(current, authGuard)
          }
          prevHash = current.passwordHash
          prevMustChange = current.mustChangePassword
          prevCutoff = revokedStaffBeforeMs.get(current.id)
          const updatedAccount: StaffAccountRecord = {
            ...current,
            passwordHash: nextHash,
            mustChangePassword: false,
          }
          staffAccounts[liveIdx] = updatedAccount
          const effectiveCutoff = Math.max(
            revokedStaffBeforeMs.get(liveAccount.id) ?? 0,
            cutoffMs
          )
          revokedStaffBeforeMs.set(liveAccount.id, effectiveCutoff)
          for (const [sid] of revokedLocal) {
            activeSessions.delete(sid)
            revokedSessionIds.add(sid)
          }
          const safeIssued = Math.max(nextIssuedAtMs, effectiveCutoff + 1)
          allocatedNextSid = registerAllocatedStaffSession(
            allocateStaffSessionId(
              updatedAccount,
              safeIssued,
              Boolean(sessionOptions?.mfaVerified)
            ),
            updatedAccount.id,
            safeIssued
          )
          didMutatePassword = true
        },
        { strict: true }
      )
      return allocatedNextSid
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutatePassword) {
        if (allocatedNextSid) {
          activeSessions.delete(allocatedNextSid)
        }
        const live = staffAccounts.find((s) => s.id === liveAccount.id)
        if (live) {
          live.passwordHash = prevHash
          live.mustChangePassword = prevMustChange
        }
        if (prevCutoff === undefined) revokedStaffBeforeMs.delete(liveAccount.id)
        else revokedStaffBeforeMs.set(liveAccount.id, prevCutoff)
        for (const [sid, meta] of revokedLocal) {
          activeSessions.set(sid, meta)
          revokedSessionIds.delete(sid)
        }
      }
      throw err
    }
  })
}

export async function enableStaffTotp(
  code: string,
  account?: StaffAccountRecord,
  authGuard?: StaffAuthGuard
): Promise<string[] | null> {
  const requestedId = (account ?? staffAccounts[0])?.id
  if (!requestedId) return null
  return runSerializedStaffMutation(async () => {
    await ensureStaffStateHydrated()
    const liveAccount = staffAccounts.find((s) => s.id === requestedId)
    if (!liveAccount || removedStaffIds.has(liveAccount.id)) return null
    assertLocalAuthGuardValid(liveAccount, authGuard)
    if (!deriveStaffTotpBase32Secret(liveAccount.totpSecretHex)) {
      throw new Error('ERR_TOTP_SECRET_INVALID')
    }
    const hasExistingPasskeys = listPasskeyAllowCredentials(liveAccount.id).length > 0
    const hasVerifiedPhone =
      Boolean(liveAccount.phoneE164.trim()) && liveAccount.verifiedPhoneChannels.length > 0
    const requiresIndependentStepUp =
      !liveAccount.totpEnabled && (hasExistingPasskeys || hasVerifiedPhone)
    const rawStepUpPassword = String(authGuard?.currentPassword ?? '')
    if (requiresIndependentStepUp) {
      if (liveAccount.mustChangePassword) {
        throw new Error('ERR_TOTP_REQUIRES_PERMANENT_PASSWORD')
      }
      if (!rawStepUpPassword) {
        throw new Error('ERR_TOTP_STEPUP_PASSWORD_REQUIRED')
      }
    }
    const reservation = await runMfaAttemptOp('reserve', liveAccount.id)
    if (reservation === 'LOCKED') {
      throw new Error('ERR_MFA_RATE_LIMITED')
    }
    if (requiresIndependentStepUp && !verifyPasswordScrypt(rawStepUpPassword, liveAccount.passwordHash)) {
      if (reservation === 'RESERVED_LAST') throw new Error('ERR_MFA_RATE_LIMITED')
      throw new Error('ERR_TOTP_STEPUP_PASSWORD_INVALID')
    }
    const totpCheck = verifyTotpCode({
      secret: deriveStaffTotpBase32Secret(liveAccount.totpSecretHex),
      code,
      lastUsedStep: liveAccount.totpLastUsedStep ?? null,
    })
    if (!totpCheck.valid) {
      if (reservation === 'RESERVED_LAST') throw new Error('ERR_MFA_RATE_LIMITED')
      return null
    }
    const matchedStep =
      typeof totpCheck.matchedStep === 'number' && Number.isInteger(totpCheck.matchedStep)
        ? totpCheck.matchedStep
        : null
    const verifiedTotpEnabled = liveAccount.totpEnabled
    const verifiedTotpSecretHex = liveAccount.totpSecretHex.trim()
    let prevEnabled = liveAccount.totpEnabled
    let prevHashes = liveAccount.recoveryCodeHashes
    let prevLastStep = liveAccount.totpLastUsedStep ?? null
    let didMutateTotp = false
    const codes = generateRecoveryCodes(10)
    const nextHashes = codes.map((c) => hashRecoveryCode(c, resolveBackofficeSecret()))
    const nextRecord: StaffAccountRecord = {
      ...liveAccount,
      totpEnabled: true,
      totpLastUsedStep: matchedStep ?? liveAccount.totpLastUsedStep ?? null,
      recoveryCodeHashes: nextHashes,
    }
    try {
      await commitDurableStaffMutation(
        [
          'upsert_account',
          liveAccount.id,
          JSON.stringify(nextRecord),
          '',
          'replace_totp',
          authGuard?.expectedPasswordHash ?? '',
          authGuard?.expectedRole ?? '',
          authGuard?.authorizingSid ?? '',
          String(authGuard?.authorizingIssuedAtMs ?? 0),
          initialBootstrapOwnerId,
          initialBootstrapOwnerBaselineJson,
          verifiedTotpSecretHex,
          verifiedTotpEnabled ? '1' : '0',
          matchedStep !== null ? String(matchedStep) : '',
          !requiresIndependentStepUp && !verifiedTotpEnabled ? '1' : '0',
        ],
        () => {
          const liveIdx = staffAccounts.findIndex((s) => s.id === liveAccount.id)
          if (liveIdx < 0 || removedStaffIds.has(liveAccount.id)) {
            throw new Error('Staff account not found.')
          }
          const current = staffAccounts[liveIdx]!
          if (!hasUpstashStaffStore()) {
            assertLocalAuthGuardValid(current, authGuard)
            if (
              current.totpEnabled !== verifiedTotpEnabled ||
              current.totpSecretHex.trim() !== verifiedTotpSecretHex
            ) {
              throw new Error('ERR_AUTH_STALE')
            }
            if (!requiresIndependentStepUp && !verifiedTotpEnabled) {
              let diskWaCount = (staffWebauthnPasskeys.get(current.id) ?? []).length
              if (existsSync(WEBAUTHN_STORE_PATH)) {
                try {
                  const diskWa = JSON.parse(readFileSync(WEBAUTHN_STORE_PATH, 'utf8')) as Record<
                    string,
                    unknown
                  >
                  const rawDiskWa = diskWa?.[current.id]
                  if (Array.isArray(rawDiskWa)) diskWaCount = rawDiskWa.length
                } catch {
                  throw new Error('ERR_AUTH_STALE')
                }
              }
              const curHasPhone =
                Boolean(current.phoneE164.trim()) && current.verifiedPhoneChannels.length > 0
              const curHasLegacyPk = Array.isArray(current.passkeys) && current.passkeys.length > 0
              if (curHasPhone || curHasLegacyPk || diskWaCount > 0) {
                throw new Error('ERR_AUTH_STALE')
              }
            }
            if (
              matchedStep !== null &&
              typeof current.totpLastUsedStep === 'number' &&
              matchedStep <= current.totpLastUsedStep
            ) {
              throw new Error('ERR_TOTP_STEP_REPLAY')
            }
          }
          prevEnabled = current.totpEnabled
          prevHashes = [...current.recoveryCodeHashes]
          prevLastStep = current.totpLastUsedStep ?? null
          staffAccounts[liveIdx] = {
            ...current,
            totpEnabled: true,
            totpLastUsedStep: matchedStep ?? current.totpLastUsedStep ?? null,
            recoveryCodeHashes: nextHashes,
          }
          didMutateTotp = true
        },
        { strict: true, extraKeys: ['bo:staff:webauthn_passkeys'] }
      )
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutateTotp) {
        const live = staffAccounts.find((s) => s.id === liveAccount.id)
        if (live) {
          live.totpEnabled = prevEnabled
          live.recoveryCodeHashes = prevHashes
          live.totpLastUsedStep = prevLastStep
        }
      }
      if (err instanceof Error && err.message.includes('ERR_TOTP_STEP_REPLAY')) {
        if (reservation === 'RESERVED_LAST') throw new Error('ERR_MFA_RATE_LIMITED')
        return null
      }
      throw err
    }
    await runMfaAttemptOp('release', liveAccount.id).catch(() => undefined)
    return codes
  })
}

export async function disableStaffTotp(
  code: string,
  account?: StaffAccountRecord,
  authGuard?: StaffAuthGuard
): Promise<boolean> {
  const requestedId = (account ?? staffAccounts[0])?.id
  if (!requestedId) return false
  return runSerializedStaffMutation(async () => {
    await ensureStaffStateHydrated()
    const liveAccount = staffAccounts.find((s) => s.id === requestedId)
    if (!liveAccount || removedStaffIds.has(liveAccount.id)) return false
    assertLocalAuthGuardValid(liveAccount, authGuard)
    let disableMatchedStep: number | null = null
    let disableReservation: string | null = null
    if (liveAccount.totpEnabled) {
      if (!deriveStaffTotpBase32Secret(liveAccount.totpSecretHex)) {
        throw new Error('ERR_TOTP_SECRET_INVALID')
      }
      disableReservation = await runMfaAttemptOp('reserve', liveAccount.id)
      if (disableReservation === 'LOCKED') {
        throw new Error('ERR_MFA_RATE_LIMITED')
      }
      const totpCheck = verifyTotpCode({
        secret: deriveStaffTotpBase32Secret(liveAccount.totpSecretHex),
        code,
        lastUsedStep: liveAccount.totpLastUsedStep ?? null,
      })
      if (!totpCheck.valid) {
        if (disableReservation === 'RESERVED_LAST') throw new Error('ERR_MFA_RATE_LIMITED')
        return false
      }
      disableMatchedStep =
        typeof totpCheck.matchedStep === 'number' && Number.isInteger(totpCheck.matchedStep)
          ? totpCheck.matchedStep
          : null
    }
    const verifiedTotpEnabled = liveAccount.totpEnabled
    const verifiedTotpSecretHex = liveAccount.totpSecretHex.trim()
    let prevEnabled = liveAccount.totpEnabled
    let prevSecretHex = liveAccount.totpSecretHex
    let prevHashes = liveAccount.recoveryCodeHashes
    let prevLastStep = liveAccount.totpLastUsedStep ?? null
    let didMutateDisable = false
    const rotatedTotpSecretHex = randomBytes(20).toString('hex')
    const nextRecord: StaffAccountRecord = {
      ...liveAccount,
      totpEnabled: false,
      totpSecretHex: rotatedTotpSecretHex,
      totpLastUsedStep: null,
      recoveryCodeHashes: [],
    }
    try {
      await commitDurableStaffMutation(
        [
          'upsert_account',
          liveAccount.id,
          JSON.stringify(nextRecord),
          '',
          'replace_totp',
          authGuard?.expectedPasswordHash ?? '',
          authGuard?.expectedRole ?? '',
          authGuard?.authorizingSid ?? '',
          String(authGuard?.authorizingIssuedAtMs ?? 0),
          initialBootstrapOwnerId,
          initialBootstrapOwnerBaselineJson,
          verifiedTotpSecretHex,
          verifiedTotpEnabled ? '1' : '0',
          disableMatchedStep !== null ? String(disableMatchedStep) : '',
          '',
          authGuard?.requireRetainedStrongFactor ? '1' : '',
        ],
        () => {
          const liveIdx = staffAccounts.findIndex((s) => s.id === liveAccount.id)
          if (liveIdx < 0 || removedStaffIds.has(liveAccount.id)) {
            throw new Error('Staff account not found.')
          }
          const current = staffAccounts[liveIdx]!
          if (!hasUpstashStaffStore()) {
            assertLocalAuthGuardValid(current, authGuard)
            if (
              current.totpEnabled !== verifiedTotpEnabled ||
              current.totpSecretHex.trim() !== verifiedTotpSecretHex
            ) {
              throw new Error('ERR_AUTH_STALE')
            }
            if (
              disableMatchedStep !== null &&
              typeof current.totpLastUsedStep === 'number' &&
              disableMatchedStep <= current.totpLastUsedStep
            ) {
              throw new Error('ERR_TOTP_STEP_REPLAY')
            }
            if (authGuard?.requireRetainedStrongFactor) {
              const hasOtherPasskey = listVerifiedStaffWebAuthnPasskeys(current).length > 0
              const hasOtherPhone =
                Boolean(current.phoneE164.trim()) && current.verifiedPhoneChannels.length > 0
              if (!hasOtherPasskey && !hasOtherPhone) {
                throw new Error('ERR_COARSE_VPN_FACTOR_REQUIRED')
              }
            }
          }
          prevEnabled = current.totpEnabled
          prevSecretHex = current.totpSecretHex
          prevHashes = [...current.recoveryCodeHashes]
          prevLastStep = current.totpLastUsedStep ?? null
          staffAccounts[liveIdx] = {
            ...current,
            totpEnabled: false,
            totpSecretHex: rotatedTotpSecretHex,
            totpLastUsedStep: null,
            recoveryCodeHashes: [],
          }
          didMutateDisable = true
        },
        {
          strict: true,
          ...(authGuard?.requireRetainedStrongFactor
            ? { extraKeys: ['bo:staff:webauthn_passkeys'], reloadWebauthnUnderLock: true }
            : {}),
        }
      )
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutateDisable) {
        const live = staffAccounts.find((s) => s.id === liveAccount.id)
        if (live) {
          live.totpEnabled = prevEnabled
          live.totpSecretHex = prevSecretHex
          live.recoveryCodeHashes = prevHashes
          live.totpLastUsedStep = prevLastStep
        }
      }
      if (err instanceof Error && err.message.includes('ERR_TOTP_STEP_REPLAY')) {
        if (disableReservation === 'RESERVED_LAST') throw new Error('ERR_MFA_RATE_LIMITED')
        return false
      }
      throw err
    }
    if (disableReservation) {
      await runMfaAttemptOp('release', liveAccount.id).catch(() => undefined)
    }
    return true
  })
}

function computePhoneOtpChallengeTag(staffId: string, otpCode: string): string {
  return createHmac('sha256', resolveBackofficeSecret())
    .update(\`bo_phone_otp:\${staffId}:\${otpCode.trim()}\`)
    .digest('hex')
    .slice(0, 32)
}

function getLocalFailureCount(
  map: Map<string, { count: number; resetAtMs: number }>,
  key: string,
  nowMs: number
): number {
  const rec = map.get(key)
  if (!rec || rec.resetAtMs <= nowMs) {
    if (rec) map.delete(key)
    return 0
  }
  return rec.count
}

function bumpLocalFailureCount(
  map: Map<string, { count: number; resetAtMs: number }>,
  key: string,
  windowSec: number,
  nowMs: number
): number {
  const existing = map.get(key)
  if (!existing || existing.resetAtMs <= nowMs) {
    map.set(key, { count: 1, resetAtMs: nowMs + windowSec * 1000 })
    return 1
  }
  existing.count += 1
  return existing.count
}

function decrementLocalFailureCount(
  map: Map<string, { count: number; resetAtMs: number }>,
  key: string,
  nowMs: number
): void {
  const existing = map.get(key)
  if (!existing || existing.resetAtMs <= nowMs || existing.count <= 1) {
    map.delete(key)
    return
  }
  existing.count -= 1
}

async function runMfaAttemptOp(
  op: 'check' | 'reserve' | 'release',
  staffId: string,
  challengeId = ''
): Promise<'OK' | 'RESERVED' | 'RESERVED_LAST' | 'LOCKED'> {
  if (hasUpstashStaffStore()) {
    const acctKey = \`bo:staff:mfa_acct_fails:\${staffId}\`
    const chalKey = challengeId ? \`bo:staff:mfa_chal_fails:\${challengeId}\` : acctKey
    const res = await runUpstashEval(
      [
        op,
        String(MFA_MAX_ACCOUNT_FAILURES),
        String(MFA_ACCOUNT_WINDOW_SEC),
        String(MFA_MAX_CHALLENGE_FAILURES),
        String(MFA_CHALLENGE_WINDOW_SEC),
        challengeId ? '1' : '0',
      ],
      { script: STAFF_MFA_ATTEMPT_LUA, keys: [acctKey, chalKey] }
    )
    if (!res.ok) {
      throw new Error(\`Unable to verify Backoffice MFA rate limit in Upstash Redis (\${res.error || 'unknown'}).\`)
    }
    const raw = String(res.result ?? 'OK')
    if (raw === 'LOCKED') return 'LOCKED'
    if (raw === 'RESERVED_LAST') return 'RESERVED_LAST'
    if (raw === 'RESERVED') return 'RESERVED'
    return 'OK'
  }
  const nowMs = Date.now()
  if (op === 'release') {
    decrementLocalFailureCount(mfaAccountFailures, staffId, nowMs)
    if (challengeId) decrementLocalFailureCount(mfaChallengeFailures, challengeId, nowMs)
    return 'OK'
  }
  if (getLocalFailureCount(mfaAccountFailures, staffId, nowMs) >= MFA_MAX_ACCOUNT_FAILURES) {
    return 'LOCKED'
  }
  if (
    challengeId &&
    getLocalFailureCount(mfaChallengeFailures, challengeId, nowMs) >= MFA_MAX_CHALLENGE_FAILURES
  ) {
    return 'LOCKED'
  }
  if (op === 'check') {
    return 'OK'
  }
  const acct = bumpLocalFailureCount(mfaAccountFailures, staffId, MFA_ACCOUNT_WINDOW_SEC, nowMs)
  const chal = challengeId
    ? bumpLocalFailureCount(mfaChallengeFailures, challengeId, MFA_CHALLENGE_WINDOW_SEC, nowMs)
    : 0
  if (acct >= MFA_MAX_ACCOUNT_FAILURES || (challengeId && chal >= MFA_MAX_CHALLENGE_FAILURES)) {
    return 'RESERVED_LAST'
  }
  return 'RESERVED'
}

async function reservePhoneOtpSendSlot(
  staffId: string,
  channel: PhoneOtpChannel
): Promise<'OK' | 'COOLDOWN' | 'BUDGET'> {
  if (hasUpstashStaffStore()) {
    const cdKey = \`bo:staff:otp_cd:\${staffId}:\${channel}\`
    const budgetKey = \`bo:staff:otp_budget:\${staffId}\`
    const res = await runUpstashEval(
      [String(OTP_SEND_COOLDOWN_SEC), String(OTP_SEND_MAX_BUDGET), String(OTP_SEND_WINDOW_SEC)],
      { script: STAFF_OTP_SEND_LUA, keys: [cdKey, budgetKey] }
    )
    if (!res.ok) {
      throw new Error(\`Unable to verify Backoffice OTP send budget in Upstash Redis (\${res.error || 'unknown'}).\`)
    }
    const raw = String(res.result ?? 'OK')
    if (raw === 'COOLDOWN') return 'COOLDOWN'
    if (raw === 'BUDGET') return 'BUDGET'
    return 'OK'
  }
  const nowMs = Date.now()
  const cdKey = \`\${staffId}:\${channel}\`
  const cdUntil = otpSendCooldowns.get(cdKey) ?? 0
  if (cdUntil > nowMs) return 'COOLDOWN'
  if (getLocalFailureCount(otpSendBudgets, staffId, nowMs) >= OTP_SEND_MAX_BUDGET) {
    return 'BUDGET'
  }
  otpSendCooldowns.set(cdKey, nowMs + OTP_SEND_COOLDOWN_SEC * 1000)
  bumpLocalFailureCount(otpSendBudgets, staffId, OTP_SEND_WINDOW_SEC, nowMs)
  return 'OK'
}

async function consumeMfaChallengeOnce(challengeId: string): Promise<'CONSUMED' | 'REPLAY'> {
  if (hasUpstashStaffStore()) {
    const consumedKey = \`bo:staff:mfa_consumed:\${challengeId}\`
    const res = await runUpstashEval([String(MFA_CHALLENGE_CONSUMED_TTL_SEC)], {
      script: STAFF_MFA_CONSUME_CHALLENGE_LUA,
      keys: [consumedKey],
    })
    if (!res.ok) {
      throw new Error(\`Unable to record consumed MFA challenge in Upstash Redis (\${res.error || 'unknown'}).\`)
    }
    return String(res.result ?? '') === 'CONSUMED' ? 'CONSUMED' : 'REPLAY'
  }
  const isStrictDurable = Boolean(
    process.env.NODE_ENV === 'production' || Boolean(process.env.BACKOFFICE_OWNER_PASSWORD_HASH?.trim())
  )
  assertStaffStoreExcludedFromDockerContext(WORKSPACE_ROOT, STAFF_STORE_PATH)
  mkdirSync(dirname(STAFF_STORE_PATH), { recursive: true })
  let didSetLocal = false
  let prevExp: number | undefined
  try {
    return withExclusiveFileLockSync(\`\${STAFF_STORE_PATH}.lock\`, (assertHeld) => {
      reconcilePendingBootstrapCommitSync({ assertStaffHeld: assertHeld })
      const prevStaffRaw = existsSync(STAFF_STORE_PATH) ? readFileSync(STAFF_STORE_PATH, 'utf8') : null
      if (prevStaffRaw !== null) {
        try {
          applySerializedStaffSnapshot(JSON.parse(prevStaffRaw))
        } catch (parseErr) {
          if (isStrictDurable) throw parseErr
        }
      }
      loadLocalMfaReplayStateFromDisk(isStrictDurable)
      const nowMs = Date.now()
      for (const [key, exp] of consumedMfaChallenges.entries()) {
        if (exp <= nowMs) consumedMfaChallenges.delete(key)
      }
      if (consumedMfaChallenges.has(challengeId)) return 'REPLAY' as const
      prevExp = consumedMfaChallenges.get(challengeId)
      consumedMfaChallenges.set(challengeId, nowMs + MFA_CHALLENGE_CONSUMED_TTL_SEC * 1000)
      didSetLocal = true
      const suffix = \`\${process.pid}.\${randomUUID().slice(0, 8)}\`
      const staffTmp = \`\${STAFF_STORE_PATH}.tmp.\${suffix}\`
      const mfaTmp = \`\${MFA_STATE_STORE_PATH}.tmp.\${suffix}\`
      let staffTmpReady = false
      let mfaTmpReady = false
      try {
        writeFileSync(staffTmp, serializeStaffState(), { mode: 0o600 })
        staffTmpReady = true
        writeFileSync(mfaTmp, serializeMfaReplayState(), { mode: 0o600 })
        mfaTmpReady = true
        assertHeld()
        renameSync(staffTmp, STAFF_STORE_PATH)
        staffTmpReady = false
        try {
          assertHeld()
          renameSync(mfaTmp, MFA_STATE_STORE_PATH)
          mfaTmpReady = false
        } catch (mfaErr) {
          try {
            assertHeld()
            if (prevStaffRaw === null) {
              if (existsSync(STAFF_STORE_PATH)) unlinkSync(STAFF_STORE_PATH)
            } else {
              writeFileAtomicSync(STAFF_STORE_PATH, prevStaffRaw)
            }
          } catch (rollbackErr) {
            throw new AggregateError(
              [mfaErr, rollbackErr],
              'Unable to roll back Backoffice staff store after MFA replay persistence failure.'
            )
          }
          throw mfaErr
        }
      } finally {
        if (staffTmpReady) {
          try { if (existsSync(staffTmp)) unlinkSync(staffTmp) } catch {}
        }
        if (mfaTmpReady) {
          try { if (existsSync(mfaTmp)) unlinkSync(mfaTmp) } catch {}
        }
      }
      staffStoreWritable = true
      return 'CONSUMED' as const
    })
  } catch (err) {
    if (err instanceof AggregateError || isPendingBootstrapMarkerError(err)) {
      if (didSetLocal) {
        if (prevExp === undefined) consumedMfaChallenges.delete(challengeId)
        else consumedMfaChallenges.set(challengeId, prevExp)
      }
      throw err
    }
    if (isStrictDurable) {
      if (didSetLocal) {
        if (prevExp === undefined) consumedMfaChallenges.delete(challengeId)
        else consumedMfaChallenges.set(challengeId, prevExp)
      }
      throw new Error('Unable to durably record consumed Backoffice MFA challenge.', { cause: err })
    }
    if (didSetLocal) return 'CONSUMED'
  }
  const nowMs = Date.now()
  for (const [key, exp] of consumedMfaChallenges.entries()) {
    if (exp <= nowMs) consumedMfaChallenges.delete(key)
  }
  if (consumedMfaChallenges.has(challengeId)) return 'REPLAY'
  consumedMfaChallenges.set(challengeId, nowMs + MFA_CHALLENGE_CONSUMED_TTL_SEC * 1000)
  return 'CONSUMED'
}

async function isMfaChallengeConsumed(challengeId: string): Promise<boolean> {
  if (hasUpstashStaffStore()) {
    const res = await runUpstashPipeline([['EXISTS', \`bo:staff:mfa_consumed:\${challengeId}\`]])
    if (!res.ok) {
      throw new Error('Unable to verify MFA challenge consumption state in Upstash Redis.')
    }
    return Number(res.results[0]?.result ?? 0) === 1
  }
  const isStrictDurable = Boolean(
    process.env.NODE_ENV === 'production' || Boolean(process.env.BACKOFFICE_OWNER_PASSWORD_HASH?.trim())
  )
  reconcilePendingBootstrapCommitSync()
  loadLocalMfaReplayStateFromDisk(isStrictDurable)
  const nowMs = Date.now()
  for (const [key, exp] of consumedMfaChallenges.entries()) {
    if (exp <= nowMs) consumedMfaChallenges.delete(key)
  }
  return consumedMfaChallenges.has(challengeId)
}

export async function isStaffMfaAccountLocked(staffId: string): Promise<boolean> {
  const status = await runMfaAttemptOp('check', staffId)
  return status === 'LOCKED'
}

export async function checkPendingMfaChallengeAvailable(
  staffId: string,
  challengeId: string
): Promise<'ok' | 'locked' | 'consumed'> {
  if (await isMfaChallengeConsumed(challengeId)) return 'consumed'
  const status = await runMfaAttemptOp('check', staffId, challengeId)
  return status === 'LOCKED' ? 'locked' : 'ok'
}

export async function invalidatePendingMfaChallenge(challengeId: string): Promise<void> {
  await consumeMfaChallengeOnce(challengeId)
}

export function setBackofficeMfaChallengeCookie(
  res: NextResponse,
  account: StaffAccountRecord,
  otpCode?: string,
  existingChallengeId?: string,
  otpChannel?: PhoneOtpChannel,
  existingIssuedAtMs?: number
): void {
  const credTag = computeStaffCredTag(account)
  const activePhone = account.phoneE164.trim()
  const otpField =
    otpCode && otpChannel && activePhone
      ? \`\${otpChannel}:\${computePhoneOtpChallengeTag(account.id, \`\${otpChannel}:\${activePhone}:\${otpCode}\`)}\`
      : ''
  const challengeId =
    existingChallengeId && /^[a-z0-9_-]{6,32}$/i.test(existingChallengeId)
      ? existingChallengeId
      : randomUUID().replace(/-/g, '').slice(0, 12)
  const nowMs = Date.now()
  const issuedAtMs =
    typeof existingIssuedAtMs === 'number' &&
    Number.isFinite(existingIssuedAtMs) &&
    existingIssuedAtMs > 0 &&
    existingIssuedAtMs <= nowMs
      ? existingIssuedAtMs
      : nowMs
  const expiresAtMs = issuedAtMs + MFA_RECOVERY_RECEIPT_TTL_SEC * 1000
  const maxAge = Math.max(1, Math.ceil((expiresAtMs - nowMs) / 1000))
  const payload = \`mfa|\${encodeURIComponent(account.id)}|\${credTag}|\${otpField}|\${challengeId}|\${issuedAtMs.toString(36)}\`
  const token = signHmacSessionToken(payload, resolveBackofficeSecret(), expiresAtMs)
  res.cookies.set(BACKOFFICE_MFA_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth',
    maxAge,
  })
}

export function clearBackofficeMfaChallengeCookie(res: NextResponse): void {
  res.cookies.set(BACKOFFICE_MFA_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth',
    maxAge: 0,
  })
}

function parsePendingMfaChallengePayload(
  rawCookie: string | undefined,
  options?: { maxAgeMs?: number }
): {
  staffId: string
  credTag: string
  otpChannel: PhoneOtpChannel | ''
  otpTag: string
  challengeId: string
  issuedAtMs?: number
} | null {
  if (!rawCookie) return null
  const payload = verifyHmacSessionToken(rawCookie, resolveBackofficeSecret())
  if (!payload || !payload.startsWith('mfa|')) return null
  const parts = payload.split('|')
  if (parts.length !== 5 && parts.length !== 6) return null
  const [, encStaffId = '', credTag = '', rawOtpField = '', challengeId = '', rawIssuedAt = ''] = parts
  if (!encStaffId || !/^[a-f0-9]{16}$/i.test(credTag) || !/^[a-z0-9_-]{6,32}$/i.test(challengeId)) {
    return null
  }
  let issuedAtMs: number | undefined
  if (parts.length === 6) {
    const parsedIssued = Number.parseInt(rawIssuedAt, 36)
    const maxAgeMs = options?.maxAgeMs ?? MFA_CHALLENGE_WINDOW_SEC * 1000
    if (!Number.isFinite(parsedIssued) || parsedIssued <= 0 || Date.now() - parsedIssued > maxAgeMs) {
      return null
    }
    issuedAtMs = parsedIssued
  }
  let otpChannel: PhoneOtpChannel | '' = ''
  let otpTag = ''
  if (rawOtpField) {
    const colonIdx = rawOtpField.indexOf(':')
    if (colonIdx <= 0) return null
    const ch = rawOtpField.slice(0, colonIdx)
    const tag = rawOtpField.slice(colonIdx + 1)
    if ((ch !== 'sms' && ch !== 'whatsapp' && ch !== 'telegram') || !/^[a-f0-9]{32}$/i.test(tag)) {
      return null
    }
    otpChannel = ch
    otpTag = tag
  }
  let staffId = ''
  try {
    staffId = decodeURIComponent(encStaffId)
  } catch {
    return null
  }
  if (!staffId) return null
  return { staffId, credTag, otpChannel, otpTag, challengeId, ...(issuedAtMs ? { issuedAtMs } : {}) }
}

export function resolvePendingMfaChallenge(
  rawCookie: string | undefined,
  options?: { maxAgeMs?: number }
): {
  staffId: string
  credTag: string
  otpChannel: PhoneOtpChannel | ''
  otpTag: string
  challengeId: string
  issuedAtMs?: number
} | null {
  const parsed = parsePendingMfaChallengePayload(rawCookie, options)
  if (!parsed || removedStaffIds.has(parsed.staffId)) return null
  const cutoff = revokedStaffBeforeMs.get(parsed.staffId)
  if (cutoff !== undefined && parsed.issuedAtMs !== undefined && parsed.issuedAtMs <= cutoff) {
    return null
  }
  const account = staffAccounts.find((s) => s.id === parsed.staffId)
  if (!account || computeStaffCredTag(account) !== parsed.credTag) return null
  return parsed
}

export function createBackofficePasswordResetToken(account: StaffAccountRecord): string {
  const credTag = computeStaffCredTag(account)
  const jti = randomUUID().replace(/-/g, '').slice(0, 12)
  const payload = \`pwreset|\${encodeURIComponent(account.id)}|\${credTag}|\${jti}\`
  return signHmacSessionToken(payload, resolveBackofficeSecret(), Date.now() + 15 * 60_000)
}

function parseBackofficePasswordResetToken(
  rawToken: unknown
): { staffId: string; credTag: string; jti: string } | null {
  const token = String(rawToken ?? '').trim()
  if (!token) return null
  const payload = verifyHmacSessionToken(token, resolveBackofficeSecret())
  if (!payload || !payload.startsWith('pwreset|')) return null
  const parts = payload.split('|')
  if (parts.length !== 4) return null
  const [, encStaffId = '', credTag = '', jti = ''] = parts
  if (!encStaffId || !/^[a-f0-9]{16}$/i.test(credTag) || !/^[a-z0-9_-]{6,32}$/i.test(jti)) {
    return null
  }
  let staffId = ''
  try {
    staffId = decodeURIComponent(encStaffId)
  } catch {
    return null
  }
  if (!staffId) return null
  return { staffId, credTag, jti }
}

async function isPasswordResetJtiUsed(jti: string): Promise<boolean> {
  if (hasUpstashStaffStore()) {
    const res = await runUpstashPipeline([['EXISTS', \`bo:staff:pw_reset_used:\${jti}\`]])
    if (!res.ok) {
      throw new Error('Unable to verify password reset token state in Upstash Redis.')
    }
    return Number(res.results[0]?.result ?? 0) === 1
  }
  const isStrictDurable = Boolean(
    process.env.NODE_ENV === 'production' || Boolean(process.env.BACKOFFICE_OWNER_PASSWORD_HASH?.trim())
  )
  reconcilePendingBootstrapCommitSync()
  loadLocalMfaReplayStateFromDisk(isStrictDurable)
  const nowMs = Date.now()
  for (const [k, exp] of usedPasswordResetJtis.entries()) {
    if (exp <= nowMs) usedPasswordResetJtis.delete(k)
  }
  return usedPasswordResetJtis.has(jti)
}

export async function verifyBackofficePasswordResetToken(
  rawToken: unknown
): Promise<{ account: StaffAccountRecord; jti: string } | null> {
  const parsed = parseBackofficePasswordResetToken(rawToken)
  if (!parsed) return null
  await ensureStaffStateHydrated()
  if (await isPasswordResetJtiUsed(parsed.jti)) return null
  const liveAccount = staffAccounts.find((s) => s.id === parsed.staffId)
  if (
    !liveAccount ||
    removedStaffIds.has(liveAccount.id) ||
    computeStaffCredTag(liveAccount) !== parsed.credTag
  ) {
    return null
  }
  return { account: liveAccount, jti: parsed.jti }
}

export async function markBackofficePasswordResetTokenUsed(jti: string): Promise<void> {
  if (hasUpstashStaffStore()) {
    const res = await runUpstashEval([String(PW_RESET_TOKEN_USED_TTL_SEC)], {
      script: STAFF_MFA_CONSUME_CHALLENGE_LUA,
      keys: [\`bo:staff:pw_reset_used:\${jti}\`],
    })
    if (!res.ok) {
      throw new Error(
        \`Unable to record spent password reset token in Upstash Redis (\${res.error || 'unknown'}).\`
      )
    }
    return
  }
  const isStrictDurable = Boolean(
    process.env.NODE_ENV === 'production' || Boolean(process.env.BACKOFFICE_OWNER_PASSWORD_HASH?.trim())
  )
  assertStaffStoreExcludedFromDockerContext(WORKSPACE_ROOT, STAFF_STORE_PATH)
  mkdirSync(dirname(STAFF_STORE_PATH), { recursive: true })
  let prevExp: number | undefined
  let didMutateJti = false
  try {
    withExclusiveFileLockSync(\`\${STAFF_STORE_PATH}.lock\`, (assertHeld) => {
      reconcilePendingBootstrapCommitSync({ assertStaffHeld: assertHeld })
      const prevStaffRaw = existsSync(STAFF_STORE_PATH) ? readFileSync(STAFF_STORE_PATH, 'utf8') : null
      if (prevStaffRaw !== null) {
        try {
          applySerializedStaffSnapshot(JSON.parse(prevStaffRaw))
        } catch (parseErr) {
          if (isStrictDurable) throw parseErr
        }
      }
      loadLocalMfaReplayStateFromDisk(isStrictDurable)
      prevExp = usedPasswordResetJtis.get(jti)
      usedPasswordResetJtis.set(jti, Date.now() + PW_RESET_TOKEN_USED_TTL_SEC * 1000)
      didMutateJti = true
      const suffix = \`\${process.pid}.\${randomUUID().slice(0, 8)}\`
      const staffTmp = \`\${STAFF_STORE_PATH}.tmp.\${suffix}\`
      const mfaTmp = \`\${MFA_STATE_STORE_PATH}.tmp.\${suffix}\`
      let staffTmpReady = false
      let mfaTmpReady = false
      try {
        writeFileSync(staffTmp, serializeStaffState(), { mode: 0o600 })
        staffTmpReady = true
        writeFileSync(mfaTmp, serializeMfaReplayState(), { mode: 0o600 })
        mfaTmpReady = true
        assertHeld()
        renameSync(staffTmp, STAFF_STORE_PATH)
        staffTmpReady = false
        try {
          assertHeld()
          renameSync(mfaTmp, MFA_STATE_STORE_PATH)
          mfaTmpReady = false
        } catch (mfaErr) {
          try {
            assertHeld()
            if (prevStaffRaw === null) {
              if (existsSync(STAFF_STORE_PATH)) unlinkSync(STAFF_STORE_PATH)
            } else {
              writeFileAtomicSync(STAFF_STORE_PATH, prevStaffRaw)
            }
          } catch (rollbackErr) {
            throw new AggregateError(
              [mfaErr, rollbackErr],
              'Unable to roll back Backoffice staff store after password reset token persistence failure.'
            )
          }
          throw mfaErr
        }
      } finally {
        if (staffTmpReady) {
          try { if (existsSync(staffTmp)) unlinkSync(staffTmp) } catch {}
        }
        if (mfaTmpReady) {
          try { if (existsSync(mfaTmp)) unlinkSync(mfaTmp) } catch {}
        }
      }
      staffStoreWritable = true
    })
  } catch (err) {
    if (err instanceof AggregateError || isPendingBootstrapMarkerError(err)) {
      if (didMutateJti) {
        if (prevExp === undefined) usedPasswordResetJtis.delete(jti)
        else usedPasswordResetJtis.set(jti, prevExp)
      }
      throw err
    }
    if (isStrictDurable) {
      if (didMutateJti) {
        if (prevExp === undefined) usedPasswordResetJtis.delete(jti)
        else usedPasswordResetJtis.set(jti, prevExp)
      }
      throw new Error('Unable to durably record spent Backoffice password reset token.', { cause: err })
    }
    if (!didMutateJti) {
      usedPasswordResetJtis.set(jti, Date.now() + PW_RESET_TOKEN_USED_TTL_SEC * 1000)
    }
  }
}

export async function resetStaffPasswordWithToken(
  rawToken: unknown,
  nextPassword: string
): Promise<'ok' | 'invalid' | 'not_found'> {
  const parsed = parseBackofficePasswordResetToken(rawToken)
  if (!parsed) return 'invalid'
  return runSerializedStaffMutation(async () => {
    await ensureStaffStateHydrated()
    if (!hasUpstashStaffStore()) {
      const nowMs = Date.now()
      for (const [k, exp] of usedPasswordResetJtis.entries()) {
        if (exp <= nowMs) usedPasswordResetJtis.delete(k)
      }
      if (usedPasswordResetJtis.has(parsed.jti)) return 'invalid'
    }
    const liveAccount = staffAccounts.find((s) => s.id === parsed.staffId)
    if (!liveAccount || removedStaffIds.has(liveAccount.id)) return 'not_found'
    if (computeStaffCredTag(liveAccount) !== parsed.credTag) return 'invalid'

    let prevHash = liveAccount.passwordHash
    let prevMustChange = liveAccount.mustChangePassword
    let prevCutoff = revokedStaffBeforeMs.get(liveAccount.id)
    let didMutateReset = false
    const nextHash = hashPasswordScrypt(nextPassword)
    const cutoffMs = Date.now()
    const revokedLocal: Array<[string, ActiveBackofficeSessionMeta]> = []
    for (const [sid, meta] of activeSessions.entries()) {
      if (meta.staffId === liveAccount.id) {
        revokedLocal.push([sid, meta])
      }
    }
    const nextRecord: StaffAccountRecord = {
      ...liveAccount,
      passwordHash: nextHash,
      mustChangePassword: false,
    }
    try {
      await commitDurableStaffMutation(
        [
          'reset_password',
          liveAccount.id,
          JSON.stringify(nextRecord),
          String(cutoffMs),
          liveAccount.passwordHash,
          liveAccount.role,
          JSON.stringify(liveAccount),
          String(PW_RESET_TOKEN_USED_TTL_SEC),
          ...revokedLocal.map(([sid]) => sid),
        ],
        () => {
          const liveIdx = staffAccounts.findIndex((s) => s.id === liveAccount.id)
          if (!hasUpstashStaffStore()) {
            const nowMs = Date.now()
            for (const [k, exp] of usedPasswordResetJtis.entries()) {
              if (exp <= nowMs) usedPasswordResetJtis.delete(k)
            }
            if (usedPasswordResetJtis.has(parsed.jti)) {
              throw new Error('ERR_RESET_TOKEN_USED')
            }
            const current = liveIdx >= 0 ? staffAccounts[liveIdx]! : null
            if (!current || removedStaffIds.has(current.id)) {
              throw new Error('Staff account not found.')
            }
            if (
              current.passwordHash !== liveAccount.passwordHash ||
              current.role !== liveAccount.role
            ) {
              throw new Error('ERR_RESET_TOKEN_STALE')
            }
            prevHash = current.passwordHash
            prevMustChange = current.mustChangePassword
            prevCutoff = revokedStaffBeforeMs.get(current.id)
            didMutateReset = true
          }
          if (liveIdx >= 0) {
            staffAccounts[liveIdx] = {
              ...staffAccounts[liveIdx]!,
              passwordHash: nextHash,
              mustChangePassword: false,
            }
          }
          revokedStaffBeforeMs.set(liveAccount.id, Math.max(revokedStaffBeforeMs.get(liveAccount.id) ?? 0, cutoffMs))
          for (const [sid] of revokedLocal) {
            activeSessions.delete(sid)
            revokedSessionIds.add(sid)
          }
          usedPasswordResetJtis.set(parsed.jti, cutoffMs + PW_RESET_TOKEN_USED_TTL_SEC * 1000)
        },
        { strict: true, extraKeys: [\`bo:staff:pw_reset_used:\${parsed.jti}\`] }
      )
      return 'ok'
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutateReset) {
        const live = staffAccounts.find((s) => s.id === liveAccount.id)
        if (live) {
          live.passwordHash = prevHash
          live.mustChangePassword = prevMustChange
        }
        if (prevCutoff === undefined) revokedStaffBeforeMs.delete(liveAccount.id)
        else revokedStaffBeforeMs.set(liveAccount.id, prevCutoff)
        for (const [sid, meta] of revokedLocal) {
          activeSessions.set(sid, meta)
          revokedSessionIds.delete(sid)
        }
        usedPasswordResetJtis.delete(parsed.jti)
      }
      if (
        err instanceof Error &&
        (err.message.includes('ERR_RESET_TOKEN_USED') || err.message.includes('ERR_RESET_TOKEN_STALE'))
      ) {
        return 'invalid'
      }
      if (err instanceof Error && err.message.includes('not found')) {
        return 'not_found'
      }
      throw err
    }
  })
}

export async function reserveBackofficePasswordResetSend(staffId: string): Promise<'OK' | 'COOLDOWN' | 'BUDGET'> {
  if (hasUpstashStaffStore()) {
    const cdKey = \`bo:staff:pwreset_cd:\${staffId}\`
    const budgetKey = \`bo:staff:pwreset_budget:\${staffId}\`
    const res = await runUpstashEval(
      [String(OTP_SEND_COOLDOWN_SEC), String(OTP_SEND_MAX_BUDGET), String(OTP_SEND_WINDOW_SEC)],
      { script: STAFF_OTP_SEND_LUA, keys: [cdKey, budgetKey] }
    )
    if (!res.ok) {
      throw new Error(
        \`Unable to verify Backoffice password-reset rate limit in Upstash Redis (\${res.error || 'unknown'}).\`
      )
    }
    const raw = String(res.result ?? 'OK')
    if (raw === 'COOLDOWN') return 'COOLDOWN'
    if (raw === 'BUDGET') return 'BUDGET'
    return 'OK'
  }
  const nowMs = Date.now()
  const cdUntil = passwordResetSendCooldowns.get(staffId) ?? 0
  if (cdUntil > nowMs) return 'COOLDOWN'
  if (getLocalFailureCount(passwordResetSendBudgets, staffId, nowMs) >= OTP_SEND_MAX_BUDGET) {
    return 'BUDGET'
  }
  passwordResetSendCooldowns.set(staffId, nowMs + OTP_SEND_COOLDOWN_SEC * 1000)
  bumpLocalFailureCount(passwordResetSendBudgets, staffId, OTP_SEND_WINDOW_SEC, nowMs)
  return 'OK'
}

export function normalizeBackofficePhoneE164(raw: unknown): string | null {
  const cleaned = String(raw ?? '').trim().replace(/[\\s()-]+/g, '')
  if (!/^\\+[1-9]\\d{7,14}$/.test(cleaned)) return null
  return cleaned
}

async function dispatchBackofficePhoneOtpMessage(
  accountId: string,
  phone: string,
  channel: PhoneOtpChannel,
  code: string
): Promise<{ ok: boolean; status: number; devPreview?: boolean; error?: string }> {
  const sendSlot = await reservePhoneOtpSendSlot(accountId, channel).catch(() => null)
  if (sendSlot === null) {
    return {
      ok: false,
      status: 503,
      error: 'Unable to verify OTP send rate limit. Try again shortly.',
    }
  }
  if (sendSlot !== 'OK') {
    return {
      ok: false,
      status: 429,
      error: 'Too many OTP requests. Please wait before requesting another verification code.',
    }
  }

  const msgBody = \`\${SITE_NAME} Backoffice verification code: \${code}. Expires in 5 minutes.\`

  if (channel === 'whatsapp') {
    const waToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || ''
    const waPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || ''
    if (waToken && waPhoneId) {
      try {
        const res = await fetch(
          \`https://graph.facebook.com/v22.0/\${encodeURIComponent(waPhoneId)}/messages\`,
          {
            method: 'POST',
            headers: {
              Authorization: \`Bearer \${waToken}\`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: phone.replace(/^\\+/, ''),
              type: 'text',
              text: { body: msgBody },
            }),
            redirect: 'error',
            signal: AbortSignal.timeout(8_000),
          }
        )
        if (!res.ok) {
          return { ok: false, status: 503, error: 'Failed to deliver WhatsApp OTP via Meta Cloud API.' }
        }
        return { ok: true, status: 200 }
      } catch {
        return { ok: false, status: 503, error: 'Unable to reach Meta WhatsApp Cloud API.' }
      }
    }
  }

  if (channel === 'sms' || channel === 'whatsapp') {
    const sid = process.env.TWILIO_ACCOUNT_SID?.trim() || ''
    const authToken = process.env.TWILIO_AUTH_TOKEN?.trim() || ''
    const rawFrom =
      channel === 'whatsapp'
        ? process.env.TWILIO_WHATSAPP_FROM?.trim() || ''
        : process.env.TWILIO_FROM_NUMBER?.trim() || process.env.TWILIO_SMS_FROM?.trim() || ''
    if (sid && /^AC[a-f0-9]{32}$/i.test(sid) && authToken && rawFrom) {
      const from =
        channel === 'whatsapp' && !rawFrom.startsWith('whatsapp:') ? \`whatsapp:\${rawFrom}\` : rawFrom
      const to = channel === 'whatsapp' && !phone.startsWith('whatsapp:') ? \`whatsapp:\${phone}\` : phone
      try {
        const res = await fetch(
          \`https://api.twilio.com/2010-04-01/Accounts/\${encodeURIComponent(sid)}/Messages.json\`,
          {
            method: 'POST',
            headers: {
              Authorization: \`Basic \${Buffer.from(\`\${sid}:\${authToken}\`).toString('base64')}\`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: new URLSearchParams({ From: from, To: to, Body: msgBody }).toString(),
            redirect: 'error',
            signal: AbortSignal.timeout(8_000),
          }
        )
        if (!res.ok) {
          return { ok: false, status: 503, error: 'Failed to deliver OTP via messaging gateway.' }
        }
        return { ok: true, status: 200 }
      } catch {
        return { ok: false, status: 503, error: 'Unable to reach OTP messaging gateway.' }
      }
    }
  }

  if (channel === 'telegram') {
    const tgGatewayToken = process.env.TELEGRAM_GATEWAY_TOKEN?.trim() || ''
    if (tgGatewayToken) {
      try {
        const res = await fetch('https://gatewayapi.telegram.org/sendVerificationMessage', {
          method: 'POST',
          headers: {
            Authorization: \`Bearer \${tgGatewayToken}\`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ phone_number: phone, code, ttl: 300 }),
          redirect: 'error',
          signal: AbortSignal.timeout(8_000),
        })
        const parsed = (await res.json().catch(() => null)) as { ok?: boolean } | null
        if (!res.ok || !parsed?.ok) {
          return { ok: false, status: 503, error: 'Failed to deliver Telegram OTP.' }
        }
        return { ok: true, status: 200 }
      } catch {
        return { ok: false, status: 503, error: 'Unable to reach Telegram Gateway API.' }
      }
    }
  }

  if (process.env.NODE_ENV === 'production') {
    return {
      ok: false,
      status: 503,
      error:
        'Phone OTP delivery gateway is not configured in production. Use your Authenticator App, Passkey, or a recovery code.',
    }
  }
  return { ok: true, status: 200, devPreview: true }
}

export async function deliverBackofficePhoneOtp(
  account: StaffAccountRecord,
  channel: PhoneOtpChannel,
  code: string
): Promise<{ ok: boolean; status: number; devPreview?: boolean; error?: string }> {
  const phone = account.phoneE164.trim()
  if (!phone || !account.verifiedPhoneChannels.includes(channel)) {
    return {
      ok: false,
      status: 400,
      error:
        'Selected phone MFA channel is not enrolled and verified for this staff account. Use your Authenticator App, Passkey, or a recovery code.',
    }
  }
  return dispatchBackofficePhoneOtpMessage(account.id, phone, channel, code)
}

export function setBackofficePhoneEnrollCookie(
  res: NextResponse,
  account: StaffAccountRecord,
  phoneE164: string,
  channel: PhoneOtpChannel,
  otpCode: string
): void {
  const credTag = computeStaffCredTag(account)
  const challengeId = randomUUID().replace(/-/g, '').slice(0, 12)
  const otpTag = computePhoneOtpChallengeTag(account.id, \`\${channel}:\${phoneE164}:\${otpCode.trim()}\`)
  const expectedTotpFlag = account.totpEnabled ? '1' : '0'
  const expectedPasskeyFlag = listPasskeyAllowCredentials(account.id).length > 0 ? '1' : '0'
  const expectedVerifiedPhone =
    account.verifiedPhoneChannels.length > 0 ? account.phoneE164.trim() : ''
  const expectedTotpFactorTag = computeStaffTotpFactorTag(account)
  const payload = \`enroll|\${encodeURIComponent(account.id)}|\${credTag}|\${channel}|\${encodeURIComponent(phoneE164)}|\${otpTag}|\${challengeId}|\${expectedTotpFlag}|\${expectedPasskeyFlag}|\${encodeURIComponent(expectedVerifiedPhone)}|\${expectedTotpFactorTag}\`
  const token = signHmacSessionToken(payload, resolveBackofficeSecret(), Date.now() + 5 * 60_000)
  res.cookies.set(BACKOFFICE_PHONE_ENROLL_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth',
    maxAge: 300,
  })
}

export function clearBackofficePhoneEnrollCookie(res: NextResponse): void {
  res.cookies.set(BACKOFFICE_PHONE_ENROLL_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth',
    maxAge: 0,
  })
}

function parsePendingPhoneEnrollPayload(rawCookie: string | undefined): {
  staffId: string
  credTag: string
  channel: PhoneOtpChannel
  phoneE164: string
  otpTag: string
  challengeId: string
  expectedTotpFlag: '0' | '1'
  expectedPasskeyFlag: '0' | '1'
  expectedVerifiedPhone: string
  expectedTotpFactorTag: string
} | null {
  if (!rawCookie) return null
  const payload = verifyHmacSessionToken(rawCookie, resolveBackofficeSecret())
  if (!payload || !payload.startsWith('enroll|')) return null
  const parts = payload.split('|')
  if (parts.length !== 11) return null
  const [
    ,
    encStaffId = '',
    credTag = '',
    rawChannel = '',
    encPhone = '',
    otpTag = '',
    challengeId = '',
    rawExpectedTotp = '',
    rawExpectedPasskey = '',
    encExpectedVerifiedPhone = '',
    expectedTotpFactorTag = '',
  ] = parts
  if (
    !encStaffId ||
    !/^[a-f0-9]{16}$/i.test(credTag) ||
    (rawChannel !== 'sms' && rawChannel !== 'whatsapp' && rawChannel !== 'telegram') ||
    !/^[a-f0-9]{32}$/i.test(otpTag) ||
    !/^[a-z0-9_-]{6,32}$/i.test(challengeId) ||
    (rawExpectedTotp !== '0' && rawExpectedTotp !== '1') ||
    (rawExpectedPasskey !== '0' && rawExpectedPasskey !== '1') ||
    (rawExpectedTotp === '0'
      ? expectedTotpFactorTag !== '0'
      : !/^[a-f0-9]{16}$/i.test(expectedTotpFactorTag))
  ) {
    return null
  }
  let staffId = ''
  let phoneE164 = ''
  let expectedVerifiedPhone = ''
  try {
    staffId = decodeURIComponent(encStaffId)
    phoneE164 = decodeURIComponent(encPhone)
    expectedVerifiedPhone = decodeURIComponent(encExpectedVerifiedPhone).trim()
  } catch {
    return null
  }
  const normalizedPhone = normalizeBackofficePhoneE164(phoneE164)
  if (!staffId || !normalizedPhone) return null
  if (expectedVerifiedPhone && !normalizeBackofficePhoneE164(expectedVerifiedPhone)) {
    return null
  }
  return {
    staffId,
    credTag,
    channel: rawChannel,
    phoneE164: normalizedPhone,
    otpTag,
    challengeId,
    expectedTotpFlag: rawExpectedTotp,
    expectedPasskeyFlag: rawExpectedPasskey,
    expectedVerifiedPhone,
    expectedTotpFactorTag,
  }
}

export async function authorizeStaffPhoneFactorMutation(params: {
  account: StaffAccountRecord
  totpCode?: string
  currentPassword?: string
  proposedPhoneE164?: string
}): Promise<
  | { ok: true; verifiedTotpEnabled: boolean; verifiedTotpSecretHex: string }
  | { ok: false; status: number; error: string }
> {
  if (params.account.mustChangePassword) {
    return {
      ok: false,
      status: 400,
      error: 'Complete Step 1 (set your permanent password) before configuring Backoffice phone MFA channels.',
    }
  }
  if (await isStaffMfaAccountLocked(params.account.id)) {
    return {
      ok: false,
      status: 429,
      error: 'Too many failed verification attempts. Phone MFA changes are temporarily locked for 15 minutes.',
    }
  }
  const hasPasskeys = listPasskeyAllowCredentials(params.account.id).length > 0
  const existingPhone = params.account.phoneE164.trim()
  const hasVerifiedPhone = Boolean(existingPhone) && params.account.verifiedPhoneChannels.length > 0
  const normalizedProposed = params.proposedPhoneE164
    ? normalizeBackofficePhoneE164(params.proposedPhoneE164)
    : null
  const isReplacingVerifiedPhone = Boolean(
    hasVerifiedPhone && normalizedProposed && normalizedProposed !== existingPhone
  )

  if (params.account.totpEnabled) {
    const cleanTotp = String(params.totpCode ?? '').trim()
    if (!/^\\d{6}$/.test(cleanTotp)) {
      return {
        ok: false,
        status: 401,
        error: 'Enter your current 6-digit Authenticator code to authorize phone MFA changes.',
      }
    }
    return runSerializedStaffMutation(async () => {
      await ensureStaffStateHydrated()
      const liveAccount = staffAccounts.find((s) => s.id === params.account.id)
      const effectiveAccount = liveAccount ?? params.account
      const stepupChallengeId = \`phone_stepup_\${randomUUID().slice(0, 8)}\`
      const resv = await runMfaAttemptOp('reserve', effectiveAccount.id, stepupChallengeId)
      if (resv === 'LOCKED') {
        return {
          ok: false as const,
          status: 429,
          error: 'Too many failed verification attempts. Temporarily locked for 15 minutes.',
        }
      }
      const secret = deriveStaffTotpBase32Secret(effectiveAccount.totpSecretHex)
      const totpCheck = secret
        ? verifyTotpCode({
            secret,
            code: cleanTotp,
            lastUsedStep: effectiveAccount.totpLastUsedStep ?? null,
          })
        : { valid: false, matchedStep: null }
      if (!totpCheck.valid) {
        return resv === 'RESERVED_LAST'
          ? {
              ok: false as const,
              status: 429,
              error: 'Too many failed verification attempts. Temporarily locked for 15 minutes.',
            }
          : {
              ok: false as const,
              status: 401,
              error: 'Invalid 6-digit Authenticator code.',
            }
      }
      const matchedStep =
        typeof totpCheck.matchedStep === 'number' && Number.isInteger(totpCheck.matchedStep)
          ? totpCheck.matchedStep
          : null
      if (liveAccount && !removedStaffIds.has(liveAccount.id)) {
        const verifiedSecretHex = liveAccount.totpSecretHex.trim()
        let prevConsumedExp = consumedMfaChallenges.get(stepupChallengeId)
        let prevLastStep = liveAccount.totpLastUsedStep ?? null
        let didMutateStepUp = false
        try {
          await commitDurableStaffMutation(
            [
              'consume_totp_challenge',
              liveAccount.id,
              JSON.stringify(liveAccount),
              '',
              liveAccount.passwordHash,
              liveAccount.role,
              '0',
              String(MFA_CHALLENGE_CONSUMED_TTL_SEC),
              liveAccount.totpEnabled ? '1' : '0',
              verifiedSecretHex,
              '0',
              matchedStep !== null ? String(matchedStep) : '',
            ],
            () => {
              const current = staffAccounts.find((s) => s.id === liveAccount.id)
              if (!current || removedStaffIds.has(current.id)) {
                throw new Error('ERR_MFA_AUTH_STALE')
              }
              if (!hasUpstashStaffStore()) {
                if (
                  current.passwordHash !== liveAccount.passwordHash ||
                  current.role !== liveAccount.role ||
                  current.totpSecretHex.trim() !== verifiedSecretHex
                ) {
                  throw new Error('ERR_MFA_AUTH_STALE')
                }
                if (
                  matchedStep !== null &&
                  typeof current.totpLastUsedStep === 'number' &&
                  matchedStep <= current.totpLastUsedStep
                ) {
                  throw new Error('ERR_TOTP_STEP_REPLAY')
                }
                const nowMs = Date.now()
                for (const [k, exp] of consumedMfaChallenges.entries()) {
                  if (exp <= nowMs) consumedMfaChallenges.delete(k)
                }
                if (consumedMfaChallenges.has(stepupChallengeId)) {
                  throw new Error('ERR_CHALLENGE_REPLAY')
                }
                prevConsumedExp = consumedMfaChallenges.get(stepupChallengeId)
                consumedMfaChallenges.set(
                  stepupChallengeId,
                  nowMs + MFA_CHALLENGE_CONSUMED_TTL_SEC * 1000
                )
              }
              prevLastStep = current.totpLastUsedStep ?? null
              if (matchedStep !== null) {
                current.totpLastUsedStep = matchedStep
              }
              didMutateStepUp = true
            },
            {
              strict: true,
              extraKeys: [
                \`bo:staff:mfa_consumed:\${stepupChallengeId}\`,
                \`bo:staff:mfa_acct_fails:\${liveAccount.id}\`,
                \`bo:staff:mfa_chal_fails:\${stepupChallengeId}\`,
              ],
            }
          )
          if (!hasUpstashStaffStore()) {
            const nowMs = Date.now()
            decrementLocalFailureCount(mfaAccountFailures, liveAccount.id, nowMs)
            decrementLocalFailureCount(mfaChallengeFailures, stepupChallengeId, nowMs)
          }
        } catch (err) {
          if (!hasUpstashStaffStore() && didMutateStepUp) {
            if (prevConsumedExp === undefined) consumedMfaChallenges.delete(stepupChallengeId)
            else consumedMfaChallenges.set(stepupChallengeId, prevConsumedExp)
            const cur = staffAccounts.find((s) => s.id === liveAccount.id)
            if (cur) cur.totpLastUsedStep = prevLastStep
          }
          if (
            err instanceof Error &&
            (err.message.includes('ERR_TOTP_STEP_REPLAY') ||
              err.message.includes('ERR_CHALLENGE_REPLAY') ||
              err.message.includes('ERR_MFA_AUTH_STALE'))
          ) {
            return resv === 'RESERVED_LAST'
              ? {
                  ok: false as const,
                  status: 429,
                  error: 'Too many failed verification attempts. Temporarily locked for 15 minutes.',
                }
              : {
                  ok: false as const,
                  status: 401,
                  error: 'Invalid 6-digit Authenticator code.',
                }
          }
          throw err
        }
      } else {
        if (matchedStep !== null) {
          params.account.totpLastUsedStep = matchedStep
        }
        await runMfaAttemptOp('release', effectiveAccount.id, stepupChallengeId).catch(
          () => undefined
        )
      }
      return {
        ok: true as const,
        verifiedTotpEnabled: true,
        verifiedTotpSecretHex: effectiveAccount.totpSecretHex.trim(),
      }
    })
  }

  if (hasPasskeys || isReplacingVerifiedPhone || (!params.proposedPhoneE164 && hasVerifiedPhone)) {
    return {
      ok: false,
      status: 403,
      error:
        'Enable your 2FA Authenticator (Step 3) and provide a 6-digit Authenticator code before replacing an enrolled Backoffice sign-in factor.',
    }
  }

  const rawPassword = String(params.currentPassword ?? '')
  if (!rawPassword) {
    return {
      ok: false,
      status: 401,
      error: 'Enter your current Backoffice password to authorize phone MFA changes.',
    }
  }
  const pwChallengeId = \`phone_pw_\${randomUUID().slice(0, 8)}\`
  const resv = await runMfaAttemptOp(
    'reserve',
    params.account.id,
    pwChallengeId
  )
  if (resv === 'LOCKED') {
    return {
      ok: false,
      status: 429,
      error: 'Too many failed verification attempts. Temporarily locked for 15 minutes.',
    }
  }
  if (!verifyStaffPassword(rawPassword, params.account)) {
    return resv === 'RESERVED_LAST'
      ? {
          ok: false,
          status: 429,
          error: 'Too many failed verification attempts. Temporarily locked for 15 minutes.',
        }
      : {
          ok: false,
          status: 401,
          error: 'Invalid current Backoffice password.',
        }
  }
  await runMfaAttemptOp('release', params.account.id, pwChallengeId).catch(() => undefined)
  return { ok: true, verifiedTotpEnabled: false, verifiedTotpSecretHex: '' }
}

export async function sendBackofficePhoneEnrollmentOtp(
  account: StaffAccountRecord,
  rawPhone: string,
  channel: PhoneOtpChannel
): Promise<
  | { ok: true; phoneE164: string; code: string; devPreview?: boolean }
  | { ok: false; status: number; error: string }
> {
  const normalizedPhone = normalizeBackofficePhoneE164(rawPhone)
  if (!normalizedPhone) {
    return {
      ok: false,
      status: 400,
      error: 'Enter a valid E.164 phone number (for example +6281234567890) before verifying.',
    }
  }
  if (await isStaffMfaAccountLocked(account.id)) {
    return {
      ok: false,
      status: 429,
      error: 'Too many failed verification attempts. Phone enrollment is temporarily locked for 15 minutes.',
    }
  }
  const code = generateNumericOtpCode()
  const delivery = await dispatchBackofficePhoneOtpMessage(account.id, normalizedPhone, channel, code)
  if (!delivery.ok) {
    return {
      ok: false,
      status: delivery.status,
      error: delivery.error || 'Unable to deliver phone verification OTP.',
    }
  }
  return {
    ok: true,
    phoneE164: normalizedPhone,
    code,
    ...(delivery.devPreview ? { devPreview: true } : {}),
  }
}

export async function confirmBackofficePhoneEnrollment(
  rawEnrollCookie: string | undefined,
  viewerStaffId: string,
  code: string,
  authGuard?: StaffAuthGuard
): Promise<
  | { status: 'ok'; phoneE164: string; verifiedPhoneChannels: PhoneOtpChannel[] }
  | { status: 'invalid' }
  | { status: 'auth_stale' }
  | { status: 'locked' }
> {
  const cleanCode = code.trim()
  const parsed = parsePendingPhoneEnrollPayload(rawEnrollCookie)
  if (!cleanCode || !parsed || parsed.staffId !== viewerStaffId) {
    return { status: 'invalid' }
  }
  return runSerializedStaffMutation(async () => {
    await ensureStaffStateHydrated()
    const liveAccount = staffAccounts.find((s) => s.id === parsed.staffId)
    if (
      !liveAccount ||
      removedStaffIds.has(liveAccount.id) ||
      computeStaffCredTag(liveAccount) !== parsed.credTag
    ) {
      return { status: 'invalid' }
    }
    try {
      assertLocalAuthGuardValid(liveAccount, authGuard)
    } catch {
      return { status: 'auth_stale' }
    }
    const liveTotpFlagInit = liveAccount.totpEnabled ? '1' : '0'
    const livePasskeyFlagInit = listPasskeyAllowCredentials(liveAccount.id).length > 0 ? '1' : '0'
    const liveVerifiedPhoneInit =
      liveAccount.verifiedPhoneChannels.length > 0 ? liveAccount.phoneE164.trim() : ''
    const liveTotpFactorTagInit = computeStaffTotpFactorTag(liveAccount)
    if (
      liveTotpFlagInit !== parsed.expectedTotpFlag ||
      livePasskeyFlagInit !== parsed.expectedPasskeyFlag ||
      liveVerifiedPhoneInit !== parsed.expectedVerifiedPhone ||
      liveTotpFactorTagInit !== parsed.expectedTotpFactorTag
    ) {
      return { status: 'auth_stale' }
    }
    const verifiedTotpSecretForEnroll =
      parsed.expectedTotpFlag === '1' ? liveAccount.totpSecretHex.trim() : ''
    const reservation = await runMfaAttemptOp('reserve', liveAccount.id, parsed.challengeId)
    if (reservation === 'LOCKED') {
      return { status: 'locked' }
    }
    const expectedBuf = Buffer.from(parsed.otpTag, 'hex')
    const actualBuf = Buffer.from(
      computePhoneOtpChallengeTag(liveAccount.id, \`\${parsed.channel}:\${parsed.phoneE164}:\${cleanCode}\`),
      'hex'
    )
    if (expectedBuf.length !== actualBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
      return reservation === 'RESERVED_LAST' ? { status: 'locked' } : { status: 'invalid' }
    }
    if (!hasUpstashStaffStore() && (await isMfaChallengeConsumed(parsed.challengeId))) {
      return reservation === 'RESERVED_LAST' ? { status: 'locked' } : { status: 'invalid' }
    }

    let prevPhone = liveAccount.phoneE164
    let prevChannels = liveAccount.verifiedPhoneChannels
    let prevConsumedExp = consumedMfaChallenges.get(parsed.challengeId)
    let didMutateLocal = false
    let finalPhone = parsed.phoneE164
    let finalChannels: PhoneOtpChannel[] =
      liveAccount.phoneE164.trim() === parsed.phoneE164
        ? Array.from(new Set([...liveAccount.verifiedPhoneChannels, parsed.channel]))
        : [parsed.channel]
    try {
      await commitDurableStaffMutation(
        [
          'enroll_phone_channel',
          liveAccount.id,
          JSON.stringify(liveAccount),
          '',
          parsed.phoneE164,
          parsed.channel,
          authGuard?.expectedPasswordHash ?? liveAccount.passwordHash,
          authGuard?.expectedRole ?? liveAccount.role,
          String(MFA_CHALLENGE_CONSUMED_TTL_SEC),
          authGuard?.authorizingSid ?? '',
          String(authGuard?.authorizingIssuedAtMs ?? 0),
          parsed.expectedTotpFlag,
          parsed.expectedPasskeyFlag,
          parsed.expectedVerifiedPhone,
          verifiedTotpSecretForEnroll,
        ],
        () => {
          const liveIdx = staffAccounts.findIndex((s) => s.id === liveAccount.id)
          if (liveIdx < 0) {
            if (!hasUpstashStaffStore()) throw new Error('ERR_ENROLL_AUTH_STALE')
            return
          }
          const current = staffAccounts[liveIdx]!
          if (!hasUpstashStaffStore()) {
            const expectedHash = authGuard?.expectedPasswordHash ?? liveAccount.passwordHash
            const expectedRole = authGuard?.expectedRole ?? liveAccount.role
            const cutoff = revokedStaffBeforeMs.get(current.id) ?? 0
            const currentTotpFlag = current.totpEnabled ? '1' : '0'
            const currentPasskeyFlag = listPasskeyAllowCredentials(current.id).length > 0 ? '1' : '0'
            const currentVerifiedPhone =
              current.verifiedPhoneChannels.length > 0 ? current.phoneE164.trim() : ''
            const currentTotpFactorTag = computeStaffTotpFactorTag(current)
            if (
              removedStaffIds.has(current.id) ||
              current.passwordHash !== expectedHash ||
              current.role !== expectedRole ||
              currentTotpFlag !== parsed.expectedTotpFlag ||
              currentPasskeyFlag !== parsed.expectedPasskeyFlag ||
              currentVerifiedPhone !== parsed.expectedVerifiedPhone ||
              currentTotpFactorTag !== parsed.expectedTotpFactorTag ||
              (authGuard?.authorizingSid && revokedSessionIds.has(authGuard.authorizingSid)) ||
              ((authGuard?.authorizingIssuedAtMs ?? 0) > 0 &&
                (authGuard?.authorizingIssuedAtMs ?? 0) <= cutoff)
            ) {
              throw new Error('ERR_ENROLL_AUTH_STALE')
            }
            const nowMs = Date.now()
            for (const [k, exp] of consumedMfaChallenges.entries()) {
              if (exp <= nowMs) consumedMfaChallenges.delete(k)
            }
            if (consumedMfaChallenges.has(parsed.challengeId)) {
              throw new Error('ERR_CHALLENGE_REPLAY')
            }
            prevPhone = current.phoneE164
            prevChannels = [...current.verifiedPhoneChannels]
            prevConsumedExp = consumedMfaChallenges.get(parsed.challengeId)
            finalPhone = parsed.phoneE164
            finalChannels =
              current.phoneE164.trim() === parsed.phoneE164
                ? Array.from(new Set([...current.verifiedPhoneChannels, parsed.channel]))
                : [parsed.channel]
            consumedMfaChallenges.set(
              parsed.challengeId,
              nowMs + MFA_CHALLENGE_CONSUMED_TTL_SEC * 1000
            )
            didMutateLocal = true
          }
          staffAccounts[liveIdx] = {
            ...current,
            phoneE164: finalPhone,
            verifiedPhoneChannels: finalChannels,
          }
        },
        {
          strict: true,
          reloadWebauthnUnderLock: true,
          extraKeys: [
            \`bo:staff:mfa_consumed:\${parsed.challengeId}\`,
            \`bo:staff:mfa_acct_fails:\${liveAccount.id}\`,
            \`bo:staff:mfa_chal_fails:\${parsed.challengeId}\`,
            'bo:staff:webauthn_passkeys',
          ],
          onRedisResult: (raw) => {
            if (typeof raw !== 'string') return
            try {
              const updated = normalizeStaffRecord(JSON.parse(raw) as Partial<StaffAccountRecord>)
              finalPhone = updated.phoneE164
              finalChannels = updated.verifiedPhoneChannels
            } catch {
              // Keep computed fallback
            }
          },
        }
      )
      if (!hasUpstashStaffStore()) {
        const nowMs = Date.now()
        decrementLocalFailureCount(mfaAccountFailures, liveAccount.id, nowMs)
        decrementLocalFailureCount(mfaChallengeFailures, parsed.challengeId, nowMs)
      }
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutateLocal) {
        const live = staffAccounts.find((s) => s.id === liveAccount.id)
        if (live) {
          live.phoneE164 = prevPhone
          live.verifiedPhoneChannels = prevChannels
        }
        if (prevConsumedExp === undefined) consumedMfaChallenges.delete(parsed.challengeId)
        else consumedMfaChallenges.set(parsed.challengeId, prevConsumedExp)
      }
      if (err instanceof Error && err.message.includes('ERR_ENROLL_AUTH_STALE')) {
        await runMfaAttemptOp('release', liveAccount.id, parsed.challengeId).catch(() => undefined)
        return { status: 'auth_stale' }
      }
      if (err instanceof Error && err.message.includes('ERR_CHALLENGE_REPLAY')) {
        return reservation === 'RESERVED_LAST' ? { status: 'locked' } : { status: 'invalid' }
      }
      throw err
    }
    return { status: 'ok', phoneE164: finalPhone, verifiedPhoneChannels: finalChannels }
  })
}

export async function removeBackofficePhoneChannel(
  channel: PhoneOtpChannel,
  account?: StaffAccountRecord,
  authGuard?: StaffAuthGuard
): Promise<{ phoneE164: string; verifiedPhoneChannels: PhoneOtpChannel[] } | null> {
  const requestedId = (account ?? staffAccounts[0])?.id
  if (!requestedId) return null
  return runSerializedStaffMutation(async () => {
    await ensureStaffStateHydrated()
    const liveAccount = staffAccounts.find((s) => s.id === requestedId)
    if (!liveAccount || removedStaffIds.has(liveAccount.id)) return null
    assertLocalAuthGuardValid(liveAccount, authGuard)
    const expectedPhone = liveAccount.phoneE164.trim()
    let prevChannels = liveAccount.verifiedPhoneChannels
    let didMutateChannel = false
    let finalPhone = liveAccount.phoneE164
    let finalChannels = liveAccount.verifiedPhoneChannels.filter((c) => c !== channel)
    try {
      await commitDurableStaffMutation(
        [
          'remove_phone_channel',
          liveAccount.id,
          JSON.stringify(liveAccount),
          '',
          channel,
          expectedPhone,
          authGuard?.expectedPasswordHash ?? '',
          authGuard?.expectedRole ?? '',
          authGuard?.authorizingSid ?? '',
          String(authGuard?.authorizingIssuedAtMs ?? 0),
          authGuard?.expectedTotpEnabled === undefined
            ? ''
            : authGuard.expectedTotpEnabled
              ? '1'
              : '0',
          authGuard?.expectedTotpSecretHex ?? '',
          authGuard?.requireRetainedStrongFactor ? '1' : '',
        ],
        () => {
          const liveIdx = staffAccounts.findIndex((s) => s.id === liveAccount.id)
          if (liveIdx < 0 || removedStaffIds.has(liveAccount.id)) {
            throw new Error('Staff account not found.')
          }
          const current = staffAccounts[liveIdx]!
          if (!hasUpstashStaffStore()) {
            assertLocalAuthGuardValid(current, authGuard)
            const nextChans =
              !expectedPhone || current.phoneE164.trim() === expectedPhone
                ? current.verifiedPhoneChannels.filter((c) => c !== channel)
                : [...current.verifiedPhoneChannels]
            if (authGuard?.requireRetainedStrongFactor) {
              const retainsPhone = Boolean(current.phoneE164.trim()) && nextChans.length > 0
              const retainsTotp = current.totpEnabled
              const retainsPasskey = listVerifiedStaffWebAuthnPasskeys(current).length > 0
              if (!retainsPhone && !retainsTotp && !retainsPasskey) {
                throw new Error('ERR_COARSE_VPN_FACTOR_REQUIRED')
              }
            }
            prevChannels = [...current.verifiedPhoneChannels]
            finalPhone = current.phoneE164
            finalChannels = nextChans
            didMutateChannel = true
          }
          staffAccounts[liveIdx] = {
            ...current,
            phoneE164: finalPhone,
            verifiedPhoneChannels: finalChannels,
          }
        },
        {
          strict: true,
          ...(authGuard?.requireRetainedStrongFactor
            ? { extraKeys: ['bo:staff:webauthn_passkeys'], reloadWebauthnUnderLock: true }
            : {}),
          onRedisResult: (raw) => {
            if (typeof raw !== 'string') return
            try {
              const updated = normalizeStaffRecord(JSON.parse(raw) as Partial<StaffAccountRecord>)
              finalPhone = updated.phoneE164
              finalChannels = updated.verifiedPhoneChannels
            } catch {
              // Keep computed fallback
            }
          },
        }
      )
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutateChannel) {
        const live = staffAccounts.find((s) => s.id === liveAccount.id)
        if (live) live.verifiedPhoneChannels = prevChannels
      }
      throw err
    }
    return { phoneE164: finalPhone, verifiedPhoneChannels: finalChannels }
  })
}

function isRecordedStaffSessionStillValid(sid: string, liveAccount: StaffAccountRecord): boolean {
  const parsed = parseStatelessStaffSessionId(sid)
  if (!parsed || parsed.staffId !== liveAccount.id) return false
  if (!parsed.credTag || parsed.credTag !== computeStaffCredTag(liveAccount)) return false
  if (revokedSessionIds.has(sid)) return false
  const revokedAt = revokedStaffBeforeMs.get(liveAccount.id)
  if (revokedAt !== undefined && parsed.issuedAtMs <= revokedAt) return false
  if (parsed.issuedAtMs + 7 * 86_400_000 <= Date.now()) return false
  return true
}

async function lookupRecordedRecoveryReceipt(
  challengeId: string,
  liveAccount: StaffAccountRecord,
  candidateHash: string
): Promise<{ found: false; mismatch?: boolean } | { found: true; sid: string | null }> {
  if (hasUpstashStaffStore()) {
    const res = await runUpstashEval(
      [liveAccount.id, candidateHash, String(MFA_CHALLENGE_CONSUMED_TTL_SEC)],
      {
        script: STAFF_CHECK_RECOVERY_RECEIPT_LUA,
        keys: [
          \`bo:staff:mfa_rc_chal:\${challengeId}\`,
          'bo:staff:revoked_sids',
          \`bo:staff:mfa_consumed:\${challengeId}\`,
        ],
      }
    )
    if (!res.ok) {
      throw new Error(
        \`Unable to check Backoffice recovery receipt in Upstash Redis (\${res.error || 'unknown'}).\`
      )
    }
    const raw = String(res.result ?? '').trim()
    if (!raw) return { found: false }
    if (raw === 'MISMATCH') return { found: false, mismatch: true }
    if (raw === 'REVOKED' || !isRecordedStaffSessionStillValid(raw, liveAccount)) {
      return { found: true, sid: null }
    }
    return { found: true, sid: raw }
  }
  const nowMs = Date.now()
  for (const [k, rec] of consumedRecoveryReceipts.entries()) {
    if (rec.expiresAtMs <= nowMs) consumedRecoveryReceipts.delete(k)
  }
  const candBuf = Buffer.from(candidateHash, 'utf8')
  const existingReceipt = consumedRecoveryReceipts.get(challengeId)
  if (existingReceipt) {
    if (existingReceipt.staffId !== liveAccount.id) {
      return { found: false, mismatch: true }
    }
    const storedBuf = Buffer.from(existingReceipt.codeHash, 'utf8')
    if (storedBuf.length !== candBuf.length || !timingSafeEqual(storedBuf, candBuf)) {
      return { found: false, mismatch: true }
    }
    if (!isRecordedStaffSessionStillValid(existingReceipt.sid, liveAccount)) {
      return { found: true, sid: null }
    }
    const hasUnspentCodeInStaff = liveAccount.recoveryCodeHashes.some((h) => {
      const hBuf = Buffer.from(h, 'utf8')
      return hBuf.length === candBuf.length && timingSafeEqual(hBuf, candBuf)
    })
    if (hasUnspentCodeInStaff) {
      let prevReconcileHashes: string[] = []
      let prevConsumedExp: number | undefined
      let didReconcileMutate = false
      try {
        await commitDurableStaffMutation(
          [],
          () => {
            const liveIdx = staffAccounts.findIndex((s) => s.id === liveAccount.id)
            const current = liveIdx >= 0 ? staffAccounts[liveIdx] : undefined
            if (
              !current ||
              removedStaffIds.has(current.id) ||
              !isRecordedStaffSessionStillValid(existingReceipt.sid, current)
            ) {
              throw new Error('ERR_MFA_AUTH_STALE')
            }
            prevReconcileHashes = [...current.recoveryCodeHashes]
            prevConsumedExp = consumedMfaChallenges.get(challengeId)
            const filteredHashes = current.recoveryCodeHashes.filter((h) => {
              const hBuf = Buffer.from(h, 'utf8')
              return !(hBuf.length === candBuf.length && timingSafeEqual(hBuf, candBuf))
            })
            staffAccounts[liveIdx] = {
              ...current,
              recoveryCodeHashes: filteredHashes,
            }
            consumedRecoveryReceipts.set(challengeId, existingReceipt)
            consumedMfaChallenges.set(
              challengeId,
              Math.max(
                consumedMfaChallenges.get(challengeId) ?? 0,
                Date.now() + MFA_CHALLENGE_CONSUMED_TTL_SEC * 1000
              )
            )
            didReconcileMutate = true
          },
          { strict: true }
        )
      } catch (reconcileErr) {
        if (didReconcileMutate) {
          const live = staffAccounts.find((s) => s.id === liveAccount.id)
          if (live) live.recoveryCodeHashes = prevReconcileHashes
          if (prevConsumedExp === undefined) consumedMfaChallenges.delete(challengeId)
          else consumedMfaChallenges.set(challengeId, prevConsumedExp)
        }
        if (reconcileErr instanceof Error && reconcileErr.message.includes('ERR_MFA_AUTH_STALE')) {
          return { found: true, sid: null }
        }
        throw reconcileErr
      }
    } else {
      consumedMfaChallenges.set(challengeId, nowMs + MFA_CHALLENGE_CONSUMED_TTL_SEC * 1000)
    }
    return { found: true, sid: existingReceipt.sid }
  }
  return { found: false }
}

export async function verifyAndCompleteStaffMfaChallenge(
  rawCookie: string | undefined,
  code: string
): Promise<
  { status: 'ok'; staffId: string; sessionId?: string } | { status: 'invalid' } | { status: 'locked' }
> {
  const cleanCode = code.trim()
  if (
    !cleanCode ||
    !parsePendingMfaChallengePayload(rawCookie, { maxAgeMs: MFA_RECOVERY_RECEIPT_TTL_SEC * 1000 })
  ) {
    return { status: 'invalid' }
  }
  return runSerializedStaffMutation(async () => {
    await ensureStaffStateHydrated()
    const receiptPending = resolvePendingMfaChallenge(rawCookie, {
      maxAgeMs: MFA_RECOVERY_RECEIPT_TTL_SEC * 1000,
    })
    if (!receiptPending) return { status: 'invalid' }
    const liveAccount = staffAccounts.find((s) => s.id === receiptPending.staffId)
    if (!liveAccount || removedStaffIds.has(liveAccount.id)) return { status: 'invalid' }

    const candidateHash = hashRecoveryCode(cleanCode, resolveBackofficeSecret())
    const existingReceipt = await lookupRecordedRecoveryReceipt(
      receiptPending.challengeId,
      liveAccount,
      candidateHash
    )
    if (existingReceipt.found) {
      if (!existingReceipt.sid) {
        return { status: 'invalid' }
      }
      registerAllocatedStaffSession(existingReceipt.sid, liveAccount.id)
      return { status: 'ok', staffId: liveAccount.id, sessionId: existingReceipt.sid }
    }

    if ((await runMfaAttemptOp('check', liveAccount.id, receiptPending.challengeId)) === 'LOCKED') {
      return { status: 'locked' }
    }

    // Strict 5-minute active MFA window for all fresh factor verifications
    const pending = resolvePendingMfaChallenge(rawCookie)
    if (!pending) {
      if (existingReceipt.mismatch) {
        const probeResv = await runMfaAttemptOp('reserve', liveAccount.id, receiptPending.challengeId)
        return probeResv === 'LOCKED' || probeResv === 'RESERVED_LAST'
          ? { status: 'locked' }
          : { status: 'invalid' }
      }
      return { status: 'invalid' }
    }

    const derivedTotpSecret = liveAccount.totpEnabled
      ? deriveStaffTotpBase32Secret(liveAccount.totpSecretHex)
      : ''
    const activePhoneForCheck = liveAccount.phoneE164.trim()
    const hasActivePhoneOtpChallenge = Boolean(
      pending.otpChannel &&
        pending.otpTag &&
        /^[a-f0-9]{32}$/i.test(pending.otpTag) &&
        activePhoneForCheck &&
        liveAccount.verifiedPhoneChannels.includes(pending.otpChannel)
    )
    if (
      liveAccount.totpEnabled &&
      !derivedTotpSecret &&
      !hasActivePhoneOtpChallenge &&
      liveAccount.recoveryCodeHashes.length === 0
    ) {
      throw new Error('ERR_TOTP_SECRET_INVALID')
    }

    const reservation = await runMfaAttemptOp('reserve', liveAccount.id, pending.challengeId)
    if (reservation === 'LOCKED') {
      return { status: 'locked' }
    }

    const chalIssuedAtMs = pending.issuedAtMs ?? receiptPending.issuedAtMs ?? 0
    const preCommitCutoffMs = revokedStaffBeforeMs.get(liveAccount.id) ?? 0
    if (chalIssuedAtMs > 0 && chalIssuedAtMs <= preCommitCutoffMs) {
      return reservation === 'RESERVED_LAST' ? { status: 'locked' } : { status: 'invalid' }
    }
    const verifiedIssuedAtMs = Math.max(Date.now(), preCommitCutoffMs + 1)
    const verifiedCredTag = computeStaffCredTag(liveAccount)
    const candidateSid = buildBoundStaffSessionId({
      staffId: liveAccount.id,
      issuedAtMs: verifiedIssuedAtMs,
      credTag: verifiedCredTag,
      mfaVerified: true,
    })

    const signInTotpCheck = derivedTotpSecret
      ? verifyTotpCode({
          secret: derivedTotpSecret,
          code: cleanCode,
          lastUsedStep: liveAccount.totpLastUsedStep ?? null,
        })
      : { valid: false, matchedStep: null }
    if (signInTotpCheck.valid) {
      const signInMatchedStep =
        typeof signInTotpCheck.matchedStep === 'number' &&
        Number.isInteger(signInTotpCheck.matchedStep)
          ? signInTotpCheck.matchedStep
          : null
      const verifiedTotpSecretHex = liveAccount.totpSecretHex.trim()
      let prevTotpConsumedExp = consumedMfaChallenges.get(pending.challengeId)
      let prevSignInLastStep = liveAccount.totpLastUsedStep ?? null
      let didMutateTotpChallenge = false
      try {
        await commitDurableStaffMutation(
          [
            'consume_totp_challenge',
            liveAccount.id,
            JSON.stringify(liveAccount),
            '',
            liveAccount.passwordHash,
            liveAccount.role,
            String(chalIssuedAtMs),
            String(MFA_CHALLENGE_CONSUMED_TTL_SEC),
            '1',
            verifiedTotpSecretHex,
            String(verifiedIssuedAtMs),
            signInMatchedStep !== null ? String(signInMatchedStep) : '',
          ],
          () => {
            const current = staffAccounts.find((s) => s.id === liveAccount.id)
            if (!hasUpstashStaffStore()) {
              if (
                !current ||
                removedStaffIds.has(current.id) ||
                current.passwordHash !== liveAccount.passwordHash ||
                current.role !== liveAccount.role ||
                !current.totpEnabled ||
                current.totpSecretHex.trim() !== verifiedTotpSecretHex
              ) {
                throw new Error('ERR_MFA_AUTH_STALE')
              }
              if (
                signInMatchedStep !== null &&
                typeof current.totpLastUsedStep === 'number' &&
                signInMatchedStep <= current.totpLastUsedStep
              ) {
                throw new Error('ERR_TOTP_STEP_REPLAY')
              }
              const cutoff = revokedStaffBeforeMs.get(current.id) ?? 0
              if ((chalIssuedAtMs > 0 && chalIssuedAtMs <= cutoff) || verifiedIssuedAtMs <= cutoff) {
                throw new Error('ERR_MFA_AUTH_STALE')
              }
              const nowMs = Date.now()
              for (const [k, exp] of consumedMfaChallenges.entries()) {
                if (exp <= nowMs) consumedMfaChallenges.delete(k)
              }
              if (consumedMfaChallenges.has(pending.challengeId)) {
                throw new Error('ERR_CHALLENGE_REPLAY')
              }
              prevTotpConsumedExp = consumedMfaChallenges.get(pending.challengeId)
              consumedMfaChallenges.set(
                pending.challengeId,
                nowMs + MFA_CHALLENGE_CONSUMED_TTL_SEC * 1000
              )
            }
            if (current) {
              prevSignInLastStep = current.totpLastUsedStep ?? null
              if (signInMatchedStep !== null) {
                current.totpLastUsedStep = signInMatchedStep
              }
            }
            didMutateTotpChallenge = true
          },
          {
            strict: true,
            extraKeys: [
              \`bo:staff:mfa_consumed:\${pending.challengeId}\`,
              \`bo:staff:mfa_acct_fails:\${liveAccount.id}\`,
              \`bo:staff:mfa_chal_fails:\${pending.challengeId}\`,
            ],
          }
        )
        const freshAccount = staffAccounts.find((s) => s.id === liveAccount.id) ?? liveAccount
        if (
          removedStaffIds.has(freshAccount.id) ||
          !isRecordedStaffSessionStillValid(candidateSid, freshAccount)
        ) {
          return { status: 'invalid' }
        }
        if (!hasUpstashStaffStore()) {
          const nowMs = Date.now()
          decrementLocalFailureCount(mfaAccountFailures, liveAccount.id, nowMs)
          decrementLocalFailureCount(mfaChallengeFailures, pending.challengeId, nowMs)
        }
        registerAllocatedStaffSession(candidateSid, liveAccount.id, verifiedIssuedAtMs)
        return { status: 'ok', staffId: liveAccount.id, sessionId: candidateSid }
      } catch (err) {
        if (!hasUpstashStaffStore() && didMutateTotpChallenge) {
          if (prevTotpConsumedExp === undefined) consumedMfaChallenges.delete(pending.challengeId)
          else consumedMfaChallenges.set(pending.challengeId, prevTotpConsumedExp)
          const cur = staffAccounts.find((s) => s.id === liveAccount.id)
          if (cur) cur.totpLastUsedStep = prevSignInLastStep
        }
        if (
          err instanceof Error &&
          (err.message.includes('ERR_MFA_AUTH_STALE') ||
            err.message.includes('ERR_CHALLENGE_REPLAY') ||
            err.message.includes('ERR_TOTP_STEP_REPLAY'))
        ) {
          return reservation === 'RESERVED_LAST' ? { status: 'locked' } : { status: 'invalid' }
        }
        throw err
      }
    }

    const activePhone = liveAccount.phoneE164.trim()
    if (
      pending.otpChannel &&
      pending.otpTag &&
      /^[a-f0-9]{32}$/i.test(pending.otpTag) &&
      activePhone &&
      liveAccount.verifiedPhoneChannels.includes(pending.otpChannel)
    ) {
      const expectedBuf = Buffer.from(pending.otpTag, 'hex')
      const actualBuf = Buffer.from(
        computePhoneOtpChallengeTag(liveAccount.id, \`\${pending.otpChannel}:\${activePhone}:\${cleanCode}\`),
        'hex'
      )
      if (expectedBuf.length === actualBuf.length && timingSafeEqual(expectedBuf, actualBuf)) {
        let prevPhoneConsumedExp = consumedMfaChallenges.get(pending.challengeId)
        let didMutatePhoneChallenge = false
        try {
          await commitDurableStaffMutation(
            [
              'consume_phone_otp_challenge',
              liveAccount.id,
              JSON.stringify(liveAccount),
              '',
              activePhone,
              pending.otpChannel,
              String(MFA_CHALLENGE_CONSUMED_TTL_SEC),
              liveAccount.passwordHash,
              liveAccount.role,
              String(chalIssuedAtMs),
              String(verifiedIssuedAtMs),
            ],
            () => {
              if (!hasUpstashStaffStore()) {
                const current = staffAccounts.find((s) => s.id === liveAccount.id)
                const cutoff = current ? revokedStaffBeforeMs.get(current.id) ?? 0 : 0
                if (
                  !current ||
                  removedStaffIds.has(current.id) ||
                  current.passwordHash !== liveAccount.passwordHash ||
                  current.role !== liveAccount.role ||
                  (chalIssuedAtMs > 0 && chalIssuedAtMs <= cutoff) ||
                  verifiedIssuedAtMs <= cutoff ||
                  current.phoneE164.trim() !== activePhone ||
                  !current.verifiedPhoneChannels.includes(pending.otpChannel as PhoneOtpChannel)
                ) {
                  throw new Error('ERR_PHONE_OTP_RETIRED')
                }
                const nowMs = Date.now()
                for (const [k, exp] of consumedMfaChallenges.entries()) {
                  if (exp <= nowMs) consumedMfaChallenges.delete(k)
                }
                if (consumedMfaChallenges.has(pending.challengeId)) {
                  throw new Error('ERR_CHALLENGE_REPLAY')
                }
                prevPhoneConsumedExp = consumedMfaChallenges.get(pending.challengeId)
                consumedMfaChallenges.set(
                  pending.challengeId,
                  nowMs + MFA_CHALLENGE_CONSUMED_TTL_SEC * 1000
                )
                didMutatePhoneChallenge = true
              }
            },
            {
              strict: true,
              extraKeys: [
                \`bo:staff:mfa_consumed:\${pending.challengeId}\`,
                \`bo:staff:mfa_acct_fails:\${liveAccount.id}\`,
                \`bo:staff:mfa_chal_fails:\${pending.challengeId}\`,
              ],
            }
          )
          const freshAccount = staffAccounts.find((s) => s.id === liveAccount.id) ?? liveAccount
          if (
            removedStaffIds.has(freshAccount.id) ||
            !isRecordedStaffSessionStillValid(candidateSid, freshAccount)
          ) {
            return { status: 'invalid' }
          }
          if (!hasUpstashStaffStore()) {
            const nowMs = Date.now()
            decrementLocalFailureCount(mfaAccountFailures, liveAccount.id, nowMs)
            decrementLocalFailureCount(mfaChallengeFailures, pending.challengeId, nowMs)
          }
          registerAllocatedStaffSession(candidateSid, liveAccount.id, verifiedIssuedAtMs)
          return { status: 'ok', staffId: liveAccount.id, sessionId: candidateSid }
        } catch (err) {
          if (!hasUpstashStaffStore() && didMutatePhoneChallenge) {
            if (prevPhoneConsumedExp === undefined) consumedMfaChallenges.delete(pending.challengeId)
            else consumedMfaChallenges.set(pending.challengeId, prevPhoneConsumedExp)
          }
          if (
            err instanceof Error &&
            (err.message.includes('ERR_PHONE_OTP_RETIRED') ||
              err.message.includes('ERR_CHALLENGE_REPLAY'))
          ) {
            return reservation === 'RESERVED_LAST' ? { status: 'locked' } : { status: 'invalid' }
          }
          throw err
        }
      }
    }

    if (!hasUpstashStaffStore() && (await isMfaChallengeConsumed(pending.challengeId))) {
      return reservation === 'RESERVED_LAST' ? { status: 'locked' } : { status: 'invalid' }
    }

    const candBuf = Buffer.from(candidateHash, 'utf8')
    let matchedIdx = -1
    for (let i = 0; i < liveAccount.recoveryCodeHashes.length; i += 1) {
      const storedBuf = Buffer.from(liveAccount.recoveryCodeHashes[i]!, 'utf8')
      if (storedBuf.length === candBuf.length && timingSafeEqual(storedBuf, candBuf)) {
        matchedIdx = i
        break
      }
    }
    if (!hasUpstashStaffStore() && matchedIdx < 0) {
      return reservation === 'RESERVED_LAST' ? { status: 'locked' } : { status: 'invalid' }
    }

    let prevHashes = liveAccount.recoveryCodeHashes
    let prevReceipt = consumedRecoveryReceipts.get(pending.challengeId)
    let prevConsumedExp = consumedMfaChallenges.get(pending.challengeId)
    let didMutateRecovery = false
    let nextHashes =
      matchedIdx >= 0 ? prevHashes.filter((_, idx) => idx !== matchedIdx) : prevHashes
    const emptySentinel = \`__EMPTY_ARR_\${randomUUID()}__\`
    let resolvedSid = candidateSid
    try {
      await commitDurableStaffMutation(
        [
          'consume_recovery_code',
          liveAccount.id,
          candidateHash,
          emptySentinel,
          JSON.stringify(liveAccount),
          String(MFA_RECOVERY_RECEIPT_TTL_SEC),
          candidateSid,
          String(MFA_CHALLENGE_CONSUMED_TTL_SEC),
          liveAccount.passwordHash,
          liveAccount.role,
          String(chalIssuedAtMs),
          String(verifiedIssuedAtMs),
        ],
        () => {
          const liveIdx = staffAccounts.findIndex((s) => s.id === liveAccount.id)
          if (!hasUpstashStaffStore()) {
            const nowMs = Date.now()
            for (const [k, exp] of consumedMfaChallenges.entries()) {
              if (exp <= nowMs) consumedMfaChallenges.delete(k)
            }
            for (const [k, rec] of consumedRecoveryReceipts.entries()) {
              if (rec.expiresAtMs <= nowMs) consumedRecoveryReceipts.delete(k)
            }
            const current = liveIdx >= 0 ? staffAccounts[liveIdx]! : null
            if (!current || removedStaffIds.has(current.id)) {
              throw new Error('ERR_RECOVERY_CODE_INVALID')
            }
            const existingDiskReceipt = consumedRecoveryReceipts.get(pending.challengeId)
            if (existingDiskReceipt) {
              const storedReceiptBuf = Buffer.from(existingDiskReceipt.codeHash, 'utf8')
              if (
                existingDiskReceipt.staffId !== current.id ||
                storedReceiptBuf.length !== candBuf.length ||
                !timingSafeEqual(storedReceiptBuf, candBuf)
              ) {
                throw new Error('ERR_RECOVERY_CODE_INVALID')
              }
              resolvedSid = existingDiskReceipt.sid
              consumedMfaChallenges.set(
                pending.challengeId,
                nowMs + MFA_CHALLENGE_CONSUMED_TTL_SEC * 1000
              )
              return
            }
            const cutoff = revokedStaffBeforeMs.get(current.id) ?? 0
            if (
              current.passwordHash !== liveAccount.passwordHash ||
              current.role !== liveAccount.role ||
              (chalIssuedAtMs > 0 && chalIssuedAtMs <= cutoff) ||
              verifiedIssuedAtMs <= cutoff
            ) {
              throw new Error('ERR_MFA_AUTH_STALE')
            }
            if (consumedMfaChallenges.has(pending.challengeId)) {
              throw new Error('ERR_RECOVERY_CODE_INVALID')
            }
            let liveMatchedIdx = -1
            for (let i = 0; i < current.recoveryCodeHashes.length; i += 1) {
              const storedBuf = Buffer.from(current.recoveryCodeHashes[i]!, 'utf8')
              if (storedBuf.length === candBuf.length && timingSafeEqual(storedBuf, candBuf)) {
                liveMatchedIdx = i
                break
              }
            }
            if (liveMatchedIdx < 0) {
              throw new Error('ERR_RECOVERY_CODE_INVALID')
            }
            prevHashes = [...current.recoveryCodeHashes]
            prevReceipt = consumedRecoveryReceipts.get(pending.challengeId)
            prevConsumedExp = consumedMfaChallenges.get(pending.challengeId)
            nextHashes = current.recoveryCodeHashes.filter((_, idx) => idx !== liveMatchedIdx)
            staffAccounts[liveIdx] = {
              ...current,
              recoveryCodeHashes: nextHashes,
            }
            consumedRecoveryReceipts.set(pending.challengeId, {
              staffId: current.id,
              codeHash: candidateHash,
              sid: resolvedSid,
              expiresAtMs: nowMs + MFA_RECOVERY_RECEIPT_TTL_SEC * 1000,
            })
            consumedMfaChallenges.set(
              pending.challengeId,
              nowMs + MFA_CHALLENGE_CONSUMED_TTL_SEC * 1000
            )
            didMutateRecovery = true
            return
          }
          if (liveIdx >= 0) {
            staffAccounts[liveIdx] = {
              ...staffAccounts[liveIdx]!,
              recoveryCodeHashes: nextHashes,
            }
          }
        },
        {
          strict: true,
          extraKeys: [
            \`bo:staff:mfa_rc_chal:\${pending.challengeId}\`,
            \`bo:staff:mfa_consumed:\${pending.challengeId}\`,
            \`bo:staff:mfa_acct_fails:\${liveAccount.id}\`,
            \`bo:staff:mfa_chal_fails:\${pending.challengeId}\`,
          ],
          onRedisResult: (raw) => {
            const txt = String(raw ?? '')
            if (txt.startsWith('OK_IDEMPOTENT:')) {
              resolvedSid = txt.slice('OK_IDEMPOTENT:'.length)
            } else if (txt.startsWith('OK:')) {
              const sid = txt.slice('OK:'.length)
              if (sid) resolvedSid = sid
            }
          },
        }
      )
      const freshAccount = staffAccounts.find((s) => s.id === liveAccount.id) ?? liveAccount
      if (removedStaffIds.has(freshAccount.id) || !isRecordedStaffSessionStillValid(resolvedSid, freshAccount)) {
        return { status: 'invalid' }
      }
      if (!hasUpstashStaffStore()) {
        const nowMs = Date.now()
        decrementLocalFailureCount(mfaAccountFailures, liveAccount.id, nowMs)
        decrementLocalFailureCount(mfaChallengeFailures, pending.challengeId, nowMs)
      }
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutateRecovery) {
        const live = staffAccounts.find((s) => s.id === liveAccount.id)
        if (live) live.recoveryCodeHashes = prevHashes
        if (prevReceipt) consumedRecoveryReceipts.set(pending.challengeId, prevReceipt)
        else consumedRecoveryReceipts.delete(pending.challengeId)
        if (prevConsumedExp === undefined) consumedMfaChallenges.delete(pending.challengeId)
        else consumedMfaChallenges.set(pending.challengeId, prevConsumedExp)
      }
      if (
        err instanceof Error &&
        (err.message.includes('ERR_RECOVERY_CODE_INVALID') ||
          err.message.includes('ERR_MFA_AUTH_STALE'))
      ) {
        return reservation === 'RESERVED_LAST' ? { status: 'locked' } : { status: 'invalid' }
      }
      throw err
    }
    registerAllocatedStaffSession(resolvedSid, liveAccount.id)
    return { status: 'ok', staffId: liveAccount.id, sessionId: resolvedSid }
  })
}

export function issueBackofficePasskeyChallengeCookie(
  res: NextResponse,
  purpose: 'auth' | 'register',
  staffId = ''
): string {
  const challenge = randomBytes(32).toString('base64url')
  const nonce = randomUUID().replace(/-/g, '').slice(0, 12)
  const payload = \`pkc|\${purpose}|\${challenge}|\${encodeURIComponent(staffId)}|\${nonce}\`
  const token = signHmacSessionToken(payload, resolveBackofficeSecret(), Date.now() + 5 * 60_000)
  res.cookies.set(BACKOFFICE_PASSKEY_CHALLENGE_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth',
    maxAge: 300,
  })
  return challenge
}

export function clearBackofficePasskeyChallengeCookie(res: NextResponse): void {
  res.cookies.set(BACKOFFICE_PASSKEY_CHALLENGE_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth',
    maxAge: 0,
  })
}

export async function consumeBackofficePasskeyChallengeCookie(
  rawCookie: string | undefined,
  expectedPurpose: 'auth' | 'register'
): Promise<{ challenge: string; staffId: string } | null> {
  if (!rawCookie) return null
  const payload = verifyHmacSessionToken(rawCookie, resolveBackofficeSecret())
  if (!payload || !payload.startsWith('pkc|')) return null
  const parts = payload.split('|')
  if (parts.length !== 5) return null
  const [, purpose = '', challenge = '', encStaffId = '', nonce = ''] = parts
  if (
    purpose !== expectedPurpose ||
    !/^[A-Za-z0-9_-]{32,128}$/.test(challenge) ||
    !/^[a-z0-9_-]{6,32}$/i.test(nonce)
  ) {
    return null
  }
  let staffId = ''
  try {
    staffId = encStaffId ? decodeURIComponent(encStaffId) : ''
  } catch {
    return null
  }
  const consumed = await consumeMfaChallengeOnce(\`pkc_\${nonce}\`)
  if (consumed !== 'CONSUMED') return null
  return { challenge, staffId }
}

export function listPasskeyAllowCredentials(identifier?: string): Array<{ id: string; type: 'public-key' }> {
  const cleanId = identifier?.trim()
  if (!cleanId) return []
  const one = getStaffAccountRecord(cleanId)
  if (!one || removedStaffIds.has(one.id)) return []
  const out: Array<{ id: string; type: 'public-key' }> = []
  for (const pk of listVerifiedStaffWebAuthnPasskeys(one)) {
    out.push({ id: pk.credentialId, type: 'public-key' })
  }
  return out
}

export function listAllRegisteredPasskeyCredentials(): Array<{ id: string; type: 'public-key' }> {
  const out: Array<{ id: string; type: 'public-key' }> = []
  for (const s of staffAccounts) {
    if (removedStaffIds.has(s.id)) continue
    for (const pk of listVerifiedStaffWebAuthnPasskeys(s)) {
      out.push({ id: pk.credentialId, type: 'public-key' })
    }
  }
  return out
}

export async function registerStaffPasskey(params: {
  staffId: string
  credentialId: string
  publicKeySpkiBase64: string
  authenticatorData: string
  clientDataJSON: string
  expectedChallenge: string
  expectedOrigin: string
  expectedRpId: string
  label?: string
  totpCode?: string
  currentPassword?: string
  expectedPasswordHash?: string
  expectedRole?: StaffRole
  authorizingSid?: string
  authorizingIssuedAtMs?: number
}): Promise<{ id: string; label: string; createdAt: string; credentialId: string } | null> {
  const cleanCredId = params.credentialId.trim()
  const cleanSpki = params.publicKeySpkiBase64.trim()
  if (!cleanCredId || !cleanSpki || !params.authenticatorData) return null
  let clientData: { type?: unknown; challenge?: unknown; origin?: unknown } | null = null
  try {
    clientData = JSON.parse(Buffer.from(params.clientDataJSON, 'base64url').toString('utf8')) as {
      type?: unknown
      challenge?: unknown
      origin?: unknown
    }
  } catch {
    return null
  }
  if (
    clientData?.type !== 'webauthn.create' ||
    clientData?.challenge !== params.expectedChallenge ||
    clientData?.origin !== params.expectedOrigin
  ) {
    return null
  }
  const authDataBuf = Buffer.from(params.authenticatorData, 'base64url')
  if (authDataBuf.length < 37) return null
  const expectedRpHash = createHash('sha256').update(params.expectedRpId).digest()
  if (!timingSafeEqual(authDataBuf.subarray(0, 32), expectedRpHash)) return null
  const flags = authDataBuf[32]!
  if ((flags & 0x01) === 0 || (flags & 0x04) === 0) return null
  try {
    const pubKey = createPublicKey({ key: Buffer.from(cleanSpki, 'base64url'), format: 'der', type: 'spki' })
    if (pubKey.asymmetricKeyType !== 'ec' && pubKey.asymmetricKeyType !== 'rsa') {
      return null
    }
  } catch {
    return null
  }
  return runSerializedStaffMutation(async () => {
    await ensureStaffStateHydrated()
    const liveAccount = staffAccounts.find((s) => s.id === params.staffId)
    if (!liveAccount || removedStaffIds.has(liveAccount.id)) return null
    if (liveAccount.mustChangePassword) {
      throw new Error('ERR_PASSKEY_REQUIRES_PERMANENT_PASSWORD')
    }
    if (
      params.expectedPasswordHash &&
      (liveAccount.passwordHash !== params.expectedPasswordHash ||
        (params.expectedRole && liveAccount.role !== params.expectedRole))
    ) {
      throw new Error('ERR_PASSKEY_AUTH_STALE')
    }
    if (params.authorizingSid && revokedSessionIds.has(params.authorizingSid)) {
      throw new Error('ERR_PASSKEY_AUTH_STALE')
    }
    const localCutoff = revokedStaffBeforeMs.get(liveAccount.id) ?? 0
    if ((params.authorizingIssuedAtMs ?? 0) > 0 && (params.authorizingIssuedAtMs ?? 0) <= localCutoff) {
      throw new Error('ERR_PASSKEY_AUTH_STALE')
    }
    const existingPasskeys = listVerifiedStaffWebAuthnPasskeys(liveAccount)
    const hasVerifiedPhone =
      Boolean(liveAccount.phoneE164.trim()) && liveAccount.verifiedPhoneChannels.length > 0
    const observedTotpFlag = liveAccount.totpEnabled ? '1' : '0'
    const observedTotpHex = liveAccount.totpEnabled ? liveAccount.totpSecretHex.trim() : ''
    const observedSidecarPasskeyCount = (staffWebauthnPasskeys.get(liveAccount.id) ?? []).length
    const observedLegacyPasskeyCount = Array.isArray(liveAccount.passkeys)
      ? liveAccount.passkeys.length
      : 0
    const observedPhone = hasVerifiedPhone ? liveAccount.phoneE164.trim() : ''
    if (liveAccount.totpEnabled || existingPasskeys.length > 0 || hasVerifiedPhone) {
      if (await isStaffMfaAccountLocked(liveAccount.id)) {
        throw new Error('ERR_PASSKEY_STEPUP_LOCKED')
      }
      const pkStepupId = \`pk_reg_stepup_\${randomUUID().slice(0, 8)}\`
      if (liveAccount.totpEnabled) {
        const cleanTotp = String(params.totpCode ?? '').trim()
        if (!/^\\d{6}$/.test(cleanTotp)) {
          throw new Error('ERR_PASSKEY_STEPUP_TOTP_REQUIRED')
        }
        const resv = await runMfaAttemptOp('reserve', liveAccount.id, pkStepupId)
        if (resv === 'LOCKED') {
          throw new Error('ERR_PASSKEY_STEPUP_LOCKED')
        }
        const secret = deriveStaffTotpBase32Secret(liveAccount.totpSecretHex)
        const totpCheck = secret
          ? verifyTotpCode({
              secret,
              code: cleanTotp,
              lastUsedStep: liveAccount.totpLastUsedStep ?? null,
            })
          : { valid: false, matchedStep: null }
        if (!totpCheck.valid) {
          throw new Error(
            resv === 'RESERVED_LAST' ? 'ERR_PASSKEY_STEPUP_LOCKED' : 'ERR_PASSKEY_STEPUP_TOTP_INVALID'
          )
        }
        const matchedStep =
          typeof totpCheck.matchedStep === 'number' && Number.isInteger(totpCheck.matchedStep)
            ? totpCheck.matchedStep
            : null
        const verifiedSecretHex = liveAccount.totpSecretHex.trim()
        let prevConsumedExp = consumedMfaChallenges.get(pkStepupId)
        let prevLastStep = liveAccount.totpLastUsedStep ?? null
        let didMutatePkStepUp = false
        try {
          await commitDurableStaffMutation(
            [
              'consume_totp_challenge',
              liveAccount.id,
              JSON.stringify(liveAccount),
              '',
              liveAccount.passwordHash,
              liveAccount.role,
              '0',
              String(MFA_CHALLENGE_CONSUMED_TTL_SEC),
              '1',
              verifiedSecretHex,
              '0',
              matchedStep !== null ? String(matchedStep) : '',
            ],
            () => {
              const current = staffAccounts.find((s) => s.id === liveAccount.id)
              if (!current || removedStaffIds.has(current.id)) {
                throw new Error('ERR_PASSKEY_AUTH_STALE')
              }
              if (!hasUpstashStaffStore()) {
                if (
                  current.passwordHash !== liveAccount.passwordHash ||
                  current.role !== liveAccount.role ||
                  current.totpSecretHex.trim() !== verifiedSecretHex
                ) {
                  throw new Error('ERR_PASSKEY_AUTH_STALE')
                }
                if (
                  matchedStep !== null &&
                  typeof current.totpLastUsedStep === 'number' &&
                  matchedStep <= current.totpLastUsedStep
                ) {
                  throw new Error('ERR_PASSKEY_STEPUP_TOTP_INVALID')
                }
                const nowMs = Date.now()
                for (const [k, exp] of consumedMfaChallenges.entries()) {
                  if (exp <= nowMs) consumedMfaChallenges.delete(k)
                }
                prevConsumedExp = consumedMfaChallenges.get(pkStepupId)
                consumedMfaChallenges.set(
                  pkStepupId,
                  nowMs + MFA_CHALLENGE_CONSUMED_TTL_SEC * 1000
                )
              }
              prevLastStep = current.totpLastUsedStep ?? null
              if (matchedStep !== null) {
                current.totpLastUsedStep = matchedStep
              }
              didMutatePkStepUp = true
            },
            {
              strict: true,
              extraKeys: [
                \`bo:staff:mfa_consumed:\${pkStepupId}\`,
                \`bo:staff:mfa_acct_fails:\${liveAccount.id}\`,
                \`bo:staff:mfa_chal_fails:\${pkStepupId}\`,
              ],
            }
          )
          if (!hasUpstashStaffStore()) {
            const nowMs = Date.now()
            decrementLocalFailureCount(mfaAccountFailures, liveAccount.id, nowMs)
            decrementLocalFailureCount(mfaChallengeFailures, pkStepupId, nowMs)
          }
        } catch (stepErr) {
          if (!hasUpstashStaffStore() && didMutatePkStepUp) {
            if (prevConsumedExp === undefined) consumedMfaChallenges.delete(pkStepupId)
            else consumedMfaChallenges.set(pkStepupId, prevConsumedExp)
            const cur = staffAccounts.find((s) => s.id === liveAccount.id)
            if (cur) cur.totpLastUsedStep = prevLastStep
          }
          if (
            stepErr instanceof Error &&
            (stepErr.message.includes('ERR_TOTP_STEP_REPLAY') ||
              stepErr.message.includes('ERR_CHALLENGE_REPLAY') ||
              stepErr.message.includes('ERR_MFA_AUTH_STALE'))
          ) {
            throw new Error(
              resv === 'RESERVED_LAST' ? 'ERR_PASSKEY_STEPUP_LOCKED' : 'ERR_PASSKEY_STEPUP_TOTP_INVALID'
            )
          }
          throw stepErr
        }
      } else {
        const rawPassword = String(params.currentPassword ?? '')
        if (!rawPassword) {
          throw new Error('ERR_PASSKEY_STEPUP_PASSWORD_REQUIRED')
        }
        const resv = await runMfaAttemptOp('reserve', liveAccount.id, pkStepupId)
        if (resv === 'LOCKED') {
          throw new Error('ERR_PASSKEY_STEPUP_LOCKED')
        }
        if (!verifyStaffPassword(rawPassword, liveAccount)) {
          throw new Error(
            resv === 'RESERVED_LAST' ? 'ERR_PASSKEY_STEPUP_LOCKED' : 'ERR_PASSKEY_STEPUP_PASSWORD_INVALID'
          )
        }
        await runMfaAttemptOp('release', liveAccount.id, pkStepupId).catch(() => undefined)
      }
    }
    const duplicateExists = staffAccounts.some(
      (s) =>
        !removedStaffIds.has(s.id) &&
        listVerifiedStaffWebAuthnPasskeys(s).some((pk) => pk.credentialId === cleanCredId)
    )
    if (duplicateExists) return null
    let prevWebauthn = staffWebauthnPasskeys.get(liveAccount.id) ?? []
    let didMutatePasskey = false
    const entry: StaffWebAuthnPasskeyRecord = {
      id: \`pk_\${randomUUID().slice(0, 10)}\`,
      label:
        (params.label || '').trim() ||
        \`Backoffice Passkey #\${listVerifiedStaffWebAuthnPasskeys(liveAccount).length + 1}\`,
      createdAt: new Date().toISOString(),
      credentialId: cleanCredId,
      publicKeySpkiBase64: cleanSpki,
      signCount: 0,
      accountEmail: liveAccount.email.trim().toLowerCase(),
      accountCreatedAt: liveAccount.createdAt,
    }
    let finalWebauthn = [...prevWebauthn, entry]
    try {
      await commitDurableStaffMutation(
        [
          'append_passkey',
          liveAccount.id,
          JSON.stringify(liveAccount),
          '',
          JSON.stringify(entry),
          params.expectedPasswordHash ?? '',
          params.expectedRole ?? '',
          params.authorizingSid ?? '',
          String(params.authorizingIssuedAtMs ?? 0),
          observedTotpFlag,
          observedTotpHex,
          String(observedSidecarPasskeyCount),
          observedPhone,
          String(observedLegacyPasskeyCount),
        ],
        () => {
          if (!hasUpstashStaffStore()) {
            const currentStaff = staffAccounts.find((s) => s.id === liveAccount.id)
            if (!currentStaff || removedStaffIds.has(currentStaff.id)) {
              throw new Error('ERR_PASSKEY_AUTH_STALE')
            }
            if (currentStaff.mustChangePassword) {
              throw new Error('ERR_PASSKEY_REQUIRES_PERMANENT_PASSWORD')
            }
            if (
              params.expectedPasswordHash &&
              (currentStaff.passwordHash !== params.expectedPasswordHash ||
                (params.expectedRole && currentStaff.role !== params.expectedRole))
            ) {
              throw new Error('ERR_PASSKEY_AUTH_STALE')
            }
            const curTotpFlag = currentStaff.totpEnabled ? '1' : '0'
            const curTotpHex = currentStaff.totpEnabled ? currentStaff.totpSecretHex.trim() : ''
            const curPhone =
              currentStaff.verifiedPhoneChannels.length > 0 ? currentStaff.phoneE164.trim() : ''
            const curLegacyPkCount = Array.isArray(currentStaff.passkeys)
              ? currentStaff.passkeys.length
              : 0
            if (
              curTotpFlag !== observedTotpFlag ||
              curTotpHex !== observedTotpHex ||
              curPhone !== observedPhone ||
              curLegacyPkCount !== observedLegacyPasskeyCount
            ) {
              throw new Error('ERR_PASSKEY_AUTH_STALE')
            }
            if (params.authorizingSid && revokedSessionIds.has(params.authorizingSid)) {
              throw new Error('ERR_PASSKEY_AUTH_STALE')
            }
            const currentCutoff = revokedStaffBeforeMs.get(currentStaff.id) ?? 0
            if (
              (params.authorizingIssuedAtMs ?? 0) > 0 &&
              (params.authorizingIssuedAtMs ?? 0) <= currentCutoff
            ) {
              throw new Error('ERR_PASSKEY_AUTH_STALE')
            }
            const dupNow = staffAccounts.some(
              (s) =>
                !removedStaffIds.has(s.id) &&
                listVerifiedStaffWebAuthnPasskeys(s).some((pk) => pk.credentialId === cleanCredId)
            )
            if (dupNow) {
              throw new Error('ERR_DUPLICATE_PASSKEY')
            }
            const currentList = staffWebauthnPasskeys.get(currentStaff.id) ?? []
            if (currentList.length !== observedSidecarPasskeyCount) {
              throw new Error('ERR_PASSKEY_AUTH_STALE')
            }
            prevWebauthn = [...currentList]
            finalWebauthn = [...currentList.filter((p) => p.credentialId !== cleanCredId), entry]
            didMutatePasskey = true
          }
          staffWebauthnPasskeys.set(liveAccount.id, finalWebauthn)
        },
        {
          strict: true,
          extraKeys: ['bo:staff:webauthn_passkeys'],
          localStore: 'webauthn',
          onRedisResult: (raw) => {
            if (typeof raw !== 'string') return
            try {
              finalWebauthn = normalizeWebauthnPasskeyList(JSON.parse(raw))
            } catch {
              // Keep computed fallback
            }
          },
        }
      )
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutatePasskey) {
        if (prevWebauthn.length > 0) staffWebauthnPasskeys.set(liveAccount.id, prevWebauthn)
        else staffWebauthnPasskeys.delete(liveAccount.id)
      }
      if (err instanceof Error && err.message.includes('ERR_DUPLICATE_PASSKEY')) {
        return null
      }
      throw err
    }
    return { id: entry.id, label: entry.label, createdAt: entry.createdAt, credentialId: entry.credentialId }
  })
}

export async function verifyStaffPasskeyAssertion(params: {
  identifier?: string
  credentialId: string
  authenticatorData: string
  clientDataJSON: string
  signature: string
  expectedChallenge: string
  expectedOrigin: string
  expectedRpId: string
  challengeIssuedAtMs?: number
}): Promise<(StaffAccountRecord & { verifiedSessionId?: string }) | null> {
  const cleanCredId = params.credentialId.trim()
  if (!cleanCredId || !params.authenticatorData || !params.clientDataJSON || !params.signature) {
    return null
  }
  let clientDataBuf: Buffer
  let clientData: { type?: unknown; challenge?: unknown; origin?: unknown } | null = null
  try {
    clientDataBuf = Buffer.from(params.clientDataJSON, 'base64url')
    clientData = JSON.parse(clientDataBuf.toString('utf8')) as {
      type?: unknown
      challenge?: unknown
      origin?: unknown
    }
  } catch {
    return null
  }
  if (
    clientData?.type !== 'webauthn.get' ||
    clientData?.challenge !== params.expectedChallenge ||
    clientData?.origin !== params.expectedOrigin
  ) {
    return null
  }
  const authDataBuf = Buffer.from(params.authenticatorData, 'base64url')
  if (authDataBuf.length < 37) return null
  const expectedRpHash = createHash('sha256').update(params.expectedRpId).digest()
  if (!timingSafeEqual(authDataBuf.subarray(0, 32), expectedRpHash)) return null
  const flags = authDataBuf[32]!
  if ((flags & 0x01) === 0 || (flags & 0x04) === 0) return null
  const nextSignCount = authDataBuf.readUInt32BE(33)
  const sigBuf = Buffer.from(params.signature, 'base64url')
  const signedPayload = Buffer.concat([authDataBuf, createHash('sha256').update(clientDataBuf).digest()])

  return runSerializedStaffMutation(async () => {
    await ensureStaffStateHydrated()
    const candidates = params.identifier?.trim()
      ? (() => {
          const one = getStaffAccountRecord(params.identifier)
          return one && !removedStaffIds.has(one.id) ? [one] : []
        })()
      : staffAccounts.filter((s) => !removedStaffIds.has(s.id))
    let matchedStaff: StaffAccountRecord | null = null
    let matchedPk: StaffWebAuthnPasskeyRecord | null = null
    for (const candidate of candidates) {
      const found = listVerifiedStaffWebAuthnPasskeys(candidate).find(
        (pk) => pk.credentialId === cleanCredId
      )
      if (found) {
        matchedStaff = candidate
        matchedPk = found
        break
      }
    }
    if (!matchedStaff || !matchedPk) return null
    const pk = matchedPk
    if ((pk.signCount ?? 0) > 0 && nextSignCount <= (pk.signCount ?? 0)) {
      return null
    }
    try {
      const pubKey = createPublicKey({
        key: Buffer.from(pk.publicKeySpkiBase64, 'base64url'),
        format: 'der',
        type: 'spki',
      })
      if (!verifyCryptoSignature('sha256', signedPayload, pubKey, sigBuf)) {
        return null
      }
    } catch {
      return null
    }
    const preCommitCutoffMs = revokedStaffBeforeMs.get(matchedStaff.id) ?? 0
    const chalIssuedAtMs = params.challengeIssuedAtMs ?? 0
    if (chalIssuedAtMs > 0 && chalIssuedAtMs <= preCommitCutoffMs) {
      return null
    }
    const verifiedIssuedAtMs = Math.max(Date.now(), preCommitCutoffMs + 1)
    const verifiedCredTag = computeStaffCredTag(matchedStaff)
    const verifiedSessionId = buildBoundStaffSessionId({
      staffId: matchedStaff.id,
      issuedAtMs: verifiedIssuedAtMs,
      credTag: verifiedCredTag,
      mfaVerified: true,
    })

    let prevWebauthn = staffWebauthnPasskeys.get(matchedStaff.id) ?? []
    const inWebauthnMap = prevWebauthn.some((item) => item.credentialId === cleanCredId)
    let prevLegacy = matchedStaff.passkeys
    let didMutateSignCount = false
    let finalWebauthn = prevWebauthn.map((item) =>
      item.credentialId === cleanCredId && nextSignCount > (item.signCount ?? 0)
        ? { ...item, signCount: nextSignCount }
        : item
    )
    let finalLegacy = prevLegacy.map((item) =>
      item.credentialId === cleanCredId && nextSignCount > (item.signCount ?? 0)
        ? { ...item, signCount: nextSignCount }
        : item
    )
    try {
      await commitDurableStaffMutation(
        [
          'update_passkey_sign_count',
          matchedStaff.id,
          JSON.stringify(matchedStaff),
          '',
          cleanCredId,
          String(nextSignCount),
          matchedStaff.passwordHash,
          matchedStaff.role,
          String(verifiedIssuedAtMs),
          String(chalIssuedAtMs),
        ],
        () => {
          if (!hasUpstashStaffStore()) {
            const current = staffAccounts.find((s) => s.id === matchedStaff!.id)
            if (
              !current ||
              removedStaffIds.has(current.id) ||
              current.passwordHash !== matchedStaff!.passwordHash ||
              current.role !== matchedStaff!.role
            ) {
              throw new Error('ERR_PASSKEY_AUTH_STALE')
            }
            const cutoff = revokedStaffBeforeMs.get(current.id) ?? 0
            if ((chalIssuedAtMs > 0 && chalIssuedAtMs <= cutoff) || verifiedIssuedAtMs <= cutoff) {
              throw new Error('ERR_PASSKEY_AUTH_STALE')
            }
          }
          if (inWebauthnMap) {
            if (!hasUpstashStaffStore()) {
              const currentList = staffWebauthnPasskeys.get(matchedStaff!.id) ?? []
              const targetPk = currentList.find((item) => item.credentialId === cleanCredId)
              if (!targetPk) throw new Error('ERR_PASSKEY_NOT_FOUND')
              if ((targetPk.signCount ?? 0) > 0 && nextSignCount <= (targetPk.signCount ?? 0)) {
                throw new Error('ERR_PASSKEY_SIGN_COUNT_STALE')
              }
              prevWebauthn = [...currentList]
              if (nextSignCount > (targetPk.signCount ?? 0)) {
                finalWebauthn = currentList.map((item) =>
                  item.credentialId === cleanCredId ? { ...item, signCount: nextSignCount } : item
                )
                didMutateSignCount = true
                staffWebauthnPasskeys.set(matchedStaff!.id, finalWebauthn)
              }
            } else if (nextSignCount > (pk.signCount ?? 0)) {
              staffWebauthnPasskeys.set(matchedStaff!.id, finalWebauthn)
            }
          } else {
            const liveIdx = staffAccounts.findIndex((s) => s.id === matchedStaff!.id)
            if (liveIdx < 0) {
              if (!hasUpstashStaffStore()) throw new Error('ERR_PASSKEY_NOT_FOUND')
              return
            }
            if (!hasUpstashStaffStore()) {
              const currentLegacy = staffAccounts[liveIdx]!.passkeys
              const targetPk = currentLegacy.find((item) => item.credentialId === cleanCredId)
              if (!targetPk) throw new Error('ERR_PASSKEY_NOT_FOUND')
              if ((targetPk.signCount ?? 0) > 0 && nextSignCount <= (targetPk.signCount ?? 0)) {
                throw new Error('ERR_PASSKEY_SIGN_COUNT_STALE')
              }
              prevLegacy = [...currentLegacy]
              if (nextSignCount > (targetPk.signCount ?? 0)) {
                finalLegacy = currentLegacy.map((item) =>
                  item.credentialId === cleanCredId ? { ...item, signCount: nextSignCount } : item
                )
                didMutateSignCount = true
                staffAccounts[liveIdx] = {
                  ...staffAccounts[liveIdx]!,
                  passkeys: finalLegacy,
                }
              }
            } else if (nextSignCount > (pk.signCount ?? 0)) {
              staffAccounts[liveIdx] = {
                ...staffAccounts[liveIdx]!,
                passkeys: finalLegacy,
              }
            }
          }
        },
        {
          strict: true,
          extraKeys: ['bo:staff:webauthn_passkeys'],
          localStore: inWebauthnMap ? 'webauthn' : 'staff',
          onRedisResult: (raw) => {
            if (typeof raw !== 'string') return
            try {
              const parsed = JSON.parse(raw) as unknown
              if (Array.isArray(parsed)) {
                finalWebauthn = normalizeWebauthnPasskeyList(parsed)
              } else if (parsed && typeof parsed === 'object') {
                const updated = normalizeStaffRecord(parsed as Partial<StaffAccountRecord>)
                finalLegacy = updated.passkeys
              }
            } catch {
              // Keep computed fallback
            }
          },
        }
      )
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutateSignCount) {
        if (inWebauthnMap) {
          if (prevWebauthn.length > 0) staffWebauthnPasskeys.set(matchedStaff.id, prevWebauthn)
          else staffWebauthnPasskeys.delete(matchedStaff.id)
        } else {
          const live = staffAccounts.find((s) => s.id === matchedStaff!.id)
          if (live) live.passkeys = prevLegacy
        }
      }
      if (
        err instanceof Error &&
        (err.message.includes('ERR_PASSKEY_AUTH_STALE') ||
          err.message.includes('ERR_PASSKEY_SIGN_COUNT_STALE') ||
          err.message.includes('ERR_PASSKEY_NOT_FOUND') ||
          err.message.includes('not found'))
      ) {
        return null
      }
      throw err
    }
    const freshStaff = staffAccounts.find((s) => s.id === matchedStaff.id) ?? matchedStaff
    if (
      removedStaffIds.has(freshStaff.id) ||
      !isRecordedStaffSessionStillValid(verifiedSessionId, freshStaff)
    ) {
      return null
    }
    registerAllocatedStaffSession(verifiedSessionId, freshStaff.id, verifiedIssuedAtMs)
    return { ...freshStaff, verifiedSessionId }
  })
}

function buildBoundStaffSessionId(params: {
  staffId: string
  issuedAtMs: number
  credTag: string
  mfaVerified: boolean
}): string {
  return \`bo_\${encodeURIComponent(params.staffId)}__\${params.issuedAtMs.toString(36)}_\${params.credTag}_\${randomUUID().replace(/-/g, '')}_\${params.mfaVerified ? 'mfa1' : 'mfa0'}\`
}

export async function revalidateVerifiedStaffSessionId(
  sid: string,
  expectedStaffId: string
): Promise<boolean> {
  await ensureStaffStateHydrated()
  const live = staffAccounts.find((s) => s.id === expectedStaffId)
  if (!live || removedStaffIds.has(expectedStaffId) || !isRecordedStaffSessionStillValid(sid, live)) {
    activeSessions.delete(sid)
    return false
  }
  return true
}

function allocateStaffSessionId(
  account: StaffAccountRecord,
  issuedAtMs = Date.now(),
  mfaVerified = false
): string {
  const safeIssuedAtMs = Math.max(issuedAtMs, (revokedStaffBeforeMs.get(account.id) ?? 0) + 1)
  const credTag = computeStaffCredTag(account)
  return buildBoundStaffSessionId({
    staffId: account.id,
    issuedAtMs: safeIssuedAtMs,
    credTag,
    mfaVerified,
  })
}

function registerAllocatedStaffSession(sid: string, staffId: string, fallbackIssuedAtMs = Date.now()): string {
  const parsed = parseStatelessStaffSessionId(sid)
  const issuedAtMs = parsed?.issuedAtMs ?? fallbackIssuedAtMs
  const now = new Date(issuedAtMs)
  activeSessions.set(sid, {
    sid,
    staffId,
    createdAt: now.toISOString(),
    expiresAt: new Date(issuedAtMs + 7 * 86_400_000).toISOString(),
    mfaVerified: Boolean(parsed?.mfaVerified),
  })
  return sid
}

export function createStaffSessionId(staffId: string, options?: { mfaVerified?: boolean }): string {
  const account = staffAccounts.find((s) => s.id === staffId)
  if (!account || removedStaffIds.has(account.id)) {
    throw new Error('Staff account not found.')
  }
  const issuedAtMs = Math.max(Date.now(), (revokedStaffBeforeMs.get(account.id) ?? 0) + 1)
  const sid = allocateStaffSessionId(account, issuedAtMs, Boolean(options?.mfaVerified))
  return registerAllocatedStaffSession(sid, account.id, issuedAtMs)
}

export async function revokeStaffSessionId(sid: string): Promise<void> {
  await runSerializedStaffMutation(async () => {
    let prevMeta = activeSessions.get(sid)
    let prevAlreadyRevoked = revokedSessionIds.has(sid)
    let didMutateSid = false
    try {
      await commitDurableStaffMutation(
        ['revoke_sid', '', '', '', '', sid],
        () => {
          prevMeta = activeSessions.get(sid)
          prevAlreadyRevoked = revokedSessionIds.has(sid)
          activeSessions.delete(sid)
          revokedSessionIds.add(sid)
          didMutateSid = true
        },
        { strict: true }
      )
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutateSid) {
        if (prevMeta) activeSessions.set(sid, prevMeta)
        if (!prevAlreadyRevoked) revokedSessionIds.delete(sid)
      }
      throw err
    }
  })
}

function parseStatelessStaffSessionId(
  sid: string
): { staffId: string; issuedAtMs: number; credTag: string | null; mfaVerified: boolean } | null {
  if (!sid.startsWith('bo_')) return null
  const sepIdx = sid.indexOf('__')
  if (sepIdx <= 3) return null
  const rawStaffId = sid.slice(3, sepIdx)
  const parts = sid.slice(sepIdx + 2).split('_')
  if (parts.length < 2) return null
  const issuedAtMs = Number.parseInt(parts[0] || '', 36)
  if (!Number.isFinite(issuedAtMs) || issuedAtMs <= 0) return null
  const credTag = parts.length >= 3 && /^[a-f0-9]{16}$/i.test(parts[1] || '') ? parts[1]! : null
  const mfaVerified = parts.length >= 4 && parts[3] === 'mfa1'
  try {
    const staffId = decodeURIComponent(rawStaffId)
    return staffId ? { staffId, issuedAtMs, credTag, mfaVerified } : null
  } catch {
    return null
  }
}

export function setBackofficeSessionCookie(res: NextResponse, sid: string): void {
  const nowMs = Date.now()
  const issuedAtMs = parseStatelessStaffSessionId(sid)?.issuedAtMs ?? nowMs
  const expiresAtMs = issuedAtMs + 7 * 86_400_000
  if (expiresAtMs <= nowMs) {
    res.cookies.set(BACKOFFICE_SESSION_COOKIE, '', {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 0,
    })
    return
  }
  const maxAge = Math.max(1, Math.ceil((expiresAtMs - nowMs) / 1000))
  const token = signHmacSessionToken(sid, resolveBackofficeSecret(), expiresAtMs)
  res.cookies.set(BACKOFFICE_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  })
}

export function assertSameOriginMutation(request: Request): NextResponse | null {
  const configuredBackofficeUrl = (
    process.env.NEXT_PUBLIC_BACKOFFICE_URL ||
    process.env.BACKOFFICE_URL ||
    ''
  ).trim()
  if (!isSameOriginRequest(request, { ...process.env, APP_URL: configuredBackofficeUrl })) {
    return NextResponse.json({ ok: false, error: 'Cross-origin request forbidden.' }, { status: 403 })
  }
  return null
}

export async function getServerAuthorizingSessionMeta(): Promise<{
  sid: string
  issuedAtMs: number
  mfaVerified: boolean
} | null> {
  const jar = await cookies()
  const raw = jar.get(BACKOFFICE_SESSION_COOKIE)?.value
  if (!raw) return null
  const sid = verifyHmacSessionToken(raw, resolveBackofficeSecret())
  if (!sid || revokedSessionIds.has(sid)) return null
  const parsed = parseStatelessStaffSessionId(sid)
  if (!parsed || parsed.issuedAtMs <= 0) return null
  return { sid, issuedAtMs: parsed.issuedAtMs, mfaVerified: parsed.mfaVerified }
}

const resolveServerBackofficeViewerCached = cache(
  async (vpnReason: string): Promise<BackofficeViewer> => {
  try {
    await ensureStaffStateHydrated()
  } catch {
    return { authenticated: false, authorized: false, role: 'user', user: null }
  }
  const jar = await cookies()
  const raw = jar.get(BACKOFFICE_SESSION_COOKIE)?.value
  if (!raw) {
    return { authenticated: false, authorized: false, role: 'user', user: null }
  }
  const sid = verifyHmacSessionToken(raw, resolveBackofficeSecret())
  if (!sid || revokedSessionIds.has(sid)) {
    if (sid) activeSessions.delete(sid)
    return { authenticated: false, authorized: false, role: 'user', user: null }
  }
  const meta = activeSessions.get(sid)
  const parsedSid = parseStatelessStaffSessionId(sid)
  let resolvedStaffId: string | null = null
  let issuedAtMs = 0
  if (meta) {
    if (Date.parse(meta.expiresAt) <= Date.now()) {
      activeSessions.delete(sid)
      return { authenticated: false, authorized: false, role: 'user', user: null }
    }
    resolvedStaffId = meta.staffId
    issuedAtMs = parsedSid?.issuedAtMs ?? Date.parse(meta.createdAt)
  } else {
    if (process.env.NODE_ENV === 'production' && !hasDurableStaffStore()) {
      return { authenticated: false, authorized: false, role: 'user', user: null }
    }
    if (!parsedSid) {
      return { authenticated: false, authorized: false, role: 'user', user: null }
    }
    resolvedStaffId = parsedSid.staffId
    issuedAtMs = parsedSid.issuedAtMs
  }
  if (!resolvedStaffId || removedStaffIds.has(resolvedStaffId)) {
    activeSessions.delete(sid)
    return { authenticated: false, authorized: false, role: 'user', user: null }
  }
  const revokedAt = revokedStaffBeforeMs.get(resolvedStaffId)
  if (revokedAt !== undefined && issuedAtMs <= revokedAt) {
    activeSessions.delete(sid)
    return { authenticated: false, authorized: false, role: 'user', user: null }
  }
  const staffAccount = staffAccounts.find((s) => s.id === resolvedStaffId)
  if (!staffAccount) {
    activeSessions.delete(sid)
    return { authenticated: false, authorized: false, role: 'user', user: null }
  }
  if (!parsedSid?.credTag || parsedSid.credTag !== computeStaffCredTag(staffAccount)) {
    activeSessions.delete(sid)
    return { authenticated: false, authorized: false, role: 'user', user: null }
  }
  if (vpnReason === 'tailscale_control_plane_cgnat_asn') {
    const hasVerifiedPasskey = listVerifiedStaffWebAuthnPasskeys(staffAccount).length > 0
    const hasVerifiedPhoneMfa =
      Boolean(staffAccount.phoneE164.trim()) && staffAccount.verifiedPhoneChannels.length > 0
    const hasCompletedMfaSession = Boolean(parsedSid?.mfaVerified ?? meta?.mfaVerified)
    if (
      !hasCompletedMfaSession ||
      (!staffAccount.totpEnabled && !hasVerifiedPasskey && !hasVerifiedPhoneMfa)
    ) {
      return { authenticated: false, authorized: false, role: 'user', user: null }
    }
  }
  const allowlist = String(process.env.BACKOFFICE_SUPERADMIN_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  const effectiveRole: StaffRole = allowlist.includes(staffAccount.email.toLowerCase())
    ? 'superadmin'
    : staffAccount.role
  const authorized =
    effectiveRole === 'support' || effectiveRole === 'admin' || effectiveRole === 'superadmin'
  const liveSnap = getBackofficeSnapshot()
  return {
    authenticated: true,
    authorized,
    role: effectiveRole,
    user: {
      id: staffAccount.id,
      name: staffAccount.name,
      username: staffAccount.username,
      email: staffAccount.email,
      avatarUrl:
        staffAccount.avatarUrl ??
        liveSnap.users.find(
          (u) => u.email.toLowerCase() === staffAccount.email.toLowerCase()
        )?.avatarUrl ??
        null,
      mustChangePassword: staffAccount.mustChangePassword,
      totpIssuer: staffAccount.totpIssuer,
      totpOtpAuthUri: staffAccount.totpEnabled ? '' : buildBackofficeTotpUri(staffAccount),
      passkeys: listVerifiedStaffWebAuthnPasskeys(staffAccount).map((pk) => ({
        id: pk.id,
        label: pk.label,
        createdAt: pk.createdAt,
        credentialId: pk.credentialId,
      })),
      totpEnabled: staffAccount.totpEnabled,
      recoveryCodesRemaining: staffAccount.recoveryCodeHashes.length,
      phoneE164: staffAccount.phoneE164,
      verifiedPhoneChannels: staffAccount.verifiedPhoneChannels,
    },
  }
}
)

export async function getServerBackofficeViewer(options?: {
  vpnReason?: string
}): Promise<BackofficeViewer> {
  return resolveServerBackofficeViewerCached(options?.vpnReason ?? '')
}
`,
    ],
    [
      'apps/backoffice/proxy.ts',
      `import { NextResponse, type NextRequest } from 'next/server'
import { evaluateBackofficeVpnAccessAsync } from '@/lib/vpn-access'

const VPN_EXEMPT_PREFIXES = [
  '/_next/',
  '/api/health',
  '/health',
  '/vpn-required',
  '/terms',
  '/privacy',
  '/robots.txt',
  '/sitemap.xml',
  '/manifest.webmanifest',
  '/favicon.ico',
] as const

export function isVpnExemptPath(pathname: string): boolean {
  return VPN_EXEMPT_PREFIXES.some((prefix) =>
    prefix.endsWith('/')
      ? pathname.startsWith(prefix)
      : pathname === prefix || pathname.startsWith(\`\${prefix}/\`)
  )
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl
  if (isVpnExemptPath(pathname)) {
    return NextResponse.next()
  }

  const verdict = await evaluateBackofficeVpnAccessAsync({
    url: request.url,
    headers: request.headers,
  })
  if (verdict.allowed) {
    return NextResponse.next()
  }

  if (pathname.startsWith('/api/')) {
    return NextResponse.json(
      {
        ok: false,
        error: 'vpn_required',
        message: 'Backoffice access requires an authorized private VPN connection.',
      },
      {
        status: 403,
        headers: {
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex, nofollow, noarchive',
        },
      }
    )
  }

  const rewriteUrl = request.nextUrl.clone()
  rewriteUrl.pathname = '/vpn-required'
  return NextResponse.rewrite(rewriteUrl, {
    status: 403,
    headers: {
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
    },
  })
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
`,
    ],
    [
      'apps/backoffice/components/feedback-action-dialog.tsx',
      `"use client"

import * as React from 'react'
import { Alert, AlertDescription, AlertTitle } from '@workspace/ui/components/alert'
import { Button } from '@workspace/ui/components/button'
import { Dialog } from '@workspace/ui/components/dialog'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import { Textarea } from '@workspace/ui/components/textarea'
import { cn } from '@workspace/ui/lib/utils'
import { BRAND_NAME } from '@/lib/site-config'

type FeedbackCategory = 'idea' | 'question' | 'bug' | 'praise'

const CATEGORY_OPTIONS: readonly { id: FeedbackCategory; label: string }[] = [
  { id: 'idea', label: 'Idea' },
  { id: 'question', label: 'Question' },
  { id: 'bug', label: 'Bug' },
  { id: 'praise', label: 'Praise' },
]

export interface FeedbackActionLinkProps {
  className?: string
  label?: string
  defaultEmail?: string
  surface?: string
}

export function FeedbackActionLink({
  className,
  label = 'Feedback',
  defaultEmail = '',
  surface = 'backoffice-footer',
}: FeedbackActionLinkProps) {
  const [open, setOpen] = React.useState(false)
  const [category, setCategory] = React.useState<FeedbackCategory>('idea')
  const [message, setMessage] = React.useState('')
  const [email, setEmail] = React.useState(defaultEmail)
  const [emailEdited, setEmailEdited] = React.useState(false)
  const [submitting, setSubmitting] = React.useState(false)
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null)
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null)

  const resolvedEmail = emailEdited ? email : email || defaultEmail
  const messageId = React.useId()
  const emailId = React.useId()

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = message.trim()
    if (trimmed.length < 3) {
      setErrorMsg('Please share at least a few words of feedback.')
      return
    }

    setSubmitting(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const pagePath =
        typeof window !== 'undefined'
          ? \`\${window.location.pathname}\${window.location.hash}\`
          : '/'
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          category,
          message: trimmed,
          email: resolvedEmail.trim(),
          pagePath,
          surface,
        }),
      })

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
      }

      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || 'Could not send feedback right now. Please try again.')
        return
      }

      setSuccessMsg(\`Thank you! Your feedback has been sent to the \${BRAND_NAME} team.\`)
      setMessage('')
    } catch {
      setErrorMsg('Network error while sending feedback. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <a
        href="#feedback"
        onClick={(event) => {
          event.preventDefault()
          setErrorMsg(null)
          setSuccessMsg(null)
          setOpen(true)
        }}
        className={cn(
          'underline-offset-4 transition-colors hover:text-foreground hover:underline',
          className
        )}
      >
        {label}
      </a>

      <Dialog
        open={open}
        onOpenChange={setOpen}
        className="max-h-[min(90svh,calc(100vh-2rem))] overflow-y-auto overflow-x-hidden sm:max-w-md"
      >
        <div className="grid gap-4">
          <div className="grid gap-1">
            <h2 className="font-heading text-lg font-semibold text-foreground">Send Feedback</h2>
            <p className="text-xs text-muted-foreground">
              Tell us what works well, what felt confusing, or what you wish {BRAND_NAME} could improve next.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="grid gap-4">
            <div className="grid gap-2">
              <span className="text-xs font-medium text-muted-foreground">Topic</span>
              <div className="flex flex-wrap gap-2">
                {CATEGORY_OPTIONS.map((item) => (
                  <Button
                    key={item.id}
                    type="button"
                    size="sm"
                    variant={category === item.id ? 'default' : 'outline'}
                    onClick={() => setCategory(item.id)}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor={messageId} className="min-h-5">
                Your message
              </Label>
              <Textarea
                id={messageId}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Share your idea, question, or experience..."
                rows={4}
                maxLength={2000}
                required
              />
            </div>

            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor={emailId} className="min-h-5">
                Email
              </Label>
              <Input
                id={emailId}
                type="email"
                value={resolvedEmail}
                onChange={(event) => {
                  setEmailEdited(true)
                  setEmail(event.target.value)
                }}
                placeholder="Optional follow-up email, e.g. you@example.com"
                maxLength={254}
              />
            </div>

            {errorMsg && (
              <Alert variant="destructive">
                <AlertTitle>Could not send feedback</AlertTitle>
                <AlertDescription>{errorMsg}</AlertDescription>
              </Alert>
            )}

            {successMsg && (
              <Alert>
                <AlertTitle>Feedback sent</AlertTitle>
                <AlertDescription>{successMsg}</AlertDescription>
              </Alert>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
                Close
              </Button>
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting ? 'Sending...' : 'Send Feedback'}
              </Button>
            </div>
          </form>
        </div>
      </Dialog>
    </>
  )
}
`,
    ],
    [
      'apps/backoffice/components/site-legal-footer.tsx',
      `"use client"

import * as React from 'react'
import Link from 'next/link'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Dialog } from '@workspace/ui/components/dialog'
import { cn } from '@workspace/ui/lib/utils'
import { FeedbackActionLink } from '@/components/feedback-action-dialog'
import {
  APP_VERSION,
  resolveDocsUrl,
  resolveRuntimeStageLabel,
  resolveStatusUrl,
  resolveSupportUrl,
  SITE_NAME,
  type RuntimeStageLabel,
} from '@/lib/site-config'

export interface SiteLegalFooterProps {
  variant?: 'standalone' | 'dashboard'
  stage?: RuntimeStageLabel
  stageLabel?: RuntimeStageLabel
  defaultEmail?: string
  surface?:
    | 'backoffice-console'
    | 'backoffice-footer'
    | 'backoffice-legal'
    | 'backoffice-error'
  className?: string
}

function subscribeNoop(): () => void {
  return () => {}
}

function useFooterStage(explicitStage?: RuntimeStageLabel): RuntimeStageLabel {
  const serverFallback = explicitStage ?? resolveRuntimeStageLabel()
  return React.useSyncExternalStore(
    subscribeNoop,
    () => {
      if (explicitStage) return explicitStage
      return typeof window !== 'undefined'
        ? resolveRuntimeStageLabel(window.location.hostname)
        : serverFallback
    },
    () => serverFallback
  )
}

export function SiteLegalFooter({
  variant = 'standalone',
  stage,
  stageLabel,
  defaultEmail = '',
  surface,
  className,
}: SiteLegalFooterProps) {
  const year = new Date().getFullYear()
  const isDashboard = variant === 'dashboard'
  const resolvedStage = useFooterStage(stage ?? stageLabel)
  const resolvedSurface =
    surface ?? (isDashboard ? 'backoffice-console' : 'backoffice-footer')
  const [cookieOpen, setCookieOpen] = React.useState(false)
  const [preferencesEnabled, setPreferencesEnabled] = React.useState(false)

  React.useEffect(() => {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    if (cookieOpen) {
      root.style.setProperty('--eggy-cookie-clearance', '16rem')
    } else {
      root.style.removeProperty('--eggy-cookie-clearance')
    }
    return () => {
      root.style.removeProperty('--eggy-cookie-clearance')
    }
  }, [cookieOpen])

  function saveCookieChoice(preferences: boolean) {
    if (typeof document !== 'undefined') {
      const val = \`v1.p\${preferences ? '1' : '0'}.a0.\${Math.floor(Date.now() / 1000)}\`
      const secure =
        typeof window !== 'undefined' && window.location.protocol === 'https:'
          ? '; Secure'
          : ''
      document.cookie = \`eggy_cookie_consent=\${val}; Path=/; Max-Age=31536000; SameSite=Lax\${secure}\`
    }
    setPreferencesEnabled(preferences)
    setCookieOpen(false)
  }

  return (
    <footer
      className={cn(
        'mt-auto mb-(--eggy-cookie-clearance,0px) w-full shrink-0 border-t text-xs text-muted-foreground transition-[margin-bottom] duration-150',
        isDashboard ? 'bg-background/60 px-4 py-3 md:rounded-b-xl' : 'py-4',
        className
      )}
    >
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-x-4 gap-y-2',
          isDashboard ? 'w-full' : 'mx-auto w-full max-w-6xl px-4 sm:px-6'
        )}
      >
        <span>
          &copy; {year} {SITE_NAME}. All rights reserved.{' '}
          <span className="whitespace-nowrap">&mdash; {APP_VERSION}</span>
        </span>
        <nav aria-label="Legal and surfaces" className="flex flex-wrap items-center gap-3">
          <a
            href={resolveDocsUrl('/', resolvedStage)}
            target="_blank"
            rel="noopener noreferrer"
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            Docs
          </a>
          <a
            href={resolveSupportUrl('/', resolvedStage)}
            target="_blank"
            rel="noopener noreferrer"
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            Support
          </a>
          <a
            href={resolveStatusUrl('/', resolvedStage)}
            target="_blank"
            rel="noopener noreferrer"
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            Status
          </a>
          <Link
            href="/terms"
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            Terms of Service
          </Link>
          <Link
            href="/privacy"
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            Privacy Policy
          </Link>
          <FeedbackActionLink
            defaultEmail={defaultEmail}
            surface={resolvedSurface}
          />
          <a
            href="#cookie-preferences"
            aria-label="Cookie preferences"
            onClick={(event) => {
              event.preventDefault()
              setCookieOpen(true)
            }}
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            Cookie
          </a>
        </nav>
      </div>
      <Dialog
        open={cookieOpen}
        modal={false}
        showOverlay={false}
        className="fixed right-4 bottom-4 z-40 w-full max-w-sm rounded-2xl border border-border bg-popover p-4 text-xs text-popover-foreground shadow-lg sm:right-6 sm:bottom-6"
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">Cookie Confirmation</span>
            <Badge variant="secondary">Privacy First</Badge>
          </div>
          <p className="text-muted-foreground">
            Strictly necessary session cookies stay active for security. Optional UI preferences default to off.
          </p>
          <div className="flex items-center justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setCookieOpen(false)}>
              Cancel
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => saveCookieChoice(false)}>
              Essential Only
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => saveCookieChoice(!preferencesEnabled)}
            >
              Save Preferences
            </Button>
          </div>
        </div>
      </Dialog>
    </footer>
  )
}
`,
    ],
    [
      'apps/backoffice/components/backoffice-standalone-header.tsx',
      `"use client"

import * as React from 'react'
import { Moon, Sun } from '${iconImport}'
import { Button } from '@workspace/ui/components/button'
import { resolveMainLandingUrl, SITE_NAME } from '@/lib/site-config'

export function BackofficeStandaloneHeader() {
  const [theme, setTheme] = React.useState<'dark' | 'light'>(${JSON.stringify(defaultTheme)})

  React.useEffect(() => {
    setTheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light')
  }, [])

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    document.documentElement.classList.toggle('dark', next === 'dark')
  }

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <a
          href={resolveMainLandingUrl()}
          title="Back to Landing Page"
          className="flex items-center gap-2.5 font-semibold text-foreground"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
            ${brandInitial}
          </span>
          <span className="truncate">{SITE_NAME}</span>
        </a>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Toggle color theme"
          onClick={toggleTheme}
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </div>
    </header>
  )
}
`,
    ],
    [
      'apps/backoffice/components/backoffice-right-sidebar.tsx',
      `"use client"

import * as React from 'react'
import { Bell, Bot, CheckCheck, PanelRightClose } from '${iconImport}'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Separator } from '@workspace/ui/components/separator'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarProvider,
  useSidebar,
} from '@workspace/ui/components/sidebar'

interface NotificationItem {
  id: string
  title: string
  message: string
  read: boolean
}

interface RightRailContextValue {
  activePanel: 'notifications' | 'chat'
  setActivePanel: (panel: 'notifications' | 'chat') => void
  unreadCount: number
  notifications: NotificationItem[]
  markAllRead: () => void
}

const RightRailContext = React.createContext<RightRailContextValue | null>(null)

export function MobileRightActivityTrigger() {
  const ctx = React.useContext(RightRailContext)
  const { toggleSidebar } = useSidebar()
  const unread = ctx?.unreadCount ?? 0
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label="Notifications and AI Chat"
      className="relative md:hidden"
      onClick={() => {
        ctx?.setActivePanel('notifications')
        toggleSidebar()
      }}
    >
      <Bot className="h-4 w-4 text-primary" />
      {unread > 0 ? (
        <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
          {unread > 99 ? '99+' : unread}
        </span>
      ) : null}
    </Button>
  )
}

function BackofficeRightSidebarRail() {
  const ctx = React.useContext(RightRailContext)
  const { open, setOpen } = useSidebar()
  const panel = ctx?.activePanel ?? 'notifications'
  const notifications = ctx?.notifications ?? []
  const unread = ctx?.unreadCount ?? 0

  return (
    <Sidebar side="right" variant="inset" collapsible="icon">
      <SidebarHeader className="flex flex-row items-center justify-between gap-2 border-b border-sidebar-border p-2">
        <Button
          type="button"
          variant={open && panel === 'notifications' ? 'secondary' : 'ghost'}
          size={open ? 'sm' : 'icon'}
          aria-label="Notifications"
          className="relative"
          onClick={() => {
            ctx?.setActivePanel('notifications')
            setOpen(true)
          }}
        >
          <Bell className="h-4 w-4" />
          {open ? <span>Notifications</span> : null}
          {unread > 0 && !open ? (
            <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-primary" />
          ) : null}
        </Button>
        {open ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Collapse activity sidebar"
            onClick={() => setOpen(false)}
          >
            <PanelRightClose className="h-4 w-4" />
          </Button>
        ) : null}
      </SidebarHeader>

      <SidebarContent className="min-h-0 flex-1 overflow-y-auto p-3">
        {!open ? null : panel === 'notifications' ? (
          <div className="grid min-w-0 grid-cols-1 gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">Staff Alerts</span>
              {unread > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => ctx?.markAllRead()}
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark read
                </Button>
              ) : null}
            </div>
            {notifications.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-border bg-card p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">{item.title}</span>
                  {!item.read ? <Badge>New</Badge> : null}
                </div>
                <p className="mt-1 text-muted-foreground">{item.message}</p>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-center">
            <Bot className="h-8 w-8 text-primary" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">AI Operations Chat</p>
              <p className="text-xs text-muted-foreground">
                AI assistant triage and audit query chatbox is ready for your AI provider keys.
              </p>
            </div>
            <Badge variant="outline">Soon</Badge>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => ctx?.setActivePanel('notifications')}
            >
              Back to Notifications
            </Button>
          </div>
        )}
      </SidebarContent>

      <Separator />

      <SidebarFooter className="p-2">
        <Button
          type="button"
          variant={open && panel === 'chat' ? 'secondary' : 'ghost'}
          size={open ? 'sm' : 'icon'}
          aria-label="AI Chat (Coming Soon)"
          className={open ? 'w-full justify-between' : ''}
          onClick={() => {
            ctx?.setActivePanel('chat')
            setOpen(true)
          }}
        >
          <span className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-primary" />
            {open ? <span>AI Chat</span> : null}
          </span>
          {open ? <Badge variant="outline">Soon</Badge> : null}
        </Button>
      </SidebarFooter>
    </Sidebar>
  )
}

export function BackofficeRightSidebarBoundary({
  initialNotifications,
  children,
}: {
  initialNotifications: NotificationItem[]
  children: React.ReactNode
}) {
  const [activePanel, setActivePanel] = React.useState<'notifications' | 'chat'>('notifications')
  const [notifications, setNotifications] = React.useState(initialNotifications)
  const unreadCount = notifications.filter((n) => !n.read).length

  const value = React.useMemo<RightRailContextValue>(
    () => ({
      activePanel,
      setActivePanel,
      unreadCount,
      notifications,
      markAllRead: () => setNotifications((prev) => prev.map((n) => ({ ...n, read: true }))),
    }),
    [activePanel, unreadCount, notifications]
  )

  return (
    <RightRailContext.Provider value={value}>
      <SidebarProvider defaultOpen={false}>
        {children}
        <BackofficeRightSidebarRail />
      </SidebarProvider>
    </RightRailContext.Provider>
  )
}
`,
    ],
    [
      'apps/backoffice/components/backoffice-vpn-required-card.tsx',
      `"use client"

import * as React from 'react'
import { ShieldCheck } from '${iconImport}'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { BackofficeStandaloneHeader } from '@/components/backoffice-standalone-header'
import { SiteLegalFooter } from '@/components/site-legal-footer'
import { consumeOwnerSetupFromWindow } from '@/lib/owner-onboarding-handoff'
import { SITE_NAME } from '@/lib/site-config'

export function BackofficeVpnRequiredCard({
  maskedClientIp,
}: {
  maskedClientIp?: string | null
}) {
  React.useEffect(() => {
    consumeOwnerSetupFromWindow()
  }, [])

  return (
    <div className="flex min-h-svh flex-col bg-background">
      <BackofficeStandaloneHeader />
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-12">
        <Card>
          <CardHeader>
            <Badge variant="destructive" className="w-fit">
              <ShieldCheck className="h-3.5 w-3.5" />
              HTTP 403 · VPN Gate
            </Badge>
            <CardTitle>Private VPN Access Only</CardTitle>
            <CardDescription>
              {SITE_NAME} blocks public internet traffic. Connect your private VPN client first, then reload this page.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid min-w-0 grid-cols-1 gap-3 text-xs text-muted-foreground">
            {maskedClientIp ? (
              <p>
                Observed client IP: <span className="font-mono text-foreground">{maskedClientIp}</span>
              </p>
            ) : null}
            <div className="grid min-w-0 grid-cols-1 gap-1.5 rounded-xl border border-border bg-muted/30 p-3">
              <p className="font-medium text-foreground">Option 1 · Tailscale ($0 Serverless — Zero Exit Node Required)</p>
              <p>1. Open the Tailscale app on this device and click Connect (or run tailscale up in terminal).</p>
              <p>2. Each device OS (macOS, iOS, Windows, Linux, Android) is verified independently with CGNAT/NAT64 support; click Retry Connection once connected.</p>
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-1.5 rounded-xl border border-border bg-muted/30 p-3">
              <p className="font-medium text-foreground">Option 2 · WireGuard / Corporate VPN</p>
              <p>1. Open the WireGuard app, select your team tunnel (.conf), and click Activate.</p>
              <p>2. Ensure your VPN egress IP is listed in BACKOFFICE_VPN_ALLOWED_IPS or BACKOFFICE_VPN_ALLOWED_CIDRS.</p>
            </div>
          </CardContent>
          <CardFooter className="flex justify-end border-t border-border pt-4">
            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (typeof window !== 'undefined') window.location.reload()
              }}
            >
              Retry Connection
            </Button>
          </CardFooter>
        </Card>
      </main>
      <SiteLegalFooter variant="standalone" />
    </div>
  )
}
`,
    ],
    [
      'apps/backoffice/components/backoffice-login-shell.tsx',
      `"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, Check, Copy, Fingerprint, KeyRound, ShieldCheck, Smartphone } from '${iconImport}'
import { Alert, AlertDescription, AlertTitle } from '@workspace/ui/components/alert'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import { Separator } from '@workspace/ui/components/separator'
import { BackofficeStandaloneHeader } from '@/components/backoffice-standalone-header'
import { SiteLegalFooter } from '@/components/site-legal-footer'
import type { PhoneOtpChannel } from '@/lib/backoffice-types'
import {
  consumeOwnerSetupFromWindow,
  copyTextToClipboard,
} from '@/lib/owner-onboarding-handoff'
import { SITE_NAME } from '@/lib/site-config'

function GoogleBrandIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z" />
    </svg>
  )
}

export function BackofficeLoginShell({
  nextPath = '/',
  passwordResetSuccess = false,
}: {
  nextPath?: string
  passwordResetSuccess?: boolean
}) {
  const router = useRouter()
  const [identifier, setIdentifier] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)
  const [passkeySubmitting, setPasskeySubmitting] = React.useState(false)
  const [oauthRedirecting, setOauthRedirecting] = React.useState(false)
  const [sendingPhoneOtp, setSendingPhoneOtp] = React.useState(false)
  const [mfaRequired, setMfaRequired] = React.useState(false)

  React.useEffect(() => {
    const resetRedirect = () => setOauthRedirecting(false)
    window.addEventListener('pageshow', resetRedirect)
    const params = new URLSearchParams(window.location.search)
    if (params.get('mfa') === '1') {
      setMfaRequired(true)
    }
    return () => window.removeEventListener('pageshow', resetRedirect)
  }, [])

  const anyAuthBusy = submitting || passkeySubmitting || oauthRedirecting
  const anyMfaBusy = submitting || passkeySubmitting || sendingPhoneOtp
  const [mfaMode, setMfaMode] = React.useState<'totp' | 'phone_otp' | 'recovery_code'>('totp')
  const [mfaChannel, setMfaChannel] = React.useState<PhoneOtpChannel>('whatsapp')
  const [mfaCode, setMfaCode] = React.useState('')
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null)
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null)
  const [onboardingTempPassword, setOnboardingTempPassword] = React.useState<string | null>(null)
  const [copiedTempPassword, setCopiedTempPassword] = React.useState(false)

  React.useEffect(() => {
    const setup = consumeOwnerSetupFromWindow()
    if (!setup) return
    let cancelled = false
    queueMicrotask(() => {
      if (cancelled) return
      setIdentifier(setup.email)
      setPassword(setup.tempPassword)
      setOnboardingTempPassword(setup.tempPassword)
      if (setup.fromHash) {
        void copyTextToClipboard(setup.tempPassword).then((ok) => {
          if (!cancelled && ok) setCopiedTempPassword(true)
        })
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  async function handleCopyOnboardingPassword() {
    if (!onboardingTempPassword) return
    const ok = await copyTextToClipboard(onboardingTempPassword)
    if (ok) {
      setCopiedTempPassword(true)
      setStatusMessage('Temporary password copied to clipboard.')
    }
  }

  const googleHref =
    nextPath && nextPath !== '/'
      ? \`/api/auth/google?next=\${encodeURIComponent(nextPath)}\`
      : '/api/auth/google'

  function toBase64Url(buf: ArrayBuffer | Uint8Array): string {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
    let bin = ''
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]!)
    return btoa(bin).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/g, '')
  }

  function fromBase64Url(str: string): Uint8Array<ArrayBuffer> {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4)
    const bin = atob(padded)
    const out = new Uint8Array(new ArrayBuffer(bin.length))
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
    return out
  }

  async function handlePasskeySignIn() {
    if (passkeySubmitting || submitting) return
    setPasskeySubmitting(true)
    setErrorMessage(null)
    try {
      const cleanIdentifier = identifier.trim() || undefined
      let payload: Record<string, unknown> = { identifier: cleanIdentifier }
      if (typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined' && navigator.credentials?.get) {
        const optRes = await fetch('/api/auth/passkey-options', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: cleanIdentifier }),
        })
        const optData = (await optRes.json().catch(() => ({}))) as {
          ok?: boolean
          challenge?: string
          rpId?: string
          allowCredentials?: Array<{ id: string; type: 'public-key' }>
          error?: string
        }
        if (!optRes.ok || !optData.ok || !optData.challenge) {
          setErrorMessage(optData.error || 'Unable to initialize Passkey sign-in.')
          return
        }
        const credential = (await navigator.credentials.get({
          publicKey: {
            challenge: fromBase64Url(optData.challenge),
            rpId: optData.rpId || window.location.hostname,
            userVerification: 'required',
            allowCredentials: (optData.allowCredentials || []).map((c) => ({
              id: fromBase64Url(c.id),
              type: 'public-key' as const,
            })),
          },
        })) as PublicKeyCredential | null
        const assertion = credential?.response as AuthenticatorAssertionResponse | undefined
        if (!credential || !assertion) {
          setErrorMessage(
            'Passkey prompt was cancelled. For legacy non-discoverable security keys, sign in with Password and verify your Passkey at MFA step-up, then enroll a discoverable Passkey in Account Security.'
          )
          return
        }
        payload = {
          identifier: cleanIdentifier,
          credentialId: credential.id,
          authenticatorData: toBase64Url(assertion.authenticatorData),
          clientDataJSON: toBase64Url(assertion.clientDataJSON),
          signature: toBase64Url(assertion.signature),
        }
      }
      const res = await fetch('/api/auth/passkey', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setErrorMessage(data.error || 'Passkey sign-in failed.')
        return
      }
      router.replace(nextPath)
      router.refresh()
    } catch {
      setErrorMessage(
        'Passkey authentication could not be completed. For legacy non-discoverable security keys, sign in with Password and verify your Passkey at MFA step-up, then enroll a discoverable Passkey in Account Security.'
      )
    } finally {
      setPasskeySubmitting(false)
    }
  }

  async function handlePasswordSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting || passkeySubmitting) return
    setSubmitting(true)
    setErrorMessage(null)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        mfaRequired?: boolean
        error?: string
      }
      if (!res.ok) {
        setErrorMessage(data.error || 'Invalid credentials.')
        return
      }
      if (data.mfaRequired) {
        setMfaRequired(true)
        return
      }
      router.replace(nextPath)
      router.refresh()
    } finally {
      setSubmitting(false)
    }
  }

  async function handleSendPhoneOtp(channel: PhoneOtpChannel) {
    if (anyMfaBusy) return
    setMfaChannel(channel)
    setSendingPhoneOtp(true)
    setErrorMessage(null)
    try {
      const res = await fetch('/api/auth/phone-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        devCode?: string
        error?: string
      }
      const chLabel =
        channel === 'whatsapp' ? 'WhatsApp' : channel === 'telegram' ? 'Telegram' : 'SMS'
      if (res.ok && data.ok) {
        setStatusMessage(
          data.devCode
            ? \`OTP dispatched via \${chLabel} (dev preview: \${data.devCode}).\`
            : \`OTP dispatched via \${chLabel}.\`
        )
      } else {
        setStatusMessage(null)
        setErrorMessage(data.error || \`Unable to dispatch OTP via \${chLabel}.\`)
      }
    } finally {
      setSendingPhoneOtp(false)
    }
  }

  async function handleVerifyMfa(codeValue: string) {
    if (submitting) return
    setSubmitting(true)
    setErrorMessage(null)
    try {
      const res = await fetch('/api/auth/mfa-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: mfaMode, code: codeValue }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setErrorMessage(data.error || 'Invalid verification code.')
        return
      }
      router.replace(nextPath)
      router.refresh()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-svh flex-col bg-background">
      <BackofficeStandaloneHeader />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-12">
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-base font-bold text-primary-foreground">
            ${brandInitial}
          </span>
          <h1 className="text-xl font-semibold tracking-tight">{SITE_NAME}</h1>
          <p className="text-sm text-muted-foreground">
            VPN-restricted operations console for support, admin, and superadmin staff.
          </p>
        </div>

        <Card>
          <CardHeader>
            <Badge variant="secondary" className="w-fit">
              <ShieldCheck className="h-3.5 w-3.5" />
              Staff Access Gate
            </Badge>
            <CardTitle>{mfaRequired ? 'Verify Multi-Factor Code' : 'Sign in to Backoffice'}</CardTitle>
            <CardDescription>
              {mfaRequired
                ? 'Verify using Passkey, 6-digit Authenticator App, WhatsApp / Telegram / SMS OTP, or a backup recovery code.'
                : 'Sign in with a Passkey (default), Google, or your email and password.'}
            </CardDescription>
          </CardHeader>

          <CardContent className="grid min-w-0 grid-cols-1 gap-4">
            {passwordResetSuccess && !mfaRequired ? (
              <Alert>
                <AlertTitle>Password updated</AlertTitle>
                <AlertDescription>
                  Sign in with your new password or Passkey below.
                </AlertDescription>
              </Alert>
            ) : null}

            {errorMessage ? (
              <Alert variant="destructive">
                <AlertTitle>Authentication error</AlertTitle>
                <AlertDescription>{errorMessage}</AlertDescription>
              </Alert>
            ) : null}

            {statusMessage ? (
              <Alert>
                <AlertTitle>Verification notice</AlertTitle>
                <AlertDescription>{statusMessage}</AlertDescription>
              </Alert>
            ) : null}

            {onboardingTempPassword && !mfaRequired ? (
              <Alert>
                <KeyRound className="h-4 w-4" />
                <AlertTitle>First-time owner credentials ready</AlertTitle>
                <AlertDescription className="grid min-w-0 grid-cols-1 gap-2">
                  <span>
                    Email and temporary password were auto-filled from your onboarding link.
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-fit"
                    onClick={() => void handleCopyOnboardingPassword()}
                  >
                    {copiedTempPassword ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedTempPassword
                      ? 'Copied Temporary Password'
                      : 'Copy Temporary Password'}
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}

            {!mfaRequired ? (
              <div className="grid min-w-0 grid-cols-1 gap-3">
                {/* #1 DEFAULT SIGN-IN METHOD: Passkey (PRIMARY color) */}
                <Button
                  type="button"
                  variant="default"
                  className="w-full"
                  disabled={anyAuthBusy}
                  onClick={() => void handlePasskeySignIn()}
                >
                  <Fingerprint className="h-4 w-4" />
                  {passkeySubmitting ? 'Waiting for Passkey...' : 'Sign in with a Passkey'}
                </Button>

                {/* #2 DEFAULT SIGN-IN METHOD: Google (NON-primary outline) */}
                <a
                  href={googleHref}
                  aria-disabled={anyAuthBusy || undefined}
                  tabIndex={anyAuthBusy ? -1 : undefined}
                  className={anyAuthBusy ? 'pointer-events-none block w-full opacity-50' : 'block w-full'}
                  onClick={(e) => {
                    if (anyAuthBusy) {
                      e.preventDefault()
                      return
                    }
                    setOauthRedirecting(true)
                  }}
                >
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    disabled={anyAuthBusy}
                  >
                    <GoogleBrandIcon className="h-4 w-4" />
                    {oauthRedirecting ? 'Redirecting to Google...' : 'Continue with Google'}
                  </Button>
                </a>

                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <Separator className="flex-1" />
                  <span>or continue with email &amp; password</span>
                  <Separator className="flex-1" />
                </div>

                {/* #3 DEFAULT SIGN-IN METHOD: Email + Password (NON-primary secondary submit) */}
                <form
                  onSubmit={(e) => void handlePasswordSubmit(e)}
                  className="grid min-w-0 grid-cols-1 gap-4"
                >
                  <div className="grid min-w-0 content-start gap-1.5">
                    <Label htmlFor="backoffice-identifier" className="min-h-5">
                      Email or username
                    </Label>
                    <Input
                      id="backoffice-identifier"
                      type="text"
                      autoComplete="username webauthn"
                      required
                      disabled={anyAuthBusy}
                      placeholder="ops@acme.example"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                    />
                  </div>
                  <div className="grid min-w-0 content-start gap-1.5">
                    <div className="flex min-h-5 items-center justify-between gap-2">
                      <Label htmlFor="backoffice-password" className="min-h-5">
                        Password
                      </Label>
                      <Link
                        href="/forgot"
                        aria-disabled={anyAuthBusy || undefined}
                        tabIndex={anyAuthBusy ? -1 : undefined}
                        className={
                          anyAuthBusy
                            ? 'pointer-events-none text-xs font-medium text-primary opacity-50'
                            : 'text-xs font-medium text-primary underline-offset-4 hover:underline'
                        }
                      >
                        Forgot password?
                      </Link>
                    </div>
                    <Input
                      id="backoffice-password"
                      type="password"
                      autoComplete="current-password"
                      required
                      disabled={anyAuthBusy}
                      placeholder="Enter staff password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>

                  <Button
                    type="submit"
                    variant="secondary"
                    disabled={anyAuthBusy}
                    className="w-full"
                  >
                    {submitting ? 'Signing in...' : 'Continue to Backoffice'}
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </form>
              </div>
            ) : (
              <div className="grid min-w-0 grid-cols-1 gap-4">
                <Button
                  type="button"
                  variant="default"
                  className="w-full"
                  disabled={anyMfaBusy}
                  onClick={() => void handlePasskeySignIn()}
                >
                  <Fingerprint className="h-4 w-4" />
                  Verify with Passkey
                </Button>

                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={mfaMode === 'totp' ? 'secondary' : 'outline'}
                    disabled={anyMfaBusy}
                    onClick={() => setMfaMode('totp')}
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                    Authenticator (2FA)
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={mfaMode === 'phone_otp' ? 'secondary' : 'outline'}
                    disabled={anyMfaBusy}
                    onClick={() => setMfaMode('phone_otp')}
                  >
                    WhatsApp / Telegram / SMS
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={mfaMode === 'recovery_code' ? 'secondary' : 'outline'}
                    disabled={anyMfaBusy}
                    onClick={() => setMfaMode('recovery_code')}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Recovery Code
                  </Button>
                </div>

                {mfaMode === 'phone_otp' ? (
                  <div className="flex flex-wrap gap-2">
                    {(['whatsapp', 'telegram', 'sms'] as const).map((ch) => (
                      <Button
                        key={ch}
                        type="button"
                        size="sm"
                        variant={mfaChannel === ch ? 'secondary' : 'outline'}
                        disabled={anyMfaBusy}
                        onClick={() => void handleSendPhoneOtp(ch)}
                      >
                        {ch === 'whatsapp' ? 'WhatsApp' : ch === 'telegram' ? 'Telegram' : 'SMS'}
                      </Button>
                    ))}
                  </div>
                ) : null}

                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void handleVerifyMfa(mfaCode)
                  }}
                  className="grid min-w-0 grid-cols-1 gap-3"
                >
                  <div className="grid min-w-0 content-start gap-1.5">
                    <Label htmlFor="backoffice-mfa-code" className="min-h-5">
                      {mfaMode === 'recovery_code'
                        ? 'Backup recovery code'
                        : mfaMode === 'phone_otp'
                          ? '6-digit WhatsApp / Telegram / SMS OTP'
                          : '6-digit Authenticator code'}
                    </Label>
                    <Input
                      id="backoffice-mfa-code"
                      inputMode={mfaMode === 'recovery_code' ? 'text' : 'numeric'}
                      autoComplete="one-time-code"
                      required
                      disabled={anyMfaBusy}
                      placeholder={mfaMode === 'recovery_code' ? 'XXXXX-XXXXX' : '123456'}
                      value={mfaCode}
                      onChange={(e) => {
                        const next = e.target.value
                        setMfaCode(next)
                        if (mfaMode !== 'recovery_code' && /^\\d{6}$/.test(next)) {
                          void handleVerifyMfa(next)
                        }
                      }}
                    />
                  </div>
                  <Button type="submit" variant="secondary" disabled={anyMfaBusy} className="w-full">
                    {submitting ? 'Verifying...' : 'Verify & Enter'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={anyMfaBusy}
                    onClick={() => {
                      setMfaRequired(false)
                      setMfaCode('')
                    }}
                  >
                    Cancel
                  </Button>
                </form>
              </div>
            )}
          </CardContent>
        </Card>
      </main>
      <SiteLegalFooter variant="standalone" />
    </div>
  )
}
`,
    ],
    [
      'apps/backoffice/components/backoffice-forgot-reset-shell.tsx',
      `"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { KeyRound, Mail } from '${iconImport}'
import { Alert, AlertDescription, AlertTitle } from '@workspace/ui/components/alert'
import { Button } from '@workspace/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import { BackofficeStandaloneHeader } from '@/components/backoffice-standalone-header'
import { SiteLegalFooter } from '@/components/site-legal-footer'

export function BackofficeForgotResetShell({
  mode,
  token = '',
}: {
  mode: 'forgot' | 'reset'
  token?: string
}) {
  const router = useRouter()
  const [email, setEmail] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)
  const [notice, setNotice] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const endpoint = mode === 'forgot' ? '/api/auth/forgot' : '/api/auth/reset'
      const payload = mode === 'forgot' ? { email: email.trim() } : { token, password }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setError(data.error || 'Request could not be completed.')
        return
      }
      if (mode === 'forgot') {
        setNotice('If that staff account exists, a password reset link has been sent.')
      } else {
        router.replace('/login?reset=1')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-svh flex-col bg-background">
      <BackofficeStandaloneHeader />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {mode === 'forgot' ? 'Forgot your password?' : 'Set a new password'}
            </CardTitle>
            <CardDescription>
              {mode === 'forgot'
                ? 'Enter your staff email to receive a password reset link.'
                : 'Choose a strong password (at least 8 characters) for your staff account.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid min-w-0 grid-cols-1 gap-4">
            {notice ? (
              <Alert>
                <AlertTitle>Reset link sent</AlertTitle>
                <AlertDescription>{notice}</AlertDescription>
              </Alert>
            ) : null}
            {error ? (
              <Alert variant="destructive">
                <AlertTitle>Unable to continue</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="grid min-w-0 grid-cols-1 gap-4"
            >
              {mode === 'forgot' ? (
                <div className="grid min-w-0 content-start gap-1.5">
                  <Label htmlFor="bo-forgot-email" className="min-h-5">
                    Staff email
                  </Label>
                  <Input
                    id="bo-forgot-email"
                    type="email"
                    required
                    placeholder="ops@acme.example"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              ) : (
                <div className="grid min-w-0 content-start gap-1.5">
                  <Label htmlFor="bo-reset-password" className="min-h-5">
                    New password
                  </Label>
                  <Input
                    id="bo-reset-password"
                    type="password"
                    required
                    minLength={8}
                    placeholder="At least 8 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
              )}
              <Button type="submit" disabled={submitting} className="w-full">
                {mode === 'forgot' ? <Mail className="h-4 w-4" /> : <KeyRound className="h-4 w-4" />}
                {submitting
                  ? 'Processing...'
                  : mode === 'forgot'
                    ? 'Send Reset Link'
                    : 'Update Password'}
              </Button>
              <Link href="/login" className="text-center text-xs text-muted-foreground hover:text-foreground">
                Back to Sign In
              </Link>
            </form>
          </CardContent>
        </Card>
      </main>
      <SiteLegalFooter variant="standalone" />
    </div>
  )
}
`,
    ],
    [
      'apps/backoffice/components/views/overview-tab.tsx',
      `"use client"

import { Badge } from '@workspace/ui/components/badge'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import type { BackofficeSnapshot } from '@/lib/backoffice-types'

export function OverviewTab({ data }: { data: BackofficeSnapshot }) {
  const paidUsers = data.users.filter((u) => u.isPaidPlan).length
  const totalRepos = data.users.reduce((sum, u) => sum + u.connectedReposCount, 0)
  const mfaUsers = data.users.filter((u) => u.totpEnabled || u.passkeysCount > 0).length
  const openTickets = data.tickets.filter((t) => t.status !== 'resolved').length

  const kpis = [
    { label: 'Total Users', value: String(data.users.length), note: \`\${paidUsers} paid subscriptions\` },
    { label: 'Connected Repositories', value: String(totalRepos), note: \`\${data.workspaces.length} active workspaces\` },
    { label: 'MFA / Passkey Adoption', value: String(mfaUsers), note: 'Accounts with passkey or 2FA' },
    { label: 'Open Support Tickets', value: String(openTickets), note: \`\${data.incidents.length} recorded incidents\` },
  ]

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <div className="grid min-w-0 grid-cols-1 gap-4 @xl/main:grid-cols-2 @4xl/main:grid-cols-4">
        {kpis.map((item) => (
          <Card key={item.label}>
            <CardHeader>
              <CardDescription>{item.label}</CardDescription>
              <CardTitle className="text-2xl">{item.value}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">{item.note}</CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent Operations Activity</CardTitle>
          <CardDescription>Immutable staff audit trail across authentication, billing, and RBAC.</CardDescription>
          <CardAction>
            <Badge variant="outline">{data.audits.length} events</Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="grid min-w-0 grid-cols-1 gap-2">
          {data.audits.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
              No operations audit events recorded yet — administrative mutations (staff invites, role updates, billing overrides, and emails) will appear here automatically.
            </p>
          ) : (
            data.audits.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-foreground">{entry.action}</p>
                  <p className="text-muted-foreground">
                    {entry.actorEmail} · {entry.target}
                  </p>
                </div>
                <Badge variant="secondary">{new Date(entry.createdAt).toLocaleDateString()}</Badge>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  )
}
`,
    ],
    [
      'apps/backoffice/components/views/users-tab.tsx',
      `"use client"

import * as React from 'react'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import { SelectBox } from '@workspace/ui/components/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@workspace/ui/components/sheet'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@workspace/ui/components/table'
import type { BackofficeUserRow, PaymentStatus, PlanTier, StaffRole } from '@/lib/backoffice-types'

const PAGE_SIZE = 25

export function UsersTab({
  users,
  onUpdateUser,
}: {
  users: BackofficeUserRow[]
  onUpdateUser: (id: string, patch: Partial<BackofficeUserRow>) => void
}) {
  const [query, setQuery] = React.useState('')
  const deferredQuery = React.useDeferredValue(query)
  const [planFilter, setPlanFilter] = React.useState('all')
  const [paymentFilter, setPaymentFilter] = React.useState('all')
  const [roleFilter, setRoleFilter] = React.useState('all')
  const [page, setPage] = React.useState(1)
  const [selectedUserId, setSelectedUserId] = React.useState<string | null>(null)

  const filtered = React.useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    return users.filter((u) => {
      if (planFilter === 'free' && u.isPaidPlan) return false
      if (planFilter === 'paid' && !u.isPaidPlan) return false
      if (paymentFilter !== 'all' && u.paymentStatus !== paymentFilter) return false
      if (roleFilter !== 'all' && u.role !== roleFilter) return false
      if (!q) return true
      return [u.name, u.username, u.email, u.phoneNumber ?? '', u.githubLogin ?? '']
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [users, deferredQuery, planFilter, paymentFilter, roleFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const visible = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
  const selectedUser = users.find((u) => u.id === selectedUserId) ?? null

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Users, Subscriptions &amp; Connected Repositories</CardTitle>
          <CardDescription>
            Inspect signed-up users, verified email and phone contacts, GitHub repositories, Free vs Paid tiers, payment status, remaining subscription days, and RBAC roles.
          </CardDescription>
          <CardAction>
            <Badge variant="outline">
              Showing {visible.length} of {filtered.length}
            </Badge>
          </CardAction>
        </CardHeader>

        <CardContent className="grid min-w-0 grid-cols-1 gap-4">
          <div className="grid min-w-0 grid-cols-1 gap-3 @2xl/main:grid-cols-4">
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="users-search" className="min-h-5">
                Search users, contacts &amp; repos
              </Label>
              <Input
                id="users-search"
                placeholder="Name, @username, email, phone, GitHub..."
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setPage(1)
                }}
              />
            </div>
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="users-plan-filter" className="min-h-5">
                Plan status
              </Label>
              <SelectBox
                id="users-plan-filter"
                value={planFilter}
                onValueChange={(v) => {
                  setPlanFilter(v)
                  setPage(1)
                }}
                options={[
                  { value: 'all', label: 'All plans' },
                  { value: 'paid', label: 'Paid plans' },
                  { value: 'free', label: 'Free tier' },
                ]}
              />
            </div>
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="users-payment-filter" className="min-h-5">
                Payment status
              </Label>
              <SelectBox
                id="users-payment-filter"
                value={paymentFilter}
                onValueChange={(v) => {
                  setPaymentFilter(v)
                  setPage(1)
                }}
                options={[
                  { value: 'all', label: 'All payments' },
                  { value: 'active', label: 'Paid · Active' },
                  { value: 'trialing', label: 'Trialing' },
                  { value: 'past_due', label: 'Past Due' },
                  { value: 'free', label: 'Free Tier' },
                ]}
              />
            </div>
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="users-role-filter" className="min-h-5">
                Role
              </Label>
              <SelectBox
                id="users-role-filter"
                value={roleFilter}
                onValueChange={(v) => {
                  setRoleFilter(v)
                  setPage(1)
                }}
                options={[
                  { value: 'all', label: 'All roles' },
                  { value: 'superadmin', label: 'Superadmin' },
                  { value: 'admin', label: 'Admin' },
                  { value: 'support', label: 'Support' },
                  { value: 'user', label: 'User' },
                ]}
              />
            </div>
          </div>

          <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
            <Table className="min-w-[820px]">
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead>
                  <TableHead>Contacts (Email &amp; Phone)</TableHead>
                  <TableHead>GitHub &amp; Connected Repos</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead>Payment Status</TableHead>
                  <TableHead>Remaining Subscription</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-10 text-center text-sm text-muted-foreground">
                      {users.length === 0
                        ? 'No signed-up users exist yet — accounts registered in your web app will appear here automatically.'
                        : 'No signed-up users match the current search or filter.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  visible.map((u) => {
                    const initials = (u.name || u.username || 'EU').slice(0, 2).toUpperCase()
                    return (
                      <TableRow key={u.id}>
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-xs font-medium text-muted-foreground">
                              {u.avatarUrl ? (
                                <img
                                  src={u.avatarUrl}
                                  alt={u.name}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                initials
                              )}
                            </span>
                            <div className="grid min-w-0 gap-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-foreground">{u.name}</span>
                                <Badge variant={u.role === 'user' ? 'outline' : 'secondary'}>
                                  {u.role.charAt(0).toUpperCase() + u.role.slice(1)}
                                </Badge>
                              </div>
                              <span className="text-xs text-muted-foreground">@{u.username}</span>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="grid min-w-0 gap-1 text-xs">
                            <span>{u.email}</span>
                            <div className="flex flex-wrap items-center gap-1 text-muted-foreground">
                              <span>{u.phoneNumber || 'No phone linked'}</span>
                              {u.phoneVerifiedChannels.map((ch) => (
                                <Badge key={ch} variant="secondary">
                                  {ch === 'whatsapp' ? 'WA' : ch === 'telegram' ? 'TG' : 'SMS'}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="grid min-w-0 gap-1 text-xs">
                            <span>{u.githubLogin ? \`@\${u.githubLogin}\` : 'Not linked'}</span>
                            <Badge variant="outline" className="w-fit">
                              {u.connectedReposCount} repos
                            </Badge>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={u.isPaidPlan ? 'secondary' : 'outline'}>
                            {u.isPaidPlan
                              ? \`Paid · \${u.plan.charAt(0).toUpperCase() + u.plan.slice(1)}\`
                              : 'Free'}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">
                            {u.paymentStatus === 'active'
                              ? 'Paid · Active'
                              : u.paymentStatus === 'free'
                                ? 'Free Tier'
                                : u.paymentStatus}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">
                          {u.subscriptionRemainingDays !== null
                            ? \`\${u.subscriptionRemainingDays} days left\`
                            : 'Free tier'}
                        </TableCell>
                        <TableCell>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setSelectedUserId(u.id)}
                          >
                            View Details
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {totalPages > 1 ? (
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                Page {safePage} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Sheet
        open={Boolean(selectedUser)}
        onOpenChange={(open) => {
          if (!open) setSelectedUserId(null)
        }}
      >
        <SheetContent side="right" className="data-[side=right]:sm:max-w-xl">
          {selectedUser ? (
            <div className="grid min-w-0 grid-cols-1 gap-5">
              <SheetHeader>
                <SheetTitle>{selectedUser.name}</SheetTitle>
                <SheetDescription>
                  @{selectedUser.username} · {selectedUser.email}
                </SheetDescription>
              </SheetHeader>

              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid min-w-0 content-start gap-1.5">
                  <Label htmlFor="detail-plan" className="min-h-5">
                    Subscription Plan
                  </Label>
                  <SelectBox
                    id="detail-plan"
                    value={selectedUser.plan}
                    onValueChange={(val) => {
                      const nextPlan = val as PlanTier
                      onUpdateUser(selectedUser.id, {
                        plan: nextPlan,
                        isPaidPlan: nextPlan !== 'free',
                        paymentStatus: nextPlan === 'free' ? 'free' : 'active',
                        subscriptionRemainingDays: nextPlan === 'free' ? null : 30,
                      })
                    }}
                    options={[
                      { value: 'free', label: 'Free' },
                      { value: 'pro', label: 'Pro (Paid)' },
                      { value: 'enterprise', label: 'Enterprise (Paid)' },
                    ]}
                  />
                </div>
                <div className="grid min-w-0 content-start gap-1.5">
                  <Label htmlFor="detail-payment" className="min-h-5">
                    Payment Status
                  </Label>
                  <SelectBox
                    id="detail-payment"
                    value={selectedUser.paymentStatus}
                    onValueChange={(val) =>
                      onUpdateUser(selectedUser.id, { paymentStatus: val as PaymentStatus })
                    }
                    options={[
                      { value: 'free', label: 'Free Tier' },
                      { value: 'active', label: 'Paid · Active' },
                      { value: 'trialing', label: 'Trialing' },
                      { value: 'past_due', label: 'Past Due' },
                      { value: 'canceled', label: 'Canceled' },
                    ]}
                  />
                </div>
              </div>

              <div className="grid min-w-0 content-start gap-1.5">
                <Label htmlFor="detail-role" className="min-h-5">
                  Staff RBAC Role
                </Label>
                <SelectBox
                  id="detail-role"
                  value={selectedUser.role}
                  onValueChange={(val) => onUpdateUser(selectedUser.id, { role: val as StaffRole })}
                  options={[
                    { value: 'user', label: 'User' },
                    { value: 'support', label: 'Support' },
                    { value: 'admin', label: 'Admin' },
                    { value: 'superadmin', label: 'Superadmin' },
                  ]}
                />
              </div>

              <div className="grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-border p-3 text-xs">
                <p className="font-medium text-foreground">Cookie Consent</p>
                {selectedUser.cookieConsent?.confirmed ? (
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="secondary">Confirmed</Badge>
                    <Badge variant="outline">
                      Preferences: {selectedUser.cookieConsent.preferences ? 'On' : 'Off'}
                    </Badge>
                    <Badge variant="outline">
                      Analytics: {selectedUser.cookieConsent.analytics ? 'On' : 'Off'}
                    </Badge>
                    {selectedUser.cookieConsent.gpcHonored ? (
                      <Badge variant="secondary">Sec-GPC Honored</Badge>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-muted-foreground">
                    Not confirmed yet — awaiting user response on Cookie banner.
                  </p>
                )}
              </div>

              <div className="grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-border p-3 text-xs">
                <p className="font-medium text-foreground">
                  Connected Repositories ({selectedUser.connectedReposCount})
                </p>
                {selectedUser.connectedRepositories.length === 0 ? (
                  <p className="text-muted-foreground">No connected repositories linked yet.</p>
                ) : (
                  selectedUser.connectedRepositories.map((repo) => (
                    <div key={repo.fullName} className="flex items-center justify-between gap-2">
                      <span className="font-mono">{repo.fullName}</span>
                      <Badge variant="outline">{repo.visibility}</Badge>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  )
}
`,
    ],
    [
      'apps/backoffice/components/views/workspaces-tab.tsx',
      `"use client"

import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@workspace/ui/components/table'
import type { BackofficeWorkspaceRow } from '@/lib/backoffice-types'

export function WorkspacesTab({
  workspaces,
  onToggleSuspend,
}: {
  workspaces: BackofficeWorkspaceRow[]
  onToggleSuspend: (id: string) => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Workspaces &amp; Billing Overrides</CardTitle>
        <CardDescription>Inspect tenant workspaces, seat limits, connected repos, and suspension controls.</CardDescription>
        <CardAction>
          <Badge variant="outline">{workspaces.length} workspaces</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="grid min-w-0 grid-cols-1 gap-4">
        <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
          <Table className="min-w-[680px]">
            <TableHeader>
              <TableRow>
                <TableHead>Workspace</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead>Plan &amp; Seats</TableHead>
                <TableHead>Repos</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {workspaces.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                    No workspaces connected yet — tenant workspaces and billing subscriptions will appear here automatically.
                  </TableCell>
                </TableRow>
              ) : (
                workspaces.map((ws) => (
                  <TableRow key={ws.id}>
                    <TableCell className="font-medium">{ws.name}</TableCell>
                    <TableCell>{ws.ownerHandle}</TableCell>
                    <TableCell>
                      {ws.plan.charAt(0).toUpperCase() + ws.plan.slice(1)} · {ws.seatLimit} seats
                    </TableCell>
                    <TableCell>{ws.connectedReposCount}</TableCell>
                    <TableCell>
                      <Badge variant={ws.suspended ? 'destructive' : 'secondary'}>
                        {ws.suspended ? 'Suspended' : 'Active'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onToggleSuspend(ws.id)}
                      >
                        {ws.suspended ? 'Unsuspend' : 'Suspend'}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}
`,
    ],
    [
      'apps/backoffice/components/views/tickets-tab.tsx',
      `"use client"

import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@workspace/ui/components/table'
import type { BackofficeTicketRow } from '@/lib/backoffice-types'

export function TicketsTab({
  tickets,
  onResolveTicket,
}: {
  tickets: BackofficeTicketRow[]
  onResolveTicket: (id: string) => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Support Tickets Inbox</CardTitle>
        <CardDescription>Triage incoming customer requests and update ticket resolution states.</CardDescription>
        <CardAction>
          <Badge variant="outline">{tickets.length} tickets</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="grid min-w-0 grid-cols-1 gap-4">
        <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
          <Table className="min-w-[640px]">
            <TableHeader>
              <TableRow>
                <TableHead>Subject</TableHead>
                <TableHead>Requester</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tickets.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                    No customer support tickets submitted yet. New tickets will appear here automatically.
                  </TableCell>
                </TableRow>
              ) : (
                tickets.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="font-medium">{t.subject}</TableCell>
                    <TableCell>{t.requesterEmail}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{t.priority}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={t.status === 'resolved' ? 'secondary' : 'outline'}>
                        {t.status}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={t.status === 'resolved'}
                        onClick={() => onResolveTicket(t.id)}
                      >
                        Resolve
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}
`,
    ],
    [
      'apps/backoffice/components/views/incidents-tab.tsx',
      `"use client"

import * as React from 'react'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import type { BackofficeIncidentRow } from '@/lib/backoffice-types'

export function IncidentsTab({
  incidents,
  onCreateIncident,
}: {
  incidents: BackofficeIncidentRow[]
  onCreateIncident: (title: string) => void
}) {
  const [title, setTitle] = React.useState('')

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Status Incidents &amp; Maintenance Windows</CardTitle>
          <CardDescription>Publish operational status updates and track resolution timelines.</CardDescription>
          <CardAction>
            <Badge variant="outline">{incidents.length} total</Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="grid min-w-0 grid-cols-1 gap-4">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!title.trim()) return
              onCreateIncident(title.trim())
              setTitle('')
            }}
            className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end"
          >
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="incident-title" className="min-h-5">
                Incident title
              </Label>
              <Input
                id="incident-title"
                placeholder="API latency degradation in us-east"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <Button type="submit" variant="secondary">
              Publish Incident
            </Button>
          </form>

          <div className="grid min-w-0 grid-cols-1 gap-2">
            {incidents.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                No status incidents or maintenance windows recorded yet. All services are clear.
              </p>
            ) : (
              incidents.map((inc) => (
                <div
                  key={inc.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm"
                >
                  <span className="font-medium">{inc.title}</span>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{inc.severity}</Badge>
                    <Badge variant="secondary">{inc.status}</Badge>
                  </div>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
`,
    ],
    [
      'apps/backoffice/components/views/broadcasts-tab.tsx',
      `"use client"

import * as React from 'react'
import { Alert, AlertDescription, AlertTitle } from '@workspace/ui/components/alert'
import { Button } from '@workspace/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import { Textarea } from '@workspace/ui/components/textarea'

export function BroadcastsTab({
  onSendBroadcast,
}: {
  onSendBroadcast: (payload: { title: string; body: string }) => void
}) {
  const [title, setTitle] = React.useState('')
  const [body, setBody] = React.useState('')
  const [sent, setSent] = React.useState(false)

  return (
    <Card>
      <CardHeader>
        <CardTitle>System Broadcast &amp; In-App Announcements</CardTitle>
        <CardDescription>Deliver important product announcements to authenticated workspace users.</CardDescription>
      </CardHeader>
      <CardContent className="grid min-w-0 grid-cols-1 gap-4">
        {sent ? (
          <Alert>
            <AlertTitle>Broadcast queued</AlertTitle>
            <AlertDescription>Your announcement has been added to the activity feed.</AlertDescription>
          </Alert>
        ) : null}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!title.trim() || !body.trim()) return
            onSendBroadcast({ title: title.trim(), body: body.trim() })
            setTitle('')
            setBody('')
            setSent(true)
          }}
          className="grid min-w-0 grid-cols-1 gap-4"
        >
          <div className="grid min-w-0 content-start gap-1.5">
            <Label htmlFor="broadcast-title" className="min-h-5">
              Announcement title
            </Label>
            <Input
              id="broadcast-title"
              required
              placeholder="New release available"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="grid min-w-0 content-start gap-1.5">
            <Label htmlFor="broadcast-body" className="min-h-5">
              Message body
            </Label>
            <Textarea
              id="broadcast-body"
              required
              placeholder="Summarize key updates or scheduled maintenance..."
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
          <Button type="submit" className="w-fit">
            Send Broadcast
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
`,
    ],
    [
      'apps/backoffice/components/views/audit-tab.tsx',
      `"use client"

import { Badge } from '@workspace/ui/components/badge'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@workspace/ui/components/table'
import type { BackofficeAuditRow } from '@/lib/backoffice-types'

export function AuditTab({ audits }: { audits: BackofficeAuditRow[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Unified Security &amp; Audit Explorer</CardTitle>
        <CardDescription>Immutable log of staff sign-ins, RBAC updates, billing overrides, and broadcasts.</CardDescription>
        <CardAction>
          <Badge variant="outline">{audits.length} entries</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="grid min-w-0 grid-cols-1 gap-4">
        <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
          <Table className="min-w-[600px]">
            <TableHeader>
              <TableRow>
                <TableHead>Timestamp</TableHead>
                <TableHead>Actor</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Target</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {audits.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                    No Backoffice audit entries recorded yet — entries are written automatically on every staff mutation.
                  </TableCell>
                </TableRow>
              ) : (
                audits.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(row.createdAt).toLocaleString()}
                    </TableCell>
                    <TableCell>{row.actorEmail}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{row.action}</Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{row.target}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}
`,
    ],
    [
      'apps/backoffice/components/views/security-tab.tsx',
      `"use client"

import * as React from 'react'
import { CheckCircle2, Copy, Download, Fingerprint, KeyRound, ShieldCheck, Smartphone } from '${iconImport}'
import { Alert, AlertDescription, AlertTitle } from '@workspace/ui/components/alert'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import type { BackofficeViewer, PhoneOtpChannel } from '@/lib/backoffice-types'
import {
  clearOwnerSetupHandoff,
  consumeOwnerSetupFromWindow,
} from '@/lib/owner-onboarding-handoff'
import { SITE_NAME } from '@/lib/site-config'

export function SecurityTab({ viewer }: { viewer: BackofficeViewer }) {
  const [mustChangePassword, setMustChangePassword] = React.useState(
    Boolean(viewer.user?.mustChangePassword)
  )
  const [passkeys, setPasskeys] = React.useState(viewer.user?.passkeys ?? [])
  const [totpEnabled, setTotpEnabled] = React.useState(Boolean(viewer.user?.totpEnabled))
  const [totpOtpAuthUri, setTotpOtpAuthUri] = React.useState(viewer.user?.totpOtpAuthUri ?? '')
  const [phoneNumber, setPhoneNumber] = React.useState(viewer.user?.phoneE164 ?? '')
  const [verifiedChannels, setVerifiedChannels] = React.useState<PhoneOtpChannel[]>(
    viewer.user?.verifiedPhoneChannels ?? []
  )
  const [currentPassword, setCurrentPassword] = React.useState('')
  const [passkeyStepUpSecret, setPasskeyStepUpSecret] = React.useState('')
  const [newPassword, setNewPassword] = React.useState('')
  const [pendingPhoneChannel, setPendingPhoneChannel] = React.useState<PhoneOtpChannel | null>(null)
  const [phoneStepUpSecret, setPhoneStepUpSecret] = React.useState('')
  const [phoneOtpCode, setPhoneOtpCode] = React.useState('')
  const [totpCode, setTotpCode] = React.useState('')
  const [totpStepUpPassword, setTotpStepUpPassword] = React.useState('')
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[]>([])
  const [hasSavedRecoveryCodes, setHasSavedRecoveryCodes] = React.useState(false)
  const [notice, setNotice] = React.useState<string | null>(null)

  function downloadRecoveryCodesTxt() {
    if (recoveryCodes.length === 0 || typeof window === 'undefined') return
    const lines = [
      \`\${totpIssuer} — 2FA Backup Recovery Codes\`,
      '=============================================',
      \`Account : \${viewer.user?.email ?? 'owner'}\`,
      \`Issuer  : \${totpIssuer}\`,
      \`Created : \${new Date().toISOString()}\`,
      '',
      'Each code below can only be used ONCE. Store this file in an encrypted password manager or offline vault:',
      '',
      ...recoveryCodes.map((code, idx) => \`\${String(idx + 1).padStart(2, ' ')}. \${code}\`),
      '',
    ].join('\\n')
    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = \`\${totpIssuer.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-2fa-recovery-codes.txt\`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    setHasSavedRecoveryCodes(true)
    setNotice('Downloaded 10 single-use backup recovery codes (.txt).')
  }

  React.useEffect(() => {
    if (!mustChangePassword) {
      clearOwnerSetupHandoff()
      return
    }
    const setup = consumeOwnerSetupFromWindow()
    if (!setup?.tempPassword) return
    let cancelled = false
    queueMicrotask(() => {
      if (cancelled) return
      setCurrentPassword((prev) => prev || setup.tempPassword)
    })
    return () => {
      cancelled = true
    }
  }, [mustChangePassword])

  const totpIssuer = viewer.user?.totpIssuer || SITE_NAME
  const onboardingSteps = [
    {
      step: 1,
      title: 'Change generated initial password',
      done: !mustChangePassword,
    },
    {
      step: 2,
      title: 'Set 3-channel Phone OTP (SMS + WhatsApp + Telegram)',
      done: verifiedChannels.length >= 3,
    },
    {
      step: 3,
      title: \`Set 2FA / MFA Authenticator (\${totpIssuer})\`,
      done: totpEnabled,
    },
    {
      step: 4,
      title: 'Setup Passkey (Primary default login)',
      done: passkeys.length > 0,
    },
  ]

  async function handlePasswordUpdate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (newPassword.length < 8) return
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
    })
    if (res.ok) {
      clearOwnerSetupHandoff()
      setCurrentPassword('')
      setNewPassword('')
      setMustChangePassword(false)
      setNotice('Step 1 complete: Backoffice password replaced cleanly.')
    }
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      {notice ? (
        <Alert>
          <AlertTitle>Security settings updated</AlertTitle>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Recommended First-Time Backoffice Security Onboarding</CardTitle>
          <CardDescription>
            Backoffice authentication, 2FA/MFA, Phone OTP, and Passkeys are 100% isolated from end-user Dashboard accounts — even if you use the same email. Complete these 4 recommended steps in order:
          </CardDescription>
          <CardAction>
            <Badge variant="secondary">
              {onboardingSteps.filter((s) => s.done).length} / 4 Complete
            </Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="grid min-w-0 grid-cols-1 gap-2 @2xl/main:grid-cols-2">
          {onboardingSteps.map((item) => (
            <div
              key={item.step}
              className="flex items-center justify-between gap-2 rounded-xl border border-border p-3 text-xs"
            >
              <span className="flex items-center gap-2 font-medium text-foreground">
                <CheckCircle2
                  className={item.done ? 'h-4 w-4 shrink-0 text-primary' : 'h-4 w-4 shrink-0 text-muted-foreground'}
                />
                Step {item.step}: {item.title}
              </span>
              <Badge variant={item.done ? 'secondary' : 'outline'}>
                {item.done ? 'Done' : 'Recommended'}
              </Badge>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="grid min-w-0 grid-cols-1 gap-6">
        {/* Step 1: Change Generated Initial Password */}
        <Card>
          <CardHeader>
            <CardTitle>Step 1 · Change Generated Initial Password</CardTitle>
            <CardDescription>
              Replace the Eggy-generated temporary password with a private passphrase unique to Backoffice.
            </CardDescription>
            <CardAction>
              <Badge variant={mustChangePassword ? 'destructive' : 'secondary'}>
                {mustChangePassword ? 'Action Recommended' : 'Updated'}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="grid min-w-0 grid-cols-1 gap-3">
            <form
              onSubmit={(e) => void handlePasswordUpdate(e)}
              className="grid min-w-0 grid-cols-1 gap-3 @xl/main:grid-cols-2"
            >
              <div className="grid min-w-0 content-start gap-1.5">
                <Label htmlFor="staff-current-pw" className="min-h-5">
                  Current / generated password
                </Label>
                <Input
                  id="staff-current-pw"
                  type="password"
                  required
                  placeholder="Enter generated password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </div>
              <div className="grid min-w-0 content-start gap-1.5">
                <Label htmlFor="staff-new-pw" className="min-h-5">
                  New Backoffice password
                </Label>
                <Input
                  id="staff-new-pw"
                  type="password"
                  minLength={8}
                  required
                  placeholder="At least 8 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div className="@xl/main:col-span-2">
                <Button type="submit" variant={mustChangePassword ? 'default' : 'secondary'} className="w-fit">
                  <KeyRound className="h-4 w-4" />
                  Update Backoffice Password
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Step 2: 3-Channel Phone OTP (SMS + WhatsApp + Telegram) */}
        <Card>
          <CardHeader>
            <CardTitle>Step 2 · 3-Channel Phone OTP (SMS + WhatsApp + Telegram)</CardTitle>
            <CardDescription>
              Verify your staff phone across SMS, WhatsApp, and Telegram for Backoffice step-up OTP.
            </CardDescription>
            <CardAction>
              <Badge variant={verifiedChannels.length > 0 ? 'secondary' : 'outline'}>
                {verifiedChannels.length > 0 ? \`\${verifiedChannels.length} / 3 Channels\` : 'Unverified'}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="grid min-w-0 grid-cols-1 gap-3">
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="staff-phone-e164" className="min-h-5">
                E.164 Phone Number
              </Label>
              <Input
                id="staff-phone-e164"
                placeholder="+6281234567890"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
              />
            </div>
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="staff-phone-stepup" className="min-h-5">
                {totpEnabled
                  ? 'Current 6-digit Authenticator Code (required to modify phone MFA)'
                  : 'Current Backoffice Password (required to authorize phone MFA)'}
              </Label>
              <Input
                id="staff-phone-stepup"
                type={totpEnabled ? 'text' : 'password'}
                inputMode={totpEnabled ? 'numeric' : undefined}
                autoComplete={totpEnabled ? 'one-time-code' : 'current-password'}
                placeholder={totpEnabled ? '123456' : 'Enter your current Backoffice password'}
                value={phoneStepUpSecret}
                onChange={(e) => setPhoneStepUpSecret(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {(['sms', 'whatsapp', 'telegram'] as const).map((ch) => {
                const active = verifiedChannels.includes(ch)
                const chLabel =
                  ch === 'whatsapp' ? 'WhatsApp' : ch === 'telegram' ? 'Telegram' : 'SMS'
                return (
                  <Button
                    key={ch}
                    type="button"
                    size="sm"
                    variant={active ? 'outline' : 'default'}
                    onClick={async () => {
                      const stepUpPayload = totpEnabled
                        ? { totpCode: phoneStepUpSecret.trim() }
                        : { currentPassword: phoneStepUpSecret }
                      if (active) {
                        const res = await fetch('/api/auth/unenroll-phone-channel', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ channel: ch, ...stepUpPayload }),
                        })
                        const data = (await res.json().catch(() => ({}))) as {
                          ok?: boolean
                          verifiedPhoneChannels?: PhoneOtpChannel[]
                          error?: string
                        }
                        if (!res.ok || !data.ok || !Array.isArray(data.verifiedPhoneChannels)) {
                          setNotice(data.error || \`Unable to remove \${chLabel} Backoffice OTP channel.\`)
                          return
                        }
                        setVerifiedChannels(data.verifiedPhoneChannels)
                        setPhoneStepUpSecret('')
                        if (pendingPhoneChannel === ch) {
                          setPendingPhoneChannel(null)
                          setPhoneOtpCode('')
                        }
                        setNotice(\`Removed \${chLabel} Backoffice OTP channel.\`)
                        return
                      }
                      const res = await fetch('/api/auth/enroll-phone-send', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          phoneE164: phoneNumber.trim(),
                          channel: ch,
                          ...stepUpPayload,
                        }),
                      })
                      const data = (await res.json().catch(() => ({}))) as {
                        ok?: boolean
                        phoneE164?: string
                        devCode?: string
                        error?: string
                      }
                      if (!res.ok || !data.ok) {
                        setNotice(data.error || \`Unable to dispatch \${chLabel} verification code.\`)
                        return
                      }
                      if (data.phoneE164) setPhoneNumber(data.phoneE164)
                      setPendingPhoneChannel(ch)
                      setPhoneOtpCode('')
                      setNotice(
                        data.devCode
                          ? \`Sent \${chLabel} verification code (local dev preview: \${data.devCode}). Enter the 6-digit code below to save enrollment.\`
                          : \`Sent 6-digit \${chLabel} verification code to \${data.phoneE164 || phoneNumber.trim()}. Enter it below to save enrollment.\`
                      )
                    }}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Verify via {chLabel}
                  </Button>
                )
              })}
            </div>
            {pendingPhoneChannel ? (
              <div className="grid max-w-sm gap-2 rounded-xl border border-border bg-muted/30 p-3">
                <Label htmlFor="staff-phone-otp-code">
                  6-digit {pendingPhoneChannel.toUpperCase()} Verification Code
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="staff-phone-otp-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="123456"
                    value={phoneOtpCode}
                    onChange={(e) => setPhoneOtpCode(e.target.value)}
                    className="max-w-[160px]"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="default"
                    onClick={async () => {
                      const res = await fetch('/api/auth/enroll-phone-verify', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ code: phoneOtpCode.trim() }),
                      })
                      const data = (await res.json().catch(() => ({}))) as {
                        ok?: boolean
                        phoneE164?: string
                        verifiedPhoneChannels?: PhoneOtpChannel[]
                        error?: string
                      }
                      if (!res.ok || !data.ok || !Array.isArray(data.verifiedPhoneChannels)) {
                        setNotice(data.error || 'Invalid or expired phone verification code.')
                        return
                      }
                      if (data.phoneE164) setPhoneNumber(data.phoneE164)
                      setVerifiedChannels(data.verifiedPhoneChannels)
                      setPendingPhoneChannel(null)
                      setPhoneOtpCode('')
                      setPhoneStepUpSecret('')
                      setNotice('Verified and persisted Backoffice phone MFA channel.')
                    }}
                  >
                    Confirm Phone OTP
                  </Button>
                </div>
              </div>
            ) : null}
            <p className="text-xs text-muted-foreground">
              One-time staff security verification codes only; standard carrier rates may apply. Reply STOP to opt out or HELP for help.
            </p>
            <p className="text-xs text-muted-foreground">
              Using Meta WhatsApp Cloud API on $0 free tier (without a WABA billing card)? Send &quot;Hi&quot; once to your official WhatsApp Business number within 24 hours to open Meta&apos;s free 24-hour Customer Service Window before requesting a WhatsApp OTP.
            </p>
          </CardContent>
        </Card>

        {/* Step 3: Isolated Backoffice 2FA / MFA Authenticator */}
        <Card>
          <CardHeader>
            <CardTitle>Step 3 · 2FA / MFA Authenticator ({totpIssuer})</CardTitle>
            <CardDescription>
              Isolated Backoffice TOTP QR code labelled &quot;{totpIssuer}&quot; (separate from end-user Dashboard 2FA) paired with 10 backup recovery codes.
            </CardDescription>
            <CardAction>
              <Badge variant={totpEnabled ? 'secondary' : 'outline'}>
                {totpEnabled ? 'Active (10/10 codes)' : 'Not Enabled'}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="grid min-w-0 grid-cols-1 gap-3">
            <div className="rounded-xl border border-border bg-muted/40 p-3 text-xs">
              <p className="font-medium text-foreground">QR Issuer Label: {totpIssuer}</p>
              <p className="mt-1 break-all font-mono text-muted-foreground">
                {totpEnabled || !totpOtpAuthUri
                  ? '2FA Authenticator secret is provisioned and hidden after enrollment. Disable 2FA with a live 6-digit code to re-enroll.'
                  : totpOtpAuthUri}
              </p>
            </div>
            <div className="grid max-w-xs gap-1.5">
              <Label htmlFor="backoffice-totp-code">
                6-digit Authenticator Code ({totpEnabled ? 'required to disable 2FA' : 'required to enable 2FA'})
              </Label>
              <Input
                id="backoffice-totp-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
              />
            </div>
            {!totpEnabled && (passkeys.length > 0 || verifiedChannels.length > 0) ? (
              <div className="grid max-w-xs gap-1.5">
                <Label htmlFor="backoffice-totp-stepup-password">
                  Current Backoffice Password (required to add 2FA)
                </Label>
                <Input
                  id="backoffice-totp-stepup-password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Enter your current Backoffice password"
                  value={totpStepUpPassword}
                  onChange={(e) => setTotpStepUpPassword(e.target.value)}
                />
              </div>
            ) : null}
            <Button
              type="button"
              variant={totpEnabled ? 'outline' : 'default'}
              className="w-fit"
              onClick={async () => {
                if (totpEnabled) {
                  const res = await fetch('/api/auth/disable-totp', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ code: totpCode.trim() }),
                  })
                  if (res.ok) {
                    const disableData = (await res.json().catch(() => ({}))) as {
                      totpOtpAuthUri?: string
                    }
                    setTotpEnabled(false)
                    setTotpOtpAuthUri(
                      typeof disableData.totpOtpAuthUri === 'string'
                        ? disableData.totpOtpAuthUri
                        : ''
                    )
                    setTotpCode('')
                    setRecoveryCodes([])
                    setHasSavedRecoveryCodes(false)
                    setNotice('Disabled Backoffice 2FA TOTP and rotated authenticator secret.')
                  } else {
                    const errData = (await res.json().catch(() => ({}))) as { error?: string }
                    setNotice(
                      errData.error ||
                        'Enter a valid 6-digit authenticator code to disable Backoffice 2FA.'
                    )
                  }
                  return
                }
                const res = await fetch('/api/auth/enable-totp', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    code: totpCode.trim(),
                    ...(totpStepUpPassword ? { currentPassword: totpStepUpPassword } : {}),
                  }),
                })
                const data = (await res.json().catch(() => ({}))) as {
                  ok?: boolean
                  recoveryCodes?: string[]
                  error?: string
                }
                if (!res.ok || !data.ok || !Array.isArray(data.recoveryCodes)) {
                  setNotice(
                    data.error ||
                      'Enter a valid 6-digit code from your authenticator app to activate 2FA.'
                  )
                  return
                }
                setTotpEnabled(true)
                setTotpOtpAuthUri('')
                setTotpCode('')
                setTotpStepUpPassword('')
                setRecoveryCodes(data.recoveryCodes)
                setHasSavedRecoveryCodes(false)
                setNotice(
                  \`Step 3 complete: Enabled \${totpIssuer} 2FA TOTP with 10 server-persisted recovery codes.\`
                )
              }}
            >
              <Smartphone className="h-4 w-4" />
              {totpEnabled ? 'Disable Backoffice 2FA' : \`Enable \${totpIssuer} 2FA\`}
            </Button>
            {recoveryCodes.length > 0 ? (
              <div className="grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-border bg-muted/30 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">
                    Save your 10 single-use backup codes
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void navigator.clipboard?.writeText(recoveryCodes.join('\\n'))
                        setHasSavedRecoveryCodes(true)
                        setNotice('Copied all 10 backup recovery codes.')
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy All
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={downloadRecoveryCodesTxt}
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download .txt
                    </Button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5 font-mono text-xs">
                  {recoveryCodes.map((code) => (
                    <span
                      key={code}
                      className="rounded-md border border-border bg-background px-2 py-1 text-center"
                    >
                      {code}
                    </span>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                  <span className="text-xs text-muted-foreground">
                    Copy or download your backup codes first to unlock confirmation.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!hasSavedRecoveryCodes}
                    onClick={() => {
                      setRecoveryCodes([])
                      setHasSavedRecoveryCodes(false)
                      setNotice('Confirmed backup recovery codes saved.')
                    }}
                  >
                    I&apos;ve Saved My Backup Codes
                  </Button>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Step 4: Passkey (WebAuthn / FIDO2) */}
        <Card>
          <CardHeader>
            <CardTitle>Step 4 · Setup Passkey (WebAuthn / FIDO2)</CardTitle>
            <CardDescription>
              Register a discoverable hardware or device Passkey for 1-tap primary default Backoffice sign-in (legacy non-discoverable security keys remain supported during Password + Passkey MFA step-up).
            </CardDescription>
            <CardAction>
              <Badge variant={passkeys.length > 0 ? 'secondary' : 'outline'}>
                {passkeys.length} Registered
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="grid min-w-0 grid-cols-1 gap-3">
            {passkeys.map((pk) => (
              <div
                key={pk.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-border p-3 text-xs"
              >
                <span className="font-medium">{pk.label}</span>
                <Badge variant="outline">Active</Badge>
              </div>
            ))}
            {totpEnabled || passkeys.length > 0 || verifiedChannels.length > 0 ? (
              <div className="grid min-w-0 content-start gap-1.5">
                <Label htmlFor="staff-passkey-stepup" className="min-h-5">
                  {totpEnabled
                    ? 'Current 6-digit Authenticator Code (required to register another Passkey)'
                    : 'Current Backoffice Password (required to register another Passkey)'}
                </Label>
                <Input
                  id="staff-passkey-stepup"
                  type={totpEnabled ? 'text' : 'password'}
                  inputMode={totpEnabled ? 'numeric' : undefined}
                  autoComplete={totpEnabled ? 'one-time-code' : 'current-password'}
                  placeholder={totpEnabled ? '123456' : 'Enter your current Backoffice password'}
                  value={passkeyStepUpSecret}
                  onChange={(e) => setPasskeyStepUpSecret(e.target.value)}
                />
              </div>
            ) : null}
            <Button
              type="button"
              variant={passkeys.length === 0 ? 'default' : 'secondary'}
              className="w-fit"
              onClick={async () => {
                if (mustChangePassword) {
                  setNotice(
                    'Complete Step 1 (set your permanent password) before registering a Passkey so your account retains a verified sign-in fallback.'
                  )
                  return
                }
                const needsPasskeyStepUp =
                  totpEnabled || passkeys.length > 0 || verifiedChannels.length > 0
                if (needsPasskeyStepUp && !passkeyStepUpSecret.trim()) {
                  setNotice(
                    totpEnabled
                      ? 'Enter your current 6-digit Authenticator code to register another Backoffice Passkey.'
                      : 'Enter your current Backoffice password to register another Backoffice Passkey.'
                  )
                  return
                }
                if (
                  typeof window === 'undefined' ||
                  typeof window.PublicKeyCredential === 'undefined' ||
                  !navigator.credentials?.create
                ) {
                  setNotice('WebAuthn Passkey registration requires a Passkey-capable browser on HTTPS or localhost.')
                  return
                }
                const optRes = await fetch('/api/auth/passkey-register-options', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({}),
                })
                const optData = (await optRes.json().catch(() => ({}))) as {
                  ok?: boolean
                  challenge?: string
                  rpId?: string
                  rpName?: string
                  userId?: string
                  userEmail?: string
                  userName?: string
                  excludeCredentials?: Array<{ id: string; type?: 'public-key' }>
                  error?: string
                }
                if (!optRes.ok || !optData.ok || !optData.challenge) {
                  setNotice(optData.error || 'Unable to start Backoffice Passkey registration.')
                  return
                }
                const fromB64Url = (s: string): Uint8Array<ArrayBuffer> => {
                  const padded = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)
                  const bin = atob(padded)
                  const out = new Uint8Array(new ArrayBuffer(bin.length))
                  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
                  return out
                }
                const toB64Url = (buf: ArrayBuffer | Uint8Array): string => {
                  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
                  let bin = ''
                  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]!)
                  return btoa(bin).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/g, '')
                }
                try {
                  const created = (await navigator.credentials.create({
                    publicKey: {
                      challenge: fromB64Url(optData.challenge),
                      rp: { id: optData.rpId || window.location.hostname, name: optData.rpName || SITE_NAME },
                      user: {
                        id: new TextEncoder().encode(optData.userId || viewer.user?.id || 'staff'),
                        name: optData.userEmail || viewer.user?.email || 'staff',
                        displayName: optData.userName || viewer.user?.name || 'Backoffice Staff',
                      },
                      pubKeyCredParams: [
                        { type: 'public-key', alg: -7 },
                        { type: 'public-key', alg: -257 },
                      ],
                      excludeCredentials: Array.isArray(optData.excludeCredentials)
                        ? optData.excludeCredentials.map((c: { id: string }) => ({
                            id: fromB64Url(c.id),
                            type: 'public-key' as const,
                          }))
                        : [],
                      authenticatorSelection: {
                        userVerification: 'required',
                        residentKey: 'required',
                        requireResidentKey: true,
                      },
                      timeout: 60_000,
                    },
                  })) as PublicKeyCredential | null
                  const att = created?.response as AuthenticatorAttestationResponse | undefined
                  const spkiBuf = att?.getPublicKey?.()
                  const authDataBuf = att?.getAuthenticatorData?.()
                  if (!created || !att || !spkiBuf || !authDataBuf) {
                    setNotice('Passkey registration was cancelled or unsupported by this browser.')
                    return
                  }
                  const passkeyStepUpPayload =
                    totpEnabled || passkeys.length > 0 || verifiedChannels.length > 0
                      ? totpEnabled
                        ? { totpCode: passkeyStepUpSecret.trim() }
                        : { currentPassword: passkeyStepUpSecret }
                      : {}
                  const saveRes = await fetch('/api/auth/passkey-register', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      credentialId: created.id,
                      publicKeySpkiBase64: toB64Url(spkiBuf),
                      authenticatorData: toB64Url(authDataBuf),
                      clientDataJSON: toB64Url(att.clientDataJSON),
                      label: \`Backoffice Passkey #\${passkeys.length + 1}\`,
                      ...passkeyStepUpPayload,
                    }),
                  })
                  const saveData = (await saveRes.json().catch(() => ({}))) as {
                    ok?: boolean
                    passkey?: { id: string; label: string; createdAt: string; credentialId?: string }
                    error?: string
                  }
                  if (!saveRes.ok || !saveData.ok || !saveData.passkey) {
                    setNotice(saveData.error || 'Failed to save Backoffice Passkey.')
                    return
                  }
                  setPasskeys((prev) => [...prev, saveData.passkey!])
                  setPasskeyStepUpSecret('')
                  setNotice('Step 4 complete: Registered and persisted a cryptographic Backoffice Passkey.')
                } catch {
                  setNotice('Backoffice Passkey registration was cancelled.')
                }
              }}
            >
              <Fingerprint className="h-4 w-4" />
              Register Backoffice Passkey
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
`,
    ],
    [
      'apps/backoffice/components/views/staff-tab.tsx',
      `"use client"

import * as React from 'react'
import { Alert, AlertDescription, AlertTitle } from '@workspace/ui/components/alert'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import { SelectBox } from '@workspace/ui/components/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@workspace/ui/components/table'
import type { BackofficeStaffRow, StaffRole } from '@/lib/backoffice-types'

export function StaffTab({
  staff,
  currentUserId,
  onStaffChanged,
}: {
  staff: BackofficeStaffRow[]
  currentUserId?: string
  onStaffChanged: (nextStaff: BackofficeStaffRow[]) => void
}) {
  const [name, setName] = React.useState('')
  const [email, setEmail] = React.useState('')
  const [role, setRole] = React.useState<StaffRole>('support')
  const [busyKey, setBusyKey] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [inviteSecret, setInviteSecret] = React.useState<{
    email: string
    tempPassword: string
    setupLoginUrl: string
    emailSent: boolean
  } | null>(null)

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault()
    if (busyKey || !name.trim() || !email.trim()) return
    setBusyKey('invite')
    setError(null)
    try {
      const res = await fetch('/api/backoffice/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'invite',
          name: name.trim(),
          email: email.trim().toLowerCase(),
          role,
        }),
      })
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        staff?: BackofficeStaffRow[]
        tempPassword?: string
        setupLoginUrl?: string
        emailSent?: boolean
      }
      if (!res.ok || !payload.ok) {
        setError(payload.error || 'Failed to invite staff member.')
        return
      }
      if (Array.isArray(payload.staff)) {
        onStaffChanged(payload.staff)
      }
      if (payload.tempPassword && payload.setupLoginUrl) {
        setInviteSecret({
          email: email.trim().toLowerCase(),
          tempPassword: payload.tempPassword,
          setupLoginUrl: payload.setupLoginUrl,
          emailSent: Boolean(payload.emailSent),
        })
      }
      setName('')
      setEmail('')
    } finally {
      setBusyKey(null)
    }
  }

  async function runRowAction(
    key: string,
    body: Record<string, unknown>
  ): Promise<void> {
    if (busyKey) return
    setBusyKey(key)
    setError(null)
    try {
      const res = await fetch('/api/backoffice/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        staff?: BackofficeStaffRow[]
      }
      if (!res.ok || !payload.ok) {
        setError(payload.error || 'Staff action failed.')
        return
      }
      if (Array.isArray(payload.staff)) {
        onStaffChanged(payload.staff)
      }
    } finally {
      setBusyKey(null)
    }
  }

  const anyBusy = busyKey !== null

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Staff action failed</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {inviteSecret ? (
        <Alert>
          <AlertTitle>One-Time Backoffice Invite Ready ({inviteSecret.email})</AlertTitle>
          <AlertDescription className="grid gap-2 text-xs">
            <p>
              {inviteSecret.emailSent
                ? 'Invite email sent via Resend with Gmail Important headers.'
                : 'Share the 1-click setup link or temporary password securely with this staff member.'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void navigator.clipboard?.writeText(inviteSecret.tempPassword)}
              >
                Copy Temporary Password
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void navigator.clipboard?.writeText(inviteSecret.setupLoginUrl)}
              >
                Copy 1-Click Setup Link
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setInviteSecret(null)}
              >
                Dismiss
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Invite Backoffice Staff Member</CardTitle>
          <CardDescription>
            Provision isolated Backoffice staff accounts by role (Support, Admin, or Superadmin) with a 24-character CSPRNG initial password.
          </CardDescription>
          <CardAction>
            <Badge variant="outline">{staff.length} Staff</Badge>
          </CardAction>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleInvite(e)} className="grid min-w-0 grid-cols-1 gap-3 @xl/main:grid-cols-4">
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="staff-invite-name" className="min-h-5">Full Name</Label>
              <Input id="staff-invite-name" required disabled={anyBusy} value={name} onChange={(e) => setName(e.target.value)} placeholder="Staff name" />
            </div>
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="staff-invite-email" className="min-h-5">Email</Label>
              <Input id="staff-invite-email" type="email" required disabled={anyBusy} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="staff@acme.example" />
            </div>
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="staff-invite-role" className="min-h-5">Role</Label>
              <SelectBox
                id="staff-invite-role"
                value={role}
                disabled={anyBusy}
                onValueChange={(v) => setRole(v as StaffRole)}
                options={[
                  { value: 'support', label: 'Support' },
                  { value: 'admin', label: 'Admin' },
                  { value: 'superadmin', label: 'Superadmin' },
                ]}
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={anyBusy} className="w-full">
                {busyKey === 'invite' ? 'Inviting...' : 'Invite Staff Member'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Backoffice Staff Roster</CardTitle>
          <CardDescription>Isolated operations accounts with 2FA, Passkey, and session controls.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
            <Table className="min-w-[740px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Staff Member</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Security Posture</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {staff.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                      No Backoffice staff accounts found yet — run pnpm backoffice:bootstrap-owner or invite a staff member above.
                    </TableCell>
                  </TableRow>
                ) : (
                  staff.map((m) => {
                    const isSelf = m.id === currentUserId
                    return (
                      <TableRow key={m.id}>
                        <TableCell>
                          <div className="font-medium">{m.name}</div>
                          <div className="text-xs text-muted-foreground">@{m.username} · {m.email}</div>
                        </TableCell>
                        <TableCell>
                          <SelectBox
                            id={\`staff-role-\${m.id}\`}
                            value={m.role}
                            disabled={anyBusy || isSelf}
                            onValueChange={(nextRole) =>
                              void runRowAction(\`role:\${m.id}\`, {
                                action: 'update-role',
                                staffId: m.id,
                                role: nextRole,
                              })
                            }
                            options={[
                              { value: 'support', label: 'Support' },
                              { value: 'admin', label: 'Admin' },
                              { value: 'superadmin', label: 'Superadmin' },
                            ]}
                          />
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1.5">
                            <Badge variant={m.totpEnabled ? 'secondary' : 'outline'}>
                              {m.totpEnabled ? '2FA Active' : '2FA Off'}
                            </Badge>
                            <Badge variant="outline">{m.passkeysCount} Passkeys</Badge>
                            {m.mustChangePassword ? (
                              <Badge variant="outline">Temp Password</Badge>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={anyBusy}
                              onClick={() =>
                                void runRowAction(\`revoke:\${m.id}\`, {
                                  action: 'revoke-sessions',
                                  staffId: m.id,
                                })
                              }
                            >
                              Revoke Sessions
                            </Button>
                            {!isSelf ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={anyBusy}
                                onClick={() =>
                                  void runRowAction(\`remove:\${m.id}\`, {
                                    action: 'remove',
                                    staffId: m.id,
                                  })
                                }
                              >
                                Remove
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
`,
    ],
    [
      'apps/backoffice/components/views/emails-tab.tsx',
      `"use client"

import * as React from 'react'
import { Alert, AlertDescription, AlertTitle } from '@workspace/ui/components/alert'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import { Switch } from '@workspace/ui/components/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@workspace/ui/components/table'
import { Textarea } from '@workspace/ui/components/textarea'
import type { BackofficeEmailRow } from '@/lib/backoffice-types'

export function EmailsTab({
  emails,
  onEmailSent,
}: {
  emails: BackofficeEmailRow[]
  onEmailSent: (email: BackofficeEmailRow) => void
}) {
  const [replyTo, setReplyTo] = React.useState('')
  const [cc, setCc] = React.useState('')
  const [replySubject, setReplySubject] = React.useState('')
  const [replyBody, setReplyBody] = React.useState('')
  const [inReplyToMessageId, setInReplyToMessageId] = React.useState<string | null>(null)
  const [important, setImportant] = React.useState(false)
  const [sending, setSending] = React.useState(false)
  const [notice, setNotice] = React.useState<string | null>(null)

  async function handleSend(e: React.FormEvent) {
    e.preventDefault()
    if (sending || !replyTo.trim() || !replySubject.trim() || !replyBody.trim()) return
    setSending(true)
    setNotice(null)
    try {
      const res = await fetch('/api/backoffice/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: replyTo.trim(),
          cc: cc.trim() || undefined,
          subject: replySubject.trim(),
          body: replyBody.trim(),
          important,
          inReplyToMessageId,
        }),
      })
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        email?: BackofficeEmailRow
        deliveredViaResend?: boolean
      }
      if (!res.ok || !payload.ok || !payload.email) {
        setNotice(payload.error || 'Failed to send email.')
        return
      }
      onEmailSent(payload.email)
      setReplyTo('')
      setCc('')
      setReplySubject('')
      setReplyBody('')
      setInReplyToMessageId(null)
      setNotice(
        payload.deliveredViaResend
          ? 'Email sent via Resend Advanced Mode.'
          : 'Email recorded locally (configure RESEND_API_KEY to deliver live via Resend).'
      )
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      {notice ? (
        <Alert>
          <AlertTitle>Email status</AlertTitle>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Emails &amp; Resend Mailbox</CardTitle>
          <CardDescription>
            Inspect live Resend inbound and outbound emails, open or reply directly in Gmail when available, or reply in Resend Advanced Mode.
          </CardDescription>
          <CardAction>
            <Badge variant="outline">{emails.length} Emails</Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="grid min-w-0 grid-cols-1 gap-4">
          <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
            <Table className="min-w-[780px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Direction</TableHead>
                  <TableHead>From / To</TableHead>
                  <TableHead>Subject &amp; Routing</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {emails.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-10 text-center text-sm text-muted-foreground">
                      No emails loaded yet — set RESEND_RECEIVING_API_KEY (or RESEND_API_KEY) to view real inbound and outbound Resend emails, or send one below.
                    </TableCell>
                  </TableRow>
                ) : (
                  emails.map((em) => (
                    <TableRow key={em.id}>
                      <TableCell>
                        <div className="flex flex-wrap gap-1.5">
                          <Badge variant={em.direction === 'inbound' ? 'secondary' : 'outline'}>
                            {em.direction === 'inbound' ? 'Inbound' : 'Outbound'}
                          </Badge>
                          <Badge variant="outline">{em.status}</Badge>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium">{em.from}</div>
                        <div className="text-muted-foreground">To: {em.to.join(', ')}</div>
                      </TableCell>
                      <TableCell>
                        <div className="text-sm font-medium">{em.subject}</div>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          <Badge variant="outline">{em.providerLabel}</Badge>
                          <Badge variant={em.gmailMode === 'direct_thread' ? 'secondary' : 'outline'}>
                            {em.gmailMode === 'direct_thread'
                              ? 'In Gmail'
                              : em.gmailMode === 'compose_via_gmail'
                                ? 'Gmail Compose'
                                : 'Resend Advanced Mode'}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {em.gmailThreadUrl ? (
                            <a href={em.gmailThreadUrl} target="_blank" rel="noopener noreferrer">
                              <Button type="button" size="sm" variant="outline">
                                Open in Gmail
                              </Button>
                            </a>
                          ) : null}
                          {em.gmailReplyUrl ? (
                            <a href={em.gmailReplyUrl} target="_blank" rel="noopener noreferrer">
                              <Button type="button" size="sm" variant="outline">
                                Reply in Gmail
                              </Button>
                            </a>
                          ) : null}
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setReplyTo(em.direction === 'inbound' ? em.from : em.to[0] || '')
                              setReplySubject(em.subject.startsWith('Re:') ? em.subject : \`Re: \${em.subject}\`)
                              setInReplyToMessageId(em.messageId ?? null)
                            }}
                          >
                            Reply via Resend
                          </Button>
                          <a href={em.resendDashboardUrl} target="_blank" rel="noopener noreferrer">
                            <Button type="button" size="sm" variant="ghost">
                              Resend
                            </Button>
                          </a>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <form onSubmit={(e) => void handleSend(e)} className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold">Resend Advanced Mode Composer</div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Switch
                  id="bo-email-important"
                  checked={important}
                  onCheckedChange={setImportant}
                  aria-label="Mark email as Gmail Important"
                />
                <Label htmlFor="bo-email-important" className="text-xs font-normal text-muted-foreground">
                  Mark Important in Gmail
                </Label>
              </div>
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-3 @xl/main:grid-cols-3">
              <div className="grid min-w-0 content-start gap-1.5">
                <Label htmlFor="bo-email-to" className="min-h-5">To</Label>
                <Input id="bo-email-to" type="email" required disabled={sending} value={replyTo} onChange={(e) => setReplyTo(e.target.value)} placeholder="recipient@example.com" />
              </div>
              <div className="grid min-w-0 content-start gap-1.5">
                <Label htmlFor="bo-email-cc" className="min-h-5">CC (optional)</Label>
                <Input id="bo-email-cc" disabled={sending} value={cc} onChange={(e) => setCc(e.target.value)} placeholder="team@example.com" />
              </div>
              <div className="grid min-w-0 content-start gap-1.5">
                <Label htmlFor="bo-email-subject" className="min-h-5">Subject</Label>
                <Input id="bo-email-subject" required disabled={sending} value={replySubject} onChange={(e) => setReplySubject(e.target.value)} placeholder="Re: ..." />
              </div>
            </div>
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="bo-email-body" className="min-h-5">Message</Label>
              <Textarea id="bo-email-body" required disabled={sending} rows={4} value={replyBody} onChange={(e) => setReplyBody(e.target.value)} placeholder="Write your reply..." />
            </div>
            <Button type="submit" disabled={sending} className="w-fit">
              {sending ? 'Sending...' : 'Send via Resend'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
`,
    ],
    [
      'apps/backoffice/components/views/alerts-tab.tsx',
      `"use client"

import * as React from 'react'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@workspace/ui/components/table'
import type {
  BackofficeThirdPartyAlertRow,
  BackofficeThirdPartyWatchdogRow,
} from '@/lib/backoffice-types'

export function AlertsTab({
  alerts,
  watchdogServices = [],
  onNavigateTab,
}: {
  alerts: BackofficeThirdPartyAlertRow[]
  watchdogServices?: BackofficeThirdPartyWatchdogRow[]
  onNavigateTab: (tab: BackofficeThirdPartyAlertRow['linkedTab']) => void
}) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Live 3rd-Party Integration Watchdog</CardTitle>
          <CardDescription>
            Runtime configuration posture of third-party providers connected to this project.
          </CardDescription>
          <CardAction>
            <Badge variant="outline">{watchdogServices.length} Services</Badge>
          </CardAction>
        </CardHeader>
        <CardContent>
          <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
            <Table className="min-w-[700px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Service</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Details</TableHead>
                  <TableHead className="text-right">Links</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {watchdogServices.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                      No third-party watchdog checks loaded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  watchdogServices.map((svc) => (
                    <TableRow key={svc.id}>
                      <TableCell>
                        <div className="font-medium">{svc.name}</div>
                        <div className="text-xs text-muted-foreground">{svc.category}</div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={svc.state === 'healthy' ? 'secondary' : 'outline'}>
                          {svc.state === 'healthy' ? 'Configured' : 'Standby'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{svc.detail}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button type="button" size="sm" variant="outline" onClick={() => onNavigateTab(svc.linkedTab)}>
                            {svc.linkedTabLabel}
                          </Button>
                          <a href={svc.consoleUrl} target="_blank" rel="noopener noreferrer">
                            <Button type="button" size="sm" variant="ghost">
                              Console
                            </Button>
                          </a>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Historical 3rd-Party Alerts &amp; Email Reports</CardTitle>
          <CardDescription>
            Automated third-party email alerts and DMARC/provider reports cross-linked directly to existing Backoffice menus.
          </CardDescription>
          <CardAction>
            <Badge variant="outline">{alerts.length} Alerts</Badge>
          </CardAction>
        </CardHeader>
        <CardContent>
          <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
            <Table className="min-w-[700px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Provider</TableHead>
                  <TableHead>Severity</TableHead>
                  <TableHead>Report / Alert</TableHead>
                  <TableHead className="text-right">Connected Menu</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {alerts.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                      No 3rd-party alerts or provider reports recorded yet — configure RESEND_RECEIVING_API_KEY to aggregate inbound provider alerts automatically.
                    </TableCell>
                  </TableRow>
                ) : (
                  alerts.map((al) => (
                    <TableRow key={al.id}>
                      <TableCell className="font-medium">{al.providerLabel}</TableCell>
                      <TableCell>
                        <Badge variant={al.severity === 'critical' ? 'destructive' : 'secondary'}>
                          {al.severity}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="text-sm font-medium">{al.title}</div>
                        <div className="text-xs text-muted-foreground">{al.summary}</div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button type="button" size="sm" variant="outline" onClick={() => onNavigateTab(al.linkedTab)}>
                            {al.linkedTabLabel}
                          </Button>
                          {al.gmailThreadUrl ? (
                            <a href={al.gmailThreadUrl} target="_blank" rel="noopener noreferrer">
                              <Button type="button" size="sm" variant="ghost">
                                Gmail
                              </Button>
                            </a>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
`,
    ],
    [
      'apps/backoffice/components/views/cookies-tab.tsx',
      `"use client"

import * as React from 'react'
import { Badge } from '@workspace/ui/components/badge'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@workspace/ui/components/card'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@workspace/ui/components/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@workspace/ui/components/tabs'
import type {
  BackofficeActiveSessionCookieRow,
  BackofficeCookieConsentRow,
  BackofficeCookieReceiptRow,
} from '@/lib/backoffice-types'

export function CookiesTab({
  cookies,
  cookieSessions = [],
  cookieReceipts = [],
}: {
  cookies: BackofficeCookieConsentRow[]
  cookieSessions?: BackofficeActiveSessionCookieRow[]
  cookieReceipts?: BackofficeCookieReceiptRow[]
}) {
  const [query, setQuery] = React.useState('')
  const q = query.trim().toLowerCase()

  const filteredCookies = React.useMemo(
    () =>
      !q
        ? cookies
        : cookies.filter((row) =>
            [row.name, row.email, row.surface, row.browserSummary ?? '']
              .join(' ')
              .toLowerCase()
              .includes(q)
          ),
    [cookies, q]
  )
  const filteredSessions = React.useMemo(
    () =>
      !q
        ? cookieSessions
        : cookieSessions.filter((row) =>
            [row.actorName, row.actorEmail, row.cookieName, row.realm, row.browserSummary ?? '']
              .join(' ')
              .toLowerCase()
              .includes(q)
          ),
    [cookieSessions, q]
  )
  const filteredReceipts = React.useMemo(
    () =>
      !q
        ? cookieReceipts
        : cookieReceipts.filter((row) =>
            [row.actorLabel, row.surface, row.browserSummary ?? '']
              .join(' ')
              .toLowerCase()
              .includes(q)
          ),
    [cookieReceipts, q]
  )

  const confirmedCount = cookies.filter((c) => c.confirmed).length
  const prefCount = cookies.filter((c) => c.confirmed && c.preferences).length
  const analyticsCount = cookies.filter((c) => c.confirmed && c.analytics).length
  const gpcCount =
    cookies.filter((c) => c.gpcHonored).length +
    cookieReceipts.filter((r) => r.actorType === 'visitor' && r.gpcHonored).length

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <div className="grid min-w-0 grid-cols-1 gap-4 @xl/main:grid-cols-2 @4xl/main:grid-cols-4">
        <Card>
          <CardHeader>
            <CardDescription>Confirmed Consents</CardDescription>
            <CardTitle className="text-2xl">
              {confirmedCount} / {cookies.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {Math.max(0, cookies.length - confirmedCount)} awaiting Cookie banner choice
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Opt-In Categories</CardDescription>
            <CardTitle className="text-2xl">
              {prefCount} Pref · {analyticsCount} Anl
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            CJEU Planet49 opt-in only (unchecked by default)
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Sec-GPC Protected</CardDescription>
            <CardTitle className="text-2xl">{gpcCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Optional analytics suppressed via Sec-GPC / DNT
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Active Session Cookies</CardDescription>
            <CardTitle className="text-2xl">{cookieSessions.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {cookieReceipts.length} consent receipt event(s) recorded
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Cookies &amp; Consent Telemetry</CardTitle>
          <CardDescription>
            Real-time user cookie consent records (eggy_cookie_consent), active first-party session cookies, and zero-PII visitor receipts.
          </CardDescription>
          <CardAction>
            <Badge variant="outline">{cookies.length} Users</Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="grid min-w-0 grid-cols-1 gap-4">
          <div className="grid min-w-0 content-start gap-1.5">
            <Label htmlFor="bo-cookies-search" className="min-h-5">
              Search users, cookies, or browsers
            </Label>
            <Input
              id="bo-cookies-search"
              placeholder="Filter by name, email, cookie name, surface, or browser..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <Tabs defaultValue="consents">
            <TabsList>
              <TabsTrigger value="consents">
                User Cookie Consents ({filteredCookies.length})
              </TabsTrigger>
              <TabsTrigger value="sessions">
                Active Session Cookies ({filteredSessions.length})
              </TabsTrigger>
              <TabsTrigger value="receipts">
                Recent Consent Receipts ({filteredReceipts.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="consents">
              <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
                <Table className="min-w-[700px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>User</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Categories</TableHead>
                      <TableHead>Privacy Signal</TableHead>
                      <TableHead>Browser &amp; Updated</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredCookies.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                          {cookies.length === 0
                            ? 'No user cookie consent records collected yet — records appear once users sign up and respond to the Cookie banner.'
                            : 'No users match the current filter.'}
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredCookies.map((row) => (
                        <TableRow key={row.userId}>
                          <TableCell>
                            <div className="font-medium">{row.name}</div>
                            <div className="text-xs text-muted-foreground">{row.email}</div>
                          </TableCell>
                          <TableCell>
                            <Badge variant={row.confirmed ? 'secondary' : 'outline'}>
                              {row.confirmed ? 'Confirmed' : 'Not confirmed yet'}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1.5">
                              <Badge variant="outline">Essential: On</Badge>
                              <Badge variant={row.confirmed && row.preferences ? 'secondary' : 'outline'}>
                                Preferences: {row.confirmed ? (row.preferences ? 'On' : 'Off') : 'Default Off'}
                              </Badge>
                              <Badge variant={row.confirmed && row.analytics ? 'secondary' : 'outline'}>
                                Analytics: {row.confirmed ? (row.analytics ? 'On' : 'Off') : 'Default Off'}
                              </Badge>
                            </div>
                          </TableCell>
                          <TableCell>
                            {row.gpcHonored ? (
                              <Badge variant="secondary">Sec-GPC Honored</Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground">Standard</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {row.browserSummary || 'Browser not recorded'} · {row.updatedAt || 'Awaiting user response on Cookie banner'}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>

            <TabsContent value="sessions">
              <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
                <Table className="min-w-[700px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Cookie Name</TableHead>
                      <TableHead>Realm</TableHead>
                      <TableHead>Account</TableHead>
                      <TableHead>Browser &amp; IP</TableHead>
                      <TableHead>Expires</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredSessions.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                          No active first-party session cookies are currently open.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredSessions.map((sess) => (
                        <TableRow key={sess.id}>
                          <TableCell className="font-mono text-xs">{sess.cookieName}</TableCell>
                          <TableCell>
                            <Badge variant="outline">{sess.realm}</Badge>
                          </TableCell>
                          <TableCell className="text-xs">
                            <div className="font-medium">{sess.actorName}</div>
                            <div className="text-muted-foreground">{sess.actorEmail}</div>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {sess.browserSummary || 'Browser not recorded'} · {sess.ipMasked || 'IP not recorded'}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {new Date(sess.expiresAt).toLocaleString()}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>

            <TabsContent value="receipts">
              <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
                <Table className="min-w-[680px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Actor</TableHead>
                      <TableHead>Surface</TableHead>
                      <TableHead>Confirmed Choices</TableHead>
                      <TableHead>Recorded At</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredReceipts.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                          No cookie consent confirmation events received yet.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredReceipts.map((ev) => (
                        <TableRow key={ev.id}>
                          <TableCell className="text-xs">
                            <Badge variant="outline" className="mr-1.5">
                              {ev.actorType === 'user' ? 'User' : 'Visitor (Zero-PII)'}
                            </Badge>
                            {ev.actorLabel}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">{ev.surface}</TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1.5">
                              <Badge variant={ev.preferences ? 'secondary' : 'outline'}>
                                Preferences: {ev.preferences ? 'On' : 'Off'}
                              </Badge>
                              <Badge variant={ev.analytics ? 'secondary' : 'outline'}>
                                Analytics: {ev.analytics ? 'On' : 'Off'}
                              </Badge>
                              {ev.gpcHonored ? <Badge variant="secondary">Sec-GPC</Badge> : null}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {new Date(ev.recordedAt).toLocaleString()}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  )
}
`,
    ],
    [
      'apps/backoffice/components/backoffice-console-shell.tsx',
      `"use client"

import * as React from 'react'
import { useRouter } from 'next/navigation'
import {
  Bell,
  KeyRound,
  LayoutDashboard,
  Lock,
  Moon,
  Shield,
  ShieldCheck,
  Sun,
  UserCircle,
} from '${iconImport}'
import { Button } from '@workspace/ui/components/button'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from '@workspace/ui/components/sidebar'
import {
  BackofficeRightSidebarBoundary,
  MobileRightActivityTrigger,
} from '@/components/backoffice-right-sidebar'
import { SiteLegalFooter } from '@/components/site-legal-footer'
import { AlertsTab } from '@/components/views/alerts-tab'
import { AuditTab } from '@/components/views/audit-tab'
import { BroadcastsTab } from '@/components/views/broadcasts-tab'
import { CookiesTab } from '@/components/views/cookies-tab'
import { EmailsTab } from '@/components/views/emails-tab'
import { IncidentsTab } from '@/components/views/incidents-tab'
import { OverviewTab } from '@/components/views/overview-tab'
import { SecurityTab } from '@/components/views/security-tab'
import { StaffTab } from '@/components/views/staff-tab'
import { TicketsTab } from '@/components/views/tickets-tab'
import { UsersTab } from '@/components/views/users-tab'
import { WorkspacesTab } from '@/components/views/workspaces-tab'
import type { BackofficeSnapshot, BackofficeViewer } from '@/lib/backoffice-types'
import {
  APP_VERSION,
  resolveMainLandingUrl,
  SITE_NAME,
  type RuntimeStageLabel,
} from '@/lib/site-config'

export type BackofficeTabId =
  | 'overview'
  | 'users'
  | 'staff'
  | 'workspaces'
  | 'cookies'
  | 'emails'
  | 'alerts'
  | 'tickets'
  | 'incidents'
  | 'broadcasts'
  | 'audit'
  | 'security'

const NAV_ITEMS: ReadonlyArray<{
  id: BackofficeTabId
  label: string
  icon: React.ComponentType<{ className?: string }>
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'users', label: 'Users & Subscriptions', icon: UserCircle },
  { id: 'staff', label: 'Staff & Access', icon: Shield },
  { id: 'workspaces', label: 'Workspaces & Billing', icon: ShieldCheck },
  { id: 'cookies', label: 'Cookies & Consent', icon: ShieldCheck },
  { id: 'emails', label: 'Emails & Resend', icon: Bell },
  { id: 'alerts', label: '3rd-Party Alerts', icon: Bell },
  { id: 'tickets', label: 'Support Tickets', icon: Bell },
  { id: 'incidents', label: 'Status Incidents', icon: ShieldCheck },
  { id: 'broadcasts', label: 'Broadcasts', icon: Bell },
  { id: 'audit', label: 'Audit Logs', icon: Lock },
]

export function BackofficeConsoleShell({
  viewer,
  initialData,
  initialTab = 'overview',
  stageLabel = 'LOCAL',
}: {
  viewer: BackofficeViewer
  initialData: BackofficeSnapshot
  initialTab?: BackofficeTabId
  stageLabel?: RuntimeStageLabel
}) {
  const router = useRouter()
  const [activeTab, setActiveTab] = React.useState<BackofficeTabId>(initialTab)
  const [data, setData] = React.useState<BackofficeSnapshot>(initialData)
  const [accountMenuOpen, setAccountMenuOpen] = React.useState(false)
  const [signOutError, setSignOutError] = React.useState<string | null>(null)
  const [theme, setTheme] = React.useState<'dark' | 'light'>(${JSON.stringify(defaultTheme)})

  React.useEffect(() => {
    setTheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light')
  }, [])

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    document.documentElement.classList.toggle('dark', next === 'dark')
  }

  async function handleSignOut() {
    setSignOutError(null)
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST' })
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string }
        setSignOutError(body.error || 'Sign-out failed; session is still active. Please retry.')
        setAccountMenuOpen(true)
        return
      }
    } catch {
      setSignOutError('Network error during sign-out; session may still be active. Please retry.')
      setAccountMenuOpen(true)
      return
    }
    router.replace('/login')
    router.refresh()
  }

  const activeTabLabel =
    activeTab === 'security'
      ? 'Account Security'
      : (NAV_ITEMS.find((item) => item.id === activeTab)?.label ?? 'Overview')
  const userName = viewer.user?.name || 'Operations Staff'
  const userEmail = viewer.user?.email || 'ops@acme.example'
  const initials = userName.slice(0, 2).toUpperCase()
  const resolvedAvatarUrl =
    viewer.user?.avatarUrl ||
    data.users.find((u) => u.email.toLowerCase() === userEmail.toLowerCase())?.avatarUrl ||
    null

  return (
    <SidebarProvider>
      <Sidebar variant="inset" collapsible="icon">
        <SidebarHeader className="p-3">
          <a
            href={resolveMainLandingUrl()}
            title="Back to Landing Page"
            className="flex items-center gap-2.5 font-semibold text-foreground"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
              ${brandInitial}
            </span>
            <span className="truncate">{SITE_NAME}</span>
          </a>
        </SidebarHeader>

        <SidebarContent className="min-h-0 flex-1 overflow-y-auto px-2">
          <SidebarGroup>
            <SidebarGroupLabel>Operations</SidebarGroupLabel>
            <SidebarMenu>
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon
                return (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton
                      isActive={activeTab === item.id}
                      onClick={() => React.startTransition(() => setActiveTab(item.id))}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="grid gap-2 border-t border-sidebar-border p-3">
          {accountMenuOpen ? (
            <div className="grid gap-1 rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-sm">
              <div className="flex items-center gap-2.5 px-2 py-1.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/15 text-xs font-semibold text-primary">
                  {resolvedAvatarUrl ? (
                    <img
                      src={resolvedAvatarUrl}
                      alt={userName}
                      className="h-full w-full rounded-full object-cover"
                    />
                  ) : (
                    initials
                  )}
                </span>
                <div className="grid min-w-0 flex-1 text-left leading-tight">
                  <span className="truncate text-xs font-medium text-foreground">{userName}</span>
                  <span className="truncate text-[11px] text-muted-foreground">{userEmail}</span>
                </div>
              </div>
              <Button
                type="button"
                variant={activeTab === 'security' ? 'secondary' : 'ghost'}
                size="sm"
                className="w-full justify-start"
                onClick={() => {
                  setAccountMenuOpen(false)
                  React.startTransition(() => setActiveTab('security'))
                }}
              >
                <KeyRound className="h-4 w-4" />
                <span>Account Security</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={toggleTheme}
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                <span>Theme: {theme === 'dark' ? 'Dark' : 'Light'}</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={() => void handleSignOut()}
              >
                <Lock className="h-4 w-4" />
                <span>{signOutError ? 'Retry sign out' : 'Sign out'}</span>
              </Button>
              {signOutError ? (
                <p role="alert" className="px-2 py-1 text-[11px] text-destructive">
                  {signOutError}
                </p>
              ) : null}
            </div>
          ) : null}

          <Button
            type="button"
            variant={activeTab === 'security' ? 'secondary' : 'outline'}
            size="sm"
            className="w-full justify-start"
            onClick={() => setAccountMenuOpen((v) => !v)}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/15 text-[10px] font-semibold text-primary">
              {resolvedAvatarUrl ? (
                <img
                  src={resolvedAvatarUrl}
                  alt={userName}
                  className="h-full w-full rounded-full object-cover"
                />
              ) : (
                initials
              )}
            </span>
            <span className="truncate text-xs">{userName}</span>
          </Button>

          <div className="flex items-center justify-between px-1 text-[11px] text-muted-foreground">
            <span className="font-mono">{APP_VERSION}</span>
            {stageLabel !== 'PROD' ? (
              <span className="font-mono">{stageLabel.toLowerCase()}</span>
            ) : null}
          </div>
        </SidebarFooter>
      </Sidebar>

      <BackofficeRightSidebarBoundary initialNotifications={data.notifications}>
        <SidebarInset className="min-w-0">
          <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-border bg-background/95 px-4 backdrop-blur-sm md:rounded-t-xl">
            <div className="flex min-w-0 items-center gap-2">
              <SidebarTrigger />
              <span className="truncate text-sm font-semibold">{activeTabLabel}</span>
            </div>
            <div className="flex items-center gap-2">
              <MobileRightActivityTrigger />
            </div>
          </header>

          <main className="@container/main mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
            {viewer.user?.mustChangePassword && activeTab !== 'security' ? (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 p-3 text-xs">
                <span className="font-medium text-foreground">
                  Recommended first-time setup: replace your Eggy-generated password, then configure Phone OTP, Backoffice 2FA, and Passkey.
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => React.startTransition(() => setActiveTab('security'))}
                >
                  Open Account Security
                </Button>
              </div>
            ) : null}
            {activeTab === 'overview' ? <OverviewTab data={data} /> : null}
            {activeTab === 'users' ? (
              <UsersTab
                users={data.users}
                onUpdateUser={(id, patch) =>
                  setData((prev) => ({
                    ...prev,
                    users: prev.users.map((u) => (u.id === id ? { ...u, ...patch } : u)),
                    audits: [
                      {
                        id: \`aud_\${Date.now()}\`,
                        actorEmail: viewer.user?.email || 'ops@acme.example',
                        action: 'user.updated',
                        target: id,
                        createdAt: new Date().toISOString(),
                      },
                      ...prev.audits,
                    ],
                  }))
                }
              />
            ) : null}
            {activeTab === 'staff' ? (
              <StaffTab
                staff={data.staff}
                currentUserId={viewer.user?.id}
                onStaffChanged={(nextStaff) =>
                  setData((prev) => ({
                    ...prev,
                    staff: nextStaff,
                  }))
                }
              />
            ) : null}
            {activeTab === 'workspaces' ? (
              <WorkspacesTab
                workspaces={data.workspaces}
                onToggleSuspend={(id) =>
                  setData((prev) => ({
                    ...prev,
                    workspaces: prev.workspaces.map((w) =>
                      w.id === id ? { ...w, suspended: !w.suspended } : w
                    ),
                  }))
                }
              />
            ) : null}
            {activeTab === 'cookies' ? (
              <CookiesTab
                cookies={data.cookies}
                cookieSessions={data.cookieSessions}
                cookieReceipts={data.cookieReceipts}
              />
            ) : null}
            {activeTab === 'emails' ? (
              <EmailsTab
                emails={data.emails}
                onEmailSent={(email) =>
                  setData((prev) => ({
                    ...prev,
                    emails: [email, ...prev.emails],
                  }))
                }
              />
            ) : null}
            {activeTab === 'alerts' ? (
              <AlertsTab
                alerts={data.alerts}
                watchdogServices={data.watchdogServices}
                onNavigateTab={(tab) => React.startTransition(() => setActiveTab(tab))}
              />
            ) : null}
            {activeTab === 'tickets' ? (
              <TicketsTab
                tickets={data.tickets}
                onResolveTicket={(id) =>
                  setData((prev) => ({
                    ...prev,
                    tickets: prev.tickets.map((t) =>
                      t.id === id ? { ...t, status: 'resolved' } : t
                    ),
                  }))
                }
              />
            ) : null}
            {activeTab === 'incidents' ? (
              <IncidentsTab
                incidents={data.incidents}
                onCreateIncident={(title) =>
                  setData((prev) => ({
                    ...prev,
                    incidents: [
                      {
                        id: \`inc_\${Date.now()}\`,
                        title,
                        severity: 'minor',
                        status: 'investigating',
                        updatedAt: new Date().toISOString(),
                      },
                      ...prev.incidents,
                    ],
                  }))
                }
              />
            ) : null}
            {activeTab === 'broadcasts' ? (
              <BroadcastsTab
                onSendBroadcast={({ title, body }) =>
                  setData((prev) => ({
                    ...prev,
                    notifications: [
                      { id: \`ntf_\${Date.now()}\`, title, message: body, read: false },
                      ...prev.notifications,
                    ],
                  }))
                }
              />
            ) : null}
            {activeTab === 'audit' ? <AuditTab audits={data.audits} /> : null}
            {activeTab === 'security' ? <SecurityTab viewer={viewer} /> : null}
          </main>

          <SiteLegalFooter variant="dashboard" />
        </SidebarInset>
      </BackofficeRightSidebarBoundary>
    </SidebarProvider>
  )
}
`,
    ],
    [
      'apps/backoffice/app/layout.tsx',
      `import type { Metadata, Viewport } from 'next'
import { JetBrains_Mono, Outfit } from 'next/font/google'
import '@workspace/ui/globals.css'
import { resolveBackofficeOrigin, SITE_NAME } from '@/lib/site-config'

const fontSans = Outfit({ subsets: ['latin'], display: 'swap', variable: '--font-sans' })
const fontMono = JetBrains_Mono({ subsets: ['latin'], display: 'swap', variable: '--font-mono' })

export const metadata: Metadata = {
  metadataBase: new URL(resolveBackofficeOrigin()),
  title: {
    default: SITE_NAME,
    template: \`%s | \${SITE_NAME}\`,
  },
  description: ${JSON.stringify(`VPN-restricted operations console for ${brandName}.`)},
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false },
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="${htmlClass}" suppressHydrationWarning>
      <body className={\`\${fontSans.variable} \${fontMono.variable} min-h-svh bg-background font-sans text-foreground antialiased has-data-[variant=inset]:bg-sidebar\`}>
        {children}
      </body>
    </html>
  )
}
`,
    ],
    [
      'apps/backoffice/app/page.tsx',
      `import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { BackofficeConsoleShell } from '@/components/backoffice-console-shell'
import { BackofficeVpnRequiredCard } from '@/components/backoffice-vpn-required-card'
import {
  getBackofficeSnapshotAsync,
  getServerBackofficeViewer,
} from '@/lib/backoffice-session-server'
import { resolveRuntimeStageLabel } from '@/lib/site-config'
import { evaluateBackofficeVpnAccessAsync } from '@/lib/vpn-access'

export default async function BackofficeHomePage() {
  const hdrs = await headers()
  const vpn = await evaluateBackofficeVpnAccessAsync({ headers: hdrs })
  if (!vpn.allowed) {
    return <BackofficeVpnRequiredCard maskedClientIp={vpn.maskedClientIp} />
  }

  const viewer = await getServerBackofficeViewer({ vpnReason: vpn.reason })
  if (!viewer.authenticated || !viewer.authorized) {
    redirect('/login')
  }

  const stageLabel = resolveRuntimeStageLabel(hdrs.get('host'))
  const initialData = await getBackofficeSnapshotAsync()
  return (
    <BackofficeConsoleShell
      viewer={viewer}
      initialData={initialData}
      initialTab={viewer.user?.mustChangePassword ? 'security' : 'overview'}
      stageLabel={stageLabel}
    />
  )
}
`,
    ],
    [
      'apps/backoffice/app/loading.tsx',
      `export default function Loading() {
  return (
    <div className="flex min-h-svh items-center justify-center bg-sidebar text-sm text-muted-foreground">
      Loading Backoffice...
    </div>
  )
}
`,
    ],
    [
      'apps/backoffice/app/login/page.tsx',
      `import type { Metadata } from 'next'
import { BackofficeLoginShell } from '@/components/backoffice-login-shell'

export const metadata: Metadata = {
  title: 'Sign In',
  robots: { index: false, follow: false },
}

export default async function BackofficeLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string }>
}) {
  const query = await searchParams
  const nextPath =
    typeof query.next === 'string' && query.next.startsWith('/') && !query.next.startsWith('//')
      ? query.next
      : '/'
  return (
    <BackofficeLoginShell
      nextPath={nextPath}
      passwordResetSuccess={query.reset === '1'}
    />
  )
}
`,
    ],
    [
      'apps/backoffice/app/forgot/page.tsx',
      `import type { Metadata } from 'next'
import { BackofficeForgotResetShell } from '@/components/backoffice-forgot-reset-shell'

export const metadata: Metadata = {
  title: 'Forgot Password',
  robots: { index: false, follow: false },
}

export default function BackofficeForgotPage() {
  return <BackofficeForgotResetShell mode="forgot" />
}
`,
    ],
    [
      'apps/backoffice/app/reset/page.tsx',
      `import type { Metadata } from 'next'
import { BackofficeForgotResetShell } from '@/components/backoffice-forgot-reset-shell'

export const metadata: Metadata = {
  title: 'Reset Password',
  robots: { index: false, follow: false },
}

export default async function BackofficeResetPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>
}) {
  const query = await searchParams
  return <BackofficeForgotResetShell mode="reset" token={query.token ?? ''} />
}
`,
    ],
    [
      'apps/backoffice/app/vpn-required/page.tsx',
      `import { headers } from 'next/headers'
import type { Metadata } from 'next'
import { BackofficeVpnRequiredCard } from '@/components/backoffice-vpn-required-card'
import { extractTrustedBackofficeClientIp, maskBackofficeClientIp } from '@/lib/vpn-access'

export const metadata: Metadata = {
  title: 'Private VPN Access Only',
  robots: { index: false, follow: false },
}

export default async function VpnRequiredPage() {
  const hdrs = await headers()
  const maskedIp = maskBackofficeClientIp(extractTrustedBackofficeClientIp(hdrs))
  return <BackofficeVpnRequiredCard maskedClientIp={maskedIp} />
}
`,
    ],
    [
      'apps/backoffice/app/terms/page.tsx',
      `import Link from 'next/link'
import { Button } from '@workspace/ui/components/button'
import { BackofficeStandaloneHeader } from '@/components/backoffice-standalone-header'
import { SiteLegalFooter } from '@/components/site-legal-footer'
import { SITE_NAME } from '@/lib/site-config'

export default function BackofficeTermsPage() {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <BackofficeStandaloneHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-6 py-12">
        <h1 className="text-3xl font-bold">{SITE_NAME} Terms of Service</h1>
        <p className="text-sm text-muted-foreground">
          Authorized staff access is governed by private VPN policies, RBAC auditing, and mandatory Passkey/MFA security controls.
        </p>
        <Link href="/login">
          <Button variant="outline" size="sm">
            Back to Sign In
          </Button>
        </Link>
      </main>
      <SiteLegalFooter variant="standalone" />
    </div>
  )
}
`,
    ],
    [
      'apps/backoffice/app/privacy/page.tsx',
      `import Link from 'next/link'
import { Button } from '@workspace/ui/components/button'
import { BackofficeStandaloneHeader } from '@/components/backoffice-standalone-header'
import { SiteLegalFooter } from '@/components/site-legal-footer'
import { SITE_NAME } from '@/lib/site-config'

export default function BackofficePrivacyPage() {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <BackofficeStandaloneHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-6 py-12">
        <h1 className="text-3xl font-bold">{SITE_NAME} Privacy Policy</h1>
        <p className="text-sm text-muted-foreground">
          All administrative actions are logged for security compliance and protected under zero-trust VPN access controls.
        </p>
        <p className="text-sm text-muted-foreground">
          When optional Tailscale Control-Plane verification (read-only devices:core:read) is enabled, Backoffice verifies active connected device OS families and public endpoints; for CGNAT and IPv6 DNS64/NAT64 carrier networks, only anonymized /24 IPv4 and /48 IPv6 routing prefixes are queried for BGP ASN and ISO country continuity without transmitting full client host IPs or /64//128 IPv6 interface identifiers over DNS.
        </p>
        <Link href="/login">
          <Button variant="outline" size="sm">
            Back to Sign In
          </Button>
        </Link>
      </main>
      <SiteLegalFooter variant="standalone" />
    </div>
  )
}
`,
    ],
    [
      'apps/backoffice/app/not-found.tsx',
      `import Link from 'next/link'
import { Button } from '@workspace/ui/components/button'
import { BackofficeStandaloneHeader } from '@/components/backoffice-standalone-header'
import { SiteLegalFooter } from '@/components/site-legal-footer'

export default function NotFound() {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <BackofficeStandaloneHeader />
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-2xl font-bold">Backoffice route not found</h1>
        <p className="text-sm text-muted-foreground">
          The requested operations view does not exist.
        </p>
        <Link href="/">
          <Button size="sm">Return to Backoffice</Button>
        </Link>
      </main>
      <SiteLegalFooter variant="standalone" />
    </div>
  )
}
`,
    ],
    [
      'apps/backoffice/app/error.tsx',
      `"use client"

import { Button } from '@workspace/ui/components/button'
import { BackofficeStandaloneHeader } from '@/components/backoffice-standalone-header'
import { SiteLegalFooter } from '@/components/site-legal-footer'

export default function BackofficeError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <BackofficeStandaloneHeader />
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
        <h2 className="text-xl font-semibold">Backoffice view unavailable</h2>
        <Button size="sm" onClick={() => reset()}>
          Try Again
        </Button>
      </main>
      <SiteLegalFooter variant="standalone" />
    </div>
  )
}
`,
    ],
    [
      'apps/backoffice/app/global-error.tsx',
      `"use client"

import { Button } from '@workspace/ui/components/button'
import { SiteLegalFooter } from '@/components/site-legal-footer'

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en" className="${htmlClass}">
      <body className="flex min-h-svh flex-col bg-background text-foreground has-data-[variant=inset]:bg-sidebar">
        <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
          <h2 className="text-xl font-semibold">Unexpected Backoffice Error</h2>
          <Button size="sm" onClick={() => reset()}>
            Reload
          </Button>
        </main>
        <SiteLegalFooter variant="standalone" />
      </body>
    </html>
  )
}
`,
    ],
    [
      'apps/backoffice/app/robots.ts',
      `import type { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', disallow: ['/'] }],
  }
}
`,
    ],
    [
      'apps/backoffice/app/sitemap.ts',
      `import type { MetadataRoute } from 'next'

export default function sitemap(): MetadataRoute.Sitemap {
  return []
}
`,
    ],
    [
      'apps/backoffice/app/manifest.ts',
      `import type { MetadataRoute } from 'next'
import { SITE_NAME } from '@/lib/site-config'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: SITE_NAME,
    short_name: SITE_NAME,
    start_url: '/',
    display: 'standalone',
    background_color: '#09090b',
    theme_color: '#09090b',
  }
}
`,
    ],
    [
      'apps/backoffice/app/api/health/route.ts',
      `import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { APP_VERSION, SITE_NAME } from '@/lib/site-config'

export const runtime = 'nodejs'

export function GET(request: Request) {
  const requestId = request.headers.get('x-request-id')?.trim() || randomUUID()
  return NextResponse.json(
    {
      ok: true,
      service: SITE_NAME,
      version: APP_VERSION,
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
        'X-Request-Id': requestId,
        'X-Robots-Tag': 'noindex, nofollow',
      },
    }
  )
}
`,
    ],
    [
      'apps/backoffice/app/health/route.ts',
      `export { GET, runtime } from '../api/health/route'
`,
    ],
    [
      'apps/backoffice/app/api/auth/[action]/route.ts',
      `import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { buildLiveOAuthPkceRedirect, generateNumericOtpCode, verifyHmacSessionToken } from '@workspace/core'
import {
  assertSameOriginMutation,
  authorizeStaffPhoneFactorMutation,
  BACKOFFICE_MFA_COOKIE,
  BACKOFFICE_OAUTH_PKCE_COOKIE,
  BACKOFFICE_PASSKEY_CHALLENGE_COOKIE,
  BACKOFFICE_PHONE_ENROLL_COOKIE,
  BACKOFFICE_SESSION_COOKIE,
  buildBackofficeTotpUri,
  clearBackofficeMfaChallengeCookie,
  clearBackofficePasskeyChallengeCookie,
  checkPendingMfaChallengeAvailable,
  clearBackofficePhoneEnrollCookie,
  confirmBackofficePhoneEnrollment,
  consumeBackofficePasskeyChallengeCookie,
  createBackofficePasswordResetToken,
  createStaffSessionId,
  deliverBackofficePhoneOtp,
  disableStaffTotp,
  enableStaffTotp,
  ensureStaffStateHydrated,
  getServerAuthorizingSessionMeta,
  getServerBackofficeViewer,
  getStaffAccountByEmail,
  getStaffAccountRecord,
  invalidatePendingMfaChallenge,
  isStaffMfaAccountLocked,
  issueBackofficePasskeyChallengeCookie,
  listPasskeyAllowCredentials,
  registerStaffPasskey,
  removeBackofficePhoneChannel,
  reserveBackofficePasswordResetSend,
  resetStaffPasswordWithToken,
  resolveBackofficeSecret,
  resolvePendingMfaChallenge,
  revalidateVerifiedStaffSessionId,
  revokeStaffSessionId,
  sendBackofficePhoneEnrollmentOtp,
  setBackofficeMfaChallengeCookie,
  setBackofficePhoneEnrollCookie,
  setBackofficeSessionCookie,
  updateStaffPassword,
  verifyAndCompleteStaffMfaChallenge,
  verifyStaffPasskeyAssertion,
  verifyStaffPassword,
} from '@/lib/backoffice-session-server'
import { evaluateBackofficeVpnAccessAsync } from '@/lib/vpn-access'
import { resolveBackofficeOrigin } from '@/lib/site-config'

export const runtime = 'nodejs'

function resolveWebAuthnPublicUrl(request: Request): URL {
  const reqUrl = new URL(request.url)
  const isLoopbackReq =
    reqUrl.hostname === 'localhost' ||
    reqUrl.hostname === '127.0.0.1' ||
    reqUrl.hostname === '[::1]'
  if (
    process.env.NODE_ENV !== 'production' &&
    isLoopbackReq &&
    !request.headers.get('x-forwarded-host')
  ) {
    return reqUrl
  }
  const configured = String(
    process.env.NEXT_PUBLIC_BACKOFFICE_URL || process.env.BACKOFFICE_URL || ''
  ).trim()
  if (configured.startsWith('https://') || configured.startsWith('http://')) {
    try {
      return new URL(configured)
    } catch {
      // Fall through to proxy or default Backoffice origin
    }
  }
  if (process.env.TRUST_PROXY === '1' || process.env.VERCEL === '1') {
    const forwardedHost = (
      request.headers.get('x-forwarded-host') ||
      request.headers.get('host') ||
      ''
    )
      .split(',')[0]
      ?.trim()
    const forwardedProto = (
      request.headers.get('x-forwarded-proto') || reqUrl.protocol.replace(':', '')
    )
      .split(',')[0]
      ?.trim()
    if (forwardedHost && (forwardedProto === 'https' || forwardedProto === 'http')) {
      try {
        return new URL(\`\${forwardedProto}://\${forwardedHost}\`)
      } catch {
        // Fall through
      }
    }
  }
  try {
    return new URL(resolveBackofficeOrigin())
  } catch {
    return reqUrl
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ action: string }> }
) {
  const reqUrl = new URL(request.url)
  const vpn = await evaluateBackofficeVpnAccessAsync({ url: request.url, headers: request.headers })
  if (!vpn.allowed) {
    return NextResponse.redirect(new URL('/vpn-required', reqUrl.origin), 302)
  }
  const { action } = await context.params
  await ensureStaffStateHydrated()
  if (action !== 'google') {
    return NextResponse.json({ ok: false, error: 'Unsupported auth action.' }, { status: 404 })
  }
  const googleSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? ''
  const hasRealGoogleSecret =
    Boolean(googleSecret) && !/^(?:your[-_]|replace[-_]|changeme|example)/i.test(googleSecret)
  const livePkce = hasRealGoogleSecret
    ? buildLiveOAuthPkceRedirect({
        provider: 'google',
        origin: reqUrl.origin,
        secret: resolveBackofficeSecret(),
      })
    : null
  if (livePkce) {
    const redirectRes = NextResponse.redirect(livePkce.authorizationUrl, 302)
    redirectRes.cookies.set(BACKOFFICE_OAUTH_PKCE_COOKIE, livePkce.signedCookiePayload, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/api/auth',
      maxAge: 10 * 60,
    })
    return redirectRes
  }
  if (process.env.NODE_ENV === 'production' || vpn.reason === 'tailscale_control_plane_cgnat_asn') {
    return NextResponse.redirect(
      new URL('/login?error=google_oauth_not_configured', reqUrl.origin),
      302
    )
  }
  const devStaff = getStaffAccountRecord()
  if (!devStaff) {
    return NextResponse.redirect(new URL('/login?error=no_staff_account', reqUrl.origin), 302)
  }
  const sid = createStaffSessionId(devStaff.id)
  const res = NextResponse.redirect(new URL('/', reqUrl.origin), 302)
  setBackofficeSessionCookie(res, sid)
  return res
}

export async function POST(
  request: Request,
  context: { params: Promise<{ action: string }> }
) {
  const csrfErr = assertSameOriginMutation(request)
  if (csrfErr) return csrfErr
  const vpn = await evaluateBackofficeVpnAccessAsync({ url: request.url, headers: request.headers })
  if (!vpn.allowed) {
    return NextResponse.json({ ok: false, error: 'vpn_required' }, { status: 403 })
  }
  const { action } = await context.params
  await ensureStaffStateHydrated()
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>

  if (action === 'passkey-options') {
    const pubUrl = resolveWebAuthnPublicUrl(request)
    const jar = await cookies()
    const pendingMfa = resolvePendingMfaChallenge(jar.get(BACKOFFICE_MFA_COOKIE)?.value)
    const allowCredentials = pendingMfa ? listPasskeyAllowCredentials(pendingMfa.staffId) : []
    const carrier = NextResponse.json({ ok: true })
    const challenge = issueBackofficePasskeyChallengeCookie(carrier, 'auth', pendingMfa?.staffId || '')
    const out = NextResponse.json({
      ok: true,
      challenge,
      rpId: pubUrl.hostname,
      allowCredentials,
    })
    const setCookie = carrier.headers.get('set-cookie')
    if (setCookie) out.headers.set('set-cookie', setCookie)
    return out
  }

  if (action === 'passkey-register-options') {
    const viewer = await getServerBackofficeViewer({ vpnReason: vpn.reason })
    if (!viewer.authenticated || !viewer.authorized || !viewer.user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    const targetStaff = getStaffAccountRecord(viewer.user.id)
    if (!targetStaff) {
      return NextResponse.json({ ok: false, error: 'Staff account not found.' }, { status: 404 })
    }
    if (targetStaff.mustChangePassword) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Complete Step 1 (set your permanent password) before registering a Passkey so your account retains a verified sign-in fallback.',
        },
        { status: 400 }
      )
    }
    const pubUrl = resolveWebAuthnPublicUrl(request)
    const carrier = NextResponse.json({ ok: true })
    const challenge = issueBackofficePasskeyChallengeCookie(carrier, 'register', viewer.user.id)
    const out = NextResponse.json({
      ok: true,
      challenge,
      rpId: pubUrl.hostname,
      rpName: viewer.user.totpIssuer,
      userId: viewer.user.id,
      userEmail: viewer.user.email,
      userName: viewer.user.name,
      excludeCredentials: listPasskeyAllowCredentials(viewer.user.id),
    })
    const setCookie = carrier.headers.get('set-cookie')
    if (setCookie) out.headers.set('set-cookie', setCookie)
    return out
  }

  if (action === 'passkey-register') {
    const viewer = await getServerBackofficeViewer({ vpnReason: vpn.reason })
    if (!viewer.authenticated || !viewer.authorized || !viewer.user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    const targetStaff = getStaffAccountRecord(viewer.user.id)
    const authSession = await getServerAuthorizingSessionMeta()
    if (!targetStaff || !authSession) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    if (targetStaff.mustChangePassword) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Complete Step 1 (set your permanent password) before registering a Passkey so your account retains a verified sign-in fallback.',
        },
        { status: 400 }
      )
    }
    const pubUrl = resolveWebAuthnPublicUrl(request)
    const jar = await cookies()
    const chal = await consumeBackofficePasskeyChallengeCookie(
      jar.get(BACKOFFICE_PASSKEY_CHALLENGE_COOKIE)?.value,
      'register'
    )
    if (!chal || chal.staffId !== viewer.user.id) {
      const errRes = NextResponse.json(
        { ok: false, error: 'Expired or invalid Passkey registration challenge.' },
        { status: 400 }
      )
      clearBackofficePasskeyChallengeCookie(errRes)
      return errRes
    }
    try {
      const saved = await registerStaffPasskey({
        staffId: viewer.user.id,
        credentialId: String(body.credentialId ?? ''),
        publicKeySpkiBase64: String(body.publicKeySpkiBase64 ?? ''),
        authenticatorData: String(body.authenticatorData ?? ''),
        clientDataJSON: String(body.clientDataJSON ?? ''),
        expectedChallenge: chal.challenge,
        expectedOrigin: pubUrl.origin,
        expectedRpId: pubUrl.hostname,
        label: typeof body.label === 'string' ? body.label : undefined,
        totpCode: typeof body.totpCode === 'string' ? body.totpCode : undefined,
        currentPassword:
          typeof body.currentPassword === 'string' ? body.currentPassword : undefined,
        expectedPasswordHash: targetStaff.passwordHash,
        expectedRole: targetStaff.role,
        authorizingSid: authSession.sid,
        authorizingIssuedAtMs: authSession.issuedAtMs,
      })
      if (!saved) {
        const errRes = NextResponse.json(
          { ok: false, error: 'Invalid WebAuthn Passkey registration payload.' },
          { status: 400 }
        )
        clearBackofficePasskeyChallengeCookie(errRes)
        return errRes
      }
      const res = NextResponse.json({ ok: true, passkey: saved })
      clearBackofficePasskeyChallengeCookie(res)
      return res
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save Passkey.'
      if (msg.includes('ERR_PASSKEY_STEPUP_LOCKED')) {
        const errRes = NextResponse.json(
          {
            ok: false,
            error: 'Too many failed verification attempts. Temporarily locked for 15 minutes.',
          },
          { status: 429 }
        )
        clearBackofficePasskeyChallengeCookie(errRes)
        return errRes
      }
      if (
        msg.includes('ERR_PASSKEY_STEPUP_TOTP_REQUIRED') ||
        msg.includes('ERR_PASSKEY_STEPUP_TOTP_INVALID')
      ) {
        const errRes = NextResponse.json(
          {
            ok: false,
            error: 'Enter a valid 6-digit Authenticator code to register another Backoffice Passkey.',
          },
          { status: 401 }
        )
        clearBackofficePasskeyChallengeCookie(errRes)
        return errRes
      }
      if (
        msg.includes('ERR_PASSKEY_STEPUP_PASSWORD_REQUIRED') ||
        msg.includes('ERR_PASSKEY_STEPUP_PASSWORD_INVALID')
      ) {
        const errRes = NextResponse.json(
          {
            ok: false,
            error: 'Enter your current Backoffice password to register another Backoffice Passkey.',
          },
          { status: 401 }
        )
        clearBackofficePasskeyChallengeCookie(errRes)
        return errRes
      }
      if (msg.includes('ERR_PASSKEY_AUTH_STALE')) {
        const errRes = NextResponse.json(
          { ok: false, error: 'Authorizing Backoffice session is no longer valid. Sign in again to register a Passkey.' },
          { status: 401 }
        )
        clearBackofficePasskeyChallengeCookie(errRes)
        return errRes
      }
      if (msg.includes('ERR_PASSKEY_REQUIRES_PERMANENT_PASSWORD')) {
        const errRes = NextResponse.json(
          {
            ok: false,
            error:
              'Complete Step 1 (set your permanent password) before registering a Passkey so your account retains a verified sign-in fallback.',
          },
          { status: 400 }
        )
        clearBackofficePasskeyChallengeCookie(errRes)
        return errRes
      }
      return NextResponse.json({ ok: false, error: msg }, { status: 503 })
    }
  }

  if (action === 'passkey') {
    const pubUrl = resolveWebAuthnPublicUrl(request)
    const identifier = typeof body.identifier === 'string' ? body.identifier.trim() : undefined
    const hasAssertion =
      typeof body.credentialId === 'string' &&
      typeof body.authenticatorData === 'string' &&
      typeof body.clientDataJSON === 'string' &&
      typeof body.signature === 'string'

    if (hasAssertion) {
      const jar = await cookies()
      let chal: Awaited<ReturnType<typeof consumeBackofficePasskeyChallengeCookie>>
      try {
        chal = await consumeBackofficePasskeyChallengeCookie(
          jar.get(BACKOFFICE_PASSKEY_CHALLENGE_COOKIE)?.value,
          'auth'
        )
      } catch (err) {
        return NextResponse.json(
          { ok: false, error: err instanceof Error ? err.message : 'Unable to verify Passkey challenge.' },
          { status: 503 }
        )
      }
      if (!chal) {
        const errRes = NextResponse.json(
          { ok: false, error: 'Expired or invalid Passkey sign-in challenge.' },
          { status: 401 }
        )
        clearBackofficePasskeyChallengeCookie(errRes)
        return errRes
      }
      const pendingMfa = resolvePendingMfaChallenge(jar.get(BACKOFFICE_MFA_COOKIE)?.value)
      const effectiveIdentifier = chal.staffId || pendingMfa?.staffId || identifier
      let verifiedStaff: Awaited<ReturnType<typeof verifyStaffPasskeyAssertion>>
      try {
        verifiedStaff = await verifyStaffPasskeyAssertion({
          identifier: effectiveIdentifier,
          credentialId: String(body.credentialId),
          authenticatorData: String(body.authenticatorData),
          clientDataJSON: String(body.clientDataJSON),
          signature: String(body.signature),
          expectedChallenge: chal.challenge,
          expectedOrigin: pubUrl.origin,
          expectedRpId: pubUrl.hostname,
          ...(pendingMfa?.issuedAtMs ? { challengeIssuedAtMs: pendingMfa.issuedAtMs } : {}),
        })
      } catch (err) {
        return NextResponse.json(
          { ok: false, error: err instanceof Error ? err.message : 'Unable to verify Passkey assertion.' },
          { status: 503 }
        )
      }
      if (!verifiedStaff) {
        const errRes = NextResponse.json(
          { ok: false, error: 'WebAuthn Passkey assertion verification failed.' },
          { status: 401 }
        )
        clearBackofficePasskeyChallengeCookie(errRes)
        return errRes
      }
      if (pendingMfa) {
        try {
          await invalidatePendingMfaChallenge(pendingMfa.challengeId)
        } catch (err) {
          return NextResponse.json(
            { ok: false, error: err instanceof Error ? err.message : 'Unable to complete MFA challenge.' },
            { status: 503 }
          )
        }
      }
      const sid = verifiedStaff.verifiedSessionId
      if (!sid || !(await revalidateVerifiedStaffSessionId(sid, verifiedStaff.id))) {
        const errRes = NextResponse.json(
          {
            ok: false,
            error: 'WebAuthn Passkey session state changed during verification. Sign in again.',
          },
          { status: 401 }
        )
        clearBackofficePasskeyChallengeCookie(errRes)
        return errRes
      }
      const res = NextResponse.json({ ok: true })
      clearBackofficePasskeyChallengeCookie(res)
      clearBackofficeMfaChallengeCookie(res)
      setBackofficeSessionCookie(res, sid)
      return res
    }

    if (process.env.NODE_ENV === 'production' || vpn.reason === 'tailscale_control_plane_cgnat_asn') {
      return NextResponse.json(
        {
          ok: false,
          error:
            'A verified WebAuthn Passkey assertion is required in production. Use your registered Passkey prompt, or sign in with Google / Password + 2FA.',
        },
        { status: 401 }
      )
    }
    const staff = getStaffAccountRecord(identifier)
    if (!staff) {
      return NextResponse.json({ ok: false, error: 'Invalid staff credentials.' }, { status: 401 })
    }
    const sid = createStaffSessionId(staff.id)
    const res = NextResponse.json({ ok: true })
    setBackofficeSessionCookie(res, sid)
    return res
  }

  if (action === 'login') {
    const identifier = String(body.identifier ?? '').trim().toLowerCase()
    const password = String(body.password ?? '')
    const staff = getStaffAccountRecord(identifier)
    const matchesUser =
      Boolean(staff) &&
      (identifier === staff!.email.toLowerCase() || identifier === staff!.username.toLowerCase())
    if (!staff || !matchesUser || !verifyStaffPassword(password, staff)) {
      return NextResponse.json({ ok: false, error: 'Invalid staff credentials.' }, { status: 401 })
    }
    const isCoarseCgnatAdmission = vpn.reason === 'tailscale_control_plane_cgnat_asn'
    const hasEnrolledSecondFactor =
      staff.totpEnabled ||
      listPasskeyAllowCredentials(staff.id).length > 0 ||
      (Boolean(staff.phoneE164.trim()) && staff.verifiedPhoneChannels.length > 0)
    if (isCoarseCgnatAdmission && !hasEnrolledSecondFactor) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Coarse Tailscale CGNAT network admission requires an enrolled second factor (Passkey or 2FA Authenticator). Connect from a direct Tailscale tunnel or exact-IP endpoint to complete initial 2FA onboarding.',
        },
        { status: 403 }
      )
    }
    if (hasEnrolledSecondFactor || isCoarseCgnatAdmission) {
      try {
        if (await isStaffMfaAccountLocked(staff.id)) {
          return NextResponse.json(
            {
              ok: false,
              error: 'Too many failed MFA attempts. Account MFA is temporarily locked for 15 minutes.',
            },
            { status: 429 }
          )
        }
      } catch (err) {
        return NextResponse.json(
          { ok: false, error: err instanceof Error ? err.message : 'Unable to verify MFA lockout status.' },
          { status: 503 }
        )
      }
      const res = NextResponse.json({ ok: true, mfaRequired: true })
      setBackofficeMfaChallengeCookie(res, staff)
      return res
    }
    const sid = createStaffSessionId(staff.id)
    const res = NextResponse.json({ ok: true })
    setBackofficeSessionCookie(res, sid)
    return res
  }

  if (action === 'phone-otp') {
    const rawChannel = String(body.channel ?? 'whatsapp').trim().toLowerCase()
    const channel =
      rawChannel === 'sms' || rawChannel === 'whatsapp' || rawChannel === 'telegram'
        ? rawChannel
        : null
    if (!channel) {
      return NextResponse.json({ ok: false, error: 'Unsupported MFA phone channel.' }, { status: 400 })
    }
    const jar = await cookies()
    const pending = resolvePendingMfaChallenge(jar.get(BACKOFFICE_MFA_COOKIE)?.value)
    const pendingStaff = pending ? getStaffAccountRecord(pending.staffId) : null
    if (!pending || !pendingStaff) {
      return NextResponse.json(
        { ok: false, error: 'Sign in with your password before requesting an MFA OTP.' },
        { status: 401 }
      )
    }
    try {
      const challengeState = await checkPendingMfaChallengeAvailable(pendingStaff.id, pending.challengeId)
      if (challengeState === 'consumed') {
        const errRes = NextResponse.json(
          { ok: false, error: 'MFA challenge has already been completed. Sign in again to continue.' },
          { status: 401 }
        )
        clearBackofficeMfaChallengeCookie(errRes)
        return errRes
      }
      if (challengeState === 'locked') {
        return NextResponse.json(
          {
            ok: false,
            error: 'Too many failed MFA attempts. Account MFA is temporarily locked for 15 minutes.',
          },
          { status: 429 }
        )
      }
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'Unable to verify MFA lockout status.' },
        { status: 503 }
      )
    }
    const code = generateNumericOtpCode()
    const delivery = await deliverBackofficePhoneOtp(pendingStaff, channel, code)
    if (!delivery.ok) {
      return NextResponse.json(
        { ok: false, error: delivery.error || 'Unable to deliver phone OTP.' },
        { status: delivery.status }
      )
    }
    const res = NextResponse.json({
      ok: true,
      ...(delivery.devPreview &&
      process.env.NODE_ENV !== 'production' &&
      vpn.reason !== 'tailscale_control_plane_cgnat_asn'
        ? { devCode: code }
        : {}),
    })
    setBackofficeMfaChallengeCookie(
      res,
      pendingStaff,
      code,
      pending.challengeId,
      channel,
      pending.issuedAtMs
    )
    return res
  }

  if (action === 'mfa-verify') {
    const code = String(body.code ?? '').trim()
    if (!code) {
      return NextResponse.json({ ok: false, error: 'Verification code is required.' }, { status: 400 })
    }
    const jar = await cookies()
    const rawChallenge = jar.get(BACKOFFICE_MFA_COOKIE)?.value
    let verification: Awaited<ReturnType<typeof verifyAndCompleteStaffMfaChallenge>>
    try {
      verification = await verifyAndCompleteStaffMfaChallenge(rawChallenge, code)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to verify MFA code.'
      if (msg.includes('ERR_TOTP_SECRET_INVALID')) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Backoffice authenticator secret is invalid or unconfigured. Re-run owner bootstrap or sign in with Phone OTP / Recovery Code.',
          },
          { status: 400 }
        )
      }
      return NextResponse.json({ ok: false, error: msg }, { status: 503 })
    }
    if (verification.status === 'locked') {
      const lockedRes = NextResponse.json(
        {
          ok: false,
          error: 'Too many failed MFA attempts. Account MFA is temporarily locked for 15 minutes.',
        },
        { status: 429 }
      )
      clearBackofficeMfaChallengeCookie(lockedRes)
      return lockedRes
    }
    if (verification.status !== 'ok') {
      return NextResponse.json(
        { ok: false, error: 'Invalid or expired verification code.' },
        { status: 401 }
      )
    }
    const sid = verification.sessionId
    if (!sid || !(await revalidateVerifiedStaffSessionId(sid, verification.staffId))) {
      return NextResponse.json(
        { ok: false, error: 'Invalid or expired verification code.' },
        { status: 401 }
      )
    }
    const res = NextResponse.json({ ok: true })
    clearBackofficeMfaChallengeCookie(res)
    setBackofficeSessionCookie(res, sid)
    return res
  }

  if (action === 'forgot') {
    const email = String(body.email ?? '').trim().toLowerCase()
    const staff = email ? getStaffAccountByEmail(email) : null
    if (!staff) {
      return NextResponse.json({ ok: true })
    }
    const sendSlot = await reserveBackofficePasswordResetSend(staff.id).catch(() => 'COOLDOWN')
    if (sendSlot !== 'OK') {
      return NextResponse.json({ ok: true })
    }
    const resetToken = createBackofficePasswordResetToken(staff)
    const resetUrl = new URL(
      \`/reset?token=\${encodeURIComponent(resetToken)}\`,
      resolveBackofficeOrigin()
    ).toString()
    const resendKey = process.env.RESEND_API_KEY?.trim() || ''
    const resendFrom =
      process.env.RESEND_FROM_EMAIL?.trim() || \`\${staff.totpIssuer} <onboarding@resend.dev>\`
    let deliveredLive = false
    if (resendKey) {
      const emailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
        headers: {
          Authorization: \`Bearer \${resendKey}\`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: resendFrom,
          to: [staff.email],
          subject: \`Reset your \${staff.totpIssuer} password\`,
          text: \`Reset your Backoffice password (link expires in 15 minutes): \${resetUrl}\`,
        }),
      }).catch(() => null)
      deliveredLive = Boolean(emailRes?.ok)
    }
    return NextResponse.json({
      ok: true,
      ...(process.env.NODE_ENV !== 'production' &&
      vpn.reason !== 'tailscale_control_plane_cgnat_asn' &&
      !deliveredLive
        ? { devResetToken: resetToken }
        : {}),
    })
  }

  if (action === 'reset') {
    const password = String(body.password ?? '')
    if (password.length < 8) {
      return NextResponse.json(
        { ok: false, error: 'Password must be at least 8 characters.' },
        { status: 400 }
      )
    }
    let resetOutcome: Awaited<ReturnType<typeof resetStaffPasswordWithToken>>
    try {
      resetOutcome = await resetStaffPasswordWithToken(body.token, password)
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'Unable to persist password update.' },
        { status: 503 }
      )
    }
    if (resetOutcome === 'invalid') {
      return NextResponse.json(
        { ok: false, error: 'Invalid or expired password reset token.' },
        { status: 401 }
      )
    }
    if (resetOutcome === 'not_found') {
      return NextResponse.json({ ok: false, error: 'Staff account not found.' }, { status: 404 })
    }
    return NextResponse.json({ ok: true })
  }

  if (action === 'change-password') {
    const viewer = await getServerBackofficeViewer({ vpnReason: vpn.reason })
    if (!viewer.authenticated || !viewer.authorized || !viewer.user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    const currentPassword = String(body.currentPassword ?? '')
    const newPassword = String(body.newPassword ?? '')
    const targetStaff = getStaffAccountRecord(viewer.user.id)
    const authSession = await getServerAuthorizingSessionMeta()
    if (!authSession) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    if (!targetStaff || !verifyStaffPassword(currentPassword, targetStaff)) {
      return NextResponse.json(
        { ok: false, error: 'Current password is incorrect.' },
        { status: 400 }
      )
    }
    if (newPassword.length < 8) {
      return NextResponse.json(
        { ok: false, error: 'New password must be at least 8 characters.' },
        { status: 400 }
      )
    }
    let nextSid = ''
    try {
      nextSid = await updateStaffPassword(newPassword, targetStaff, {
        expectedPasswordHash: targetStaff.passwordHash,
        expectedRole: targetStaff.role,
        authorizingSid: authSession.sid,
        authorizingIssuedAtMs: authSession.issuedAtMs,
      }, { mfaVerified: authSession.mfaVerified })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to persist password update.'
      if (msg.includes('ERR_AUTH_STALE')) {
        return NextResponse.json(
          { ok: false, error: 'Authorizing Backoffice session is no longer valid. Sign in again.' },
          { status: 401 }
        )
      }
      if (msg.includes('ERR_COARSE_VPN_FACTOR_REQUIRED')) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'At least one verified strong factor (Authenticator 2FA or Passkey) must remain active while signed in over coarse CGNAT VPN admission.',
          },
          { status: 409 }
        )
      }
      return NextResponse.json(
        { ok: false, error: msg },
        { status: msg.includes('not found') ? 404 : 503 }
      )
    }
    if (!nextSid || !(await revalidateVerifiedStaffSessionId(nextSid, targetStaff.id))) {
      return NextResponse.json(
        { ok: false, error: 'Authorizing Backoffice session is no longer valid. Sign in again.' },
        { status: 401 }
      )
    }
    const res = NextResponse.json({ ok: true, mustChangePassword: false })
    setBackofficeSessionCookie(res, nextSid)
    return res
  }

  if (action === 'enable-totp') {
    const viewer = await getServerBackofficeViewer({ vpnReason: vpn.reason })
    if (!viewer.authenticated || !viewer.authorized || !viewer.user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    const targetStaff = getStaffAccountRecord(viewer.user.id)
    const authSession = await getServerAuthorizingSessionMeta()
    if (!targetStaff || !authSession) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    const code = String(body.code ?? '').trim()
    if (!code) {
      return NextResponse.json(
        { ok: false, error: 'Enter a 6-digit authenticator code to enable 2FA.' },
        { status: 400 }
      )
    }
    try {
      const recoveryCodes = await enableStaffTotp(code, targetStaff, {
        expectedPasswordHash: targetStaff.passwordHash,
        expectedRole: targetStaff.role,
        authorizingSid: authSession.sid,
        authorizingIssuedAtMs: authSession.issuedAtMs,
        currentPassword:
          typeof body.currentPassword === 'string' ? body.currentPassword : undefined,
      })
      if (!recoveryCodes) {
        return NextResponse.json(
          { ok: false, error: 'Invalid 6-digit authenticator code.' },
          { status: 400 }
        )
      }
      return NextResponse.json({ ok: true, totpEnabled: true, recoveryCodes })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to enable 2FA.'
      if (msg.includes('ERR_TOTP_REQUIRES_PERMANENT_PASSWORD')) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Complete Step 1 (set your permanent password) before adding 2FA to an account with an enrolled Passkey or verified phone.',
          },
          { status: 400 }
        )
      }
      if (
        msg.includes('ERR_TOTP_STEPUP_PASSWORD_REQUIRED') ||
        msg.includes('ERR_TOTP_STEPUP_PASSWORD_INVALID')
      ) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Enter your current Backoffice password to enable 2FA on an account with an enrolled Passkey or verified phone.',
          },
          { status: 401 }
        )
      }
      if (msg.includes('ERR_AUTH_STALE')) {
        return NextResponse.json(
          { ok: false, error: 'Authorizing Backoffice session is no longer valid. Sign in again.' },
          { status: 401 }
        )
      }
      if (msg.includes('ERR_COARSE_VPN_FACTOR_REQUIRED')) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'At least one verified strong factor (Authenticator 2FA or Passkey) must remain active while signed in over coarse CGNAT VPN admission.',
          },
          { status: 409 }
        )
      }
      if (msg.includes('ERR_TOTP_SECRET_INVALID')) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Backoffice authenticator secret is invalid or unconfigured. Re-run owner bootstrap to repair.',
          },
          { status: 400 }
        )
      }
      if (msg.includes('ERR_MFA_RATE_LIMITED')) {
        return NextResponse.json(
          { ok: false, error: 'Too many failed MFA attempts. Temporarily locked for 15 minutes.' },
          { status: 429 }
        )
      }
      if (msg.includes('ERR_COARSE_VPN_FACTOR_REQUIRED')) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'At least one verified strong factor (Passkey or Phone MFA) must remain active while signed in over coarse CGNAT VPN admission.',
          },
          { status: 409 }
        )
      }
      return NextResponse.json({ ok: false, error: msg }, { status: 503 })
    }
  }

  if (action === 'disable-totp') {
    const viewer = await getServerBackofficeViewer({ vpnReason: vpn.reason })
    if (!viewer.authenticated || !viewer.authorized || !viewer.user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    const targetStaff = getStaffAccountRecord(viewer.user.id)
    const authSession = await getServerAuthorizingSessionMeta()
    if (!targetStaff || !authSession) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    const code = String(body.code ?? '').trim()
    if (!code) {
      return NextResponse.json(
        { ok: false, error: 'Enter a fresh 6-digit authenticator code to disable 2FA.' },
        { status: 400 }
      )
    }
    try {
      const ok = await disableStaffTotp(code, targetStaff, {
        expectedPasswordHash: targetStaff.passwordHash,
        expectedRole: targetStaff.role,
        authorizingSid: authSession.sid,
        authorizingIssuedAtMs: authSession.issuedAtMs,
        requireRetainedStrongFactor: vpn.reason === 'tailscale_control_plane_cgnat_asn',
      })
      if (!ok) {
        return NextResponse.json(
          { ok: false, error: 'Invalid 6-digit authenticator code.' },
          { status: 400 }
        )
      }
      const refreshedStaff = getStaffAccountRecord(targetStaff.id)
      return NextResponse.json({
        ok: true,
        totpEnabled: false,
        totpOtpAuthUri: refreshedStaff ? buildBackofficeTotpUri(refreshedStaff) : '',
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to disable 2FA.'
      if (msg.includes('ERR_AUTH_STALE')) {
        return NextResponse.json(
          { ok: false, error: 'Authorizing Backoffice session is no longer valid. Sign in again.' },
          { status: 401 }
        )
      }
      if (msg.includes('ERR_COARSE_VPN_FACTOR_REQUIRED')) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'At least one verified strong factor (Authenticator 2FA or Passkey) must remain active while signed in over coarse CGNAT VPN admission.',
          },
          { status: 409 }
        )
      }
      if (msg.includes('ERR_TOTP_SECRET_INVALID')) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Backoffice authenticator secret is invalid or unconfigured. Re-run owner bootstrap to repair.',
          },
          { status: 400 }
        )
      }
      if (msg.includes('ERR_MFA_RATE_LIMITED')) {
        return NextResponse.json(
          { ok: false, error: 'Too many failed MFA attempts. Temporarily locked for 15 minutes.' },
          { status: 429 }
        )
      }
      if (msg.includes('ERR_COARSE_VPN_FACTOR_REQUIRED')) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'At least one verified strong factor (Passkey or Phone MFA) must remain active while signed in over coarse CGNAT VPN admission.',
          },
          { status: 409 }
        )
      }
      return NextResponse.json({ ok: false, error: msg }, { status: 503 })
    }
  }

  if (action === 'enroll-phone-send') {
    const viewer = await getServerBackofficeViewer({ vpnReason: vpn.reason })
    if (!viewer.authenticated || !viewer.authorized || !viewer.user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    const targetStaff = getStaffAccountRecord(viewer.user.id)
    if (!targetStaff) {
      return NextResponse.json({ ok: false, error: 'Staff account not found.' }, { status: 404 })
    }
    const rawChannel = String(body.channel ?? '').trim().toLowerCase()
    const channel =
      rawChannel === 'sms' || rawChannel === 'whatsapp' || rawChannel === 'telegram'
        ? rawChannel
        : null
    if (!channel) {
      return NextResponse.json({ ok: false, error: 'Unsupported phone OTP channel.' }, { status: 400 })
    }
    const rawPhone = String(body.phoneE164 ?? '').trim()
    try {
      const stepUp = await authorizeStaffPhoneFactorMutation({
        account: targetStaff,
        totpCode: typeof body.totpCode === 'string' ? body.totpCode : undefined,
        currentPassword: typeof body.currentPassword === 'string' ? body.currentPassword : undefined,
        proposedPhoneE164: rawPhone,
      })
      if (!stepUp.ok) {
        return NextResponse.json({ ok: false, error: stepUp.error }, { status: stepUp.status })
      }
      const sent = await sendBackofficePhoneEnrollmentOtp(targetStaff, rawPhone, channel)
      if (!sent.ok) {
        return NextResponse.json({ ok: false, error: sent.error }, { status: sent.status })
      }
      const res = NextResponse.json({
        ok: true,
        phoneE164: sent.phoneE164,
        channel,
        ...(sent.devPreview &&
        process.env.NODE_ENV !== 'production' &&
        vpn.reason !== 'tailscale_control_plane_cgnat_asn'
          ? { devCode: sent.code }
          : {}),
      })
      setBackofficePhoneEnrollCookie(res, targetStaff, sent.phoneE164, channel, sent.code)
      return res
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'Unable to send verification OTP.' },
        { status: 503 }
      )
    }
  }

  if (action === 'enroll-phone-verify') {
    const viewer = await getServerBackofficeViewer({ vpnReason: vpn.reason })
    if (!viewer.authenticated || !viewer.authorized || !viewer.user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    const targetStaff = getStaffAccountRecord(viewer.user.id)
    const authSession = await getServerAuthorizingSessionMeta()
    if (!targetStaff || !authSession) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    if (targetStaff.mustChangePassword) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Complete Step 1 (set your permanent password) before configuring Backoffice phone MFA channels.',
        },
        { status: 400 }
      )
    }
    const code = String(body.code ?? '').trim()
    if (!code) {
      return NextResponse.json({ ok: false, error: 'Verification code is required.' }, { status: 400 })
    }
    const jar = await cookies()
    const rawEnroll = jar.get(BACKOFFICE_PHONE_ENROLL_COOKIE)?.value
    try {
      const result = await confirmBackofficePhoneEnrollment(rawEnroll, targetStaff.id, code, {
        expectedPasswordHash: targetStaff.passwordHash,
        expectedRole: targetStaff.role,
        authorizingSid: authSession.sid,
        authorizingIssuedAtMs: authSession.issuedAtMs,
      })
      if (result.status === 'auth_stale') {
        return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
      }
      if (result.status === 'locked') {
        const lockedRes = NextResponse.json(
          {
            ok: false,
            error: 'Too many failed verification attempts. Temporarily locked for 15 minutes.',
          },
          { status: 429 }
        )
        clearBackofficePhoneEnrollCookie(lockedRes)
        return lockedRes
      }
      if (result.status !== 'ok') {
        return NextResponse.json(
          { ok: false, error: 'Invalid or expired phone verification code.' },
          { status: 400 }
        )
      }
      const res = NextResponse.json({
        ok: true,
        phoneE164: result.phoneE164,
        verifiedPhoneChannels: result.verifiedPhoneChannels,
      })
      clearBackofficePhoneEnrollCookie(res)
      return res
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'Unable to verify phone enrollment.' },
        { status: 503 }
      )
    }
  }

  if (action === 'unenroll-phone-channel') {
    const viewer = await getServerBackofficeViewer({ vpnReason: vpn.reason })
    if (!viewer.authenticated || !viewer.authorized || !viewer.user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    const targetStaff = getStaffAccountRecord(viewer.user.id)
    const authSession = await getServerAuthorizingSessionMeta()
    if (!targetStaff || !authSession) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    const rawChannel = String(body.channel ?? '').trim().toLowerCase()
    const channel =
      rawChannel === 'sms' || rawChannel === 'whatsapp' || rawChannel === 'telegram'
        ? rawChannel
        : null
    if (!channel) {
      return NextResponse.json({ ok: false, error: 'Unsupported phone OTP channel.' }, { status: 400 })
    }
    try {
      const stepUp = await authorizeStaffPhoneFactorMutation({
        account: targetStaff,
        totpCode: typeof body.totpCode === 'string' ? body.totpCode : undefined,
        currentPassword: typeof body.currentPassword === 'string' ? body.currentPassword : undefined,
      })
      if (!stepUp.ok) {
        return NextResponse.json({ ok: false, error: stepUp.error }, { status: stepUp.status })
      }
      const updated = await removeBackofficePhoneChannel(channel, targetStaff, {
        expectedPasswordHash: targetStaff.passwordHash,
        expectedRole: targetStaff.role,
        authorizingSid: authSession.sid,
        authorizingIssuedAtMs: authSession.issuedAtMs,
        expectedTotpEnabled: stepUp.verifiedTotpEnabled,
        expectedTotpSecretHex: stepUp.verifiedTotpSecretHex,
        requireRetainedStrongFactor: vpn.reason === 'tailscale_control_plane_cgnat_asn',
      })
      if (!updated) {
        return NextResponse.json({ ok: false, error: 'Staff account not found.' }, { status: 404 })
      }
      const res = NextResponse.json({
        ok: true,
        phoneE164: updated.phoneE164,
        verifiedPhoneChannels: updated.verifiedPhoneChannels,
      })
      clearBackofficePhoneEnrollCookie(res)
      return res
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update phone channel.'
      if (msg.includes('ERR_AUTH_STALE')) {
        return NextResponse.json(
          { ok: false, error: 'Authorizing Backoffice session is no longer valid. Sign in again.' },
          { status: 401 }
        )
      }
      if (msg.includes('ERR_COARSE_VPN_FACTOR_REQUIRED')) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'At least one verified strong factor (Authenticator 2FA or Passkey) must remain active while signed in over coarse CGNAT VPN admission.',
          },
          { status: 409 }
        )
      }
      return NextResponse.json({ ok: false, error: msg }, { status: 503 })
    }
  }

  if (action === 'logout') {
    const jar = await cookies()
    const raw = jar.get(BACKOFFICE_SESSION_COOKIE)?.value
    const sid = raw ? verifyHmacSessionToken(raw, resolveBackofficeSecret()) : null
    if (sid) {
      try {
        await revokeStaffSessionId(sid)
      } catch (err) {
        return NextResponse.json(
          { ok: false, error: err instanceof Error ? err.message : 'Unable to revoke session.' },
          { status: 503 }
        )
      }
    }
    const res = NextResponse.json({ ok: true })
    res.cookies.delete(BACKOFFICE_SESSION_COOKIE)
    return res
  }

  return NextResponse.json({ ok: false, error: 'Unknown auth action.' }, { status: 404 })
}
`,
    ],
    [
      'apps/backoffice/app/api/auth/callback/google/route.ts',
      `import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { decryptJsonEnvelope } from '@workspace/core'
import {
  BACKOFFICE_OAUTH_PKCE_COOKIE,
  createStaffSessionId,
  ensureStaffStateHydrated,
  getStaffAccountByEmail,
  getStaffAccountRecord,
  isStaffMfaAccountLocked,
  listPasskeyAllowCredentials,
  resolveBackofficeSecret,
  setBackofficeMfaChallengeCookie,
  setBackofficeSessionCookie,
} from '@/lib/backoffice-session-server'
import { evaluateBackofficeVpnAccessAsync } from '@/lib/vpn-access'

export const runtime = 'nodejs'

function isRealOAuthEnvValue(raw: string | undefined): boolean {
  const val = String(raw ?? '').trim()
  return Boolean(val) && !/^(?:your[-_]|replace[-_]|changeme|example)/i.test(val)
}

function clearPkceCookie(res: NextResponse): void {
  res.cookies.set(BACKOFFICE_OAUTH_PKCE_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth',
    maxAge: 0,
  })
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const vpn = await evaluateBackofficeVpnAccessAsync({ url: request.url, headers: request.headers })
  if (!vpn.allowed) {
    return NextResponse.redirect(new URL('/vpn-required', url.origin), 302)
  }
  await ensureStaffStateHydrated()

  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? ''
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? ''
  const configured = isRealOAuthEnvValue(clientId) && isRealOAuthEnvValue(clientSecret)

  const redirectError = (errorCode: string) => {
    const res = NextResponse.redirect(
      new URL(\`/login?error=\${encodeURIComponent(errorCode)}\`, url.origin),
      302
    )
    clearPkceCookie(res)
    return res
  }

  if (!configured) {
    if (
      process.env.NODE_ENV === 'production' ||
      vpn.reason === 'tailscale_control_plane_cgnat_asn' ||
      url.searchParams.has('code') ||
      url.searchParams.has('state') ||
      url.searchParams.has('error')
    ) {
      return redirectError('google_oauth_not_configured')
    }
    const devStaff = getStaffAccountRecord()
    if (!devStaff) {
      return redirectError('no_staff_account')
    }
    const sid = createStaffSessionId(devStaff.id)
    const res = NextResponse.redirect(new URL('/', url.origin), 302)
    setBackofficeSessionCookie(res, sid)
    return res
  }

  if (url.searchParams.get('error')) {
    return redirectError('google_oauth_denied')
  }

  const code = url.searchParams.get('code')?.trim() ?? ''
  const state = url.searchParams.get('state')?.trim() ?? ''
  const jar = await cookies()
  const rawPkce = jar.get(BACKOFFICE_OAUTH_PKCE_COOKIE)?.value ?? ''
  const pkce = rawPkce
    ? decryptJsonEnvelope<{
        provider: string
        state: string
        codeVerifier: string
        redirectUri: string
        expiresAtMs: number
      }>(rawPkce, resolveBackofficeSecret())
    : null

  if (
    !code ||
    !state ||
    !pkce ||
    pkce.provider !== 'google' ||
    pkce.state !== state ||
    pkce.expiresAtMs <= Date.now()
  ) {
    return redirectError('google_oauth_state_invalid')
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: pkce.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: pkce.codeVerifier,
    }).toString(),
  }).catch(() => null)

  const tokenBody = (await tokenRes?.json().catch(() => null)) as {
    access_token?: unknown
  } | null
  const accessToken =
    typeof tokenBody?.access_token === 'string' ? tokenBody.access_token.trim() : ''
  if (!tokenRes?.ok || !accessToken) {
    return redirectError('google_oauth_exchange_failed')
  }

  const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
    headers: {
      Authorization: \`Bearer \${accessToken}\`,
      Accept: 'application/json',
    },
  }).catch(() => null)

  const profile = (await userRes?.json().catch(() => null)) as {
    email?: unknown
    email_verified?: unknown
  } | null
  const verifiedEmail =
    profile?.email_verified === true && typeof profile.email === 'string'
      ? profile.email.trim().toLowerCase()
      : ''
  if (!userRes?.ok || !verifiedEmail) {
    return redirectError('google_email_unverified')
  }

  const staff = getStaffAccountByEmail(verifiedEmail)
  if (!staff) {
    return redirectError('staff_not_authorized')
  }

  const isCoarseCgnatAdmission = vpn.reason === 'tailscale_control_plane_cgnat_asn'
  const hasEnrolledSecondFactor =
    staff.totpEnabled ||
    listPasskeyAllowCredentials(staff.id).length > 0 ||
    (Boolean(staff.phoneE164.trim()) && staff.verifiedPhoneChannels.length > 0)
  if (isCoarseCgnatAdmission && !hasEnrolledSecondFactor) {
    return redirectError('cgnat_mfa_enrollment_required')
  }
  if (hasEnrolledSecondFactor || isCoarseCgnatAdmission) {
    try {
      if (await isStaffMfaAccountLocked(staff.id)) {
        return redirectError('mfa_locked')
      }
    } catch {
      return redirectError('mfa_unavailable')
    }
    const mfaRes = NextResponse.redirect(new URL('/login?mfa=1', url.origin), 302)
    clearPkceCookie(mfaRes)
    setBackofficeMfaChallengeCookie(mfaRes, staff)
    return mfaRes
  }

  const sid = createStaffSessionId(staff.id)
  const res = NextResponse.redirect(new URL('/', url.origin), 302)
  clearPkceCookie(res)
  setBackofficeSessionCookie(res, sid)
  return res
}
`,
    ],
    [
      'apps/backoffice/app/api/backoffice/[slice]/route.ts',
      `import { NextResponse } from 'next/server'
import {
  assertSameOriginMutation,
  getBackofficeSnapshotAsync,
  getServerAuthorizingSessionMeta,
  getServerBackofficeViewer,
  getStaffAccountRecord,
  inviteStaffMember,
  isValidStaffRole,
  listStaffRoster,
  removeStaffMember,
  revokeStaffMemberSessions,
  sendBackofficeResendEmail,
  type StaffActorAuthGuard,
  updateStaffMemberRole,
} from '@/lib/backoffice-session-server'
import type { StaffRole } from '@/lib/backoffice-types'
import { evaluateBackofficeVpnAccessAsync } from '@/lib/vpn-access'

export const runtime = 'nodejs'

export async function GET(
  request: Request,
  context: { params: Promise<{ slice: string }> }
) {
  const vpn = await evaluateBackofficeVpnAccessAsync({ url: request.url, headers: request.headers })
  if (!vpn.allowed) {
    return NextResponse.json({ ok: false, error: 'vpn_required' }, { status: 403 })
  }
  const viewer = await getServerBackofficeViewer({ vpnReason: vpn.reason })
  if (!viewer.authenticated || !viewer.authorized) {
    return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 })
  }
  const { slice } = await context.params
  const snap = await getBackofficeSnapshotAsync()
  if (slice === 'users') return NextResponse.json({ ok: true, users: snap.users })
  if (slice === 'staff') return NextResponse.json({ ok: true, staff: snap.staff })
  if (slice === 'workspaces') return NextResponse.json({ ok: true, workspaces: snap.workspaces })
  if (slice === 'cookies') {
    return NextResponse.json({
      ok: true,
      cookies: snap.cookies,
      cookieSessions: snap.cookieSessions,
      cookieReceipts: snap.cookieReceipts,
    })
  }
  if (slice === 'emails') return NextResponse.json({ ok: true, emails: snap.emails })
  if (slice === 'alerts') {
    return NextResponse.json({
      ok: true,
      alerts: snap.alerts,
      watchdogServices: snap.watchdogServices,
    })
  }
  if (slice === 'tickets') return NextResponse.json({ ok: true, tickets: snap.tickets })
  if (slice === 'incidents') return NextResponse.json({ ok: true, incidents: snap.incidents })
  if (slice === 'audit') return NextResponse.json({ ok: true, audits: snap.audits })
  return NextResponse.json({ ok: true, overview: snap })
}

export async function POST(
  request: Request,
  context: { params: Promise<{ slice: string }> }
) {
  const csrfErr = assertSameOriginMutation(request)
  if (csrfErr) return csrfErr
  const vpn = await evaluateBackofficeVpnAccessAsync({ url: request.url, headers: request.headers })
  if (!vpn.allowed) {
    return NextResponse.json({ ok: false, error: 'vpn_required' }, { status: 403 })
  }
  const viewer = await getServerBackofficeViewer({ vpnReason: vpn.reason })
  if (!viewer.authenticated || !viewer.authorized || !viewer.user) {
    return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 })
  }
  const { slice } = await context.params
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>

  try {
    if (slice === 'staff') {
      if (viewer.role !== 'superadmin' && viewer.role !== 'admin') {
        return NextResponse.json({ ok: false, error: 'Admin or superadmin role required.' }, { status: 403 })
      }
      const actorStaff = getStaffAccountRecord(viewer.user.id)
      const authSession = await getServerAuthorizingSessionMeta()
      if (!actorStaff || !authSession) {
        return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
      }
      const superadminAllowlist = String(process.env.BACKOFFICE_SUPERADMIN_EMAILS ?? '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
      const actorGuard: StaffActorAuthGuard = {
        actorId: actorStaff.id,
        expectedPasswordHash: actorStaff.passwordHash,
        expectedStoredRole: actorStaff.role,
        allowlistedSuperadmin: superadminAllowlist.includes(actorStaff.email.toLowerCase()),
        authorizingSid: authSession.sid,
        authorizingIssuedAtMs: authSession.issuedAtMs,
      }
      const actorRole = viewer.role as StaffRole
      const action = String(body.action ?? 'invite')
      if (action === 'invite') {
        const rawRole = String(body.role ?? 'support')
        if (!isValidStaffRole(rawRole)) {
          return NextResponse.json({ ok: false, error: 'Invalid staff role.' }, { status: 400 })
        }
        if (rawRole === 'superadmin' && actorRole !== 'superadmin') {
          return NextResponse.json({ ok: false, error: 'Only superadmin can invite superadmin accounts.' }, { status: 403 })
        }
        try {
          const result = await inviteStaffMember(
            {
              name: String(body.name ?? ''),
              email: String(body.email ?? ''),
              role: rawRole,
            },
            viewer.user.email,
            actorRole,
            actorGuard
          )
          return NextResponse.json(
            {
              ok: true,
              staff: listStaffRoster(),
              tempPassword: result.tempPassword,
              setupLoginUrl: result.setupLoginUrl,
              emailSent: result.emailSent,
            },
            { status: 201 }
          )
        } catch (invErr) {
          const msg = invErr instanceof Error ? invErr.message : 'Unable to invite staff member.'
          if (msg.includes('ERR_AUTH_STALE')) {
            return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
          }
          if (msg.includes('ERR_SUPERADMIN_REQUIRED')) {
            return NextResponse.json({ ok: false, error: 'Only superadmin can invite superadmin accounts.' }, { status: 403 })
          }
          throw invErr
        }
      }
      const staffId = String(body.staffId ?? '').trim()
      if (!staffId) {
        return NextResponse.json({ ok: false, error: 'staffId is required.' }, { status: 400 })
      }
      if (action === 'update-role') {
        const rawRole = String(body.role ?? '')
        if (!isValidStaffRole(rawRole)) {
          return NextResponse.json({ ok: false, error: 'Invalid staff role.' }, { status: 400 })
        }
        if (staffId === viewer.user.id) {
          return NextResponse.json({ ok: false, error: 'You cannot change your own Backoffice role.' }, { status: 400 })
        }
        try {
          await updateStaffMemberRole(staffId, rawRole, viewer.user.email, actorRole, actorGuard)
        } catch (roleErr) {
          const msg = roleErr instanceof Error ? roleErr.message : 'Unable to update staff role.'
          if (msg.includes('ERR_AUTH_STALE')) {
            return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
          }
          if (msg.includes('ERR_SUPERADMIN_REQUIRED')) {
            return NextResponse.json({ ok: false, error: 'Only superadmin can manage superadmin roles.' }, { status: 403 })
          }
          if (msg.includes('ERR_CANNOT_REMOVE_LAST_ADMIN')) {
            return NextResponse.json({ ok: false, error: 'At least one active admin or superadmin must remain.' }, { status: 400 })
          }
          throw roleErr
        }
        return NextResponse.json({ ok: true, staff: listStaffRoster() })
      }
      if (action === 'revoke-sessions') {
        try {
          await revokeStaffMemberSessions(staffId, viewer.user.email, actorRole, actorGuard)
        } catch (revErr) {
          const msg = revErr instanceof Error ? revErr.message : 'Unable to revoke staff sessions.'
          if (msg.includes('ERR_AUTH_STALE')) {
            return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
          }
          if (msg.includes('ERR_SUPERADMIN_REQUIRED')) {
            return NextResponse.json({ ok: false, error: 'Only superadmin can revoke superadmin sessions.' }, { status: 403 })
          }
          throw revErr
        }
        return NextResponse.json({ ok: true, staff: listStaffRoster() })
      }
      if (action === 'remove') {
        if (staffId === viewer.user.id) {
          return NextResponse.json({ ok: false, error: 'You cannot remove your own Backoffice account.' }, { status: 400 })
        }
        try {
          await removeStaffMember(staffId, viewer.user.email, actorRole, actorGuard)
        } catch (remErr) {
          const msg = remErr instanceof Error ? remErr.message : 'Unable to remove staff account.'
          if (msg.includes('ERR_AUTH_STALE')) {
            return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
          }
          if (msg.includes('ERR_SUPERADMIN_REQUIRED')) {
            return NextResponse.json({ ok: false, error: 'Only superadmin can remove a superadmin account.' }, { status: 403 })
          }
          if (msg.includes('ERR_CANNOT_REMOVE_LAST_ADMIN')) {
            return NextResponse.json({ ok: false, error: 'At least one active admin or superadmin must remain.' }, { status: 400 })
          }
          throw remErr
        }
        return NextResponse.json({ ok: true, staff: listStaffRoster() })
      }
      return NextResponse.json({ ok: false, error: 'Unknown staff action.' }, { status: 400 })
    }

    if (slice === 'emails') {
      const sent = await sendBackofficeResendEmail(
        {
          to: String(body.to ?? ''),
          cc: typeof body.cc === 'string' ? body.cc : undefined,
          replyTo: typeof body.replyTo === 'string' ? body.replyTo : undefined,
          subject: String(body.subject ?? ''),
          body: String(body.body ?? ''),
          important: body.important === true,
          inReplyToMessageId:
            typeof body.inReplyToMessageId === 'string' ? body.inReplyToMessageId : null,
        },
        viewer.user.email
      )
      return NextResponse.json({ ok: true, ...sent }, { status: 201 })
    }

    return NextResponse.json({ ok: false, error: 'Unsupported Backoffice mutation.' }, { status: 404 })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Backoffice mutation failed.' },
      { status: 400 }
    )
  }
}
`,
    ],
    [
      'apps/backoffice/app/api/feedback/route.ts',
      `import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { assertSameOriginMutation } from '@/lib/backoffice-session-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_FEEDBACK_BYTES = 16_384
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000
const RATE_LIMIT_MAX_REQUESTS = 8
const VALID_CATEGORIES = new Set(['idea', 'question', 'bug', 'praise'])
const EMAIL_RE = /^[^\\s@<>]+@[^\\s@<>]+\\.[^\\s@<>]+$/
const rateLimitBuckets = new Map<string, number[]>()

function checkFeedbackRateLimit(key: string, nowMs = Date.now()): boolean {
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS
  if (rateLimitBuckets.size > 2000) {
    for (const [entryKey, timestamps] of rateLimitBuckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff)
      if (fresh.length === 0) rateLimitBuckets.delete(entryKey)
      else rateLimitBuckets.set(entryKey, fresh)
    }
  }
  const existing = (rateLimitBuckets.get(key) ?? []).filter((ts) => ts > cutoff)
  if (existing.length >= RATE_LIMIT_MAX_REQUESTS) {
    rateLimitBuckets.set(key, existing)
    return false
  }
  existing.push(nowMs)
  rateLimitBuckets.set(key, existing)
  return true
}

export async function POST(request: Request) {
  const csrfErr = assertSameOriginMutation(request)
  if (csrfErr) return csrfErr

  const clientIp =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local'
  if (!checkFeedbackRateLimit(clientIp)) {
    return NextResponse.json(
      { ok: false, error: 'Too many feedback submissions. Please try again shortly.' },
      { status: 429, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const rawBody = await request.text()
  if (Buffer.byteLength(rawBody, 'utf8') > MAX_FEEDBACK_BYTES) {
    return NextResponse.json(
      { ok: false, error: 'Feedback payload exceeds 16 KB limit.' },
      { status: 413, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  let body: Record<string, unknown> = {}
  try {
    body = JSON.parse(rawBody || '{}') as Record<string, unknown>
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON payload.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const category =
    typeof body.category === 'string' && VALID_CATEGORIES.has(body.category)
      ? body.category
      : 'idea'
  const message = typeof body.message === 'string' ? body.message.trim() : ''
  if (message.length < 3 || message.length > 2000) {
    return NextResponse.json(
      { ok: false, error: 'Message must be between 3 and 2000 characters.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const email = typeof body.email === 'string' ? body.email.trim() : ''
  if (email && (email.length > 254 || !EMAIL_RE.test(email))) {
    return NextResponse.json(
      { ok: false, error: 'Please provide a valid follow-up email address.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const surface =
    typeof body.surface === 'string' && /^[a-z0-9_-]{1,32}$/i.test(body.surface.trim())
      ? body.surface.trim().toLowerCase()
      : 'backoffice-footer'

  return NextResponse.json(
    {
      ok: true,
      id: \`fb_\${randomUUID().slice(0, 8)}\`,
      category,
      surface,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  )
}
`,
    ],
    [
      'apps/backoffice/test/backoffice.test.mjs',
      `import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const BO_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')

test('Backoffice Zero-Trust VPN Gate blocks public IPs in production and allows Tailscale, WireGuard, & secret token', async () => {
  const { evaluateBackofficeVpnAccess } = await import('../lib/vpn-access.ts')

  const denied = evaluateBackofficeVpnAccess(
    {
      url: 'https://backoffice.example.com/',
      headers: { 'x-forwarded-for': '203.0.113.42' },
    },
    { NODE_ENV: 'production', BACKOFFICE_REQUIRE_VPN: '1', TRUST_PROXY: '1' }
  )
  assert.equal(denied.allowed, false)
  assert.equal(denied.reason, 'public_ip_denied')

  const spoofedNoTrustedIngress = evaluateBackofficeVpnAccess(
    {
      url: 'https://backoffice.example.com/',
      headers: { 'x-forwarded-for': '100.88.10.20' },
    },
    { NODE_ENV: 'production', BACKOFFICE_REQUIRE_VPN: '1' }
  )
  assert.equal(spoofedNoTrustedIngress.allowed, false)

  const tailscale = evaluateBackofficeVpnAccess(
    {
      url: 'https://backoffice.example.com/',
      headers: { 'x-forwarded-for': '100.88.10.20' },
    },
    { NODE_ENV: 'production', BACKOFFICE_REQUIRE_VPN: '1', TRUST_PROXY: '1' }
  )
  assert.equal(tailscale.allowed, true)
  assert.equal(tailscale.reason, 'tailscale_cgnat')

  const tunnelHeader = evaluateBackofficeVpnAccess(
    {
      url: 'https://backoffice.example.com/',
      headers: {
        'x-forwarded-for': '203.0.113.42',
        'x-backoffice-vpn-token': 'vpn-secret-0123456789abcdef',
      },
    },
    {
      NODE_ENV: 'production',
      BACKOFFICE_REQUIRE_VPN: '1',
      BACKOFFICE_VPN_HEADER_SECRET: 'vpn-secret-0123456789abcdef',
    }
  )
  assert.equal(tunnelHeader.allowed, true)
  assert.equal(tunnelHeader.reason, 'trusted_vpn_header')
})

test('Backoffice 2-Tier $0 Serverless Tailscale gate handles first-connect CGNAT/NAT64 and per-OS 4s disconnect revocation', async () => {
  const {
    clearTailscaleControlPlaneCacheForTests,
    evaluateBackofficeVpnAccessAsync,
  } = await import('../lib/vpn-access.ts')
  clearTailscaleControlPlaneCacheForTests()

  const fakeSecret = ['tskey', 'client', 'kDemo123', 'secretValue999'].join('-')
  const baseEnv = {
    NODE_ENV: 'production',
    VERCEL: '1',
    BACKOFFICE_REQUIRE_VPN: '1',
    BACKOFFICE_SUPERADMIN_EMAILS: 'owner@acme.example',
    BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS: '1',
    BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN: '1',
    BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET: fakeSecret,
  }

  let macConnected = true
  const mockFetch = async (url) => {
    const u = String(url)
    if (u.includes('/oauth/token')) {
      return new Response(JSON.stringify({ access_token: 'tok_demo', expires_in: 3600 }), { status: 200 })
    }
    return new Response(
      JSON.stringify({
        devices: [
          {
            authorized: true,
            connectedToControl: macConnected,
            user: 'owner@acme.example',
            os: 'macOS',
            clientConnectivity: { endpoints: ['140.213.15.35:41641'] },
          },
          {
            authorized: true,
            connectedToControl: true,
            user: 'owner@acme.example',
            os: 'iOS',
            clientConnectivity: { endpoints: ['[2400:9800:a419:e266::1]:41641'] },
          },
        ],
      }),
      { status: 200 }
    )
  }

  const queriedHosts = []
  const mockResolveTxt = async (host) => {
    queriedHosts.push(host)
    if (host === '45.215.112.origin.asn.cymru.com' || host === '15.213.140.origin.asn.cymru.com') {
      return [['24203 | 112.215.0.0/16 | ID | apnic | 2008-01-01']]
    }
    return []
  }

  // Tier 1 exact IP + OS match
  const exactOk = await evaluateBackofficeVpnAccessAsync(
    {
      url: 'https://backoffice.example.com/login',
      headers: {
        'x-vercel-forwarded-for': '140.213.15.35',
        'sec-ch-ua-platform': '"macOS"',
      },
    },
    baseEnv,
    { fetchImpl: mockFetch, resolveTxtImpl: mockResolveTxt, nowMs: 1_000_000 }
  )
  assert.equal(exactOk.allowed, true)
  assert.equal(exactOk.reason, 'tailscale_control_plane_endpoint')
  assert.equal(queriedHosts.length, 0)

  // Tier 2 CGNAT / NAT64 requires explicit BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN=1 (default path is strict exact-IP only)
  const defaultNoAsn = await evaluateBackofficeVpnAccessAsync(
    {
      url: 'https://backoffice.example.com/login',
      headers: {
        'x-vercel-forwarded-for': '112.215.45.173',
        'x-vercel-ip-country': 'ID',
        'sec-ch-ua-platform': '"macOS"',
      },
    },
    { ...baseEnv, BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN: '0' },
    { fetchImpl: mockFetch, resolveTxtImpl: mockResolveTxt, nowMs: 1_000_250 }
  )
  assert.equal(defaultNoAsn.allowed, false)

  // Tier 2 CGNAT / NAT64 same-OS BGP ASN + Country match (zero host-IP leakage) when explicitly opted in
  const nat64Ok = await evaluateBackofficeVpnAccessAsync(
    {
      url: 'https://backoffice.example.com/login',
      headers: {
        'x-vercel-forwarded-for': '112.215.45.173',
        'x-vercel-ip-country': 'ID',
        'sec-ch-ua-platform': '"macOS"',
      },
    },
    baseEnv,
    { fetchImpl: mockFetch, resolveTxtImpl: mockResolveTxt, nowMs: 1_000_500 }
  )
  assert.equal(nat64Ok.allowed, true)
  assert.equal(nat64Ok.reason, 'tailscale_control_plane_cgnat_asn')
  assert.equal(queriedHosts.some((h) => h.includes('173')), false)

  // First disconnect on macOS revokes within 4s even while iOS stays connected on same ISP/Wi-Fi
  macConnected = false
  const macDisconnected = await evaluateBackofficeVpnAccessAsync(
    {
      url: 'https://backoffice.example.com/login',
      headers: {
        'x-vercel-forwarded-for': '112.215.45.173',
        'x-vercel-ip-country': 'ID',
        'sec-ch-ua-platform': '"macOS"',
      },
    },
    baseEnv,
    { fetchImpl: mockFetch, resolveTxtImpl: mockResolveTxt, nowMs: 1_005_000 }
  )
  assert.equal(macDisconnected.allowed, false)
  assert.equal(macDisconnected.reason, 'public_ip_denied')
})

test('Backoffice enforces Passkey-primary + Google + Email/Password default login, inset shell, right sidebar, & Users table scrollability', () => {
  assert.equal(existsSync(join(BO_DIR, '../../scripts/provision-backoffice.mjs')), true)
  const privacySrc = readFileSync(join(BO_DIR, 'app/privacy/page.tsx'), 'utf8')
  assert.ok(privacySrc.includes('anonymized /24 IPv4 and /48 IPv6'))
  for (const rel of [
    'proxy.ts',
    'app/layout.tsx',
    'app/page.tsx',
    'app/login/page.tsx',
    'app/forgot/page.tsx',
    'app/reset/page.tsx',
    'app/vpn-required/page.tsx',
    'app/robots.ts',
    'app/sitemap.ts',
    'app/not-found.tsx',
    'app/error.tsx',
    'app/global-error.tsx',
    'components/backoffice-login-shell.tsx',
    'components/backoffice-console-shell.tsx',
    'components/backoffice-right-sidebar.tsx',
    'components/feedback-action-dialog.tsx',
    'components/site-legal-footer.tsx',
    'app/api/feedback/route.ts',
    'components/views/users-tab.tsx',
    'components/views/staff-tab.tsx',
    'components/views/cookies-tab.tsx',
    'components/views/emails-tab.tsx',
    'components/views/alerts-tab.tsx',
    'components/views/security-tab.tsx',
    'lib/owner-onboarding-handoff.ts',
  ]) {
    assert.equal(existsSync(join(BO_DIR, rel)), true, \`Missing \${rel}\`)
  }

  const loginSrc = readFileSync(join(BO_DIR, 'components/backoffice-login-shell.tsx'), 'utf8')
  const passkeyIdx = loginSrc.indexOf("Sign in with a Passkey")
  const googleIdx = loginSrc.indexOf("Continue with Google")
  const pwSubmitIdx = loginSrc.indexOf("Continue to Backoffice")
  assert.ok(passkeyIdx > 0 && googleIdx > passkeyIdx && pwSubmitIdx > googleIdx)
  assert.match(loginSrc, /variant="default"[\\s\\S]{0,350}Sign in with a Passkey/)
  assert.match(loginSrc, /variant="outline"[\\s\\S]{0,350}Continue with Google/)
  assert.match(loginSrc, /type="submit"[\\s\\S]{0,160}variant="secondary"[\\s\\S]{0,240}Continue to Backoffice/)
  assert.ok(loginSrc.includes('Copy Temporary Password'))

  const layoutSrc = readFileSync(join(BO_DIR, 'app/layout.tsx'), 'utf8')
  const insetMatches = layoutSrc.match(/has-data-\\[variant=inset\\]:bg-sidebar/g) ?? []
  assert.ok(insetMatches.length >= 2)

  const consoleSrc = readFileSync(join(BO_DIR, 'components/backoffice-console-shell.tsx'), 'utf8')
  assert.ok(consoleSrc.includes('resolveMainLandingUrl'))
  assert.ok(consoleSrc.includes('BackofficeRightSidebarBoundary'))
  assert.equal(consoleSrc.includes('<SidebarGroupLabel>Surfaces</SidebarGroupLabel>'), false)

  const usersSrc = readFileSync(join(BO_DIR, 'components/views/users-tab.tsx'), 'utf8')
  assert.ok(usersSrc.includes('w-full min-w-0 max-w-full overflow-hidden rounded-xl border'))
  assert.ok(usersSrc.includes('data-[side=right]:sm:max-w-xl'))

  const sessionSrc = readFileSync(join(BO_DIR, 'lib/backoffice-session-server.ts'), 'utf8')
  assert.ok(sessionSrc.includes("BACKOFFICE_SESSION_COOKIE = 'bo_session'"))
  assert.ok(sessionSrc.includes('BACKOFFICE_TOTP_ISSUER'))
  assert.ok(sessionSrc.includes('mustChangePassword'))

  const securitySrc = readFileSync(join(BO_DIR, 'components/views/security-tab.tsx'), 'utf8')
  const s1 = securitySrc.indexOf('Step 1 · Change Generated Initial Password')
  const s2 = securitySrc.indexOf('Step 2 · 3-Channel Phone OTP')
  const s3 = securitySrc.indexOf('Step 3 · 2FA / MFA Authenticator')
  const s4 = securitySrc.indexOf('Step 4 · Setup Passkey')
  assert.ok(s1 > 0 && s2 > s1 && s3 > s2 && s4 > s3, 'Expected 1->2->3->4 onboarding order')
  assert.ok(securitySrc.includes("variant={active ? 'outline' : 'default'}"), 'Verify via must be primary only when unverified')
  assert.ok(securitySrc.includes("variant={item.done ? 'secondary' : 'outline'}"), 'Completed onboarding badges must be non-primary')

  assert.equal(usersSrc.includes("'FREE'"), false, 'UsersTab must use natural Free casing, not all-caps FREE')
  assert.ok(usersSrc.includes('Cookie Consent'), 'UsersTab detail sheet must expose user Cookie Consent status')

  const footerSrc = readFileSync(join(BO_DIR, 'components/site-legal-footer.tsx'), 'utf8')
  for (const label of ['Docs', 'Support', 'Status', 'Terms of Service', 'Privacy Policy', 'Cookie']) {
    assert.ok(footerSrc.includes(label), \`SiteLegalFooter missing \${label}\`)
  }
  assert.ok(footerSrc.includes('FeedbackActionLink'), 'SiteLegalFooter must include FeedbackActionLink')
  assert.equal(footerSrc.includes('>Studio<'), false, 'User Backoffice footer must not include Studio')

  const typesSrc = readFileSync(join(BO_DIR, 'lib/backoffice-types.ts'), 'utf8')
  assert.ok(typesSrc.includes('users: []'))
  assert.ok(typesSrc.includes('tickets: []'))
  assert.ok(typesSrc.includes('incidents: []'))
  assert.ok(typesSrc.includes('cookies: []'))
})
`,
    ],
  ]
}
