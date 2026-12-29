/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
export type StaffRole = 'user' | 'support' | 'admin' | 'superadmin'
export type PlanTier = 'free' | 'pro' | 'enterprise'
export type PaymentStatus = 'free' | 'active' | 'trialing' | 'past_due' | 'canceled'
export type PhoneOtpChannel = 'whatsapp' | 'telegram' | 'sms'

export interface BackofficeViewer {
  authenticated: boolean
  authorized: boolean
  role: StaffRole
  user: {
    id: string
    name: string
    username: string
    email: string
    avatarUrl?: string | null
    mustChangePassword: boolean
    totpIssuer: string
    totpOtpAuthUri: string | null
    passkeys: Array<{ id: string; label: string; createdAt: string; credentialId?: string }>
    totpEnabled: boolean
    recoveryCodesRemaining: number
    phoneE164: string
    telegramChatId?: string | null
    verifiedPhoneChannels: PhoneOtpChannel[]
  } | null
}

export interface BackofficeUserRow {
  id: string
  name: string
  username: string
  email: string
  avatarUrl?: string | null
  emailVerified: boolean
  phoneNumber: string | null
  phoneVerifiedChannels: PhoneOtpChannel[]
  githubLogin: string | null
  connectedReposCount: number
  connectedRepositories: Array<{ fullName: string; visibility: 'public' | 'private' }>
  plan: PlanTier
  isPaidPlan: boolean
  paymentStatus: PaymentStatus
  currentPeriodEnd: string | null
  subscriptionRemainingDays: number | null
  role: StaffRole
  activeSessionsCount: number
  totpEnabled: boolean
  passkeysCount: number
  cookieConsent?: {
    confirmed: boolean
    preferences: boolean
    analytics: boolean
    gpcHonored: boolean
    updatedAt: string | null
  } | null
  createdAt: string
}

export interface BackofficeWorkspaceRow {
  id: string
  name: string
  ownerHandle: string
  plan: PlanTier
  seatLimit: number
  connectedReposCount: number
  suspended: boolean
}

export interface BackofficeTicketRow {
  id: string
  subject: string
  requesterEmail: string
  priority: 'low' | 'normal' | 'high' | 'urgent'
  status: 'open' | 'in_progress' | 'resolved'
  createdAt: string
}

export interface BackofficeIncidentRow {
  id: string
  title: string
  severity: 'minor' | 'major' | 'critical'
  status: 'investigating' | 'monitoring' | 'resolved'
  updatedAt: string
}

export interface BackofficeAuditRow {
  id: string
  actorEmail: string
  action: string
  target: string
  createdAt: string
}

export interface BackofficeStaffRow {
  id: string
  name: string
  username: string
  email: string
  avatarUrl?: string | null
  role: StaffRole
  mustChangePassword: boolean
  totpEnabled: boolean
  passkeysCount: number
  phoneVerifiedChannels?: PhoneOtpChannel[]
  activeSessionsCount?: number
  createdAt: string
}

export interface BackofficeEmailRow {
  id: string
  direction: 'inbound' | 'outbound'
  from: string
  to: string[]
  cc?: string[]
  replyTo?: string[]
  subject: string
  status: string
  messageId?: string | null
  providerLabel: string
  gmailMode: 'direct_thread' | 'compose_via_gmail' | 'resend_only'
  gmailThreadUrl: string | null
  gmailReplyUrl: string | null
  resendDashboardUrl: string
  bodyPreview: string
  createdAt: string
}

export interface BackofficeThirdPartyAlertRow {
  id: string
  providerLabel: string
  category: string
  severity: 'critical' | 'warning' | 'info' | 'healthy'
  title: string
  summary: string
  linkedTab: 'emails' | 'workspaces' | 'incidents' | 'tickets' | 'users' | 'audit'
  linkedTabLabel: string
  emailId: string | null
  gmailThreadUrl: string | null
  createdAt: string
}

export interface BackofficeThirdPartyWatchdogRow {
  id: string
  name: string
  category: string
  configured: boolean
  state: 'healthy' | 'standby' | 'warning'
  detail: string
  consoleUrl: string
  linkedTab: 'emails' | 'workspaces' | 'incidents' | 'tickets' | 'users' | 'audit'
  linkedTabLabel: string
}

export interface BackofficeCookieConsentRow {
  userId: string
  name: string
  email: string
  confirmed: boolean
  preferences: boolean
  analytics: boolean
  gpcHonored: boolean
  surface: string
  browserSummary: string | null
  updatedAt: string | null
}

export interface BackofficeActiveSessionCookieRow {
  id: string
  cookieName: 'app_session' | 'bo_session'
  realm: 'web' | 'backoffice'
  actorName: string
  actorEmail: string
  browserSummary: string | null
  ipMasked: string | null
  createdAt: string
  expiresAt: string
}

export interface BackofficeCookieReceiptRow {
  id: string
  actorType: 'user' | 'visitor'
  actorLabel: string
  surface: string
  preferences: boolean
  analytics: boolean
  gpcHonored: boolean
  browserSummary: string | null
  recordedAt: string
}

export interface BackofficeSnapshot {
  users: BackofficeUserRow[]
  staff: BackofficeStaffRow[]
  workspaces: BackofficeWorkspaceRow[]
  cookies: BackofficeCookieConsentRow[]
  cookieSessions: BackofficeActiveSessionCookieRow[]
  cookieReceipts: BackofficeCookieReceiptRow[]
  emails: BackofficeEmailRow[]
  alerts: BackofficeThirdPartyAlertRow[]
  watchdogServices: BackofficeThirdPartyWatchdogRow[]
  tickets: BackofficeTicketRow[]
  incidents: BackofficeIncidentRow[]
  audits: BackofficeAuditRow[]
  notifications: Array<{ id: string; title: string; message: string; read: boolean }>
}

export function createInitialBackofficeSnapshot(): BackofficeSnapshot {
  return {
    users: [],
    staff: [],
    workspaces: [],
    cookies: [],
    cookieSessions: [],
    cookieReceipts: [],
    emails: [],
    alerts: [],
    watchdogServices: [],
    tickets: [],
    incidents: [],
    audits: [],
    notifications: [],
  }
}
