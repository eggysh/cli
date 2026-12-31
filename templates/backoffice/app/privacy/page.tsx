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
          Administrative sign-ins, session revocations, role updates, and operational mutations are recorded in append-only security audit logs (actor identifier, timestamp, action type, and masked network metadata) and protected under zero-trust VPN access controls.
        </p>
        <p className="text-sm text-muted-foreground">
          When optional Tailscale Control-Plane verification (read-only devices:core:read) is enabled, Backoffice verifies active authorized device OS families and public endpoints; when opt-in CGNAT/NAT64 carrier verification is enabled, only anonymized /24 IPv4 and /48 IPv6 routing prefixes are queried for BGP ASN continuity without transmitting full client host IPs or /64 and /128 IPv6 interface identifiers over DNS.
        </p>
        <p className="text-sm text-muted-foreground">
          Staff authentication uses strictly necessary HTTP-only session cookies, TOTP/WebAuthn Passkeys, and — only when explicitly configured by the operator — third-party outbound verification gateways (transactional email, Meta WhatsApp Cloud API, Telegram Bot/Gateway API, or SMS providers) solely to deliver one-time security codes and account recovery alerts.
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
