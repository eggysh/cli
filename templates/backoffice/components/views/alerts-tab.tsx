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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@workspace/ui/components/table'
import type {
  BackofficeThirdPartyAlertRow,
  BackofficeThirdPartyWatchdogRow,
} from '@/lib/backoffice-types'

export function AlertsTab({
  alerts,
  watchdogServices = [],
  onNavigateTab,
}: {
  alerts: BackofficeThirdPartyAlertRow[]
  watchdogServices?: BackofficeThirdPartyWatchdogRow[]
  onNavigateTab: (tab: BackofficeThirdPartyAlertRow['linkedTab']) => void
}) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Live 3rd-Party Integration Watchdog</CardTitle>
          <CardDescription>
            Runtime configuration posture of third-party providers connected to this project.
          </CardDescription>
          <CardAction>
            <Badge variant="outline">{watchdogServices.length} Services</Badge>
          </CardAction>
        </CardHeader>
        <CardContent>
          <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
            <Table className="min-w-[700px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Service</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Details</TableHead>
                  <TableHead className="text-right">Links</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {watchdogServices.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                      No third-party watchdog checks loaded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  watchdogServices.map((svc) => (
                    <TableRow key={svc.id}>
                      <TableCell>
                        <div className="font-medium">{svc.name}</div>
                        <div className="text-xs text-muted-foreground">{svc.category}</div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={svc.state === 'healthy' ? 'secondary' : 'outline'}>
                          {svc.state === 'healthy' ? 'Configured' : 'Standby'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{svc.detail}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button type="button" size="sm" variant="outline" onClick={() => onNavigateTab(svc.linkedTab)}>
                            {svc.linkedTabLabel}
                          </Button>
                          <a href={svc.consoleUrl} target="_blank" rel="noopener noreferrer">
                            <Button type="button" size="sm" variant="ghost">
                              Console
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
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Historical 3rd-Party Alerts &amp; Email Reports</CardTitle>
          <CardDescription>
            Automated third-party email alerts and DMARC/provider reports cross-linked directly to existing Backoffice menus.
          </CardDescription>
          <CardAction>
            <Badge variant="outline">{alerts.length} Alerts</Badge>
          </CardAction>
        </CardHeader>
        <CardContent>
          <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
            <Table className="min-w-[700px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Provider</TableHead>
                  <TableHead>Severity</TableHead>
                  <TableHead>Report / Alert</TableHead>
                  <TableHead className="text-right">Connected Menu</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {alerts.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                      No 3rd-party alerts or provider reports recorded yet — configure RESEND_RECEIVING_API_KEY to aggregate inbound provider alerts automatically.
                    </TableCell>
                  </TableRow>
                ) : (
                  alerts.map((al) => (
                    <TableRow key={al.id}>
                      <TableCell className="font-medium">{al.providerLabel}</TableCell>
                      <TableCell>
                        <Badge variant={al.severity === 'critical' ? 'destructive' : 'secondary'}>
                          {al.severity}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="text-sm font-medium">{al.title}</div>
                        <div className="text-xs text-muted-foreground">{al.summary}</div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button type="button" size="sm" variant="outline" onClick={() => onNavigateTab(al.linkedTab)}>
                            {al.linkedTabLabel}
                          </Button>
                          {al.gmailThreadUrl ? (
                            <a href={al.gmailThreadUrl} target="_blank" rel="noopener noreferrer">
                              <Button type="button" size="sm" variant="ghost">
                                Gmail
                              </Button>
                            </a>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
