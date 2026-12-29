/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { NextResponse } from 'next/server'
import {
  assertSameOriginMutation,
  getBackofficeSnapshotAsync,
  getServerAuthorizingSessionMeta,
  getServerBackofficeViewer,
  getStaffAccountRecord,
  inviteStaffMember,
  isValidStaffRole,
  listStaffRoster,
  removeStaffMember,
  revokeStaffMemberSessions,
  sendBackofficeResendEmail,
  type StaffActorAuthGuard,
  updateStaffMemberRole,
} from '@/lib/backoffice-session-server'
import type { StaffRole } from '@/lib/backoffice-types'
import { evaluateBackofficeVpnAccessAsync } from '@/lib/vpn-access'

export const runtime = 'nodejs'

export async function GET(
  request: Request,
  context: { params: Promise<{ slice: string }> }
) {
  const vpn = await evaluateBackofficeVpnAccessAsync({ url: request.url, headers: request.headers })
  if (!vpn.allowed) {
    return NextResponse.json({ ok: false, error: 'vpn_required' }, { status: 403 })
  }
  const viewer = await getServerBackofficeViewer()
  if (!viewer.authenticated || !viewer.authorized) {
    return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 })
  }
  const { slice } = await context.params
  const snap = await getBackofficeSnapshotAsync()
  if (slice === 'users') return NextResponse.json({ ok: true, users: snap.users })
  if (slice === 'staff') return NextResponse.json({ ok: true, staff: snap.staff })
  if (slice === 'workspaces') return NextResponse.json({ ok: true, workspaces: snap.workspaces })
  if (slice === 'cookies') {
    return NextResponse.json({
      ok: true,
      cookies: snap.cookies,
      cookieSessions: snap.cookieSessions,
      cookieReceipts: snap.cookieReceipts,
    })
  }
  if (slice === 'emails') return NextResponse.json({ ok: true, emails: snap.emails })
  if (slice === 'alerts') {
    return NextResponse.json({
      ok: true,
      alerts: snap.alerts,
      watchdogServices: snap.watchdogServices,
    })
  }
  if (slice === 'tickets') return NextResponse.json({ ok: true, tickets: snap.tickets })
  if (slice === 'incidents') return NextResponse.json({ ok: true, incidents: snap.incidents })
  if (slice === 'audit') return NextResponse.json({ ok: true, audits: snap.audits })
  return NextResponse.json({ ok: true, overview: snap })
}

