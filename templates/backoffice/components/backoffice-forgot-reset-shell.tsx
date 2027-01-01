/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { KeyRound, Mail } from 'lucide-react'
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
              onSubmit={(e: React.FormEvent<HTMLFormElement>) => void handleSubmit(e)}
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
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)}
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
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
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
