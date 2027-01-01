/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import * as React from 'react'
import { Alert, AlertDescription, AlertTitle } from '@workspace/ui/components/alert'
import { Button } from '@workspace/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import { Textarea } from '@workspace/ui/components/textarea'

export function BroadcastsTab({
  onSendBroadcast,
}: {
  onSendBroadcast: (payload: { title: string; body: string }) => void
}) {
  const [title, setTitle] = React.useState('')
  const [body, setBody] = React.useState('')
  const [sent, setSent] = React.useState(false)

  return (
    <Card>
      <CardHeader>
        <CardTitle>System Broadcast &amp; In-App Announcements</CardTitle>
        <CardDescription>Deliver important product announcements to authenticated workspace users.</CardDescription>
      </CardHeader>
      <CardContent className="grid min-w-0 grid-cols-1 gap-4">
        {sent ? (
          <Alert>
            <AlertTitle>Broadcast queued</AlertTitle>
            <AlertDescription>Your announcement has been added to the activity feed.</AlertDescription>
          </Alert>
        ) : null}
        <form
          onSubmit={(e: React.FormEvent<HTMLFormElement>) => {
            e.preventDefault()
            if (!title.trim() || !body.trim()) return
            onSendBroadcast({ title: title.trim(), body: body.trim() })
            setTitle('')
            setBody('')
            setSent(true)
          }}
          className="grid min-w-0 grid-cols-1 gap-4"
        >
          <div className="grid min-w-0 content-start gap-1.5">
            <Label htmlFor="broadcast-title" className="min-h-5">
              Announcement title
            </Label>
            <Input
              id="broadcast-title"
              required
              placeholder="New release available"
              value={title}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value)}
            />
          </div>
          <div className="grid min-w-0 content-start gap-1.5">
            <Label htmlFor="broadcast-body" className="min-h-5">
              Message body
            </Label>
            <Textarea
              id="broadcast-body"
              required
              placeholder="Summarize key updates or scheduled maintenance..."
              value={body}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setBody(e.target.value)}
            />
          </div>
          <Button type="submit" className="w-fit">
            Send Broadcast
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
