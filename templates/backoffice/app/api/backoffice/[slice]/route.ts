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
  readBoundedRequestText,
  removeStaffMember,
  revokeStaffMemberSessions,
  sendBackofficeResendEmail,
  type StaffActorAuthGuard,
  updateStaffMemberRole,
} from '@/lib/backoffice-session-server'
import type { StaffRole } from '@/lib/backoffice-types'
import { evaluateBackofficeVpnAccessAsync } from '@/lib/vpn-access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_MUTATION_BYTES = 65_536

function jsonNoStore(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function GET(
  request: Request,
  context: { params: Promise<{ slice: string }> }
) {
  const vpn = await evaluateBackofficeVpnAccessAsync({ url: request.url, headers: request.headers })
  if (!vpn.allowed) {
    return jsonNoStore({ ok: false, error: 'vpn_required' }, 403)
  }
  const viewer = await getServerBackofficeViewer()
  if (!viewer.authenticated || !viewer.authorized) {
    return jsonNoStore({ ok: false, error: 'forbidden' }, 403)
  }
  const { slice } = await context.params
  const snap = await getBackofficeSnapshotAsync()
  if (slice === 'users') return jsonNoStore({ ok: true, users: snap.users })
  if (slice === 'staff') return jsonNoStore({ ok: true, staff: snap.staff })
  if (slice === 'workspaces') return jsonNoStore({ ok: true, workspaces: snap.workspaces })
  if (slice === 'cookies') {
    return jsonNoStore({
      ok: true,
      cookies: snap.cookies,
      cookieSessions: snap.cookieSessions,
      cookieReceipts: snap.cookieReceipts,
    })
  }
  if (slice === 'emails') return jsonNoStore({ ok: true, emails: snap.emails })
  if (slice === 'alerts') {
    return jsonNoStore({
      ok: true,
      alerts: snap.alerts,
      watchdogServices: snap.watchdogServices,
    })
  }
  if (slice === 'tickets') return jsonNoStore({ ok: true, tickets: snap.tickets })
  if (slice === 'incidents') return jsonNoStore({ ok: true, incidents: snap.incidents })
  if (slice === 'audit') return jsonNoStore({ ok: true, audits: snap.audits })
  return jsonNoStore({ ok: true, overview: snap })
}

export async function POST(
  request: Request,
  context: { params: Promise<{ slice: string }> }
) {
  const csrfErr = assertSameOriginMutation(request)
  if (csrfErr) return csrfErr
  const vpn = await evaluateBackofficeVpnAccessAsync({ url: request.url, headers: request.headers })
  if (!vpn.allowed) {
    return jsonNoStore({ ok: false, error: 'vpn_required' }, 403)
  }
  const viewer = await getServerBackofficeViewer()
  if (!viewer.authenticated || !viewer.authorized || !viewer.user) {
    return jsonNoStore({ ok: false, error: 'forbidden' }, 403)
  }
  const { slice } = await context.params
  const rawBody = await readBoundedRequestText(request, MAX_MUTATION_BYTES)
  if (rawBody === null) {
    return jsonNoStore({ ok: false, error: 'Request payload exceeds 64 KB limit.' }, 413)
  }
  let body: Record<string, unknown>
  try {
    const parsed: unknown = rawBody ? JSON.parse(rawBody) : {}
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Invalid JSON object')
    }
    body = parsed as Record<string, unknown>
  } catch {
    return jsonNoStore({ ok: false, error: 'Invalid JSON payload.' }, 400)
  }

  try {
    if (slice === 'staff') {
      if (viewer.role !== 'superadmin' && viewer.role !== 'admin') {
        return jsonNoStore({ ok: false, error: 'Admin or superadmin role required.' }, 403)
      }
      const actorStaff = getStaffAccountRecord(viewer.user.id)
      const authSession = await getServerAuthorizingSessionMeta()
      if (!actorStaff || !authSession) {
        return jsonNoStore({ ok: false, error: 'Unauthorized.' }, 401)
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
          return jsonNoStore({ ok: false, error: 'Invalid staff role.' }, 400)
        }
        if (rawRole === 'superadmin' && actorRole !== 'superadmin') {
          return jsonNoStore({ ok: false, error: 'Only superadmin can invite superadmin accounts.' }, 403)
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
          return jsonNoStore(
            {
              ok: true,
              staff: listStaffRoster(),
              tempPassword: result.tempPassword,
              setupLoginUrl: result.setupLoginUrl,
              emailSent: result.emailSent,
            },
            201
          )
        } catch (invErr) {
          const msg = invErr instanceof Error ? invErr.message : 'Unable to invite staff member.'
          if (msg.includes('ERR_AUTH_STALE')) {
            return jsonNoStore({ ok: false, error: 'Unauthorized.' }, 401)
          }
          if (msg.includes('ERR_SUPERADMIN_REQUIRED')) {
            return jsonNoStore({ ok: false, error: 'Only superadmin can invite superadmin accounts.' }, 403)
          }
          throw invErr
        }
      }
      const staffId = String(body.staffId ?? '').trim()
      if (!staffId) {
        return jsonNoStore({ ok: false, error: 'staffId is required.' }, 400)
      }
      if (action === 'update-role') {
        const rawRole = String(body.role ?? '')
        if (!isValidStaffRole(rawRole)) {
          return jsonNoStore({ ok: false, error: 'Invalid staff role.' }, 400)
        }
        if (staffId === viewer.user.id) {
          return jsonNoStore({ ok: false, error: 'You cannot change your own Backoffice role.' }, 400)
        }
        try {
          await updateStaffMemberRole(staffId, rawRole, viewer.user.email, actorRole, actorGuard)
        } catch (roleErr) {
          const msg = roleErr instanceof Error ? roleErr.message : 'Unable to update staff role.'
          if (msg.includes('ERR_AUTH_STALE')) {
            return jsonNoStore({ ok: false, error: 'Unauthorized.' }, 401)
          }
          if (msg.includes('ERR_SUPERADMIN_REQUIRED')) {
            return jsonNoStore({ ok: false, error: 'Only superadmin can manage superadmin roles.' }, 403)
          }
          if (msg.includes('ERR_CANNOT_REMOVE_LAST_ADMIN')) {
            return jsonNoStore({ ok: false, error: 'At least one active admin or superadmin must remain.' }, 400)
          }
          throw roleErr
        }
        return jsonNoStore({ ok: true, staff: listStaffRoster() })
      }
      if (action === 'revoke-sessions') {
        try {
          await revokeStaffMemberSessions(staffId, viewer.user.email, actorRole, actorGuard)
        } catch (revErr) {
          const msg = revErr instanceof Error ? revErr.message : 'Unable to revoke staff sessions.'
          if (msg.includes('ERR_AUTH_STALE')) {
            return jsonNoStore({ ok: false, error: 'Unauthorized.' }, 401)
          }
          if (msg.includes('ERR_SUPERADMIN_REQUIRED')) {
            return jsonNoStore({ ok: false, error: 'Only superadmin can revoke superadmin sessions.' }, 403)
          }
          throw revErr
        }
        return jsonNoStore({ ok: true, staff: listStaffRoster() })
      }
      if (action === 'remove') {
        if (staffId === viewer.user.id) {
          return jsonNoStore({ ok: false, error: 'You cannot remove your own Backoffice account.' }, 400)
        }
        try {
          await removeStaffMember(staffId, viewer.user.email, actorRole, actorGuard)
        } catch (remErr) {
          const msg = remErr instanceof Error ? remErr.message : 'Unable to remove staff account.'
          if (msg.includes('ERR_AUTH_STALE')) {
            return jsonNoStore({ ok: false, error: 'Unauthorized.' }, 401)
          }
          if (msg.includes('ERR_SUPERADMIN_REQUIRED')) {
            return jsonNoStore({ ok: false, error: 'Only superadmin can remove a superadmin account.' }, 403)
          }
          if (msg.includes('ERR_CANNOT_REMOVE_LAST_ADMIN')) {
            return jsonNoStore({ ok: false, error: 'At least one active admin or superadmin must remain.' }, 400)
          }
          throw remErr
        }
        return jsonNoStore({ ok: true, staff: listStaffRoster() })
      }
      return jsonNoStore({ ok: false, error: 'Unknown staff action.' }, 400)
    }

    if (slice === 'emails') {
      if (viewer.role !== 'superadmin' && viewer.role !== 'admin') {
        return jsonNoStore(
          { ok: false, error: 'Admin or superadmin role required to send outbound emails.' },
          403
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
      return jsonNoStore({ ok: true, ...sent }, 201)
    }

    return jsonNoStore({ ok: false, error: 'Unsupported Backoffice mutation.' }, 404)
  } catch (err) {
    return jsonNoStore(
      { ok: false, error: err instanceof Error ? err.message : 'Backoffice mutation failed.' },
      400
    )
  }
}