export async function POST(
  request: Request,
  context: { params: Promise<{ slice: string }> }
) {
  const csrfErr = assertSameOriginMutation(request)
  if (csrfErr) return csrfErr
  const vpn = await evaluateBackofficeVpnAccessAsync({ url: request.url, headers: request.headers })
  if (!vpn.allowed) {
    return NextResponse.json({ ok: false, error: 'vpn_required' }, { status: 403 })
  }
  const viewer = await getServerBackofficeViewer()
  if (!viewer.authenticated || !viewer.authorized || !viewer.user) {
    return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 })
  }
  const { slice } = await context.params
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>

  try {
    if (slice === 'staff') {
      if (viewer.role !== 'superadmin' && viewer.role !== 'admin') {
        return NextResponse.json({ ok: false, error: 'Admin or superadmin role required.' }, { status: 403 })
      }
      const actorStaff = getStaffAccountRecord(viewer.user.id)
      const authSession = await getServerAuthorizingSessionMeta()
      if (!actorStaff || !authSession) {
        return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
      }
      const superadminAllowlist = String(process.env.BACKOFFICE_SUPERADMIN_EMAILS ?? '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
      const actorGuard: StaffActorAuthGuard = {
        actorId: actorStaff.id,
        expectedPasswordHash: actorStaff.passwordHash,
        expectedStoredRole: actorStaff.role,
        allowlistedSuperadmin: superadminAllowlist.includes(actorStaff.email.toLowerCase()),
        authorizingSid: authSession.sid,
        authorizingIssuedAtMs: authSession.issuedAtMs,
      }
      const actorRole = viewer.role as StaffRole
      const action = String(body.action ?? 'invite')
      if (action === 'invite') {
        const rawRole = String(body.role ?? 'support')
        if (!isValidStaffRole(rawRole)) {
          return NextResponse.json({ ok: false, error: 'Invalid staff role.' }, { status: 400 })
        }
        if (rawRole === 'superadmin' && actorRole !== 'superadmin') {
          return NextResponse.json({ ok: false, error: 'Only superadmin can invite superadmin accounts.' }, { status: 403 })
        }
        try {
          const result = await inviteStaffMember(
            {
              name: String(body.name ?? ''),
              email: String(body.email ?? ''),
              role: rawRole,
            },
            viewer.user.email,
            actorRole,
            actorGuard
          )
          return NextResponse.json(
            {
              ok: true,
              staff: listStaffRoster(),
              tempPassword: result.tempPassword,
              setupLoginUrl: result.setupLoginUrl,
              emailSent: result.emailSent,
            },
            { status: 201 }
          )
        } catch (invErr) {
          const msg = invErr instanceof Error ? invErr.message : 'Unable to invite staff member.'
          if (msg.includes('ERR_AUTH_STALE')) {
            return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
          }
          if (msg.includes('ERR_SUPERADMIN_REQUIRED')) {
            return NextResponse.json({ ok: false, error: 'Only superadmin can invite superadmin accounts.' }, { status: 403 })
          }
          throw invErr
        }
      }
      const staffId = String(body.staffId ?? '').trim()
      if (!staffId) {
        return NextResponse.json({ ok: false, error: 'staffId is required.' }, { status: 400 })
      }
      if (action === 'update-role') {
        const rawRole = String(body.role ?? '')
        if (!isValidStaffRole(rawRole)) {
          return NextResponse.json({ ok: false, error: 'Invalid staff role.' }, { status: 400 })
        }
        if (staffId === viewer.user.id) {
          return NextResponse.json({ ok: false, error: 'You cannot change your own Backoffice role.' }, { status: 400 })
        }
        try {
          await updateStaffMemberRole(staffId, rawRole, viewer.user.email, actorRole, actorGuard)
        } catch (roleErr) {
          const msg = roleErr instanceof Error ? roleErr.message : 'Unable to update staff role.'
          if (msg.includes('ERR_AUTH_STALE')) {
            return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
          }
          if (msg.includes('ERR_SUPERADMIN_REQUIRED')) {
            return NextResponse.json({ ok: false, error: 'Only superadmin can manage superadmin roles.' }, { status: 403 })
          }
          if (msg.includes('ERR_CANNOT_REMOVE_LAST_ADMIN')) {
            return NextResponse.json({ ok: false, error: 'At least one active admin or superadmin must remain.' }, { status: 400 })
          }
          throw roleErr
        }
        return NextResponse.json({ ok: true, staff: listStaffRoster() })
      }
      if (action === 'revoke-sessions') {
        try {
          await revokeStaffMemberSessions(staffId, viewer.user.email, actorRole, actorGuard)
        } catch (revErr) {
          const msg = revErr instanceof Error ? revErr.message : 'Unable to revoke staff sessions.'
          if (msg.includes('ERR_AUTH_STALE')) {
            return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
          }
          if (msg.includes('ERR_SUPERADMIN_REQUIRED')) {
            return NextResponse.json({ ok: false, error: 'Only superadmin can revoke superadmin sessions.' }, { status: 403 })
          }
          throw revErr
        }
        return NextResponse.json({ ok: true, staff: listStaffRoster() })
      }
      if (action === 'remove') {
        if (staffId === viewer.user.id) {
          return NextResponse.json({ ok: false, error: 'You cannot remove your own Backoffice account.' }, { status: 400 })
        }
        try {
          await removeStaffMember(staffId, viewer.user.email, actorRole, actorGuard)
        } catch (remErr) {
          const msg = remErr instanceof Error ? remErr.message : 'Unable to remove staff account.'
          if (msg.includes('ERR_AUTH_STALE')) {
            return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 })
          }
          if (msg.includes('ERR_SUPERADMIN_REQUIRED')) {
            return NextResponse.json({ ok: false, error: 'Only superadmin can remove a superadmin account.' }, { status: 403 })
          }
          if (msg.includes('ERR_CANNOT_REMOVE_LAST_ADMIN')) {
            return NextResponse.json({ ok: false, error: 'At least one active admin or superadmin must remain.' }, { status: 400 })
          }
          throw remErr
        }
        return NextResponse.json({ ok: true, staff: listStaffRoster() })
      }
      return NextResponse.json({ ok: false, error: 'Unknown staff action.' }, { status: 400 })
    }

    if (slice === 'emails') {
      if (viewer.role !== 'superadmin' && viewer.role !== 'admin') {
        return NextResponse.json(
          { ok: false, error: 'Admin or superadmin role required to send outbound emails.' },
          { status: 403 }
        )
      }
      const sent = await sendBackofficeResendEmail(
        {
          to: String(body.to ?? ''),
          cc: typeof body.cc === 'string' ? body.cc : undefined,
          replyTo: typeof body.replyTo === 'string' ? body.replyTo : undefined,
          subject: String(body.subject ?? ''),
          body: String(body.body ?? ''),
          important: body.important === true,
          inReplyToMessageId:
            typeof body.inReplyToMessageId === 'string' ? body.inReplyToMessageId : null,
        },
        viewer.user.email
      )
      return NextResponse.json({ ok: true, ...sent }, { status: 201 })
    }

    return NextResponse.json({ ok: false, error: 'Unsupported Backoffice mutation.' }, { status: 404 })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Backoffice mutation failed.' },
      { status: 400 }
    )
  }
}
