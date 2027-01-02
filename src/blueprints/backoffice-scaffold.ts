/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import type { ShadcnUiConfiguration } from '../shadcn-preset.js'
import { classifyEnvVariable } from './secret-env-policy.js'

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

export function isBackofficeSensitiveEnvKey(key: string): boolean {
  const clean = String(key ?? '').trim()
  if (!clean) return false
  return classifyEnvVariable(clean, {
    explicitPlainKeys: BACKOFFICE_PLAIN_ENV_KEYS,
  }).isSecret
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
  const manifest = loadBackofficeTemplateManifest()
  const raw = manifest['apps/backoffice/scripts/bootstrap-backoffice-owner.mjs']
  if (typeof raw !== 'string') {
    throw new Error('Missing Backoffice template entry apps/backoffice/scripts/bootstrap-backoffice-owner.mjs.')
  }
  return raw
    .replaceAll("'__EGGY_BO_SITE_NAME__'", () => JSON.stringify(totpIssuer))
    .replaceAll('"__EGGY_BO_SITE_NAME__"', () => JSON.stringify(totpIssuer))
    .replaceAll("'__EGGY_BO_ORIGIN__'", () => JSON.stringify(backofficeOrigin))
    .replaceAll('"__EGGY_BO_ORIGIN__"', () => JSON.stringify(backofficeOrigin))
}

export function buildBackofficeProvisionScriptMjs(params: {
  brandName: string
  repoName: string
  backofficeOrigin?: string
}): string {
  const brandName = params.brandName.trim() || 'Starter App'
  const repoName = params.repoName.trim() || 'starter-app'
  const defaultOrigin = params.backofficeOrigin?.trim() || 'http://localhost:3005'
  const defaultProject = `${repoName}-backoffice`
  const manifest = loadBackofficeTemplateManifest()
  const raw = manifest['apps/backoffice/scripts/provision-backoffice.mjs']
  if (typeof raw !== 'string') {
    throw new Error('Missing Backoffice template entry apps/backoffice/scripts/provision-backoffice.mjs.')
  }
  return raw
    .replaceAll("'__EGGY_BO_ORIGIN__'", () => JSON.stringify(defaultOrigin))
    .replaceAll('"__EGGY_BO_ORIGIN__"', () => JSON.stringify(defaultOrigin))
    .replaceAll("'__EGGY_BO_DEFAULT_PROJECT__'", () => JSON.stringify(defaultProject))
    .replaceAll('"__EGGY_BO_DEFAULT_PROJECT__"', () => JSON.stringify(defaultProject))
    .replaceAll("'__EGGY_BO_BRAND_NAME__'", () => JSON.stringify(brandName))
    .replaceAll('"__EGGY_BO_BRAND_NAME__"', () => JSON.stringify(brandName))
}

export function buildBackofficeVpnModuleTs(): string {
  const manifest = loadBackofficeTemplateManifest()
  const raw = manifest['apps/backoffice/lib/vpn-access.ts']
  if (typeof raw !== 'string') {
    throw new Error('Missing Backoffice template entry apps/backoffice/lib/vpn-access.ts.')
  }
  return raw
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
    - **Tier 2 (Opt-In CGNAT, Dual-SIM & IPv6 DNS64/NAT64 Continuity):** Privacy-preserving anonymized \`/24\` IPv4 and \`/48\` IPv6 BGP ASN prefix continuity (never transmitting host IP octets or \`/64\`/\`/128\` interface IDs over DNS), enabled via explicit opt-in \`BACKOFFICE_TAILSCALE_ALLOW_CGNAT_ASN=1\` (or \`pnpm backoffice:provision --allow-cgnat-asn\`) ahead of mandatory Passkey/2FA + Staff RBAC for mobile/fiber CGNAT and IPv6 NAT64 gateways (and hard-disabled whenever \`BACKOFFICE_TAILSCALE_STRICT_EXACT_IP=1\`).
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
  - Default-collapsed (\`defaultOpen={false}\`) **Right Activity Sidebar** renders **Notifications** (and an optional custom slot when configured), paired with \`<MobileRightActivityTrigger />\` in the header.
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
  /^(#!(?:[^\r\n]*)\r?\n)?\/\*\*\r?\n \* Copyright \(c\) \d{4} Eggy\r?\n \* @author Muhammad Rendra <https:\/\/github\.com\/mnrendra>\r?\n \* @license (?:MIT|PROPRIETARY)\r?\n \*\/\r?\n/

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
            .replace(INTERNAL_BO_TEMPLATE_HEADER_RE, '$1')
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
    if (fsMod.existsSync(pathMod.join(candidateDir, 'next.config.ts'))) {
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

const NON_LUCIDE_SYMBOL_ICON_PACKAGES = new Set([
  '@tabler/icons-react',
  '@phosphor-icons/react',
  '@hugeicons/react',
  '@hugeicons/core-free-icons',
  '@radix-ui/react-icons',
])

export function buildRunnableBackofficeAppFiles(
  params: BackofficeScaffoldParams
): Array<[string, string]> {
  const brandName = params.brandName.trim() || 'Starter App'
  const backofficeTitle = `${brandName} Backoffice`
  const brandInitial = brandName.charAt(0).toUpperCase() || 'A'
  const defaultTheme = params.defaultTheme ?? 'dark'
  const requestedIconPkgName = params.iconPackageName ?? 'lucide-react'
  const iconPkgVersion = params.iconPackageVersion ?? '^1.88.0'
  const requestedIconImport = params.iconImportSource ?? 'lucide-react'
  const requiresLucideFallback =
    NON_LUCIDE_SYMBOL_ICON_PACKAGES.has(requestedIconPkgName) ||
    NON_LUCIDE_SYMBOL_ICON_PACKAGES.has(requestedIconImport)
  const iconPkgName = requestedIconPkgName
  const iconImport = requiresLucideFallback ? 'lucide-react' : requestedIconImport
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
            ...(requiresLucideFallback ? { 'lucide-react': '^1.88.0' } : {}),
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
3. **Standardized Eggy Shell & Universal Scrollability:** Preserve \`has-data-[variant=inset]:bg-sidebar\` on \`<html>\` and \`<body>\`, zero env/stage badges and zero double naming in \`<header>\`, zero \`Surfaces\` group in Left \`<Sidebar>\`, top-left Brand -> Landing Page, default-collapsed Right Activity Sidebar (\`Notifications\`), standardized \`<SiteLegalFooter />\`, and anti-clipping \`<Table>\` wrappers.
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
