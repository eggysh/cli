/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import type {
  LinkedSocialProviderSummary,
  SocialIdentityProviderId,
} from './oauth-providers.js'

export interface PublicUserProfile {
  id: string
  username: string
  email: string
  emailVerified: boolean
  emailVerifiedAt: string | null
  name: string
  avatarUrl: string | null
  bio: string | null
  company: string | null
  location: string | null
  githubLogin: string | null
  googleEmail: string | null
  linkedProviders?: Partial<Record<SocialIdentityProviderId, LinkedSocialProviderSummary>>
  hasPassword: boolean
  mustChangePassword?: boolean
  totpEnabled?: boolean
  phoneVerified?: boolean
  phoneMasked?: string | null
  phoneMfaEnabled?: boolean
  createdAt: string
  updatedAt: string
}

export interface AuthSessionPayload {
  authenticated: boolean
  user: PublicUserProfile | null
  githubOAuthConfigured: boolean
  googleOAuthConfigured: boolean
  configuredOAuthProviders?: SocialIdentityProviderId[]
}

export interface ProfileUpdateInput {
  username: string
  name: string
  email: string
  avatarUrl: string | null
  bio: string | null
  company: string | null
  location: string | null
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string }

/**
 * Local development demo credentials (automatically seeded ONLY when NODE_ENV === 'development').
 */
export const DEMO_DEV_ACCOUNT = {
  username: 'eggydemo',
  email: 'demo@eggy.example',
  password: 'EggyDemo123!',
  name: 'Eggy Demo Admin',
} as const

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/
const USERNAME_RE = /^[a-z0-9](?:[a-z0-9._-]{1,30}[a-z0-9])?$/
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase()
}

export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase()
}

export function validateUsernameInput(raw: unknown): ValidationResult<string> {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Username is required.' }
  }
  const value = normalizeUsername(raw)
  if (!value) {
    return { ok: false, error: 'Username is required.' }
  }
  if (value.length < 3) {
    return { ok: false, error: 'Username must be at least 3 characters.' }
  }
  if (value.length > 32) {
    return { ok: false, error: 'Username must be 32 characters or fewer.' }
  }
  if (CONTROL_CHAR_RE.test(value) || value.includes('@') || !USERNAME_RE.test(value)) {
    return {
      ok: false,
      error:
        'Username may only contain lowercase letters, numbers, dots, underscores, or hyphens (3-32 chars).',
    }
  }
  return { ok: true, value }
}

function trimChars(input: string, chars: string): string {
  let start = 0
  let end = input.length
  while (start < end && chars.includes(input[start]!)) start += 1
  while (end > start && chars.includes(input[end - 1]!)) end -= 1
  return input.slice(start, end)
}

function stripEmailDomainPart(input: string): string {
  const atIdx = input.indexOf('@')
  return atIdx === -1 ? input : input.slice(0, atIdx)
}

export function deriveUsernameCandidate(seed: string): string {
  const localSeed = stripEmailDomainPart(seed.trim().toLowerCase())
  const normalized = localSeed.replace(/[^a-z0-9._-]+/g, '-')
  const base = trimChars(trimChars(normalized, '._-').slice(0, 24), '._-')

  if (base.length >= 3 && USERNAME_RE.test(base)) {
    return base
  }
  const padded = `${base || 'user'}000`.replace(/[^a-z0-9]/g, '').slice(0, 12)
  return padded.length >= 3 ? padded : 'eggyuser'
}

export function validateEmailInput(raw: unknown): ValidationResult<string> {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Email address is required.' }
  }
  const value = normalizeEmail(raw)
  if (!value) {
    return { ok: false, error: 'Email address is required.' }
  }
  if (value.length > 254 || CONTROL_CHAR_RE.test(value) || !EMAIL_RE.test(value)) {
    return { ok: false, error: 'Enter a valid email address.' }
  }
  return { ok: true, value }
}

export function validateDisplayNameInput(raw: unknown): ValidationResult<string> {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Display name is required.' }
  }
  const value = raw.trim().replace(/\s+/g, ' ')
  if (value.length < 2) {
    return { ok: false, error: 'Display name must be at least 2 characters.' }
  }
  if (value.length > 80) {
    return { ok: false, error: 'Display name must be 80 characters or fewer.' }
  }
  if (CONTROL_CHAR_RE.test(value)) {
    return { ok: false, error: 'Display name contains invalid control characters.' }
  }
  return { ok: true, value }
}

export function validatePasswordInput(raw: unknown): ValidationResult<string> {
  if (typeof raw !== 'string' || raw.length === 0) {
    return { ok: false, error: 'Password is required.' }
  }
  if (raw.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters.' }
  }
  if (raw.length > 128) {
    return { ok: false, error: 'Password must be 128 characters or fewer.' }
  }
  return { ok: true, value: raw }
}

const MAX_AVATAR_DATA_URL_LENGTH = 98_304
const RASTER_AVATAR_DATA_URL_RE =
  /^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/

