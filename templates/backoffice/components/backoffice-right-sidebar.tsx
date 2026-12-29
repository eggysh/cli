/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import * as React from 'react'
import { Bell, CheckCheck, PanelRightClose } from 'lucide-react'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarProvider,
  useSidebar,
} from '@workspace/ui/components/sidebar'

interface NotificationItem {
  id: string
  title: string
  message: string
  read: boolean
}

interface RightRailContextValue {
  unreadCount: number
  notifications: NotificationItem[]
  markAllRead: () => void
}

const RightRailContext = React.createContext<RightRailContextValue | null>(null)

export function MobileRightActivityTrigger() {
  const ctx = React.useContext(RightRailContext)
  const { toggleSidebar } = useSidebar()
  const unread = ctx?.unreadCount ?? 0
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label="Notifications"
      className="relative md:hidden"
      onClick={() => toggleSidebar()}
    >
      <Bell className="h-4 w-4 text-primary" />
      {unread > 0 ? (
        <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
          {unread > 99 ? '99+' : unread}
        </span>
      ) : null}
    </Button>
  )
}

function BackofficeRightSidebarRail() {
  const ctx = React.useContext(RightRailContext)
  const { open, setOpen } = useSidebar()
  const notifications = ctx?.notifications ?? []
  const unread = ctx?.unreadCount ?? 0

  return (
    <Sidebar side="right" variant="inset" collapsible="icon">
      <SidebarHeader className="flex flex-row items-center justify-between gap-2 border-b border-sidebar-border p-2">
        <Button
          type="button"
          variant={open ? 'secondary' : 'ghost'}
          size={open ? 'sm' : 'icon'}
          aria-label="Notifications"
          className="relative"
          onClick={() => setOpen(true)}
        >
          <Bell className="h-4 w-4" />
          {open ? <span>Notifications</span> : null}
          {unread > 0 && !open ? (
            <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-primary" />
          ) : null}
        </Button>
        {open ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Collapse activity sidebar"
            onClick={() => setOpen(false)}
          >
            <PanelRightClose className="h-4 w-4" />
          </Button>
        ) : null}
      </SidebarHeader>

      <SidebarContent className="min-h-0 flex-1 overflow-y-auto p-3">
        {!open ? null : (
          <div className="grid min-w-0 grid-cols-1 gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">Staff Alerts</span>
              {unread > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => ctx?.markAllRead()}
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark read
                </Button>
              ) : null}
            </div>
            {notifications.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-border bg-card p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">{item.title}</span>
                  {!item.read ? <Badge>New</Badge> : null}
                </div>
                <p className="mt-1 text-muted-foreground">{item.message}</p>
              </div>
            ))}
          </div>
        )}
      </SidebarContent>
    </Sidebar>
  )
}

export function BackofficeRightSidebarBoundary({
  initialNotifications,
  children,
}: {
  initialNotifications: NotificationItem[]
  children: React.ReactNode
}) {
  const [notifications, setNotifications] = React.useState(initialNotifications)
  const unreadCount = notifications.filter((n) => !n.read).length

  const value = React.useMemo<RightRailContextValue>(
    () => ({
      unreadCount,
      notifications,
      markAllRead: () => setNotifications((prev) => prev.map((n) => ({ ...n, read: true }))),
    }),
    [unreadCount, notifications]
  )

  return (
    <RightRailContext.Provider value={value}>
      <SidebarProvider defaultOpen={false}>
        {children}
        <BackofficeRightSidebarRail />
      </SidebarProvider>
    </RightRailContext.Provider>
  )
}
