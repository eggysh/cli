/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@workspace/ui/components/table'
import type { BackofficeWorkspaceRow } from '@/lib/backoffice-types'

export function WorkspacesTab({
  workspaces,
  onToggleSuspend,
}: {
  workspaces: BackofficeWorkspaceRow[]
  onToggleSuspend: (id: string) => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Workspaces &amp; Billing Overrides</CardTitle>
        <CardDescription>Inspect tenant workspaces, seat limits, connected repos, and suspension controls.</CardDescription>
        <CardAction>
          <Badge variant="outline">{workspaces.length} workspaces</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="grid min-w-0 grid-cols-1 gap-4">
        <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
          <Table className="min-w-[680px]">
            <TableHeader>
              <TableRow>
                <TableHead>Workspace</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead>Plan &amp; Seats</TableHead>
                <TableHead>Repos</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {workspaces.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                    No workspaces connected yet — tenant workspaces and billing subscriptions will appear here automatically.
                  </TableCell>
                </TableRow>
              ) : (
                workspaces.map((ws) => (
                  <TableRow key={ws.id}>
                    <TableCell className="font-medium">{ws.name}</TableCell>
                    <TableCell>{ws.ownerHandle}</TableCell>
                    <TableCell>
                      {ws.plan.charAt(0).toUpperCase() + ws.plan.slice(1)} · {ws.seatLimit} seats
                    </TableCell>
                    <TableCell>{ws.connectedReposCount}</TableCell>
                    <TableCell>
                      <Badge variant={ws.suspended ? 'destructive' : 'secondary'}>
                        {ws.suspended ? 'Suspended' : 'Active'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onToggleSuspend(ws.id)}
                      >
                        {ws.suspended ? 'Unsuspend' : 'Suspend'}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}
