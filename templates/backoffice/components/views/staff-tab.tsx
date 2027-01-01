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
import { SelectBox } from '@workspace/ui/components/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@workspace/ui/components/table'
import type { BackofficeStaffRow, StaffRole } from '@/lib/backoffice-types'

export function StaffTab({
  staff,
  currentUserId,
  onStaffChanged,
}: {
  staff: BackofficeStaffRow[]
  currentUserId?: string
  onStaffChanged: (nextStaff: BackofficeStaffRow[]) => void
}) {
  const [name, setName] = React.useState('')
  const [email, setEmail] = React.useState('')
  const [role, setRole] = React.useState<StaffRole>('support')
  const [busyKey, setBusyKey] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [inviteSecret, setInviteSecret] = React.useState<{
    email: string
    tempPassword: string
    setupLoginUrl: string
    emailSent: boolean
  } | null>(null)

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault()
    if (busyKey || !name.trim() || !email.trim()) return
    setBusyKey('invite')
    setError(null)
    try {
      const res = await fetch('/api/backoffice/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'invite',
          name: name.trim(),
          email: email.trim().toLowerCase(),
          role,
        }),
      })
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        staff?: BackofficeStaffRow[]
        tempPassword?: string
        setupLoginUrl?: string
        emailSent?: boolean
      }
      if (!res.ok || !payload.ok) {
        setError(payload.error || 'Failed to invite staff member.')
        return
      }
      if (Array.isArray(payload.staff)) {
        onStaffChanged(payload.staff)
      }
      if (payload.tempPassword && payload.setupLoginUrl) {
        setInviteSecret({
          email: email.trim().toLowerCase(),
          tempPassword: payload.tempPassword,
          setupLoginUrl: payload.setupLoginUrl,
          emailSent: Boolean(payload.emailSent),
        })
      }
      setName('')
      setEmail('')
    } finally {
      setBusyKey(null)
    }
  }

  async function runRowAction(
    key: string,
    body: Record<string, unknown>
  ): Promise<void> {
    if (busyKey) return
    setBusyKey(key)
    setError(null)
    try {
      const res = await fetch('/api/backoffice/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        staff?: BackofficeStaffRow[]
      }
      if (!res.ok || !payload.ok) {
        setError(payload.error || 'Staff action failed.')
        return
      }
      if (Array.isArray(payload.staff)) {
        onStaffChanged(payload.staff)
      }
    } finally {
      setBusyKey(null)
    }
  }

  const anyBusy = busyKey !== null

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Staff action failed</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {inviteSecret ? (
        <Alert>
          <AlertTitle>One-Time Backoffice Invite Ready ({inviteSecret.email})</AlertTitle>
          <AlertDescription className="grid gap-2 text-xs">
            <p>
              {inviteSecret.emailSent
                ? 'Invite email sent via Resend with Gmail Important headers.'
                : 'Share the 1-click setup link or temporary password securely with this staff member.'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void navigator.clipboard?.writeText(inviteSecret.tempPassword)}
              >
                Copy Temporary Password
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void navigator.clipboard?.writeText(inviteSecret.setupLoginUrl)}
              >
                Copy 1-Click Setup Link
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setInviteSecret(null)}
              >
                Dismiss
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Invite Backoffice Staff Member</CardTitle>
          <CardDescription>
            Provision isolated Backoffice staff accounts by role (Support, Admin, or Superadmin) with a 24-character CSPRNG initial password.
          </CardDescription>
          <CardAction>
            <Badge variant="outline">{staff.length} Staff</Badge>
          </CardAction>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e: React.FormEvent<HTMLFormElement>) => void handleInvite(e)} className="grid min-w-0 grid-cols-1 gap-3 @xl/main:grid-cols-4">
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="staff-invite-name" className="min-h-5">Full Name</Label>
              <Input id="staff-invite-name" required disabled={anyBusy} value={name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)} placeholder="Staff name" />
            </div>
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="staff-invite-email" className="min-h-5">Email</Label>
              <Input id="staff-invite-email" type="email" required disabled={anyBusy} value={email} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)} placeholder="staff@acme.example" />
            </div>
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="staff-invite-role" className="min-h-5">Role</Label>
              <SelectBox
                id="staff-invite-role"
                value={role}
                disabled={anyBusy}
                onValueChange={(v: string) => setRole(v as StaffRole)}
                options={[
                  { value: 'support', label: 'Support' },
                  { value: 'admin', label: 'Admin' },
                  { value: 'superadmin', label: 'Superadmin' },
                ]}
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={anyBusy} className="w-full">
                {busyKey === 'invite' ? 'Inviting...' : 'Invite Staff Member'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Backoffice Staff Roster</CardTitle>
          <CardDescription>Isolated operations accounts with 2FA, Passkey, and session controls.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border">
            <Table className="min-w-[740px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Staff Member</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Security Posture</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {staff.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                      No Backoffice staff accounts found yet — run pnpm backoffice:bootstrap-owner or invite a staff member above.
                    </TableCell>
                  </TableRow>
                ) : (
                  staff.map((m) => {
                    const isSelf = m.id === currentUserId
                    return (
                      <TableRow key={m.id}>
                        <TableCell>
                          <div className="font-medium">{m.name}</div>
                          <div className="text-xs text-muted-foreground">@{m.username} · {m.email}</div>
                        </TableCell>
                        <TableCell>
                          <SelectBox
                            id={`staff-role-${m.id}`}
                            value={m.role}
                            disabled={anyBusy || isSelf}
                            onValueChange={(nextRole: string) =>
                              void runRowAction(`role:${m.id}`, {
                                action: 'update-role',
                                staffId: m.id,
                                role: nextRole,
                              })
                            }
                            options={[
                              { value: 'support', label: 'Support' },
                              { value: 'admin', label: 'Admin' },
                              { value: 'superadmin', label: 'Superadmin' },
                            ]}
                          />
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1.5">
                            <Badge variant={m.totpEnabled ? 'secondary' : 'outline'}>
                              {m.totpEnabled ? '2FA Active' : '2FA Off'}
                            </Badge>
                            <Badge variant="outline">{m.passkeysCount} Passkeys</Badge>
                            {m.mustChangePassword ? (
                              <Badge variant="outline">Temp Password</Badge>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={anyBusy}
                              onClick={() =>
                                void runRowAction(`revoke:${m.id}`, {
                                  action: 'revoke-sessions',
                                  staffId: m.id,
                                })
                              }
                            >
                              Revoke Sessions
                            </Button>
                            {!isSelf ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={anyBusy}
                                onClick={() =>
                                  void runRowAction(`remove:${m.id}`, {
                                    action: 'remove',
                                    staffId: m.id,
                                  })
                                }
                              >
                                Remove
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
