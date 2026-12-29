/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import Link from 'next/link'
import { Button } from '@workspace/ui/components/button'
import { BackofficeStandaloneHeader } from '@/components/backoffice-standalone-header'
import { SiteLegalFooter } from '@/components/site-legal-footer'
import { SITE_NAME } from '@/lib/site-config'

export default function BackofficePrivacyPage() {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <BackofficeStandaloneHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-6 py-12">
        <h1 className="text-3xl font-bold">{SITE_NAME} Privacy Policy</h1>
        <p className="text-sm text-muted-foreground">
          All administrative actions are logged for security compliance and protected under zero-trust VPN access controls.
        </p>
        <p className="text-sm text-muted-foreground">
          When optional Tailscale Control-Plane verification (read-only devices:core:read) is enabled, Backoffice verifies active connected device OS families and public endpoints; for CGNAT and IPv6 DNS64/NAT64 carrier networks, only anonymized /24 IPv4 and /48 IPv6 routing prefixes are queried for BGP ASN and ISO country continuity without transmitting full client host IPs or /64//128 IPv6 interface identifiers over DNS.
        </p>
        <Link href="/login">
          <Button variant="outline" size="sm">
            Back to Sign In
          </Button>
        </Link>
      </main>
      <SiteLegalFooter variant="standalone" />
    </div>
  )
}
