/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import * as React from 'react'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import type { BackofficeIncidentRow } from '@/lib/backoffice-types'

export function IncidentsTab({
  incidents,
  onCreateIncident,
}: {
  incidents: BackofficeIncidentRow[]
  onCreateIncident: (title: string) => void
}) {
  const [title, setTitle] = React.useState('')

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Status Incidents &amp; Maintenance Windows</CardTitle>
          <CardDescription>Publish operational status updates and track resolution timelines.</CardDescription>
          <CardAction>
            <Badge variant="outline">{incidents.length} total</Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="grid min-w-0 grid-cols-1 gap-4">
          <form
            onSubmit={(e: React.FormEvent<HTMLFormElement>) => {
              e.preventDefault()
              if (!title.trim()) return
              onCreateIncident(title.trim())
              setTitle('')
            }}
            className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end"
          >
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="incident-title" className="min-h-5">
                Incident title
              </Label>
              <Input
                id="incident-title"
                placeholder="API latency degradation in us-east"
                value={title}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value)}
              />
            </div>
            <Button type="submit" variant="secondary">
              Publish Incident
            </Button>
          </form>

          <div className="grid min-w-0 grid-cols-1 gap-2">
            {incidents.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                No status incidents or maintenance windows recorded yet. All services are clear.
              </p>
            ) : (
              incidents.map((inc) => (
                <div
                  key={inc.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm"
                >
                  <span className="font-medium">{inc.title}</span>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{inc.severity}</Badge>
                    <Badge variant="secondary">{inc.status}</Badge>
                  </div>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
