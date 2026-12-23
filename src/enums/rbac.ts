/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Canonical Public Repository Ownership, RBAC, Billing Tiers, Notifications,
 * Monitoring Telemetry, & Desktop Daemon Protocol Enums.
 *
 * Private internal SaaS security constants (rate-limit bucket keys, internal MFA challenge
 * scopes, envelope prefixes, internal webhook queue states) intentionally remain isolated
 * inside `@eggysh/platform` (`internal-enums.ts`) per Rule B.
 */

export const REPO_OWNER_TYPES = ['personal', 'organization'] as const
export type RepoOwnerType = (typeof REPO_OWNER_TYPES)[number]

export const TEAM_ROLES = ['owner', 'admin', 'maintainer', 'member'] as const
export type TeamRole = (typeof TEAM_ROLES)[number]

export const WORKSPACE_MEMBER_ROLES = ['owner', 'admin', 'member'] as const
export type WorkspaceMemberRole = (typeof WORKSPACE_MEMBER_ROLES)[number]

export const SAAS_PLAN_TIERS = ['free', 'pro', 'enterprise'] as const
export type SaaSPlanTier = (typeof SAAS_PLAN_TIERS)[number]

export const SUBSCRIPTION_STATUSES = [
  'active',
  'trialing',
  'past_due',
  'canceled',
] as const
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number]

export const SAAS_BILLING_PROVIDERS = [
  'free_tier',
  'polar',
  'stripe',
  'github_marketplace',
  'enterprise_contract',
] as const
export type BillingProvider = (typeof SAAS_BILLING_PROVIDERS)[number]

export const DEVICE_CLIENT_TYPES = ['cli', 'desktop'] as const
export type DeviceClientType = (typeof DEVICE_CLIENT_TYPES)[number]

export const NOTIFICATION_CATEGORIES = [
  'security',
  'gitops',
  'devices',
  'integrations',
  'billing',
  'system',
] as const
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number]

export const NOTIFICATION_SEVERITIES = [
  'info',
  'success',
  'warning',
  'critical',
] as const
export type NotificationSeverity = (typeof NOTIFICATION_SEVERITIES)[number]

export const NOTIFICATION_REALTIME_PROVIDERS = [
  'ably',
  'pusher',
  'cursor-poll',
] as const
export type NotificationRealtimeProvider =
  (typeof NOTIFICATION_REALTIME_PROVIDERS)[number]

export const CREATE_NOTIFICATION_TRANSPORTS = [
  'sse-builtin',
  'ably',
  'pusher',
  'supabase-realtime',
] as const
export type EggyCreateNotificationTransport =
  (typeof CREATE_NOTIFICATION_TRANSPORTS)[number]

export const CLOUD_CREATE_STAGE_STATUSES = [
  'done',
  'skipped',
  'pending',
  'failed',
] as const
export type CloudCreateStageStatus =
  (typeof CLOUD_CREATE_STAGE_STATUSES)[number]

export const MONITORING_INCIDENT_LEVELS = [
  'fatal',
  'error',
  'warning',
  'info',
] as const
export type MonitoringIncidentLevel =
  (typeof MONITORING_INCIDENT_LEVELS)[number]

export const MONITORING_EVENT_SOURCES = [
  'api',
  'web',
  'webhook',
  'token-broker',
  'synthetic',
] as const
export type MonitoringEventSource = (typeof MONITORING_EVENT_SOURCES)[number]

export const DESKTOP_TRAY_STATES = [
  'idle',
  'syncing',
  'checks-running',
  'attention-required',
  'offline',
] as const
export type DesktopTrayState = (typeof DESKTOP_TRAY_STATES)[number]

export const DESKTOP_NOTIFICATION_KINDS = [
  'pr-ready-for-review',
  'pr-auto-merged',
  'checks-failed',
  'review-changes-requested',
  'release-published',
  'security-alert',
  'device-authorized',
  'integration-updated',
  'billing-updated',
  'system-notice',
] as const
export type EggyDesktopNotificationKind =
  (typeof DESKTOP_NOTIFICATION_KINDS)[number]

export const DESKTOP_DAEMON_ACTIONS = [
  'status',
  'sync',
  'task',
  'push',
  'hotfix',
  'rollback',
  'release-preview',
  'coolify-scaffold',
  'vercel-scaffold',
  'stash-list',
  'stash-clean',
  'stash-apply',
  'stash-drop',
] as const
export type DesktopDaemonActionKind = (typeof DESKTOP_DAEMON_ACTIONS)[number]
