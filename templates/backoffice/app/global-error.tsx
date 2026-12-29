/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import { Button } from '@workspace/ui/components/button'
import { SiteLegalFooter } from '@/components/site-legal-footer'

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en" className="__EGGY_BO_HTML_CLASS__">
      <body className="flex min-h-svh flex-col bg-background text-foreground has-data-[variant=inset]:bg-sidebar">
        <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
          <h2 className="text-xl font-semibold">Unexpected Backoffice Error</h2>
          <Button size="sm" onClick={() => reset()}>
            Reload
          </Button>
        </main>
        <SiteLegalFooter variant="standalone" />
      </body>
    </html>
  )
}
