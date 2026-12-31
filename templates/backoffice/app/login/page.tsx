/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import type { Metadata } from 'next'
import { BackofficeLoginShell } from '@/components/backoffice-login-shell'
import { sanitizeRelativeCallbackPath } from '@/lib/site-config'

export const metadata: Metadata = {
  title: 'Sign In',
  robots: { index: false, follow: false },
}

export default async function BackofficeLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string }>
}) {
  const query = await searchParams
  const nextPath = sanitizeRelativeCallbackPath(query.next)
  return (
    <BackofficeLoginShell
      nextPath={nextPath}
      passwordResetSuccess={query.reset === '1'}
    />
  )
}
