/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import type { Metadata } from 'next'
import { BackofficeForgotResetShell } from '@/components/backoffice-forgot-reset-shell'

export const metadata: Metadata = {
  title: 'Forgot Password',
  robots: { index: false, follow: false },
}

export default function BackofficeForgotPage() {
  return <BackofficeForgotResetShell mode="forgot" />
}
