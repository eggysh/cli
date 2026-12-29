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
import type { BackofficeTicketRow } from '@/lib/backoffice-types'

export function TicketsTab({
  tickets,
  onResolveTicket,
}: {
  tickets: BackofficeTicketRow[]
  onResolveTicket: (id: string) => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Support Tickets Inbox</CardTitle>
        <CardDescription>Triage incoming customer requests and update ticket resolution states.</CardDescription>
        <CardAction>
          <Badge variant="outline">{tickets.length} tickets</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="grid min-w-0 grid-cols-1 gap-4">
        <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
          <Table className="min-w-[640px]">
            <TableHeader>
              <TableRow>
                <TableHead>Subject</TableHead>
                <TableHead>Requester</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tickets.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                    No customer support tickets submitted yet. New tickets will appear here automatically.
                  </TableCell>
                </TableRow>
              ) : (
                tickets.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="font-medium">{t.subject}</TableCell>
                    <TableCell>{t.requesterEmail}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{t.priority}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={t.status === 'resolved' ? 'secondary' : 'outline'}>
                        {t.status}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={t.status === 'resolved'}
                        onClick={() => onResolveTicket(t.id)}
                      >
                        Resolve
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
