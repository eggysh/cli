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
  const literalPairs: ReadonlyArray<readonly [string, string]> = [
    ['"__EGGY_BO_ICON_PKG__"', JSON.stringify(tokens.iconPkgName)],
    ["'__EGGY_BO_ICON_PKG__'", JSON.stringify(tokens.iconPkgName)],
    ['"__EGGY_BO_BRAND_NAME__"', JSON.stringify(tokens.brandName)],
    ["'__EGGY_BO_BRAND_NAME__'", JSON.stringify(tokens.brandName)],
    ['"__EGGY_BO_SITE_NAME__"', JSON.stringify(tokens.backofficeTitle)],
    ["'__EGGY_BO_SITE_NAME__'", JSON.stringify(tokens.backofficeTitle)],
    ['"__EGGY_BO_ORIGIN__"', JSON.stringify(tokens.backofficeOrigin)],
    ["'__EGGY_BO_ORIGIN__'", JSON.stringify(tokens.backofficeOrigin)],
    ['"__EGGY_BO_PROD_ORIGIN__"', JSON.stringify(tokens.prodOrigin)],
    ["'__EGGY_BO_PROD_ORIGIN__'", JSON.stringify(tokens.prodOrigin)],
    [
      '"__EGGY_BO_LAYOUT_DESC__"',
      JSON.stringify(`VPN-restricted operations console for ${tokens.brandName}.`),
    ],
    [
      "'__EGGY_BO_LAYOUT_DESC__'",
      JSON.stringify(`VPN-restricted operations console for ${tokens.brandName}.`),
    ],
    ["'dark' /* __EGGY_BO_DEFAULT_THEME__ */", JSON.stringify(tokens.defaultTheme)],
    ['"dark" /* __EGGY_BO_DEFAULT_THEME__ */', JSON.stringify(tokens.defaultTheme)],
    ['__EGGY_BO_BRAND_INITIAL__', tokens.brandInitial],
    ['__EGGY_BO_HTML_CLASS__', tokens.htmlClass],
  ]
  let rendered = raw
  for (const [needle, value] of literalPairs) {
    rendered = rendered.replaceAll(needle, () => value)
  }
  if (tokens.iconImport !== 'lucide-react') {
    const customFrom = `from '${tokens.iconImport}'`
    rendered = rendered
      .replaceAll("from 'lucide-react'", () => customFrom)
      .replaceAll('from "lucide-react"', () => customFrom)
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
    ['apps/backoffice/components/feedback-action-dialog.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/feedback-action-dialog.tsx', templateTokens)],
    ['apps/backoffice/components/site-legal-footer.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/site-legal-footer.tsx', templateTokens)],
    ['apps/backoffice/components/backoffice-standalone-header.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/backoffice-standalone-header.tsx', templateTokens)],
    ['apps/backoffice/components/backoffice-right-sidebar.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/backoffice-right-sidebar.tsx', templateTokens)],
    ['apps/backoffice/components/backoffice-vpn-required-card.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/backoffice-vpn-required-card.tsx', templateTokens)],
    ['apps/backoffice/components/backoffice-login-shell.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/backoffice-login-shell.tsx', templateTokens)],
    ['apps/backoffice/components/backoffice-forgot-reset-shell.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/backoffice-forgot-reset-shell.tsx', templateTokens)],
    ['apps/backoffice/components/views/overview-tab.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/views/overview-tab.tsx', templateTokens)],
    ['apps/backoffice/components/views/users-tab.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/views/users-tab.tsx', templateTokens)],
    ['apps/backoffice/components/views/workspaces-tab.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/views/workspaces-tab.tsx', templateTokens)],
    ['apps/backoffice/components/views/tickets-tab.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/views/tickets-tab.tsx', templateTokens)],
    ['apps/backoffice/components/views/incidents-tab.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/views/incidents-tab.tsx', templateTokens)],
    ['apps/backoffice/components/views/broadcasts-tab.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/views/broadcasts-tab.tsx', templateTokens)],
    ['apps/backoffice/components/views/audit-tab.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/views/audit-tab.tsx', templateTokens)],
    ['apps/backoffice/components/views/security-tab.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/views/security-tab.tsx', templateTokens)],
    ['apps/backoffice/components/views/staff-tab.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/views/staff-tab.tsx', templateTokens)],
    ['apps/backoffice/components/views/emails-tab.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/views/emails-tab.tsx', templateTokens)],
    ['apps/backoffice/components/views/alerts-tab.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/views/alerts-tab.tsx', templateTokens)],
    ['apps/backoffice/components/views/cookies-tab.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/views/cookies-tab.tsx', templateTokens)],
    ['apps/backoffice/components/backoffice-console-shell.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/components/backoffice-console-shell.tsx', templateTokens)],
    ['apps/backoffice/app/layout.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/layout.tsx', templateTokens)],
    ['apps/backoffice/app/page.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/page.tsx', templateTokens)],
    ['apps/backoffice/app/loading.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/loading.tsx', templateTokens)],
    ['apps/backoffice/app/login/page.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/login/page.tsx', templateTokens)],
    ['apps/backoffice/app/forgot/page.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/forgot/page.tsx', templateTokens)],
    ['apps/backoffice/app/reset/page.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/reset/page.tsx', templateTokens)],
    ['apps/backoffice/app/vpn-required/page.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/vpn-required/page.tsx', templateTokens)],
    ['apps/backoffice/app/terms/page.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/terms/page.tsx', templateTokens)],
    ['apps/backoffice/app/privacy/page.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/privacy/page.tsx', templateTokens)],
    ['apps/backoffice/app/not-found.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/not-found.tsx', templateTokens)],
    ['apps/backoffice/app/error.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/error.tsx', templateTokens)],
    ['apps/backoffice/app/global-error.tsx', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/global-error.tsx', templateTokens)],
    ['apps/backoffice/app/robots.ts', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/robots.ts', templateTokens)],
    ['apps/backoffice/app/sitemap.ts', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/sitemap.ts', templateTokens)],
    ['apps/backoffice/app/manifest.ts', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/manifest.ts', templateTokens)],
    ['apps/backoffice/app/api/health/route.ts', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/api/health/route.ts', templateTokens)],
    ['apps/backoffice/app/health/route.ts', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/health/route.ts', templateTokens)],
    ['apps/backoffice/app/api/auth/[action]/route.ts', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/api/auth/[action]/route.ts', templateTokens)],
    ['apps/backoffice/app/api/auth/callback/google/route.ts', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/api/auth/callback/google/route.ts', templateTokens)],
    ['apps/backoffice/app/api/backoffice/[slice]/route.ts', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/api/backoffice/[slice]/route.ts', templateTokens)],
    ['apps/backoffice/app/api/feedback/route.ts', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/app/api/feedback/route.ts', templateTokens)],
    ['apps/backoffice/test/backoffice.test.mjs', renderBackofficeTemplateFile(templateManifest, 'apps/backoffice/test/backoffice.test.mjs', templateTokens)],
  ]
}
