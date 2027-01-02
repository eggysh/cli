/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, Check, Copy, Fingerprint, KeyRound, ShieldCheck, Smartphone } from 'lucide-react'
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
import { sanitizeRelativeCallbackPath, SITE_NAME } from '@/lib/site-config'

function GoogleBrandIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
      <path fill="#4285F4" d="M23.745 12.27c0-.74-.06-1.47-.19-2.18H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.06z" />
      <path fill="#34A853" d="M12 24c3.3 0 6.08-1.09 8.11-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.23 1.18-3.26 0-6.02-2.2-7-5.16H1.01v3.14C3.05 21.2 7.24 24 12 24z" />
      <path fill="#FBBC05" d="M5 14.01c-.25-.74-.39-1.54-.39-2.36s.14-1.62.39-2.36V6.15H1.01C.37 7.43 0 8.87 0 10.39s.37 2.96 1.01 4.24l3.99-3.14z" />
      <path fill="#EA4335" d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.09 15.3 0 12 0 7.24 0 3.05 2.8 1.01 6.85L5 9.99c.98-2.96 3.74-5.24 7-5.24z" />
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
  const safeNextPath = sanitizeRelativeCallbackPath(nextPath)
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
    const params = new URLSearchParams(window.location.search)
    if (params.get('mfa') === '1') {
      setMfaRequired(true)
    }
    const oauthErr = params.get('error')
    if (oauthErr) {
      setErrorMessage(
        oauthErr === 'oauth_unlisted_staff'
          ? 'This Google account is not enrolled as authorized Backoffice staff.'
          : oauthErr === 'oauth_locked'
            ? 'This Backoffice staff account is temporarily locked due to failed MFA attempts.'
            : `Google sign-in could not be completed (${oauthErr.replace(/_/g, ' ')}).`
      )
    }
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
      ? `/api/auth/google?next=${encodeURIComponent(nextPath)}`
      : '/api/auth/google'

  function toBase64Url(buf: ArrayBuffer | Uint8Array): string {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
    let bin = ''
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]!)
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
  }

  function fromBase64Url(str: string): Uint8Array<ArrayBuffer> {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4)
    const bin = atob(padded)
    const out = new Uint8Array(new ArrayBuffer(bin.length))
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
    return out
  }

  async function handlePasskeySignIn() {
    if (passkeySubmitting || submitting) return
    setPasskeySubmitting(true)
    setErrorMessage(null)
    try {
      const cleanIdentifier = identifier.trim() || undefined
      let payload: Record<string, unknown> = { identifier: cleanIdentifier }
      if (typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined' && navigator.credentials?.get) {
        const optRes = await fetch('/api/auth/passkey-options', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: cleanIdentifier }),
        })
        const optData = (await optRes.json().catch(() => ({}))) as {
          ok?: boolean
          challenge?: string
          rpId?: string
          allowCredentials?: Array<{ id: string; type: 'public-key' }>
          error?: string
        }
        if (!optRes.ok || !optData.ok || !optData.challenge) {
          setErrorMessage(optData.error || 'Unable to initialize Passkey sign-in.')
          return
        }
        const credential = (await navigator.credentials.get({
          publicKey: {
            challenge: fromBase64Url(optData.challenge),
            rpId: optData.rpId || window.location.hostname,
            userVerification: 'required',
            allowCredentials: (optData.allowCredentials || []).map((c) => ({
              id: fromBase64Url(c.id),
              type: 'public-key' as const,
            })),
          },
        })) as PublicKeyCredential | null
        const assertion = credential?.response as AuthenticatorAssertionResponse | undefined
        if (!credential || !assertion) {
          setErrorMessage(
            'Passkey prompt was cancelled. For legacy non-discoverable security keys, sign in with Password and verify your Passkey at MFA step-up, then enroll a discoverable Passkey in Account Security.'
          )
          return
        }
        payload = {
          identifier: cleanIdentifier,
          credentialId: credential.id,
          authenticatorData: toBase64Url(assertion.authenticatorData),
          clientDataJSON: toBase64Url(assertion.clientDataJSON),
          signature: toBase64Url(assertion.signature),
          ...(assertion.userHandle ? { userHandle: toBase64Url(assertion.userHandle) } : {}),
        }
      }
      const res = await fetch('/api/auth/passkey', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setErrorMessage(data.error || 'Passkey sign-in failed.')
        return
      }
      router.replace(safeNextPath)
      router.refresh()
    } catch {
      setErrorMessage(
        'Passkey authentication could not be completed. For legacy non-discoverable security keys, sign in with Password and verify your Passkey at MFA step-up, then enroll a discoverable Passkey in Account Security.'
      )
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
      router.replace(safeNextPath)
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
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        devCode?: string
        error?: string
      }
      const chLabel =
        channel === 'whatsapp' ? 'WhatsApp' : channel === 'telegram' ? 'Telegram' : 'SMS'
      if (res.ok && data.ok) {
        setStatusMessage(
          data.devCode
            ? `OTP dispatched via ${chLabel} (dev preview: ${data.devCode}).`
            : `OTP dispatched via ${chLabel}.`
        )
      } else {
        setStatusMessage(null)
        setErrorMessage(data.error || `Unable to dispatch OTP via ${chLabel}.`)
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
      router.replace(safeNextPath)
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
            __EGGY_BO_BRAND_INITIAL__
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
                  onClick={(e: React.MouseEvent<HTMLAnchorElement>) => {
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
                  onSubmit={(e: React.FormEvent<HTMLFormElement>) => void handlePasswordSubmit(e)}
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
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => setIdentifier(e.target.value)}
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
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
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
                  onSubmit={(e: React.FormEvent<HTMLFormElement>) => {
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
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                        const next = e.target.value
                        setMfaCode(next)
                        if (mfaMode !== 'recovery_code' && /^\d{6}$/.test(next)) {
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
