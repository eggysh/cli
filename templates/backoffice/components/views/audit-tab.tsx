/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import { Badge } from '@workspace/ui/components/badge'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@workspace/ui/components/table'
import type { BackofficeAuditRow } from '@/lib/backoffice-types'

export function AuditTab({ audits }: { audits: BackofficeAuditRow[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Unified Security &amp; Audit Explorer</CardTitle>
        <CardDescription>Immutable log of staff sign-ins, RBAC updates, billing overrides, and broadcasts.</CardDescription>
        <CardAction>
          <Badge variant="outline">{audits.length} entries</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="grid min-w-0 grid-cols-1 gap-4">
        <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
          <Table className="min-w-[600px]">
            <TableHeader>
              <TableRow>
                <TableHead>Timestamp</TableHead>
                <TableHead>Actor</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Target</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {audits.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                    No Backoffice audit entries recorded yet — entries are written automatically on every staff mutation.
                  </TableCell>
                </TableRow>
              ) : (
                audits.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(row.createdAt).toLocaleString()}
                    </TableCell>
                    <TableCell>{row.actorEmail}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{row.action}</Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{row.target}</TableCell>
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
