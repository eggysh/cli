/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { buildLiveOAuthPkceRedirect, generateNumericOtpCode, verifyHmacSessionToken } from '@workspace/core'
import {
  assertSameOriginMutation,
  authorizeStaffPhoneFactorMutation,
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
  isBackofficePasswordLoginLocked,
  isEphemeralVercelProductionStaffStore,
  isStaffMfaAccountLocked,
  issueBackofficePasskeyChallengeCookie,
  listPasskeyAllowCredentials,
  readBoundedRequestText,
  recordBackofficePasswordLoginOutcome,
  registerStaffPasskey,
  removeBackofficePhoneChannel,
  removeStaffPasskey,
  reserveBackofficePasswordResetSend,
  resetStaffPasswordWithToken,
  resolveBackofficeSecret,
  resolvePendingMfaChallenge,
  resolveTrustedBackofficeRequestOrigin,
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
  verifyStaffPasswordConstantTime,
} from '@/lib/backoffice-session-server'
import { evaluateBackofficeVpnAccessAsync } from '@/lib/vpn-access'

export const runtime = 'nodejs'

export async function GET(
  request: Request,
  context: { params: Promise<{ action: string }> }
) {
  const trustedOrigin = resolveTrustedBackofficeRequestOrigin(request)
  const vpn = await evaluateBackofficeVpnAccessAsync({ url: request.url, headers: request.headers })
  if (!vpn.allowed) {
    return NextResponse.redirect(new URL('/vpn-required', trustedOrigin), 302)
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
        origin: trustedOrigin,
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
    new URL('/login?error=google_oauth_not_configured', trustedOrigin),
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
  const rawBodyText = await readBoundedRequestText(request, 65_536)
  if (rawBodyText === null) {
    return NextResponse.json({ ok: false, error: 'Request body too large.' }, { status: 413 })
  }
  let body: Record<string, unknown> = {}
  if (rawBodyText.trim()) {
    try {
      const parsed = JSON.parse(rawBodyText) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>
      }
    } catch {
      return NextResponse.json({ ok: false, error: 'Malformed JSON body.' }, { status: 400 })
    }
  }

  if (action === 'passkey-options') {
    let rpId: string
    try {
      rpId = resolveWebAuthnPublicUrl(request).rpId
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
      rpId = resolveWebAuthnPublicUrl(request).rpId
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
      webauthnUrl = resolveWebAuthnPublicUrl(request)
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

  if (action === 'passkey-delete') {
    const viewer = await getServerBackofficeViewer()
    if (!viewer.authenticated || !viewer.authorized || !viewer.user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    const targetStaff = getStaffAccountRecord(viewer.user.id)
    const authSession = await getServerAuthorizingSessionMeta()
    if (!targetStaff || !authSession) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    const verifyStepUp = await authorizeStaffPhoneFactorMutation({
      account: targetStaff,
      sessionIssuedAtMs: authSession.issuedAtMs,
      currentPassword: body.currentPassword,
      stepUpCode: body.totpCode ?? body.stepUpCode,
      clientIp: vpn.clientIp,
    })
    if (!verifyStepUp.ok) {
      return NextResponse.json({ ok: false, error: verifyStepUp.error }, { status: verifyStepUp.status })
    }
    let remaining: Awaited<ReturnType<typeof removeStaffPasskey>>
    try {
      remaining = await removeStaffPasskey({ staffId: targetStaff.id, passkeyId: String(body.passkeyId ?? '') })
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'Unable to remove Passkey.' },
        { status: 503 }
      )
    }
    if (!remaining) return NextResponse.json({ ok: false, error: 'Passkey not found.' }, { status: 404 })
    return NextResponse.json({ ok: true, passkeys: remaining })
  }

  if (action === 'passkey') {
    let webauthnUrl: { origin: string; rpId: string }
    try {
      webauthnUrl = resolveWebAuthnPublicUrl(request)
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
    if (isEphemeralVercelProductionStaffStore()) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Durable Upstash Redis staff storage (UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN) is required on Vercel production.',
        },
        { status: 503 }
      )
    }
    const identifier = String(body.identifier ?? '').trim().toLowerCase()
    const password = String(body.password ?? '')
    if (await isBackofficePasswordLoginLocked(identifier, vpn.clientIp)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Too many failed password sign-in attempts. Temporarily locked for 15 minutes.',
        },
        { status: 429 }
      )
    }
    const staff = getStaffAccountRecord(identifier)
    const matchesUser =
      Boolean(staff) &&
      (identifier === staff!.email.toLowerCase() || identifier === staff!.username.toLowerCase())
    const passwordOk = verifyStaffPasswordConstantTime(password, matchesUser ? staff : null)
    if (!staff || !matchesUser || !passwordOk) {
      const nowLocked = await recordBackofficePasswordLoginOutcome(identifier, false, vpn.clientIp)
      return NextResponse.json(
        {
          ok: false,
          error: nowLocked
            ? 'Too many failed password sign-in attempts. Temporarily locked for 15 minutes.'
            : 'Invalid staff credentials.',
        },
        { status: nowLocked ? 429 : 401 }
      )
    }
    await recordBackofficePasswordLoginOutcome(identifier, true, vpn.clientIp)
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
    const resetOrigin = resolveTrustedBackofficeRequestOrigin(request)
    const resetUrl = new URL(`/reset?token=${encodeURIComponent(resetToken)}`, resetOrigin).toString()
    const resendKey = process.env.RESEND_API_KEY?.trim() || ''
    const resendFrom =
      process.env.RESEND_FROM_EMAIL?.trim() || `${staff.totpIssuer} <onboarding@resend.dev>`
    let deliveredLive = false
    if (resendKey) {
      const emailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: resendFrom,
          to: [staff.email],
          subject: `Reset your ${staff.totpIssuer} password`,
          text: `Reset your Backoffice password (link expires in 15 minutes): ${resetUrl}`,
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
    const resetRateKey = `pw_reset:${vpn.clientIp ?? 'ip'}`
    if (await isBackofficePasswordLoginLocked(resetRateKey, vpn.clientIp)) {
      return NextResponse.json(
        { ok: false, error: 'Too many invalid password reset attempts. Try again in 15 minutes.' },
        { status: 429 }
      )
    }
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
      const nowLocked = await recordBackofficePasswordLoginOutcome(resetRateKey, false, vpn.clientIp)
      return NextResponse.json(
        {
          ok: false,
          error: nowLocked
            ? 'Too many invalid password reset attempts. Try again in 15 minutes.'
            : 'Invalid or expired password reset token.',
        },
        { status: nowLocked ? 429 : 401 }
      )
    }
    if (resetOutcome === 'not_found') {
      return NextResponse.json({ ok: false, error: 'Staff account not found.' }, { status: 404 })
    }
    await recordBackofficePasswordLoginOutcome(resetRateKey, true, vpn.clientIp)
    return NextResponse.json({ ok: true })
  }

  if (action === 'change-password') {
    const viewer = await getServerBackofficeViewer()
    if (!viewer.authenticated || !viewer.authorized || !viewer.user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    const changeRateKey = `pw_change:${viewer.user.id}`
    if (await isBackofficePasswordLoginLocked(changeRateKey, vpn.clientIp)) {
      return NextResponse.json(
        { ok: false, error: 'Too many failed password change attempts. Try again in 15 minutes.' },
        { status: 429 }
      )
    }
    const currentPassword = String(body.currentPassword ?? '')
    const newPassword = String(body.newPassword ?? '')
    const targetStaff = getStaffAccountRecord(viewer.user.id)
    const authSession = await getServerAuthorizingSessionMeta()
    if (!authSession) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    if (!targetStaff || !verifyStaffPassword(currentPassword, targetStaff)) {
      const nowLocked = await recordBackofficePasswordLoginOutcome(changeRateKey, false, vpn.clientIp)
      return NextResponse.json(
        {
          ok: false,
          error: nowLocked
            ? 'Too many failed password change attempts. Try again in 15 minutes.'
            : 'Current password is incorrect.',
        },
        { status: nowLocked ? 429 : 400 }
      )
    }
    await recordBackofficePasswordLoginOutcome(changeRateKey, true, vpn.clientIp)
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
    const verifyStepUp = await authorizeStaffPhoneFactorMutation({
      account: targetStaff,
      sessionIssuedAtMs: authSession.issuedAtMs,
      currentPassword: body.currentPassword,
      stepUpCode: body.totpCode ?? body.stepUpCode,
      clientIp: vpn.clientIp,
    })
    if (!verifyStepUp.ok) {
      return NextResponse.json({ ok: false, error: verifyStepUp.error }, { status: verifyStepUp.status })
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
    const verifyStepUp = await authorizeStaffPhoneFactorMutation({
      account: targetStaff,
      sessionIssuedAtMs: authSession.issuedAtMs,
      currentPassword: body.currentPassword,
      stepUpCode: body.totpCode ?? body.stepUpCode,
      clientIp: vpn.clientIp,
    })
    if (!verifyStepUp.ok) {
      return NextResponse.json({ ok: false, error: verifyStepUp.error }, { status: verifyStepUp.status })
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
    const authSession = await getServerAuthorizingSessionMeta()
    if (!targetStaff || !authSession) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
    }
    const stepUp = await authorizeStaffPhoneFactorMutation({
      account: targetStaff,
      sessionIssuedAtMs: authSession.issuedAtMs,
      currentPassword: body.currentPassword,
      stepUpCode: body.totpCode ?? body.stepUpCode,
      clientIp: vpn.clientIp,
    })
    if (!stepUp.ok) {
      return NextResponse.json({ ok: false, error: stepUp.error }, { status: stepUp.status })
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
    const verifyStepUp = await authorizeStaffPhoneFactorMutation({
      account: targetStaff,
      sessionIssuedAtMs: authSession.issuedAtMs,
      currentPassword: body.currentPassword,
      stepUpCode: body.totpCode ?? body.stepUpCode,
      clientIp: vpn.clientIp,
    })
    if (!verifyStepUp.ok) {
      return NextResponse.json({ ok: false, error: verifyStepUp.error }, { status: verifyStepUp.status })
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
    const removeStepUp = await authorizeStaffPhoneFactorMutation({
      account: targetStaff,
      sessionIssuedAtMs: authSession.issuedAtMs,
      currentPassword: body.currentPassword,
      stepUpCode: body.totpCode ?? body.stepUpCode,
      clientIp: vpn.clientIp,
    })
    if (!removeStepUp.ok) {
      return NextResponse.json({ ok: false, error: removeStepUp.error }, { status: removeStepUp.status })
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
    clearBackofficeMfaChallengeCookie(res)
    clearBackofficePasskeyChallengeCookie(res)
    clearBackofficePhoneEnrollCookie(res)
    res.cookies.delete(BACKOFFICE_OAUTH_PKCE_COOKIE)
    return res
  }

  return NextResponse.json({ ok: false, error: 'Unknown auth action.' }, { status: 404 })
}
