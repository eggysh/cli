/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import * as React from 'react'
import { Badge } from '@workspace/ui/components/badge'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@workspace/ui/components/card'
import { Input } from '@workspace/ui/components/input'
import { Label } from '@workspace/ui/components/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@workspace/ui/components/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@workspace/ui/components/tabs'
import type {
  BackofficeActiveSessionCookieRow,
  BackofficeCookieConsentRow,
  BackofficeCookieReceiptRow,
} from '@/lib/backoffice-types'

export function CookiesTab({
  cookies,
  cookieSessions = [],
  cookieReceipts = [],
}: {
  cookies: BackofficeCookieConsentRow[]
  cookieSessions?: BackofficeActiveSessionCookieRow[]
  cookieReceipts?: BackofficeCookieReceiptRow[]
}) {
  const [query, setQuery] = React.useState('')
  const q = query.trim().toLowerCase()

  const filteredCookies = React.useMemo(
    () =>
      !q
        ? cookies
        : cookies.filter((row) =>
            [row.name, row.email, row.surface, row.browserSummary ?? '']
              .join(' ')
              .toLowerCase()
              .includes(q)
          ),
    [cookies, q]
  )
  const filteredSessions = React.useMemo(
    () =>
      !q
        ? cookieSessions
        : cookieSessions.filter((row) =>
            [row.actorName, row.actorEmail, row.cookieName, row.realm, row.browserSummary ?? '']
              .join(' ')
              .toLowerCase()
              .includes(q)
          ),
    [cookieSessions, q]
  )
  const filteredReceipts = React.useMemo(
    () =>
      !q
        ? cookieReceipts
        : cookieReceipts.filter((row) =>
            [row.actorLabel, row.surface, row.browserSummary ?? '']
              .join(' ')
              .toLowerCase()
              .includes(q)
          ),
    [cookieReceipts, q]
  )

  const confirmedCount = cookies.filter((c) => c.confirmed).length
  const prefCount = cookies.filter((c) => c.confirmed && c.preferences).length
  const analyticsCount = cookies.filter((c) => c.confirmed && c.analytics).length
  const gpcCount =
    cookies.filter((c) => c.gpcHonored).length +
    cookieReceipts.filter((r) => r.actorType === 'visitor' && r.gpcHonored).length

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <div className="grid min-w-0 grid-cols-1 gap-4 @xl/main:grid-cols-2 @4xl/main:grid-cols-4">
        <Card>
          <CardHeader>
            <CardDescription>Confirmed Consents</CardDescription>
            <CardTitle className="text-2xl">
              {confirmedCount} / {cookies.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {Math.max(0, cookies.length - confirmedCount)} awaiting Cookie banner choice
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Opt-In Categories</CardDescription>
            <CardTitle className="text-2xl">
              {prefCount} Pref · {analyticsCount} Anl
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            CJEU Planet49 opt-in only (unchecked by default)
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Sec-GPC Protected</CardDescription>
            <CardTitle className="text-2xl">{gpcCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Optional analytics suppressed via Sec-GPC / DNT
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Active Session Cookies</CardDescription>
            <CardTitle className="text-2xl">{cookieSessions.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {cookieReceipts.length} consent receipt event(s) recorded
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Cookies &amp; Consent Telemetry</CardTitle>
          <CardDescription>
            Real-time user cookie consent records (eggy_cookie_consent), active first-party session cookies, and zero-PII visitor receipts.
          </CardDescription>
          <CardAction>
            <Badge variant="outline">{cookies.length} Users</Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="grid min-w-0 grid-cols-1 gap-4">
          <div className="grid min-w-0 content-start gap-1.5">
            <Label htmlFor="bo-cookies-search" className="min-h-5">
              Search users, cookies, or browsers
            </Label>
            <Input
              id="bo-cookies-search"
              placeholder="Filter by name, email, cookie name, surface, or browser..."
              value={query}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
            />
          </div>

          <Tabs defaultValue="consents">
            <TabsList>
              <TabsTrigger value="consents">
                User Cookie Consents ({filteredCookies.length})
              </TabsTrigger>
              <TabsTrigger value="sessions">
                Active Session Cookies ({filteredSessions.length})
              </TabsTrigger>
              <TabsTrigger value="receipts">
                Recent Consent Receipts ({filteredReceipts.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="consents">
              <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
                <Table className="min-w-[700px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>User</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Categories</TableHead>
                      <TableHead>Privacy Signal</TableHead>
                      <TableHead>Browser &amp; Updated</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredCookies.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                          {cookies.length === 0
                            ? 'No user cookie consent records collected yet — records appear once users sign up and respond to the Cookie banner.'
                            : 'No users match the current filter.'}
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredCookies.map((row) => (
                        <TableRow key={row.userId}>
                          <TableCell>
                            <div className="font-medium">{row.name}</div>
                            <div className="text-xs text-muted-foreground">{row.email}</div>
                          </TableCell>
                          <TableCell>
                            <Badge variant={row.confirmed ? 'secondary' : 'outline'}>
                              {row.confirmed ? 'Confirmed' : 'Not confirmed yet'}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1.5">
                              <Badge variant="outline">Essential: On</Badge>
                              <Badge variant={row.confirmed && row.preferences ? 'secondary' : 'outline'}>
                                Preferences: {row.confirmed ? (row.preferences ? 'On' : 'Off') : 'Default Off'}
                              </Badge>
                              <Badge variant={row.confirmed && row.analytics ? 'secondary' : 'outline'}>
                                Analytics: {row.confirmed ? (row.analytics ? 'On' : 'Off') : 'Default Off'}
                              </Badge>
                            </div>
                          </TableCell>
                          <TableCell>
                            {row.gpcHonored ? (
                              <Badge variant="secondary">Sec-GPC Honored</Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground">Standard</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {row.browserSummary || 'Browser not recorded'} · {row.updatedAt || 'Awaiting user response on Cookie banner'}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>

            <TabsContent value="sessions">
              <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
                <Table className="min-w-[700px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Cookie Name</TableHead>
                      <TableHead>Realm</TableHead>
                      <TableHead>Account</TableHead>
                      <TableHead>Browser &amp; IP</TableHead>
                      <TableHead>Expires</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredSessions.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                          No active first-party session cookies are currently open.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredSessions.map((sess) => (
                        <TableRow key={sess.id}>
                          <TableCell className="font-mono text-xs">{sess.cookieName}</TableCell>
                          <TableCell>
                            <Badge variant="outline">{sess.realm}</Badge>
                          </TableCell>
                          <TableCell className="text-xs">
                            <div className="font-medium">{sess.actorName}</div>
                            <div className="text-muted-foreground">{sess.actorEmail}</div>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {sess.browserSummary || 'Browser not recorded'} · {sess.ipMasked || 'IP not recorded'}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {new Date(sess.expiresAt).toLocaleString()}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>

            <TabsContent value="receipts">
              <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
                <Table className="min-w-[680px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Actor</TableHead>
                      <TableHead>Surface</TableHead>
                      <TableHead>Confirmed Choices</TableHead>
                      <TableHead>Recorded At</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredReceipts.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                          No cookie consent confirmation events received yet.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredReceipts.map((ev) => (
                        <TableRow key={ev.id}>
                          <TableCell className="text-xs">
                            <Badge variant="outline" className="mr-1.5">
                              {ev.actorType === 'user' ? 'User' : 'Visitor (Zero-PII)'}
                            </Badge>
                            {ev.actorLabel}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">{ev.surface}</TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1.5">
                              <Badge variant={ev.preferences ? 'secondary' : 'outline'}>
                                Preferences: {ev.preferences ? 'On' : 'Off'}
                              </Badge>
                              <Badge variant={ev.analytics ? 'secondary' : 'outline'}>
                                Analytics: {ev.analytics ? 'On' : 'Off'}
                              </Badge>
                              {ev.gpcHonored ? <Badge variant="secondary">Sec-GPC</Badge> : null}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {new Date(ev.recordedAt).toLocaleString()}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  )
}
