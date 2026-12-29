/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { headers } from 'next/headers'
import type { Metadata } from 'next'
import { BackofficeVpnRequiredCard } from '@/components/backoffice-vpn-required-card'
import { extractTrustedBackofficeClientIp, maskBackofficeClientIp } from '@/lib/vpn-access'

export const metadata: Metadata = {
  title: 'Private VPN Access Only',
  robots: { index: false, follow: false },
}

export default async function VpnRequiredPage() {
  const hdrs = await headers()
  const maskedIp = maskBackofficeClientIp(extractTrustedBackofficeClientIp(hdrs))
  return <BackofficeVpnRequiredCard maskedClientIp={maskedIp} />
}
