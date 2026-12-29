/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import Link from 'next/link'
import { Button } from '@workspace/ui/components/button'
import { BackofficeStandaloneHeader } from '@/components/backoffice-standalone-header'
import { SiteLegalFooter } from '@/components/site-legal-footer'

export default function NotFound() {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <BackofficeStandaloneHeader />
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-2xl font-bold">Backoffice route not found</h1>
        <p className="text-sm text-muted-foreground">
          The requested operations view does not exist.
        </p>
        <Link href="/">
          <Button size="sm">Return to Backoffice</Button>
        </Link>
      </main>
      <SiteLegalFooter variant="standalone" />
    </div>
  )
}