function hasValidRasterMagicBytes(mimeSubtype: string, base64Payload: string): boolean {
  if (base64Payload.length < 16 || base64Payload.length % 4 !== 0) {
    return false
  }
  try {
    const sample = globalThis.atob(base64Payload.slice(0, 24))
    if (sample.length < 12) return false
    const b = (idx: number) => sample.charCodeAt(idx) & 0xff
    if (mimeSubtype === 'png') {
      return b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47
    }
    if (mimeSubtype === 'jpeg') {
      return b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff
    }
    if (mimeSubtype === 'webp') {
      return (
        b(0) === 0x52 &&
        b(1) === 0x49 &&
        b(2) === 0x46 &&
        b(3) === 0x46 &&
        b(8) === 0x57 &&
        b(9) === 0x45 &&
        b(10) === 0x42 &&
        b(11) === 0x50
      )
    }
    return false
  } catch {
    return false
  }
}

export function validateOptionalAvatarUrlInput(raw: unknown): ValidationResult<string | null> {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null }
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Avatar URL must be a string or null.' }
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: true, value: null }
  }
  if (CONTROL_CHAR_RE.test(trimmed)) {
    return { ok: false, error: 'Avatar contains invalid control characters.' }
  }
  if (trimmed.startsWith('data:')) {
    if (trimmed.length > MAX_AVATAR_DATA_URL_LENGTH) {
      return {
        ok: false,
        error: 'Uploaded avatar image is too large (maximum 72 KB compressed).',
      }
    }
    const match = RASTER_AVATAR_DATA_URL_RE.exec(trimmed)
    if (!match || !hasValidRasterMagicBytes(match[1]!, match[2]!)) {
      return {
        ok: false,
        error: 'Uploaded avatar must be a valid WebP, PNG, or JPEG image.',
      }
    }
    return { ok: true, value: trimmed }
  }
  if (trimmed.length > 512) {
    return { ok: false, error: 'Avatar URL must be 512 characters or fewer.' }
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'Avatar URL must use https://.' }
    }
    return { ok: true, value: parsed.toString() }
  } catch {
    return { ok: false, error: 'Avatar URL must be a valid https:// URL.' }
  }
}

function validateOptionalTextField(
  raw: unknown,
  label: string,
  maxLength: number,
  allowNewlines = false
): ValidationResult<string | null> {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null }
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: `${label} must be a string.` }
  }
  const normalized = allowNewlines
    ? raw.replace(/\r\n/g, '\n').trim()
    : raw.trim().replace(/\s+/g, ' ')
  if (!normalized) {
    return { ok: true, value: null }
  }
  if (normalized.length > maxLength) {
    return { ok: false, error: `${label} must be ${maxLength} characters or fewer.` }
  }
  const disallowedControl = allowNewlines
    ? /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/
    : CONTROL_CHAR_RE
  if (disallowedControl.test(normalized)) {
    return { ok: false, error: `${label} contains invalid characters.` }
  }
  return { ok: true, value: normalized }
}

export function validateProfileUpdateInput(raw: unknown): ValidationResult<ProfileUpdateInput> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid profile payload.' }
  }
  const record = raw as Record<string, unknown>

  const usernameRes = validateUsernameInput(record.username)
  if (!usernameRes.ok) return usernameRes

  const nameRes = validateDisplayNameInput(record.name)
  if (!nameRes.ok) return nameRes

  const emailRes = validateEmailInput(record.email)
  if (!emailRes.ok) return emailRes

  const avatarRes = validateOptionalAvatarUrlInput(record.avatarUrl)
  if (!avatarRes.ok) return avatarRes

  const bioRes = validateOptionalTextField(record.bio, 'Bio', 280, true)
  if (!bioRes.ok) return bioRes

  const companyRes = validateOptionalTextField(record.company, 'Company', 100, false)
  if (!companyRes.ok) return companyRes

  const locationRes = validateOptionalTextField(record.location, 'Location', 100, false)
  if (!locationRes.ok) return locationRes

  return {
    ok: true,
    value: {
      username: usernameRes.value,
      name: nameRes.value,
      email: emailRes.value,
      avatarUrl: avatarRes.value,
      bio: bioRes.value,
      company: companyRes.value,
      location: locationRes.value,
    },
  }
}

export const SOCIAL_SIGNUP_PASSWORD_PROMPT_COOKIE = 'eggy_pw_onboarding'
export const DELETE_ACCOUNT_CONFIRM_PHRASE = 'DELETE MY ACCOUNT'

export interface DeleteAccountSummaryPayload {
  ok: true
  deletedUsername: string
  disconnectedProvidersCount: number
  deletedIntegrationsCount: number
  revokedDevicesCount: number
}

export function getUserInitials(nameOrEmail: string): string {
  const cleaned = nameOrEmail.trim()
  if (!cleaned) return 'EG'
  const parts = stripEmailDomainPart(cleaned)
    .split(/[\s._-]+/)
    .filter(Boolean)
  if (parts.length === 0) {
    return cleaned.slice(0, 2).toUpperCase()
  }
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2).toUpperCase()
  }
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase()
}
