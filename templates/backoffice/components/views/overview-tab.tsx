/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import { Badge } from '@workspace/ui/components/badge'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import type { BackofficeSnapshot } from '@/lib/backoffice-types'

export function OverviewTab({ data }: { data: BackofficeSnapshot }) {
  const paidUsers = data.users.filter((u) => u.isPaidPlan).length
  const totalRepos = data.users.reduce((sum, u) => sum + u.connectedReposCount, 0)
  const mfaUsers = data.users.filter((u) => u.totpEnabled || u.passkeysCount > 0).length
  const openTickets = data.tickets.filter((t) => t.status !== 'resolved').length

  const kpis = [
    { label: 'Total Users', value: String(data.users.length), note: `${paidUsers} paid subscriptions` },
    { label: 'Connected Repositories', value: String(totalRepos), note: `${data.workspaces.length} active workspaces` },
    { label: 'MFA / Passkey Adoption', value: String(mfaUsers), note: 'Accounts with passkey or 2FA' },
    { label: 'Open Support Tickets', value: String(openTickets), note: `${data.incidents.length} recorded incidents` },
  ]

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <div className="grid min-w-0 grid-cols-1 gap-4 @xl/main:grid-cols-2 @4xl/main:grid-cols-4">
        {kpis.map((item) => (
          <Card key={item.label}>
            <CardHeader>
              <CardDescription>{item.label}</CardDescription>
              <CardTitle className="text-2xl">{item.value}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">{item.note}</CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent Operations Activity</CardTitle>
          <CardDescription>Immutable staff audit trail across authentication, billing, and RBAC.</CardDescription>
          <CardAction>
            <Badge variant="outline">{data.audits.length} events</Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="grid min-w-0 grid-cols-1 gap-2">
          {data.audits.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
              No operations audit events recorded yet — administrative mutations (staff invites, role updates, billing overrides, and emails) will appear here automatically.
            </p>
          ) : (
            data.audits.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-foreground">{entry.action}</p>
                  <p className="text-muted-foreground">
                    {entry.actorEmail} · {entry.target}
                  </p>
                </div>
                <Badge variant="secondary">{new Date(entry.createdAt).toLocaleDateString()}</Badge>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  )
}
