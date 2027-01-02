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
import { SelectBox } from '@workspace/ui/components/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@workspace/ui/components/sheet'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@workspace/ui/components/table'
import type { BackofficeUserRow, PaymentStatus, PlanTier, StaffRole } from '@/lib/backoffice-types'

const PAGE_SIZE = 25

export function UsersTab({
  users,
  onUpdateUser,
}: {
  users: BackofficeUserRow[]
  onUpdateUser: (id: string, patch: Partial<BackofficeUserRow>) => void
}) {
  const [query, setQuery] = React.useState('')
  const deferredQuery = React.useDeferredValue(query)
  const [planFilter, setPlanFilter] = React.useState('all')
  const [paymentFilter, setPaymentFilter] = React.useState('all')
  const [roleFilter, setRoleFilter] = React.useState('all')
  const [page, setPage] = React.useState(1)
  const [selectedUserId, setSelectedUserId] = React.useState<string | null>(null)

  const filtered = React.useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    return users.filter((u) => {
      if (planFilter === 'free' && u.isPaidPlan) return false
      if (planFilter === 'paid' && !u.isPaidPlan) return false
      if (paymentFilter !== 'all' && u.paymentStatus !== paymentFilter) return false
      if (roleFilter !== 'all' && u.role !== roleFilter) return false
      if (!q) return true
      return [u.name, u.username, u.email, u.phoneNumber ?? '', u.githubLogin ?? '']
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [users, deferredQuery, planFilter, paymentFilter, roleFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const visible = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
  const selectedUser = users.find((u) => u.id === selectedUserId) ?? null

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Users, Subscriptions &amp; Connected Repositories</CardTitle>
          <CardDescription>
            Inspect signed-up users, verified email and phone contacts, GitHub repositories, Free vs Paid tiers, payment status, remaining subscription days, and RBAC roles.
          </CardDescription>
          <CardAction>
            <Badge variant="outline">
              Showing {visible.length} of {filtered.length}
            </Badge>
          </CardAction>
        </CardHeader>

        <CardContent className="grid min-w-0 grid-cols-1 gap-4">
          <div className="grid min-w-0 grid-cols-1 gap-3 @2xl/main:grid-cols-4">
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="users-search" className="min-h-5">
                Search users, contacts &amp; repos
              </Label>
              <Input
                id="users-search"
                placeholder="Name, @username, email, phone, GitHub..."
                value={query}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                  setQuery(e.target.value)
                  setPage(1)
                }}
              />
            </div>
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="users-plan-filter" className="min-h-5">
                Plan status
              </Label>
              <SelectBox
                id="users-plan-filter"
                value={planFilter}
                onValueChange={(v: string) => {
                  setPlanFilter(v)
                  setPage(1)
                }}
                options={[
                  { value: 'all', label: 'All plans' },
                  { value: 'paid', label: 'Paid plans' },
                  { value: 'free', label: 'Free tier' },
                ]}
              />
            </div>
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="users-payment-filter" className="min-h-5">
                Payment status
              </Label>
              <SelectBox
                id="users-payment-filter"
                value={paymentFilter}
                onValueChange={(v: string) => {
                  setPaymentFilter(v)
                  setPage(1)
                }}
                options={[
                  { value: 'all', label: 'All payments' },
                  { value: 'active', label: 'Paid · Active' },
                  { value: 'trialing', label: 'Trialing' },
                  { value: 'past_due', label: 'Past Due' },
                  { value: 'free', label: 'Free Tier' },
                ]}
              />
            </div>
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="users-role-filter" className="min-h-5">
                Role
              </Label>
              <SelectBox
                id="users-role-filter"
                value={roleFilter}
                onValueChange={(v: string) => {
                  setRoleFilter(v)
                  setPage(1)
                }}
                options={[
                  { value: 'all', label: 'All roles' },
                  { value: 'superadmin', label: 'Superadmin' },
                  { value: 'admin', label: 'Admin' },
                  { value: 'support', label: 'Support' },
                  { value: 'user', label: 'User' },
                ]}
              />
            </div>
          </div>

          <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
            <Table className="min-w-[820px]">
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead>
                  <TableHead>Contacts (Email &amp; Phone)</TableHead>
                  <TableHead>GitHub &amp; Connected Repos</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead>Payment Status</TableHead>
                  <TableHead>Remaining Subscription</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-10 text-center text-sm text-muted-foreground">
                      {users.length === 0
                        ? 'No signed-up users exist yet — accounts registered in your web app will appear here automatically.'
                        : 'No signed-up users match the current search or filter.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  visible.map((u) => {
                    const initials = (u.name || u.username || 'EU').slice(0, 2).toUpperCase()
                    return (
                      <TableRow key={u.id}>
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-xs font-medium text-muted-foreground">
                              {u.avatarUrl ? (
                                <img
                                  src={u.avatarUrl}
                                  alt={u.name}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                initials
                              )}
                            </span>
                            <div className="grid min-w-0 gap-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-foreground">{u.name}</span>
                                <Badge variant={u.role === 'user' ? 'outline' : 'secondary'}>
                                  {u.role.charAt(0).toUpperCase() + u.role.slice(1)}
                                </Badge>
                              </div>
                              <span className="text-xs text-muted-foreground">@{u.username}</span>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="grid min-w-0 gap-1 text-xs">
                            <span>{u.email}</span>
                            <div className="flex flex-wrap items-center gap-1 text-muted-foreground">
                              <span>{u.phoneNumber || 'No phone linked'}</span>
                              {u.phoneVerifiedChannels.map((ch) => (
                                <Badge key={ch} variant="secondary">
                                  {ch === 'whatsapp' ? 'WA' : ch === 'telegram' ? 'TG' : 'SMS'}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="grid min-w-0 gap-1 text-xs">
                            <span>{u.githubLogin ? `@${u.githubLogin}` : 'Not linked'}</span>
                            <Badge variant="outline" className="w-fit">
                              {u.connectedReposCount} repos
                            </Badge>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={u.isPaidPlan ? 'secondary' : 'outline'}>
                            {u.isPaidPlan
                              ? `Paid · ${u.plan.charAt(0).toUpperCase() + u.plan.slice(1)}`
                              : 'Free'}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">
                            {u.paymentStatus === 'active'
                              ? 'Paid · Active'
                              : u.paymentStatus === 'free'
                                ? 'Free Tier'
                                : u.paymentStatus}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">
                          {u.subscriptionRemainingDays !== null
                            ? `${u.subscriptionRemainingDays} days left`
                            : 'Free tier'}
                        </TableCell>
                        <TableCell>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setSelectedUserId(u.id)}
                          >
                            View Details
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {totalPages > 1 ? (
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                Page {safePage} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Sheet
        open={Boolean(selectedUser)}
        onOpenChange={(open: boolean) => {
          if (!open) setSelectedUserId(null)
        }}
      >
        <SheetContent side="right" className="data-[side=right]:sm:max-w-xl">
          {selectedUser ? (
            <div className="grid min-w-0 grid-cols-1 gap-5">
              <SheetHeader>
                <SheetTitle>{selectedUser.name}</SheetTitle>
                <SheetDescription>
                  @{selectedUser.username} · {selectedUser.email}
                </SheetDescription>
              </SheetHeader>

              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid min-w-0 content-start gap-1.5">
                  <Label htmlFor="detail-plan" className="min-h-5">
                    Subscription Plan
                  </Label>
                  <SelectBox
                    id="detail-plan"
                    value={selectedUser.plan}
                    onValueChange={(val: string) => {
                      const nextPlan = val as PlanTier
                      onUpdateUser(selectedUser.id, {
                        plan: nextPlan,
                        isPaidPlan: nextPlan !== 'free',
                        paymentStatus: nextPlan === 'free' ? 'free' : 'active',
                        subscriptionRemainingDays: nextPlan === 'free' ? null : 30,
                      })
                    }}
                    options={[
                      { value: 'free', label: 'Free' },
                      { value: 'pro', label: 'Pro (Paid)' },
                      { value: 'enterprise', label: 'Enterprise (Paid)' },
                    ]}
                  />
                </div>
                <div className="grid min-w-0 content-start gap-1.5">
                  <Label htmlFor="detail-payment" className="min-h-5">
                    Payment Status
                  </Label>
                  <SelectBox
                    id="detail-payment"
                    value={selectedUser.paymentStatus}
                    onValueChange={(val: string) =>
                      onUpdateUser(selectedUser.id, { paymentStatus: val as PaymentStatus })
                    }
                    options={[
                      { value: 'free', label: 'Free Tier' },
                      { value: 'active', label: 'Paid · Active' },
                      { value: 'trialing', label: 'Trialing' },
                      { value: 'past_due', label: 'Past Due' },
                      { value: 'canceled', label: 'Canceled' },
                    ]}
                  />
                </div>
              </div>

              <div className="grid min-w-0 content-start gap-1.5">
                <Label htmlFor="detail-role" className="min-h-5">
                  Staff RBAC Role
                </Label>
                <SelectBox
                  id="detail-role"
                  value={selectedUser.role}
                  onValueChange={(val: string) => onUpdateUser(selectedUser.id, { role: val as StaffRole })}
                  options={[
                    { value: 'user', label: 'User' },
                    { value: 'support', label: 'Support' },
                    { value: 'admin', label: 'Admin' },
                    { value: 'superadmin', label: 'Superadmin' },
                  ]}
                />
              </div>

              <div className="grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-border p-3 text-xs">
                <p className="font-medium text-foreground">Cookie Consent</p>
                {selectedUser.cookieConsent?.confirmed ? (
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="secondary">Confirmed</Badge>
                    <Badge variant="outline">
                      Preferences: {selectedUser.cookieConsent.preferences ? 'On' : 'Off'}
                    </Badge>
                    <Badge variant="outline">
                      Analytics: {selectedUser.cookieConsent.analytics ? 'On' : 'Off'}
                    </Badge>
                    {selectedUser.cookieConsent.gpcHonored ? (
                      <Badge variant="secondary">Sec-GPC Honored</Badge>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-muted-foreground">
                    Not confirmed yet — awaiting user response on Cookie banner.
                  </p>
                )}
              </div>

              <div className="grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-border p-3 text-xs">
                <p className="font-medium text-foreground">
                  Connected Repositories ({selectedUser.connectedReposCount})
                </p>
                {selectedUser.connectedRepositories.length === 0 ? (
                  <p className="text-muted-foreground">No connected repositories linked yet.</p>
                ) : (
                  selectedUser.connectedRepositories.map((repo) => (
                    <div key={repo.fullName} className="flex items-center justify-between gap-2">
                      <span className="font-mono">{repo.fullName}</span>
                      <Badge variant="outline">{repo.visibility}</Badge>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  )
}
