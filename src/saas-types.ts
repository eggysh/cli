/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import type { PublicUserProfile } from './auth-types.js'
import {
  DEVICE_CLIENT_TYPES,
  SAAS_BILLING_PROVIDERS,
  SAAS_PLAN_TIERS,
  SUBSCRIPTION_STATUSES,
  WORKSPACE_MEMBER_ROLES,
  type BillingProvider,
  type DeviceClientType,
  type SaaSPlanTier,
  type SubscriptionStatus,
  type WorkspaceMemberRole,
} from './enums/index.js'
import type { OrgTeamHierarchySnapshot } from './org-team-types.js'

export {
  DEVICE_CLIENT_TYPES,
  SAAS_BILLING_PROVIDERS,
  SAAS_PLAN_TIERS,
  SUBSCRIPTION_STATUSES,
  WORKSPACE_MEMBER_ROLES,
  type BillingProvider,
  type DeviceClientType,
  type SaaSPlanTier,
  type SubscriptionStatus,
  type WorkspaceMemberRole,
}

export interface GovernedRepositorySummary {
  id: string
  repositoryId: string
  ownerId: string
  fullName: string
  defaultBranch: string
  visibility?: 'public' | 'private'
  projectType: string
  installationId: string | null
  rulesetsActive: number
  autoMergeEnabled: boolean
  updatedAt: string
}

export interface WorkspaceInstallationSummary {
  id: string
  installationId: string
  accountId: string
  accountLogin: string
  accountType: string
  repositorySelection: string
  suspendedAt: string | null
  role: WorkspaceMemberRole
  plan: SaaSPlanTier
  subscriptionStatus: SubscriptionStatus
  billingProvider: BillingProvider
  repositoriesCount: number
  repositories: GovernedRepositorySummary[]
  updatedAt: string
}

export interface WorkspaceSubscriptionSummary {
  ownerId: string
  accountLogin: string
  plan: SaaSPlanTier
  status: SubscriptionStatus
  billingProvider: BillingProvider
  seatLimit: number
  privateReposAllowed: boolean
  currentPeriodEnd: string | null
  externalCustomerId?: string | null
  externalSubscriptionId?: string | null
}

export interface WebhookAuditEntry {
  id: string
  deliveryId: string
  eventName: string
  action: string | null
  repository: string | null
  outcome: string
  statusCode: number
  createdAt: string
}

export interface TokenAuditEntry {
  id: string
  jti: string | null
  repository: string | null
  workflow: string | null
  eventName: string | null
  actor: string | null
  outcome: string
  statusCode: number
  reason: string | null
  createdAt: string
}

export interface ActiveCliDeviceSummary {
  id: string
  clientType: DeviceClientType
  clientName: string | null
  approvedAt: string | null
  expiresAt: string
  createdAt: string
}

export interface InstalledGitHubAppSummary {
  installationId: string
  appSlug: string
  manageUrl: string
}

export interface SaaSDashboardSnapshot {
  user: PublicUserProfile
  personalPlan: SaaSPlanTier
  stripeConfigured: boolean
  githubAppUrl: string
  installations: WorkspaceInstallationSummary[]
  installedGitHubAppsByOwner?: Record<string, Record<string, InstalledGitHubAppSummary>>
  subscriptions: WorkspaceSubscriptionSummary[]
  webhookAudits: WebhookAuditEntry[]
  tokenAudits: TokenAuditEntry[]
  activeDevices: ActiveCliDeviceSummary[]
  hierarchy?: OrgTeamHierarchySnapshot
  desktopPreview: {
    targetRelease: 'v0.2.0'
    daemonProtocolVersion: '1.0'
    backgroundSyncSupported: true
  }
}

export interface DeviceStartResponse {
  deviceCode: string
  userCode: string
  verificationUri: string
  verificationUriComplete: string
  expiresInSeconds: number
  intervalSeconds: number
}

export type DevicePollResponse =
  | {
      status: 'pending'
      expiresInSeconds: number
    }
  | {
      status: 'approved'
      accessToken: string
      tokenType: 'Bearer'
      expiresAt: string
      user: PublicUserProfile
      plan: SaaSPlanTier
    }
  | {
      status: 'expired'
    }
