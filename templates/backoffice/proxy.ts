/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { NextResponse, type NextRequest } from 'next/server'
import { evaluateBackofficeVpnAccessAsync } from '@/lib/vpn-access'

const VPN_EXEMPT_PREFIXES = [
  '/_next/',
  '/api/health',
  '/health',
  '/vpn-required',
  '/terms',
  '/privacy',
  '/robots.txt',
  '/sitemap.xml',
  '/manifest.webmanifest',
  '/favicon.ico',
] as const

export function isVpnExemptPath(pathname: string): boolean {
  return VPN_EXEMPT_PREFIXES.some((prefix) =>
    prefix.endsWith('/')
      ? pathname.startsWith(prefix)
      : pathname === prefix || pathname.startsWith(`${prefix}/`)
  )
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl
  if (isVpnExemptPath(pathname)) {
    return NextResponse.next()
  }

  const verdict = await evaluateBackofficeVpnAccessAsync({
    url: request.url,
    headers: request.headers,
  })
  if (verdict.allowed) {
    return NextResponse.next()
  }

  if (pathname.startsWith('/api/')) {
    return NextResponse.json(
      {
        ok: false,
        error: 'vpn_required',
        message: 'Backoffice access requires an authorized private VPN connection.',
      },
      {
        status: 403,
        headers: {
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex, nofollow, noarchive',
        },
      }
    )
  }

  const rewriteUrl = request.nextUrl.clone()
  rewriteUrl.pathname = '/vpn-required'
  return NextResponse.rewrite(rewriteUrl, {
    status: 403,
    headers: {
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
    },
  })
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
