/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import * as React from 'react'
import { useRouter } from 'next/navigation'
import {
  Bell,
  KeyRound,
  LayoutDashboard,
  Lock,
  Moon,
  Shield,
  ShieldCheck,
  Sun,
  UserCircle,
} from 'lucide-react'
import { Button } from '@workspace/ui/components/button'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from '@workspace/ui/components/sidebar'
import {
  BackofficeRightSidebarBoundary,
  MobileRightActivityTrigger,
} from '@/components/backoffice-right-sidebar'
import { SiteLegalFooter } from '@/components/site-legal-footer'
import { AlertsTab } from '@/components/views/alerts-tab'
import { AuditTab } from '@/components/views/audit-tab'
import { BroadcastsTab } from '@/components/views/broadcasts-tab'
import { CookiesTab } from '@/components/views/cookies-tab'
import { EmailsTab } from '@/components/views/emails-tab'
import { IncidentsTab } from '@/components/views/incidents-tab'
import { OverviewTab } from '@/components/views/overview-tab'
import { SecurityTab } from '@/components/views/security-tab'
import { StaffTab } from '@/components/views/staff-tab'
import { TicketsTab } from '@/components/views/tickets-tab'
import { UsersTab } from '@/components/views/users-tab'
import { WorkspacesTab } from '@/components/views/workspaces-tab'
import type { BackofficeSnapshot, BackofficeViewer } from '@/lib/backoffice-types'
import {
  APP_VERSION,
  resolveMainLandingUrl,
  SITE_NAME,
  type RuntimeStageLabel,
} from '@/lib/site-config'

export type BackofficeTabId =
  | 'overview'
  | 'users'
  | 'staff'
  | 'workspaces'
  | 'cookies'
  | 'emails'
  | 'alerts'
  | 'tickets'
  | 'incidents'
  | 'broadcasts'
  | 'audit'
  | 'security'

const NAV_ITEMS: ReadonlyArray<{
  id: BackofficeTabId
  label: string
  icon: React.ComponentType<{ className?: string }>
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'users', label: 'Users & Subscriptions', icon: UserCircle },
  { id: 'staff', label: 'Staff & Access', icon: Shield },
  { id: 'workspaces', label: 'Workspaces & Billing', icon: ShieldCheck },
  { id: 'cookies', label: 'Cookies & Consent', icon: ShieldCheck },
  { id: 'emails', label: 'Emails & Resend', icon: Bell },
  { id: 'alerts', label: '3rd-Party Alerts', icon: Bell },
  { id: 'tickets', label: 'Support Tickets', icon: Bell },
  { id: 'incidents', label: 'Status Incidents', icon: ShieldCheck },
  { id: 'broadcasts', label: 'Broadcasts', icon: Bell },
  { id: 'audit', label: 'Audit Logs', icon: Lock },
]

