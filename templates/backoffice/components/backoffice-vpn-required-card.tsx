/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { ShieldCheck } from 'lucide-react'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { BackofficeStandaloneHeader } from '@/components/backoffice-standalone-header'
import { SiteLegalFooter } from '@/components/site-legal-footer'
import { consumeOwnerSetupFromWindow } from '@/lib/owner-onboarding-handoff'
import { SITE_NAME } from '@/lib/site-config'

export function BackofficeVpnRequiredCard({
  maskedClientIp,
}: {
  maskedClientIp?: string | null
}) {
  const router = useRouter()
  React.useEffect(() => {
    consumeOwnerSetupFromWindow()
  }, [])

  return (
    <div className="flex min-h-svh flex-col bg-background">
      <BackofficeStandaloneHeader />
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-12">
        <Card>
          <CardHeader>
            <Badge variant="destructive" className="w-fit">
              <ShieldCheck className="h-3.5 w-3.5" />
              HTTP 403 · VPN Gate
            </Badge>
            <CardTitle>Private VPN Access Only</CardTitle>
            <CardDescription>
              {SITE_NAME} blocks public internet traffic. Connect your private VPN client first, then reload this page.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid min-w-0 grid-cols-1 gap-3 text-xs text-muted-foreground">
            {maskedClientIp ? (
              <p>
                Observed client IP: <span className="font-mono text-foreground">{maskedClientIp}</span>
              </p>
            ) : null}
            <div className="grid min-w-0 grid-cols-1 gap-1.5 rounded-xl border border-border bg-muted/30 p-3">
              <p className="font-medium text-foreground">Option 1 · Tailscale ($0 Serverless — Zero Exit Node Required)</p>
              <p>1. Open the Tailscale app on this device and click Connect (or run tailscale up in terminal).</p>
              <p>2. Each device OS (macOS, iOS, Windows, Linux, Android) is verified independently with CGNAT/NAT64 support; click Retry Connection once connected.</p>
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-1.5 rounded-xl border border-border bg-muted/30 p-3">
              <p className="font-medium text-foreground">Option 2 · WireGuard / Corporate VPN</p>
              <p>1. Open the WireGuard app, select your team tunnel (.conf), and click Activate.</p>
              <p>2. Ensure your VPN egress IP is listed in BACKOFFICE_VPN_ALLOWED_IPS or BACKOFFICE_VPN_ALLOWED_CIDRS.</p>
            </div>
          </CardContent>
          <CardFooter className="flex justify-end border-t border-border pt-4">
            <Button
              type="button"
              size="sm"
              onClick={() => {
                router.replace('/login')
                router.refresh()
              }}
            >
              Retry Connection
            </Button>
          </CardFooter>
        </Card>
      </main>
      <SiteLegalFooter variant="standalone" />
    </div>
  )
}
