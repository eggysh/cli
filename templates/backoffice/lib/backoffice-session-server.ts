/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import 'server-only'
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
  closeSync,
  existsSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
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
import { resolveBackofficeOrigin, sanitizeRelativeCallbackPath, SITE_NAME } from './site-config'

export { sanitizeRelativeCallbackPath }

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
  const normSep = (p: string) => (process.platform === 'win32' ? p.replace(/\\/g, '/') : p)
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
  const dockerfilePath = join(rootDir, 'Dockerfile')
  const dockerignorePath = join(rootDir, '.dockerignore')
  if (!existsSync(dockerfilePath) && !existsSync(dockerignorePath)) return
  const realRoot = resolveBackofficeRealWithTail(rootDir)
  const realParent = resolveBackofficeRealWithTail(dirname(storePath))
  const writeDest = join(realParent, basename(storePath))
  const normSep = (p: string) => (process.platform === 'win32' ? p.replace(/\\/g, '/') : p)
  const rel = normSep(relative(realRoot, writeDest))
  if (rel === '' || rel === '.') {
    throw new Error('BACKOFFICE_STAFF_STORE_PATH must not resolve to the repository root.')
  }
  let leafIsSymlink: boolean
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
      `Refusing to write Backoffice staff store inside Docker build context ('${rel}') without a .dockerignore excluding '${rel}' and '${rel}.*'.`
    )
  }
  if (/[\r\n*?[\]\\]/.test(rel) || rel.startsWith('!') || rel.startsWith('#') || rel.trim() !== rel) {
    throw new Error(
      `Refusing to write Backoffice staff store inside Docker build context ('${rel}') because the path cannot be safely excluded in .dockerignore.`
    )
  }
  const rules = readFileSync(dockerignorePath, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
  const isExcludedPair = (exactPat: string, sidecarPat: string): boolean => {
    const exactIdx = rules.lastIndexOf(exactPat)
    const sidecarIdx = rules.lastIndexOf(sidecarPat)
    if (exactIdx < 0 || sidecarIdx < 0) return false
    const earliest = Math.min(exactIdx, sidecarIdx)
    for (let i = earliest + 1; i < rules.length; i += 1) {
      if (rules[i]!.startsWith('!')) return false
    }
    return true
  }
  const covered =
    isExcludedPair(rel, `${rel}.*`) ||
    (basename(rel) === '.eggy-backoffice-staff.json' &&
      (isExcludedPair('**/.eggy-backoffice-staff.json', '**/.eggy-backoffice-staff.json.*') ||
        (rel === '.eggy-backoffice-staff.json' &&
          isExcludedPair('.eggy-backoffice-staff.json', '.eggy-backoffice-staff.json.*'))))
  if (!covered) {
    throw new Error(
      `Refusing to write Backoffice staff store inside Docker build context ('${rel}') because .dockerignore does not exclude '${rel}' and '${rel}.*'.`
    )
  }
}

const WORKSPACE_ROOT = resolveBackofficeWorkspaceRoot(process.cwd())
const STAFF_STORE_PATH = resolve(
  WORKSPACE_ROOT,
  (process.env.BACKOFFICE_STAFF_STORE_PATH ?? '').trim() || '.eggy-backoffice-staff.json'
)
const TELEMETRY_STORE_PATH = join(WORKSPACE_ROOT, '.eggy-platform-telemetry.json')

function readRequestHeaderFirstToken(
  headers: Headers | Record<string, string | string[] | undefined> | undefined,
  name: string
): string {
  if (!headers) return ''
  let raw = ''
  if (typeof (headers as Headers).get === 'function') {
    raw = (headers as Headers).get(name) ?? ''
  } else {
    const rec = headers as Record<string, string | string[] | undefined>
    for (const [k, v] of Object.entries(rec)) {
      if (k.toLowerCase() !== name.toLowerCase()) continue
      raw = Array.isArray(v) ? v[0] ?? '' : v ?? ''
      break
    }
  }
  return raw.split(',')[0]?.trim() ?? ''
}

function isTrustedReverseProxyEnv(): boolean {
  return (
    process.env.TRUST_PROXY === '1' ||
    process.env.VERCEL === '1' ||
    process.env.TRUST_CLOUDFLARE_PROXY === '1' ||
    process.env.TRUST_FLY_PROXY === '1' ||
    Boolean(process.env.FLY_APP_NAME)
  )
}

export function resolveTrustedBackofficeRequestOrigin(
  requestOrUrl:
    | Request
    | { url: string; headers?: Headers | Record<string, string | string[] | undefined> }
    | string
): string {
  const canonicalOrigin = new URL(resolveBackofficeOrigin()).origin
  if (process.env.NODE_ENV === 'production') {
    return canonicalOrigin
  }
  const rawUrl = typeof requestOrUrl === 'string' ? requestOrUrl : requestOrUrl.url
  try {
    const parsed = new URL(rawUrl)
    const h = parsed.hostname.toLowerCase()
    if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]') {
      return parsed.origin
    }
  } catch {
    // Fall back to configured canonical Backoffice origin
  }
  return canonicalOrigin
}

export function resolveWebAuthnPublicUrl(
  requestOrUrl:
    | Request
    | { url: string; headers?: Headers | Record<string, string | string[] | undefined> }
    | string
): { origin: string; rpId: string } {
  const rawUrl = typeof requestOrUrl === 'string' ? requestOrUrl : requestOrUrl.url
  const headers = typeof requestOrUrl === 'string' ? undefined : requestOrUrl.headers
  let reqParsed = new URL(rawUrl)
  if (headers && isTrustedReverseProxyEnv()) {
    const fwdProto = readRequestHeaderFirstToken(headers, 'x-forwarded-proto').toLowerCase()
    const fwdHost =
      readRequestHeaderFirstToken(headers, 'x-forwarded-host') ||
      readRequestHeaderFirstToken(headers, 'host')
    if (
      (fwdProto === 'https' || fwdProto === 'http') &&
      fwdHost &&
      /^[A-Za-z0-9._:[\]-]+$/.test(fwdHost)
    ) {
      try {
        reqParsed = new URL(`${fwdProto}://${fwdHost}`)
      } catch {
        // Keep parsed request URL on malformed forwarded header
      }
    }
  }
  const reqHost = reqParsed.hostname.toLowerCase()
  const isLocalHost =
    reqHost === 'localhost' ||
    reqHost === '127.0.0.1' ||
    reqHost === '::1' ||
    reqHost === '[::1]'
  if (isLocalHost && process.env.NODE_ENV !== 'production') {
    return { origin: reqParsed.origin, rpId: reqHost === '[::1]' ? 'localhost' : reqHost }
  }
  const canonicalParsed = new URL(resolveBackofficeOrigin())
  const canonicalHost = canonicalParsed.hostname.toLowerCase()
  if (reqParsed.protocol !== 'https:' || reqHost !== canonicalHost) {
    throw new Error('WebAuthn origin does not match configured Backoffice RP domain.')
  }
  return { origin: reqParsed.origin, rpId: canonicalHost }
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
  coseAlgorithm?: number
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
  sessionVersion: number
  lastUsedTotpStep?: number | null
  totpIssuer: string
  passkeys: Array<{
    id: string
    label: string
    createdAt: string
    credentialId?: string
    publicKeySpkiBase64?: string
    coseAlgorithm?: number
    signCount?: number
  }>
  totpEnabled: boolean
  totpSecretHex: string
  recoveryCodeHashes: string[]
  phoneE164: string
  telegramChatId?: string | null
  verifiedPhoneChannels: PhoneOtpChannel[]
  createdAt: string
}

interface ActiveBackofficeSessionMeta {
  sid: string
  staffId: string
  createdAt: string
  expiresAt: string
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
    sessionVersion:
      typeof parsed.sessionVersion === 'number' &&
      Number.isInteger(parsed.sessionVersion) &&
      parsed.sessionVersion >= 1
        ? parsed.sessionVersion
        : 1,
    lastUsedTotpStep:
      typeof parsed.lastUsedTotpStep === 'number' && Number.isInteger(parsed.lastUsedTotpStep)
        ? parsed.lastUsedTotpStep
        : null,
    totpIssuer: parsed.totpIssuer || BACKOFFICE_TOTP_ISSUER,
    passkeys: Array.isArray(parsed.passkeys) ? parsed.passkeys : [],
    totpEnabled: Boolean(parsed.totpEnabled),
    totpSecretHex: parsed.totpSecretHex || generateTotpSecretHex(),
    recoveryCodeHashes: Array.isArray(parsed.recoveryCodeHashes)
      ? parsed.recoveryCodeHashes
      : [],
    phoneE164: parsed.phoneE164 || '',
    telegramChatId:
      typeof parsed.telegramChatId === 'string' && /^-?\d{5,20}$/.test(parsed.telegramChatId.trim())
        ? parsed.telegramChatId.trim()
        : null,
    verifiedPhoneChannels: Array.isArray(parsed.verifiedPhoneChannels)
      ? parsed.verifiedPhoneChannels
      : [],
    createdAt: parsed.createdAt || new Date().toISOString(),
  }
}

function normalizeStaffRecordList(
  rawList: Partial<StaffAccountRecord>[],
  reservedIds?: Iterable<string>,
  excludedExplicitIds?: Iterable<string>
): StaffAccountRecord[] {
  const usedIds = new Set<string>()
  const excludedSet = new Set<string>()
  if (reservedIds) {
    for (const id of reservedIds) {
      if (typeof id === 'string' && id.trim()) usedIds.add(id.trim())
    }
  }
  if (excludedExplicitIds) {
    for (const id of excludedExplicitIds) {
      if (typeof id === 'string' && id.trim()) {
        usedIds.add(id.trim())
        excludedSet.add(id.trim())
      }
    }
  }
  for (const item of rawList) {
    if (item && typeof item === 'object' && typeof item.id === 'string' && item.id.trim()) {
      usedIds.add(item.id.trim())
    }
  }
  let nextNum = 1
  const allocateFallbackId = (): string => {
    while (usedIds.has(`bo_staff_${nextNum}`)) {
      nextNum += 1
    }
    const id = `bo_staff_${nextNum}`
    nextNum += 1
    usedIds.add(id)
    return id
  }
  const seenExplicitIds = new Set<string>()
  const out: StaffAccountRecord[] = []
  for (const item of rawList) {
    if (!item?.email || !item?.passwordHash) continue
    const explicitId = typeof item.id === 'string' ? item.id.trim() : ''
    if (explicitId && excludedSet.has(explicitId)) continue
    const chosenId = explicitId && !seenExplicitIds.has(explicitId) ? explicitId : allocateFallbackId()
    if (explicitId) seenExplicitIds.add(explicitId)
    out.push(normalizeStaffRecord({ ...item, id: chosenId }, chosenId))
  }
  return out
}

function loadOrInitStaffAccounts(): StaffAccountRecord[] {
  if (existsSync(STAFF_STORE_PATH)) {
    try {
      const parsed = JSON.parse(readFileSync(STAFF_STORE_PATH, 'utf8')) as
        | Partial<StaffAccountRecord>
        | { staff?: Partial<StaffAccountRecord>[]; removedStaffIds?: unknown[] }
        | Partial<StaffAccountRecord>[]
      if (Array.isArray(parsed)) {
        const list = normalizeStaffRecordList(parsed)
        if (list.length > 0) return list
      } else if (parsed && typeof parsed === 'object' && 'staff' in parsed && Array.isArray(parsed.staff)) {
        const removed = Array.isArray(parsed.removedStaffIds)
          ? parsed.removedStaffIds.filter(
              (id): id is string => typeof id === 'string' && Boolean(id.trim())
            )
          : []
        const removedSet = new Set(removed.map((id) => id.trim()))
        const list = normalizeStaffRecordList(parsed.staff, removedSet, removedSet).filter(
          (s) => !removedSet.has(s.id)
        )
        if (list.length > 0) return list
      } else if (parsed && typeof parsed === 'object' && 'email' in parsed && parsed.email && parsed.passwordHash) {
        return [normalizeStaffRecord(parsed)]
      }
    } catch {
      // Fallback to isolated in-memory bootstrap account when file is unreadable
    }
  }
  const envBootstrapOwner = resolveConfiguredEnvBootstrapOwner()
  if (envBootstrapOwner) return [envBootstrapOwner]
  return [normalizeStaffRecord({})]
}

