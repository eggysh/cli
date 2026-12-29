/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { BackofficeConsoleShell } from '@/components/backoffice-console-shell'
import { BackofficeVpnRequiredCard } from '@/components/backoffice-vpn-required-card'
import {
  getBackofficeSnapshotAsync,
  getServerBackofficeViewer,
} from '@/lib/backoffice-session-server'
import { resolveRuntimeStageLabel } from '@/lib/site-config'
import { evaluateBackofficeVpnAccessAsync } from '@/lib/vpn-access'

export default async function BackofficeHomePage() {
  const hdrs = await headers()
  const vpn = await evaluateBackofficeVpnAccessAsync({ headers: hdrs })
  if (!vpn.allowed) {
    return <BackofficeVpnRequiredCard maskedClientIp={vpn.maskedClientIp} />
  }

  const viewer = await getServerBackofficeViewer()
  if (!viewer.authenticated || !viewer.authorized) {
    redirect('/login')
  }

  const stageLabel = resolveRuntimeStageLabel(hdrs.get('host'))
  const initialData = await getBackofficeSnapshotAsync()
  return (
    <BackofficeConsoleShell
      viewer={viewer}
      initialData={initialData}
      initialTab={viewer.user?.mustChangePassword ? 'security' : 'overview'}
      stageLabel={stageLabel}
    />
  )
}
