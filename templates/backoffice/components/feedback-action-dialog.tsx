/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import * as React from 'react'
import { Alert, AlertDescription, AlertTitle } from '@workspace/ui/components/alert'
import { Button } from '@workspace/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@workspace/ui/components/dialog'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import { Textarea } from '@workspace/ui/components/textarea'
import { cn } from '@workspace/ui/lib/utils'
import { BRAND_NAME } from '@/lib/site-config'

type FeedbackCategory = 'idea' | 'question' | 'bug' | 'praise'

const CATEGORY_OPTIONS: readonly { id: FeedbackCategory; label: string }[] = [
  { id: 'idea', label: 'Idea' },
  { id: 'question', label: 'Question' },
  { id: 'bug', label: 'Bug' },
  { id: 'praise', label: 'Praise' },
]

export interface FeedbackActionLinkProps {
  className?: string
  label?: string
  defaultEmail?: string
  surface?: string
}

export function FeedbackActionLink({
  className,
  label = 'Feedback',
  defaultEmail = '',
  surface = 'backoffice-footer',
}: FeedbackActionLinkProps) {
  const [open, setOpen] = React.useState(false)
  const [category, setCategory] = React.useState<FeedbackCategory>('idea')
  const [message, setMessage] = React.useState('')
  const [email, setEmail] = React.useState(defaultEmail)
  const [emailEdited, setEmailEdited] = React.useState(false)
  const [submitting, setSubmitting] = React.useState(false)
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null)
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null)

  const resolvedEmail = emailEdited ? email : email || defaultEmail
  const messageId = React.useId()
  const emailId = React.useId()

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = message.trim()
    if (trimmed.length < 3) {
      setErrorMsg('Please share at least a few words of feedback.')
      return
    }

    setSubmitting(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const pagePath =
        typeof window !== 'undefined'
          ? `${window.location.pathname}${window.location.hash}`
          : '/'
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          category,
          message: trimmed,
          email: resolvedEmail.trim(),
          pagePath,
          surface,
        }),
      })

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
      }

      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || 'Could not send feedback right now. Please try again.')
        return
      }

      setSuccessMsg(`Thank you! Your feedback has been sent to the ${BRAND_NAME} team.`)
      setMessage('')
    } catch {
      setErrorMsg('Network error while sending feedback. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <a
        href="#feedback"
        onClick={(event: React.MouseEvent<HTMLAnchorElement>) => {
          event.preventDefault()
          setErrorMsg(null)
          setSuccessMsg(null)
          setOpen(true)
        }}
        className={cn(
          'underline-offset-4 transition-colors hover:text-foreground hover:underline',
          className
        )}
      >
        {label}
      </a>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[min(90svh,calc(100vh-2rem))] overflow-y-auto overflow-x-hidden sm:max-w-md">
          <div className="grid gap-4">
          <DialogHeader className="grid gap-1">
            <DialogTitle className="font-heading text-lg font-semibold text-foreground">Send Feedback</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Tell us what works well, what felt confusing, or what you wish {BRAND_NAME} could improve next.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="grid gap-4">
            <div className="grid gap-2">
              <span className="text-xs font-medium text-muted-foreground">Topic</span>
              <div className="flex flex-wrap gap-2">
                {CATEGORY_OPTIONS.map((item) => (
                  <Button
                    key={item.id}
                    type="button"
                    size="sm"
                    variant={category === item.id ? 'default' : 'outline'}
                    onClick={() => setCategory(item.id)}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor={messageId} className="min-h-5">
                Your message
              </Label>
              <Textarea
                id={messageId}
                value={message}
                onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => setMessage(event.target.value)}
                placeholder="Share your idea, question, or experience..."
                rows={4}
                maxLength={2000}
                required
              />
            </div>

            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor={emailId} className="min-h-5">
                Email
              </Label>
              <Input
                id={emailId}
                type="email"
                value={resolvedEmail}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                  setEmailEdited(true)
                  setEmail(event.target.value)
                }}
                placeholder="Optional follow-up email, e.g. you@example.com"
                maxLength={254}
              />
            </div>

            {errorMsg && (
              <Alert variant="destructive">
                <AlertTitle>Could not send feedback</AlertTitle>
                <AlertDescription>{errorMsg}</AlertDescription>
              </Alert>
            )}

            {successMsg && (
              <Alert>
                <AlertTitle>Feedback sent</AlertTitle>
                <AlertDescription>{successMsg}</AlertDescription>
              </Alert>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
                Close
              </Button>
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting ? 'Sending...' : 'Send Feedback'}
              </Button>
            </div>
          </form>
        </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
