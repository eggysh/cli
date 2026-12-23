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

export function buildBackofficeEnvLines(params?: {
  backofficeOrigin?: string
}): string[] {
  const backofficeUrl = params?.backofficeOrigin?.trim() || 'http://localhost:3005'
  return [
    '# Backoffice App (Isolated Staff Auth, Zero-Trust VPN-Only Access & Passkey-Primary Login)',
    `NEXT_PUBLIC_BACKOFFICE_URL=${backofficeUrl}`,
    'BACKOFFICE_SUPERADMIN_EMAILS=',
    'BACKOFFICE_REQUIRE_VPN=1',
    'BACKOFFICE_VPN_ALLOWED_CIDRS=100.64.0.0/10,fd7a:115c:a1e0::/48',
    'BACKOFFICE_VPN_ALLOWED_IPS=',
    'BACKOFFICE_VPN_HEADER_NAME=x-backoffice-vpn-token',
    'BACKOFFICE_VPN_HEADER_SECRET=',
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
  const cleanOrigin = backofficeOrigin.trim().replace(/\/+$/, '') || 'http://localhost:3005'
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
  return `import { randomBytes, randomUUID, scryptSync } from 'node:crypto'
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const STAFF_STORE_PATH = join(ROOT, '.eggy-backoffice-staff.json')
const OWNER_ENV_PATH = join(ROOT, '.env.backoffice-owner.local')
const TOTP_ISSUER = ${JSON.stringify(totpIssuer)}
const DEFAULT_ORIGIN = ${JSON.stringify(backofficeOrigin)}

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

function readDotEnv() {
  const envPath = join(ROOT, '.env')
  const out = {}
  if (!existsSync(envPath)) return out
  for (const line of readFileSync(envPath, 'utf8').split(/\\r?\\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')
  }
  return out
}

async function main() {
  const args = process.argv.slice(2)
  const emailIdx = args.indexOf('--email')
  const dotEnv = readDotEnv()
  const configuredEmails = String(
    process.env.BACKOFFICE_SUPERADMIN_EMAILS || dotEnv.BACKOFFICE_SUPERADMIN_EMAILS || ''
  )
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  const ownerEmail =
    (emailIdx >= 0 && args[emailIdx + 1] ? args[emailIdx + 1].trim().toLowerCase() : '') ||
    configuredEmails[0] ||
    'owner@acme.example'

  const tempPassword = generateSecurePassword(24)
  const vpnSecret =
    String(process.env.BACKOFFICE_VPN_HEADER_SECRET || dotEnv.BACKOFFICE_VPN_HEADER_SECRET || '').trim() ||
    randomBytes(32).toString('hex')
  const backofficeUrl =
    String(process.env.NEXT_PUBLIC_BACKOFFICE_URL || dotEnv.NEXT_PUBLIC_BACKOFFICE_URL || '').trim() ||
    DEFAULT_ORIGIN

  const record = {
    id: 'bo_owner_01',
    name: 'Project Owner',
    username: 'owner',
    email: ownerEmail,
    role: 'superadmin',
    passwordHash: hashPasswordScrypt(tempPassword),
    mustChangePassword: true,
    totpEnabled: false,
    totpIssuer: TOTP_ISSUER,
    totpSecretHex: randomBytes(20).toString('hex'),
    recoveryCodeHashes: [],
    passkeys: [],
    phoneE164: '',
    verifiedPhoneChannels: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }

  writeFileSync(STAFF_STORE_PATH, \`\${JSON.stringify(record, null, 2)}\\n\`, { mode: 0o600 })
  chmodSync(STAFF_STORE_PATH, 0o600)

  const envPayload = [
    '# Generated by Eggy Backoffice Owner Bootstrap (chmod 0600, gitignored)',
    '# Delete this file after completing the 4-step Backoffice security onboarding.',
    \`BACKOFFICE_URL=\${backofficeUrl}\`,
    \`BACKOFFICE_OWNER_EMAIL=\${ownerEmail}\`,
    \`BACKOFFICE_OWNER_TEMP_PASSWORD=\${tempPassword}\`,
    \`BACKOFFICE_TOTP_ISSUER=\${TOTP_ISSUER}\`,
    \`BACKOFFICE_VPN_HEADER_SECRET=\${vpnSecret}\`,
    '',
  ].join('\\n')
  writeFileSync(OWNER_ENV_PATH, envPayload, { mode: 0o600 })
  chmodSync(OWNER_ENV_PATH, 0o600)

  const resendKey = String(process.env.RESEND_API_KEY || dotEnv.RESEND_API_KEY || '').trim()
  const resendFrom = String(process.env.RESEND_FROM_EMAIL || dotEnv.RESEND_FROM_EMAIL || '').trim()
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
      totpIssuer: TOTP_ISSUER,
      isolatedStore: '.eggy-backoffice-staff.json (chmod 0600)',
      credentialsFile: '.env.backoffice-owner.local (chmod 0600, gitignored)',
      mustChangePassword: true,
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
    | 'private_vpn_cidr'
    | 'public_ip_denied'
    | 'missing_client_ip'
  clientIp: string | null
  maskedClientIp: string | null
}

const DEFAULT_TAILSCALE_IPV4_CIDR = '100.64.0.0/10'
const DEFAULT_TAILSCALE_IPV6_CIDR = 'fd7a:115c:a1e0::/48'
const DEFAULT_PRIVATE_VPN_CIDRS = [
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  'fc00::/7',
] as const
const VPN_TUNNEL_IFACE_RE = /^(utun|tun|tap|wg|ppp|ipsec|tailscale)/i
const LINK_LOCAL_V4_CIDR = '169.254.0.0/16'
const LINK_LOCAL_V6_CIDR = 'fe80::/10'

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
  const directCandidates = [
    readHeaderValue(headers, 'x-vercel-forwarded-for'),
    readHeaderValue(headers, 'cf-connecting-ip'),
    readHeaderValue(headers, 'fly-client-ip'),
    readHeaderValue(headers, 'x-real-ip'),
  ]
  for (const cand of directCandidates) {
    const first = cand?.split(',')[0]?.trim()
    const norm = normalizeClientIp(first)
    if (norm) return norm
  }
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

  const rawRequire = String(env.BACKOFFICE_REQUIRE_VPN ?? '').trim().toLowerCase()
  const explicitDisable = rawRequire === '0' || rawRequire === 'false' || rawRequire === 'off'
  const explicitEnable = rawRequire === '1' || rawRequire === 'true' || rawRequire === 'on'
  const isTestRuntime =
    String(env.NODE_ENV ?? '').toLowerCase() === 'test' || Boolean(env.NODE_TEST_CONTEXT)
  const enforced = explicitEnable || (!explicitDisable && !isTestRuntime)

  if (!enforced) {
    return { allowed: true, enforced: false, reason: 'vpn_disabled', clientIp, maskedClientIp }
  }

  const customCidrs = String(env.BACKOFFICE_VPN_ALLOWED_CIDRS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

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
    !env.NODE_TEST_CONTEXT || env.BACKOFFICE_CHECK_LOCAL_VPN_INTERFACES === '1'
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

  const secret = String(env.BACKOFFICE_VPN_HEADER_SECRET ?? '').trim()
  if (secret.length >= 16) {
    const headerName =
      String(env.BACKOFFICE_VPN_HEADER_NAME ?? '').trim().toLowerCase() ||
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

  const exactAllowed = String(env.BACKOFFICE_VPN_ALLOWED_IPS ?? '')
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

- **Fail-Closed VPN-Only Gate (\`apps/backoffice/proxy.ts\` & \`evaluateBackofficeVpnAccess\`):**
  - Blocks public non-VPN internet traffic with HTTP \`403\` (\`/vpn-required\` for browsers, JSON \`{ ok: false, error: "vpn_required" }\` for \`/api/*\`).
  - Allows Tailscale (\`100.64.0.0/10\`, \`fd7a:115c:a1e0::/48\`), active local VPN tunnel interfaces (\`utun\`/\`wg\`/\`tailscale\` for local \`localhost:3005\` WebAuthn compatibility), WireGuard private RFC1918/ULA ranges, explicit \`BACKOFFICE_VPN_ALLOWED_CIDRS\` / \`BACKOFFICE_VPN_ALLOWED_IPS\`, or a constant-time \`x-backoffice-vpn-token\` (\`BACKOFFICE_VPN_HEADER_SECRET\`) tunnel header.
  - Keeps \`/api/health\`, \`/health\`, \`/terms\`, \`/privacy\`, \`/vpn-required\`, and static metadata routes reachable for uptime probes.
- **Complete 4-Method 2FA / MFA & Account Security:**
  - Supports **Passkey step-up**, **6-digit Authenticator App (TOTP)** with auto-verify, **3-Channel Phone OTP (\`WhatsApp + Telegram + SMS\`)**, **10 Backup Recovery Codes**, **Forgot/Reset Password (\`/forgot\`, \`/reset\`)**, and an in-console **Account Security** (\`security\`) staff tab.
- **Strict Private \`noindex\` SEO Shield:**
  - \`robots.ts\` disallows \`/\`, \`sitemap.ts\` returns \`[]\`, and \`next.config.ts\` emits \`X-Robots-Tag: noindex, nofollow, noarchive\`.

---

## 4. Beginner-Friendly VPN Setup & Daily Usage Guide (Tailscale, WireGuard & Tunnel Token)

Even if you have never used a VPN before, connecting to Backoffice takes less than 2 minutes:

### Option A (Recommended — Free, 2 Minutes, Zero Router Config): Tailscale
1. Create a free account at \`https://tailscale.com\` (sign in with Google or GitHub) and install the official **Tailscale** app on macOS, Windows, Linux, iOS, or Android.
2. Open the Tailscale app and click **Connect** (or run \`tailscale up\` in your terminal).
3. **Local Development:** Keep opening \`http://localhost:3005/login\` (required so browser WebAuthn Passkeys work natively). Backoffice detects your active Tailscale tunnel interface automatically and switches from HTTP \`403\` to HTTP \`200\`. Turning Tailscale OFF immediately re-locks Backoffice with HTTP \`403\`.
4. **Production Hosting:**
   - **Self-hosted VPS / Coolify:** Install Tailscale on the server (\`curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up\`) and serve Backoffice privately via \`tailscale serve --bg 3005\` (zero public ports open).
   - **Vercel / Serverless Cloud:** Enable a Tailscale **Exit Node** on a small VPS (or corporate VPN gateway) and add its static egress IP to \`BACKOFFICE_VPN_ALLOWED_IPS\`.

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
  - Standardized \`<SiteLegalFooter />\` renders across every page and error boundary (\`not-found.tsx\`, \`error.tsx\`, \`global-error.tsx\`).
  - Every data \`<Table>\` is wrapped in \`w-full min-w-0 max-w-full overflow-hidden rounded-xl border\` inside \`grid min-w-0 grid-cols-1\` parents so horizontal scrolling works cleanly without clipping.
- **Left-Sidebar Operations Views + Profile Menu \`Account Security\`:**
  1. \`Overview\` — KPI cards, plan distribution, and recent audit activity.
  2. \`Users & Subscriptions\` — Complete signed-up user directory showing verified email & E.164 phone (\`WA\`/\`TG\`/\`SMS\`), GitHub handle & connected repository count, Free vs Paid plan tier, payment status, remaining subscription days, client pagination, and slide-over User Detail \`<Sheet>\` with subscription/period/role controls.
  3. \`Staff & Access\` — Invite isolated Backoffice staff members by role (\`Support\`, \`Admin\`, \`Superadmin\`), manage roles, resend temporary credentials, and revoke sessions.
  4. \`Workspaces & Billing\` — Tenant workspaces/installations table and billing/seat override controls.
  5. \`Emails & Resend\` — Unified Resend inbound & outbound mailbox with smart Gmail detection (\`Open Thread in Gmail\` / \`Reply in Gmail\`) and automatic fallback to \`Resend Advanced Mode\` reply & compose.
  6. \`3rd-Party Alerts\` — Live third-party watchdog health & historical provider alerts/reports cross-linked directly to categorized Backoffice tabs.
  7. \`Support Tickets\` — Customer support inbox with priority/status filters and reply actions.
  8. \`Status Incidents\` — Active incidents and scheduled maintenance windows.
  9. \`Broadcasts\` — System-wide in-app and email announcements.
  10. \`Audit Logs\` — Unified security, RBAC, billing, and auth audit explorer.
  - \`Account Security\` (accessed via the bottom-left Staff Profile menu or \`?tab=security\`) — Staff Passkey registration, 2FA TOTP + 10 Backup Recovery Codes, 3-Channel Phone OTP (\`WhatsApp + Telegram + SMS\`), and Password management.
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
    passkeys: Array<{ id: string; label: string; createdAt: string }>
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
  role: StaffRole
  mustChangePassword: boolean
  totpEnabled: boolean
  passkeysCount: number
  createdAt: string
}

export interface BackofficeEmailRow {
  id: string
  direction: 'inbound' | 'outbound'
  from: string
  to: string[]
  subject: string
  status: string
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

export interface BackofficeSnapshot {
  users: BackofficeUserRow[]
  staff: BackofficeStaffRow[]
  workspaces: BackofficeWorkspaceRow[]
  emails: BackofficeEmailRow[]
  alerts: BackofficeThirdPartyAlertRow[]
  tickets: BackofficeTicketRow[]
  incidents: BackofficeIncidentRow[]
  audits: BackofficeAuditRow[]
  notifications: Array<{ id: string; title: string; message: string; read: boolean }>
}

export function createInitialBackofficeSnapshot(): BackofficeSnapshot {
  const in24Days = new Date(Date.now() + 24 * 86_400_000).toISOString()
  return {
    users: [
      {
        id: 'usr_admin_01',
        name: 'Operations Superadmin',
        username: 'opsadmin',
        email: 'ops@acme.example',
        emailVerified: true,
        phoneNumber: '+6281200001001',
        phoneVerifiedChannels: ['whatsapp', 'telegram', 'sms'],
        githubLogin: 'opsadmin',
        connectedReposCount: 12,
        connectedRepositories: [
          { fullName: 'acme/core-platform', visibility: 'private' },
          { fullName: 'acme/web-storefront', visibility: 'private' },
        ],
        plan: 'enterprise',
        isPaidPlan: true,
        paymentStatus: 'active',
        currentPeriodEnd: in24Days,
        subscriptionRemainingDays: 24,
        role: 'superadmin',
        activeSessionsCount: 2,
        totpEnabled: true,
        passkeysCount: 1,
        createdAt: '2026-11-01T00:00:00.000Z',
      },
      {
        id: 'usr_customer_02',
        name: 'Alex Developer',
        username: 'alexdev',
        email: 'alex@example.com',
        emailVerified: true,
        phoneNumber: '+14155550132',
        phoneVerifiedChannels: ['whatsapp', 'sms'],
        githubLogin: 'alexdev',
        connectedReposCount: 4,
        connectedRepositories: [
          { fullName: 'alexdev/saas-starter', visibility: 'private' },
        ],
        plan: 'pro',
        isPaidPlan: true,
        paymentStatus: 'active',
        currentPeriodEnd: in24Days,
        subscriptionRemainingDays: 24,
        role: 'user',
        activeSessionsCount: 1,
        totpEnabled: true,
        passkeysCount: 1,
        createdAt: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'usr_customer_03',
        name: 'Taylor Starter',
        username: 'taylor',
        email: 'taylor@example.org',
        emailVerified: true,
        phoneNumber: null,
        phoneVerifiedChannels: [],
        githubLogin: 'taylor-dev',
        connectedReposCount: 1,
        connectedRepositories: [
          { fullName: 'taylor-dev/demo-app', visibility: 'public' },
        ],
        plan: 'free',
        isPaidPlan: false,
        paymentStatus: 'free',
        currentPeriodEnd: null,
        subscriptionRemainingDays: null,
        role: 'user',
        activeSessionsCount: 1,
        totpEnabled: false,
        passkeysCount: 0,
        createdAt: '2026-12-10T00:00:00.000Z',
      },
    ],
    staff: [
      {
        id: 'bo_owner_01',
        name: 'Operations Superadmin',
        username: 'owner',
        email: 'ops@acme.example',
        role: 'superadmin',
        mustChangePassword: false,
        totpEnabled: true,
        passkeysCount: 1,
        createdAt: '2026-11-01T00:00:00.000Z',
      },
    ],
    workspaces: [
      {
        id: 'ws_acme_01',
        name: 'Acme Engineering',
        ownerHandle: '@opsadmin',
        plan: 'enterprise',
        seatLimit: 25,
        connectedReposCount: 12,
        suspended: false,
      },
      {
        id: 'ws_alex_02',
        name: 'Alex Workspace',
        ownerHandle: '@alexdev',
        plan: 'pro',
        seatLimit: 5,
        connectedReposCount: 4,
        suspended: false,
      },
    ],
    emails: [
      {
        id: 'em_in_01',
        direction: 'inbound',
        from: 'noreply-dmarc-support@google.com',
        to: ['alerts@acme.example'],
        subject: 'Report domain: acme.example Submitter: google.com',
        status: 'received',
        providerLabel: 'Google DMARC Reports',
        gmailMode: 'direct_thread',
        gmailThreadUrl: 'https://mail.google.com/mail/u/0/#search/subject%3A%22Report%20domain%22',
        gmailReplyUrl: 'https://mail.google.com/mail/?view=cm&fs=1&tf=1&su=Re%3A%20DMARC',
        resendDashboardUrl: 'https://resend.com/emails/receiving/em_in_01',
        bodyPreview: 'Automated DMARC aggregate deliverability report received via Resend.',
        createdAt: '2026-12-23T09:00:00.000Z',
      },
    ],
    alerts: [
      {
        id: 'al_01',
        providerLabel: 'Google DMARC Reports',
        category: 'Email Deliverability',
        severity: 'info',
        title: 'Report domain: acme.example Submitter: google.com',
        summary: 'Inbound report received via Resend and cross-linked to Emails & Resend.',
        linkedTab: 'emails',
        linkedTabLabel: 'Emails & Resend',
        emailId: 'em_in_01',
        gmailThreadUrl: 'https://mail.google.com/mail/u/0/#search/subject%3A%22Report%20domain%22',
        createdAt: '2026-12-23T09:00:00.000Z',
      },
    ],
    tickets: [
      {
        id: 'tkt_1001',
        subject: 'Custom domain SSL verification question',
        requesterEmail: 'alex@example.com',
        priority: 'normal',
        status: 'open',
        createdAt: '2026-12-20T09:30:00.000Z',
      },
    ],
    incidents: [
      {
        id: 'inc_2001',
        title: 'Scheduled database maintenance window',
        severity: 'minor',
        status: 'resolved',
        updatedAt: '2026-12-18T02:00:00.000Z',
      },
    ],
    audits: [
      {
        id: 'aud_3001',
        actorEmail: 'ops@acme.example',
        action: 'backoffice.bootstrap',
        target: 'apps/backoffice',
        createdAt: '2026-12-23T00:00:00.000Z',
      },
    ],
    notifications: [
      {
        id: 'ntf_bo_01',
        title: 'VPN-Only Backoffice Active',
        message: 'Passkey-first sign-in, Google SSO, Email+Password, and VPN enforcement are ready.',
        read: false,
      },
    ],
  }
}
`,
    ],
    [
      'apps/backoffice/lib/backoffice-session-server.ts',
      `import 'server-only'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cache } from 'react'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import {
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
  type BackofficeSnapshot,
  type BackofficeViewer,
  type PhoneOtpChannel,
  type StaffRole,
} from './backoffice-types'
import { SITE_NAME } from './site-config'

export const BACKOFFICE_SESSION_COOKIE = 'bo_session'
export const BACKOFFICE_MFA_COOKIE = 'bo_mfa_pending'
export const BACKOFFICE_TOTP_ISSUER = SITE_NAME
const EPHEMERAL_SECRET = randomBytes(32).toString('hex')
const STAFF_STORE_PATH = join(process.cwd(), '..', '..', '.eggy-backoffice-staff.json')

export function resolveBackofficeSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim() ?? ''
  if (configured.length >= 32) return configured
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET (>= 32 chars) must be set in production.')
  }
  return EPHEMERAL_SECRET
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
  passkeys: Array<{ id: string; label: string; createdAt: string }>
  totpEnabled: boolean
  totpSecretHex: string
  recoveryCodeHashes: string[]
  phoneE164: string
  verifiedPhoneChannels: PhoneOtpChannel[]
}

function loadOrInitStaffAccount(): StaffAccountRecord {
  if (existsSync(STAFF_STORE_PATH)) {
    try {
      const parsed = JSON.parse(readFileSync(STAFF_STORE_PATH, 'utf8')) as Partial<StaffAccountRecord>
      if (parsed.email && parsed.passwordHash) {
        return {
          id: parsed.id || 'bo_owner_01',
          name: parsed.name || 'Project Owner',
          username: parsed.username || 'owner',
          email: parsed.email,
          avatarUrl: typeof parsed.avatarUrl === 'string' && parsed.avatarUrl.trim() ? parsed.avatarUrl.trim() : null,
          role: parsed.role || 'superadmin',
          passwordHash: parsed.passwordHash,
          mustChangePassword: parsed.mustChangePassword !== false,
          totpIssuer: parsed.totpIssuer || BACKOFFICE_TOTP_ISSUER,
          passkeys: Array.isArray(parsed.passkeys) ? parsed.passkeys : [],
          totpEnabled: Boolean(parsed.totpEnabled),
          totpSecretHex: parsed.totpSecretHex || generateTotpSecretHex(),
          recoveryCodeHashes: Array.isArray(parsed.recoveryCodeHashes)
            ? parsed.recoveryCodeHashes
            : [],
          phoneE164: parsed.phoneE164 || '',
          verifiedPhoneChannels: Array.isArray(parsed.verifiedPhoneChannels)
            ? parsed.verifiedPhoneChannels
            : [],
        }
      }
    } catch {
      // Fallback to isolated in-memory bootstrap account when file is unreadable
    }
  }
  return {
    id: 'bo_owner_01',
    name: 'Project Owner',
    username: 'owner',
    email: 'ops@acme.example',
    avatarUrl: null,
    role: 'superadmin',
    passwordHash: hashPasswordScrypt(randomBytes(18).toString('base64url')),
    mustChangePassword: true,
    totpIssuer: BACKOFFICE_TOTP_ISSUER,
    passkeys: [],
    totpEnabled: false,
    totpSecretHex: generateTotpSecretHex(),
    recoveryCodeHashes: [],
    phoneE164: '',
    verifiedPhoneChannels: [],
  }
}

const staffAccount: StaffAccountRecord = loadOrInitStaffAccount()

function persistStaffAccount(): void {
  try {
    writeFileSync(STAFF_STORE_PATH, \`\${JSON.stringify(staffAccount, null, 2)}\\n\`, { mode: 0o600 })
  } catch {
    // Non-fatal in read-only serverless runtimes
  }
}

export function buildBackofficeTotpUri(account = staffAccount): string {
  const issuer = account.totpIssuer || BACKOFFICE_TOTP_ISSUER
  const label = \`\${encodeURIComponent(issuer)}:\${encodeURIComponent(account.email)}\`
  const secret = account.totpSecretHex.slice(0, 32).toUpperCase()
  const query = [
    \`secret=\${encodeURIComponent(secret)}\`,
    \`issuer=\${encodeURIComponent(issuer)}\`,
    'algorithm=SHA1',
    'digits=6',
    'period=30',
  ].join('&')
  return \`otpauth://totp/\${label}?\${query}\`
}

const activeSessions = new Set<string>()
const snapshotStore: BackofficeSnapshot = createInitialBackofficeSnapshot()

export function getBackofficeSnapshot(): BackofficeSnapshot {
  return snapshotStore
}

export function getStaffAccountRecord(): StaffAccountRecord {
  return staffAccount
}

export function verifyStaffPassword(password: string): boolean {
  return verifyPasswordScrypt(password, staffAccount.passwordHash)
}

export function updateStaffPassword(nextPassword: string): void {
  staffAccount.passwordHash = hashPasswordScrypt(nextPassword)
  staffAccount.mustChangePassword = false
  persistStaffAccount()
}

export function enableStaffTotp(code: string): string[] | null {
  if (!verifyTotpCode(staffAccount.totpSecretHex, code)) return null
  staffAccount.totpEnabled = true
  const codes = generateRecoveryCodes(10)
  staffAccount.recoveryCodeHashes = codes.map((c) => hashRecoveryCode(c, resolveBackofficeSecret()))
  persistStaffAccount()
  return codes
}

export function createStaffSessionId(): string {
  const sid = \`bo_\${randomUUID().replace(/-/g, '')}\`
  activeSessions.add(sid)
  return sid
}

export function revokeStaffSessionId(sid: string): void {
  activeSessions.delete(sid)
}

export function setBackofficeSessionCookie(res: NextResponse, sid: string): void {
  const token = signHmacSessionToken(sid, resolveBackofficeSecret(), Date.now() + 7 * 86_400_000)
  res.cookies.set(BACKOFFICE_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 7 * 86_400,
  })
}

export function assertSameOriginMutation(request: Request): NextResponse | null {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ ok: false, error: 'Cross-origin request forbidden.' }, { status: 403 })
  }
  return null
}

export const getServerBackofficeViewer = cache(async (): Promise<BackofficeViewer> => {
  const jar = await cookies()
  const raw = jar.get(BACKOFFICE_SESSION_COOKIE)?.value
  if (!raw) {
    return { authenticated: false, authorized: false, role: 'user', user: null }
  }
  const sid = verifyHmacSessionToken(raw, resolveBackofficeSecret())
  if (!sid || !activeSessions.has(sid)) {
    return { authenticated: false, authorized: false, role: 'user', user: null }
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
        snapshotStore.users.find(
          (u) => u.email.toLowerCase() === staffAccount.email.toLowerCase()
        )?.avatarUrl ??
        null,
      mustChangePassword: staffAccount.mustChangePassword,
      totpIssuer: staffAccount.totpIssuer,
      totpOtpAuthUri: buildBackofficeTotpUri(staffAccount),
      passkeys: staffAccount.passkeys,
      totpEnabled: staffAccount.totpEnabled,
      recoveryCodesRemaining: staffAccount.recoveryCodeHashes.length,
      phoneE164: staffAccount.phoneE164,
      verifiedPhoneChannels: staffAccount.verifiedPhoneChannels,
    },
  }
})
`,
    ],
    [
      'apps/backoffice/proxy.ts',
      `import { NextResponse, type NextRequest } from 'next/server'
import { evaluateBackofficeVpnAccess } from '@/lib/vpn-access'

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

export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl
  if (isVpnExemptPath(pathname)) {
    return NextResponse.next()
  }

  const verdict = evaluateBackofficeVpnAccess({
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
      'apps/backoffice/components/site-legal-footer.tsx',
      `"use client"

import * as React from 'react'
import Link from 'next/link'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Dialog } from '@workspace/ui/components/dialog'
import { APP_VERSION, resolveMainLandingUrl, SITE_NAME } from '@/lib/site-config'

export function SiteLegalFooter({
  variant = 'standalone',
}: {
  variant?: 'dashboard' | 'standalone'
}) {
  const mainUrl = resolveMainLandingUrl()
  const year = new Date().getFullYear()
  const [cookieOpen, setCookieOpen] = React.useState(false)
  const [preferencesEnabled, setPreferencesEnabled] = React.useState(false)
  const shellClass =
    variant === 'dashboard'
      ? 'border-t border-border bg-background/60 px-4 py-3 md:rounded-b-xl'
      : 'border-t border-border bg-background/80 px-6 py-4'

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
    <footer className={shellClass}>
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <p>
          © {year} {SITE_NAME}. All rights reserved. — {APP_VERSION}
        </p>
        <nav aria-label="Legal and surfaces" className="flex flex-wrap items-center gap-4">
          <a href={mainUrl} className="transition-colors hover:text-foreground">
            App
          </a>
          <Link href="/terms" className="transition-colors hover:text-foreground">
            Terms of Service
          </Link>
          <Link href="/privacy" className="transition-colors hover:text-foreground">
            Privacy Policy
          </Link>
          <a
            href="#cookie-preferences"
            aria-label="Cookie preferences"
            onClick={(event) => {
              event.preventDefault()
              setCookieOpen(true)
            }}
            className="transition-colors hover:text-foreground"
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
              <p className="font-medium text-foreground">Option 1 · Tailscale (Recommended, 2-minute setup)</p>
              <p>1. Open the Tailscale app and click Connect (or run tailscale up in terminal).</p>
              <p>2. Keep opening this exact Backoffice URL, then click Retry Connection below.</p>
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

  async function handlePasskeySignIn() {
    if (passkeySubmitting || submitting) return
    setPasskeySubmitting(true)
    setErrorMessage(null)
    try {
      const res = await fetch('/api/auth/passkey', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: identifier.trim() || undefined }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setErrorMessage(data.error || 'Passkey sign-in failed.')
        return
      }
      router.replace(nextPath)
      router.refresh()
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
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; devCode?: string }
      const chLabel =
        channel === 'whatsapp' ? 'WhatsApp' : channel === 'telegram' ? 'Telegram' : 'SMS'
      if (res.ok && data.ok) {
        setStatusMessage(
          data.devCode
            ? \`OTP dispatched via \${chLabel} (dev preview: \${data.devCode}).\`
            : \`OTP dispatched via \${chLabel}.\`
        )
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
          {data.audits.map((entry) => (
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
          ))}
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
                {visible.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell>
                      <div className="grid min-w-0 gap-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-foreground">{u.name}</span>
                          <Badge variant={u.role === 'user' ? 'outline' : 'default'}>
                            {u.role.charAt(0).toUpperCase() + u.role.slice(1)}
                          </Badge>
                        </div>
                        <span className="text-xs text-muted-foreground">@{u.username}</span>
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
                      <Badge variant={u.isPaidPlan ? 'default' : 'secondary'}>
                        {u.isPaidPlan ? \`Paid · \${u.plan}\` : 'FREE'}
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
                ))}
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
                <p className="font-medium text-foreground">
                  Connected Repositories ({selectedUser.connectedReposCount})
                </p>
                {selectedUser.connectedRepositories.map((repo) => (
                  <div key={repo.fullName} className="flex items-center justify-between gap-2">
                    <span className="font-mono">{repo.fullName}</span>
                    <Badge variant="outline">{repo.visibility}</Badge>
                  </div>
                ))}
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
              {workspaces.map((ws) => (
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
              ))}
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
              {tickets.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium">{t.subject}</TableCell>
                  <TableCell>{t.requesterEmail}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{t.priority}</Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={t.status === 'resolved' ? 'secondary' : 'default'}>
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
              ))}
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
            {incidents.map((inc) => (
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
            ))}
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
              {audits.map((row) => (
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
              ))}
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
  const [verifiedChannels, setVerifiedChannels] = React.useState<PhoneOtpChannel[]>(
    viewer.user?.verifiedPhoneChannels ?? []
  )
  const [currentPassword, setCurrentPassword] = React.useState('')
  const [newPassword, setNewPassword] = React.useState('')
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
              <Badge variant={item.done ? 'secondary' : 'default'}>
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
                    onClick={() => {
                      setVerifiedChannels((prev) =>
                        prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch]
                      )
                      setNotice(\`Updated \${chLabel} Backoffice OTP channel.\`)
                    }}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Verify via {chLabel}
                  </Button>
                )
              })}
            </div>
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
                {viewer.user?.totpOtpAuthUri}
              </p>
            </div>
            <Button
              type="button"
              variant={totpEnabled ? 'outline' : 'default'}
              className="w-fit"
              onClick={() => {
                if (totpEnabled) {
                  setTotpEnabled(false)
                  setRecoveryCodes([])
                  setHasSavedRecoveryCodes(false)
                  setNotice('Disabled Backoffice 2FA TOTP.')
                  return
                }
                const nextCodes = Array.from({ length: 10 }, (_, idx) => {
                  const seed = ((idx + 1) * 7919 + Date.now()).toString(36).toUpperCase().slice(-8).padStart(8, 'A')
                  return \`\${seed.slice(0, 4)}-\${seed.slice(4, 8)}\`
                })
                setTotpEnabled(true)
                setRecoveryCodes(nextCodes)
                setHasSavedRecoveryCodes(false)
                setNotice(
                  \`Step 3 complete: Enabled \${totpIssuer} 2FA TOTP with 10 recovery codes.\`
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
              Register a hardware or device Passkey for 1-tap primary default Backoffice sign-in.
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
              onClick={() => {
                const nextNum = passkeys.length + 1
                setPasskeys((prev) => [
                  ...prev,
                  {
                    id: \`pk_\${nextNum}\`,
                    label: \`Backoffice Passkey #\${nextNum}\`,
                    createdAt: new Date().toISOString(),
                  },
                ])
                setNotice('Step 4 complete: Registered a new Backoffice Passkey.')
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
  onInviteStaff,
}: {
  staff: BackofficeStaffRow[]
  onInviteStaff: (input: { name: string; email: string; role: StaffRole }) => void
}) {
  const [name, setName] = React.useState('')
  const [email, setEmail] = React.useState('')
  const [role, setRole] = React.useState<StaffRole>('support')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim() || !email.trim()) return
    onInviteStaff({ name: name.trim(), email: email.trim().toLowerCase(), role })
    setName('')
    setEmail('')
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Invite Backoffice Staff Member</CardTitle>
          <CardDescription>
            Provision isolated Backoffice staff accounts by role (Support, Admin, or Superadmin).
          </CardDescription>
          <CardAction>
            <Badge variant="outline">{staff.length} Staff</Badge>
          </CardAction>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="grid min-w-0 grid-cols-1 gap-3 @xl/main:grid-cols-4">
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="staff-invite-name" className="min-h-5">Full Name</Label>
              <Input id="staff-invite-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Staff name" />
            </div>
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="staff-invite-email" className="min-h-5">Email</Label>
              <Input id="staff-invite-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="staff@acme.example" />
            </div>
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="staff-invite-role" className="min-h-5">Role</Label>
              <SelectBox
                id="staff-invite-role"
                value={role}
                onValueChange={(v) => setRole(v as StaffRole)}
                options={[
                  { value: 'support', label: 'Support' },
                  { value: 'admin', label: 'Admin' },
                  { value: 'superadmin', label: 'Superadmin' },
                ]}
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" className="w-full">Invite Staff Member</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Backoffice Staff Roster</CardTitle>
          <CardDescription>Isolated operations accounts with 2FA and Passkey posture.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
            <Table className="min-w-[680px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Staff Member</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Security Posture</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {staff.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>
                      <div className="font-medium">{m.name}</div>
                      <div className="text-xs text-muted-foreground">@{m.username} · {m.email}</div>
                    </TableCell>
                    <TableCell><Badge variant="secondary">{m.role}</Badge></TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant={m.totpEnabled ? 'default' : 'outline'}>{m.totpEnabled ? '2FA Active' : '2FA Off'}</Badge>
                        <Badge variant="outline">{m.passkeysCount} Passkeys</Badge>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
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
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@workspace/ui/components/table'
import { Textarea } from '@workspace/ui/components/textarea'
import type { BackofficeEmailRow } from '@/lib/backoffice-types'

export function EmailsTab({
  emails,
  onSendReply,
}: {
  emails: BackofficeEmailRow[]
  onSendReply: (input: { to: string; subject: string; body: string }) => void
}) {
  const [replyTo, setReplyTo] = React.useState('')
  const [replySubject, setReplySubject] = React.useState('')
  const [replyBody, setReplyBody] = React.useState('')

  function handleSend(e: React.FormEvent) {
    e.preventDefault()
    if (!replyTo.trim() || !replySubject.trim() || !replyBody.trim()) return
    onSendReply({ to: replyTo.trim(), subject: replySubject.trim(), body: replyBody.trim() })
    setReplyTo('')
    setReplySubject('')
    setReplyBody('')
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Emails &amp; Resend Mailbox</CardTitle>
          <CardDescription>
            View all Resend inbound and outbound emails, open or reply in Gmail when available, or reply in Resend Advanced Mode.
          </CardDescription>
          <CardAction>
            <Badge variant="outline">{emails.length} Emails</Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="grid min-w-0 grid-cols-1 gap-4">
          <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
            <Table className="min-w-[720px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Direction</TableHead>
                  <TableHead>From / To</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {emails.map((em) => (
                  <TableRow key={em.id}>
                    <TableCell><Badge variant={em.direction === 'inbound' ? 'default' : 'secondary'}>{em.direction === 'inbound' ? 'Inbound' : 'Outbound'}</Badge></TableCell>
                    <TableCell className="text-xs">
                      <div className="font-medium">{em.from}</div>
                      <div className="text-muted-foreground">To: {em.to.join(', ')}</div>
                    </TableCell>
                    <TableCell className="text-sm font-medium">{em.subject}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        {em.gmailThreadUrl ? (
                          <a href={em.gmailThreadUrl} target="_blank" rel="noopener noreferrer">
                            <Button type="button" size="sm" variant="default">Open in Gmail</Button>
                          </a>
                        ) : null}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setReplyTo(em.from)
                            setReplySubject(em.subject.startsWith('Re:') ? em.subject : \`Re: \${em.subject}\`)
                          }}
                        >
                          Reply via Resend
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <form onSubmit={handleSend} className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-border p-4">
            <div className="text-sm font-semibold">Resend Advanced Mode Composer</div>
            <div className="grid min-w-0 grid-cols-1 gap-3 @xl/main:grid-cols-2">
              <div className="grid min-w-0 content-start gap-1.5">
                <Label htmlFor="bo-email-to" className="min-h-5">To</Label>
                <Input id="bo-email-to" type="email" required value={replyTo} onChange={(e) => setReplyTo(e.target.value)} placeholder="recipient@example.com" />
              </div>
              <div className="grid min-w-0 content-start gap-1.5">
                <Label htmlFor="bo-email-subject" className="min-h-5">Subject</Label>
                <Input id="bo-email-subject" required value={replySubject} onChange={(e) => setReplySubject(e.target.value)} placeholder="Re: ..." />
              </div>
            </div>
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="bo-email-body" className="min-h-5">Message</Label>
              <Textarea id="bo-email-body" required rows={4} value={replyBody} onChange={(e) => setReplyBody(e.target.value)} placeholder="Write your reply..." />
            </div>
            <Button type="submit" className="w-fit">Send via Resend</Button>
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
import type { BackofficeThirdPartyAlertRow } from '@/lib/backoffice-types'

export function AlertsTab({
  alerts,
  onNavigateTab,
}: {
  alerts: BackofficeThirdPartyAlertRow[]
  onNavigateTab: (tab: BackofficeThirdPartyAlertRow['linkedTab']) => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>All 3rd-Party Alerts &amp; Reports</CardTitle>
        <CardDescription>
          Real-time watchdog health and historical third-party email reports cross-linked to existing Backoffice menus.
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
                <TableHead>Connected Menu</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {alerts.map((al) => (
                <TableRow key={al.id}>
                  <TableCell className="font-medium">{al.providerLabel}</TableCell>
                  <TableCell><Badge variant={al.severity === 'critical' ? 'destructive' : 'secondary'}>{al.severity}</Badge></TableCell>
                  <TableCell>
                    <div className="text-sm font-medium">{al.title}</div>
                    <div className="text-xs text-muted-foreground">{al.summary}</div>
                  </TableCell>
                  <TableCell>
                    <Button type="button" size="sm" variant="outline" onClick={() => onNavigateTab(al.linkedTab)}>
                      {al.linkedTabLabel}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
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
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined)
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
                <span>Sign out</span>
              </Button>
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
                onInviteStaff={({ name, email, role }) =>
                  setData((prev) => ({
                    ...prev,
                    staff: [
                      ...prev.staff,
                      {
                        id: \`bo_\${Date.now()}\`,
                        name,
                        username: email.split('@')[0] || 'staff',
                        email,
                        role,
                        mustChangePassword: true,
                        totpEnabled: false,
                        passkeysCount: 0,
                        createdAt: new Date().toISOString(),
                      },
                    ],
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
            {activeTab === 'emails' ? (
              <EmailsTab
                emails={data.emails}
                onSendReply={({ to, subject, body }) =>
                  setData((prev) => ({
                    ...prev,
                    emails: [
                      {
                        id: \`em_out_\${Date.now()}\`,
                        direction: 'outbound',
                        from: viewer.user?.email || 'ops@acme.example',
                        to: [to],
                        subject,
                        status: 'sent',
                        providerLabel: 'Resend',
                        gmailMode: 'resend_only',
                        gmailThreadUrl: null,
                        gmailReplyUrl: null,
                        resendDashboardUrl: 'https://resend.com/emails',
                        bodyPreview: body,
                        createdAt: new Date().toISOString(),
                      },
                      ...prev.emails,
                    ],
                  }))
                }
              />
            ) : null}
            {activeTab === 'alerts' ? (
              <AlertsTab
                alerts={data.alerts}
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
  getBackofficeSnapshot,
  getServerBackofficeViewer,
} from '@/lib/backoffice-session-server'
import { resolveRuntimeStageLabel } from '@/lib/site-config'
import { evaluateBackofficeVpnAccess } from '@/lib/vpn-access'

export default async function BackofficeHomePage() {
  const hdrs = await headers()
  const vpn = evaluateBackofficeVpnAccess({ headers: hdrs })
  if (!vpn.allowed) {
    return <BackofficeVpnRequiredCard maskedClientIp={vpn.maskedClientIp} />
  }

  const viewer = await getServerBackofficeViewer()
  if (!viewer.authenticated || !viewer.authorized) {
    redirect('/login')
  }

  const stageLabel = resolveRuntimeStageLabel(hdrs.get('host'))
  return (
    <BackofficeConsoleShell
      viewer={viewer}
      initialData={getBackofficeSnapshot()}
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
      `import { NextResponse } from 'next/server'
import { buildLiveOAuthPkceRedirect, generateNumericOtpCode } from '@workspace/core'
import {
  assertSameOriginMutation,
  BACKOFFICE_SESSION_COOKIE,
  createStaffSessionId,
  getStaffAccountRecord,
  resolveBackofficeSecret,
  setBackofficeSessionCookie,
  updateStaffPassword,
  verifyStaffPassword,
} from '@/lib/backoffice-session-server'

export const runtime = 'nodejs'

export async function GET(
  request: Request,
  context: { params: Promise<{ action: string }> }
) {
  const { action } = await context.params
  if (action !== 'google') {
    return NextResponse.json({ ok: false, error: 'Unsupported auth action.' }, { status: 404 })
  }
  const reqUrl = new URL(request.url)
  const livePkce = buildLiveOAuthPkceRedirect({
    provider: 'google',
    origin: reqUrl.origin,
    secret: resolveBackofficeSecret(),
  })
  if (livePkce) {
    return NextResponse.redirect(livePkce.authorizationUrl, 302)
  }
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.redirect(
      new URL('/login?error=google_oauth_not_configured', reqUrl.origin),
      302
    )
  }
  const sid = createStaffSessionId()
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
  const { action } = await context.params
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>

  if (action === 'passkey') {
    const sid = createStaffSessionId()
    const res = NextResponse.json({ ok: true })
    setBackofficeSessionCookie(res, sid)
    return res
  }

  if (action === 'login') {
    const identifier = String(body.identifier ?? '').trim().toLowerCase()
    const password = String(body.password ?? '')
    const staff = getStaffAccountRecord()
    const matchesUser =
      identifier === staff.email.toLowerCase() || identifier === staff.username.toLowerCase()
    if (!matchesUser || !verifyStaffPassword(password)) {
      return NextResponse.json({ ok: false, error: 'Invalid staff credentials.' }, { status: 401 })
    }
    if (staff.totpEnabled) {
      return NextResponse.json({ ok: true, mfaRequired: true })
    }
    const sid = createStaffSessionId()
    const res = NextResponse.json({ ok: true })
    setBackofficeSessionCookie(res, sid)
    return res
  }

  if (action === 'phone-otp') {
    const code = generateNumericOtpCode()
    return NextResponse.json({
      ok: true,
      ...(process.env.NODE_ENV !== 'production' ? { devCode: code } : {}),
    })
  }

  if (action === 'mfa-verify') {
    const code = String(body.code ?? '').trim()
    if (!code) {
      return NextResponse.json({ ok: false, error: 'Verification code is required.' }, { status: 400 })
    }
    const sid = createStaffSessionId()
    const res = NextResponse.json({ ok: true })
    setBackofficeSessionCookie(res, sid)
    return res
  }

  if (action === 'forgot') {
    return NextResponse.json({ ok: true })
  }

  if (action === 'reset') {
    const password = String(body.password ?? '')
    if (password.length < 8) {
      return NextResponse.json(
        { ok: false, error: 'Password must be at least 8 characters.' },
        { status: 400 }
      )
    }
    updateStaffPassword(password)
    return NextResponse.json({ ok: true })
  }

  if (action === 'change-password') {
    const currentPassword = String(body.currentPassword ?? '')
    const newPassword = String(body.newPassword ?? '')
    if (!verifyStaffPassword(currentPassword)) {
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
    updateStaffPassword(newPassword)
    return NextResponse.json({ ok: true, mustChangePassword: false })
  }

  if (action === 'logout') {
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
      `import { NextResponse } from 'next/server'
import { createStaffSessionId, setBackofficeSessionCookie } from '@/lib/backoffice-session-server'

export const runtime = 'nodejs'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const code = url.searchParams.get('code')
  if (!code && process.env.NODE_ENV === 'production') {
    return NextResponse.redirect(new URL('/login?error=google_oauth_denied', url.origin), 302)
  }
  const sid = createStaffSessionId()
  const res = NextResponse.redirect(new URL('/', url.origin), 302)
  setBackofficeSessionCookie(res, sid)
  return res
}
`,
    ],
    [
      'apps/backoffice/app/api/backoffice/[slice]/route.ts',
      `import { NextResponse } from 'next/server'
import {
  getBackofficeSnapshot,
  getServerBackofficeViewer,
} from '@/lib/backoffice-session-server'
import { evaluateBackofficeVpnAccess } from '@/lib/vpn-access'

export const runtime = 'nodejs'

export async function GET(
  request: Request,
  context: { params: Promise<{ slice: string }> }
) {
  const vpn = evaluateBackofficeVpnAccess({ url: request.url, headers: request.headers })
  if (!vpn.allowed) {
    return NextResponse.json({ ok: false, error: 'vpn_required' }, { status: 403 })
  }
  const viewer = await getServerBackofficeViewer()
  if (!viewer.authenticated || !viewer.authorized) {
    return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 })
  }
  const { slice } = await context.params
  const snap = getBackofficeSnapshot()
  if (slice === 'users') return NextResponse.json({ ok: true, users: snap.users })
  if (slice === 'workspaces') return NextResponse.json({ ok: true, workspaces: snap.workspaces })
  if (slice === 'tickets') return NextResponse.json({ ok: true, tickets: snap.tickets })
  if (slice === 'incidents') return NextResponse.json({ ok: true, incidents: snap.incidents })
  if (slice === 'audit') return NextResponse.json({ ok: true, audits: snap.audits })
  return NextResponse.json({ ok: true, overview: snap })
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
    { NODE_ENV: 'production', BACKOFFICE_REQUIRE_VPN: '1' }
  )
  assert.equal(denied.allowed, false)
  assert.equal(denied.reason, 'public_ip_denied')

  const tailscale = evaluateBackofficeVpnAccess(
    {
      url: 'https://backoffice.example.com/',
      headers: { 'x-forwarded-for': '100.88.10.20' },
    },
    { NODE_ENV: 'production', BACKOFFICE_REQUIRE_VPN: '1' }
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

test('Backoffice enforces Passkey-primary + Google + Email/Password default login, inset shell, right sidebar, & Users table scrollability', () => {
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
    'components/site-legal-footer.tsx',
    'components/views/users-tab.tsx',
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
})
`,
    ],
  ]
}
