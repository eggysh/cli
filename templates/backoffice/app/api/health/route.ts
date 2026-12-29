/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { APP_VERSION, SITE_NAME } from '@/lib/site-config'

export const runtime = 'nodejs'

export function GET(request: Request) {
  const requestId = request.headers.get('x-request-id')?.trim() || randomUUID()
  return NextResponse.json(
    {
      ok: true,
      service: SITE_NAME,
      version: APP_VERSION,
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
        'X-Request-Id': requestId,
        'X-Robots-Tag': 'noindex, nofollow',
      },
    }
  )
}
