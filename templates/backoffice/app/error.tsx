/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import { Button } from '@workspace/ui/components/button'
import { BackofficeStandaloneHeader } from '@/components/backoffice-standalone-header'
import { SiteLegalFooter } from '@/components/site-legal-footer'

export default function BackofficeError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <BackofficeStandaloneHeader />
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
        <h2 className="text-xl font-semibold">Backoffice view unavailable</h2>
        <Button size="sm" onClick={() => reset()}>
          Try Again
        </Button>
      </main>
      <SiteLegalFooter variant="standalone" />
    </div>
  )
}