export function BackofficeConsoleShell({
  viewer,
  initialData,
  initialTab = 'overview',
  stageLabel = 'LOCAL',
}: {
  viewer: BackofficeViewer
  initialData: BackofficeSnapshot
  initialTab?: BackofficeTabId
  stageLabel?: RuntimeStageLabel
}) {
  const router = useRouter()
  const [activeTab, setActiveTab] = React.useState<BackofficeTabId>(initialTab)
  const [data, setData] = React.useState<BackofficeSnapshot>(initialData)
  const [accountMenuOpen, setAccountMenuOpen] = React.useState(false)
  const [signOutError, setSignOutError] = React.useState<string | null>(null)
  const [theme, setTheme] = React.useState<'dark' | 'light'>('dark' /* __EGGY_BO_DEFAULT_THEME__ */)

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem('eggy_bo_theme')
      if (saved === 'dark' || saved === 'light') {
        document.documentElement.classList.toggle('dark', saved === 'dark')
        setTheme(saved)
        return
      }
    } catch { /* ignore storage restrictions */ }
    setTheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light')
  }, [])

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    document.documentElement.classList.toggle('dark', next === 'dark')
    try { window.localStorage.setItem('eggy_bo_theme', next) } catch { /* ignore */ }
  }

  async function handleSignOut() {
    setSignOutError(null)
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST' })
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string }
        setSignOutError(body.error || 'Sign-out failed; session is still active. Please retry.')
        setAccountMenuOpen(true)
        return
      }
    } catch {
      setSignOutError('Network error during sign-out; session may still be active. Please retry.')
      setAccountMenuOpen(true)
      return
    }
    router.replace('/login')
    router.refresh()
  }

  const activeTabLabel =
    activeTab === 'security'
      ? 'Account Security'
      : (NAV_ITEMS.find((item) => item.id === activeTab)?.label ?? 'Overview')
  const userName = viewer.user?.name || 'Operations Staff'
  const userEmail = viewer.user?.email || 'ops@acme.example'
  const initials = userName.slice(0, 2).toUpperCase()
  const resolvedAvatarUrl =
    viewer.user?.avatarUrl ||
    data.users.find((u) => u.email.toLowerCase() === userEmail.toLowerCase())?.avatarUrl ||
    null

  return (
    <SidebarProvider>
      <Sidebar variant="inset" collapsible="icon">
        <SidebarHeader className="p-3">
          <a
            href={resolveMainLandingUrl()}
            title="Back to Landing Page"
            className="flex items-center gap-2.5 font-semibold text-foreground"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
              __EGGY_BO_BRAND_INITIAL__
            </span>
            <span className="truncate">{SITE_NAME}</span>
          </a>
        </SidebarHeader>

        <SidebarContent className="min-h-0 flex-1 overflow-y-auto px-2">
          <SidebarGroup>
            <SidebarGroupLabel>Operations</SidebarGroupLabel>
            <SidebarMenu>
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon
                return (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton
                      isActive={activeTab === item.id}
                      onClick={() => React.startTransition(() => setActiveTab(item.id))}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="grid gap-2 border-t border-sidebar-border p-3">
          {accountMenuOpen ? (
            <div className="grid gap-1 rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-sm">
              <div className="flex items-center gap-2.5 px-2 py-1.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/15 text-xs font-semibold text-primary">
                  {resolvedAvatarUrl ? (
                    <img
                      src={resolvedAvatarUrl}
                      alt={userName}
                      className="h-full w-full rounded-full object-cover"
                    />
                  ) : (
                    initials
                  )}
                </span>
                <div className="grid min-w-0 flex-1 text-left leading-tight">
                  <span className="truncate text-xs font-medium text-foreground">{userName}</span>
                  <span className="truncate text-[11px] text-muted-foreground">{userEmail}</span>
                </div>
              </div>
              <Button
                type="button"
                variant={activeTab === 'security' ? 'secondary' : 'ghost'}
                size="sm"
                className="w-full justify-start"
                onClick={() => {
                  setAccountMenuOpen(false)
                  React.startTransition(() => setActiveTab('security'))
                }}
              >
                <KeyRound className="h-4 w-4" />
                <span>Account Security</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={toggleTheme}
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                <span>Theme: {theme === 'dark' ? 'Dark' : 'Light'}</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={() => void handleSignOut()}
              >
                <Lock className="h-4 w-4" />
                <span>{signOutError ? 'Retry sign out' : 'Sign out'}</span>
              </Button>
              {signOutError ? (
                <p role="alert" className="px-2 py-1 text-[11px] text-destructive">
                  {signOutError}
                </p>
              ) : null}
            </div>
          ) : null}

          <Button
            type="button"
            variant={activeTab === 'security' ? 'secondary' : 'outline'}
            size="sm"
            className="w-full justify-start"
            onClick={() => setAccountMenuOpen((v) => !v)}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/15 text-[10px] font-semibold text-primary">
              {resolvedAvatarUrl ? (
                <img
                  src={resolvedAvatarUrl}
                  alt={userName}
                  className="h-full w-full rounded-full object-cover"
                />
              ) : (
                initials
              )}
            </span>
            <span className="truncate text-xs">{userName}</span>
          </Button>

          <div className="flex items-center justify-between px-1 text-[11px] text-muted-foreground">
            <span className="font-mono">{APP_VERSION}</span>
            {stageLabel !== 'PROD' ? (
              <span className="font-mono">{stageLabel.toLowerCase()}</span>
            ) : null}
          </div>
        </SidebarFooter>
      </Sidebar>

      <BackofficeRightSidebarBoundary initialNotifications={data.notifications}>
        <SidebarInset className="min-w-0">
          <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-border bg-background/95 px-4 backdrop-blur-sm md:rounded-t-xl">
            <div className="flex min-w-0 items-center gap-2">
              <SidebarTrigger />
              <span className="truncate text-sm font-semibold">{activeTabLabel}</span>
            </div>
            <div className="flex items-center gap-2">
              <MobileRightActivityTrigger />
            </div>
          </header>

          <main className="@container/main mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
            {viewer.user?.mustChangePassword && activeTab !== 'security' ? (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 p-3 text-xs">
                <span className="font-medium text-foreground">
                  Recommended first-time setup: replace your Eggy-generated password, then configure Phone OTP, Backoffice 2FA, and Passkey.
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => React.startTransition(() => setActiveTab('security'))}
                >
                  Open Account Security
                </Button>
              </div>
            ) : null}
            {activeTab === 'overview' ? <OverviewTab data={data} /> : null}
            {activeTab === 'users' ? (
              <UsersTab
                users={data.users}
                onUpdateUser={(id, patch) =>
                  setData((prev) => ({
                    ...prev,
                    users: prev.users.map((u) => (u.id === id ? { ...u, ...patch } : u)),
                    audits: [
                      {
                        id: `aud_${Date.now()}`,
                        actorEmail: viewer.user?.email || 'ops@acme.example',
                        action: 'user.updated',
                        target: id,
                        createdAt: new Date().toISOString(),
                      },
                      ...prev.audits,
                    ],
                  }))
                }
              />
            ) : null}
            {activeTab === 'staff' ? (
              <StaffTab
                staff={data.staff}
                currentUserId={viewer.user?.id}
                onStaffChanged={(nextStaff) =>
                  setData((prev) => ({
                    ...prev,
                    staff: nextStaff,
                  }))
                }
              />
            ) : null}
            {activeTab === 'workspaces' ? (
              <WorkspacesTab
                workspaces={data.workspaces}
                onToggleSuspend={(id) =>
                  setData((prev) => ({
                    ...prev,
                    workspaces: prev.workspaces.map((w) =>
                      w.id === id ? { ...w, suspended: !w.suspended } : w
                    ),
                  }))
                }
              />
            ) : null}
            {activeTab === 'cookies' ? (
              <CookiesTab
                cookies={data.cookies}
                cookieSessions={data.cookieSessions}
                cookieReceipts={data.cookieReceipts}
              />
            ) : null}
            {activeTab === 'emails' ? (
              <EmailsTab
                emails={data.emails}
                onEmailSent={(email) =>
                  setData((prev) => ({
                    ...prev,
                    emails: [email, ...prev.emails],
                  }))
                }
              />
            ) : null}
            {activeTab === 'alerts' ? (
              <AlertsTab
                alerts={data.alerts}
                watchdogServices={data.watchdogServices}
                onNavigateTab={(tab) => React.startTransition(() => setActiveTab(tab))}
              />
            ) : null}
            {activeTab === 'tickets' ? (
              <TicketsTab
                tickets={data.tickets}
                onResolveTicket={(id) =>
                  setData((prev) => ({
                    ...prev,
                    tickets: prev.tickets.map((t) =>
                      t.id === id ? { ...t, status: 'resolved' } : t
                    ),
                  }))
                }
              />
            ) : null}
            {activeTab === 'incidents' ? (
              <IncidentsTab
                incidents={data.incidents}
                onCreateIncident={(title) =>
                  setData((prev) => ({
                    ...prev,
                    incidents: [
                      {
                        id: `inc_${Date.now()}`,
                        title,
                        severity: 'minor',
                        status: 'investigating',
                        updatedAt: new Date().toISOString(),
                      },
                      ...prev.incidents,
                    ],
                  }))
                }
              />
            ) : null}
            {activeTab === 'broadcasts' ? (
              <BroadcastsTab
                onSendBroadcast={({ title, body }) =>
                  setData((prev) => ({
                    ...prev,
                    notifications: [
                      { id: `ntf_${Date.now()}`, title, message: body, read: false },
                      ...prev.notifications,
                    ],
                  }))
                }
              />
            ) : null}
            {activeTab === 'audit' ? <AuditTab audits={data.audits} /> : null}
            {activeTab === 'security' ? <SecurityTab viewer={viewer} /> : null}
          </main>

          <SiteLegalFooter variant="dashboard" />
        </SidebarInset>
      </BackofficeRightSidebarBoundary>
    </SidebarProvider>
  )
}
