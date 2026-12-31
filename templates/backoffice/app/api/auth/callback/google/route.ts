/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { decryptJsonEnvelope } from '@workspace/core'
import {
  BACKOFFICE_OAUTH_PKCE_COOKIE,
  createStaffSessionId,
  ensureStaffStateHydrated,
  getStaffAccountByEmail,
  isStaffMfaAccountLocked,
  resolveBackofficeSecret,
  resolveTrustedBackofficeRequestOrigin,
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
  const trustedOrigin = resolveTrustedBackofficeRequestOrigin(request)
  const vpn = await evaluateBackofficeVpnAccessAsync({ url: request.url, headers: request.headers })
  if (!vpn.allowed) {
    return NextResponse.redirect(new URL('/vpn-required', trustedOrigin), 302)
  }
  await ensureStaffStateHydrated()

  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? ''
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? ''
  const configured = isRealOAuthEnvValue(clientId) && isRealOAuthEnvValue(clientSecret)

  const redirectError = (errorCode: string) => {
    const res = NextResponse.redirect(
      new URL(`/login?error=${encodeURIComponent(errorCode)}`, trustedOrigin),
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
      Authorization: `Bearer ${accessToken}`,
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
    const mfaRes = NextResponse.redirect(new URL('/login?mfa=1', trustedOrigin), 302)
    clearPkceCookie(mfaRes)
    setBackofficeMfaChallengeCookie(mfaRes, staff)
    return mfaRes
  }

  const sid = createStaffSessionId(staff.id)
  const res = NextResponse.redirect(new URL('/', trustedOrigin), 302)
  clearPkceCookie(res)
  setBackofficeSessionCookie(res, sid)
  return res
}
