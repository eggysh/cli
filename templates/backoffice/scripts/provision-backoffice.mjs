#!/usr/bin/env node
/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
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
const DEFAULT_ORIGIN = '__EGGY_BO_ORIGIN__'
const DEFAULT_PROJECT = '__EGGY_BO_DEFAULT_PROJECT__'
const BRAND_NAME = '__EGGY_BO_BRAND_NAME__'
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

const PRODUCTION_ONLY_SECRET_KEYS = new Set([
  'BACKOFFICE_OWNER_PASSWORD_HASH',
  'BACKOFFICE_OWNER_TOTP_SECRET_HEX',
  'BACKOFFICE_VPN_HEADER_SECRET',
  'BACKOFFICE_TAILSCALE_OAUTH_CLIENT_SECRET',
  'BACKOFFICE_TAILSCALE_API_KEY',
])

function decodeEscapedDollar(raw) {
  return String(raw || '').replace(/\\\$/g, '$')
}

function formatEnvFileValue(raw) {
  const val = String(raw ?? '').replace(/[\r\n\0]+/g, '')
  if (!/[$#'"\s\\]/.test(val)) return val
  let out = "'"
  for (let i = 0; i < val.length; i += 1) {
    const ch = val[i]
    if (ch === '$') out += '\\$'
    else if (ch === "'") out += "'\\''"
    else out += ch
  }
  return `${out}'`
}

function isLoopbackUrl(rawUrl) {
  try {
    const h = new URL(String(rawUrl || '').trim()).hostname.toLowerCase()
    return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]'
  } catch {
    return false
  }
}

function parseEnvScalarValue(raw) {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  const quote = trimmed[0]
  if (quote === '"' || quote === "'") {
    let end = -1
    for (let i = 1; i < trimmed.length; i += 1) {
      if (quote === '"' && trimmed[i] === '\\') {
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
        return decodeEscapedDollar(trimmed.slice(1, end).trim())
      }
    }
    return decodeEscapedDollar(trimmed.replace(/^['"]|['"]$/g, '').trim())
  }
  for (let i = 1; i < trimmed.length; i += 1) {
    if (trimmed[i] === '#' && /\s/.test(trimmed[i - 1])) {
      return decodeEscapedDollar(trimmed.slice(0, i - 1).trim())
    }
  }
  return decodeEscapedDollar(trimmed)
}

function readEnvFile(path) {
  const map = new Map()
  if (!existsSync(path)) return map
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const rawKey = trimmed.slice(0, eq).trim().replace(/^export\s+/, '')
    map.set(rawKey, parseEnvScalarValue(trimmed.slice(eq + 1)))
  }
  return map
}

function upsertEnvFile(path, updates) {
  const lines = existsSync(path) ? readFileSync(path, 'utf8').split(/\r?\n/) : []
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
    return `${key}=${formatEnvFileValue(val)}`
  })
  for (const [key, val] of remaining.entries()) {
    next.push(`${key}=${formatEnvFileValue(val)}`)
  }
  const normalized = next.join('\n').replace(/\n+$/, '') + '\n'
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
      throw new Error(`Tailscale OAuth verification failed (HTTP ${tokenRes.status}). Check devices:core:read scope.`)
    }
    const tokenData = await tokenRes.json().catch(() => null)
    bearer = typeof tokenData?.access_token === 'string' ? tokenData.access_token.trim() : ''
    if (!bearer) throw new Error('Tailscale OAuth endpoint did not return an access_token.')
  }
  if (!bearer) return null

  const devRes = await fetch(
    `https://api.tailscale.com/api/v2/tailnet/${encodeURIComponent(tailnet)}/devices?fields=all`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${bearer}`, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    }
  )
  if (!devRes.ok) {
    throw new Error(`Tailscale devices API returned HTTP ${devRes.status}. Verify devices:core:read permission.`)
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

async function upsertVercelSensitiveEnv({
  token,
  projectRef,
  teamId,
  key,
  value,
  includePreviewSecrets = false,
}) {
  const isPlain = PLAIN_KEYS.has(key) || key.startsWith('NEXT_PUBLIC_')
  const envType = isPlain ? 'plain' : 'sensitive'
  const teamQs = teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''
  const teamAmpQs = teamId ? `&teamId=${encodeURIComponent(teamId)}` : ''
  const isProdOnlySecret = envType === 'sensitive' && PRODUCTION_ONLY_SECRET_KEYS.has(key)
  // Vercel /v10/projects/:id/env rejects `sensitive` on `development` target (HTTP 400).
  const targetGroups =
    envType === 'plain'
      ? [['production', 'preview', 'development']]
      : isProdOnlySecret && !includePreviewSecrets
        ? [['production']]
        : [['production'], ['preview']]

  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  const projPath = encodeURIComponent(projectRef)

  for (const target of targetGroups) {
    const res = await fetch(
      `https://api.vercel.com/v10/projects/${projPath}/env?upsert=true${teamAmpQs}`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ key, value, type: envType, target }),
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      }
    )
    const bodyJson = await res.json().catch(() => null)
    const hasBodyConflict =
      Array.isArray(bodyJson?.failed) &&
      bodyJson.failed.length > 0 &&
      bodyJson.failed.every((item) => /CONFLICT|ALREADY_EXISTS/i.test(String(item?.error?.code || '')))
    if (!res.ok || (Array.isArray(bodyJson?.failed) && bodyJson.failed.length > 0)) {
      if (res.status === 400 || res.status === 409 || hasBodyConflict) {
        const listRes = await fetch(`https://api.vercel.com/v9/projects/${projPath}/env${teamQs}`, {
          method: 'GET',
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
        }).catch(() => null)
        const listJson = await listRes?.json().catch(() => null)
        const existing = Array.isArray(listJson?.envs)
          ? listJson.envs.find(
              (e) =>
                e?.id &&
                e.key === key &&
                Array.isArray(e.target) &&
                target.every((t) => e.target.includes(t))
            )
          : null
        if (existing?.id) {
          const patchRes = await fetch(
            `https://api.vercel.com/v9/projects/${projPath}/env/${encodeURIComponent(existing.id)}${teamQs}`,
            {
              method: 'PATCH',
              headers,
              body: JSON.stringify({ value, type: envType, target }),
              redirect: 'error',
              signal: AbortSignal.timeout(10_000),
            }
          )
          if (patchRes.ok) continue
        }
      }
      throw new Error(`Failed to sync '${key}' to Vercel project '${projectRef}' (HTTP ${res.status}).`)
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
  const modeEnv = readEnvFile(join(ROOT, `.env.${activeEnvMode}`))
  const localEnv = readEnvFile(join(ROOT, '.env.local'))
  const modeLocalEnv = readEnvFile(join(ROOT, `.env.${activeEnvMode}.local`))
  const boEnv = readEnvFile(join(ROOT, 'apps', 'backoffice', '.env'))
  const boModeEnv = readEnvFile(join(ROOT, 'apps', 'backoffice', `.env.${activeEnvMode}`))
  const boLocalEnv = readEnvFile(join(ROOT, 'apps', 'backoffice', '.env.local'))
  const boModeLocalEnv = readEnvFile(join(ROOT, 'apps', 'backoffice', `.env.${activeEnvMode}.local`))
  const prodSources = [process.env, boModeLocalEnv, modeLocalEnv, boModeEnv, modeEnv, boEnv, dotEnv]
  const nonProdSources = [
    process.env,
    boModeLocalEnv,
    modeLocalEnv,
    boLocalEnv,
    localEnv,
    boModeEnv,
    modeEnv,
    boEnv,
    dotEnv,
  ]
  const activeSources = useProductionMode ? prodSources : nonProdSources
  const pickFrom = (sources, ...keys) => {
    for (const source of sources) {
      for (const k of keys) {
        const raw = source instanceof Map ? source.get(k) : source[k]
        const val = decodeEscapedDollar(String(raw || '').trim())
        if (val) return val
      }
    }
    return ''
  }
  const pick = (...keys) => pickFrom(activeSources, ...keys)
  const pickNonLoopbackUrl = (...keys) => {
    for (const source of [...activeSources, ...nonProdSources]) {
      for (const k of keys) {
        const raw = source instanceof Map ? source.get(k) : source[k]
        const val = decodeEscapedDollar(String(raw || '').trim())
        if (val && !isLoopbackUrl(val)) return val
      }
    }
    return ''
  }

  const explicitBackofficeUrl = readFlag('--backoffice-url')
  const backofficeUrl =
    explicitBackofficeUrl ||
    (useProductionMode
      ? pickNonLoopbackUrl('NEXT_PUBLIC_BACKOFFICE_URL', 'BACKOFFICE_URL') ||
        (!isLoopbackUrl(DEFAULT_ORIGIN) ? DEFAULT_ORIGIN : '') ||
        pick('NEXT_PUBLIC_BACKOFFICE_URL', 'BACKOFFICE_URL') ||
        DEFAULT_ORIGIN
      : pick('NEXT_PUBLIC_BACKOFFICE_URL', 'BACKOFFICE_URL') || DEFAULT_ORIGIN)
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
      return `${parsed.origin.toLowerCase()}${parsed.pathname.replace(/\/+$/, '')}`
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
      const parsed = JSON.parse(out.trim().split(/\r?\n/).pop() || '{}')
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

  const includePreviewSecrets = args.includes('--include-preview-secrets')
  const syncedVercelKeys = []
  const projectRef = readFlag('--project') || pick('VERCEL_BACKOFFICE_PROJECT_ID', 'VERCEL_PROJECT_ID') || DEFAULT_PROJECT
  const teamId = readFlag('--team') || pick('VERCEL_ORG_ID', 'VERCEL_TEAM_ID')
  if (willSyncVercel) {
    for (const [key, value] of Object.entries(vercelEnvToSync)) {
      if (!value) continue
      await upsertVercelSensitiveEnv({
        token: vercelToken,
        projectRef,
        teamId,
        key,
        value,
        includePreviewSecrets,
      })
      syncedVercelKeys.push(key)
    }
  }

  let liveProbe = null
  if (!dryRun && verifyLive && /^https?:\/\//i.test(backofficeUrl)) {
    const cleanBase = backofficeUrl.replace(/\/+$/, '')
    const healthRes = await fetch(`${cleanBase}/api/health`, {
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null)
    const loginRes = await fetch(`${cleanBase}/login`, {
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
