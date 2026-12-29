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
  return `import { createHash, randomBytes, randomUUID, scryptSync } from 'node:crypto'
import { chmodSync, closeSync, existsSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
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

function acquireExclusiveLockSync(lockPath) {
  const lockToken = \`\${process.pid}:\${Date.now()}:\${randomUUID().slice(0, 8)}\`
  let acquired = false
  for (let attempt = 0; attempt < 2 && !acquired; attempt += 1) {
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
        let brokeStale = false
        try {
          const st = statSync(lockPath)
          const raw = readFileSync(lockPath, 'utf8').trim()
          const [pidPart, tsPart] = raw.split(':')
          const ownerPid = Number.parseInt(pidPart || '', 10)
          const createdMs = Number.parseInt(tsPart || '', 10)
          const ageMs = Number.isFinite(createdMs) && createdMs > 0 ? Date.now() - createdMs : Date.now() - st.mtimeMs
          const hasValidOwnerPid = Number.isInteger(ownerPid) && ownerPid > 0
          const shouldBreakStaleLock = hasValidOwnerPid ? isLockPidDead(ownerPid) : ageMs > 30000
          if (shouldBreakStaleLock) {
            const stNow = statSync(lockPath)
            if (stNow.ino === st.ino) {
              unlinkSync(lockPath)
              brokeStale = true
            }
          }
        } catch {
          brokeStale = true
        }
        if (brokeStale && attempt === 0) continue
        throw new Error(\`Timed out waiting for exclusive lock on \${lockPath}\`)
      }
      throw lockErr
    }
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
        return trimmed.slice(1, end).trim()
      }
    }
    return trimmed.replace(/^['"]|['"]$/g, '').trim()
  }
  for (let i = 1; i < trimmed.length; i += 1) {
    if (trimmed[i] === '#' && /\\s/.test(trimmed[i - 1])) {
      return trimmed.slice(0, i - 1).trim()
    }
  }
  return trimmed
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
  const dockerfilePath = join(rootDir, 'Dockerfile')
  const dockerignorePath = join(rootDir, '.dockerignore')
  if (!existsSync(dockerfilePath) && !existsSync(dockerignorePath)) return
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
      \`Refusing to write Backoffice staff store inside Docker build context ('\${rel}') without a .dockerignore excluding '\${rel}' and '\${rel}.*'.\`
    )
  }
  if (/[\\r\\n*?[\\]\\\\]/.test(rel) || rel.startsWith('!') || rel.startsWith('#') || rel.trim() !== rel) {
    throw new Error(
      \`Refusing to write Backoffice staff store inside Docker build context ('\${rel}') because the path cannot be safely excluded in .dockerignore.\`
    )
  }
  const rules = readFileSync(dockerignorePath, 'utf8')
    .split(/\\r?\\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
  const isExcludedPair = (exactPat, sidecarPat) => {
    const exactIdx = rules.lastIndexOf(exactPat)
    const sidecarIdx = rules.lastIndexOf(sidecarPat)
    if (exactIdx < 0 || sidecarIdx < 0) return false
    const earliest = Math.min(exactIdx, sidecarIdx)
    for (let i = earliest + 1; i < rules.length; i += 1) {
      if (rules[i].startsWith('!')) return false
    }
    return true
  }
  const covered =
    isExcludedPair(rel, \`\${rel}.*\`) ||
    (basename(rel) === '.eggy-backoffice-staff.json' &&
      (isExcludedPair('**/.eggy-backoffice-staff.json', '**/.eggy-backoffice-staff.json.*') ||
        (rel === '.eggy-backoffice-staff.json' &&
          isExcludedPair('.eggy-backoffice-staff.json', '.eggy-backoffice-staff.json.*'))))
  if (!covered) {
    throw new Error(
      \`Refusing to write Backoffice staff store inside Docker build context ('\${rel}') because .dockerignore does not exclude '\${rel}' and '\${rel}.*'.\`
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
      out[rawKey] = parseEnvScalarValue(trimmed.slice(eq + 1))
    }
  }
  return out
}

const OWNER_BOOTSTRAP_UPSTASH_LUA = \`
local accountsKey = KEYS[1]
local removedKey = KEYS[2]
local revokedBeforeKey = KEYS[3]
local webauthnKey = KEYS[4]
local revokedSidsKey = KEYS[5]
local legacyKey = KEYS[6]
local ownerEmail = string.lower(ARGV[1] or '')
local passwordHash = ARGV[2] or ''
local fallbackTotpHex = ARGV[3] or ''
local totpIssuer = ARGV[4] or 'Backoffice'
local shouldReset = ARGV[5] == '1'
local nowCutoff = ARGV[6] or '0'
local nowIso = ARGV[7] or ''

local function checkType(k, expected)
  if not k or k == '' then return true end
  local t = redis.call('TYPE', k)
  local name = type(t) == 'table' and t['ok'] or t
  return name == 'none' or name == expected
end

if not checkType(accountsKey, 'hash') or not checkType(removedKey, 'set') or not checkType(revokedBeforeKey, 'hash') or not checkType(webauthnKey, 'hash') or not checkType(revokedSidsKey, 'set') or not checkType(legacyKey, 'string') then
  return redis.error_reply('ERR_STAFF_STORE_KEY_TYPE_MISMATCH')
end

local function encodeCleanOwnerRecord(rec)
  local emptySentinel = '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__'
  for _, arrField in ipairs({ 'passkeys', 'recoveryCodeHashes', 'verifiedPhoneChannels' }) do
    if type(rec[arrField]) ~= 'table' or next(rec[arrField]) == nil then
      rec[arrField] = { emptySentinel }
    end
  end
  local encoded = cjson.encode(rec)
  local sentinelJson = cjson.encode({ emptySentinel })
  local escapedPattern = string.gsub(sentinelJson, '([%^%$%(%)%%%.%[%]%*%+%-%?])', '%%%1')
  local cleaned = string.gsub(encoded, escapedPattern, '[]')
  return cleaned
end

if legacyKey and legacyKey ~= '' then
  local legacyRaw = redis.call('GET', legacyKey)
  if legacyRaw and legacyRaw ~= '' then
    local okLeg, legacyData = pcall(cjson.decode, legacyRaw)
    if not okLeg or type(legacyData) ~= 'table' then
      return redis.error_reply('ERR_CORRUPT_LEGACY_STAFF_STATE')
    end
    local rawStaffList = {}
    local isWrapper = type(legacyData['staff']) == 'table' or type(legacyData['removedStaffIds']) == 'table' or type(legacyData['revokedStaffBefore']) == 'table' or type(legacyData['revokedSessionIds']) == 'table' or type(legacyData['webauthnPasskeys']) == 'table'
    if type(legacyData['staff']) == 'table' then
      rawStaffList = legacyData['staff']
    elseif not isWrapper and legacyData[1] ~= nil then
      rawStaffList = legacyData
    elseif not isWrapper and type(legacyData['email']) == 'string' then
      rawStaffList = { legacyData }
    end
    if isWrapper and type(legacyData['removedStaffIds']) == 'table' then
      for _, remId in ipairs(legacyData['removedStaffIds']) do
        if type(remId) == 'string' then
          local trimRem = string.match(remId, '^%s*(.-)%s*$')
          if trimRem ~= '' then redis.call('SADD', removedKey, trimRem) end
        end
      end
    end
    local legReserved = {}
    local legPreExisting = {}
    for _, exId in ipairs(redis.call('HKEYS', accountsKey)) do
      legReserved[exId] = true
      legPreExisting[exId] = true
    end
    for _, remId in ipairs(redis.call('SMEMBERS', removedKey)) do legReserved[remId] = true end
    for _, item in ipairs(rawStaffList) do
      if type(item) == 'table' and type(item['id']) == 'string' then
        local trimmed = string.match(item['id'], '^%s*(.-)%s*$')
        if trimmed ~= '' then legReserved[trimmed] = true end
      end
    end
    local legNext = 1
    local legSeen = {}
    for _, item in ipairs(rawStaffList) do
      if type(item) == 'table' and type(item['email']) == 'string' and item['email'] ~= '' and type(item['passwordHash']) == 'string' and item['passwordHash'] ~= '' then
        local expId = type(item['id']) == 'string' and string.match(item['id'], '^%s*(.-)%s*$') or ''
        local skipItem = expId ~= '' and (redis.call('SISMEMBER', removedKey, expId) == 1 or legPreExisting[expId] == true)
        if not skipItem then
          local chosenId = ''
          if expId ~= '' and not legSeen[expId] then
            chosenId = expId
            legSeen[expId] = true
          else
            while legReserved['bo_staff_' .. tostring(legNext)] do legNext = legNext + 1 end
            chosenId = 'bo_staff_' .. tostring(legNext)
            legNext = legNext + 1
            legReserved[chosenId] = true
          end
          item['id'] = chosenId
          if type(item['role']) ~= 'string' or item['role'] == '' then item['role'] = 'superadmin' end
          if type(item['name']) ~= 'string' or item['name'] == '' then item['name'] = 'Project Owner' end
          if type(item['username']) ~= 'string' or item['username'] == '' then item['username'] = 'owner' end
          if type(item['totpIssuer']) ~= 'string' or item['totpIssuer'] == '' then item['totpIssuer'] = totpIssuer end
          if type(item['sessionVersion']) ~= 'number' or item['sessionVersion'] < 1 then item['sessionVersion'] = 1 end
          if type(item['createdAt']) ~= 'string' or item['createdAt'] == '' then item['createdAt'] = nowIso end
          if redis.call('SISMEMBER', removedKey, chosenId) == 0 and redis.call('HEXISTS', accountsKey, chosenId) == 0 then
            redis.call('HSET', accountsKey, chosenId, encodeCleanOwnerRecord(item))
          end
        end
      end
    end
    if isWrapper and type(legacyData['revokedStaffBefore']) == 'table' then
      for staffId, ts in pairs(legacyData['revokedStaffBefore']) do
        local nextTs = tonumber(ts)
        if type(staffId) == 'string' and staffId ~= '' and nextTs and nextTs > 0 then
          local prevTs = tonumber(redis.call('HGET', revokedBeforeKey, staffId)) or 0
          if nextTs > prevTs then
            redis.call('HSET', revokedBeforeKey, staffId, tostring(nextTs))
          end
        end
      end
    end
    if isWrapper and revokedSidsKey and revokedSidsKey ~= '' and type(legacyData['revokedSessionIds']) == 'table' then
      for _, sid in ipairs(legacyData['revokedSessionIds']) do
        if type(sid) == 'string' and sid ~= '' then
          redis.call('SADD', revokedSidsKey, sid)
        end
      end
    end
    if isWrapper and type(legacyData['webauthnPasskeys']) == 'table' then
      for staffId, list in pairs(legacyData['webauthnPasskeys']) do
        if type(staffId) == 'string' and staffId ~= '' and type(list) == 'table' and next(list) ~= nil and redis.call('SISMEMBER', removedKey, staffId) == 0 and redis.call('HEXISTS', webauthnKey, staffId) == 0 then
          redis.call('HSET', webauthnKey, staffId, cjson.encode(list))
        end
      end
    end
    redis.call('DEL', legacyKey)
  end
end

local allPairs = redis.call('HGETALL', accountsKey)
local usedIds = {}
local anyBootOwner = false
for i = 1, #allPairs, 2 do
  local id = allPairs[i]
  usedIds[id] = true
  if string.match(id, '^bo_owner_%d+$') then anyBootOwner = true end
end
for _, remId in ipairs(redis.call('SMEMBERS', removedKey)) do
  usedIds[remId] = true
  if string.match(remId, '^bo_owner_%d+$') then anyBootOwner = true end
end

local function isOwnerSlot(id, rec)
  if string.match(id, '^bo_owner_%d+$') then return true end
  if anyBootOwner then return false end
  if string.match(id, '^bo_[0-9a-fA-F]+%-') then return false end
  return rec['role'] == 'superadmin'
end

local emailMatchId, emailMatchRec = nil, nil
local slotMatchId, slotMatchRec = nil, nil
local otherSlotCount = 0
local recordsById = {}
for i = 1, #allPairs, 2 do
  local id = allPairs[i]
  if redis.call('SISMEMBER', removedKey, id) == 0 then
    local ok, rec = pcall(cjson.decode, allPairs[i + 1])
    if ok and type(rec) == 'table' then
      rec['id'] = id
      recordsById[id] = rec
      if type(rec['email']) == 'string' and string.lower(rec['email']) == ownerEmail and not emailMatchId then
        emailMatchId, emailMatchRec = id, rec
      end
      if isOwnerSlot(id, rec) then
        if not slotMatchId then slotMatchId, slotMatchRec = id, rec else otherSlotCount = otherSlotCount + 1 end
      end
    end
  end
end

local replaceId = emailMatchId or slotMatchId
local existingOwner = (not shouldReset and replaceId) and recordsById[replaceId] or nil
local preserve = existingOwner ~= nil and isOwnerSlot(replaceId, existingOwner) and otherSlotCount == 0 and string.lower(tostring(existingOwner['email'] or '')) == ownerEmail

local targetId = nil
if preserve then
  targetId = replaceId
elseif not usedIds['bo_owner_01'] and not usedIds['bo_owner_1'] then
  targetId = 'bo_owner_01'
else
  local n = 2
  while usedIds[string.format('bo_owner_%02d', n)] or usedIds['bo_owner_' .. tostring(n)] do
    n = n + 1
  end
  targetId = string.format('bo_owner_%02d', n)
end

if not preserve then
  for id, rec in pairs(recordsById) do
    if id ~= targetId and (id == replaceId or isOwnerSlot(id, rec) or string.lower(tostring(rec['email'] or '')) == ownerEmail) then
      redis.call('HDEL', accountsKey, id)
      redis.call('HDEL', webauthnKey, id)
      redis.call('SADD', removedKey, id)
      redis.call('HSET', revokedBeforeKey, id, nowCutoff)
    end
  end
  redis.call('HDEL', webauthnKey, targetId)
end

local totpHex = (preserve and type(existingOwner['totpSecretHex']) == 'string' and existingOwner['totpSecretHex'] ~= '') and existingOwner['totpSecretHex'] or fallbackTotpHex
local nextVer = (preserve and tonumber(existingOwner['sessionVersion']) or 0) + 1
local ownerRec = {
  id = targetId,
  name = (preserve and existingOwner['name']) or 'Project Owner',
  username = (preserve and existingOwner['username']) or 'owner',
  email = ownerEmail,
  role = 'superadmin',
  passwordHash = passwordHash,
  mustChangePassword = true,
  sessionVersion = nextVer,
  totpEnabled = preserve and existingOwner['totpEnabled'] == true or false,
  totpIssuer = totpIssuer,
  totpSecretHex = totpHex,
  recoveryCodeHashes = (preserve and type(existingOwner['recoveryCodeHashes']) == 'table') and existingOwner['recoveryCodeHashes'] or {},
  passkeys = (preserve and type(existingOwner['passkeys']) == 'table') and existingOwner['passkeys'] or {},
  phoneE164 = (preserve and type(existingOwner['phoneE164']) == 'string') and existingOwner['phoneE164'] or '',
  verifiedPhoneChannels = (preserve and type(existingOwner['verifiedPhoneChannels']) == 'table') and existingOwner['verifiedPhoneChannels'] or {},
  createdAt = (preserve and existingOwner['createdAt']) or nowIso,
  updatedAt = nowIso,
}
local encodedOwner = encodeCleanOwnerRecord(ownerRec)
redis.call('HSET', accountsKey, targetId, encodedOwner)
redis.call('SREM', removedKey, targetId)
return cjson.encode({ id = targetId, totpSecretHex = totpHex, preserved = preserve })
\`

function validateUpstashRestUrl(rawUrl) {
  const clean = String(rawUrl ?? '').trim().replace(/\\/+$/, '')
  if (!clean) return ''
  let parsed
  try {
    parsed = new URL(clean)
  } catch {
    throw new Error('Invalid UPSTASH_REDIS_REST_URL format.')
  }
  if (parsed.username || parsed.password) {
    throw new Error('UPSTASH_REDIS_REST_URL must not contain embedded URL credentials.')
  }
  const host = parsed.hostname.toLowerCase()
  const allowLoopback =
    process.env.EGGY_ALLOW_LOOPBACK_UPSTASH_FOR_TESTS === '1' &&
    parsed.protocol === 'http:' &&
    (host === '127.0.0.1' || host === 'localhost')
  if (!allowLoopback && (parsed.protocol !== 'https:' || !host.endsWith('.upstash.io'))) {
    throw new Error('UPSTASH_REDIS_REST_URL must use https://*.upstash.io.')
  }
  return clean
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
  const rawEnvUpstashUrl = String(
    process.env.UPSTASH_REDIS_REST_URL !== undefined
      ? process.env.UPSTASH_REDIS_REST_URL
      : dotEnv.UPSTASH_REDIS_REST_URL ?? ''
  ).trim()
  const rawEnvUpstashToken = String(
    process.env.UPSTASH_REDIS_REST_TOKEN !== undefined
      ? process.env.UPSTASH_REDIS_REST_TOKEN
      : dotEnv.UPSTASH_REDIS_REST_TOKEN ?? ''
  ).trim()
  const hasUpstashConfig = Boolean(rawEnvUpstashUrl && rawEnvUpstashToken)
  const validatedUpstashUrl = hasUpstashConfig ? validateUpstashRestUrl(rawEnvUpstashUrl) : ''
  if (hasUpstashConfig && !isProduction) {
    throw new Error(
      'UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are configured; pass --production to bootstrap Upstash Redis or unset them for local file-backed bootstrap.'
    )
  }
  const rawConfiguredStorePath =
    (process.env.BACKOFFICE_STAFF_STORE_PATH ?? '').trim() ||
    (dotEnv.BACKOFFICE_STAFF_STORE_PATH ?? '').trim() ||
    '.eggy-backoffice-staff.json'
  const STAFF_STORE_PATH = resolve(ROOT, rawConfiguredStorePath)
  if (!hasUpstashConfig) {
    assertStaffStoreExcludedFromDockerContext(ROOT, STAFF_STORE_PATH)
  }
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

  const tempPassword = generateSecurePassword(24)
  const passwordHash = hashPasswordScrypt(tempPassword)
  const fallbackTotpSecretHex = randomBytes(20).toString('hex')
  const vpnSecret =
    String(process.env.BACKOFFICE_VPN_HEADER_SECRET || dotEnv.BACKOFFICE_VPN_HEADER_SECRET || '').trim() ||
    randomBytes(32).toString('hex')
  const backofficeUrl =
    readFlag('--backoffice-url') ||
    String(process.env.NEXT_PUBLIC_BACKOFFICE_URL || dotEnv.NEXT_PUBLIC_BACKOFFICE_URL || '').trim() ||
    DEFAULT_ORIGIN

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
      try { if (existsSync(targetPath)) unlinkSync(targetPath) } catch {}
    } else {
      writeAtomic0600(targetPath, prevRaw)
    }
  }
  const buildOwnerEnvPayload = (totpHex) =>
    [
      '# Generated by Eggy Backoffice Owner Bootstrap (chmod 0600, gitignored)',
      '# Delete this file after completing the 4-step Backoffice security onboarding.',
      \`BACKOFFICE_URL=\${backofficeUrl}\`,
      \`BACKOFFICE_OWNER_EMAIL=\${ownerEmail}\`,
      \`BACKOFFICE_OWNER_TEMP_PASSWORD=\${tempPassword}\`,
      \`BACKOFFICE_OWNER_PASSWORD_HASH=\${passwordHash}\`,
      \`BACKOFFICE_OWNER_TOTP_SECRET_HEX=\${totpHex}\`,
      \`BACKOFFICE_TOTP_ISSUER=\${TOTP_ISSUER}\`,
      \`BACKOFFICE_VPN_HEADER_SECRET=\${vpnSecret}\`,
      '',
    ].join('\\n')

  let record
  let totpSecretHex = fallbackTotpSecretHex
  let preserveOwnerIdentity = false
  const passwordHashDigest = createHash('sha256').update(passwordHash).digest('hex').slice(0, 16)

  if (hasUpstashConfig) {
    const ownerEnvLock = acquireExclusiveLockSync(\`\${OWNER_ENV_PATH}.lock\`)
    try {
      const prevOwnerEnvRaw = existsSync(OWNER_ENV_PATH) ? readFileSync(OWNER_ENV_PATH, 'utf8') : null
      writeAtomic0600(OWNER_ENV_PATH, buildOwnerEnvPayload(fallbackTotpSecretHex))
      const nowIso = new Date().toISOString()
      let evalRes
      try {
        evalRes = await fetch(validatedUpstashUrl, {
          method: 'POST',
          headers: {
            Authorization: \`Bearer \${rawEnvUpstashToken}\`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify([
            'EVAL',
            OWNER_BOOTSTRAP_UPSTASH_LUA,
            '6',
            'bo:staff:accounts',
            'bo:staff:removed_ids',
            'bo:staff:revoked_before',
            'bo:staff:webauthn_passkeys',
            'bo:staff:revoked_sids',
            'bo:staff_state',
            ownerEmail,
            passwordHash,
            fallbackTotpSecretHex,
            TOTP_ISSUER,
            shouldReset ? '1' : '0',
            String(Date.now()),
            nowIso,
          ]),
          redirect: 'error',
          signal: AbortSignal.timeout(8_000),
        })
      } catch (netErr) {
        throw new Error(
          \`Upstash Redis bootstrap response lost after staging .env.backoffice-owner.local (\${netErr instanceof Error ? netErr.message : String(netErr)}); inspect .env.backoffice-owner.local or re-run --production.\`
        )
      }
      const evalJson = await evalRes.json().catch(() => null)
      if (!evalRes.ok || evalJson?.error || typeof evalJson?.result !== 'string') {
        if ((evalRes.status >= 400 && evalRes.status < 500) || Boolean(evalJson?.error)) {
          restoreAtomic0600(OWNER_ENV_PATH, prevOwnerEnvRaw)
        }
        throw new Error(
          \`Failed to bootstrap Backoffice owner in Upstash Redis (\${evalJson?.error || \`HTTP \${evalRes.status}\`}).\`
        )
      }
      const parsedEval = JSON.parse(evalJson.result)
      totpSecretHex = String(parsedEval.totpSecretHex || fallbackTotpSecretHex)
      preserveOwnerIdentity = Boolean(parsedEval.preserved)
      record = { id: String(parsedEval.id || 'bo_owner_01'), email: ownerEmail, role: 'superadmin' }
      if (totpSecretHex !== fallbackTotpSecretHex) {
        ownerEnvLock.assertHeld()
        writeAtomic0600(OWNER_ENV_PATH, buildOwnerEnvPayload(totpSecretHex))
      }
    } finally {
      try { ownerEnvLock.release() } catch {}
    }
  } else {
    const staffLock = acquireExclusiveLockSync(\`\${STAFF_STORE_PATH}.lock\`)
    try {
      let existingStaff = []
      let existingRemovedStaffIds = []
      let existingRevokedStaffBefore = {}
      let existingRevokedSessionIds = []
      let existingConsumedMfaChallenges = {}
      let existingConsumedRecoveryReceipts = {}
      let existingUsedPasswordResetJtis = {}
      let existingWebauthnPasskeys = {}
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
            if (parsed.webauthnPasskeys && typeof parsed.webauthnPasskeys === 'object' && !Array.isArray(parsed.webauthnPasskeys)) {
              existingWebauthnPasskeys = { ...parsed.webauthnPasskeys }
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
      if (Object.keys(existingWebauthnPasskeys).length === 0 && existsSync(\`\${STAFF_STORE_PATH}.webauthn.json\`)) {
        let legacyWa
        try {
          legacyWa = JSON.parse(readFileSync(\`\${STAFF_STORE_PATH}.webauthn.json\`, 'utf8'))
        } catch {
          throw new Error(
            'Existing legacy WebAuthn sidecar is unreadable. Repair or move .eggy-backoffice-staff.json.webauthn.json before bootstrapping.'
          )
        }
        if (!legacyWa || typeof legacyWa !== 'object' || Array.isArray(legacyWa)) {
          throw new Error(
            'Existing legacy WebAuthn sidecar has an invalid format. Repair or move .eggy-backoffice-staff.json.webauthn.json before bootstrapping.'
          )
        }
        existingWebauthnPasskeys = { ...legacyWa }
      }
      if (
        Object.keys(existingConsumedMfaChallenges).length === 0 &&
        Object.keys(existingConsumedRecoveryReceipts).length === 0 &&
        Object.keys(existingUsedPasswordResetJtis).length === 0 &&
        existsSync(\`\${STAFF_STORE_PATH}.mfa.json\`)
      ) {
        let legacyMfa
        try {
          legacyMfa = JSON.parse(readFileSync(\`\${STAFF_STORE_PATH}.mfa.json\`, 'utf8'))
        } catch {
          throw new Error(
            'Existing legacy MFA replay sidecar is unreadable. Repair or move .eggy-backoffice-staff.json.mfa.json before bootstrapping.'
          )
        }
        if (!legacyMfa || typeof legacyMfa !== 'object' || Array.isArray(legacyMfa)) {
          throw new Error(
            'Existing legacy MFA replay sidecar has an invalid format. Repair or move .eggy-backoffice-staff.json.mfa.json before bootstrapping.'
          )
        }
        if (legacyMfa.consumedMfaChallenges && typeof legacyMfa.consumedMfaChallenges === 'object') {
          existingConsumedMfaChallenges = { ...legacyMfa.consumedMfaChallenges }
        }
        if (legacyMfa.consumedRecoveryReceipts && typeof legacyMfa.consumedRecoveryReceipts === 'object') {
          existingConsumedRecoveryReceipts = { ...legacyMfa.consumedRecoveryReceipts }
        }
        if (legacyMfa.usedPasswordResetJtis && typeof legacyMfa.usedPasswordResetJtis === 'object') {
          existingUsedPasswordResetJtis = { ...legacyMfa.usedPasswordResetJtis }
        }
      }

      const emailIdx = existingStaff.findIndex(
        (item) => String(item?.email || '').trim().toLowerCase() === ownerEmail
      )
      const invitedStaffUuidRe = /^bo_[0-9a-f]{8}-[0-9a-f]$/i
      const anyBootstrappedOwnerIdExists = Array.from(usedStaffIds).some((id) =>
        /^bo_owner_\\d+$/.test(id)
      )
      const isBootstrappedOwnerSlot = (item) => {
        if (!item) return false
        const itemId = String(item?.id || '').trim()
        if (/^bo_owner_\\d+$/.test(itemId)) return true
        if (anyBootstrappedOwnerIdExists) return false
        if (invitedStaffUuidRe.test(itemId)) return false
        return item?.role === 'superadmin'
      }
      const ownerSlotIdx = existingStaff.findIndex((item) => isBootstrappedOwnerSlot(item))
      const replaceIdx = emailIdx >= 0 ? emailIdx : ownerSlotIdx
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
      const nextSessionVersion =
        (preserveOwnerIdentity && typeof existingOwner?.sessionVersion === 'number'
          ? existingOwner.sessionVersion
          : 0) + 1
      record = {
        id: (preserveOwnerIdentity && existingOwner?.id) || fallbackOwnerId,
        name: (preserveOwnerIdentity && existingOwner?.name) || 'Project Owner',
        username: (preserveOwnerIdentity && existingOwner?.username) || 'owner',
        email: ownerEmail,
        role: 'superadmin',
        passwordHash,
        mustChangePassword: true,
        sessionVersion: nextSessionVersion,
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
            [retiredId]: nowCutoff,
          }
        }
      }

      const envPayload = [
        '# Generated by Eggy Backoffice Owner Bootstrap (chmod 0600, gitignored)',
        '# Delete this file after completing the 4-step Backoffice security onboarding.',
        \`BACKOFFICE_URL=\${backofficeUrl}\`,
        \`BACKOFFICE_OWNER_EMAIL=\${ownerEmail}\`,
        \`BACKOFFICE_OWNER_TEMP_PASSWORD=\${tempPassword}\`,
        \`BACKOFFICE_OWNER_PASSWORD_HASH=\${passwordHash}\`,
        \`BACKOFFICE_OWNER_TOTP_SECRET_HEX=\${totpSecretHex}\`,
        \`BACKOFFICE_TOTP_ISSUER=\${TOTP_ISSUER}\`,
        \`BACKOFFICE_VPN_HEADER_SECRET=\${vpnSecret}\`,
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
      const nextWebauthnPasskeys = { ...existingWebauthnPasskeys }
      if (!preserveOwnerIdentity) {
        delete nextWebauthnPasskeys[record.id]
        for (const retiredId of retiredOwnerIds) {
          delete nextWebauthnPasskeys[retiredId]
        }
      }
      const finalSnapshot = {
        staff: filteredNextStaff,
        removedStaffIds: nextRemoved,
        revokedStaffBefore: existingRevokedStaffBefore,
        revokedSessionIds: existingRevokedSessionIds,
        consumedMfaChallenges: existingConsumedMfaChallenges,
        consumedRecoveryReceipts: nextReceipts,
        usedPasswordResetJtis: existingUsedPasswordResetJtis,
        webauthnPasskeys: nextWebauthnPasskeys,
      }

      const prevOwnerEnvRaw = existsSync(OWNER_ENV_PATH) ? readFileSync(OWNER_ENV_PATH, 'utf8') : null
      staffLock.assertHeld()
      writeAtomic0600(OWNER_ENV_PATH, envPayload)
      try {
        staffLock.assertHeld()
        writeAtomic0600(STAFF_STORE_PATH, \`\${JSON.stringify(finalSnapshot, null, 2)}\\n\`)
      } catch (storeErr) {
        restoreAtomic0600(OWNER_ENV_PATH, prevOwnerEnvRaw)
        throw storeErr
      }
    } finally {
      try { staffLock.release() } catch {}
    }
  }

  const resendKey = String(process.env.RESEND_API_KEY || dotEnv.RESEND_API_KEY || '').trim()
  const resendFrom = String(
    process.env.RESEND_FROM_EMAIL ||
      dotEnv.RESEND_FROM_EMAIL ||
      process.env.AUTH_EMAIL_FROM ||
      dotEnv.AUTH_EMAIL_FROM ||
      ''
  ).trim()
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

  if (resendKey && resendFrom && ownerEmail.includes('@') && !ownerEmail.endsWith('.example')) {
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

  console.log(
    JSON.stringify({
      ok: true,
      mode: isProduction ? 'production' : 'local',
      totpIssuer: TOTP_ISSUER,
      isolatedStore: '.eggy-backoffice-staff.json (chmod 0600)',
      credentialsFile: '.env.backoffice-owner.local (chmod 0600, gitignored)',
      mustChangePassword: true,
      passwordHashDigest,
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
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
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
        return trimmed.slice(1, end).trim()
      }
    }
    return trimmed.replace(/^['"]|['"]$/g, '').trim()
  }
  for (let i = 1; i < trimmed.length; i += 1) {
    if (trimmed[i] === '#' && /\\s/.test(trimmed[i - 1])) {
      return trimmed.slice(0, i - 1).trim()
    }
  }
  return trimmed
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
    map.set(rawKey, parseEnvScalarValue(trimmed.slice(eq + 1)))
  }
  return map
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
    return \`\${key}=\${val}\`
  })
  for (const [key, val] of remaining.entries()) {
    next.push(\`\${key}=\${val}\`)
  }
  const normalized = next.join('\\n').replace(/\\n+$/, '') + '\\n'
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

async function upsertVercelSensitiveEnv({ token, projectRef, teamId, key, value }) {
  const isPlain = PLAIN_KEYS.has(key) || key.startsWith('NEXT_PUBLIC_')
  const envType = isPlain ? 'plain' : 'sensitive'
  const teamQs = teamId ? \`&teamId=\${encodeURIComponent(teamId)}\` : ''
  const targetGroups = envType === 'sensitive'
    ? [['production'], ['preview', 'development']]
    : [['production', 'preview', 'development']]

  for (const target of targetGroups) {
    const res = await fetch(
      \`https://api.vercel.com/v10/projects/\${encodeURIComponent(projectRef)}/env?upsert=true\${teamQs}\`,
      {
        method: 'POST',
        headers: {
          Authorization: \`Bearer \${token}\`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ key, value, type: envType, target }),
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      }
    )
    if (!res.ok) {
      throw new Error(\`Failed to sync '\${key}' to Vercel project '\${projectRef}' (HTTP \${res.status}).\`)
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
  const explicitProduction = args.includes('--production') || args.includes('--prod')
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
  const allowCgnatAsnFlag = args.includes('--allow-cgnat-asn') || args.includes('--allow-cgnat-asn=1')
  const disallowCgnatAsnFlag = args.includes('--disallow-cgnat-asn') || args.includes('--allow-cgnat-asn=0')
  const strictExactIpFlag = args.includes('--strict-exact-ip') || args.includes('--strict-exact-ip=1')
  const noStrictExactIpFlag = args.includes('--no-strict-exact-ip') || args.includes('--strict-exact-ip=0')
  const willSyncVercel = !dryRun && syncVercel && Boolean(vercelToken)
  const useProductionMode =
    willSyncVercel || explicitProduction || process.env.NODE_ENV === 'production'
  const activeEnvMode = useProductionMode ? 'production' : 'development'

  const dotEnv = readEnvFile(ENV_PATH)
  const modeEnv = readEnvFile(join(ROOT, \`.env.\${activeEnvMode}\`))
  const localEnv = readEnvFile(join(ROOT, '.env.local'))
  const modeLocalEnv = readEnvFile(join(ROOT, \`.env.\${activeEnvMode}.local\`))
  const boEnv = readEnvFile(join(ROOT, 'apps', 'backoffice', '.env'))
  const boModeEnv = readEnvFile(join(ROOT, 'apps', 'backoffice', \`.env.\${activeEnvMode}\`))
  const boLocalEnv = readEnvFile(join(ROOT, 'apps', 'backoffice', '.env.local'))
  const boModeLocalEnv = readEnvFile(join(ROOT, 'apps', 'backoffice', \`.env.\${activeEnvMode}.local\`))
  const pick = (...keys) => {
    for (const source of [
      process.env,
      boModeLocalEnv,
      modeLocalEnv,
      boLocalEnv,
      localEnv,
      boModeEnv,
      modeEnv,
      boEnv,
      dotEnv,
    ]) {
      for (const k of keys) {
        const raw = source instanceof Map ? source.get(k) : source[k]
        const val = String(raw || '').trim()
        if (val) return val
      }
    }
    return ''
  }

  const backofficeUrl =
    readFlag('--backoffice-url') ||
    pick('NEXT_PUBLIC_BACKOFFICE_URL', 'BACKOFFICE_URL') ||
    DEFAULT_ORIGIN
  const ownerEmail =
    readFlag('--email').toLowerCase() ||
    pick('BACKOFFICE_OWNER_EMAIL', 'BACKOFFICE_SUPERADMIN_EMAILS', 'RESEND_INBOUND_FORWARD_TO')
      .split(',')[0]
      ?.trim()
      .toLowerCase() ||
    discoverGitEmail() ||
    'owner@acme.example'

  const tailnet = pick('BACKOFFICE_TAILSCALE_TAILNET', 'TAILSCALE_TAILNET') || '-'
  const oauthSecret = pick(
    'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET',
    'TAILSCALE_OAUTH_CLIENT_SECRET',
    'TAILSCALE_OAUTH_SECRET'
  )
  const explicitClientId = pick('BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID', 'TAILSCALE_OAUTH_CLIENT_ID')
  const derivedClientId = oauthSecret ? TAILSCALE_CLIENT_ID_RE.exec(oauthSecret)?.[1] || '' : ''
  if (explicitClientId && derivedClientId && explicitClientId !== derivedClientId) {
    throw new Error('Mismatched Tailscale OAuth client ID and client secret.')
  }
  const oauthClientId = explicitClientId || derivedClientId
  const apiKey = pick('BACKOFFICE_TAILSCALE_API_KEY', 'TAILSCALE_API_KEY')
  const vpnHeaderName = (pick('BACKOFFICE_VPN_HEADER_NAME') || 'x-backoffice-vpn-token').toLowerCase()
  const existingVpnSecret = pick('BACKOFFICE_VPN_HEADER_SECRET')
  const vpnHeaderSecret =
    existingVpnSecret.length >= 32 ? existingVpnSecret : randomBytes(32).toString('hex')
  const prodUpstashUrl = pick('UPSTASH_REDIS_REST_URL')
  const prodUpstashToken = pick('UPSTASH_REDIS_REST_TOKEN')
  const previewUpstashUrl = pick(
    'BACKOFFICE_PREVIEW_UPSTASH_REDIS_REST_URL',
    'PREVIEW_UPSTASH_REDIS_REST_URL'
  )
  if (prodUpstashUrl && previewUpstashUrl) {
    const normUpstash = (u) => {
      const parsed = new URL(u.trim())
      return \`\${parsed.origin.toLowerCase()}\${parsed.pathname.replace(/\\/+$/, '')}\`
    }
    if (normUpstash(prodUpstashUrl) === normUpstash(previewUpstashUrl)) {
      throw new Error(
        'Refusing shared Upstash Redis endpoint across Production and Preview: configure an isolated Preview Redis database before provisioning.'
      )
    }
  }
  if (!dryRun && bootstrapOwner && !useProductionMode && prodUpstashUrl && prodUpstashToken) {
    throw new Error(
      'UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are configured; pass --production (or --vercel) to bootstrap Upstash Redis, pass --no-bootstrap-owner, or unset them for local file-backed bootstrap.'
    )
  }

  let tailscaleStatus = null
  if (!dryRun && (oauthSecret || apiKey)) {
    tailscaleStatus = await verifyTailscale({
      tailnet,
      clientId: oauthClientId,
      clientSecret: oauthSecret,
      apiKey,
    })
  }

  let ownerBootstrapped = false
  let ownerEmailDelivered = false
  let expectedBootstrapHashDigest = ''
  if (!dryRun && bootstrapOwner && existsSync(BOOTSTRAP_SCRIPT)) {
    const bootArgs = [BOOTSTRAP_SCRIPT, '--email', ownerEmail, '--backoffice-url', backofficeUrl]
    if (useProductionMode) bootArgs.push('--production')
    if (resetOwner) bootArgs.push('--reset')
    const bootEnv = { ...process.env, BACKOFFICE_VPN_HEADER_SECRET: vpnHeaderSecret }
    if (useProductionMode) {
      if (prodUpstashUrl) bootEnv.UPSTASH_REDIS_REST_URL = prodUpstashUrl
      if (prodUpstashToken) bootEnv.UPSTASH_REDIS_REST_TOKEN = prodUpstashToken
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
      expectedBootstrapHashDigest = typeof parsed?.passwordHashDigest === 'string' ? parsed.passwordHashDigest.trim() : ''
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
  const allowCgnatAsn = disallowCgnatAsnFlag
    ? '0'
    : allowCgnatAsnFlag
      ? '1'
      : pick('BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN', 'EGGY_BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN')
  const strictExactIp = noStrictExactIpFlag
    ? '0'
    : strictExactIpFlag
      ? '1'
      : pick('BACKOFFICE_TAILSCALE_STRICT_EXACT_IP', 'EGGY_BACKOFFICE_TAILSCALE_STRICT_EXACT_IP')
  const ownerEnv = readEnvFile(OWNER_ENV_PATH)
  const ownerEnvEmail = (ownerEnv.get('BACKOFFICE_OWNER_EMAIL') || '').trim().toLowerCase()
  const ownerEnvMatchesEmail = !ownerEnvEmail || ownerEnvEmail === ownerEmail
  const rawOwnerEnvHash = ownerEnvMatchesEmail
    ? (ownerEnv.get('BACKOFFICE_OWNER_PASSWORD_HASH') || '').trim()
    : ''
  const ownerEnvHash = rawOwnerEnvHash.startsWith('scrypt$') ? rawOwnerEnvHash : ''
  if (
    ownerBootstrapped &&
    expectedBootstrapHashDigest &&
    (!ownerEnvHash ||
      createHash('sha256').update(ownerEnvHash).digest('hex').slice(0, 16) !== expectedBootstrapHashDigest)
  ) {
    throw new Error(
      'Backoffice owner setup file (.env.backoffice-owner.local) does not match the newly bootstrapped rotation; re-run provisioning.'
    )
  }
  const ownerEnvTotp = ownerEnvMatchesEmail
    ? (ownerEnv.get('BACKOFFICE_OWNER_TOTP_SECRET_HEX') || '').trim()
    : ''
  const rawPickedOwnerHash = pick('BACKOFFICE_OWNER_PASSWORD_HASH')
  if (!ownerBootstrapped && rawPickedOwnerHash && !rawPickedOwnerHash.startsWith('scrypt$')) {
    throw new Error('Invalid BACKOFFICE_OWNER_PASSWORD_HASH: expected an scrypt$ password verifier.')
  }
  const pickedOwnerHash = rawPickedOwnerHash.startsWith('scrypt$') ? rawPickedOwnerHash : ''
  const pickedOwnerTotp = pick('BACKOFFICE_OWNER_TOTP_SECRET_HEX')
  const resolvedOwnerHash = ownerBootstrapped
    ? ownerEnvHash || pickedOwnerHash
    : pickedOwnerHash || ownerEnvHash
  const resolvedOwnerTotp = ownerBootstrapped
    ? ownerEnvTotp || pickedOwnerTotp
    : pickedOwnerTotp || ownerEnvTotp
  const envToSync = {
    NEXT_PUBLIC_BACKOFFICE_URL: backofficeUrl,
    BACKOFFICE_OWNER_EMAIL: ownerEmail,
    BACKOFFICE_SUPERADMIN_EMAILS: ownerEmail,
    BACKOFFICE_REQUIRE_VPN: '1',
    BACKOFFICE_VPN_HEADER_NAME: vpnHeaderName,
    BACKOFFICE_VPN_HEADER_SECRET: vpnHeaderSecret,
    BACKOFFICE_TAILSCALE_TAILNET: tailnet,
    ...(strictExactIp ? { BACKOFFICE_TAILSCALE_STRICT_EXACT_IP: strictExactIp } : {}),
    ...(oauthClientId ? { BACKOFFICE_TAILSCALE_OAUTH_CLIENT_ID: oauthClientId } : {}),
    ...(oauthSecret ? { BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET: oauthSecret } : {}),
    ...(apiKey ? { BACKOFFICE_TAILSCALE_API_KEY: apiKey } : {}),
    ...(resolvedOwnerHash ? { BACKOFFICE_OWNER_PASSWORD_HASH: resolvedOwnerHash } : {}),
    ...(resolvedOwnerTotp ? { BACKOFFICE_OWNER_TOTP_SECRET_HEX: resolvedOwnerTotp } : {}),
    BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS: '1',
    ...(allowCgnatAsn ? { BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN: allowCgnatAsn } : {}),
  }

  if (!dryRun) {
    upsertEnvFile(ENV_PATH, envToSync)
  }

  const vercelAllowCgnat = disallowCgnatAsnFlag
    ? '0'
    : allowCgnatAsnFlag
      ? '1'
      : explicitProcessCgnat === '0' || explicitProcessCgnat === '1'
        ? explicitProcessCgnat
        : allowCgnatAsn === '0' || allowCgnatAsn === '1'
          ? allowCgnatAsn
          : ''
  const vercelStrictExactIp = noStrictExactIpFlag
    ? '0'
    : strictExactIpFlag
      ? '1'
      : explicitProcessStrict === '0' || explicitProcessStrict === '1'
        ? explicitProcessStrict
        : strictExactIp === '0' || strictExactIp === '1'
          ? strictExactIp
          : ''
  const vercelEnvToSync = {
    ...envToSync,
  }
  delete vercelEnvToSync.BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS
  delete vercelEnvToSync.BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN
  delete vercelEnvToSync.BACKOFFICE_TAILSCALE_STRICT_EXACT_IP
  if (vercelStrictExactIp) {
    vercelEnvToSync.BACKOFFICE_TAILSCALE_STRICT_EXACT_IP = vercelStrictExactIp
  }
  vercelEnvToSync.BACKOFFICE_TAILSCALE_ALLOW_PUBLIC_ENDPOINTS = '1'
  if (vercelAllowCgnat) {
    vercelEnvToSync.BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN = vercelAllowCgnat
  }

  const syncedVercelKeys = []
  const projectRef = readFlag('--project') || pick('VERCEL_BACKOFFICE_PROJECT_ID', 'VERCEL_PROJECT_ID') || DEFAULT_PROJECT
  const teamId = readFlag('--team') || pick('VERCEL_ORG_ID', 'VERCEL_TEAM_ID')
  if (willSyncVercel) {
    for (const [key, value] of Object.entries(vercelEnvToSync)) {
      if (!value) continue
      await upsertVercelSensitiveEnv({ token: vercelToken, projectRef, teamId, key, value })
      syncedVercelKeys.push(key)
    }
  }

  let liveProbe = null
  if (!dryRun && verifyLive && /^https?:\\/\\//i.test(backofficeUrl)) {
    const cleanBase = backofficeUrl.replace(/\\/+$/, '')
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
    backofficeUrl,
    ownerEmail,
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

export function isValidCidrSpec(cidr: string): boolean {
  const slashIdx = cidr.indexOf('/')
  const networkRaw = (slashIdx >= 0 ? cidr.slice(0, slashIdx) : cidr).trim()
  const prefixRaw = slashIdx >= 0 ? cidr.slice(slashIdx + 1).trim() : null
  if (parseIpv4ToBigInt(networkRaw) !== null) {
    if (prefixRaw === null) return true
    if (!/^\\d{1,2}$/.test(prefixRaw)) return false
    const prefix = Number(prefixRaw)
    return Number.isInteger(prefix) && prefix >= 0 && prefix <= 32
  }
  if (parseIpv6ToBigInt(networkRaw) !== null) {
    if (prefixRaw === null) return true
    if (!/^\\d{1,3}$/.test(prefixRaw)) return false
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

  const rawCustomCidrs = readEnvFallback(env, 'BACKOFFICE_VPN_ALLOWED_CIDRS', 'EGGY_BACKOFFICE_VPN_ALLOWED_CIDRS')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const customCidrs = rawCustomCidrs.filter(isValidCidrSpec)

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
    const hostHeader = (readHeaderValue(request.headers, 'host') ?? '').toLowerCase()
    hostIsLocal =
      hostHeader.startsWith('localhost') ||
      hostHeader.startsWith('127.0.0.1') ||
      hostHeader.startsWith('[::1]')
  }

  const checkLocalInterfaces =
    !env.NODE_TEST_CONTEXT ||
    env.BACKOFFICE_CHECK_LOCAL_VPN_INTERFACES === '1' ||
    env.EGGY_BACKOFFICE_CHECK_LOCAL_VPN_INTERFACES === '1'
  if (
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
  _headers: Headers | Record<string, string | string[] | undefined>,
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

function GoogleColorIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
      <path fill="#4285F4" d="M23.745 12.27c0-.74-.06-1.47-.19-2.18H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.06z" />
      <path fill="#34A853" d="M12 24c3.3 0 6.08-1.09 8.11-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.23 1.18-3.26 0-6.02-2.2-7-5.16H1.01v3.14C3.05 21.2 7.24 24 12 24z" />
      <path fill="#FBBC05" d="M5 14.01c-.25-.74-.39-1.54-.39-2.36s.14-1.62.39-2.36V6.15H1.01C.37 7.43 0 8.87 0 10.39s.37 2.96 1.01 4.24l3.99-3.14z" />
      <path fill="#EA4335" d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.09 15.3 0 12 0 7.24 0 3.05 2.8 1.01 6.85L5 9.99c.98-2.96 3.74-5.24 7-5.24z" />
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
          <GoogleColorIcon className="h-4 w-4" />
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

const INTERNAL_BO_TEMPLATE_HEADER_RE =
  /^\/\*\*\r?\n \* Copyright \(c\) \d{4} Eggy\r?\n \* @author Muhammad Rendra <https:\/\/github\.com\/mnrendra>\r?\n \* @license (?:MIT|PROPRIETARY)\r?\n \*\/\r?\n/

let cachedBackofficeTemplateManifest: Record<string, string> | null = null

function loadBackofficeTemplateManifest(): Record<string, string> {
  if (cachedBackofficeTemplateManifest) return cachedBackofficeTemplateManifest
  const getBuiltin = (
    globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }
  ).process?.getBuiltinModule
  if (typeof getBuiltin !== 'function') {
    throw new Error('Backoffice template manifest loader requires Node.js >= 24.')
  }
  const fsMod = getBuiltin('node:fs') as typeof import('node:fs')
  const pathMod = getBuiltin('node:path') as typeof import('node:path')
  const urlMod = getBuiltin('node:url') as typeof import('node:url')
  const hereDir = pathMod.dirname(urlMod.fileURLToPath(import.meta.url))
  const packedJsonPath = pathMod.join(hereDir, 'backoffice-templates.json')
  if (fsMod.existsSync(packedJsonPath)) {
    cachedBackofficeTemplateManifest = JSON.parse(
      fsMod.readFileSync(packedJsonPath, 'utf8')
    ) as Record<string, string>
    return cachedBackofficeTemplateManifest
  }

  const templateExts = new Set(['.ts', '.tsx', '.mjs'])
  const excludedNames = new Set(['ambient.d.ts', 'tsconfig.json'])
  const walkDir = (
    dir: string,
    prefix = '',
    acc: Record<string, string> = {}
  ): Record<string, string> => {
    const entries = fsMod.readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    )
    for (const ent of entries) {
      const rel = prefix ? `${prefix}/${ent.name}` : ent.name
      const full = pathMod.join(dir, ent.name)
      if (ent.isDirectory()) {
        walkDir(full, rel, acc)
      } else if (ent.isFile() && !excludedNames.has(ent.name) && !ent.name.endsWith('.d.ts')) {
        const ext = pathMod.extname(ent.name).toLowerCase()
        if (templateExts.has(ext)) {
          acc[`apps/backoffice/${rel}`] = fsMod
            .readFileSync(full, 'utf8')
            .replace(INTERNAL_BO_TEMPLATE_HEADER_RE, '')
        }
      }
    }
    return acc
  }

  for (const candidateDir of [
    pathMod.join(hereDir, 'templates', 'backoffice'),
    pathMod.resolve(hereDir, '..', '..', 'templates', 'backoffice'),
    pathMod.resolve(hereDir, '..', '..', '..', 'templates', 'backoffice'),
    pathMod.resolve(hereDir, '..', '..', '..', 'src', 'blueprints', 'templates', 'backoffice'),
  ]) {
    if (fsMod.existsSync(candidateDir)) {
      cachedBackofficeTemplateManifest = walkDir(candidateDir)
      return cachedBackofficeTemplateManifest
    }
  }
  throw new Error(
    'Missing Backoffice template manifest (backoffice-templates.json or templates/backoffice).'
  )
}

interface BackofficeTemplateTokens {
  brandName: string
  backofficeTitle: string
  brandInitial: string
  defaultTheme: 'dark' | 'light'
  iconPkgName: string
  iconImport: string
  prodOrigin: string
  backofficeOrigin: string
  htmlClass: string
}

function renderBackofficeTemplateFile(
  manifest: Record<string, string>,
  key: string,
  tokens: BackofficeTemplateTokens
): string {
  const raw = manifest[key]
  if (typeof raw !== 'string') {
    throw new Error(`Missing Backoffice template entry '${key}' in manifest.`)
  }
  let rendered = raw
    .replaceAll('"__EGGY_BO_ICON_PKG__"', JSON.stringify(tokens.iconPkgName))
    .replaceAll("'__EGGY_BO_ICON_PKG__'", JSON.stringify(tokens.iconPkgName))
    .replaceAll('"__EGGY_BO_BRAND_NAME__"', JSON.stringify(tokens.brandName))
    .replaceAll("'__EGGY_BO_BRAND_NAME__'", JSON.stringify(tokens.brandName))
    .replaceAll('"__EGGY_BO_SITE_NAME__"', JSON.stringify(tokens.backofficeTitle))
    .replaceAll("'__EGGY_BO_SITE_NAME__'", JSON.stringify(tokens.backofficeTitle))
    .replaceAll('"__EGGY_BO_ORIGIN__"', JSON.stringify(tokens.backofficeOrigin))
    .replaceAll("'__EGGY_BO_ORIGIN__'", JSON.stringify(tokens.backofficeOrigin))
    .replaceAll('"__EGGY_BO_PROD_ORIGIN__"', JSON.stringify(tokens.prodOrigin))
    .replaceAll("'__EGGY_BO_PROD_ORIGIN__'", JSON.stringify(tokens.prodOrigin))
    .replaceAll(
      '"__EGGY_BO_LAYOUT_DESC__"',
      JSON.stringify(`VPN-restricted operations console for ${tokens.brandName}.`)
    )
    .replaceAll(
      "'__EGGY_BO_LAYOUT_DESC__'",
      JSON.stringify(`VPN-restricted operations console for ${tokens.brandName}.`)
    )
    .replaceAll("'dark' /* __EGGY_BO_DEFAULT_THEME__ */", JSON.stringify(tokens.defaultTheme))
    .replaceAll('"dark" /* __EGGY_BO_DEFAULT_THEME__ */', JSON.stringify(tokens.defaultTheme))
    .replaceAll('__EGGY_BO_BRAND_INITIAL__', tokens.brandInitial)
    .replaceAll('__EGGY_BO_HTML_CLASS__', tokens.htmlClass)
  if (tokens.iconImport !== 'lucide-react') {
    rendered = rendered
      .replaceAll("from 'lucide-react'", `from '${tokens.iconImport}'`)
      .replaceAll('from "lucide-react"', `from '${tokens.iconImport}'`)
  }
  return rendered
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

  const templateManifest = loadBackofficeTemplateManifest()
  const templateTokens: BackofficeTemplateTokens = {
    brandName,
    backofficeTitle,
    brandInitial,
    defaultTheme,
    iconPkgName,
    iconImport,
    prodOrigin,
    backofficeOrigin,
    htmlClass,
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
    ['apps/backoffice/next.config.ts', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/next.config.ts', templateTokens)],
    ['apps/backoffice/lib/vpn-access.ts', buildBackofficeVpnModuleTs()],
    ['apps/backoffice/lib/owner-onboarding-handoff.ts', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/lib/owner-onboarding-handoff.ts', templateTokens)],
    ['apps/backoffice/lib/site-config.ts', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/lib/site-config.ts', templateTokens)],
    ['apps/backoffice/lib/backoffice-types.ts', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/lib/backoffice-types.ts', templateTokens)],
    ['apps/backoffice/lib/backoffice-session-server.ts', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/lib/backoffice-session-server.ts', templateTokens)],
    ['apps/backoffice/proxy.ts', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/proxy.ts', templateTokens)],
    [
      'apps/backoffice/components/feedback-action-dialog.tsx',
      `"use client"

