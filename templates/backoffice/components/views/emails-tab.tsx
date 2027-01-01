/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import * as React from 'react'
import { Alert, AlertDescription, AlertTitle } from '@workspace/ui/components/alert'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import { Switch } from '@workspace/ui/components/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@workspace/ui/components/table'
import { Textarea } from '@workspace/ui/components/textarea'
import type { BackofficeEmailRow } from '@/lib/backoffice-types'

export function EmailsTab({
  emails,
  onEmailSent,
}: {
  emails: BackofficeEmailRow[]
  onEmailSent: (email: BackofficeEmailRow) => void
}) {
  const [replyTo, setReplyTo] = React.useState('')
  const [cc, setCc] = React.useState('')
  const [replySubject, setReplySubject] = React.useState('')
  const [replyBody, setReplyBody] = React.useState('')
  const [inReplyToMessageId, setInReplyToMessageId] = React.useState<string | null>(null)
  const [important, setImportant] = React.useState(false)
  const [sending, setSending] = React.useState(false)
  const [notice, setNotice] = React.useState<string | null>(null)

  async function handleSend(e: React.FormEvent) {
    e.preventDefault()
    if (sending || !replyTo.trim() || !replySubject.trim() || !replyBody.trim()) return
    setSending(true)
    setNotice(null)
    try {
      const res = await fetch('/api/backoffice/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: replyTo.trim(),
          cc: cc.trim() || undefined,
          subject: replySubject.trim(),
          body: replyBody.trim(),
          important,
          inReplyToMessageId,
        }),
      })
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        email?: BackofficeEmailRow
        deliveredViaResend?: boolean
      }
      if (!res.ok || !payload.ok || !payload.email) {
        setNotice(payload.error || 'Failed to send email.')
        return
      }
      onEmailSent(payload.email)
      setReplyTo('')
      setCc('')
      setReplySubject('')
      setReplyBody('')
      setInReplyToMessageId(null)
      setNotice(
        payload.deliveredViaResend
          ? 'Email sent via Resend Advanced Mode.'
          : 'Email recorded locally (configure RESEND_API_KEY to deliver live via Resend).'
      )
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      {notice ? (
        <Alert>
          <AlertTitle>Email status</AlertTitle>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Emails &amp; Resend Mailbox</CardTitle>
          <CardDescription>
            Inspect live Resend inbound and outbound emails, open or reply directly in Gmail when available, or reply in Resend Advanced Mode.
          </CardDescription>
          <CardAction>
            <Badge variant="outline">{emails.length} Emails</Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="grid min-w-0 grid-cols-1 gap-4">
          <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
            <Table className="min-w-[780px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Direction</TableHead>
                  <TableHead>From / To</TableHead>
                  <TableHead>Subject &amp; Routing</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {emails.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-10 text-center text-sm text-muted-foreground">
                      No emails loaded yet — set RESEND_RECEIVING_API_KEY (or RESEND_API_KEY) to view real inbound and outbound Resend emails, or send one below.
                    </TableCell>
                  </TableRow>
                ) : (
                  emails.map((em) => (
                    <TableRow key={em.id}>
                      <TableCell>
                        <div className="flex flex-wrap gap-1.5">
                          <Badge variant={em.direction === 'inbound' ? 'secondary' : 'outline'}>
                            {em.direction === 'inbound' ? 'Inbound' : 'Outbound'}
                          </Badge>
                          <Badge variant="outline">{em.status}</Badge>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium">{em.from}</div>
                        <div className="text-muted-foreground">To: {em.to.join(', ')}</div>
                      </TableCell>
                      <TableCell>
                        <div className="text-sm font-medium">{em.subject}</div>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          <Badge variant="outline">{em.providerLabel}</Badge>
                          <Badge variant={em.gmailMode === 'direct_thread' ? 'secondary' : 'outline'}>
                            {em.gmailMode === 'direct_thread'
                              ? 'In Gmail'
                              : em.gmailMode === 'compose_via_gmail'
                                ? 'Gmail Compose'
                                : 'Resend Advanced Mode'}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {em.gmailThreadUrl ? (
                            <a href={em.gmailThreadUrl} target="_blank" rel="noopener noreferrer">
                              <Button type="button" size="sm" variant="outline">
                                Open in Gmail
                              </Button>
                            </a>
                          ) : null}
                          {em.gmailReplyUrl ? (
                            <a href={em.gmailReplyUrl} target="_blank" rel="noopener noreferrer">
                              <Button type="button" size="sm" variant="outline">
                                Reply in Gmail
                              </Button>
                            </a>
                          ) : null}
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setReplyTo(em.direction === 'inbound' ? em.from : em.to[0] || '')
                              setReplySubject(em.subject.startsWith('Re:') ? em.subject : `Re: ${em.subject}`)
                              setInReplyToMessageId(em.messageId ?? null)
                            }}
                          >
                            Reply via Resend
                          </Button>
                          <a href={em.resendDashboardUrl} target="_blank" rel="noopener noreferrer">
                            <Button type="button" size="sm" variant="ghost">
                              Resend
                            </Button>
                          </a>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <form onSubmit={(e: React.FormEvent<HTMLFormElement>) => void handleSend(e)} className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold">Resend Advanced Mode Composer</div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Switch
                  id="bo-email-important"
                  checked={important}
                  onCheckedChange={setImportant}
                  aria-label="Mark email as Gmail Important"
                />
                <Label htmlFor="bo-email-important" className="text-xs font-normal text-muted-foreground">
                  Mark Important in Gmail
                </Label>
              </div>
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-3 @xl/main:grid-cols-3">
              <div className="grid min-w-0 content-start gap-1.5">
                <Label htmlFor="bo-email-to" className="min-h-5">To</Label>
                <Input id="bo-email-to" type="email" required disabled={sending} value={replyTo} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setReplyTo(e.target.value)} placeholder="recipient@example.com" />
              </div>
              <div className="grid min-w-0 content-start gap-1.5">
                <Label htmlFor="bo-email-cc" className="min-h-5">CC (optional)</Label>
                <Input id="bo-email-cc" disabled={sending} value={cc} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCc(e.target.value)} placeholder="team@example.com" />
              </div>
              <div className="grid min-w-0 content-start gap-1.5">
                <Label htmlFor="bo-email-subject" className="min-h-5">Subject</Label>
                <Input id="bo-email-subject" required disabled={sending} value={replySubject} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setReplySubject(e.target.value)} placeholder="Re: ..." />
              </div>
            </div>
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="bo-email-body" className="min-h-5">Message</Label>
              <Textarea id="bo-email-body" required disabled={sending} rows={4} value={replyBody} onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setReplyBody(e.target.value)} placeholder="Write your reply..." />
            </div>
            <Button type="submit" disabled={sending} className="w-fit">
              {sending ? 'Sending...' : 'Send via Resend'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
