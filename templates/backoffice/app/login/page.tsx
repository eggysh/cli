/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import type { Metadata } from 'next'
import { BackofficeLoginShell } from '@/components/backoffice-login-shell'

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
  const nextPath =
    typeof query.next === 'string' && query.next.startsWith('/') && !query.next.startsWith('//')
      ? query.next
      : '/'
  return (
    <BackofficeLoginShell
      nextPath={nextPath}
      passwordResetSuccess={query.reset === '1'}
    />
  )
}