function resolveConfiguredEnvBootstrapOwner(): StaffAccountRecord | null {
  const envOwnerEmail = (process.env.BACKOFFICE_OWNER_EMAIL || String(process.env.BACKOFFICE_SUPERADMIN_EMAILS ?? '').split(',')[0] || '').trim().toLowerCase()
  const envPasswordHash = String(process.env.BACKOFFICE_OWNER_PASSWORD_HASH ?? '').trim().replace(/\\\$/g, '$')
  const envTotpSecret = String(process.env.BACKOFFICE_OWNER_TOTP_SECRET_HEX ?? '').trim()
  if (!envOwnerEmail && !envPasswordHash.startsWith('scrypt$')) return null
  return normalizeStaffRecord({
    email: envOwnerEmail || 'ops@acme.example',
    ...(envPasswordHash.startsWith('scrypt$') ? { passwordHash: envPasswordHash } : {}),
    ...(envTotpSecret ? { totpSecretHex: envTotpSecret } : {}),
  })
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

function applySerializedStaffSnapshot(rawParsed: unknown, strict = false): void {
  const isLegacyArray = Array.isArray(rawParsed)
  const normalizedInput = isLegacyArray ? { staff: rawParsed } : rawParsed
  if (!normalizedInput || typeof normalizedInput !== 'object') return
  const obj = normalizedInput as {
    staff?: Partial<StaffAccountRecord>[]
    removedStaffIds?: string[]
    revokedStaffBefore?: Record<string, number>
    revokedSessionIds?: string[]
  }
  if (Array.isArray(obj.removedStaffIds)) {
    removedStaffIds.clear()
    for (const id of obj.removedStaffIds) {
      if (typeof id === 'string' && id.trim()) removedStaffIds.add(id.trim())
    }
  }
  if (Array.isArray(obj.staff)) {
    const loadedStaff = normalizeStaffRecordList(obj.staff, removedStaffIds, removedStaffIds).filter(
      (s) => !removedStaffIds.has(s.id)
    )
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
  let mfaSource = obj as {
    consumedMfaChallenges?: Record<string, unknown>
    consumedRecoveryReceipts?: Record<
      string,
      { staffId?: unknown; codeHash?: unknown; sid?: unknown; expiresAtMs?: unknown }
    >
    usedPasswordResetJtis?: Record<string, unknown>
  }
  if (
    mfaSource.consumedMfaChallenges === undefined &&
    mfaSource.consumedRecoveryReceipts === undefined &&
    mfaSource.usedPasswordResetJtis === undefined &&
    existsSync(`${STAFF_STORE_PATH}.mfa.json`)
  ) {
    try {
      const legacyMfa = JSON.parse(readFileSync(`${STAFF_STORE_PATH}.mfa.json`, 'utf8')) as unknown
      if (!legacyMfa || typeof legacyMfa !== 'object' || Array.isArray(legacyMfa)) {
        throw new Error('Invalid legacy MFA replay sidecar format.')
      }
      mfaSource = legacyMfa as typeof mfaSource
    } catch (mfaErr) {
      if (strict) {
        throw new Error('Unable to read legacy Backoffice MFA replay sidecar from disk.', { cause: mfaErr })
      }
    }
  }
  const rawConsumedMfa = mfaSource.consumedMfaChallenges
  if (rawConsumedMfa && typeof rawConsumedMfa === 'object') {
    for (const [chalId, rawExp] of Object.entries(rawConsumedMfa)) {
      if (chalId && typeof rawExp === 'number' && Number.isFinite(rawExp) && rawExp > nowMs) {
        const prev = consumedMfaChallenges.get(chalId) ?? 0
        if (rawExp > prev) consumedMfaChallenges.set(chalId, rawExp)
      }
    }
  }
  const rawReceipts = mfaSource.consumedRecoveryReceipts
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
  const rawResetJtis = mfaSource.usedPasswordResetJtis
  if (rawResetJtis && typeof rawResetJtis === 'object') {
    for (const [jti, rawExp] of Object.entries(rawResetJtis)) {
      if (jti && typeof rawExp === 'number' && Number.isFinite(rawExp) && rawExp > nowMs) {
        const prev = usedPasswordResetJtis.get(jti) ?? 0
        if (rawExp > prev) usedPasswordResetJtis.set(jti, rawExp)
      }
    }
  }
  let rawWebauthn = (obj as { webauthnPasskeys?: Record<string, unknown> }).webauthnPasskeys
  if (rawWebauthn === undefined && existsSync(`${STAFF_STORE_PATH}.webauthn.json`)) {
    try {
      const legacyWa = JSON.parse(readFileSync(`${STAFF_STORE_PATH}.webauthn.json`, 'utf8')) as unknown
      if (!legacyWa || typeof legacyWa !== 'object' || Array.isArray(legacyWa)) {
        throw new Error('Invalid legacy WebAuthn sidecar format.')
      }
      rawWebauthn = legacyWa as Record<string, unknown>
    } catch (waErr) {
      if (strict) {
        throw new Error('Unable to read legacy Backoffice WebAuthn sidecar from disk.', { cause: waErr })
      }
    }
  }
  if (rawWebauthn && typeof rawWebauthn === 'object' && !Array.isArray(rawWebauthn)) {
    staffWebauthnPasskeys.clear()
    for (const [staffId, rawList] of Object.entries(rawWebauthn)) {
      if (!staffId || removedStaffIds.has(staffId)) continue
      const normalized = normalizeWebauthnPasskeyList(rawList)
      if (normalized.length > 0) staffWebauthnPasskeys.set(staffId, normalized)
    }
  }
  evictRevokedLocalSessions()
}

function resolveValidatedUpstashRestUrl(): string {
  const raw = (process.env.UPSTASH_REDIS_REST_URL ?? '').trim().replace(/\/+$/, '')
  const tok = (process.env.UPSTASH_REDIS_REST_TOKEN ?? '').trim()
  if (!raw || !tok) return ''
  let parsed: URL
  try {
    parsed = new URL(raw)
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
  return raw
}

function hasUpstashStaffStore(): boolean {
  return Boolean(resolveValidatedUpstashRestUrl())
}

export function isEphemeralVercelProductionStaffStore(): boolean {
  return (
    process.env.NODE_ENV === 'production' &&
    process.env.VERCEL === '1' &&
    !hasUpstashStaffStore() &&
    process.env.BACKOFFICE_ALLOW_EPHEMERAL_VERCEL_STORE !== '1'
  )
}

function hasDurableStaffStore(): boolean {
  if (isEphemeralVercelProductionStaffStore()) return false
  return hasUpstashStaffStore() || staffStoreWritable || existsSync(STAFF_STORE_PATH)
}

export function computeStaffTotpFactorTag(
  account: Pick<StaffAccountRecord, 'id' | 'totpEnabled' | 'totpSecretHex'>
): string {
  const cleanSecret = account.totpSecretHex.trim()
  if (!account.totpEnabled || !cleanSecret) return '0'
  return createHmac('sha256', resolveBackofficeSecret())
    .update(`bo_totp_factor:${account.id}:${cleanSecret}`)
    .digest('hex')
    .slice(0, 16)
}

function computeStaffCredTag(account: StaffAccountRecord): string {
  return createHmac('sha256', resolveBackofficeSecret())
    .update(
      `${account.id}:${account.passwordHash}:${account.role}:${account.sessionVersion ?? 1}:${computeStaffTotpFactorTag(account)}`
    )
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
  if (!hasUpstashStaffStore() || commands.length === 0) {
    return { ok: false, results: [] }
  }
  try {
    const base = process.env.UPSTASH_REDIS_REST_URL!.trim().replace(/\/+$/, '')
    const res = await fetch(`${base}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN!.trim()}`,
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

const STAFF_MUTATION_LUA = `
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
  local cleaned = string.gsub(encoded, escapedPattern, '[]')
  return cleaned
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

if not checkType(accountsKey, 'hash') or not checkType(removedKey, 'set') or not checkType(revokedBeforeKey, 'hash') or not checkType(revokedSidsKey, 'set') then
  return redis.error_reply('ERR_STAFF_STORE_KEY_TYPE_MISMATCH')
end

local op = ARGV[1]
local staffId = ARGV[2]
local payload = ARGV[3]
local cutoffMs = ARGV[4]
local emailCheck = ARGV[5]

local function isBootstrapOwnerTombstoned(bootId, bootEmailOrJson)
  if not bootId or bootId == '' or redis.call('SISMEMBER', removedKey, bootId) == 1 then return true end
  local bootEmail = bootEmailOrJson or ''
  if string.sub(bootEmail, 1, 1) == '{' then
    local okB, bRec = pcall(cjson.decode, bootEmail)
    bootEmail = (okB and type(bRec) == 'table' and type(bRec['email']) == 'string') and bRec['email'] or ''
  end
  if bootEmail ~= '' and redis.call('SISMEMBER', removedKey, 'email:' .. string.lower(bootEmail)) == 1 then return true end
  local members, attributed = redis.call('SMEMBERS', removedKey), {}
  for _, m in ipairs(members) do
    local slot = string.match(m, '^id_email:(bo_owner_%d+):')
    if slot then attributed[slot] = true end
  end
  for _, m in ipairs(members) do
    if string.match(m, '^bo_owner_%d+$') and not attributed[m] then return true end
  end
  return false
end

local function verifyActorAndResolveRole(fallbackRole, actorId, actorHash, actorStoredRole, actorAllowSuper, actorSid, actorIssuedRaw, bootstrapOwnerId, bootstrapBaselineRaw)
  if not actorId or actorId == '' then
    if fallbackRole ~= 'admin' and fallbackRole ~= 'superadmin' then
      return false, 'ERR_AUTH_STALE'
    end
    return true, fallbackRole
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
      if not okBase or type(baseRec) ~= 'table' or isBootstrapOwnerTombstoned(bootstrapOwnerId, type(baseRec['email']) == 'string' and baseRec['email'] or '') then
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
  if emailCheck and emailCheck ~= '' then redis.call('SREM', removedKey, 'email:' .. string.lower(emailCheck)) end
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
  elseif bootstrapId ~= '' and staffId == bootstrapId and bootstrapBaselineJson ~= '' and not isBootstrapOwnerTombstoned(bootstrapId, bootstrapBaselineJson) then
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
      if bootstrapId ~= '' and not bootstrapInHash and bootstrapId ~= staffId and not isBootstrapOwnerTombstoned(bootstrapId, bootstrapBaselineJson) then
        remainingAdmins = remainingAdmins + 1
      end
      if remainingAdmins < 1 then
        return redis.error_reply('ERR_CANNOT_REMOVE_LAST_ADMIN')
      end
    end
  end
  if patchMode == 'replace_totp' then
    liveRec['totpEnabled'] = incomingRec['totpEnabled']
    liveRec['totpSecretHex'] = incomingRec['totpSecretHex']
    liveRec['recoveryCodeHashes'] = incomingRec['recoveryCodeHashes']
    liveRec['sessionVersion'] = (tonumber(liveRec['sessionVersion']) or 1) + 1
  elseif patchMode == 'replace_password' then
    liveRec['passwordHash'] = incomingRec['passwordHash']
    liveRec['mustChangePassword'] = incomingRec['mustChangePassword']
    liveRec['sessionVersion'] = (tonumber(liveRec['sessionVersion']) or 1) + 1
  elseif patchMode == 'replace_role' then
    liveRec['role'] = incomingRec['role']
    liveRec['sessionVersion'] = (tonumber(liveRec['sessionVersion']) or 1) + 1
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
  if cutoffMs and cutoffMs ~= '' then
    redis.call('HSET', revokedBeforeKey, staffId, cutoffMs)
  end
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
  if expectedHash ~= '' and (liveRec['passwordHash'] ~= expectedHash or (expectedRole ~= '' and liveRec['role'] ~= expectedRole)) then
    return redis.error_reply('ERR_PASSKEY_AUTH_STALE')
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
  table.insert(liveWebauthn, newEntry)
  local encodedWa = encodeCleanArray(liveWebauthn, '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__')
  redis.call('HSET', webauthnKey, staffId, encodedWa)
  return encodedWa
elseif op == 'remove_passkey' then
  if redis.call('SISMEMBER', removedKey, staffId) == 1 then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local webauthnKey = KEYS[5]
  if not webauthnKey or webauthnKey == '' or not checkType(webauthnKey, 'hash') then
    return redis.error_reply('ERR_STAFF_STORE_KEY_TYPE_MISMATCH')
  end
  local targetId = ARGV[5] or ''
  local rawWa = redis.call('HGET', webauthnKey, staffId)
  local nextList = {}
  if rawWa and rawWa ~= '' then
    local okWa, list = pcall(cjson.decode, rawWa)
    if okWa and type(list) == 'table' then
      for _, pk in ipairs(list) do
        if type(pk) == 'table' and pk['id'] ~= targetId and pk['credentialId'] ~= targetId then
          table.insert(nextList, pk)
        end
      end
    end
  end
  local encodedWa = encodeCleanArray(nextList, '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__')
  redis.call('HSET', webauthnKey, staffId, encodedWa)
  local rawAcc = redis.call('HGET', accountsKey, staffId)
  local liveRec = nil
  if rawAcc and rawAcc ~= '' then
    local okAcc, parsedAcc = pcall(cjson.decode, rawAcc)
    if not okAcc or type(parsedAcc) ~= 'table' then
      return redis.error_reply('ERR_STAFF_RECORD_CORRUPT')
    end
    liveRec = parsedAcc
  else
    local bootId = ARGV[6] or ''
    local bootEmail = ARGV[7] or ''
    if bootId == '' or staffId ~= bootId or not payload or payload == '' or isBootstrapOwnerTombstoned(bootId, bootEmail) then
      return redis.error_reply('ERR_STAFF_NOT_FOUND')
    end
    local okBoot, parsedBoot = pcall(cjson.decode, payload)
    if not okBoot or type(parsedBoot) ~= 'table' or parsedBoot['id'] ~= bootId or type(parsedBoot['email']) ~= 'string' or string.lower(parsedBoot['email']) ~= bootEmail or type(parsedBoot['passwordHash']) ~= 'string' or parsedBoot['passwordHash'] == '' then
      return redis.error_reply('ERR_STAFF_NOT_FOUND')
    end
    liveRec = parsedBoot
  end
  if type(liveRec['passkeys']) == 'table' then
    local nextLegacy = {}
    local removedLegacy = false
    for _, pk in ipairs(liveRec['passkeys']) do
      if type(pk) == 'table' and (pk['id'] == targetId or pk['credentialId'] == targetId) then
        removedLegacy = true
      else
        table.insert(nextLegacy, pk)
      end
    end
    if removedLegacy then
      liveRec['passkeys'] = nextLegacy
      redis.call('HSET', accountsKey, staffId, encodeCleanStaffRecord(liveRec, '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__'))
    end
  end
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
          end
          local encodedWa = encodeCleanArray(list, '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__')
          redis.call('HSET', webauthnKey, staffId, encodedWa)
          return encodedWa
        end
      end
    end
  end
  local raw = redis.call('HGET', accountsKey, staffId)
  if (not raw or raw == '') and payload and payload ~= '' then
    raw = payload
  end
  if not raw or raw == '' then
    return redis.error_reply('ERR_PASSKEY_NOT_FOUND')
  end
  local okLive, liveRec = pcall(cjson.decode, raw)
  if not okLive or type(liveRec) ~= 'table' then
    return redis.error_reply('ERR_STAFF_RECORD_CORRUPT')
  end
  local legacyList = type(liveRec['passkeys']) == 'table' and liveRec['passkeys'] or {}
  local foundLegacy = false
  for _, pk in ipairs(legacyList) do
    if type(pk) == 'table' and pk['credentialId'] == targetCredId then
      foundLegacy = true
      local curCount = tonumber(pk['signCount']) or 0
      if curCount > 0 and nextCount <= curCount then
        return redis.error_reply('ERR_PASSKEY_SIGN_COUNT_STALE')
      end
      if nextCount > curCount then
        pk['signCount'] = nextCount
      end
      break
    end
  end
  if not foundLegacy then
    return redis.error_reply('ERR_PASSKEY_NOT_FOUND')
  end
  local finalPayload = encodeCleanStaffRecord(liveRec, '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__')
  redis.call('HSET', accountsKey, staffId, finalPayload)
  return finalPayload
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
  local targetTelegramChatId = ARGV[12] or ''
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
    return redis.error_reply('ERR_ENROLL_AUTH_STALE')
  end
  if authSid ~= '' and redis.call('SISMEMBER', revokedSidsKey, authSid) == 1 then
    return redis.error_reply('ERR_ENROLL_AUTH_STALE')
  end
  local curCutoff = tonumber(redis.call('HGET', revokedBeforeKey, staffId)) or 0
  if authIssued > 0 and authIssued <= curCutoff then
    return redis.error_reply('ERR_ENROLL_AUTH_STALE')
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
    if targetChannel ~= 'telegram' then
      liveRec['telegramChatId'] = cjson.null
    end
  end
  if targetChannel == 'telegram' then
    liveRec['telegramChatId'] = targetTelegramChatId ~= '' and targetTelegramChatId or cjson.null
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
  local livePhone = type(liveRec['phoneE164']) == 'string' and liveRec['phoneE164'] or ''
  if expectedPhone == '' or livePhone == expectedPhone then
    local liveChannels = type(liveRec['verifiedPhoneChannels']) == 'table' and liveRec['verifiedPhoneChannels'] or {}
    local nextChannels = {}
    for _, ch in ipairs(liveChannels) do
      if ch ~= targetChannel then
        table.insert(nextChannels, ch)
      end
    end
    liveRec['verifiedPhoneChannels'] = nextChannels
    if targetChannel == 'telegram' then
      liveRec['telegramChatId'] = cjson.null
    end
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
  liveRec['sessionVersion'] = (tonumber(liveRec['sessionVersion']) or 1) + 1
  local finalPayload = encodeCleanStaffRecord(liveRec, '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__')
  redis.call('SET', usedKey, '1', 'EX', usedTtl)
  redis.call('HSET', accountsKey, staffId, finalPayload)
  if cutoffMs and cutoffMs ~= '' then
    redis.call('HSET', revokedBeforeKey, staffId, cutoffMs)
  end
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
    if redis.call('HEXISTS', accountsKey, bootstrapId) == 0 and not isBootstrapOwnerTombstoned(bootstrapId, ARGV[13] or '') then
      bootstrapActiveOutsideHash = true
      activeCount = activeCount + 1
    end
  end
  local targetActive = targetInHash or (bootstrapActiveOutsideHash and staffId == bootstrapId)
  if not targetActive then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local targetRole, targetEmail = '', ''
  if targetInHash then
    local okT, tRec = pcall(cjson.decode, targetRaw)
    if okT and type(tRec) == 'table' then
      if type(tRec['role']) == 'string' then targetRole = tRec['role'] end
      if type(tRec['email']) == 'string' then targetEmail = string.lower(tRec['email']) end
    end
  elseif bootstrapActiveOutsideHash and staffId == bootstrapId then
    targetRole = 'superadmin'
    if ARGV[13] and ARGV[13] ~= '' then
      local okB, bRec = pcall(cjson.decode, ARGV[13])
      if okB and type(bRec) == 'table' and type(bRec['email']) == 'string' then targetEmail = string.lower(bRec['email']) end
    end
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
  if targetEmail ~= '' then redis.call('SADD', removedKey, 'email:' .. targetEmail, 'id_email:' .. staffId .. ':' .. targetEmail) end
  if cutoffMs and cutoffMs ~= '' then
    redis.call('HSET', revokedBeforeKey, staffId, cutoffMs)
  end
elseif op == 'consume_totp_challenge' then
  if redis.call('SISMEMBER', removedKey, staffId) == 1 then
    return redis.error_reply('ERR_STAFF_NOT_FOUND')
  end
  local expectedHash = ARGV[5] or ''
  local expectedRole = ARGV[6] or ''
  local chalIssued = tonumber(ARGV[7]) or 0
  local consumedTtl = tonumber(ARGV[8]) or 3600
  local matchedStep = tonumber(ARGV[9])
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
  local curCutoff = tonumber(redis.call('HGET', revokedBeforeKey, staffId)) or 0
  if chalIssued > 0 and chalIssued <= curCutoff then
    return redis.error_reply('ERR_MFA_AUTH_STALE')
  end
  local prevStep = tonumber(liveRec['lastUsedTotpStep']) or -1
  if matchedStep and matchedStep >= 0 and matchedStep <= prevStep then
    return redis.error_reply('ERR_CHALLENGE_REPLAY')
  end
  if not consumedKey or consumedKey == '' or not redis.call('SET', consumedKey, '1', 'EX', consumedTtl, 'NX') then
    return redis.error_reply('ERR_CHALLENGE_REPLAY')
  end
  if matchedStep and matchedStep >= 0 then
    liveRec['lastUsedTotpStep'] = matchedStep
    local encodedStaff = encodeCleanStaffRecord(liveRec, '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__')
    redis.call('HSET', accountsKey, staffId, encodedStaff)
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
  if chalIssued > 0 and chalIssued <= curCutoff then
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
  if chalIssued > 0 and chalIssued <= curCutoff then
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
  if cutoffMs and cutoffMs ~= '' then
    redis.call('HSET', revokedBeforeKey, staffId, cutoffMs)
  end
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
`

const STAFF_MIGRATE_LEGACY_LUA = `
local accountsKey = KEYS[1]
local removedKey = KEYS[2]
local revokedBeforeKey = KEYS[3]
local revokedSidsKey = KEYS[4]
local legacyKey = KEYS[5]

local function encodeCleanStaffRecord(rec, emptySentinel)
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

if redis.call('EXISTS', legacyKey) == 0 then
  return 'ALREADY_MIGRATED'
end

local ok, data = pcall(cjson.decode, ARGV[1])
if not ok or type(data) ~= 'table' then
  return redis.error_reply('ERR_INVALID_LEGACY_MIGRATION_PAYLOAD')
end

if type(data['staff']) == 'table' then
  for _, rec in ipairs(data['staff']) do
    if type(rec) == 'table' and type(rec['id']) == 'string' and rec['id'] ~= '' then
      local id = rec['id']
      if redis.call('SISMEMBER', removedKey, id) == 0 and redis.call('HEXISTS', accountsKey, id) == 0 then
        redis.call('HSET', accountsKey, id, encodeCleanStaffRecord(rec, '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__'))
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
`

const STAFF_MFA_ATTEMPT_LUA = `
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
`

const STAFF_OTP_SEND_LUA = `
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
`

const STAFF_MFA_CONSUME_CHALLENGE_LUA = `
local consumedKey = KEYS[1]
local ttlSec = tonumber(ARGV[1]) or 360
if redis.call('SET', consumedKey, '1', 'EX', ttlSec, 'NX') then
  return 'CONSUMED'
end
return 'REPLAY'
`

const STAFF_CHECK_RECOVERY_RECEIPT_LUA = `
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
`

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
  const script = options?.script ?? STAFF_MUTATION_LUA
  const keys = options?.keys ?? [
    'bo:staff:accounts',
    'bo:staff:removed_ids',
    'bo:staff:revoked_before',
    'bo:staff:revoked_sids',
  ]
  try {
    const base = process.env.UPSTASH_REDIS_REST_URL!.trim().replace(/\/+$/, '')
    const res = await fetch(base, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN!.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(['EVAL', script, String(keys.length), ...keys, ...argv]),
      redirect: 'error',
      signal: AbortSignal.timeout(4_000),
    })
    const parsed = (await res.json().catch(() => null)) as { result?: unknown; error?: string } | null
    if (!res.ok || parsed?.error) {
      return { ok: false, error: parsed?.error || `http_${res.status}`, uncertain: res.status >= 500 }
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
        id: typeof rec.id === 'string' && rec.id ? rec.id : `pk_${randomUUID().slice(0, 10)}`,
        label: typeof rec.label === 'string' && rec.label ? rec.label : 'Backoffice Passkey',
        createdAt:
          typeof rec.createdAt === 'string' && rec.createdAt ? rec.createdAt : new Date().toISOString(),
        credentialId: rec.credentialId!,
        publicKeySpkiBase64: rec.publicKeySpkiBase64!,
        ...(typeof rec.coseAlgorithm === 'number' && Number.isFinite(rec.coseAlgorithm)
          ? { coseAlgorithm: rec.coseAlgorithm }
          : {}),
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

export async function ensureStaffStateHydrated(): Promise<void> {
  if (!hasUpstashStaffStore()) {
    const isStrictDurable = Boolean(
      process.env.NODE_ENV === 'production' || Boolean(process.env.BACKOFFICE_OWNER_PASSWORD_HASH?.trim())
    )
    if (existsSync(STAFF_STORE_PATH)) {
      try {
        const parsed = JSON.parse(readFileSync(STAFF_STORE_PATH, 'utf8')) as unknown
        applySerializedStaffSnapshot(parsed, isStrictDurable)
      } catch (err) {
        if (isStrictDurable) {
          throw new Error('Unable to read Backoffice staff store from disk.', { cause: err })
        }
      }
    } else if (existsSync(`${STAFF_STORE_PATH}.webauthn.json`) || existsSync(`${STAFF_STORE_PATH}.mfa.json`)) {
      applySerializedStaffSnapshot({}, isStrictDurable)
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
    try {
      const legacy = JSON.parse(legacyRaw) as
        | Partial<StaffAccountRecord>[]
        | {
            staff?: Partial<StaffAccountRecord>[]
            removedStaffIds?: unknown[]
            revokedStaffBefore?: Record<string, number>
            revokedSessionIds?: string[]
          }
      const rawLegacyList = Array.isArray(legacy)
        ? legacy
        : Array.isArray(legacy?.staff)
          ? legacy.staff
          : []
      const legacyRemoved =
        !Array.isArray(legacy) && Array.isArray(legacy?.removedStaffIds)
          ? legacy.removedStaffIds.filter(
              (id): id is string => typeof id === 'string' && Boolean(id.trim())
            )
          : []
      const legacyExcluded = [
        ...Object.keys(accountsMap),
        ...removedList,
        ...legacyRemoved.map((id) => id.trim()),
      ]
      const legacyStaff = normalizeStaffRecordList(rawLegacyList, legacyExcluded, legacyExcluded)
      const legacyObj = Array.isArray(legacy) ? {} : legacy
      const legacyRevokedBefore: Record<string, number> = {}
      if (legacyObj.revokedStaffBefore && typeof legacyObj.revokedStaffBefore === 'object') {
        for (const [staffId, ts] of Object.entries(legacyObj.revokedStaffBefore)) {
          if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
            legacyRevokedBefore[staffId] = ts
          }
        }
      }
      const legacyRevokedSids = Array.isArray(legacyObj.revokedSessionIds)
        ? legacyObj.revokedSessionIds.filter((s): s is string => typeof s === 'string' && s.length > 0)
        : []
      const migRes = await runUpstashEval(
        [
          JSON.stringify({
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
      if (migRes.ok) {
        const refreshed = await runUpstashPipeline([
          ['HGETALL', 'bo:staff:accounts'],
          ['SMEMBERS', 'bo:staff:removed_ids'],
          ['HGETALL', 'bo:staff:revoked_before'],
          ['SMEMBERS', 'bo:staff:revoked_sids'],
          ['HGETALL', 'bo:staff:webauthn_passkeys'],
        ])
        if (refreshed.ok) {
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
    } catch {
      // Ignore malformed legacy snapshot
    }
  }

  for (const id of removedList) removedStaffIds.add(id)

  const hydratedFromRedis: StaffAccountRecord[] = []
  for (const [id, rawJson] of Object.entries(accountsMap)) {
    if (removedStaffIds.has(id)) continue
    try {
      const parsed = JSON.parse(rawJson) as Partial<StaffAccountRecord>
      if (!parsed?.email || !parsed?.passwordHash) continue
      const normalized = normalizeStaffRecord({ ...parsed, id }, id)
      const existingIdx = hydratedFromRedis.findIndex((s) => s.id === normalized.id)
      if (existingIdx >= 0) hydratedFromRedis[existingIdx] = normalized
      else hydratedFromRedis.push(normalized)
    } catch {
      // Ignore malformed Redis staff entry
    }
  }
  // Fail closed when env-owner ID/email was removed or an unattributed legacy bo_owner_* tombstone exists;
  // operator recovery: run `pnpm backoffice:bootstrap --email <owner-email>` to provision a durable Redis owner record.
  if (hydratedFromRedis.length > 0) {
    const envOwner = resolveConfiguredEnvBootstrapOwner()
    let ownerTombstoned = envOwner !== null && (removedStaffIds.has(envOwner.id) || removedStaffIds.has(`email:${envOwner.email}`))
    if (envOwner && !ownerTombstoned) {
      const attributedSlots = new Set<string>()
      for (const entry of removedStaffIds) { const m = /^id_email:(bo_owner_\d+):/.exec(entry); if (m?.[1]) attributedSlots.add(m[1]) }
      for (const entry of removedStaffIds) { if (/^bo_owner_\d+$/.test(entry) && !attributedSlots.has(entry)) { ownerTombstoned = true; break } }
    }
    const shouldPreserveEnvOwner = envOwner !== null && !ownerTombstoned && !hydratedFromRedis.some((s) => s.id === envOwner.id || s.email === envOwner.email)
    const preservedEnvOwner = shouldPreserveEnvOwner ? (staffAccounts.find((s) => s.id === envOwner.id && s.email === envOwner.email) ?? envOwner) : null
    staffAccounts.splice(0, staffAccounts.length, ...(preservedEnvOwner ? [preservedEnvOwner, ...hydratedFromRedis] : hydratedFromRedis))
  }
  if (removedStaffIds.size > 0 && staffAccounts.length > 1) {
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
  for (const staffId of staffWebauthnPasskeys.keys()) {
    if (removedStaffIds.has(staffId)) staffWebauthnPasskeys.delete(staffId)
  }
  return `${JSON.stringify(
    {
      staff: staffAccounts,
      removedStaffIds: [...removedStaffIds],
      revokedStaffBefore: Object.fromEntries(revokedStaffBeforeMs.entries()),
      revokedSessionIds: [...revokedSessionIds],
      consumedMfaChallenges: Object.fromEntries(consumedMfaChallenges.entries()),
      consumedRecoveryReceipts: Object.fromEntries(consumedRecoveryReceipts.entries()),
      usedPasswordResetJtis: Object.fromEntries(usedPasswordResetJtis.entries()),
      webauthnPasskeys: Object.fromEntries(staffWebauthnPasskeys.entries()),
    },
    null,
    2
  )}\n`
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

function withExclusiveFileLockSync<T>(lockPath: string, fn: (assertHeld: () => void) => T): T {
  const lockToken = `${process.pid}:${Date.now()}:${randomUUID().slice(0, 8)}`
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
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code
      if (code === 'EEXIST') {
        let brokeStale = false
        try {
          const st = statSync(lockPath)
          const raw = readFileSync(lockPath, 'utf8').trim()
          const [pidPart, tsPart] = raw.split(':')
          const ownerPid = Number.parseInt(pidPart || '', 10)
          const createdMs = Number.parseInt(tsPart || '', 10)
          const ageMs =
            Number.isFinite(createdMs) && createdMs > 0
              ? Date.now() - createdMs
              : Date.now() - st.mtimeMs
          const hasValidOwnerPid = Number.isInteger(ownerPid) && ownerPid > 0
          const shouldBreakStaleLock = hasValidOwnerPid
            ? isLockOwnerPidDead(ownerPid)
            : ageMs > 30_000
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
        throw new Error(`Timed out waiting for exclusive file lock ${lockPath}`, { cause: err })
      }
      throw err
    }
  }
  const assertHeld = (): void => {
    if (!existsSync(lockPath) || readFileSync(lockPath, 'utf8') !== lockToken) {
      throw new Error(`Lost exclusive file lock ownership on ${lockPath}`)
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
    }
  }
}

function writeFileAtomicSync(targetPath: string, content: string): void {
  const tmpPath = `${targetPath}.tmp.${process.pid}.${randomUUID().slice(0, 8)}`
  try {
    writeFileSync(tmpPath, content, { mode: 0o600 })
    renameSync(tmpPath, targetPath)
  } catch (err) {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath)
    } catch {
      // Ignore cleanup error
    }
    throw err
  }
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
      throw new Error(`Failed to commit Backoffice staff mutation to Upstash Redis (${res.error || 'unknown'}).`)
    }
    options?.onRedisResult?.(res.result)
    applyLocalMutation()
    return true
  }
  let fileOk: boolean
  let localMutated = false
  let domainError: unknown = null
  const isStrictDurable = Boolean(
    options?.strict ||
      process.env.NODE_ENV === 'production' ||
      Boolean(process.env.BACKOFFICE_OWNER_PASSWORD_HASH?.trim())
  )
  assertStaffStoreExcludedFromDockerContext(WORKSPACE_ROOT, STAFF_STORE_PATH)
  let lastWriteErr: unknown = null
  try {
    withExclusiveFileLockSync(`${STAFF_STORE_PATH}.lock`, (assertStaffHeld) => {
      const prevStaffRaw = existsSync(STAFF_STORE_PATH) ? readFileSync(STAFF_STORE_PATH, 'utf8') : null
      if (prevStaffRaw !== null) {
        let parsedPrev: unknown = null
        try {
          parsedPrev = JSON.parse(prevStaffRaw)
        } catch (parseErr) {
          if (isStrictDurable) throw parseErr
        }
        if (parsedPrev !== null) {
          applySerializedStaffSnapshot(parsedPrev, true)
        }
      } else if (existsSync(`${STAFF_STORE_PATH}.webauthn.json`) || existsSync(`${STAFF_STORE_PATH}.mfa.json`)) {
        applySerializedStaffSnapshot({}, true)
      }
      try {
        applyLocalMutation()
        localMutated = true
      } catch (mutErr) {
        domainError = mutErr
        throw mutErr
      }
      if (options?.localCleanupWebauthnStaffId) {
        staffWebauthnPasskeys.delete(options.localCleanupWebauthnStaffId)
      }
      assertStaffHeld()
      writeFileAtomicSync(STAFF_STORE_PATH, serializeStaffState())
    })
    fileOk = true
    staffStoreWritable = true
  } catch (err) {
    lastWriteErr = err
    if (domainError !== null) {
      throw domainError
    }
    if (err instanceof Error && err.message.startsWith('Unable to read legacy Backoffice')) {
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

const activeSessions = new Map<string, ActiveBackofficeSessionMeta>()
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
if (existsSync(STAFF_STORE_PATH)) {
  try {
    applySerializedStaffSnapshot(JSON.parse(readFileSync(STAFF_STORE_PATH, 'utf8')))
  } catch {
    // Ignore malformed revocation metadata
  }
} else if (existsSync(`${STAFF_STORE_PATH}.webauthn.json`) || existsSync(`${STAFF_STORE_PATH}.mfa.json`)) {
  try {
    applySerializedStaffSnapshot({})
  } catch {
    // Ignore malformed legacy sidecar at module import; strict hydration/mutation will fail closed
  }
}

function generateTempStaffPassword(length = 24): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  const cryptoBuiltin = process.getBuiltinModule('node:crypto') as typeof import('node:crypto')
  let out = ''
  for (let i = 0; i < length; i += 1) {
    out += alphabet[cryptoBuiltin.randomInt(0, alphabet.length)]!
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
    const stripped = rawTrimmed.slice(7).trim().replace(/[\s=-]+/g, '')
    return stripped.length >= 2 && /^[A-Z2-7]+$/i.test(stripped) ? stripped.toUpperCase() : ''
  }
  const clean = rawTrimmed.replace(/[\s=-]+/g, '')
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
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account.email)}`
  const secret = deriveStaffTotpBase32Secret(account.totpSecretHex)
  if (!secret) {
    return ''
  }
  const query = [
    `secret=${encodeURIComponent(secret)}`,
    `issuer=${encodeURIComponent(issuer)}`,
    'algorithm=SHA1',
    'digits=6',
    'period=30',
  ].join('&')
  return `otpauth://totp/${label}?${query}`
}

const snapshotStore: BackofficeSnapshot = createInitialBackofficeSnapshot()

function appendBackofficeAudit(actorEmail: string, action: string, target: string): BackofficeAuditRow {
  const entry: BackofficeAuditRow = {
    id: `aud_${randomUUID().slice(0, 10)}`,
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
  const m = /<([^>\s]+@[^>\s]+)>/.exec(raw) || /([^\s<>]+@[^\s<>]+)/.exec(raw)
  return m?.[1] ? m[1].trim().toLowerCase() : null
}

const GMAIL_MX_LRU_MAX = 256
const GMAIL_MX_POS_TTL_MS = 60 * 60 * 1_000
const GMAIL_MX_NEG_TTL_MS = 5 * 60 * 1_000
const gmailMxLruCache = new Map<string, { isGmail: boolean; expiresAtMs: number }>()

export async function domainUsesGmailWithTimeout(
  rawDomain: string,
  resolveMxImpl: (hostname: string) => Promise<Array<{ exchange: string; priority: number }>> = dnsResolveMx,
  timeoutMs = 2_500
): Promise<boolean> {
  const domain = rawDomain.trim().toLowerCase()
  if (!domain) return false
  if (domain === 'gmail.com' || domain === 'googlemail.com') return true

  const nowMs = Date.now()
  const cached = gmailMxLruCache.get(domain)
  if (cached && cached.expiresAtMs > nowMs) {
    gmailMxLruCache.delete(domain)
    gmailMxLruCache.set(domain, cached)
    return cached.isGmail
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  let isGmail: boolean
  try {
    const mx = await Promise.race([
      resolveMxImpl(domain).catch(() => null),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs)
      }),
    ])
    isGmail = Array.isArray(mx) && mx.some((r) => /google\.com$|googlemail\.com$/i.test(r.exchange))
  } catch {
    isGmail = false
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }

  if (!gmailMxLruCache.has(domain) && gmailMxLruCache.size >= GMAIL_MX_LRU_MAX) {
    const oldest = gmailMxLruCache.keys().next().value
    if (oldest !== undefined) gmailMxLruCache.delete(oldest)
  } else {
    gmailMxLruCache.delete(domain)
  }
  gmailMxLruCache.set(domain, {
    isGmail,
    expiresAtMs: nowMs + (isGmail ? GMAIL_MX_POS_TTL_MS : GMAIL_MX_NEG_TTL_MS),
  })
  return isGmail
}

async function addressUsesGmail(email: string | null): Promise<boolean> {
  if (!email) return false
  const domain = email.split('@')[1]?.toLowerCase() || ''
  return domainUsesGmailWithTimeout(domain)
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
        const res = await fetch(`https://api.resend.com${path}`, {
          headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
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
    const isForwardedToGmail = direction === 'inbound' && Boolean(forwardGmail)
    const targetIsGmail = await addressUsesGmail(replyTarget)
    const gmailMode: BackofficeEmailRow['gmailMode'] = isForwardedToGmail
      ? 'direct_thread'
      : forwardGmail || targetIsGmail
        ? 'compose_via_gmail'
        : 'resend_only'
    const gmailThreadUrl =
      gmailMode === 'direct_thread'
        ? `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(`subject:"${subject.replace(/"/g, '')}"`)}`
        : null
    const gmailReplyUrl =
      gmailMode !== 'resend_only'
        ? `https://mail.google.com/mail/?view=cm&fs=1&tf=1&to=${encodeURIComponent(replyTarget || '')}&su=${encodeURIComponent(subject.startsWith('Re:') ? subject : `Re: ${subject}`)}`
        : null
    const resendDashboardUrl =
      direction === 'inbound'
        ? `https://resend.com/emails/receiving/${encodeURIComponent(id)}`
        : `https://resend.com/emails/${encodeURIComponent(id)}`

    const lowerFrom = from.toLowerCase()
    const lowerSubj = subject.toLowerCase()
    const rawAddr = /<([^>]+)>/.exec(lowerFrom)?.[1] ?? lowerFrom
    const atIdx = rawAddr.lastIndexOf('@')
    const fromDomain =
      atIdx >= 0 ? rawAddr.slice(atIdx + 1).trim().replace(/[^a-z0-9.-].*$/, '') : ''
    const hasSenderDomain = (rootDomain: string): boolean =>
      fromDomain === rootDomain || fromDomain.endsWith(`.${rootDomain}`)
    let providerLabel = 'Resend'
    let isAlert = false
    let linkedTab: BackofficeThirdPartyAlertRow['linkedTab'] = 'emails'
    let linkedTabLabel = 'Emails & Resend'

    if (lowerFrom.includes('dmarc') || lowerSubj.includes('dmarc')) {
      providerLabel = 'Google DMARC Reports'
      isAlert = true
    } else if (hasSenderDomain('github.com')) {
      providerLabel = 'GitHub'
      isAlert = true
      linkedTab = 'workspaces'
      linkedTabLabel = 'Workspaces & Billing'
    } else if (hasSenderDomain('google.com')) {
      providerLabel = 'Google'
      isAlert = true
    } else if (hasSenderDomain('stripe.com') || hasSenderDomain('polar.sh')) {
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
      bodyPreview: `${direction === 'inbound' ? 'Inbound' : 'Outbound'} email via Resend (${status}).`,
      createdAt,
    })

    if (isAlert) {
      alerts.push({
        id: `al_${direction}_${id}`,
        providerLabel,
        category: linkedTabLabel,
        severity: lowerSubj.includes('fail') || lowerSubj.includes('critical') ? 'warning' : 'info',
        title: subject,
        summary: `From ${from} — linked to ${linkedTabLabel}.`,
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
}

function assertLocalAuthGuardValid(current: StaffAccountRecord, authGuard?: StaffAuthGuard): void {
  if (!authGuard) return
  if (
    current.passwordHash !== authGuard.expectedPasswordHash ||
    current.role !== authGuard.expectedRole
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
      id: `bo_${randomUUID().slice(0, 10)}`,
      name: cleanName,
      username: cleanEmail.split('@')[0]?.replace(/[^a-z0-9._-]/gi, '') || 'staff',
      email: cleanEmail,
      avatarUrl: null,
      role: input.role,
      passwordHash: hashPasswordScrypt(generatedPassword),
      mustChangePassword: true,
      sessionVersion: 1,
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
          removedStaffIds.delete(`email:${cleanEmail}`)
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

  const origin = resolveBackofficeOrigin().replace(/\/+$/, '')
  const setupLoginUrl = `${origin}/login#bo_setup=1&email=${encodeURIComponent(cleanEmail)}&pw=${encodeURIComponent(tempPassword)}`
  const emailSafeLoginUrl = `${origin}/login#bo_setup=1&email=${encodeURIComponent(cleanEmail)}`
  let emailSent = false
  const resendKey = process.env.RESEND_API_KEY?.trim()
  if (resendKey) {
    try {
      const fromAddr = process.env.RESEND_FROM_EMAIL?.trim() || `${SITE_NAME} <onboarding@resend.dev>`
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddr,
          to: [cleanEmail],
          subject: `[Action Required] Your ${SITE_NAME} Staff Invite (${input.role})`,
          headers: { Importance: 'high', 'X-Priority': '1 (Highest)', Priority: 'urgent' },
          text: `You have been invited to ${SITE_NAME} as ${input.role}.\n\nSign-in link: ${emailSafeLoginUrl}\nTemporary password: ${tempPassword}\n\nReplace your temporary password and enable 2FA & Passkey after first sign-in.`,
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
    let prevSessionVersion: number = target.sessionVersion ?? 1
    let didMutateRole = false
    const nextRecord: StaffAccountRecord = {
      ...target,
      role,
      sessionVersion: (target.sessionVersion ?? 1) + 1,
    }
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
          prevSessionVersion = current.sessionVersion ?? 1
          staffAccounts[liveIdx] = {
            ...current,
            role,
            sessionVersion: (current.sessionVersion ?? 1) + 1,
          }
          didMutateRole = true
        },
        { strict: true }
      )
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutateRole) {
        const live = staffAccounts.find((s) => s.id === staffId)
        if (live) {
          live.role = prevRole
          live.sessionVersion = prevSessionVersion
        }
      }
      throw err
    }
    return nextRecord.email
  })
  appendBackofficeAudit(actorEmail, 'staff.role_updated', `${updatedEmail} -> ${role}`)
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
          revokedStaffBeforeMs.set(cleanStaffId, cutoffMs)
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
      if (!hasUpstashStaffStore() && removedStaffIds.has(staffId) && existsSync(STAFF_STORE_PATH)) {
        assertStaffStoreExcludedFromDockerContext(WORKSPACE_ROOT, STAFF_STORE_PATH)
        const pruned = withExclusiveFileLockSync(`${STAFF_STORE_PATH}.lock`, (assertStaffHeld) => {
          if (!existsSync(STAFF_STORE_PATH)) return false
          const parsedSnap = JSON.parse(readFileSync(STAFF_STORE_PATH, 'utf8')) as {
            webauthnPasskeys?: Record<string, unknown>
          } | null
          if (!parsedSnap || typeof parsedSnap !== 'object' || !parsedSnap.webauthnPasskeys) return false
          if (!Object.prototype.hasOwnProperty.call(parsedSnap.webauthnPasskeys, staffId)) return false
          delete parsedSnap.webauthnPasskeys[staffId]
          staffWebauthnPasskeys.delete(staffId)
          assertStaffHeld()
          writeFileAtomicSync(STAFF_STORE_PATH, `${JSON.stringify(parsedSnap, null, 2)}\n`)
          return true
        })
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
          const cleanRemEmail = current.email.trim().toLowerCase()
          staffAccounts.splice(liveIdx, 1)
          staffWebauthnPasskeys.delete(staffId)
          removedStaffIds.add(staffId)
          if (cleanRemEmail) { removedStaffIds.add(`email:${cleanRemEmail}`); removedStaffIds.add(`id_email:${staffId}:${cleanRemEmail}`) }
          revokedStaffBeforeMs.set(staffId, cutoffMs)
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
        const rollbackEmail = prevTarget.email.trim().toLowerCase()
        if (rollbackEmail) { removedStaffIds.delete(`email:${rollbackEmail}`); removedStaffIds.delete(`id_email:${staffId}:${rollbackEmail}`) }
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
  let sentId = `em_out_${randomUUID().slice(0, 10)}`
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
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.RESEND_FROM_EMAIL?.trim() || `${SITE_NAME} <onboarding@resend.dev>`,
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
    resendDashboardUrl: `https://resend.com/emails/${encodeURIComponent(sentId)}`,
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
        id: `bo_sess_${createHash('sha256').update(s.sid).digest('hex').slice(0, 16)}`,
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

const DUMMY_STAFF_PASSWORD_HASH = hashPasswordScrypt(EPHEMERAL_SECRET)
const LOGIN_BRUTE_FORCE_LIMIT = 8
const LOGIN_BRUTE_FORCE_WINDOW_MS = 15 * 60 * 1000
const localLoginFailures = new Map<string, { count: number; expiresAtMs: number }>()

export function verifyStaffPassword(password: string, account = staffAccounts[0]!): boolean {
  return verifyPasswordScrypt(password, account.passwordHash)
}

export function verifyStaffPasswordConstantTime(
  password: string,
  account: StaffAccountRecord | null | undefined
): boolean {
  if (!account) {
    verifyPasswordScrypt(password, DUMMY_STAFF_PASSWORD_HASH)
    return false
  }
  return verifyPasswordScrypt(password, account.passwordHash)
}

function normalizeLoginThrottleKey(identifier: string, clientIp?: string | null): string {
  const raw = `${identifier.trim().toLowerCase()}|${(clientIp ?? '').trim().toLowerCase()}`
  return createHash('sha256').update(raw).digest('hex').slice(0, 32)
}

export async function isBackofficePasswordLoginLocked(
  identifier: string,
  clientIp?: string | null
): Promise<boolean> {
  const key = normalizeLoginThrottleKey(identifier, clientIp)
  if (hasUpstashStaffStore()) {
    const pipe = await runUpstashPipeline([['GET', `bo:staff:pw_login_fail:${key}`]])
    if (pipe.ok) {
      const cnt = Number(pipe.results[0]?.result ?? 0)
      return Number.isFinite(cnt) && cnt >= LOGIN_BRUTE_FORCE_LIMIT
    }
  }
  const nowMs = Date.now()
  const entry = localLoginFailures.get(key)
  if (!entry) return false
  if (entry.expiresAtMs <= nowMs) {
    localLoginFailures.delete(key)
    return false
  }
  return entry.count >= LOGIN_BRUTE_FORCE_LIMIT
}

export async function recordBackofficePasswordLoginOutcome(
  identifier: string,
  succeeded: boolean,
  clientIp?: string | null
): Promise<boolean> {
  const key = normalizeLoginThrottleKey(identifier, clientIp)
  if (succeeded) {
    localLoginFailures.delete(key)
    if (hasUpstashStaffStore()) {
      await runUpstashPipeline([['DEL', `bo:staff:pw_login_fail:${key}`]]).catch(() => null)
    }
    return false
  }
  if (hasUpstashStaffStore()) {
    const ttlSec = Math.floor(LOGIN_BRUTE_FORCE_WINDOW_MS / 1000)
    const pipe = await runUpstashPipeline([
      ['INCR', `bo:staff:pw_login_fail:${key}`],
      ['EXPIRE', `bo:staff:pw_login_fail:${key}`, String(ttlSec), 'NX'],
    ]).catch(() => null)
    if (pipe?.ok) {
      const cnt = Number(pipe.results[0]?.result ?? 0)
      return Number.isFinite(cnt) && cnt >= LOGIN_BRUTE_FORCE_LIMIT
    }
  }
  const nowMs = Date.now()
  if (localLoginFailures.size > 2048) {
    for (const [k, v] of localLoginFailures.entries()) {
      if (v.expiresAtMs <= nowMs) localLoginFailures.delete(k)
    }
  }
  const existing = localLoginFailures.get(key)
  const nextCount = existing && existing.expiresAtMs > nowMs ? existing.count + 1 : 1
  localLoginFailures.set(key, {
    count: nextCount,
    expiresAtMs:
      existing && existing.expiresAtMs > nowMs
        ? existing.expiresAtMs
        : nowMs + LOGIN_BRUTE_FORCE_WINDOW_MS,
  })
  return nextCount >= LOGIN_BRUTE_FORCE_LIMIT
}

const PHONE_STEP_UP_FRESH_SESSION_WINDOW_MS = 5 * 60 * 1000

export async function authorizeStaffPhoneFactorMutation(params: {
  account: StaffAccountRecord
  sessionIssuedAtMs: number
  currentPassword?: unknown
  stepUpCode?: unknown
  clientIp?: string | null
  nowMs?: number
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const nowMs = params.nowMs ?? Date.now()
  if (
    Number.isFinite(params.sessionIssuedAtMs) &&
    params.sessionIssuedAtMs > 0 &&
    nowMs - params.sessionIssuedAtMs <= PHONE_STEP_UP_FRESH_SESSION_WINDOW_MS
  ) {
    return { ok: true }
  }
  const rawPassword = typeof params.currentPassword === 'string' ? params.currentPassword : ''
  if (rawPassword.length > 0) {
    if (await isBackofficePasswordLoginLocked(params.account.email, params.clientIp)) {
      return {
        ok: false,
        status: 429,
        error: 'Too many failed password attempts. Temporarily locked for 15 minutes.',
      }
    }
    const ok = verifyStaffPassword(rawPassword, params.account)
    const nowLocked = await recordBackofficePasswordLoginOutcome(
      params.account.email,
      ok,
      params.clientIp
    )
    if (ok) return { ok: true }
    return {
      ok: false,
      status: nowLocked ? 429 : 401,
      error: nowLocked
        ? 'Too many failed password attempts. Temporarily locked for 15 minutes.'
        : 'Invalid current password for step-up verification.',
    }
  }
  const rawCode = typeof params.stepUpCode === 'string' ? params.stepUpCode.trim() : ''
  if (rawCode.length > 0 && params.account.totpEnabled) {
    let base32Secret: string
    try {
      base32Secret = deriveStaffTotpBase32Secret(params.account.totpSecretHex)
    } catch {
      return { ok: false, status: 400, error: 'Backoffice authenticator secret is invalid.' }
    }
    const reservation = await runMfaAttemptOp('reserve', params.account.id)
    if (reservation === 'LOCKED') {
      return {
        ok: false,
        status: 429,
        error: 'Too many failed MFA attempts. Temporarily locked for 15 minutes.',
      }
    }
    const totpCheck = verifyTotpCode({
      secret: base32Secret,
      code: rawCode,
      lastUsedStep: params.account.lastUsedTotpStep ?? null,
    })
    if (!totpCheck.valid) {
      return {
        ok: false,
        status: reservation === 'RESERVED_LAST' ? 429 : 401,
        error:
          reservation === 'RESERVED_LAST'
            ? 'Too many failed MFA attempts. Temporarily locked for 15 minutes.'
            : 'Invalid 6-digit authenticator code for step-up verification.',
      }
    }
    await runMfaAttemptOp('release', params.account.id).catch(() => undefined)
    return { ok: true }
  }
  return {
    ok: false,
    status: 403,
    error:
      'Step-up verification required: sign in again within 5 minutes or provide your current password or 6-digit authenticator code to modify phone/Telegram MFA factors.',
  }
}

export async function updateStaffPassword(
  nextPassword: string,
  account?: StaffAccountRecord,
  authGuard?: StaffAuthGuard
): Promise<void> {
  const requestedId = (account ?? staffAccounts[0])?.id
  if (!requestedId) throw new Error('Staff account not found.')
  await runSerializedStaffMutation(async () => {
    await ensureStaffStateHydrated()
    const liveAccount = staffAccounts.find((s) => s.id === requestedId)
    if (!liveAccount || removedStaffIds.has(liveAccount.id)) {
      throw new Error('Staff account not found.')
    }
    assertLocalAuthGuardValid(liveAccount, authGuard)
    let prevHash = liveAccount.passwordHash
    let prevMustChange = liveAccount.mustChangePassword
    let prevSessionVersion = liveAccount.sessionVersion ?? 1
    let prevCutoff = revokedStaffBeforeMs.get(liveAccount.id)
    let didMutatePassword = false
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
      sessionVersion: (liveAccount.sessionVersion ?? 1) + 1,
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
          staffAccounts[liveIdx] = {
            ...current,
            passwordHash: nextHash,
            mustChangePassword: false,
            sessionVersion: (current.sessionVersion ?? 1) + 1,
          }
          revokedStaffBeforeMs.set(liveAccount.id, cutoffMs)
          for (const [sid] of revokedLocal) {
            activeSessions.delete(sid)
            revokedSessionIds.add(sid)
          }
          didMutatePassword = true
        },
        { strict: true }
      )
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutatePassword) {
        const live = staffAccounts.find((s) => s.id === liveAccount.id)
        if (live) {
          live.passwordHash = prevHash
          live.mustChangePassword = prevMustChange
          live.sessionVersion = prevSessionVersion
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
    const reservation = await runMfaAttemptOp('reserve', liveAccount.id)
    if (reservation === 'LOCKED') {
      throw new Error('ERR_MFA_RATE_LIMITED')
    }
    if (!verifyTotpCode({ secret: deriveStaffTotpBase32Secret(liveAccount.totpSecretHex), code }).valid) {
      if (reservation === 'RESERVED_LAST') throw new Error('ERR_MFA_RATE_LIMITED')
      return null
    }
    await runMfaAttemptOp('release', liveAccount.id).catch(() => undefined)
    let prevEnabled = liveAccount.totpEnabled
    let prevHashes = liveAccount.recoveryCodeHashes
    let didMutateTotp = false
    const codes = generateRecoveryCodes(10)
    const nextHashes = codes.map((c: string) => hashRecoveryCode(c, resolveBackofficeSecret()))
    const nextRecord: StaffAccountRecord = {
      ...liveAccount,
      totpEnabled: true,
      recoveryCodeHashes: nextHashes,
      sessionVersion: (liveAccount.sessionVersion ?? 1) + 1,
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
          prevEnabled = current.totpEnabled
          prevHashes = [...current.recoveryCodeHashes]
          staffAccounts[liveIdx] = {
            ...current,
            totpEnabled: true,
            recoveryCodeHashes: nextHashes,
            sessionVersion: (current.sessionVersion ?? 1) + 1,
          }
          didMutateTotp = true
        },
        { strict: true }
      )
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutateTotp) {
        const live = staffAccounts.find((s) => s.id === liveAccount.id)
        if (live) {
          live.totpEnabled = prevEnabled
          live.recoveryCodeHashes = prevHashes
        }
      }
      throw err
    }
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
    if (liveAccount.totpEnabled) {
      if (!deriveStaffTotpBase32Secret(liveAccount.totpSecretHex)) {
        throw new Error('ERR_TOTP_SECRET_INVALID')
      }
      const reservation = await runMfaAttemptOp('reserve', liveAccount.id)
      if (reservation === 'LOCKED') {
        throw new Error('ERR_MFA_RATE_LIMITED')
      }
      if (!verifyTotpCode({ secret: deriveStaffTotpBase32Secret(liveAccount.totpSecretHex), code }).valid) {
        if (reservation === 'RESERVED_LAST') throw new Error('ERR_MFA_RATE_LIMITED')
        return false
      }
      await runMfaAttemptOp('release', liveAccount.id).catch(() => undefined)
    }
    let prevEnabled = liveAccount.totpEnabled
    let prevHashes = liveAccount.recoveryCodeHashes
    let didMutateDisable = false
    const nextRecord: StaffAccountRecord = {
      ...liveAccount,
      totpEnabled: false,
      recoveryCodeHashes: [],
      sessionVersion: (liveAccount.sessionVersion ?? 1) + 1,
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
          prevEnabled = current.totpEnabled
          prevHashes = [...current.recoveryCodeHashes]
          staffAccounts[liveIdx] = {
            ...current,
            totpEnabled: false,
            recoveryCodeHashes: [],
            sessionVersion: (current.sessionVersion ?? 1) + 1,
          }
          didMutateDisable = true
        },
        { strict: true }
      )
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutateDisable) {
        const live = staffAccounts.find((s) => s.id === liveAccount.id)
        if (live) {
          live.totpEnabled = prevEnabled
          live.recoveryCodeHashes = prevHashes
        }
      }
      throw err
    }
    return true
  })
}

function computePhoneOtpChallengeTag(staffId: string, otpCode: string): string {
  return createHmac('sha256', resolveBackofficeSecret())
    .update(`bo_phone_otp:${staffId}:${otpCode.trim()}`)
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
    const acctKey = `bo:staff:mfa_acct_fails:${staffId}`
    const chalKey = challengeId ? `bo:staff:mfa_chal_fails:${challengeId}` : acctKey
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
      throw new Error(`Unable to verify Backoffice MFA rate limit in Upstash Redis (${res.error || 'unknown'}).`)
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
    const cdKey = `bo:staff:otp_cd:${staffId}:${channel}`
    const budgetKey = `bo:staff:otp_budget:${staffId}`
    const res = await runUpstashEval(
      [String(OTP_SEND_COOLDOWN_SEC), String(OTP_SEND_MAX_BUDGET), String(OTP_SEND_WINDOW_SEC)],
      { script: STAFF_OTP_SEND_LUA, keys: [cdKey, budgetKey] }
    )
    if (!res.ok) {
      throw new Error(`Unable to verify Backoffice OTP send budget in Upstash Redis (${res.error || 'unknown'}).`)
    }
    const raw = String(res.result ?? 'OK')
    if (raw === 'COOLDOWN') return 'COOLDOWN'
    if (raw === 'BUDGET') return 'BUDGET'
    return 'OK'
  }
  const nowMs = Date.now()
  const cdKey = `${staffId}:${channel}`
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
    const consumedKey = `bo:staff:mfa_consumed:${challengeId}`
    const res = await runUpstashEval([String(MFA_CHALLENGE_CONSUMED_TTL_SEC)], {
      script: STAFF_MFA_CONSUME_CHALLENGE_LUA,
      keys: [consumedKey],
    })
    if (!res.ok) {
      throw new Error(`Unable to record consumed MFA challenge in Upstash Redis (${res.error || 'unknown'}).`)
    }
    return String(res.result ?? '') === 'CONSUMED' ? 'CONSUMED' : 'REPLAY'
  }
  const isStrictDurable = Boolean(
    process.env.NODE_ENV === 'production' || Boolean(process.env.BACKOFFICE_OWNER_PASSWORD_HASH?.trim())
  )
  assertStaffStoreExcludedFromDockerContext(WORKSPACE_ROOT, STAFF_STORE_PATH)
  let didSetLocal = false
  let prevExp: number | undefined
  try {
    return withExclusiveFileLockSync(`${STAFF_STORE_PATH}.lock`, (assertHeld) => {
      const prevStaffRaw = existsSync(STAFF_STORE_PATH) ? readFileSync(STAFF_STORE_PATH, 'utf8') : null
      if (prevStaffRaw !== null) {
        let parsedPrev: unknown = null
        try {
          parsedPrev = JSON.parse(prevStaffRaw)
        } catch (parseErr) {
          if (isStrictDurable) throw parseErr
        }
        if (parsedPrev !== null) {
          applySerializedStaffSnapshot(parsedPrev, true)
        }
      } else if (existsSync(`${STAFF_STORE_PATH}.webauthn.json`) || existsSync(`${STAFF_STORE_PATH}.mfa.json`)) {
        applySerializedStaffSnapshot({}, true)
      }
      const nowMs = Date.now()
      for (const [key, exp] of consumedMfaChallenges.entries()) {
        if (exp <= nowMs) consumedMfaChallenges.delete(key)
      }
      if (consumedMfaChallenges.has(challengeId)) return 'REPLAY' as const
      prevExp = consumedMfaChallenges.get(challengeId)
      consumedMfaChallenges.set(challengeId, nowMs + MFA_CHALLENGE_CONSUMED_TTL_SEC * 1000)
      didSetLocal = true
      assertHeld()
      writeFileAtomicSync(STAFF_STORE_PATH, serializeStaffState())
      staffStoreWritable = true
      return 'CONSUMED' as const
    })
  } catch (err) {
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
    const res = await runUpstashPipeline([['EXISTS', `bo:staff:mfa_consumed:${challengeId}`]])
    if (!res.ok) {
      throw new Error('Unable to verify MFA challenge consumption state in Upstash Redis.')
    }
    return Number(res.results[0]?.result ?? 0) === 1
  }
  const isStrictDurable = Boolean(
    process.env.NODE_ENV === 'production' || Boolean(process.env.BACKOFFICE_OWNER_PASSWORD_HASH?.trim())
  )
  if (existsSync(STAFF_STORE_PATH)) {
    try {
      applySerializedStaffSnapshot(JSON.parse(readFileSync(STAFF_STORE_PATH, 'utf8')))
    } catch (err) {
      if (isStrictDurable) throw err
    }
  }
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
      ? `${otpChannel}:${computePhoneOtpChallengeTag(account.id, `${otpChannel}:${activePhone}:${otpCode}`)}`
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
  const payload = `mfa|${encodeURIComponent(account.id)}|${credTag}|${otpField}|${challengeId}|${issuedAtMs.toString(36)}`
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
  let staffId: string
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
  const payload = `pwreset|${encodeURIComponent(account.id)}|${credTag}|${jti}`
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
  let staffId: string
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
    const res = await runUpstashPipeline([['EXISTS', `bo:staff:pw_reset_used:${jti}`]])
    if (!res.ok) {
      throw new Error('Unable to verify password reset token state in Upstash Redis.')
    }
    return Number(res.results[0]?.result ?? 0) === 1
  }
  const isStrictDurable = Boolean(
    process.env.NODE_ENV === 'production' || Boolean(process.env.BACKOFFICE_OWNER_PASSWORD_HASH?.trim())
  )
  if (existsSync(STAFF_STORE_PATH)) {
    try {
      applySerializedStaffSnapshot(JSON.parse(readFileSync(STAFF_STORE_PATH, 'utf8')))
    } catch (err) {
      if (isStrictDurable) throw err
    }
  }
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
      keys: [`bo:staff:pw_reset_used:${jti}`],
    })
    if (!res.ok) {
      throw new Error(
        `Unable to record spent password reset token in Upstash Redis (${res.error || 'unknown'}).`
      )
    }
    return
  }
  const isStrictDurable = Boolean(
    process.env.NODE_ENV === 'production' || Boolean(process.env.BACKOFFICE_OWNER_PASSWORD_HASH?.trim())
  )
  assertStaffStoreExcludedFromDockerContext(WORKSPACE_ROOT, STAFF_STORE_PATH)
  let prevExp: number | undefined
  let didMutateJti = false
  try {
    withExclusiveFileLockSync(`${STAFF_STORE_PATH}.lock`, (assertHeld) => {
      const prevStaffRaw = existsSync(STAFF_STORE_PATH) ? readFileSync(STAFF_STORE_PATH, 'utf8') : null
      if (prevStaffRaw !== null) {
        let parsedPrev: unknown = null
        try {
          parsedPrev = JSON.parse(prevStaffRaw)
        } catch (parseErr) {
          if (isStrictDurable) throw parseErr
        }
        if (parsedPrev !== null) {
          applySerializedStaffSnapshot(parsedPrev, true)
        }
      } else if (existsSync(`${STAFF_STORE_PATH}.webauthn.json`) || existsSync(`${STAFF_STORE_PATH}.mfa.json`)) {
        applySerializedStaffSnapshot({}, true)
      }
      prevExp = usedPasswordResetJtis.get(jti)
      usedPasswordResetJtis.set(jti, Date.now() + PW_RESET_TOKEN_USED_TTL_SEC * 1000)
      didMutateJti = true
      assertHeld()
      writeFileAtomicSync(STAFF_STORE_PATH, serializeStaffState())
      staffStoreWritable = true
    })
  } catch (err) {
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
    let prevSessionVersion = liveAccount.sessionVersion ?? 1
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
      sessionVersion: (liveAccount.sessionVersion ?? 1) + 1,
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
            prevSessionVersion = current.sessionVersion ?? 1
            prevCutoff = revokedStaffBeforeMs.get(current.id)
            didMutateReset = true
          }
          if (liveIdx >= 0) {
            const cur = staffAccounts[liveIdx]!
            staffAccounts[liveIdx] = {
              ...cur,
              passwordHash: nextHash,
              mustChangePassword: false,
              sessionVersion: (cur.sessionVersion ?? 1) + 1,
            }
          }
          revokedStaffBeforeMs.set(liveAccount.id, cutoffMs)
          for (const [sid] of revokedLocal) {
            activeSessions.delete(sid)
            revokedSessionIds.add(sid)
          }
          usedPasswordResetJtis.set(parsed.jti, cutoffMs + PW_RESET_TOKEN_USED_TTL_SEC * 1000)
        },
        { strict: true, extraKeys: [`bo:staff:pw_reset_used:${parsed.jti}`] }
      )
      return 'ok'
    } catch (err) {
      if (!hasUpstashStaffStore() && didMutateReset) {
        const live = staffAccounts.find((s) => s.id === liveAccount.id)
        if (live) {
          live.passwordHash = prevHash
          live.mustChangePassword = prevMustChange
          live.sessionVersion = prevSessionVersion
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
    const cdKey = `bo:staff:pwreset_cd:${staffId}`
    const budgetKey = `bo:staff:pwreset_budget:${staffId}`
    const res = await runUpstashEval(
      [String(OTP_SEND_COOLDOWN_SEC), String(OTP_SEND_MAX_BUDGET), String(OTP_SEND_WINDOW_SEC)],
      { script: STAFF_OTP_SEND_LUA, keys: [cdKey, budgetKey] }
    )
    if (!res.ok) {
      throw new Error(
        `Unable to verify Backoffice password-reset rate limit in Upstash Redis (${res.error || 'unknown'}).`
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
  const cleaned = String(raw ?? '').trim().replace(/[\s()-]+/g, '')
  if (!/^\+[1-9]\d{7,14}$/.test(cleaned)) return null
  return cleaned
}

async function dispatchBackofficePhoneOtpMessage(
  accountId: string,
  phone: string,
  channel: PhoneOtpChannel,
  code: string,
  telegramChatId?: string | null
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

  const msgBody = `${SITE_NAME} Backoffice verification code: ${code}. Expires in 5 minutes.`

  if (channel === 'whatsapp') {
    const waToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || ''
    const waPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || ''
    if (waToken && waPhoneId) {
      try {
        const res = await fetch(
          `https://graph.facebook.com/v22.0/${encodeURIComponent(waPhoneId)}/messages`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${waToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: phone.replace(/^\+/, ''),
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
        channel === 'whatsapp' && !rawFrom.startsWith('whatsapp:') ? `whatsapp:${rawFrom}` : rawFrom
      const to = channel === 'whatsapp' && !phone.startsWith('whatsapp:') ? `whatsapp:${phone}` : phone
      try {
        const res = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
          {
            method: 'POST',
            headers: {
              Authorization: `Basic ${Buffer.from(`${sid}:${authToken}`).toString('base64')}`,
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
    const tgBotToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || ''
    const cleanChatId = (telegramChatId ?? '').trim()
    if (
      tgBotToken &&
      /^\d{5,16}:[A-Za-z0-9_-]{20,128}$/.test(tgBotToken) &&
      /^-?\d{5,20}$/.test(cleanChatId)
    ) {
      try {
        const res = await fetch(`https://api.telegram.org/bot${tgBotToken}/sendMessage`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            chat_id: cleanChatId,
            text: msgBody,
            disable_web_page_preview: true,
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(8_000),
        })
        const parsed = (await res.json().catch(() => null)) as { ok?: boolean } | null
        if (!res.ok || !parsed?.ok) {
          return { ok: false, status: 503, error: 'Failed to deliver Telegram Bot OTP.' }
        }
        return { ok: true, status: 200 }
      } catch {
        return { ok: false, status: 503, error: 'Unable to reach Telegram Bot API.' }
      }
    }
    const tgGatewayToken = process.env.TELEGRAM_GATEWAY_TOKEN?.trim() || ''
    if (tgGatewayToken) {
      try {
        const res = await fetch('https://gatewayapi.telegram.org/sendVerificationMessage', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${tgGatewayToken}`,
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
  return dispatchBackofficePhoneOtpMessage(
    account.id,
    phone,
    channel,
    code,
    account.telegramChatId
  )
}

export function setBackofficePhoneEnrollCookie(
  res: NextResponse,
  account: StaffAccountRecord,
  phoneE164: string,
  channel: PhoneOtpChannel,
  otpCode: string,
  telegramChatId?: string | null
): void {
  const credTag = computeStaffCredTag(account)
  const challengeId = randomUUID().replace(/-/g, '').slice(0, 12)
  const cleanChatId =
    channel === 'telegram' && typeof telegramChatId === 'string' && /^-?\d{5,20}$/.test(telegramChatId.trim())
      ? telegramChatId.trim()
      : ''
  const otpTag = computePhoneOtpChallengeTag(
    account.id,
    `${channel}:${phoneE164}:${cleanChatId}:${otpCode.trim()}`
  )
  const payload = `enroll|${encodeURIComponent(account.id)}|${credTag}|${channel}|${encodeURIComponent(phoneE164)}|${otpTag}|${challengeId}|${cleanChatId}`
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
  telegramChatId: string | null
} | null {
  if (!rawCookie) return null
  const payload = verifyHmacSessionToken(rawCookie, resolveBackofficeSecret())
  if (!payload || !payload.startsWith('enroll|')) return null
  const parts = payload.split('|')
  if (parts.length !== 7 && parts.length !== 8) return null
  const [
    ,
    encStaffId = '',
    credTag = '',
    rawChannel = '',
    encPhone = '',
    otpTag = '',
    challengeId = '',
    rawChatId = '',
  ] = parts
  if (
    !encStaffId ||
    !/^[a-f0-9]{16}$/i.test(credTag) ||
    (rawChannel !== 'sms' && rawChannel !== 'whatsapp' && rawChannel !== 'telegram') ||
    !/^[a-f0-9]{32}$/i.test(otpTag) ||
    !/^[a-z0-9_-]{6,32}$/i.test(challengeId) ||
    (rawChatId !== '' && !/^-?\d{5,20}$/.test(rawChatId))
  ) {
    return null
  }
  let staffId: string
  let phoneE164: string
  try {
    staffId = decodeURIComponent(encStaffId)
    phoneE164 = decodeURIComponent(encPhone)
  } catch {
    return null
  }
  const normalizedPhone = normalizeBackofficePhoneE164(phoneE164)
  if (!staffId || !normalizedPhone) return null
  return {
    staffId,
    credTag,
    channel: rawChannel,
    phoneE164: normalizedPhone,
    otpTag,
    challengeId,
    telegramChatId: rawChannel === 'telegram' && rawChatId ? rawChatId : null,
  }
}

export async function sendBackofficePhoneEnrollmentOtp(
  account: StaffAccountRecord,
  rawPhone: string,
  channel: PhoneOtpChannel,
  rawTelegramChatId?: string | null
): Promise<
  | {
      ok: true
      phoneE164: string
      telegramChatId: string | null
      code: string
      devPreview?: boolean
    }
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
  const trimmedChatId = typeof rawTelegramChatId === 'string' ? rawTelegramChatId.trim() : ''
  if (channel === 'telegram' && trimmedChatId && !/^-?\d{5,20}$/.test(trimmedChatId)) {
    return {
      ok: false,
      status: 400,
      error: 'Enter a valid numeric Telegram Chat ID before verifying.',
    }
  }
  const resolvedChatId = channel === 'telegram' && trimmedChatId ? trimmedChatId : null
  if (await isStaffMfaAccountLocked(account.id)) {
    return {
      ok: false,
      status: 429,
      error: 'Too many failed verification attempts. Phone enrollment is temporarily locked for 15 minutes.',
    }
  }
  const code = generateNumericOtpCode()
  const delivery = await dispatchBackofficePhoneOtpMessage(
    account.id,
    normalizedPhone,
    channel,
    code,
    resolvedChatId
  )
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
    telegramChatId: resolvedChatId,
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
    const reservation = await runMfaAttemptOp('reserve', liveAccount.id, parsed.challengeId)
    if (reservation === 'LOCKED') {
      return { status: 'locked' }
    }
    const expectedBuf = Buffer.from(parsed.otpTag, 'hex')
    const actualBuf = Buffer.from(
      computePhoneOtpChallengeTag(
        liveAccount.id,
        `${parsed.channel}:${parsed.phoneE164}:${parsed.telegramChatId ?? ''}:${cleanCode}`
      ),
      'hex'
    )
    if (expectedBuf.length !== actualBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
      return reservation === 'RESERVED_LAST' ? { status: 'locked' } : { status: 'invalid' }
    }
    if (!hasUpstashStaffStore() && (await isMfaChallengeConsumed(parsed.challengeId))) {
      return reservation === 'RESERVED_LAST' ? { status: 'locked' } : { status: 'invalid' }
    }

    let prevPhone = liveAccount.phoneE164
    let prevTelegramChatId = liveAccount.telegramChatId ?? null
    let prevChannels = liveAccount.verifiedPhoneChannels
    let prevConsumedExp = consumedMfaChallenges.get(parsed.challengeId)
    let didMutateLocal = false
    let finalPhone = parsed.phoneE164
    let finalTelegramChatId =
      parsed.channel === 'telegram'
        ? parsed.telegramChatId
        : liveAccount.phoneE164.trim() === parsed.phoneE164
          ? liveAccount.telegramChatId ?? null
          : null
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
          parsed.telegramChatId ?? '',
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
            if (
              removedStaffIds.has(current.id) ||
              current.passwordHash !== expectedHash ||
              current.role !== expectedRole ||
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
            prevTelegramChatId = current.telegramChatId ?? null
            prevChannels = [...current.verifiedPhoneChannels]
            prevConsumedExp = consumedMfaChallenges.get(parsed.challengeId)
            finalPhone = parsed.phoneE164
            finalTelegramChatId =
              parsed.channel === 'telegram'
                ? parsed.telegramChatId
                : current.phoneE164.trim() === parsed.phoneE164
                  ? current.telegramChatId ?? null
                  : null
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
            telegramChatId: finalTelegramChatId,
            verifiedPhoneChannels: finalChannels,
          }
        },
        {
          strict: true,
          extraKeys: [
            `bo:staff:mfa_consumed:${parsed.challengeId}`,
            `bo:staff:mfa_acct_fails:${liveAccount.id}`,
            `bo:staff:mfa_chal_fails:${parsed.challengeId}`,
          ],
          onRedisResult: (raw) => {
            if (typeof raw !== 'string') return
            try {
              const updated = normalizeStaffRecord(JSON.parse(raw) as Partial<StaffAccountRecord>)
              finalPhone = updated.phoneE164
              finalTelegramChatId = updated.telegramChatId ?? null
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
          live.telegramChatId = prevTelegramChatId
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
    let prevTelegramChatId = liveAccount.telegramChatId ?? null
    let didMutateChannel = false
    let finalPhone = liveAccount.phoneE164
    let finalTelegramChatId = channel === 'telegram' ? null : liveAccount.telegramChatId ?? null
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
        ],
        () => {
          const liveIdx = staffAccounts.findIndex((s) => s.id === liveAccount.id)
          if (liveIdx < 0 || removedStaffIds.has(liveAccount.id)) {
            throw new Error('Staff account not found.')
          }
          const current = staffAccounts[liveIdx]!
          if (!hasUpstashStaffStore()) {
            assertLocalAuthGuardValid(current, authGuard)
            prevChannels = [...current.verifiedPhoneChannels]
            prevTelegramChatId = current.telegramChatId ?? null
            finalPhone = current.phoneE164
            const phoneMatches = !expectedPhone || current.phoneE164.trim() === expectedPhone
            finalChannels = phoneMatches
              ? current.verifiedPhoneChannels.filter((c) => c !== channel)
              : [...current.verifiedPhoneChannels]
            finalTelegramChatId =
              phoneMatches && channel === 'telegram' ? null : current.telegramChatId ?? null
            didMutateChannel = true
          }
          staffAccounts[liveIdx] = {
            ...current,
            phoneE164: finalPhone,
            telegramChatId: finalTelegramChatId,
            verifiedPhoneChannels: finalChannels,
          }
        },
        {
          strict: true,
          onRedisResult: (raw) => {
            if (typeof raw !== 'string') return
            try {
              const updated = normalizeStaffRecord(JSON.parse(raw) as Partial<StaffAccountRecord>)
              finalPhone = updated.phoneE164
              finalTelegramChatId = updated.telegramChatId ?? null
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
        if (live) {
          live.verifiedPhoneChannels = prevChannels
          live.telegramChatId = prevTelegramChatId
        }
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
          `bo:staff:mfa_rc_chal:${challengeId}`,
          'bo:staff:revoked_sids',
          `bo:staff:mfa_consumed:${challengeId}`,
        ],
      }
    )
    if (!res.ok) {
      throw new Error(
        `Unable to check Backoffice recovery receipt in Upstash Redis (${res.error || 'unknown'}).`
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

    const totpVerifyRes = derivedTotpSecret
      ? verifyTotpCode({
          secret: derivedTotpSecret,
          code: cleanCode,
          lastUsedStep: liveAccount.lastUsedTotpStep ?? null,
        })
      : { valid: false, matchedStep: null }

    if (derivedTotpSecret && totpVerifyRes.valid) {
      const matchedStep =
        typeof totpVerifyRes.matchedStep === 'number' ? totpVerifyRes.matchedStep : -1
      let prevTotpConsumedExp = consumedMfaChallenges.get(pending.challengeId)
      let prevLastUsedStep = liveAccount.lastUsedTotpStep ?? null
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
            String(matchedStep),
          ],
          () => {
            if (!hasUpstashStaffStore()) {
              const current = staffAccounts.find((s) => s.id === liveAccount.id)
              if (
                !current ||
                removedStaffIds.has(current.id) ||
                current.passwordHash !== liveAccount.passwordHash ||
                current.role !== liveAccount.role
              ) {
                throw new Error('ERR_MFA_AUTH_STALE')
              }
              const cutoff = revokedStaffBeforeMs.get(current.id) ?? 0
              if (chalIssuedAtMs > 0 && chalIssuedAtMs <= cutoff) {
                throw new Error('ERR_MFA_AUTH_STALE')
              }
              if (
                matchedStep >= 0 &&
                typeof current.lastUsedTotpStep === 'number' &&
                matchedStep <= current.lastUsedTotpStep
              ) {
                throw new Error('ERR_CHALLENGE_REPLAY')
              }
              const nowMs = Date.now()
              for (const [k, exp] of consumedMfaChallenges.entries()) {
                if (exp <= nowMs) consumedMfaChallenges.delete(k)
              }
              if (consumedMfaChallenges.has(pending.challengeId)) {
                throw new Error('ERR_CHALLENGE_REPLAY')
              }
              prevTotpConsumedExp = consumedMfaChallenges.get(pending.challengeId)
              prevLastUsedStep = current.lastUsedTotpStep ?? null
              if (matchedStep >= 0) current.lastUsedTotpStep = matchedStep
              consumedMfaChallenges.set(
                pending.challengeId,
                nowMs + MFA_CHALLENGE_CONSUMED_TTL_SEC * 1000
              )
              didMutateTotpChallenge = true
            } else if (matchedStep >= 0) {
              const current = staffAccounts.find((s) => s.id === liveAccount.id)
              if (current) current.lastUsedTotpStep = matchedStep
            }
          },
          {
            strict: true,
            extraKeys: [
              `bo:staff:mfa_consumed:${pending.challengeId}`,
              `bo:staff:mfa_acct_fails:${liveAccount.id}`,
              `bo:staff:mfa_chal_fails:${pending.challengeId}`,
            ],
          }
        )
        if (!hasUpstashStaffStore()) {
          const nowMs = Date.now()
          decrementLocalFailureCount(mfaAccountFailures, liveAccount.id, nowMs)
          decrementLocalFailureCount(mfaChallengeFailures, pending.challengeId, nowMs)
        }
        return { status: 'ok', staffId: liveAccount.id }
      } catch (err) {
        if (!hasUpstashStaffStore() && didMutateTotpChallenge) {
          if (prevTotpConsumedExp === undefined) consumedMfaChallenges.delete(pending.challengeId)
          else consumedMfaChallenges.set(pending.challengeId, prevTotpConsumedExp)
          const current = staffAccounts.find((s) => s.id === liveAccount.id)
          if (current) current.lastUsedTotpStep = prevLastUsedStep
        }
        if (
          err instanceof Error &&
          (err.message.includes('ERR_MFA_AUTH_STALE') || err.message.includes('ERR_CHALLENGE_REPLAY'))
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
        computePhoneOtpChallengeTag(liveAccount.id, `${pending.otpChannel}:${activePhone}:${cleanCode}`),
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
                `bo:staff:mfa_consumed:${pending.challengeId}`,
                `bo:staff:mfa_acct_fails:${liveAccount.id}`,
                `bo:staff:mfa_chal_fails:${pending.challengeId}`,
              ],
            }
          )
          if (!hasUpstashStaffStore()) {
            const nowMs = Date.now()
            decrementLocalFailureCount(mfaAccountFailures, liveAccount.id, nowMs)
            decrementLocalFailureCount(mfaChallengeFailures, pending.challengeId, nowMs)
          }
          return { status: 'ok', staffId: liveAccount.id }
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
    const emptySentinel = `__EMPTY_ARR_${randomUUID()}__`
    const candidateSid = allocateStaffSessionId(liveAccount)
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
              (chalIssuedAtMs > 0 && chalIssuedAtMs <= cutoff)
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
            `bo:staff:mfa_rc_chal:${pending.challengeId}`,
            `bo:staff:mfa_consumed:${pending.challengeId}`,
            `bo:staff:mfa_acct_fails:${liveAccount.id}`,
            `bo:staff:mfa_chal_fails:${pending.challengeId}`,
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
  const payload = `pkc|${purpose}|${challenge}|${encodeURIComponent(staffId)}|${nonce}`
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
  let staffId: string
  try {
    staffId = encStaffId ? decodeURIComponent(encStaffId) : ''
  } catch {
    return null
  }
  const consumed = await consumeMfaChallengeOnce(`pkc_${nonce}`)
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

type MinimalCborValue =
  | number
  | boolean
  | null
  | undefined
  | string
  | Buffer
  | MinimalCborValue[]
  | Map<number | string, MinimalCborValue>

function decodeWebAuthnCbor(buf: Buffer): { value: MinimalCborValue; bytesRead: number } {
  if (buf.length === 0 || buf.length > 32_768) throw new Error('Invalid CBOR payload.')
  let offset = 0
  const readUint = (info: number): number => {
    if (info < 24) return info
    if (info === 24) {
      if (offset + 1 > buf.length) throw new Error('Truncated CBOR uint8.')
      return buf[offset++]!
    }
    if (info === 25) {
      if (offset + 2 > buf.length) throw new Error('Truncated CBOR uint16.')
      const v = buf.readUInt16BE(offset)
      offset += 2
      return v
    }
    if (info === 26) {
      if (offset + 4 > buf.length) throw new Error('Truncated CBOR uint32.')
      const v = buf.readUInt32BE(offset)
      offset += 4
      return v
    }
    if (info === 27) {
      if (offset + 8 > buf.length) throw new Error('Truncated CBOR uint64.')
      const big = buf.readBigUInt64BE(offset)
      offset += 8
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('CBOR uint64 overflow.')
      return Number(big)
    }
    throw new Error('Unsupported CBOR length.')
  }
  const readItem = (depth: number): MinimalCborValue => {
    if (depth > 8 || offset >= buf.length) throw new Error('Invalid CBOR stream.')
    const initial = buf[offset++]!
    const major = initial >>> 5
    const info = initial & 0x1f
    if (major === 0) return readUint(info)
    if (major === 1) return -1 - readUint(info)
    if (major === 2) {
      const len = readUint(info)
      if (offset + len > buf.length) throw new Error('Truncated CBOR bytes.')
      const slice = Buffer.from(buf.subarray(offset, offset + len))
      offset += len
      return slice
    }
    if (major === 3) {
      const len = readUint(info)
      if (offset + len > buf.length) throw new Error('Truncated CBOR text.')
      const str = buf.subarray(offset, offset + len).toString('utf8')
      offset += len
      return str
    }
    if (major === 4) {
      const count = readUint(info)
      if (count > 256) throw new Error('CBOR array limit exceeded.')
      const arr: MinimalCborValue[] = []
      for (let i = 0; i < count; i += 1) arr.push(readItem(depth + 1))
      return arr
    }
    if (major === 5) {
      const count = readUint(info)
      if (count > 128) throw new Error('CBOR map limit exceeded.')
      const map = new Map<number | string, MinimalCborValue>()
      for (let i = 0; i < count; i += 1) {
        const k = readItem(depth + 1)
        if ((typeof k !== 'number' && typeof k !== 'string') || map.has(k)) {
          throw new Error('Invalid CBOR map key.')
        }
        map.set(k, readItem(depth + 1))
      }
      return map
    }
    if (major === 7) {
      if (info === 20) return false
      if (info === 21) return true
      if (info === 22) return null
      if (info === 23) return undefined
    }
    throw new Error('Unsupported CBOR type.')
  }
  const value = readItem(0)
  return { value, bytesRead: offset }
}

function coseMapToSpkiDerBase64Url(coseMap: Map<number | string, MinimalCborValue>): {
  publicKeySpkiBase64: string
  coseAlgorithm: number
} {
  const kty = coseMap.get(1)
  const alg = coseMap.get(3)
  if (kty === 2 && alg === -7) {
    const crv = coseMap.get(-1)
    const x = coseMap.get(-2)
    const y = coseMap.get(-3)
    if (crv !== 1 || !Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32) {
      throw new Error('Invalid COSE P-256 key.')
    }
    const pub = createPublicKey({
      key: { kty: 'EC', crv: 'P-256', x: x.toString('base64url'), y: y.toString('base64url') },
      format: 'jwk',
    })
    return {
      publicKeySpkiBase64: Buffer.from(pub.export({ type: 'spki', format: 'der' })).toString('base64url'),
      coseAlgorithm: -7,
    }
  }
  if (kty === 1 && alg === -8) {
    const crv = coseMap.get(-1)
    const x = coseMap.get(-2)
    if (crv !== 6 || !Buffer.isBuffer(x) || x.length !== 32) {
      throw new Error('Invalid COSE Ed25519 key.')
    }
    const pub = createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: x.toString('base64url') },
      format: 'jwk',
    })
    return {
      publicKeySpkiBase64: Buffer.from(pub.export({ type: 'spki', format: 'der' })).toString('base64url'),
      coseAlgorithm: -8,
    }
  }
  if (kty === 3 && alg === -257) {
    const n = coseMap.get(-1)
    const e = coseMap.get(-2)
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e) || n.length < 256 || n.length > 512 || e.length < 1 || e.length > 8) {
      throw new Error('Invalid COSE RS256 key.')
    }
    let exp = 0n
    for (const byte of e) exp = (exp << 8n) | BigInt(byte)
    if (exp < 65537n || (exp & 1n) === 0n) throw new Error('Unsafe RS256 exponent.')
    const pub = createPublicKey({
      key: { kty: 'RSA', n: n.toString('base64url'), e: e.toString('base64url') },
      format: 'jwk',
    })
    return {
      publicKeySpkiBase64: Buffer.from(pub.export({ type: 'spki', format: 'der' })).toString('base64url'),
      coseAlgorithm: -257,
    }
  }
  throw new Error('Unsupported WebAuthn COSE algorithm.')
}

export async function removeStaffPasskey(params: {
  staffId: string
  passkeyId: string
}): Promise<Array<{ id: string; label: string; createdAt: string; credentialId: string }> | null> {
  const targetId = params.passkeyId.trim()
  if (!targetId) return null
  return runSerializedStaffMutation(async () => {
    await ensureStaffStateHydrated()
    const liveAccount = staffAccounts.find((s) => s.id === params.staffId)
    if (!liveAccount || removedStaffIds.has(liveAccount.id)) return null
    const prevList = [...(staffWebauthnPasskeys.get(liveAccount.id) ?? [])]
    const prevLegacyPasskeys = [...liveAccount.passkeys]
    const envBoot = resolveConfiguredEnvBootstrapOwner()
    let redisWebauthn: StaffWebAuthnPasskeyRecord[] | null = null
    try {
      await commitDurableStaffMutation(
        ['remove_passkey', liveAccount.id, JSON.stringify(liveAccount), '', targetId, envBoot?.id ?? '', envBoot?.email ?? ''],
        () => {
          const nextWa = redisWebauthn ?? (staffWebauthnPasskeys.get(liveAccount.id) ?? []).filter((pk) => pk.id !== targetId && pk.credentialId !== targetId)
          staffWebauthnPasskeys.set(liveAccount.id, nextWa)
          const currentStaff = staffAccounts.find((s) => s.id === liveAccount.id)
          if (currentStaff) currentStaff.passkeys = currentStaff.passkeys.filter((pk) => pk.id !== targetId && pk.credentialId !== targetId)
        },
        {
          strict: true, extraKeys: ['bo:staff:webauthn_passkeys'], localStore: 'webauthn',
          onRedisResult: (raw) => { if (typeof raw === 'string') { try { redisWebauthn = normalizeWebauthnPasskeyList(JSON.parse(raw)) } catch { /* keep filtered */ } } },
        }
      )
    } catch (err) {
      staffWebauthnPasskeys.set(liveAccount.id, prevList)
      const rollbackStaff = staffAccounts.find((s) => s.id === liveAccount.id)
      if (rollbackStaff) rollbackStaff.passkeys = prevLegacyPasskeys
      throw err
    }
    const updatedAccount = staffAccounts.find((s) => s.id === liveAccount.id) ?? liveAccount
    return listVerifiedStaffWebAuthnPasskeys(updatedAccount).map((pk) => ({
      id: pk.id, label: pk.label, createdAt: pk.createdAt, credentialId: pk.credentialId,
    }))
  })
}

export async function registerStaffPasskey(params: {
  staffId: string
  credentialId: string
  attestationObject: string
  clientDataJSON: string
  expectedChallenge: string
  expectedOrigin: string
  expectedRpId: string
  label?: string
  expectedPasswordHash?: string
  expectedRole?: StaffRole
  authorizingSid?: string
  authorizingIssuedAtMs?: number
}): Promise<{ id: string; label: string; createdAt: string; credentialId: string } | null> {
  const cleanCredId = params.credentialId.trim()
  const cleanAttObj = params.attestationObject.trim()
  if (!cleanCredId || !cleanAttObj || !params.clientDataJSON) return null
  let clientData: {
    type?: unknown
    challenge?: unknown
    origin?: unknown
    crossOrigin?: unknown
    topOrigin?: unknown
  }
  try {
    clientData = JSON.parse(Buffer.from(params.clientDataJSON, 'base64url').toString('utf8')) as {
      type?: unknown
      challenge?: unknown
      origin?: unknown
      crossOrigin?: unknown
      topOrigin?: unknown
    }
  } catch {
    return null
  }
  if (
    clientData?.type !== 'webauthn.create' ||
    typeof clientData?.challenge !== 'string' ||
    clientData.origin !== params.expectedOrigin ||
    (clientData.crossOrigin !== undefined && clientData.crossOrigin !== false) ||
    clientData.topOrigin !== undefined
  ) {
    return null
  }
  const actualChal = Buffer.from(clientData.challenge, 'base64url')
  const expectedChal = Buffer.from(params.expectedChallenge, 'base64url')
  if (actualChal.length === 0 || actualChal.length !== expectedChal.length || !timingSafeEqual(actualChal, expectedChal)) {
    return null
  }
  let cleanSpki = ''
  let coseAlgorithm = -7
  let initialSignCount = 0
  try {
    const attBytes = Buffer.from(cleanAttObj, 'base64url')
    const { value: attMap, bytesRead } = decodeWebAuthnCbor(attBytes)
    if (bytesRead !== attBytes.length || !(attMap instanceof Map)) return null
    const authDataBuf = attMap.get('authData')
    if (!Buffer.isBuffer(authDataBuf) || authDataBuf.length < 55) return null
    const expectedRpHash = createHash('sha256').update(params.expectedRpId, 'utf8').digest()
    if (!timingSafeEqual(authDataBuf.subarray(0, 32), expectedRpHash)) return null
    const flags = authDataBuf[32]!
    const up = (flags & 0x01) !== 0
    const uv = (flags & 0x04) !== 0
    const be = (flags & 0x08) !== 0
    const bs = (flags & 0x10) !== 0
    const at = (flags & 0x40) !== 0
    const ed = (flags & 0x80) !== 0
    if (!up || !uv || !at || (!be && bs)) return null
    initialSignCount = authDataBuf.readUInt32BE(33)
    const credIdLen = authDataBuf.readUInt16BE(53)
    if (credIdLen < 16 || credIdLen > 1023 || 55 + credIdLen >= authDataBuf.length) return null
    const attestedCredBytes = authDataBuf.subarray(55, 55 + credIdLen)
    const claimedCredBytes = Buffer.from(cleanCredId, 'base64url')
    if (attestedCredBytes.length !== claimedCredBytes.length || !timingSafeEqual(attestedCredBytes, claimedCredBytes)) {
      return null
    }
    const coseSlice = authDataBuf.subarray(55 + credIdLen)
    const { value: coseVal, bytesRead: coseRead } = decodeWebAuthnCbor(coseSlice)
    if (!(coseVal instanceof Map)) return null
    if (!ed && coseRead !== coseSlice.length) return null
    if (ed) {
      if (coseRead >= coseSlice.length) return null
      const extSlice = coseSlice.subarray(coseRead)
      const { value: extVal, bytesRead: extRead } = decodeWebAuthnCbor(extSlice)
      if (!(extVal instanceof Map) || extRead !== extSlice.length) return null
    }
    const extracted = coseMapToSpkiDerBase64Url(coseVal)
    cleanSpki = extracted.publicKeySpkiBase64
    coseAlgorithm = extracted.coseAlgorithm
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
    const duplicateExists = staffAccounts.some(
      (s) =>
        !removedStaffIds.has(s.id) &&
        listVerifiedStaffWebAuthnPasskeys(s).some((pk) => pk.credentialId === cleanCredId)
    )
    if (duplicateExists) return null
    let prevWebauthn = staffWebauthnPasskeys.get(liveAccount.id) ?? []
    let didMutatePasskey = false
    const entry: StaffWebAuthnPasskeyRecord = {
      id: `pk_${randomUUID().slice(0, 10)}`,
      label:
        (params.label || '').trim() ||
        `Backoffice Passkey #${listVerifiedStaffWebAuthnPasskeys(liveAccount).length + 1}`,
      createdAt: new Date().toISOString(),
      credentialId: cleanCredId,
      publicKeySpkiBase64: cleanSpki,
      coseAlgorithm,
      signCount: initialSignCount,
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
  userHandle?: string | null
  requireUserHandle?: boolean
  expectedChallenge: string
  expectedOrigin: string
  expectedRpId: string
}): Promise<StaffAccountRecord | null> {
  const cleanCredId = params.credentialId.trim()
  if (!cleanCredId || !params.authenticatorData || !params.clientDataJSON || !params.signature) {
    return null
  }
  let clientDataBuf: Buffer
  let clientData: {
    type?: unknown
    challenge?: unknown
    origin?: unknown
    crossOrigin?: unknown
    topOrigin?: unknown
  }
  try {
    clientDataBuf = Buffer.from(params.clientDataJSON, 'base64url')
    clientData = JSON.parse(clientDataBuf.toString('utf8')) as {
      type?: unknown
      challenge?: unknown
      origin?: unknown
      crossOrigin?: unknown
      topOrigin?: unknown
    }
  } catch {
    return null
  }
  if (
    clientData?.type !== 'webauthn.get' ||
    typeof clientData?.challenge !== 'string' ||
    clientData.origin !== params.expectedOrigin ||
    (clientData.crossOrigin !== undefined && clientData.crossOrigin !== false) ||
    clientData.topOrigin !== undefined
  ) {
    return null
  }
  const actualChal = Buffer.from(clientData.challenge, 'base64url')
  const expectedChal = Buffer.from(params.expectedChallenge, 'base64url')
  if (actualChal.length === 0 || actualChal.length !== expectedChal.length || !timingSafeEqual(actualChal, expectedChal)) {
    return null
  }
  const authDataBuf = Buffer.from(params.authenticatorData, 'base64url')
  if (authDataBuf.length < 37) return null
  const expectedRpHash = createHash('sha256').update(params.expectedRpId, 'utf8').digest()
  if (!timingSafeEqual(authDataBuf.subarray(0, 32), expectedRpHash)) return null
  const flags = authDataBuf[32]!
  const be = (flags & 0x08) !== 0
  const bs = (flags & 0x10) !== 0
  const at = (flags & 0x40) !== 0
  const ed = (flags & 0x80) !== 0
  if ((flags & 0x01) === 0 || (flags & 0x04) === 0 || at || (!be && bs)) return null
  if (!ed && authDataBuf.length !== 37) return null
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
    const expectedHandleBuf = Buffer.from(matchedStaff.id, 'utf8')
    const rawUserHandle = params.userHandle
    if (rawUserHandle === undefined || rawUserHandle === null) {
      if (params.requireUserHandle) return null
    } else {
      if (typeof rawUserHandle !== 'string' || !rawUserHandle.trim()) return null
      const actualHandleBuf = Buffer.from(rawUserHandle.trim(), 'base64url')
      if (actualHandleBuf.length !== expectedHandleBuf.length || !timingSafeEqual(actualHandleBuf, expectedHandleBuf)) {
        return null
      }
    }
    const pk = matchedPk
    if (((pk.signCount ?? 0) > 0 || nextSignCount > 0) && nextSignCount <= (pk.signCount ?? 0)) {
      return null
    }
    try {
      const pubKey = createPublicKey({
        key: Buffer.from(pk.publicKeySpkiBase64, 'base64url'),
        format: 'der',
        type: 'spki',
      })
      const alg =
        typeof pk.coseAlgorithm === 'number'
          ? pk.coseAlgorithm
          : pubKey.asymmetricKeyType === 'ed25519'
            ? -8
            : pubKey.asymmetricKeyType === 'rsa'
              ? -257
              : -7
      const sigOk =
        alg === -8
          ? verifyCryptoSignature(null, signedPayload, pubKey, sigBuf)
          : alg === -7
            ? sigBuf.length >= 8 && sigBuf[0] === 0x30 && verifyCryptoSignature('sha256', signedPayload, pubKey, sigBuf)
            : verifyCryptoSignature('sha256', signedPayload, pubKey, sigBuf)
      if (!sigOk) {
        return null
      }
    } catch {
      return null
    }
    if (nextSignCount > (pk.signCount ?? 0)) {
      let prevWebauthn = staffWebauthnPasskeys.get(matchedStaff.id) ?? []
      const inWebauthnMap = prevWebauthn.some((item) => item.credentialId === cleanCredId)
      let prevLegacy = matchedStaff.passkeys
      let didMutateSignCount = false
      let finalWebauthn = prevWebauthn.map((item) =>
        item.credentialId === cleanCredId ? { ...item, signCount: nextSignCount } : item
      )
      let finalLegacy = prevLegacy.map((item) =>
        item.credentialId === cleanCredId ? { ...item, signCount: nextSignCount } : item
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
          ],
          () => {
            if (inWebauthnMap) {
              if (!hasUpstashStaffStore()) {
                const currentList = staffWebauthnPasskeys.get(matchedStaff!.id) ?? []
                const targetPk = currentList.find((item) => item.credentialId === cleanCredId)
                if (!targetPk) throw new Error('ERR_PASSKEY_NOT_FOUND')
                if ((targetPk.signCount ?? 0) > 0 && nextSignCount <= (targetPk.signCount ?? 0)) {
                  throw new Error('ERR_PASSKEY_SIGN_COUNT_STALE')
                }
                prevWebauthn = [...currentList]
                finalWebauthn = currentList.map((item) =>
                  item.credentialId === cleanCredId ? { ...item, signCount: nextSignCount } : item
                )
                didMutateSignCount = true
              }
              staffWebauthnPasskeys.set(matchedStaff!.id, finalWebauthn)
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
                finalLegacy = currentLegacy.map((item) =>
                  item.credentialId === cleanCredId ? { ...item, signCount: nextSignCount } : item
                )
                didMutateSignCount = true
              }
              staffAccounts[liveIdx] = {
                ...staffAccounts[liveIdx]!,
                passkeys: finalLegacy,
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
          (err.message.includes('ERR_PASSKEY_SIGN_COUNT_STALE') ||
            err.message.includes('ERR_PASSKEY_NOT_FOUND') ||
            err.message.includes('not found'))
        ) {
          return null
        }
        throw err
      }
    }
    return matchedStaff
  })
}

function allocateStaffSessionId(account: StaffAccountRecord, issuedAtMs = Date.now()): string {
  const safeIssuedAtMs = Math.max(issuedAtMs, (revokedStaffBeforeMs.get(account.id) ?? 0) + 1)
  const credTag = computeStaffCredTag(account)
  return `bo_${encodeURIComponent(account.id)}__${safeIssuedAtMs.toString(36)}_${credTag}_${randomUUID().replace(/-/g, '')}`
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
  })
  return sid
}

export function createStaffSessionId(staffId: string): string {
  const account = staffAccounts.find((s) => s.id === staffId)
  if (!account || removedStaffIds.has(account.id)) {
    throw new Error('Staff account not found.')
  }
  const issuedAtMs = Math.max(Date.now(), (revokedStaffBeforeMs.get(account.id) ?? 0) + 1)
  const sid = allocateStaffSessionId(account, issuedAtMs)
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
): { staffId: string; issuedAtMs: number; credTag: string | null } | null {
  if (!sid.startsWith('bo_')) return null
  const sepIdx = sid.indexOf('__')
  if (sepIdx <= 3) return null
  const rawStaffId = sid.slice(3, sepIdx)
  const parts = sid.slice(sepIdx + 2).split('_')
  if (parts.length < 2) return null
  const issuedAtMs = Number.parseInt(parts[0] || '', 36)
  if (!Number.isFinite(issuedAtMs) || issuedAtMs <= 0) return null
  const credTag = parts.length >= 3 && /^[a-f0-9]{16}$/i.test(parts[1] || '') ? parts[1]! : null
  try {
    const staffId = decodeURIComponent(rawStaffId)
    return staffId ? { staffId, issuedAtMs, credTag } : null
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
    return NextResponse.json(
      { ok: false, error: 'Cross-origin request forbidden.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    )
  }
  return null
}

export async function readBoundedRequestText(
  request: Request,
  maxBytes: number
): Promise<string | null> {
  const rawCl = request.headers.get('content-length')?.trim()
  if (rawCl) {
    const cl = Number(rawCl)
    if (!Number.isFinite(cl) || cl < 0 || cl > maxBytes) return null
  }
  if (request.body && typeof request.body.getReader === 'function') {
    const reader = request.body.getReader()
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
            return null
          }
          chunks.push(value)
        }
      }
    } finally {
      reader.releaseLock()
    }
    return Buffer.concat(chunks).toString('utf8')
  }
  const raw = await request.text()
  return Buffer.byteLength(raw, 'utf8') > maxBytes ? null : raw
}

export async function getServerAuthorizingSessionMeta(): Promise<{
  sid: string
  issuedAtMs: number
} | null> {
  const jar = await cookies()
  const raw = jar.get(BACKOFFICE_SESSION_COOKIE)?.value
  if (!raw) return null
  const sid = verifyHmacSessionToken(raw, resolveBackofficeSecret())
  if (!sid || revokedSessionIds.has(sid)) return null
  const parsed = parseStatelessStaffSessionId(sid)
  if (!parsed || parsed.issuedAtMs <= 0) return null
  return { sid, issuedAtMs: parsed.issuedAtMs }
}

export const getServerBackofficeViewer = cache(async (): Promise<BackofficeViewer> => {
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
  let issuedAtMs: number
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
      totpOtpAuthUri: staffAccount.totpEnabled ? null : buildBackofficeTotpUri(staffAccount),
      passkeys: listVerifiedStaffWebAuthnPasskeys(staffAccount).map((pk) => ({
        id: pk.id,
        label: pk.label,
        createdAt: pk.createdAt,
        credentialId: pk.credentialId,
      })),
      totpEnabled: staffAccount.totpEnabled,
      recoveryCodesRemaining: staffAccount.recoveryCodeHashes.length,
      phoneE164: staffAccount.phoneE164,
      telegramChatId: staffAccount.telegramChatId ?? null,
      verifiedPhoneChannels: staffAccount.verifiedPhoneChannels,
    },
  }
})
