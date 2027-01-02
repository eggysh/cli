/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  createHash,
  createHmac,
  createPublicKey,
  randomBytes,
  randomInt,
  timingSafeEqual,
  verify as cryptoVerify,
} from 'node:crypto'
import { isIP } from 'node:net'
import { MFA_METHOD_KINDS, type MfaMethodKind } from './enums/index.js'
import { AppHttpError } from './errors.js'
import type { PublicPhoneSecurityStatus } from './messaging-types.js'
import { getPublicSuffixLabelCount } from './presets/public-suffix-list.js'
import { renderQrCodeSvg } from './qr-svg.js'

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const RECOVERY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

export const TOTP_PERIOD_SECONDS = 30
export const TOTP_DIGITS = 6
export const RECOVERY_CODE_COUNT = 10
export const MFA_CHALLENGE_TTL_SECONDS = 300 // 5 minutes
export const MFA_MAX_ATTEMPTS = 5

export { MFA_METHOD_KINDS, type MfaMethodKind }

export interface PublicPasskeySummary {
  id: string
  name: string
  credentialIdPreview: string
  deviceType: 'singleDevice' | 'multiDevice'
  backedUp: boolean
  transports: string[]
  lastUsedAt: string | null
  createdAt: string
}

export interface MfaSecurityStatusPayload {
  totpEnabled: boolean
  totpVerifiedAt: string | null
  totpIssuer?: string
  mustChangePassword?: boolean
  recoveryCodesRemaining: number
  passkeys: PublicPasskeySummary[]
  mfaActive: boolean
  phoneSecurity?: PublicPhoneSecurityStatus
}

export interface WebAuthnCreationOptionsJson {
  challenge: string
  challengeToken: string
  rp: { name: string; id: string }
  user: { id: string; name: string; displayName: string }
  pubKeyCredParams: Array<{ type: 'public-key'; alg: number }>
  timeout: number
  attestation: 'none'
  excludeCredentials: Array<{
    id: string
    type: 'public-key'
    transports?: string[]
  }>
  authenticatorSelection: {
    residentKey: 'preferred'
    userVerification: 'preferred'
  }
}

export interface WebAuthnRequestOptionsJson {
  challenge: string
  challengeToken: string
  rpId: string
  timeout: number
  userVerification: 'preferred'
  allowCredentials: Array<{
    id: string
    type: 'public-key'
    transports?: string[]
  }>
}

export function encodeBase32(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let output = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]!
      bits -= 5
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31]!
  }
  return output
}

export function decodeBase32(raw: string): Buffer {
  const cleaned = raw.toUpperCase().replace(/[\s=-]+/g, '')
  if (!cleaned) {
    throw new AppHttpError(400, 'Invalid Base32 TOTP secret.')
  }
  let bits = 0
  let value = 0
  const out: number[] = []
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]!)
    if (idx === -1) {
      throw new AppHttpError(400, 'Invalid character in Base32 TOTP secret.')
    }
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  if (out.length === 0) {
    throw new AppHttpError(400, 'Invalid Base32 TOTP secret.')
  }
  return Buffer.from(out)
}

export function generateTotpSecret(byteLength = 20): string {
  return encodeBase32(randomBytes(byteLength))
}

export function formatManualTotpKey(secret: string): string {
  return secret
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/(.{4})/g, '$1 ')
    .trim()
}

export function buildTotpOtpAuthUri(params: {
  secret: string
  accountName: string
  issuer?: string
}): string {
  const issuer = (params.issuer ?? 'Eggy').trim() || 'Eggy'
  const account = params.accountName.trim()
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`
  const cleanSecret = params.secret.replace(/\s+/g, '').toUpperCase()
  const query = [
    `secret=${encodeURIComponent(cleanSecret)}`,
    `issuer=${encodeURIComponent(issuer)}`,
    'algorithm=SHA1',
    `digits=${String(TOTP_DIGITS)}`,
    `period=${String(TOTP_PERIOD_SECONDS)}`,
  ].join('&')
  return `otpauth://totp/${label}?${query}`
}

export function buildTotpSetupPayload(params: {
  secret: string
  accountName: string
  issuer?: string
}): {
  secret: string
  manualEntryKey: string
  otpauthUri: string
  qrSvg: string
} {
  const otpauthUri = buildTotpOtpAuthUri(params)
  return {
    secret: params.secret,
    manualEntryKey: formatManualTotpKey(params.secret),
    otpauthUri,
    qrSvg: renderQrCodeSvg(otpauthUri),
  }
}

export function computeHotpCode(
  secretBytes: Buffer,
  counterStep: number,
  digits = TOTP_DIGITS
): string {
  if (!Number.isInteger(counterStep) || counterStep < 0) {
    throw new AppHttpError(400, 'Invalid TOTP time-step counter.')
  }
  const counterBuf = Buffer.alloc(8)
  counterBuf.writeBigUInt64BE(BigInt(counterStep))
  const digest = createHmac('sha1', secretBytes).update(counterBuf).digest()
  const offset = digest[digest.length - 1]! & 0x0f
  const binary =
    ((digest[offset]! & 0x7f) << 24) |
    ((digest[offset + 1]! & 0xff) << 16) |
    ((digest[offset + 2]! & 0xff) << 8) |
    (digest[offset + 3]! & 0xff)
  const mod = 10 ** digits
  return String(binary % mod).padStart(digits, '0')
}

export function generateTotpCode(
  base32Secret: string,
  nowMs = Date.now(),
  periodSeconds = TOTP_PERIOD_SECONDS
): string {
  const secretBytes = decodeBase32(base32Secret)
  const step = Math.floor(nowMs / 1000 / periodSeconds)
  return computeHotpCode(secretBytes, step, TOTP_DIGITS)
}

