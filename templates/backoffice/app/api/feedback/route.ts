/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { assertSameOriginMutation, readBoundedRequestText } from '@/lib/backoffice-session-server'
import {
  evaluateBackofficeVpnAccessAsync,
  extractTrustedBackofficeClientIp,
} from '@/lib/vpn-access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_FEEDBACK_BYTES = 16_384
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000
const RATE_LIMIT_MAX_REQUESTS = 8
const VALID_CATEGORIES = new Set(['idea', 'question', 'bug', 'praise'])
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/
const rateLimitBuckets = new Map<string, number[]>()

function checkFeedbackRateLimit(key: string, nowMs = Date.now()): boolean {
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS
  if (rateLimitBuckets.size > 2000) {
    for (const [entryKey, timestamps] of rateLimitBuckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff)
      if (fresh.length === 0) rateLimitBuckets.delete(entryKey)
      else rateLimitBuckets.set(entryKey, fresh)
    }
  }
  const existing = (rateLimitBuckets.get(key) ?? []).filter((ts) => ts > cutoff)
  if (existing.length >= RATE_LIMIT_MAX_REQUESTS) {
    rateLimitBuckets.set(key, existing)
    return false
  }
  existing.push(nowMs)
  rateLimitBuckets.set(key, existing)
  return true
}

export async function POST(request: Request) {
  const csrfErr = assertSameOriginMutation(request)
  if (csrfErr) return csrfErr

  const vpn = await evaluateBackofficeVpnAccessAsync({ url: request.url, headers: request.headers })
  if (!vpn.allowed) {
    return NextResponse.json(
      { ok: false, error: 'vpn_required' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const clientIp = extractTrustedBackofficeClientIp(request.headers) || 'local'
  if (!checkFeedbackRateLimit(clientIp)) {
    return NextResponse.json(
      { ok: false, error: 'Too many feedback submissions. Please try again shortly.' },
      { status: 429, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const rawBody = await readBoundedRequestText(request, MAX_FEEDBACK_BYTES)
  if (rawBody === null) {
    return NextResponse.json(
      { ok: false, error: 'Feedback payload exceeds 16 KB limit.' },
      { status: 413, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  let body: Record<string, unknown>
  try {
    const parsed: unknown = rawBody ? JSON.parse(rawBody) : {}
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Invalid JSON object')
    }
    body = parsed as Record<string, unknown>
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON payload.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const category =
    typeof body.category === 'string' && VALID_CATEGORIES.has(body.category)
      ? body.category
      : 'idea'
  const message = typeof body.message === 'string' ? body.message.trim() : ''
  if (message.length < 3 || message.length > 2000) {
    return NextResponse.json(
      { ok: false, error: 'Message must be between 3 and 2000 characters.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const email = typeof body.email === 'string' ? body.email.trim() : ''
  if (email && (email.length > 254 || !EMAIL_RE.test(email))) {
    return NextResponse.json(
      { ok: false, error: 'Please provide a valid follow-up email address.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const surface =
    typeof body.surface === 'string' && /^[a-z0-9_-]{1,32}$/i.test(body.surface.trim())
      ? body.surface.trim().toLowerCase()
      : 'backoffice-footer'

  return NextResponse.json(
    {
      ok: true,
      id: `fb_${randomUUID().slice(0, 8)}`,
      category,
      surface,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  )
}
