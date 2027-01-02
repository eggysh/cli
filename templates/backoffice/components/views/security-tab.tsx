/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import * as React from 'react'
import { CheckCircle2, Copy, Download, Fingerprint, KeyRound, ShieldCheck, Smartphone, Trash2 } from 'lucide-react'
import { renderQrCodeSvg } from '@workspace/core'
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
  const [recoveryCodesCount, setRecoveryCodesCount] = React.useState(
    viewer.user?.recoveryCodesRemaining ?? 10
  )
  const [phoneNumber, setPhoneNumber] = React.useState(viewer.user?.phoneE164 ?? '')
  const [telegramChatId, setTelegramChatId] = React.useState(viewer.user?.telegramChatId ?? '')
  const [verifiedChannels, setVerifiedChannels] = React.useState<PhoneOtpChannel[]>(
    viewer.user?.verifiedPhoneChannels ?? []
  )
  const [currentPassword, setCurrentPassword] = React.useState('')
  const [newPassword, setNewPassword] = React.useState('')
  const [pendingPhoneChannel, setPendingPhoneChannel] = React.useState<PhoneOtpChannel | null>(null)
  const [phoneOtpCode, setPhoneOtpCode] = React.useState('')
  const [totpCode, setTotpCode] = React.useState('')
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[]>([])
  const [hasSavedRecoveryCodes, setHasSavedRecoveryCodes] = React.useState(false)
  const [notice, setNotice] = React.useState<string | null>(null)
  const [errorNotice, setErrorNotice] = React.useState<string | null>(null)

  function downloadRecoveryCodesTxt() {
    if (recoveryCodes.length === 0 || typeof window === 'undefined') return
    const lines = [
      `${totpIssuer} — 2FA Backup Recovery Codes`,
      '=============================================',
      `Account : ${viewer.user?.email ?? 'owner'}`,
      `Issuer  : ${totpIssuer}`,
      `Created : ${new Date().toISOString()}`,
      '',
      'Each code below can only be used ONCE. Store this file in an encrypted password manager or offline vault:',
      '',
      ...recoveryCodes.map((code, idx) => `${String(idx + 1).padStart(2, ' ')}. ${code}`),
      '',
    ].join('\n')
    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${totpIssuer.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-2fa-recovery-codes.txt`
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
      title: `Set 2FA / MFA Authenticator (${totpIssuer})`,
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
    setErrorNotice(null)
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
    })
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
    if (!res.ok || data.ok === false) {
      setErrorNotice(data.error || 'Incorrect current password or invalid new passphrase.')
      return
    }
    clearOwnerSetupHandoff()
    setCurrentPassword('')
    setNewPassword('')
    setMustChangePassword(false)
    setNotice('Step 1 complete: Backoffice password replaced cleanly.')
  }

  const totpQrDataUri = React.useMemo(() => {
    const uri = viewer.user?.totpOtpAuthUri
    if (totpEnabled || !uri) return null
    try {
      const svg = renderQrCodeSvg(uri, { pixelSize: 176 })
      return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
    } catch {
      return null
    }
  }, [totpEnabled, viewer.user?.totpOtpAuthUri])

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      {errorNotice ? (
        <Alert variant="destructive">
          <AlertTitle>Security update failed</AlertTitle>
          <AlertDescription>{errorNotice}</AlertDescription>
        </Alert>
      ) : null}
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
              <Badge variant={item.done ? 'secondary' : 'outline'}>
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
              onSubmit={(e: React.FormEvent<HTMLFormElement>) => void handlePasswordUpdate(e)}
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
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCurrentPassword(e.target.value)}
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
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewPassword(e.target.value)}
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
                {verifiedChannels.length > 0 ? `${verifiedChannels.length} / 3 Channels` : 'Unverified'}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="@container grid min-w-0 grid-cols-1 gap-3">
            <div className="grid min-w-0 grid-cols-1 gap-3 @xl:grid-cols-2">
              <div className="grid min-w-0 content-start gap-1.5">
                <Label htmlFor="staff-phone-e164" className="min-h-5">
                  E.164 Phone Number
                </Label>
                <Input
                  id="staff-phone-e164"
                  placeholder="+6281234567890"
                  value={phoneNumber}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPhoneNumber(e.target.value)}
                />
              </div>
              <div className="grid min-w-0 content-start gap-1.5">
                <Label htmlFor="staff-telegram-chat-id" className="min-h-5">
                  Telegram Chat ID (Optional Bot OTP)
                </Label>
                <Input
                  id="staff-telegram-chat-id"
                  inputMode="numeric"
                  placeholder="123456789"
                  value={telegramChatId}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTelegramChatId(e.target.value)}
                />
              </div>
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
                    onClick={async () => {
                      if (active) {
                        const res = await fetch('/api/auth/unenroll-phone-channel', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ channel: ch }),
                        })
                        const data = (await res.json().catch(() => ({}))) as {
                          ok?: boolean
                          verifiedPhoneChannels?: PhoneOtpChannel[]
                          error?: string
                        }
                        if (!res.ok || !data.ok || !Array.isArray(data.verifiedPhoneChannels)) {
                          setNotice(data.error || `Unable to remove ${chLabel} Backoffice OTP channel.`)
                          return
                        }
                        setVerifiedChannels(data.verifiedPhoneChannels)
                        if (ch === 'telegram') setTelegramChatId('')
                        if (pendingPhoneChannel === ch) {
                          setPendingPhoneChannel(null)
                          setPhoneOtpCode('')
                        }
                        setNotice(`Removed ${chLabel} Backoffice OTP channel.`)
                        return
                      }
                      const res = await fetch('/api/auth/enroll-phone-send', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          phoneE164: phoneNumber.trim(),
                          channel: ch,
                          ...(ch === 'telegram' && telegramChatId.trim()
                            ? { telegramChatId: telegramChatId.trim() }
                            : {}),
                        }),
                      })
                      const data = (await res.json().catch(() => ({}))) as {
                        ok?: boolean
                        phoneE164?: string
                        telegramChatId?: string | null
                        devCode?: string
                        error?: string
                      }
                      if (!res.ok || !data.ok) {
                        setNotice(data.error || `Unable to dispatch ${chLabel} verification code.`)
                        return
                      }
                      if (data.phoneE164) setPhoneNumber(data.phoneE164)
                      if (ch === 'telegram' && typeof data.telegramChatId === 'string') {
                        setTelegramChatId(data.telegramChatId)
                      }
                      setPendingPhoneChannel(ch)
                      setPhoneOtpCode('')
                      setNotice(
                        data.devCode
                          ? `Sent ${chLabel} verification code (local dev preview: ${data.devCode}). Enter the 6-digit code below to save enrollment.`
                          : `Sent 6-digit ${chLabel} verification code to ${data.phoneE164 || phoneNumber.trim()}. Enter it below to save enrollment.`
                      )
                    }}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {active ? `Remove ${chLabel}` : `Verify via ${chLabel}`}
                  </Button>
                )
              })}
            </div>
            {pendingPhoneChannel ? (
              <div className="grid max-w-sm gap-2 rounded-xl border border-border bg-muted/30 p-3">
                <Label htmlFor="staff-phone-otp-code">
                  6-digit {pendingPhoneChannel.toUpperCase()} Verification Code
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="staff-phone-otp-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="123456"
                    value={phoneOtpCode}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPhoneOtpCode(e.target.value)}
                    className="max-w-[160px]"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="default"
                    onClick={async () => {
                      const res = await fetch('/api/auth/enroll-phone-verify', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ code: phoneOtpCode.trim() }),
                      })
                      const data = (await res.json().catch(() => ({}))) as {
                        ok?: boolean
                        phoneE164?: string
                        verifiedPhoneChannels?: PhoneOtpChannel[]
                        error?: string
                      }
                      if (!res.ok || !data.ok || !Array.isArray(data.verifiedPhoneChannels)) {
                        setNotice(data.error || 'Invalid or expired phone verification code.')
                        return
                      }
                      if (data.phoneE164) setPhoneNumber(data.phoneE164)
                      setVerifiedChannels(data.verifiedPhoneChannels)
                      setPendingPhoneChannel(null)
                      setPhoneOtpCode('')
                      setNotice('Verified and persisted Backoffice phone MFA channel.')
                    }}
                  >
                    Confirm Phone OTP
                  </Button>
                </div>
              </div>
            ) : null}
            <p className="text-xs text-muted-foreground">
              One-time staff security verification codes only; standard carrier rates may apply. Reply STOP to opt out or HELP for help.
            </p>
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
                {totpEnabled ? `Active (${recoveryCodesCount}/10 codes)` : 'Not Enabled'}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="grid min-w-0 grid-cols-1 gap-3">
            <div className="grid gap-3 rounded-xl border border-border bg-muted/40 p-3 text-xs">
              {totpQrDataUri ? (
                <img
                  src={totpQrDataUri}
                  alt={`${totpIssuer} 2FA Authenticator QR Code`}
                  width={176}
                  height={176}
                  className="rounded-lg border border-border bg-white p-1.5"
                />
              ) : null}
              <div>
                <p className="font-medium text-foreground">QR Issuer Label: {totpIssuer}</p>
                <p className="mt-1 break-all font-mono text-muted-foreground">
                  {totpEnabled
                    ? 'Authenticator secret is active and hidden for security.'
                    : viewer.user?.totpOtpAuthUri}
                </p>
              </div>
            </div>
            <div className="grid max-w-xs gap-1.5">
              <Label htmlFor="backoffice-totp-code">
                6-digit Authenticator Code ({totpEnabled ? 'required to disable 2FA' : 'required to enable 2FA'})
              </Label>
              <Input
                id="backoffice-totp-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                value={totpCode}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTotpCode(e.target.value)}
              />
            </div>
            <Button
              type="button"
              variant={totpEnabled ? 'outline' : 'default'}
              className="w-fit"
              onClick={async () => {
                if (totpEnabled) {
                  const res = await fetch('/api/auth/disable-totp', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ code: totpCode.trim() }),
                  })
                  if (res.ok) {
                    setTotpEnabled(false)
                    setTotpCode('')
                    setRecoveryCodes([])
                    setHasSavedRecoveryCodes(false)
                    setNotice('Disabled Backoffice 2FA TOTP.')
                  } else {
                    const errData = (await res.json().catch(() => ({}))) as { error?: string }
                    setNotice(
                      errData.error ||
                        'Enter a valid 6-digit authenticator code to disable Backoffice 2FA.'
                    )
                  }
                  return
                }
                const res = await fetch('/api/auth/enable-totp', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ code: totpCode.trim() }),
                })
                const data = (await res.json().catch(() => ({}))) as {
                  ok?: boolean
                  recoveryCodes?: string[]
                  error?: string
                }
                if (!res.ok || !data.ok || !Array.isArray(data.recoveryCodes)) {
                  setNotice(
                    data.error ||
                      'Enter a valid 6-digit code from your authenticator app to activate 2FA.'
                  )
                  return
                }
                setTotpEnabled(true)
                setTotpCode('')
                setRecoveryCodes(data.recoveryCodes)
                setRecoveryCodesCount(data.recoveryCodes.length)
                setHasSavedRecoveryCodes(false)
                setNotice(
                  `Step 3 complete: Enabled ${totpIssuer} 2FA TOTP with 10 server-persisted recovery codes.`
                )
              }}
            >
              <Smartphone className="h-4 w-4" />
              {totpEnabled ? 'Disable Backoffice 2FA' : `Enable ${totpIssuer} 2FA`}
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
                        void navigator.clipboard?.writeText(recoveryCodes.join('\n'))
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
              Register a discoverable hardware or device Passkey for 1-tap primary default Backoffice sign-in (legacy non-discoverable security keys remain supported during Password + Passkey MFA step-up).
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
                <div className="flex items-center gap-2">
                  <Badge variant="outline">Active</Badge>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove ${pk.label}`}
                    onClick={async () => {
                      setErrorNotice(null)
                      const res = await fetch('/api/auth/passkey-delete', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ passkeyId: pk.id }),
                      })
                      const data = (await res.json().catch(() => ({}))) as {
                        ok?: boolean
                        passkeys?: typeof passkeys
                        error?: string
                      }
                      if (!res.ok || !data.ok || !Array.isArray(data.passkeys)) {
                        setErrorNotice(data.error || 'Unable to remove Passkey.')
                        return
                      }
                      setPasskeys(data.passkeys)
                      setNotice(`Removed ${pk.label}.`)
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </Button>
                </div>
              </div>
            ))}
            <Button
              type="button"
              variant={passkeys.length === 0 ? 'default' : 'secondary'}
              className="w-fit"
              onClick={async () => {
                if (mustChangePassword) {
                  setNotice(
                    'Complete Step 1 (set your permanent password) before registering a Passkey so your account retains a verified sign-in fallback.'
                  )
                  return
                }
                if (
                  typeof window === 'undefined' ||
                  typeof window.PublicKeyCredential === 'undefined' ||
                  !navigator.credentials?.create
                ) {
                  setNotice('WebAuthn Passkey registration requires a Passkey-capable browser on HTTPS or localhost.')
                  return
                }
                const optRes = await fetch('/api/auth/passkey-register-options', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({}),
                })
                const optData = (await optRes.json().catch(() => ({}))) as {
                  ok?: boolean
                  challenge?: string
                  rpId?: string
                  rpName?: string
                  userId?: string
                  userEmail?: string
                  userName?: string
                  excludeCredentials?: Array<{ id: string; type?: 'public-key' }>
                  error?: string
                }
                if (!optRes.ok || !optData.ok || !optData.challenge) {
                  setNotice(optData.error || 'Unable to start Backoffice Passkey registration.')
                  return
                }
                const fromB64Url = (s: string): Uint8Array<ArrayBuffer> => {
                  const padded = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)
                  const bin = atob(padded)
                  const out = new Uint8Array(new ArrayBuffer(bin.length))
                  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
                  return out
                }
                const toB64Url = (buf: ArrayBuffer | Uint8Array): string => {
                  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
                  let bin = ''
                  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]!)
                  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
                }
                try {
                  const created = (await navigator.credentials.create({
                    publicKey: {
                      challenge: fromB64Url(optData.challenge),
                      rp: { id: optData.rpId || window.location.hostname, name: optData.rpName || SITE_NAME },
                      user: {
                        id: new TextEncoder().encode(optData.userId || viewer.user?.id || 'staff'),
                        name: optData.userEmail || viewer.user?.email || 'staff',
                        displayName: optData.userName || viewer.user?.name || 'Backoffice Staff',
                      },
                      pubKeyCredParams: [
                        { type: 'public-key', alg: -7 },
                        { type: 'public-key', alg: -8 },
                        { type: 'public-key', alg: -257 },
                      ],
                      excludeCredentials: Array.isArray(optData.excludeCredentials)
                        ? optData.excludeCredentials.map((c: { id: string }) => ({
                            id: fromB64Url(c.id),
                            type: 'public-key' as const,
                          }))
                        : [],
                      authenticatorSelection: {
                        userVerification: 'required',
                        residentKey: 'required',
                        requireResidentKey: true,
                      },
                      timeout: 60_000,
                    },
                  })) as PublicKeyCredential | null
                  const att = created?.response as AuthenticatorAttestationResponse | undefined
                  if (!created || !att?.attestationObject) {
                    setNotice('Passkey registration was cancelled or unsupported by this browser.')
                    return
                  }
                  const saveRes = await fetch('/api/auth/passkey-register', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      credentialId: created.id,
                      attestationObject: toB64Url(att.attestationObject),
                      clientDataJSON: toB64Url(att.clientDataJSON),
                      label: `Backoffice Passkey #${passkeys.length + 1}`,
                    }),
                  })
                  const saveData = (await saveRes.json().catch(() => ({}))) as {
                    ok?: boolean
                    passkey?: { id: string; label: string; createdAt: string; credentialId?: string }
                    error?: string
                  }
                  if (!saveRes.ok || !saveData.ok || !saveData.passkey) {
                    setNotice(saveData.error || 'Failed to save Backoffice Passkey.')
                    return
                  }
                  setPasskeys((prev) => [...prev, saveData.passkey!])
                  setNotice('Step 4 complete: Registered and persisted a cryptographic Backoffice Passkey.')
                } catch {
                  setNotice('Backoffice Passkey registration was cancelled.')
                }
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