export function verifyTotpCode(params: {
  secret: string
  code: string
  nowMs?: number
  windowSteps?: number
  lastUsedStep?: number | null
}): { valid: boolean; matchedStep: number | null; replayBlocked?: boolean } {
  const cleanCode = params.code.replace(/[\s-]+/g, '')
  if (!/^\d{6}$/.test(cleanCode)) {
    return { valid: false, matchedStep: null }
  }
  const secretBytes = decodeBase32(params.secret)
  const nowMs = params.nowMs ?? Date.now()
  const currentStep = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS)
  const windowSteps = params.windowSteps ?? 1
  const codeBuf = Buffer.from(cleanCode, 'utf8')

  let matchedStep: number | null = null
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const step = currentStep + delta
    if (step < 0) continue
    const candidate = Buffer.from(computeHotpCode(secretBytes, step, TOTP_DIGITS), 'utf8')
    if (candidate.length === codeBuf.length && timingSafeEqual(candidate, codeBuf)) {
      matchedStep = step
      break
    }
  }

  if (matchedStep === null) {
    return { valid: false, matchedStep: null }
  }

  if (
    typeof params.lastUsedStep === 'number' &&
    Number.isInteger(params.lastUsedStep) &&
    matchedStep <= params.lastUsedStep
  ) {
    return { valid: false, matchedStep: null, replayBlocked: true }
  }

  return { valid: true, matchedStep }
}

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const codes: string[] = []
  const seen = new Set<string>()
  while (codes.length < count) {
    let raw = ''
    for (let i = 0; i < 8; i++) {
      raw += RECOVERY_ALPHABET[randomInt(0, RECOVERY_ALPHABET.length)]!
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4, 8)}`
    if (!seen.has(formatted)) {
      seen.add(formatted)
      codes.push(formatted)
    }
  }
  return codes
}

const RECOVERY_HMAC_V2_PREFIX = 'hmac:v2:'

export function normalizeRecoveryCode(raw: string): string {
  return raw.normalize('NFKC').toUpperCase().replace(/[\s-]+/g, '')
}

function computeLegacyUnkeyedRecoveryHashV1(normalized: string, userId: string): string {
  return createHash('sha256')
    .update(`eggy:recovery:v1:${userId}:${normalized}`, 'utf8')
    .digest('hex')
}

export function hashRecoveryCode(
  rawCode: string,
  userId: string,
  secret?: string | null
): string {
  const normalized = normalizeRecoveryCode(rawCode)
  const cleanSecret = secret?.trim()
  if (!cleanSecret || cleanSecret.length < 16) {
    throw new AppHttpError(
      500,
      'Recovery code HMAC secret (>= 16 characters) is required.'
    )
  }
  const mac = createHmac('sha256', cleanSecret)
    .update(`eggy:recovery:v2:${userId}:${normalized}`, 'utf8')
    .digest('hex')
  return `${RECOVERY_HMAC_V2_PREFIX}${mac}`
}

export function verifyAndConsumeRecoveryCode(params: {
  rawCode: string
  userId: string
  storedHashes: readonly string[]
  secret?: string | null
  previousSecrets?: readonly string[]
}): { valid: boolean; matchedHash: string | null; remainingHashes: string[] } {
  const normalized = normalizeRecoveryCode(params.rawCode)
  if (!/^[A-Z0-9]{8}$/.test(normalized)) {
    return { valid: false, matchedHash: null, remainingHashes: [...params.storedHashes] }
  }
  const legacyV1Buf = Buffer.from(computeLegacyUnkeyedRecoveryHashV1(normalized, params.userId), 'utf8')
  const candidateHmacBufs: Buffer[] = []
  const allSecrets = [
    params.secret?.trim() || '',
    ...(params.previousSecrets ?? []).map((s) => s.trim()),
  ].filter((s) => s.length >= 16)
  for (const sec of allSecrets) {
    candidateHmacBufs.push(
      Buffer.from(hashRecoveryCode(normalized, params.userId, sec), 'utf8')
    )
  }

  let matchedIndex = -1
  for (let i = 0; i < params.storedHashes.length; i++) {
    const storedStr = params.storedHashes[i]!
    const storedBuf = Buffer.from(storedStr, 'utf8')
    if (storedStr.startsWith(RECOVERY_HMAC_V2_PREFIX)) {
      for (const hmacBuf of candidateHmacBufs) {
        if (storedBuf.length === hmacBuf.length && timingSafeEqual(storedBuf, hmacBuf)) {
          matchedIndex = i
        }
      }
    } else if (
      storedBuf.length === legacyV1Buf.length &&
      timingSafeEqual(storedBuf, legacyV1Buf)
    ) {
      matchedIndex = i
    }
  }
  if (matchedIndex === -1) {
    return { valid: false, matchedHash: null, remainingHashes: [...params.storedHashes] }
  }
  const matchedHash = params.storedHashes[matchedIndex]!
  const remainingHashes = params.storedHashes.filter((_, idx) => idx !== matchedIndex)
  return { valid: true, matchedHash, remainingHashes }
}

// ============================================================================
// Zero-Dependency Minimal CBOR Decoder & WebAuthn / FIDO2 Verifier
// ============================================================================

const MAX_CBOR_BYTES = 32_768
const MAX_CBOR_DEPTH = 8

type CborValue =
  | number
  | boolean
  | null
  | undefined
  | string
  | Buffer
  | CborValue[]
  | Map<number | string, CborValue>

function decodeCborBuffer(buf: Buffer): { value: CborValue; bytesRead: number } {
  if (buf.length === 0 || buf.length > MAX_CBOR_BYTES) {
    throw new AppHttpError(400, 'Invalid or oversized WebAuthn CBOR payload.')
  }

  let offset = 0

  function readUint(additionalInfo: number): number {
    if (additionalInfo < 24) return additionalInfo
    if (additionalInfo === 24) {
      if (offset + 1 > buf.length) throw new AppHttpError(400, 'Truncated CBOR uint8.')
      return buf[offset++]!
    }
    if (additionalInfo === 25) {
      if (offset + 2 > buf.length) throw new AppHttpError(400, 'Truncated CBOR uint16.')
      const v = buf.readUInt16BE(offset)
      offset += 2
      return v
    }
    if (additionalInfo === 26) {
      if (offset + 4 > buf.length) throw new AppHttpError(400, 'Truncated CBOR uint32.')
      const v = buf.readUInt32BE(offset)
      offset += 4
      return v
    }
    if (additionalInfo === 27) {
      if (offset + 8 > buf.length) throw new AppHttpError(400, 'Truncated CBOR uint64.')
      const big = buf.readBigUInt64BE(offset)
      offset += 8
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new AppHttpError(400, 'CBOR integer exceeds safe bounds.')
      }
      return Number(big)
    }
    throw new AppHttpError(400, 'Indefinite or reserved CBOR length is not permitted.')
  }

  function readItem(depth: number): CborValue {
    if (depth > MAX_CBOR_DEPTH) {
      throw new AppHttpError(400, 'CBOR nesting depth exceeded.')
    }
    if (offset >= buf.length) {
      throw new AppHttpError(400, 'Unexpected end of CBOR stream.')
    }
    const initial = buf[offset++]!
    const major = initial >>> 5
    const info = initial & 0x1f

    switch (major) {
      case 0:
        return readUint(info)
      case 1:
        return -1 - readUint(info)
      case 2: {
        const len = readUint(info)
        if (offset + len > buf.length) throw new AppHttpError(400, 'Truncated CBOR byte string.')
        const slice = Buffer.from(buf.subarray(offset, offset + len))
        offset += len
        return slice
      }
      case 3: {
        const len = readUint(info)
        if (offset + len > buf.length) throw new AppHttpError(400, 'Truncated CBOR text string.')
        const str = buf.subarray(offset, offset + len).toString('utf8')
        offset += len
        return str
      }
      case 4: {
        const count = readUint(info)
        if (count > 256) throw new AppHttpError(400, 'CBOR array exceeds item limit.')
        const arr: CborValue[] = []
        for (let i = 0; i < count; i++) {
          arr.push(readItem(depth + 1))
        }
        return arr
      }
      case 5: {
        const count = readUint(info)
        if (count > 128) throw new AppHttpError(400, 'CBOR map exceeds entry limit.')
        const map = new Map<number | string, CborValue>()
        for (let i = 0; i < count; i++) {
          const k = readItem(depth + 1)
          if (typeof k !== 'number' && typeof k !== 'string') {
            throw new AppHttpError(400, 'Unsupported CBOR map key type.')
          }
          if (map.has(k)) {
            throw new AppHttpError(400, 'Duplicate CBOR map key rejected.')
          }
          const v = readItem(depth + 1)
          map.set(k, v)
        }
        return map
      }
      case 7: {
        if (info === 20) return false
        if (info === 21) return true
        if (info === 22) return null
        if (info === 23) return undefined
        throw new AppHttpError(400, 'Unsupported CBOR simple/float value.')
      }
      default:
        throw new AppHttpError(400, `Unsupported CBOR major type ${major}.`)
    }
  }

  const value = readItem(0)
  return { value, bytesRead: offset }
}

function formatAaguid(bytes: Buffer): string {
  const hex = bytes.toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

function coseKeyMapToSpki(coseMap: Map<number | string, CborValue>): {
  publicKeySpki: string
  coseAlgorithm: number
} {
  const kty = coseMap.get(1)
  const alg = coseMap.get(3)

  // EC2 ES256 (P-256 + SHA-256)
  if (kty === 2 && alg === -7) {
    const crv = coseMap.get(-1)
    const x = coseMap.get(-2)
    const y = coseMap.get(-3)
    if (
      crv !== 1 ||
      !Buffer.isBuffer(x) ||
      !Buffer.isBuffer(y) ||
      x.length !== 32 ||
      y.length !== 32
    ) {
      throw new AppHttpError(400, 'Invalid COSE ES256 P-256 public key parameters.')
    }
    let spki: Buffer
    try {
      const pubKey = createPublicKey({
        key: {
          kty: 'EC',
          crv: 'P-256',
          x: x.toString('base64url'),
          y: y.toString('base64url'),
        },
        format: 'jwk',
      })
      spki = Buffer.from(pubKey.export({ type: 'spki', format: 'der' }))
    } catch {
      throw new AppHttpError(400, 'Invalid COSE ES256 P-256 public key parameters.')
    }
    return {
      publicKeySpki: spki.toString('base64url'),
      coseAlgorithm: -7,
    }
  }

  // OKP EdDSA (Ed25519)
  if (kty === 1 && alg === -8) {
    const crv = coseMap.get(-1)
    const x = coseMap.get(-2)
    if (crv !== 6 || !Buffer.isBuffer(x) || x.length !== 32) {
      throw new AppHttpError(400, 'Invalid COSE Ed25519 public key parameters.')
    }
    let spki: Buffer
    try {
      const pubKey = createPublicKey({
        key: {
          kty: 'OKP',
          crv: 'Ed25519',
          x: x.toString('base64url'),
        },
        format: 'jwk',
      })
      spki = Buffer.from(pubKey.export({ type: 'spki', format: 'der' }))
    } catch {
      throw new AppHttpError(400, 'Invalid COSE Ed25519 public key parameters.')
    }
    return {
      publicKeySpki: spki.toString('base64url'),
      coseAlgorithm: -8,
    }
  }

  // RSA RS256 (enforce safe odd public exponent >= 65537 and max 4096-bit modulus)
  if (kty === 3 && alg === -257) {
    const n = coseMap.get(-1)
    const e = coseMap.get(-2)
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e) || n.length < 256 || n.length > 512 || e.length < 1 || e.length > 8) {
      throw new AppHttpError(400, 'Invalid COSE RS256 public key parameters.')
    }
    let expBig = 0n
    for (const byte of e) {
      expBig = (expBig << 8n) | BigInt(byte)
    }
    if (expBig < 65537n || (expBig & 1n) === 0n) {
      throw new AppHttpError(
        400,
        'Unsafe COSE RS256 public exponent (must be odd and >= 65537).'
      )
    }
    let spki: Buffer
    try {
      const pubKey = createPublicKey({
        key: {
          kty: 'RSA',
          n: n.toString('base64url'),
          e: e.toString('base64url'),
        },
        format: 'jwk',
      })
      spki = Buffer.from(pubKey.export({ type: 'spki', format: 'der' }))
    } catch {
      throw new AppHttpError(400, 'Invalid COSE RS256 public key parameters.')
    }
    return {
      publicKeySpki: spki.toString('base64url'),
      coseAlgorithm: -257,
    }
  }

  throw new AppHttpError(
    400,
    `Unsupported WebAuthn COSE key type/algorithm (kty=${String(kty)}, alg=${String(alg)}). Supported: ES256 (-7), EdDSA (-8), RS256 (-257).`
  )
}

function decodeBase64UrlStrict(input: unknown, label: string, maxBytes = MAX_CBOR_BYTES): Buffer {
  if (typeof input !== 'string' || !/^[A-Za-z0-9_-]{1,65536}={0,2}$/.test(input.trim())) {
    throw new AppHttpError(400, `Malformed base64url field '${label}'.`)
  }
  const buf = Buffer.from(input.trim(), 'base64url')
  if (buf.length === 0 || buf.length > maxBytes) {
    throw new AppHttpError(400, `Field '${label}' exceeds allowed byte bounds.`)
  }
  return buf
}

function parseAndVerifyClientDataJson(params: {
  clientDataJSONBase64Url: unknown
  expectedType: 'webauthn.create' | 'webauthn.get'
  expectedChallenge: string
  expectedOrigin: string | readonly string[]
}): Buffer {
  const clientDataBytes = decodeBase64UrlStrict(
    params.clientDataJSONBase64Url,
    'clientDataJSON',
    8_192
  )
  let rawParsed: unknown
  try {
    rawParsed = JSON.parse(clientDataBytes.toString('utf8'))
  } catch {
    throw new AppHttpError(400, 'Invalid WebAuthn clientDataJSON.')
  }
  if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
    throw new AppHttpError(400, 'Invalid WebAuthn clientDataJSON object.')
  }
  const parsed = rawParsed as {
    type?: unknown
    challenge?: unknown
    origin?: unknown
    crossOrigin?: unknown
    topOrigin?: unknown
  }

  if (parsed.type !== params.expectedType) {
    throw new AppHttpError(400, `Unexpected WebAuthn ceremony type '${String(parsed.type)}'.`)
  }
  if (typeof parsed.challenge !== 'string' || !parsed.challenge) {
    throw new AppHttpError(400, 'Missing WebAuthn challenge in clientDataJSON.')
  }

  // Compare strictly decoded challenge bytes in constant time
  const actualChallengeBuf = decodeBase64UrlStrict(parsed.challenge, 'challenge', 256)
  const expectedChallengeBuf = decodeBase64UrlStrict(
    params.expectedChallenge,
    'expectedChallenge',
    256
  )
  if (
    actualChallengeBuf.length !== expectedChallengeBuf.length ||
    !timingSafeEqual(actualChallengeBuf, expectedChallengeBuf)
  ) {
    throw new AppHttpError(401, 'WebAuthn challenge mismatch.')
  }

  const allowedOrigins = Array.isArray(params.expectedOrigin)
    ? new Set(params.expectedOrigin)
    : new Set([params.expectedOrigin as string])
  if (typeof parsed.origin !== 'string' || !allowedOrigins.has(parsed.origin)) {
    const label = Array.isArray(params.expectedOrigin)
      ? params.expectedOrigin.join(', ')
      : params.expectedOrigin
    throw new AppHttpError(401, `WebAuthn origin mismatch (expected '${label}').`)
  }
  if (parsed.crossOrigin !== undefined && parsed.crossOrigin !== false) {
    throw new AppHttpError(401, 'Cross-origin WebAuthn ceremonies are forbidden.')
  }
  if (parsed.topOrigin !== undefined) {
    throw new AppHttpError(401, 'Embedded cross-origin WebAuthn topOrigin is forbidden.')
  }

  return clientDataBytes
}

export function sanitizePasskeyTransports(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const allowed = new Set(['ble', 'cable', 'hybrid', 'internal', 'nfc', 'smart-card', 'usb'])
  const out: string[] = []
  for (const item of raw) {
    if (typeof item === 'string' && allowed.has(item) && !out.includes(item)) {
      out.push(item)
    }
  }
  return out
}

export function sanitizePasskeyName(raw: unknown, fallback = 'Passkey'): string {
  if (typeof raw !== 'string') return fallback
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().replace(/\s+/g, ' ')
  if (!cleaned) return fallback
  return cleaned.slice(0, 64)
}

export function verifyWebAuthnRegistrationResponse(params: {
  credential: Record<string, unknown>
  expectedChallenge: string
  expectedOrigin: string | readonly string[]
  expectedRpId: string
}): {
  credentialId: string
  publicKeySpki: string
  coseAlgorithm: number
  signCount: number
  aaguid: string
  deviceType: 'singleDevice' | 'multiDevice'
  backedUp: boolean
  transports: string[]
  userVerified: boolean
} {
  if (
    params.credential.type !== undefined &&
    params.credential.type !== 'public-key'
  ) {
    throw new AppHttpError(400, 'WebAuthn credential type must be "public-key".')
  }
  const responseObj = params.credential.response
  if (!responseObj || typeof responseObj !== 'object' || Array.isArray(responseObj)) {
    throw new AppHttpError(400, 'Missing WebAuthn attestation response payload.')
  }
  const resp = responseObj as Record<string, unknown>

  parseAndVerifyClientDataJson({
    clientDataJSONBase64Url: resp.clientDataJSON,
    expectedType: 'webauthn.create',
    expectedChallenge: params.expectedChallenge,
    expectedOrigin: params.expectedOrigin,
  })

  const attestationBytes = decodeBase64UrlStrict(resp.attestationObject, 'attestationObject')
  const { value: attDecoded, bytesRead: attBytesRead } = decodeCborBuffer(attestationBytes)
  if (attBytesRead !== attestationBytes.length || !(attDecoded instanceof Map)) {
    throw new AppHttpError(400, 'Malformed WebAuthn attestationObject CBOR map.')
  }

  const authData = attDecoded.get('authData')
  if (!Buffer.isBuffer(authData) || authData.length < 55) {
    throw new AppHttpError(400, 'Invalid WebAuthn authenticatorData in attestationObject.')
  }

  const rpIdHash = authData.subarray(0, 32)
  const expectedRpIdBuf = Buffer.from(params.expectedRpId, 'utf8')
  const expectedRpIdBytes = new Uint8Array(expectedRpIdBuf.length)
  for (let i = 0; i < expectedRpIdBuf.length; i += 1) {
    expectedRpIdBytes[i] = expectedRpIdBuf[i]! & 0xff
  }
  const expectedRpIdHash = createHash('sha256').update(expectedRpIdBytes).digest()
  if (!timingSafeEqual(rpIdHash, expectedRpIdHash)) {
    throw new AppHttpError(401, 'WebAuthn Relying Party ID hash mismatch.')
  }

  const flags = authData[32]!
  const userPresent = (flags & 0x01) !== 0
  const userVerified = (flags & 0x04) !== 0
  const backupEligible = (flags & 0x08) !== 0
  const backedUp = (flags & 0x10) !== 0
  const attestedCredPresent = (flags & 0x40) !== 0
  const extensionDataIncluded = (flags & 0x80) !== 0

  if (!userPresent) {
    throw new AppHttpError(401, 'WebAuthn User Present (UP) flag was not asserted.')
  }
  if (!backupEligible && backedUp) {
    throw new AppHttpError(
      400,
      'Invalid WebAuthn backup flags: BS=1 requires BE=1.'
    )
  }
  if (!attestedCredPresent) {
    throw new AppHttpError(400, 'WebAuthn Attested Credential Data (AT) flag missing.')
  }

  const signCount = authData.readUInt32BE(33)
  const aaguid = formatAaguid(authData.subarray(37, 53))
  const credIdLen = authData.readUInt16BE(53)
  if (credIdLen < 16 || credIdLen > 1023 || 55 + credIdLen >= authData.length) {
    throw new AppHttpError(400, 'Invalid WebAuthn credentialId length.')
  }

  const credIdBytes = authData.subarray(55, 55 + credIdLen)
  const credentialId = credIdBytes.toString('base64url')

  if (typeof params.credential.rawId === 'string') {
    const rawIdBytes = decodeBase64UrlStrict(params.credential.rawId, 'rawId', 1024)
    if (rawIdBytes.length !== credIdBytes.length || !timingSafeEqual(rawIdBytes, credIdBytes)) {
      throw new AppHttpError(400, 'WebAuthn rawId does not match attested credentialId.')
    }
  }
  if (typeof params.credential.id !== 'string' || !params.credential.id) {
    throw new AppHttpError(400, 'Missing WebAuthn credential.id.')
  }
  const idBytes = decodeBase64UrlStrict(params.credential.id, 'id', 1024)
  if (idBytes.length !== credIdBytes.length || !timingSafeEqual(idBytes, credIdBytes)) {
    throw new AppHttpError(400, 'WebAuthn credential.id does not match attested credentialId.')
  }

  const coseSlice = authData.subarray(55 + credIdLen)
  const { value: coseVal, bytesRead: coseBytesRead } = decodeCborBuffer(coseSlice)
  if (!(coseVal instanceof Map)) {
    throw new AppHttpError(400, 'Invalid WebAuthn COSE_Key CBOR structure.')
  }
  if (!extensionDataIncluded && coseBytesRead !== coseSlice.length) {
    throw new AppHttpError(400, 'Unexpected trailing bytes after WebAuthn COSE_Key.')
  } else if (extensionDataIncluded) {
    if (coseBytesRead >= coseSlice.length) {
      throw new AppHttpError(400, 'Missing WebAuthn extension CBOR map when ED=1.')
    }
    const extSlice = coseSlice.subarray(coseBytesRead)
    const { value: extVal, bytesRead: extBytesRead } = decodeCborBuffer(extSlice)
    if (!(extVal instanceof Map) || extBytesRead !== extSlice.length) {
      throw new AppHttpError(400, 'Malformed WebAuthn authenticator extension CBOR map.')
    }
  }

  const { publicKeySpki, coseAlgorithm } = coseKeyMapToSpki(coseVal)
  const transports = sanitizePasskeyTransports(resp.transports ?? params.credential.transports)

  return {
    credentialId,
    publicKeySpki,
    coseAlgorithm,
    signCount,
    aaguid,
    deviceType: backupEligible ? 'multiDevice' : 'singleDevice',
    backedUp,
    transports,
    userVerified,
  }
}

export function verifyWebAuthnAuthenticationResponse(params: {
  credential: Record<string, unknown>
  expectedChallenge: string
  expectedOrigin: string | readonly string[]
  expectedRpId: string
  storedCredential: {
    credentialId: string
    publicKeySpki: string
    coseAlgorithm: number
    signCount: number
  }
  expectedUserHandle?: string | null
  allowMissingUserHandle?: boolean
  requireUserVerification?: boolean
}): {
  newSignCount: number
  userVerified: boolean
  backedUp: boolean
} {
  if (
    params.credential.type !== undefined &&
    params.credential.type !== 'public-key'
  ) {
    throw new AppHttpError(400, 'WebAuthn credential type must be "public-key".')
  }
  const storedCredBytes = decodeBase64UrlStrict(
    params.storedCredential.credentialId,
    'storedCredential.credentialId',
    1024
  )
  if (typeof params.credential.id !== 'string' || !params.credential.id) {
    throw new AppHttpError(400, 'Missing WebAuthn credential.id.')
  }
  const idBytes = decodeBase64UrlStrict(params.credential.id, 'credential.id', 1024)
  if (idBytes.length !== storedCredBytes.length || !timingSafeEqual(idBytes, storedCredBytes)) {
    throw new AppHttpError(401, 'WebAuthn credential.id does not match stored Passkey.')
  }
  if (typeof params.credential.rawId === 'string') {
    const rawBytes = decodeBase64UrlStrict(params.credential.rawId, 'credential.rawId', 1024)
    if (rawBytes.length !== storedCredBytes.length || !timingSafeEqual(rawBytes, storedCredBytes)) {
      throw new AppHttpError(401, 'WebAuthn rawId does not match stored Passkey.')
    }
  }

  const responseObj = params.credential.response
  if (!responseObj || typeof responseObj !== 'object' || Array.isArray(responseObj)) {
    throw new AppHttpError(400, 'Missing WebAuthn assertion response payload.')
  }
  const resp = responseObj as Record<string, unknown>

  if (params.expectedUserHandle !== undefined && params.expectedUserHandle !== null) {
    const expectedHandle = decodeBase64UrlStrict(
      params.expectedUserHandle,
      'expectedUserHandle',
      256
    )
    const userHandleAbsent =
      resp.userHandle === undefined || resp.userHandle === null
    if (userHandleAbsent) {
      if (!params.allowMissingUserHandle) {
        throw new AppHttpError(
          401,
          'WebAuthn userHandle is required and must match the registered Passkey owner.'
        )
      }
    } else {
      if (typeof resp.userHandle !== 'string' || !resp.userHandle.trim()) {
        throw new AppHttpError(
          401,
          'WebAuthn userHandle is empty or invalid for the registered Passkey owner.'
        )
      }
      const actualHandle = decodeBase64UrlStrict(resp.userHandle, 'userHandle', 256)
      if (
        actualHandle.length !== expectedHandle.length ||
        !timingSafeEqual(actualHandle, expectedHandle)
      ) {
        throw new AppHttpError(
          401,
          'WebAuthn userHandle does not match the registered Passkey owner.'
        )
      }
    }
  } else if (resp.userHandle !== undefined && resp.userHandle !== null) {
    if (typeof resp.userHandle !== 'string') {
      throw new AppHttpError(400, "Malformed base64url field 'userHandle'.")
    }
    if (resp.userHandle.trim()) {
      decodeBase64UrlStrict(resp.userHandle, 'userHandle', 256)
    }
  }

  const clientDataBytes = parseAndVerifyClientDataJson({
    clientDataJSONBase64Url: resp.clientDataJSON,
    expectedType: 'webauthn.get',
    expectedChallenge: params.expectedChallenge,
    expectedOrigin: params.expectedOrigin,
  })

  const authDataBytes = decodeBase64UrlStrict(resp.authenticatorData, 'authenticatorData', 4_096)
  if (authDataBytes.length < 37) {
    throw new AppHttpError(400, 'Truncated WebAuthn authenticatorData.')
  }

  const rpIdHash = authDataBytes.subarray(0, 32)
  const expectedRpIdBuf = Buffer.from(params.expectedRpId, 'utf8')
  const expectedRpIdBytes = new Uint8Array(expectedRpIdBuf.length)
  for (let i = 0; i < expectedRpIdBuf.length; i += 1) {
    expectedRpIdBytes[i] = expectedRpIdBuf[i]! & 0xff
  }
  const expectedRpIdHash = createHash('sha256').update(expectedRpIdBytes).digest()
  if (!timingSafeEqual(rpIdHash, expectedRpIdHash)) {
    throw new AppHttpError(401, 'WebAuthn Relying Party ID hash mismatch.')
  }

  const flags = authDataBytes[32]!
  const userPresent = (flags & 0x01) !== 0
  const userVerified = (flags & 0x04) !== 0
  const backupEligible = (flags & 0x08) !== 0
  const backedUp = (flags & 0x10) !== 0
  const attestedCredIncluded = (flags & 0x40) !== 0
  const extensionDataIncluded = (flags & 0x80) !== 0

  if (attestedCredIncluded) {
    throw new AppHttpError(400, 'Invalid WebAuthn assertion flags: AT=1 is forbidden in get assertions.')
  }
  if (!extensionDataIncluded && authDataBytes.length !== 37) {
    throw new AppHttpError(400, 'Unexpected trailing bytes in WebAuthn assertion authenticatorData.')
  } else if (extensionDataIncluded) {
    if (authDataBytes.length <= 37) {
      throw new AppHttpError(400, 'Missing WebAuthn assertion extension CBOR map when ED=1.')
    }
    const extSlice = authDataBytes.subarray(37)
    const { value: extVal, bytesRead: extBytesRead } = decodeCborBuffer(extSlice)
    if (!(extVal instanceof Map) || extBytesRead !== extSlice.length) {
      throw new AppHttpError(400, 'Malformed WebAuthn assertion extension CBOR map.')
    }
  }

  if (!userPresent) {
    throw new AppHttpError(401, 'WebAuthn User Present (UP) flag was not asserted.')
  }
  if (!backupEligible && backedUp) {
    throw new AppHttpError(
      400,
      'Invalid WebAuthn backup flags: BS=1 requires BE=1.'
    )
  }
  if (params.requireUserVerification && !userVerified) {
    throw new AppHttpError(
      401,
      'Biometric or PIN User Verification (UV) is required for this Passkey login.'
    )
  }

  const signatureBytes = decodeBase64UrlStrict(resp.signature, 'signature', 2_048)
  const clientDataHash = createHash('sha256').update(clientDataBytes).digest()
  const signedData = Buffer.concat([authDataBytes, clientDataHash])

  let signatureValid = false
  try {
    const publicKey = createPublicKey({
      key: Buffer.from(params.storedCredential.publicKeySpki, 'base64url'),
      format: 'der',
      type: 'spki',
    })
    if (params.storedCredential.coseAlgorithm === -8) {
      signatureValid = cryptoVerify(null, signedData, publicKey, signatureBytes)
    } else if (params.storedCredential.coseAlgorithm === -7) {
      // WebAuthn §6.5.5 strictly mandates ASN.1 DER ECDSA signatures for COSE -7 (ES256)
      signatureValid =
        signatureBytes.length >= 8 &&
        signatureBytes[0] === 0x30 &&
        cryptoVerify('sha256', signedData, publicKey, signatureBytes)
    } else if (params.storedCredential.coseAlgorithm === -257) {
      signatureValid = cryptoVerify('sha256', signedData, publicKey, signatureBytes)
    }
  } catch {
    throw new AppHttpError(401, 'WebAuthn Passkey cryptographic signature verification failed.')
  }

  if (!signatureValid) {
    throw new AppHttpError(401, 'WebAuthn Passkey cryptographic signature verification failed.')
  }

  const incomingCount = authDataBytes.readUInt32BE(33)
  const prevCount = params.storedCredential.signCount
  if ((prevCount > 0 || incomingCount > 0) && incomingCount <= prevCount) {
    throw new AppHttpError(
      401,
      'WebAuthn Passkey signature counter regression detected (potential cloned authenticator).'
    )
  }

  return {
    newSignCount: Math.max(prevCount, incomingCount),
    userVerified,
    backedUp,
  }
}

/**
 * Builds W3C WebAuthn Level 3 Related Origin Requests (`GET /.well-known/webauthn`)
 * payload automatically from `WEBAUTHN_RELATED_ORIGINS` and `APP_URL` / `NEXT_PUBLIC_APP_URL`
 * so synced Passkeys work seamlessly across root domains and `app.` / `www.` subdomains
 * (max 5 unique HTTPS eTLD+1 labels per W3C spec).
 */
export function buildWellKnownWebAuthnPayload(
  env: NodeJS.ProcessEnv = process.env
): { origins: string[] } {
  const origins: string[] = []
  const seenOrigins = new Set<string>()
  const seenEtldLabels = new Set<string>()
  const rawList = [
    ...(env.WEBAUTHN_RELATED_ORIGINS || '').split(','),
    env.APP_URL || '',
    env.NEXT_PUBLIC_APP_URL || '',
    env.AUTH_BASE_URL || '',
  ]
  for (const item of rawList) {
    const trimmed = item.trim()
    if (!trimmed) continue
    try {
      const parsed = new URL(trimmed)
      const cleanHost = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '')
      if (parsed.protocol !== 'https:' || cleanHost === 'localhost' || isIP(cleanHost) !== 0) continue
      if (seenOrigins.has(parsed.origin)) continue
      const parts = cleanHost.split('.').filter(Boolean)
      const psLabelCount = getPublicSuffixLabelCount(parts)
      if (parts.length <= psLabelCount) continue
      const approxEtldLabel = parts.slice(-(psLabelCount + 1)).join('.')
      if (!seenEtldLabels.has(approxEtldLabel) && seenEtldLabels.size >= 5) {
        continue
      }
      seenEtldLabels.add(approxEtldLabel)
      seenOrigins.add(parsed.origin)
      origins.push(parsed.origin)
      if (origins.length >= 25) break
    } catch {
      // Skip malformed optional URL entries
    }
  }
  return { origins }
}

export interface ProvisionedAuthMfaConfig {
  AUTH_SECRET: string
  ENCRYPTION_MASTER_KEY: string
  TOTP_ISSUER: string
  WEBAUTHN_RP_NAME: string
  WEBAUTHN_RP_ID?: string
  WEBAUTHN_RELATED_ORIGINS?: string
  generatedKeys: string[]
}

const SECRET_PLACEHOLDER_RE = /^(?:replace[-_]|change[-_]|your[-_]|example|placeholder|xxx)/i

function isUsableCryptographicSecret(value: string | undefined): value is string {
  const trimmed = (value || '').trim()
  return trimmed.length >= 32 && !SECRET_PLACEHOLDER_RE.test(trimmed)
}

function formatBrandFromSlug(slug: string): string {
  const cleaned = slug
    .trim()
    .replace(/^@[^/]+\//, '')
    .replace(/[-_.]+/g, ' ')
    .trim()
  if (!cleaned) return 'Eggy'
  if (cleaned.toLowerCase() === 'eggy app' || cleaned.toLowerCase() === 'eggy') {
    return 'Eggy'
  }
  return cleaned
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
    .slice(0, 64)
}

/**
 * Zero-touch automated provisioning for 2FA (RFC 6238 TOTP + AES-256-GCM envelope
 * + 10 keyed HMAC-SHA256 recovery codes) and Passkeys (WebAuthn / FIDO2 + Related Origins).
 *
 * Idempotently preserves existing >= 32-char secrets so re-running provisioning or
 * Vercel Sync never rotates active session or TOTP encryption keys unexpectedly.
 */
export function provisionAuthMfaSecrets(options: {
  existingEnv?: Record<string, string | undefined>
  appName?: string
  customDomain?: string
  appUrl?: string
} = {}): ProvisionedAuthMfaConfig {
  const existing = options.existingEnv ?? {}
  const generatedKeys: string[] = []

  let authSecret = (existing.AUTH_SECRET || '').trim()
  if (!isUsableCryptographicSecret(authSecret)) {
    authSecret = randomBytes(32).toString('base64url')
    generatedKeys.push('AUTH_SECRET')
  }

  let encryptionMasterKey = (existing.ENCRYPTION_MASTER_KEY || '').trim()
  if (!isUsableCryptographicSecret(encryptionMasterKey)) {
    encryptionMasterKey = randomBytes(32).toString('base64url')
    generatedKeys.push('ENCRYPTION_MASTER_KEY')
  }

  const brand =
    (
      existing.TOTP_ISSUER ||
      existing.MFA_TOTP_ISSUER ||
      existing.WEBAUTHN_RP_NAME ||
      options.appName ||
      existing.APP_NAME ||
      existing.NEXT_PUBLIC_APP_NAME ||
      ''
    ).trim()
  const resolvedBrand = brand ? formatBrandFromSlug(brand) : 'Eggy'
  const totpIssuer =
    (existing.TOTP_ISSUER || existing.MFA_TOTP_ISSUER || '').trim() || resolvedBrand
  const webauthnRpName = (existing.WEBAUTHN_RP_NAME || '').trim() || resolvedBrand

  let candidateDomain = (options.customDomain || '').trim().toLowerCase().replace(/\.$/, '')
  if (!candidateDomain) {
    const rawUrl = (options.appUrl || existing.APP_URL || existing.NEXT_PUBLIC_APP_URL || '').trim()
    if (rawUrl) {
      try {
        const parsed = new URL(rawUrl)
        if (parsed.protocol === 'https:') {
          candidateDomain = parsed.hostname.toLowerCase().replace(/\.$/, '')
        }
      } catch {
        // Ignore malformed optional URL
      }
    }
  }

  const candidateParts = candidateDomain.split('.').filter(Boolean)
  const candidatePublicSuffixCount = getPublicSuffixLabelCount(candidateParts)
  const isPublicCustomDomain =
    Boolean(candidateDomain) &&
    candidateDomain !== 'localhost' &&
    !candidateDomain.endsWith('.localhost') &&
    !candidateDomain.endsWith('.vercel.app') &&
    !/^\d+\.\d+\.\d+\.\d+$/.test(candidateDomain) &&
    !candidateDomain.includes(':') &&
    /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(candidateDomain) &&
    candidateParts.length > candidatePublicSuffixCount

  const configuredRpId = (existing.WEBAUTHN_RP_ID || '').trim().toLowerCase().replace(/\.$/, '')
  const strippedCandidate = candidateDomain.replace(/^(?:www|app)\./, '')
  const strippedParts = strippedCandidate.split('.').filter(Boolean)
  const safeDefaultRpId =
    strippedParts.length > getPublicSuffixLabelCount(strippedParts)
      ? strippedCandidate
      : candidateDomain
  const resolvedRpId = configuredRpId || (isPublicCustomDomain ? safeDefaultRpId : '')

  let relatedOrigins = (existing.WEBAUTHN_RELATED_ORIGINS || '').trim()
  if (!relatedOrigins && resolvedRpId && isPublicCustomDomain) {
    const originSet = new Set<string>([
      `https://${resolvedRpId}`,
      `https://www.${resolvedRpId}`,
      `https://app.${resolvedRpId}`,
      `https://${candidateDomain}`,
    ])
    relatedOrigins = Array.from(originSet).slice(0, 5).join(',')
  }

  return {
    AUTH_SECRET: authSecret,
    ENCRYPTION_MASTER_KEY: encryptionMasterKey,
    TOTP_ISSUER: totpIssuer,
    WEBAUTHN_RP_NAME: webauthnRpName,
    ...(resolvedRpId ? { WEBAUTHN_RP_ID: resolvedRpId } : {}),
    ...(relatedOrigins ? { WEBAUTHN_RELATED_ORIGINS: relatedOrigins } : {}),
    generatedKeys,
  }
}
