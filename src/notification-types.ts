/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Browser-safe types & constants for Eggy Unified Notifications
 * (Web Dashboard Right Sidebar, W3C Web Push, Ably/Pusher Realtime, & Eggy Desktop v0.2.0).
 *
 * Keep free of `node:*` imports so both Next.js client components and server packages share one contract.
 */

import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_REALTIME_PROVIDERS,
  NOTIFICATION_SEVERITIES,
  type NotificationCategory,
  type NotificationRealtimeProvider,
  type NotificationSeverity,
} from './enums/index.js'

export {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_REALTIME_PROVIDERS,
  NOTIFICATION_SEVERITIES,
  type NotificationCategory,
  type NotificationRealtimeProvider,
  type NotificationSeverity,
}

export interface EggyNotificationItem {
  id: string
  userId: string
  category: NotificationCategory
  severity: NotificationSeverity
  eventType: string
  title: string
  body: string
  actionUrl: string | null
  actionLabel: string | null
  repository: string | null
  metadata: Record<string, string | number | boolean | null>
  readAt: string | null
  archivedAt: string | null
  createdAt: string
  cursor: string
}

export const EMAIL_SUBSCRIPTION_TOPICS = ['releases', 'status'] as const
export type EmailSubscriptionTopic = (typeof EMAIL_SUBSCRIPTION_TOPICS)[number]

export const OPTIONAL_EMAIL_PREFERENCE_KEYS = [
  'loginAlertsEnabled',
  'workspaceActivityEnabled',
  'supportUpdatesEnabled',
  'releaseUpdatesEnabled',
  'statusAlertsEnabled',
] as const
export type OptionalEmailPreferenceKey = (typeof OPTIONAL_EMAIL_PREFERENCE_KEYS)[number]

export interface UserEmailNotificationPreferences {
  /** Critical 1:1 security, password reset, MFA, & billing receipts (locked ON for account safety & compliance) */
  securityAndBillingLocked: true
  /** Email alert when a new device or browser signs in (default: true, user-toggleable) */
  loginAlertsEnabled: boolean
  /** Workspace invitations, team role changes, and important project updates (default: true, user-toggleable) */
  workspaceActivityEnabled: boolean
  /** Support ticket confirmations and status updates on tickets you submit (default: true, user-toggleable) */
  supportUpdatesEnabled: boolean
  /** New version release notes & major product updates broadcast (default: false — explicit GDPR/CASL opt-in) */
  releaseUpdatesEnabled: boolean
  /** System outage & maintenance status alerts (default: false — explicit opt-in) */
  statusAlertsEnabled: boolean
}

export const DEFAULT_USER_EMAIL_NOTIFICATION_PREFERENCES: UserEmailNotificationPreferences = {
  securityAndBillingLocked: true,
  loginAlertsEnabled: true,
  workspaceActivityEnabled: true,
  supportUpdatesEnabled: true,
  releaseUpdatesEnabled: false,
  statusAlertsEnabled: false,
}

export interface UserNotificationPreferences {
  inAppEnabled: boolean
  webPushEnabled: boolean
  desktopToastEnabled: boolean
  soundEnabled: boolean
  mutedCategories: NotificationCategory[]
  emailPreferences?: UserEmailNotificationPreferences
}

export interface NotificationRealtimeConnectionInfo {
  activeProvider: NotificationRealtimeProvider
  ablyConfigured: boolean
  pusherConfigured: boolean
  pusherKey: string | null
  pusherCluster: string | null
  channelName: string
  webPushConfigured: boolean
  vapidPublicKey: string | null
  pushSubscribed: boolean
}

export interface NotificationsListResponse {
  notifications: EggyNotificationItem[]
  unreadCount: number
  unreadByCategory: Record<NotificationCategory, number>
  latestCursor: string | null
  preferences: UserNotificationPreferences
  realtime: NotificationRealtimeConnectionInfo
}

export interface RealtimeAuthTokenResponse {
  ok: true
  provider: 'ably' | 'pusher' | 'none'
  channelName: string
  /** Short-lived subscribe-only Ably HS256 JWT usable directly with Ably SSE EventSource */
  ablyJwt?: string
  /** Official Ably HMAC-SHA256 TokenRequest for Ably SDK & Eggy Desktop v0.2.0 */
  ablyTokenRequest?: {
    keyName: string
    ttl: number
    timestamp: number
    capability: string
    clientId: string
    nonce: string
    mac: string
  }
  /** Official Pusher Channels private-channel HMAC signature (`<key>:<hmac_hex>`) */
  auth?: string
  pusherKey?: string
  pusherCluster?: string
  expiresInSeconds?: number
}

export const DEFAULT_USER_NOTIFICATION_PREFERENCES: UserNotificationPreferences = {
  inAppEnabled: true,
  webPushEnabled: false,
  desktopToastEnabled: true,
  soundEnabled: false,
  mutedCategories: [],
  emailPreferences: { ...DEFAULT_USER_EMAIL_NOTIFICATION_PREFERENCES },
}

export const OFFICIAL_NOTIFICATION_PROVIDER_URLS = {
  ably: 'https://ably.com/accounts/any/apps/any/app_keys',
  pusher: 'https://dashboard.pusher.com/channels',
} as const