import * as React from 'react'
import { Alert, AlertDescription, AlertTitle } from '@workspace/ui/components/alert'
import { Button } from '@workspace/ui/components/button'
import { Dialog, DialogContent } from '@workspace/ui/components/dialog'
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

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[min(90svh,calc(100vh-2rem))] overflow-y-auto overflow-x-hidden sm:max-w-md">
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
        </DialogContent>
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
import { Dialog, DialogContent } from '@workspace/ui/components/dialog'
import { Label } from '@workspace/ui/components/label'
import { Switch } from '@workspace/ui/components/switch'
import { cn } from '@workspace/ui/lib/utils'
import { FeedbackActionLink } from '@/components/feedback-action-dialog'
import {
  APP_VERSION,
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

export function SiteLegalFooter({
  variant = 'standalone',
  defaultEmail = '',
  surface,
  className,
}: SiteLegalFooterProps) {
  const year = new Date().getFullYear()
  const isDashboard = variant === 'dashboard'
  const resolvedSurface =
    surface ?? (isDashboard ? 'backoffice-console' : 'backoffice-footer')
  const [cookieOpen, setCookieOpen] = React.useState(false)
  const [preferencesEnabled, setPreferencesEnabled] = React.useState(false)
  const [gpcHonored, setGpcHonored] = React.useState(false)

  React.useEffect(() => {
    if (typeof navigator !== 'undefined' && (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true) {
      setGpcHonored(true)
      setPreferencesEnabled(false)
    }
  }, [])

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
    const allowedPreferences = gpcHonored ? false : preferences
    if (typeof document !== 'undefined') {
      const val = \`v1.p\${allowedPreferences ? '1' : '0'}.a0.\${Math.floor(Date.now() / 1000)}\`
      const secure =
        typeof window !== 'undefined' && window.location.protocol === 'https:'
          ? '; Secure'
          : ''
      document.cookie = \`eggy_cookie_consent=\${val}; Path=/; Max-Age=31536000; SameSite=Lax\${secure}\`
    }
    setPreferencesEnabled(allowedPreferences)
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
        <nav aria-label="Legal" className="flex flex-wrap items-center gap-3">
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
      <Dialog open={cookieOpen} onOpenChange={setCookieOpen} modal={false} showOverlay={false}>
        <DialogContent
          className="fixed top-auto right-4 bottom-4 left-auto z-40 w-full max-w-sm translate-x-0 translate-y-0 rounded-2xl border border-border bg-popover p-4 text-xs text-popover-foreground shadow-lg sm:right-6 sm:bottom-6"
        >
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">Cookie Confirmation</span>
              <Badge variant="secondary">{gpcHonored ? 'Sec-GPC Honored' : 'Privacy First'}</Badge>
            </div>
            <p className="text-muted-foreground">
              Strictly necessary session cookies stay active for security. Optional UI preferences default to off.
            </p>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-2">
              <Label htmlFor="cookie-ui-preferences" className="text-xs text-foreground">
                Optional UI preferences
              </Label>
              <Switch
                id="cookie-ui-preferences"
                checked={gpcHonored ? false : preferencesEnabled}
                disabled={gpcHonored}
                onCheckedChange={(checked: boolean) => setPreferencesEnabled(checked)}
              />
            </div>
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
                onClick={() => saveCookieChoice(preferencesEnabled)}
              >
                Save Preferences
              </Button>
            </div>
          </div>
        </DialogContent>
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
import { Bell, CheckCheck, PanelRightClose } from '${iconImport}'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import {
  Sidebar,
  SidebarContent,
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
      aria-label="Notifications"
      className="relative md:hidden"
      onClick={() => toggleSidebar()}
    >
      <Bell className="h-4 w-4 text-primary" />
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
  const notifications = ctx?.notifications ?? []
  const unread = ctx?.unreadCount ?? 0

  return (
    <Sidebar side="right" variant="inset" collapsible="icon">
      <SidebarHeader className="flex flex-row items-center justify-between gap-2 border-b border-sidebar-border p-2">
        <Button
          type="button"
          variant={open ? 'secondary' : 'ghost'}
          size={open ? 'sm' : 'icon'}
          aria-label="Notifications"
          className="relative"
          onClick={() => setOpen(true)}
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
        {!open ? null : (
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
        )}
      </SidebarContent>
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
  const [notifications, setNotifications] = React.useState(initialNotifications)
  const unreadCount = notifications.filter((n) => !n.read).length

  const value = React.useMemo<RightRailContextValue>(
    () => ({
      unreadCount,
      notifications,
      markAllRead: () => setNotifications((prev) => prev.map((n) => ({ ...n, read: true }))),
    }),
    [unreadCount, notifications]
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
    <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
      <path fill="#4285F4" d="M23.745 12.27c0-.74-.06-1.47-.19-2.18H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.06z" />
      <path fill="#34A853" d="M12 24c3.3 0 6.08-1.09 8.11-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.23 1.18-3.26 0-6.02-2.2-7-5.16H1.01v3.14C3.05 21.2 7.24 24 12 24z" />
      <path fill="#FBBC05" d="M5 14.01c-.25-.74-.39-1.54-.39-2.36s.14-1.62.39-2.36V6.15H1.01C.37 7.43 0 8.87 0 10.39s.37 2.96 1.01 4.24l3.99-3.14z" />
      <path fill="#EA4335" d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.09 15.3 0 12 0 7.24 0 3.05 2.8 1.01 6.85L5 9.99c.98-2.96 3.74-5.24 7-5.24z" />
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
          ...(assertion.userHandle ? { userHandle: toBase64Url(assertion.userHandle) } : {}),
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
  const [phoneNumber, setPhoneNumber] = React.useState(viewer.user?.phoneE164 ?? '')
  const [telegramChatId, setTelegramChatId] = React.useState(viewer.user?.telegramChatId ?? '')
  const [verifiedChannels, setVerifiedChannels] = React.useState<PhoneOtpChannel[]>(
    viewer.user?.verifiedPhoneChannels ?? []
  )
  const [currentPassword, setCurrentPassword] = React.useState('')
  const [newPassword, setNewPassword] = React.useState('')
  const [pendingPhoneChannel, setPendingPhoneChannel] = React.useState<PhoneOtpChannel | null>(null)
  const [phoneOtpCode, setPhoneOtpCode] = React.useState('')
  const [totpCode, setTotpCode] = React.useState('')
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
          <CardContent className="@container grid min-w-0 grid-cols-1 gap-3">
            <div className="grid min-w-0 grid-cols-1 gap-3 @xl:grid-cols-2">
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
                <Label htmlFor="staff-telegram-chat-id" className="min-h-5">
                  Telegram Chat ID (Optional Bot OTP)
                </Label>
                <Input
                  id="staff-telegram-chat-id"
                  inputMode="numeric"
                  placeholder="123456789"
                  value={telegramChatId}
                  onChange={(e) => setTelegramChatId(e.target.value)}
                />
              </div>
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
                      if (active) {
                        const res = await fetch('/api/auth/unenroll-phone-channel', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ channel: ch }),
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
                        if (ch === 'telegram') setTelegramChatId('')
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
                          ...(ch === 'telegram' && telegramChatId.trim()
                            ? { telegramChatId: telegramChatId.trim() }
                            : {}),
                        }),
                      })
                      const data = (await res.json().catch(() => ({}))) as {
                        ok?: boolean
                        phoneE164?: string
                        telegramChatId?: string | null
                        devCode?: string
                        error?: string
                      }
                      if (!res.ok || !data.ok) {
                        setNotice(data.error || \`Unable to dispatch \${chLabel} verification code.\`)
                        return
                      }
                      if (data.phoneE164) setPhoneNumber(data.phoneE164)
                      if (ch === 'telegram' && typeof data.telegramChatId === 'string') {
                        setTelegramChatId(data.telegramChatId)
                      }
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
                {totpEnabled
                  ? 'Authenticator secret is active and hidden for security.'
                  : viewer.user?.totpOtpAuthUri}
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
                    setTotpEnabled(false)
                    setTotpCode('')
                    setRecoveryCodes([])
                    setHasSavedRecoveryCodes(false)
                    setNotice('Disabled Backoffice 2FA TOTP.')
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
                  body: JSON.stringify({ code: totpCode.trim() }),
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
                setTotpCode('')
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
                        { type: 'public-key', alg: -8 },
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
                  if (!created || !att?.attestationObject) {
                    setNotice('Passkey registration was cancelled or unsupported by this browser.')
                    return
                  }
                  const saveRes = await fetch('/api/auth/passkey-register', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      credentialId: created.id,
                      attestationObject: toB64Url(att.attestationObject),
                      clientDataJSON: toB64Url(att.clientDataJSON),
                      label: \`Backoffice Passkey #\${passkeys.length + 1}\`,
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

  const viewer = await getServerBackofficeViewer()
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
  BACKOFFICE_MFA_COOKIE,
  BACKOFFICE_OAUTH_PKCE_COOKIE,
  BACKOFFICE_PASSKEY_CHALLENGE_COOKIE,
  BACKOFFICE_PHONE_ENROLL_COOKIE,
  BACKOFFICE_SESSION_COOKIE,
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
  revokeStaffSessionId,
  resolveWebAuthnPublicUrl,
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

export const runtime = 'nodejs'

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
  return NextResponse.redirect(
    new URL('/login?error=google_oauth_not_configured', reqUrl.origin),
    302
  )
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
    let rpId: string
    try {
      rpId = resolveWebAuthnPublicUrl(request.url).rpId
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'Invalid WebAuthn origin.' },
        { status: 400 }
      )
    }
    const jar = await cookies()
    const pendingMfa = resolvePendingMfaChallenge(jar.get(BACKOFFICE_MFA_COOKIE)?.value)
    const allowCredentials = pendingMfa ? listPasskeyAllowCredentials(pendingMfa.staffId) : []
    const carrier = NextResponse.json({ ok: true })
    const challenge = issueBackofficePasskeyChallengeCookie(carrier, 'auth', pendingMfa?.staffId || '')
    const out = NextResponse.json({
      ok: true,
      challenge,
      rpId,
      allowCredentials,
    })
    const setCookie = carrier.headers.get('set-cookie')
    if (setCookie) out.headers.set('set-cookie', setCookie)
    return out
  }

  if (action === 'passkey-register-options') {
    const viewer = await getServerBackofficeViewer()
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
    let rpId: string
    try {
      rpId = resolveWebAuthnPublicUrl(request.url).rpId
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'Invalid WebAuthn origin.' },
        { status: 400 }
      )
    }
    const carrier = NextResponse.json({ ok: true })
    const challenge = issueBackofficePasskeyChallengeCookie(carrier, 'register', viewer.user.id)
    const out = NextResponse.json({
      ok: true,
      challenge,
      rpId,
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
    const viewer = await getServerBackofficeViewer()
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
    let webauthnUrl: { origin: string; rpId: string }
    try {
      webauthnUrl = resolveWebAuthnPublicUrl(request.url)
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'Invalid WebAuthn origin.' },
        { status: 400 }
      )
    }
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
        attestationObject: String(body.attestationObject ?? ''),
        clientDataJSON: String(body.clientDataJSON ?? ''),
        expectedChallenge: chal.challenge,
        expectedOrigin: webauthnUrl.origin,
        expectedRpId: webauthnUrl.rpId,
        label: typeof body.label === 'string' ? body.label : undefined,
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
    let webauthnUrl: { origin: string; rpId: string }
    try {
      webauthnUrl = resolveWebAuthnPublicUrl(request.url)
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'Invalid WebAuthn origin.' },
        { status: 400 }
      )
    }
    const identifier = typeof body.identifier === 'string' ? body.identifier.trim() : undefined
    const hasAssertion =
      typeof body.credentialId === 'string' &&
      typeof body.authenticatorData === 'string' &&
      typeof body.clientDataJSON === 'string' &&
      typeof body.signature === 'string'

    if (!hasAssertion) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'A verified WebAuthn Passkey assertion is required. Use your registered Passkey prompt, or sign in with Google / Password + 2FA.',
        },
        { status: 401 }
      )
    }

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
    const preIdentifiedStaffId = chal.staffId || pendingMfa?.staffId || ''
    const effectiveIdentifier = preIdentifiedStaffId || identifier
    let verifiedStaff: Awaited<ReturnType<typeof verifyStaffPasskeyAssertion>>
    try {
      verifiedStaff = await verifyStaffPasskeyAssertion({
        identifier: effectiveIdentifier,
        credentialId: String(body.credentialId),
        authenticatorData: String(body.authenticatorData),
        clientDataJSON: String(body.clientDataJSON),
        signature: String(body.signature),
        userHandle: body.userHandle === undefined ? undefined : (body.userHandle as string | null),
        requireUserHandle: !preIdentifiedStaffId,
        expectedChallenge: chal.challenge,
        expectedOrigin: webauthnUrl.origin,
        expectedRpId: webauthnUrl.rpId,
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
    const sid = createStaffSessionId(verifiedStaff.id)
    const res = NextResponse.json({ ok: true })
    clearBackofficePasskeyChallengeCookie(res)
    clearBackofficeMfaChallengeCookie(res)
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
    if (staff.totpEnabled) {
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
      ...(delivery.devPreview && process.env.NODE_ENV !== 'production' ? { devCode: code } : {}),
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
    const sid = verification.sessionId ?? createStaffSessionId(verification.staffId)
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
    const reqUrl = new URL(request.url)
    const resetUrl = new URL(\`/reset?token=\${encodeURIComponent(resetToken)}\`, reqUrl.origin).toString()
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
      ...(process.env.NODE_ENV !== 'production' && !deliveredLive ? { devResetToken: resetToken } : {}),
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
    const viewer = await getServerBackofficeViewer()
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
    try {
      await updateStaffPassword(newPassword, targetStaff, {
        expectedPasswordHash: targetStaff.passwordHash,
        expectedRole: targetStaff.role,
        authorizingSid: authSession.sid,
        authorizingIssuedAtMs: authSession.issuedAtMs,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to persist password update.'
      if (msg.includes('ERR_AUTH_STALE')) {
        return NextResponse.json(
          { ok: false, error: 'Authorizing Backoffice session is no longer valid. Sign in again.' },
          { status: 401 }
        )
      }
      return NextResponse.json(
        { ok: false, error: msg },
        { status: msg.includes('not found') ? 404 : 503 }
      )
    }
    const res = NextResponse.json({ ok: true, mustChangePassword: false })
    const nextSid = createStaffSessionId(targetStaff.id)
    setBackofficeSessionCookie(res, nextSid)
    return res
  }

  if (action === 'enable-totp') {
    const viewer = await getServerBackofficeViewer()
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
      })
      if (!recoveryCodes) {
        return NextResponse.json(
          { ok: false, error: 'Invalid 6-digit authenticator code.' },
          { status: 400 }
        )
      }
      const nextSid = createStaffSessionId(viewer.user.id)
      const res = NextResponse.json({ ok: true, totpEnabled: true, recoveryCodes })
      setBackofficeSessionCookie(res, nextSid)
      return res
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to enable 2FA.'
      if (msg.includes('ERR_AUTH_STALE')) {
        return NextResponse.json(
          { ok: false, error: 'Authorizing Backoffice session is no longer valid. Sign in again.' },
          { status: 401 }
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
      return NextResponse.json({ ok: false, error: msg }, { status: 503 })
    }
  }

  if (action === 'disable-totp') {
    const viewer = await getServerBackofficeViewer()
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
      })
      if (!ok) {
        return NextResponse.json(
          { ok: false, error: 'Invalid 6-digit authenticator code.' },
          { status: 400 }
        )
      }
      const nextSid = createStaffSessionId(viewer.user.id)
      const res = NextResponse.json({ ok: true, totpEnabled: false })
      setBackofficeSessionCookie(res, nextSid)
      return res
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to disable 2FA.'
      if (msg.includes('ERR_AUTH_STALE')) {
        return NextResponse.json(
          { ok: false, error: 'Authorizing Backoffice session is no longer valid. Sign in again.' },
          { status: 401 }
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
      return NextResponse.json({ ok: false, error: msg }, { status: 503 })
    }
  }

  if (action === 'enroll-phone-send') {
    const viewer = await getServerBackofficeViewer()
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
    const rawTelegramChatId =
      typeof body.telegramChatId === 'string' ? body.telegramChatId.trim() : null
    try {
      const sent = await sendBackofficePhoneEnrollmentOtp(
        targetStaff,
        rawPhone,
        channel,
        rawTelegramChatId
      )
      if (!sent.ok) {
        return NextResponse.json({ ok: false, error: sent.error }, { status: sent.status })
      }
      const res = NextResponse.json({
        ok: true,
        phoneE164: sent.phoneE164,
        telegramChatId: sent.telegramChatId,
        channel,
        ...(sent.devPreview && process.env.NODE_ENV !== 'production' ? { devCode: sent.code } : {}),
      })
      setBackofficePhoneEnrollCookie(
        res,
        targetStaff,
        sent.phoneE164,
        channel,
        sent.code,
        sent.telegramChatId
      )
      return res
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'Unable to send verification OTP.' },
        { status: 503 }
      )
    }
  }

  if (action === 'enroll-phone-verify') {
    const viewer = await getServerBackofficeViewer()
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
    const viewer = await getServerBackofficeViewer()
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
      const updated = await removeBackofficePhoneChannel(channel, targetStaff, {
        expectedPasswordHash: targetStaff.passwordHash,
        expectedRole: targetStaff.role,
        authorizingSid: authSession.sid,
        authorizingIssuedAtMs: authSession.issuedAtMs,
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
    return redirectError('google_oauth_not_configured')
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

  if (staff.totpEnabled) {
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
  const viewer = await getServerBackofficeViewer()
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
  const viewer = await getServerBackofficeViewer()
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
      if (viewer.role !== 'superadmin' && viewer.role !== 'admin') {
        return NextResponse.json(
          { ok: false, error: 'Admin or superadmin role required to send outbound emails.' },
          { status: 403 }
        )
      }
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
  for (const label of ['Terms of Service', 'Privacy Policy', 'Cookie']) {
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
