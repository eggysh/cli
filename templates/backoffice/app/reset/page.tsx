/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import type { Metadata } from 'next'
import { BackofficeForgotResetShell } from '@/components/backoffice-forgot-reset-shell'

export const metadata: Metadata = {
  title: 'Reset Password',
  robots: { index: false, follow: false },
}

export default async function BackofficeResetPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>
}) {
  const query = await searchParams
  return <BackofficeForgotResetShell mode="reset" token={query.token ?? ''} />
}
