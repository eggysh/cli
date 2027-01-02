/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
export const OWNER_SETUP_SESSION_STORAGE_KEY = 'eggy_bo_owner_setup_v1'
export const MAX_OWNER_SETUP_TTL_MS = 30 * 60 * 1000

const ephemeralOnboardingSecrets = new Map<string, string>()

function generateHandoffId(now: number): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }
  return `bo_${now}`
}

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
  if (email.length < 3 || email.length > 254 || !email.includes('@')) return null
  if (!params.has('pw')) {
    return { email, tempPassword: '' }
  }
  const tempPassword = (params.get('pw') ?? '').trim()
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
        `${window.location.pathname}${window.location.search}`
      )
    } catch {
      // Ignore restricted history state environments
    }
    const handoffId = generateHandoffId(now)
    ephemeralOnboardingSecrets.set(handoffId, parsedFromHash.tempPassword)
    try {
      window.sessionStorage.setItem(
        OWNER_SETUP_SESSION_STORAGE_KEY,
        JSON.stringify({
          email: parsedFromHash.email,
          handoffId,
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
      handoffId?: unknown
      capturedAt?: unknown
    }
    const email = typeof parsed.email === 'string' ? parsed.email.trim() : ''
    const handoffId = typeof parsed.handoffId === 'string' ? parsed.handoffId.trim() : ''
    const tempPassword = handoffId ? (ephemeralOnboardingSecrets.get(handoffId) ?? '') : ''
    const capturedAt = typeof parsed.capturedAt === 'number' ? parsed.capturedAt : 0
    if (
      !email ||
      !email.includes('@') ||
      tempPassword.length < 8 ||
      now - capturedAt > MAX_OWNER_SETUP_TTL_MS
    ) {
      if (handoffId) ephemeralOnboardingSecrets.delete(handoffId)
      window.sessionStorage.removeItem(OWNER_SETUP_SESSION_STORAGE_KEY)
      return null
    }
    return { email, tempPassword, fromHash: false }
  } catch {
    return null
  }
}

export function clearOwnerSetupHandoff(): void {
  ephemeralOnboardingSecrets.clear()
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
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const copied = document.execCommand('copy')
    document.body.removeChild(textarea)
    return copied
  } catch {
    return false
  }
}
