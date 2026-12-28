/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  DESKTOP_DAEMON_ACTIONS,
  DESKTOP_NOTIFICATION_KINDS,
  DESKTOP_TRAY_STATES,
  type DesktopDaemonActionKind,
  type DesktopTrayState,
  type EggyDesktopNotificationKind,
} from './enums/index.js'
import type {
  EggyNotificationItem,
  NotificationSeverity,
} from './notification-types.js'

export {
  DESKTOP_DAEMON_ACTIONS,
  DESKTOP_NOTIFICATION_KINDS,
  DESKTOP_TRAY_STATES,
  type DesktopDaemonActionKind,
  type DesktopTrayState,
  type EggyDesktopNotificationKind,
}

export const EGGY_DESKTOP_IPC_PROTOCOL_VERSION = '1.0' as const

export const TRUSTED_DESKTOP_WEBVIEW_ORIGINS = [
  'tauri://localhost',
  'https://tauri.localhost',
  'http://tauri.localhost',
] as const

export interface RegisteredDesktopWorkspace {
  path: string
  repository: string | null
  currentBranch: string
  devBranch: string
  workingTreeClean: boolean
  aheadOfDev: number
  behindDev: number
  stashCount?: number
  eggyAutoStashCount?: number
  conflictAutoStashCount?: number
  redundantStashCount?: number
  lastCheckedAt: string
}

export interface EggyDaemonHealthPayload {
  status: 'ok'
  protocolVersion: typeof EGGY_DESKTOP_IPC_PROTOCOL_VERSION
  pid: number
  port: number
  uptimeSeconds: number
  cloudAuthenticated: boolean
  cloudUsername: string | null
  cloudPlan: 'free' | 'pro' | 'enterprise' | null
  trayState: DesktopTrayState
  workspacesCount: number
}

export interface EggyDesktopNotificationEvent {
  id: string
  kind: EggyDesktopNotificationKind
  severity?: NotificationSeverity
  repository: string
  title: string
  body: string
  url: string | null
  readAt?: string | null
  cursor?: string
  createdAt: string
}

/**
 * Converts a unified cloud `EggyNotificationItem` (`GET /notifications?after=<cursor>` with
 * `Authorization: Bearer eggy_cli_...`) into an OS-native notification event for Eggy Desktop v0.2.0 (Tauri v2).
 */
export function toDesktopNotificationEvent(
  item: EggyNotificationItem,
  appOrigin = 'https://eggy.sh'
): EggyDesktopNotificationEvent {
  const kindMap: Record<string, EggyDesktopNotificationKind> = {
    'gitops.pr_ready_for_review': 'pr-ready-for-review',
    'gitops.pr_auto_merged': 'pr-auto-merged',
    'gitops.checks_failed': 'checks-failed',
    'gitops.review_changes_requested': 'review-changes-requested',
    'gitops.release_published': 'release-published',
  }
  const kind: EggyDesktopNotificationKind =
    kindMap[item.eventType] ??
    (item.category === 'security'
      ? 'security-alert'
      : item.category === 'devices'
        ? 'device-authorized'
        : item.category === 'integrations'
          ? 'integration-updated'
          : item.category === 'billing'
            ? 'billing-updated'
            : 'system-notice')

  const trimmedOrigin = appOrigin.trim()
  let originEnd = trimmedOrigin.length
  while (originEnd > 0 && trimmedOrigin.charCodeAt(originEnd - 1) === 47) originEnd -= 1
  const cleanOrigin = trimmedOrigin.slice(0, originEnd)
  let resolvedUrl: string | null = null
  if (typeof item.actionUrl === 'string') {
    const trimmedAction = item.actionUrl.trim()
    if (
      trimmedAction.startsWith('/') &&
      !trimmedAction.startsWith('//') &&
      !trimmedAction.startsWith('/\\') &&
      !/[\u0000-\u001F\u007F]/.test(trimmedAction)
    ) {
      try {
        const parsedOrigin = new URL(cleanOrigin)
        if (parsedOrigin.protocol === 'https:' || parsedOrigin.protocol === 'http:') {
          resolvedUrl = `${parsedOrigin.origin}${trimmedAction}`
        }
      } catch {
        resolvedUrl = null
      }
    } else if (trimmedAction && !/[\u0000-\u001F\u007F]/.test(trimmedAction)) {
      try {
        const parsedAction = new URL(trimmedAction)
        if (
          parsedAction.protocol === 'https:' &&
          !parsedAction.username &&
          !parsedAction.password
        ) {
          resolvedUrl = parsedAction.toString()
        }
      } catch {
        resolvedUrl = null
      }
    }
  }

  return {
    id: item.id,
    kind,
    severity: item.severity,
    repository: item.repository || 'account',
    title: item.title,
    body: item.body,
    url: resolvedUrl,
    readAt: item.readAt,
    cursor: item.cursor,
    createdAt: item.createdAt,
  }
}

export interface DesktopDaemonActionRequest {
  workspacePath: string
  action: DesktopDaemonActionKind
  taskType?: string
  taskTitle?: string
  scope?: string
  description?: string
  breaking?: boolean
  pushMode?: 'full' | 'draft-only' | 'ready-only' | 'async'
  hotfixSlug?: string
  rollbackTag?: string
  coolifyProvider?: string
  coolifyHost?: string
  coolifyUserDomain?: string
  coolifyAppDomain?: string
  vercelProjectName?: string
  vercelDbProvider?: 'supabase' | 'neon' | 'mongodb-atlas' | 'none'
  vercelUserDomain?: string
  vercelAppDomain?: string
  nestjsDevtools?: boolean
  nestjsObserve?: boolean
  nestjsMau?: boolean
  stashRef?: string
  includeManual?: boolean
  force?: boolean
}

export interface DesktopDaemonActionResponse {
  ok: boolean
  action: DesktopDaemonActionKind
  workspacePath: string
  summary: string
  data: unknown
}

export function isTrustedDesktopWebviewOrigin(origin: string | null | undefined): boolean {
  if (!origin) return true // Non-browser local CLI / Rust sidecar HTTP client has no Origin header
  const normalized = origin.trim().toLowerCase()
  return (TRUSTED_DESKTOP_WEBVIEW_ORIGINS as readonly string[]).includes(normalized)
}

export function isValidLoopbackHostHeader(
  hostHeader: string | null | undefined,
  expectedPort: number
): boolean {
  if (!hostHeader) return false
  const trimmed = hostHeader.trim().toLowerCase()
  return (
    trimmed === `127.0.0.1:${expectedPort}` ||
    trimmed === `localhost:${expectedPort}`
  )
}
