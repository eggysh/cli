/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import type { EggyDirectoryBlueprintParams } from './autopilot-and-tests.js'

export function buildFullstackUiBlocksTsx(params: EggyDirectoryBlueprintParams): string {
  const brandTitle =
    params.repoName
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ') || 'App'

  return `"use client"

/**
 * Eggy Full-Stack Production UI & Auth Building Blocks (\`${params.repoName}\`).
 *
 * 100% compliant with \`eggy/DESIGN_SYSTEM.md\` (preset \`${params.shadcnPresetCode ?? 'b44FiwNyC'}\`)
 * and \`eggy/NEXTJS_BEST_PRACTICES.md\`:
 *  - Zero raw HTML controls (<Button>, <Input>, <Card>, <Badge>, <Separator> exclusively)
 *  - Semantic CSS tokens only (zero hardcoded Tailwind color palettes)
 *  - Sticky Header on every page (zero env badge, zero breadcrumb double naming)
 *  - Default-collapsed Right Activity Sidebar (Notifications + Chatbox even when Soon)
 *  - Standardized SiteLegalFooter (variant="dashboard"|"standalone") + Smart HistoryBackButton
 *  - Dual-Surface Root UX (clicking full-circle BrandMark returns to Landing Page)
 *  - Default Google + Apple + Microsoft OAuth + Passkey + 6-Digit Auto-Verify MFA
 *  - Global synchronous DoubleSubmitGuard blocking 0ms pre-render double clicks
 */
import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTheme } from "next-themes"
import { Alert, AlertDescription, AlertTitle } from "@workspace/ui/components/alert"
import { Badge } from "@workspace/ui/components/badge"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@workspace/ui/components/breadcrumb"
import { Button } from "@workspace/ui/components/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@workspace/ui/components/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { Field, FieldLabel } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { ScrollArea } from "@workspace/ui/components/scroll-area"
import { Separator } from "@workspace/ui/components/separator"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@workspace/ui/components/sidebar"
import { Switch } from "@workspace/ui/components/switch"
import { Textarea } from "@workspace/ui/components/textarea"
import { Tooltip, TooltipContent, TooltipTrigger } from "@workspace/ui/components/tooltip"
import { cn } from "@workspace/ui/lib/utils"
import { ArrowLeftIcon, BellIcon, BotIcon, CheckIcon, CookieIcon, CopyIcon, DownloadIcon, ExternalLinkIcon, FingerprintIcon, KeyRoundIcon, Loader2Icon, MessageSquareHeartIcon, MoonIcon, PanelRightCloseIcon, PencilIcon, PlusIcon, RocketIcon, SendIcon, ShieldCheckIcon, SlidersHorizontalIcon, SmartphoneIcon, SunIcon, Trash2Icon, UnlinkIcon } from "lucide-react"

export function DoubleSubmitGuard() {
  React.useEffect(() => {
    const observers = new Map<HTMLFormElement, MutationObserver>()
    const timers = new Set<number>()

    const isBusy = (form: HTMLFormElement) => {
      if (form.dataset.eggySubmitting === "true") return true
      for (const el of form.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
        'button[type="submit"], button:not([type]), input[type="submit"]'
      )) {
        if (el.disabled || el.getAttribute("aria-busy") === "true") return true
      }
      return false
    }

    const releaseForm = (form: HTMLFormElement) => {
      delete form.dataset.eggySubmitLock
      observers.get(form)?.disconnect()
      observers.delete(form)
    }

    const releaseAllNavLocks = () => {
      delete document.documentElement.dataset.eggyAuthNavLock
      for (const el of document.querySelectorAll<HTMLElement>("[data-eggy-nav-lock]")) {
        delete el.dataset.eggyNavLock
      }
    }

    const onClickCapture = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return
      const target = event.target instanceof Element ? event.target : null
      if (!target) return

      const disabledControl = target.closest<HTMLElement>('[aria-disabled="true"], [data-disabled]')
      if (disabledControl) {
        event.preventDefault()
        event.stopPropagation()
        return
      }

      const submitBtn = target.closest<HTMLButtonElement>('button[type="submit"], form button:not([type])')
      if (submitBtn) {
        const form = submitBtn.form ?? submitBtn.closest("form")
        if (
          submitBtn.disabled ||
          document.documentElement.dataset.eggyAuthNavLock === "true" ||
          form?.dataset.eggySubmitLock === "true" ||
          form?.dataset.eggySubmitting === "true"
        ) {
          event.preventDefault()
          event.stopPropagation()
          return
        }
      }

      const authLink = target.closest<HTMLAnchorElement>('a[href^="/auth/"], a[href^="/api/auth/"]')
      if (authLink && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
        if (
          authLink.dataset.eggyNavLock === "true" ||
          document.documentElement.dataset.eggyAuthNavLock === "true"
        ) {
          event.preventDefault()
          event.stopPropagation()
          return
        }
        authLink.dataset.eggyNavLock = "true"
        document.documentElement.dataset.eggyAuthNavLock = "true"
        const id = window.setTimeout(() => {
          timers.delete(id)
          delete authLink.dataset.eggyNavLock
          delete document.documentElement.dataset.eggyAuthNavLock
        }, 4000)
        timers.add(id)
      }
    }

    const onSubmitCapture = (event: SubmitEvent) => {
      const form = event.target instanceof HTMLFormElement ? event.target : null
      if (!form) return
      if (
        document.documentElement.dataset.eggyAuthNavLock === "true" ||
        form.dataset.eggySubmitLock === "true" ||
        form.dataset.eggySubmitting === "true"
      ) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      form.dataset.eggySubmitLock = "true"
      window.requestAnimationFrame(() => {
        const id = window.setTimeout(() => {
          timers.delete(id)
          if (!form.isConnected || !isBusy(form)) {
            releaseForm(form)
            return
          }
          if (observers.has(form)) return
          const obs = new MutationObserver(() => {
            if (!form.isConnected || !isBusy(form)) releaseForm(form)
          })
          obs.observe(form, { attributes: true, subtree: true, attributeFilter: ["disabled", "aria-busy", "data-eggy-submitting"] })
          observers.set(form, obs)
        }, 0)
        timers.add(id)
      })
    }

    document.addEventListener("click", onClickCapture, true)
    document.addEventListener("submit", onSubmitCapture, true)
    window.addEventListener("pageshow", releaseAllNavLocks)
    return () => {
      document.removeEventListener("click", onClickCapture, true)
      document.removeEventListener("submit", onSubmitCapture, true)
      window.removeEventListener("pageshow", releaseAllNavLocks)
      for (const obs of observers.values()) obs.disconnect()
      for (const id of timers) window.clearTimeout(id)
    }
  }, [])

  return null
}

export function BrandMark() {
  return (
    <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs">
      <RocketIcon className="size-4" />
    </span>
  )
}

export function FarRightThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  return (
    <Button
      type="button"
      variant="outline"
      size="icon-sm"
      aria-label="Toggle color theme"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
    >
      <MoonIcon className="dark:hidden" />
      <SunIcon className="hidden dark:block" />
    </Button>
  )
}

export function StickyPageHeader({
  brandName = ${JSON.stringify(brandTitle)},
  landingHref = "/",
  rightSlot,
  onBrandToLanding,
}: {
  brandName?: string
  landingHref?: string
  rightSlot?: React.ReactNode
  onBrandToLanding?: () => void
}) {
  return (
    <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        {onBrandToLanding ? (
          <Button type="button" variant="ghost" className="gap-2.5 px-2" onClick={onBrandToLanding}>
            <BrandMark />
            <span className="font-heading text-base font-semibold tracking-tight">{brandName}</span>
          </Button>
        ) : (
          <a href={landingHref} aria-label={\`Back to \${brandName} landing page\`} className="flex items-center gap-2.5">
            <BrandMark />
            <span className="font-heading text-base font-semibold tracking-tight">{brandName}</span>
          </a>
        )}
        <div className="ml-auto flex items-center gap-2">
          {rightSlot}
          <FarRightThemeToggle />
        </div>
      </div>
    </header>
  )
}

export type RightActivityPanelKind = "notifications" | "ai-chat"

interface RightActivitySidebarContextValue {
  open: boolean
  setOpen: (open: boolean) => void
  openMobile: boolean
  setOpenMobile: (open: boolean) => void
  activePanel: RightActivityPanelKind
  togglePanel: (panel: RightActivityPanelKind) => void
  unreadCount: number
}

const RightActivitySidebarContext =
  React.createContext<RightActivitySidebarContextValue | null>(null)

export function MobileRightActivityTrigger({
  unreadCountOverride,
}: {
  unreadCountOverride?: number
} = {}) {
  const ctx = React.useContext(RightActivitySidebarContext)
  if (!ctx && unreadCountOverride === undefined) return null
  const unreadCount = unreadCountOverride ?? ctx?.unreadCount ?? 0
  const formattedUnread = unreadCount > 99 ? "99+" : String(unreadCount)
  const label =
    unreadCount > 0
      ? \`Notifications & AI Chat (\${formattedUnread} unread)\`
      : "Notifications & AI Chat"

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="relative md:hidden"
            onClick={() => ctx?.togglePanel("notifications")}
            aria-label={label}
          >
            <BotIcon className="text-primary" />
            {unreadCount > 0 && (
              <span
                data-slot="mobile-notification-unread-badge"
                className="pointer-events-none absolute -top-1.5 -right-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground ring-2 ring-background"
              >
                {formattedUnread}
              </span>
            )}
          </Button>
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function RightActivityMobileSync({
  openMobile,
  setOpenMobile,
}: {
  openMobile: boolean
  setOpenMobile: (next: boolean) => void
}) {
  const sidebar = useSidebar()
  const prevOuterRef = React.useRef(openMobile)
  const prevInnerRef = React.useRef(sidebar.openMobile)

  React.useEffect(() => {
    if (openMobile !== prevOuterRef.current) {
      prevOuterRef.current = openMobile
      if (sidebar.openMobile !== openMobile) sidebar.setOpenMobile(openMobile)
    }
  }, [openMobile, sidebar])

  React.useEffect(() => {
    if (sidebar.openMobile !== prevInnerRef.current) {
      prevInnerRef.current = sidebar.openMobile
      if (openMobile !== sidebar.openMobile) setOpenMobile(sidebar.openMobile)
    }
  }, [sidebar.openMobile, openMobile, setOpenMobile])

  return null
}

function RightActivitySidebarInner({
  brandName,
  activePanel,
  setActivePanel,
  unreadCount,
  notificationsSlot,
  chatboxSlot,
}: {
  brandName: string
  activePanel: RightActivityPanelKind
  setActivePanel: React.Dispatch<React.SetStateAction<RightActivityPanelKind>>
  unreadCount: number
  notificationsSlot?: React.ReactNode
  chatboxSlot?: React.ReactNode
}) {
  const { open, setOpen, isMobile, openMobile, setOpenMobile } = useSidebar()
  const isExpanded = isMobile ? openMobile : open
  const formattedUnread = unreadCount > 99 ? "99+" : String(unreadCount)

  function handleToggle(target: RightActivityPanelKind) {
    if (isMobile) {
      if (openMobile && activePanel === target) setOpenMobile(false)
      else {
        setActivePanel(target)
        setOpenMobile(true)
      }
      return
    }
    if (open && activePanel === target) setOpen(false)
    else {
      setActivePanel(target)
      setOpen(true)
    }
  }

  return (
    <Sidebar side="right" variant="inset" collapsible="icon">
      <SidebarHeader className="border-b border-sidebar-border/60 group-data-[collapsible=icon]:border-transparent">
        <SidebarMenu>
          <SidebarMenuItem>
            <div className="flex items-center justify-between gap-1">
              <SidebarMenuButton
                isActive={isExpanded && activePanel === "notifications"}
                tooltip={{
                  children: unreadCount > 0 ? \`Notifications (\${formattedUnread} unread)\` : "Notifications",
                  side: "left",
                }}
                aria-label={unreadCount > 0 ? \`Notifications (\${formattedUnread} unread)\` : "Notifications"}
                onClick={() => handleToggle("notifications")}
                className="relative"
              >
                <div className="relative flex size-4 shrink-0 items-center justify-center">
                  <BellIcon className="size-4" />
                  {unreadCount > 0 && (
                    <span
                      data-slot="notification-unread-dot"
                      className="pointer-events-none absolute -top-1 -right-1 size-2 rounded-full bg-primary ring-2 ring-sidebar"
                    />
                  )}
                </div>
                <span className="font-medium">Notifications</span>
                {unreadCount > 0 && (
                  <Badge variant="default" className="ml-auto group-data-[collapsible=icon]:hidden">
                    {formattedUnread}
                  </Badge>
                )}
              </SidebarMenuButton>

              {isExpanded && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => (isMobile ? setOpenMobile(false) : setOpen(false))}
                  aria-label="Collapse right sidebar"
                  className="shrink-0 group-data-[collapsible=icon]:hidden"
                >
                  <PanelRightCloseIcon />
                </Button>
              )}
            </div>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {isExpanded && activePanel === "notifications" && (
          <ScrollArea className="min-h-0 flex-1 p-3 group-data-[collapsible=icon]:hidden">
            {notificationsSlot ?? (
              <Card size="sm" className="bg-background">
                <CardHeader>
                  <CardTitle className="text-sm">Notifications</CardTitle>
                  <CardDescription className="text-xs">
                    You are all caught up. Realtime security, workflow, and activity notifications appear here.
                  </CardDescription>
                </CardHeader>
              </Card>
            )}
          </ScrollArea>
        )}

        {isExpanded && activePanel === "ai-chat" && (
          <ScrollArea className="min-h-0 flex-1 p-3 group-data-[collapsible=icon]:hidden">
            {chatboxSlot ?? (
              <Card size="sm" className="bg-background">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <BotIcon className="size-4 shrink-0 text-primary" />
                    <span className="truncate">{brandName} AI Chat</span>
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Workspace AI Assistant chatbox is reserved here and ready to connect to your LLM provider.
                  </CardDescription>
                  <CardAction>
                    <Badge variant="secondary">Soon</Badge>
                  </CardAction>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <Textarea
                    rows={3}
                    readOnly
                    value="Ask the assistant to summarize recent activity or inspect workspace status..."
                    aria-label="AI Chat Prompt Preview"
                    className="text-xs"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="self-start"
                    onClick={() => setActivePanel("notifications")}
                  >
                    <ArrowLeftIcon data-icon="inline-start" />
                    Back to Notifications
                  </Button>
                </CardContent>
              </Card>
            )}
          </ScrollArea>
        )}
      </SidebarContent>

      {chatboxSlot ? (
        <SidebarFooter className="border-t border-sidebar-border/60 group-data-[collapsible=icon]:border-transparent">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                isActive={isExpanded && activePanel === "ai-chat"}
                tooltip={{ children: \`\${brandName} AI Chat\`, side: "left" }}
                aria-label={\`\${brandName} AI Chat\`}
                onClick={() => handleToggle("ai-chat")}
              >
                <BotIcon className="size-4 text-primary" />
                <span className="font-medium">AI Chat</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      ) : null}
    </Sidebar>
  )
}

export function RightActivitySidebarBoundary({
  brandName = ${JSON.stringify(brandTitle)},
  unreadCount = 0,
  notificationsSlot,
  chatboxSlot,
  children,
}: {
  brandName?: string
  unreadCount?: number
  notificationsSlot?: React.ReactNode
  chatboxSlot?: React.ReactNode
  children: React.ReactNode
}) {
  const [rightOpen, setRightOpen] = React.useState(false)
  const [rightOpenMobile, setRightOpenMobile] = React.useState(false)
  const [activePanel, setActivePanel] = React.useState<RightActivityPanelKind>("notifications")

  const togglePanel = React.useCallback(
    (panel: RightActivityPanelKind) => {
      const isNarrow =
        typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches
      if (isNarrow) {
        if (rightOpenMobile && activePanel === panel) setRightOpenMobile(false)
        else {
          setActivePanel(panel)
          setRightOpenMobile(true)
        }
        return
      }
      if (rightOpen && activePanel === panel) setRightOpen(false)
      else {
        setActivePanel(panel)
        setRightOpen(true)
      }
    },
    [rightOpen, rightOpenMobile, activePanel]
  )

  const ctxValue = React.useMemo<RightActivitySidebarContextValue>(
    () => ({
      open: rightOpen,
      setOpen: setRightOpen,
      openMobile: rightOpenMobile,
      setOpenMobile: setRightOpenMobile,
      activePanel,
      togglePanel,
      unreadCount,
    }),
    [rightOpen, rightOpenMobile, activePanel, togglePanel, unreadCount]
  )

  return (
    <RightActivitySidebarContext.Provider value={ctxValue}>
      {children}
      <SidebarProvider
        defaultOpen={false}
        open={rightOpen}
        onOpenChange={setRightOpen}
        cookieName="right_sidebar_state"
        keyboardShortcut={false}
        className="contents"
        style={{ "--sidebar-width": "22rem" } as React.CSSProperties}
      >
        <RightActivityMobileSync openMobile={rightOpenMobile} setOpenMobile={setRightOpenMobile} />
        <RightActivitySidebarInner
          brandName={brandName}
          activePanel={activePanel}
          setActivePanel={setActivePanel}
          unreadCount={unreadCount}
          notificationsSlot={notificationsSlot}
          chatboxSlot={chatboxSlot}
        />
      </SidebarProvider>
    </RightActivitySidebarContext.Provider>
  )
}

export function DashboardPageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string
  subtitle?: string
  actions?: React.ReactNode
}) {
  return (
    <header className="sticky top-0 z-20 flex h-14 min-h-14 shrink-0 flex-nowrap items-center justify-between gap-2 overflow-x-clip border-b bg-background/95 backdrop-blur-sm transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12 group-has-data-[collapsible=icon]/sidebar-wrapper:min-h-12 supports-backdrop-filter:bg-background/80 md:rounded-t-xl">
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden px-3 @lg/main:px-4">
        <SidebarTrigger className="-ml-1 shrink-0" />
        <Separator
          orientation="vertical"
          className="mr-1 shrink-0 data-vertical:h-4 data-vertical:self-auto @lg/main:mr-2"
        />
        <Breadcrumb className="min-w-0 flex-1 overflow-hidden">
          <BreadcrumbList className="min-w-0 flex-nowrap overflow-hidden">
            <BreadcrumbItem className="min-w-0">
              <BreadcrumbPage className="truncate">{title}</BreadcrumbPage>
            </BreadcrumbItem>
            {subtitle && (
              <>
                <BreadcrumbSeparator className="hidden @2xl/main:block portrait:hidden" />
                <BreadcrumbItem className="hidden min-w-0 @2xl/main:block portrait:hidden">
                  <BreadcrumbPage className="truncate">{subtitle}</BreadcrumbPage>
                </BreadcrumbItem>
              </>
            )}
          </BreadcrumbList>
        </Breadcrumb>
      </div>

      <div className="ml-auto flex shrink-0 flex-nowrap items-center justify-end gap-1.5 px-3 @lg/main:gap-2 @lg/main:px-4">
        {actions}
        <MobileRightActivityTrigger />
      </div>
    </header>
  )
}

export type ScaffoldRuntimeStageLabel = "LOCAL" | "DEV" | "STG" | "HOT" | "PROD"
export type ScaffoldFooterSurface = "web" | "backoffice" | "docs" | "support" | "status"

export function resolveScaffoldRuntimeStageLabel(hostname?: string): ScaffoldRuntimeStageLabel {
  const host = (hostname || "").trim().toLowerCase()
  if (host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost")) {
    return "LOCAL"
  }
  if (host.startsWith("hot.") || host.includes("-hot.")) return "HOT"
  if (host.startsWith("stg.") || host.includes("-stg.")) return "STG"
  if (host.startsWith("dev.") || host.includes("-dev.")) return "DEV"
  if (host) return "PROD"
  if (process.env.NEXT_PUBLIC_VERCEL_ENV === "preview") return "STG"
  return process.env.NODE_ENV === "production" ? "PROD" : "LOCAL"
}

const SCAFFOLD_LOCAL_SURFACE_PORTS: Record<"docs" | "support" | "status" | "backoffice", number> = {
  docs: 3002,
  support: 3003,
  status: 3004,
  backoffice: 3005,
}

export function resolveScaffoldSurfaceUrl(
  target: "docs" | "support" | "status" | "backoffice",
  pathAndHash = "/",
  stageOrHost?: string,
  explicitOrigin?: string | null
): string {
  const envOrigin =
    target === "docs"
      ? process.env.NEXT_PUBLIC_DOCS_URL
      : target === "support"
        ? process.env.NEXT_PUBLIC_SUPPORT_URL
        : target === "status"
          ? process.env.NEXT_PUBLIC_STATUS_URL
          : process.env.NEXT_PUBLIC_BACKOFFICE_URL

  const stage = resolveScaffoldRuntimeStageLabel(stageOrHost)
  let base = (explicitOrigin ?? envOrigin ?? "").trim().replace(/\\/+$/, "")

  if (!base) {
    if (stage === "LOCAL") {
      base = \`http://localhost:\${SCAFFOLD_LOCAL_SURFACE_PORTS[target]}\`
    } else {
      const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://example.com").trim()
      let rootHost = "example.com"
      let protocol = "https:"
      try {
        const parsed = new URL(appUrl)
        protocol = parsed.protocol
        rootHost = parsed.hostname.replace(/^(?:www|app|docs|support|status|backoffice)(?:-(?:dev|stg|hot))?\\./i, "")
      } catch {
        // Fall back to default host
      }
      const stageSuffix =
        stage === "DEV" ? "-dev" : stage === "STG" ? "-stg" : stage === "HOT" ? "-hot" : ""
      base = \`\${protocol}//\${target}\${stageSuffix}.\${rootHost}\`
    }
  }

  const raw = pathAndHash.trim()
  if (!raw || raw === "/") return base
  if (raw.startsWith("#")) return \`\${base}/\${raw}\`
  return \`\${base}\${raw.startsWith("/") ? raw : \`/\${raw}\`}\`
}

type FeedbackCategory = "idea" | "question" | "bug" | "praise"

const FEEDBACK_CATEGORY_OPTIONS: readonly { id: FeedbackCategory; label: string }[] = [
  { id: "idea", label: "Idea" },
  { id: "question", label: "Question" },
  { id: "bug", label: "Bug" },
  { id: "praise", label: "Praise" },
]

export interface FeedbackActionLinkProps {
  brandName?: string
  className?: string
  label?: string
  defaultEmail?: string
  surface?: string
}

export function FeedbackActionLink({
  brandName = ${JSON.stringify(brandTitle)},
  className,
  label = "Feedback",
  defaultEmail = "",
  surface = "footer",
}: FeedbackActionLinkProps) {
  const [open, setOpen] = React.useState(false)
  const [category, setCategory] = React.useState<FeedbackCategory>("idea")
  const [message, setMessage] = React.useState("")
  const [email, setEmail] = React.useState(defaultEmail)
  const [emailEdited, setEmailEdited] = React.useState(false)
  const [submitting, setSubmitting] = React.useState(false)
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null)
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null)

  const resolvedEmail = emailEdited ? email : email || defaultEmail
  const messageId = React.useId()
  const emailId = React.useId()

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = message.trim()
    if (trimmed.length < 3) {
      setErrorMsg("Please share at least a few words of feedback.")
      return
    }

    setSubmitting(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const pagePath =
        typeof window !== "undefined"
          ? \`\${window.location.pathname}\${window.location.hash}\`
          : "/"
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          category,
          message: trimmed,
          email: resolvedEmail.trim(),
          pagePath,
          surface,
        }),
      })

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
      }

      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || "Could not send feedback right now. Please try again.")
        return
      }

      setSuccessMsg(\`Thank you! Your feedback has been sent to the \${brandName} team.\`)
      setMessage("")
    } catch {
      setErrorMsg("Network error while sending feedback. Please try again.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <a
        href="#feedback"
        onClick={(event) => {
          event.preventDefault()
          setErrorMsg(null)
          setSuccessMsg(null)
          setOpen(true)
        }}
        className={cn(
          "underline-offset-4 transition-colors hover:text-foreground hover:underline",
          className
        )}
      >
        {label}
      </a>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[min(90svh,calc(100vh-2rem))] overflow-y-auto overflow-x-hidden sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-heading text-lg">
              <MessageSquareHeartIcon className="size-4 text-primary" />
              <span>Send Feedback</span>
            </DialogTitle>
            <DialogDescription>
              Tell us what you love, what felt confusing, or what you wish {brandName} could do next.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="grid gap-4">
            <div className="grid gap-2">
              <span className="text-xs font-medium text-muted-foreground">Topic</span>
              <div className="flex flex-wrap gap-2">
                {FEEDBACK_CATEGORY_OPTIONS.map((item) => (
                  <Button
                    key={item.id}
                    type="button"
                    size="sm"
                    variant={category === item.id ? "default" : "outline"}
                    onClick={() => setCategory(item.id)}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor={messageId} className="min-h-5">
                Your message
              </Label>
              <Textarea
                id={messageId}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Share your idea, question, or experience..."
                rows={4}
                maxLength={2000}
                required
              />
            </div>

            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor={emailId} className="min-h-5">
                Email
              </Label>
              <Input
                id={emailId}
                type="email"
                value={resolvedEmail}
                onChange={(event) => {
                  setEmailEdited(true)
                  setEmail(event.target.value)
                }}
                placeholder="Optional follow-up email, e.g. you@example.com"
                maxLength={254}
              />
            </div>

            {errorMsg && (
              <Alert variant="destructive">
                <AlertTitle>Could not send feedback</AlertTitle>
                <AlertDescription>{errorMsg}</AlertDescription>
              </Alert>
            )}

            {successMsg && (
              <Alert>
                <AlertTitle>Feedback sent</AlertTitle>
                <AlertDescription>{successMsg}</AlertDescription>
              </Alert>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Close
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? (
                  <Loader2Icon className="animate-spin" data-icon="inline-start" />
                ) : (
                  <SendIcon data-icon="inline-start" />
                )}
                <span>{submitting ? "Sending..." : "Send Feedback"}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

function subscribeFooterStageNoop(): () => void {
  return () => {}
}

function useScaffoldFooterStage(explicitStage?: ScaffoldRuntimeStageLabel): ScaffoldRuntimeStageLabel {
  const serverFallback = explicitStage ?? resolveScaffoldRuntimeStageLabel()
  return React.useSyncExternalStore(
    subscribeFooterStageNoop,
    () => {
      if (explicitStage) return explicitStage
      return typeof window !== "undefined"
        ? resolveScaffoldRuntimeStageLabel(window.location.hostname)
        : serverFallback
    },
    () => serverFallback
  )
}

export function SiteLegalFooter({
  brandName = ${JSON.stringify(brandTitle)},
  variant = "standalone",
  version = process.env.NEXT_PUBLIC_APP_VERSION || "v0.0.1",
  stage,
  currentSurface = "web",
  backofficeRole = null,
  backofficeUrl = null,
  docsUrl = null,
  supportUrl = null,
  statusUrl = null,
  defaultEmail = "",
  surface,
  showFeedback = true,
  showCookiePreferences = true,
  extraLinks,
  className,
}: {
  brandName?: string
  variant?: "standalone" | "dashboard"
  version?: string
  stage?: ScaffoldRuntimeStageLabel
  currentSurface?: ScaffoldFooterSurface
  backofficeRole?: string | null
  backofficeUrl?: string | null
  docsUrl?: string | null
  supportUrl?: string | null
  statusUrl?: string | null
  defaultEmail?: string
  surface?: string
  showFeedback?: boolean
  showCookiePreferences?: boolean
  extraLinks?: React.ReactNode
  className?: string
}) {
  const year = new Date().getFullYear()
  const isDashboard = variant === "dashboard"
  const resolvedStage = useScaffoldFooterStage(stage)
  const feedbackSurface = surface ?? (isDashboard ? "dashboard-footer" : "footer")
  const resolvedBackofficeHref =
    backofficeRole && currentSurface !== "backoffice" && backofficeUrl !== null
      ? backofficeUrl || resolveScaffoldSurfaceUrl("backoffice", "/", resolvedStage)
      : null
  const resolvedDocsHref =
    currentSurface !== "docs" && docsUrl !== null
      ? docsUrl || resolveScaffoldSurfaceUrl("docs", "/", resolvedStage)
      : null
  const resolvedSupportHref =
    currentSurface !== "support" && supportUrl !== null
      ? supportUrl || resolveScaffoldSurfaceUrl("support", "/", resolvedStage)
      : null
  const resolvedStatusHref =
    currentSurface !== "status" && statusUrl !== null
      ? statusUrl || resolveScaffoldSurfaceUrl("status", "/", resolvedStage)
      : null

  return (
    <footer
      className={cn(
        "mt-auto mb-(--eggy-cookie-clearance,0px) w-full shrink-0 border-t text-xs text-muted-foreground transition-[margin-bottom] duration-150",
        isDashboard ? "bg-background/60 px-4 py-3 md:rounded-b-xl" : "py-4",
        className
      )}
    >
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-x-4 gap-y-2",
          isDashboard ? "w-full" : "mx-auto w-full max-w-6xl px-4 sm:px-6"
        )}
      >
        <span>
          &copy; {year} {brandName}. All rights reserved.
          {version ? (
            <>
              {" "}
              <span className="whitespace-nowrap">&mdash; {version}</span>
            </>
          ) : null}
        </span>
        <nav aria-label="Legal and policy links" className="flex flex-wrap items-center gap-3">
          {resolvedBackofficeHref && backofficeRole ? (
            <a
              href={resolvedBackofficeHref}
              target="_blank"
              rel="noopener noreferrer"
              data-backoffice-role={backofficeRole}
              className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              Backoffice ({backofficeRole})
            </a>
          ) : null}
          {resolvedDocsHref ? (
            <a
              href={resolvedDocsHref}
              target="_blank"
              rel="noopener noreferrer"
              className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              Docs
            </a>
          ) : null}
          {resolvedSupportHref ? (
            <a
              href={resolvedSupportHref}
              target="_blank"
              rel="noopener noreferrer"
              className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              Support
            </a>
          ) : null}
          {resolvedStatusHref ? (
            <a
              href={resolvedStatusHref}
              target="_blank"
              rel="noopener noreferrer"
              className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              Status
            </a>
          ) : null}
          {extraLinks}
          <Link href="/terms" className="underline-offset-4 transition-colors hover:text-foreground hover:underline">
            Terms of Service
          </Link>
          <Link href="/privacy" className="underline-offset-4 transition-colors hover:text-foreground hover:underline">
            Privacy Policy
          </Link>
          {showFeedback ? (
            <FeedbackActionLink
              brandName={brandName}
              defaultEmail={defaultEmail}
              surface={feedbackSurface}
            />
          ) : null}
          {showCookiePreferences ? <CookiePreferencesActionLink /> : null}
        </nav>
      </div>
      {showCookiePreferences ? <CookieConsentDialog fallbackOnly /> : null}
    </footer>
  )
}

export function HistoryBackButton({ fallbackHref = "/", label = "Back" }: { fallbackHref?: string; label?: string }) {
  const router = useRouter()
  const lockRef = React.useRef(false)
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => {
        if (lockRef.current) return
        lockRef.current = true
        window.setTimeout(() => {
          lockRef.current = false
        }, 1200)
        const hasSameOriginRef =
          typeof document !== "undefined" &&
          Boolean(document.referrer) &&
          (() => {
            try {
              return new URL(document.referrer).origin === window.location.origin
            } catch {
              return false
            }
          })()
        if (hasSameOriginRef || window.history.length > 1) {
          router.back()
          return
        }
        router.push(fallbackHref)
      }}
    >
      <ArrowLeftIcon data-icon="inline-start" />
      {label}
    </Button>
  )
}

export type SocialIdentityProviderId =
  | "google"
  | "apple"
  | "microsoft"
  | "meta"
  | "github"
  | "gitlab"
  | "bitbucket"
  | "linkedin"
  | "slack"
  | "discord"
  | "x"
  | "amazon"
  | "figma"
  | "vercel"

// TRADEMARK NOTICE: Third-party brand names and vector marks below remain the
// exclusive trademarks of their respective owners and are excluded from the MIT
// source license grant. Marks are rendered strictly for nominative OAuth sign-in
// interoperability; Google renders its official 4-color "G" mark per brand rules.
const SOCIAL_PROVIDER_BRAND_PATHS: Record<SocialIdentityProviderId, string> = {
  google: "M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z",
  apple: "M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z",
  microsoft: "M2 2h9.5v9.5H2V2zm10.5 0H22v9.5h-9.5V2zM2 12.5h9.5V22H2v-9.5zm10.5 0H22V22h-9.5v-9.5z",
  meta: "M6.915 4.03c-1.968 0-3.683 1.28-4.871 3.113C.704 9.208 0 11.883 0 14.449c0 .706.07 1.369.21 1.973a6.624 6.624 0 0 0 .265.86 5.297 5.297 0 0 0 .371.761c.696 1.159 1.818 1.927 3.593 1.927 1.497 0 2.633-.671 3.965-2.444.76-1.012 1.144-1.626 2.663-4.32l.756-1.339.186-.325c.061.1.121.196.183.3l2.152 3.595c.724 1.21 1.665 2.556 2.47 3.314 1.046.987 1.992 1.22 3.06 1.22 1.075 0 1.876-.355 2.455-.843a3.743 3.743 0 0 0 .81-.973c.542-.939.861-2.127.861-3.745 0-2.72-.681-5.357-2.084-7.45-1.282-1.912-2.957-2.93-4.716-2.93-1.047 0-2.088.467-3.053 1.308-.652.57-1.257 1.29-1.82 2.05-.69-.875-1.335-1.547-1.958-2.056-1.182-.966-2.315-1.303-3.454-1.303zm10.16 2.053c1.147 0 2.188.758 2.992 1.999 1.132 1.748 1.647 4.195 1.647 6.4 0 1.548-.368 2.9-1.839 2.9-.58 0-1.027-.23-1.664-1.004-.496-.601-1.343-1.878-2.832-4.358l-.617-1.028a44.908 44.908 0 0 0-1.255-1.98c.07-.109.141-.224.211-.327 1.12-1.667 2.118-2.602 3.358-2.602zm-10.201.553c1.265 0 2.058.791 2.675 1.446.307.327.737.871 1.234 1.579l-1.02 1.566c-.757 1.163-1.882 3.017-2.837 4.338-1.191 1.649-1.81 1.817-2.486 1.817-.524 0-1.038-.237-1.383-.794-.263-.426-.464-1.13-.464-2.046 0-2.221.63-4.535 1.66-6.088.454-.687.964-1.226 1.533-1.533a2.264 2.264 0 0 1 1.088-.285z",
  github: "M12 .5C5.649.5.5 5.649.5 12c0 5.084 3.297 9.396 7.868 10.918.575.105.786-.25.786-.555 0-.274-.01-1-.016-1.963-3.2.695-3.875-1.542-3.875-1.542-.523-1.329-1.278-1.683-1.278-1.683-1.044-.714.079-.699.079-.699 1.155.081 1.763 1.186 1.763 1.186 1.026 1.759 2.693 1.251 3.349.956.104-.743.401-1.251.73-1.538-2.555-.291-5.242-1.278-5.242-5.686 0-1.256.449-2.283 1.184-3.088-.119-.29-.513-1.461.112-3.046 0 0 .966-.309 3.165 1.18A11.01 11.01 0 0 1 12 6.068c.978.005 1.963.132 2.883.388 2.197-1.489 3.161-1.18 3.161-1.18.628 1.585.234 2.756.115 3.046.737.805 1.183 1.832 1.183 3.088 0 4.419-2.692 5.392-5.255 5.677.413.356.781 1.057.781 2.131 0 1.538-.014 2.779-.014 3.157 0 .308.207.666.792.553C20.207 21.392 23.5 17.082 23.5 12 23.5 5.649 18.351.5 12 .5Z",
  gitlab: "m23.6 9.59-.03-.09-3.25-8.48a.84.84 0 0 0-.33-.4.87.87 0 0 0-.99.05.87.87 0 0 0-.29.43l-2.2 6.74H7.5l-2.2-6.74a.85.85 0 0 0-.29-.43.87.87 0 0 0-.99-.05.84.84 0 0 0-.33.4L.43 9.5l-.03.09a6.05 6.05 0 0 0 2.01 6.99l.01.01.03.02 4.96 3.72 2.46 1.86 1.5 1.13a1.01 1.01 0 0 0 1.22 0l1.5-1.13 2.46-1.86 5-3.74.01-.01a6.05 6.05 0 0 0 2.04-6.99Z",
  bitbucket: "M.778 1.213a.768.768 0 0 0-.768.892l3.263 19.81c.084.5.515.868 1.022.873H19.95a.772.772 0 0 0 .77-.646l3.27-20.03a.768.768 0 0 0-.768-.891zM14.52 15.53H9.522L8.17 8.466h7.561z",
  linkedin: "M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z",
  slack: "M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zM6.313 15.165a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313zM8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zM8.834 6.313a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312zM18.956 8.834a2.528 2.528 0 0 1 2.522-2.521A2.528 2.528 0 0 1 24 8.834a2.528 2.528 0 0 1-2.522 2.521h-2.522V8.834zM17.688 8.834a2.528 2.528 0 0 1-2.523 2.521 2.527 2.527 0 0 1-2.52-2.521V2.522A2.527 2.527 0 0 1 15.165 0a2.528 2.528 0 0 1 2.523 2.522v6.312zM15.165 18.956a2.528 2.528 0 0 1 2.523 2.522A2.528 2.528 0 0 1 15.165 24a2.527 2.527 0 0 1-2.52-2.522v-2.522h2.52zM15.165 17.688a2.527 2.527 0 0 1-2.52-2.523 2.526 2.526 0 0 1 2.52-2.52h6.313A2.527 2.527 0 0 1 24 15.165a2.528 2.528 0 0 1-2.522 2.523h-6.313z",
  discord: "M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z",
  x: "M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z",
  amazon: "M14.458 10.09c0 1.232.029 2.256-.591 3.351-.502.891-1.301 1.438-2.186 1.438-1.214 0-1.922-.924-1.922-2.292 0-2.692 2.415-3.182 4.7-3.182v.685zm3.186 7.705a.66.66 0 0 1-.753.075c-1.057-.879-1.247-1.286-1.826-2.122-1.744 1.778-2.98 2.311-5.242 2.311-2.676 0-4.756-1.651-4.756-4.957 0-2.581 1.401-4.337 3.394-5.197 1.729-.759 4.145-.896 5.998-1.105v-.412c0-.758.059-1.65-.387-2.304-.388-.588-1.132-.831-1.788-.831-1.216 0-2.301.624-2.568 1.919-.054.285-.265.567-.553.581l-3.093-.333c-.26-.058-.548-.266-.474-.66C6.065 1.787 8.936.96 11.675.96c1.491 0 3.439.397 4.616 1.525 1.491 1.391 1.348 3.245 1.348 5.266v4.769c0 1.434.595 2.063 1.155 2.838.197.275.241.606-.01.81-.625.522-1.737 1.492-2.346 2.037l.206-.41zM21.424 20.51c-2.55 1.88-6.25 2.88-9.44 2.88-4.47 0-8.49-1.65-11.53-4.4-.24-.22-.03-.51.26-.34 3.28 1.91 7.34 3.06 11.54 3.06 2.83 0 5.94-.59 8.81-1.8.43-.19.79.28.36.6zm1.07-1.22c-.32-.42-2.15-.2-2.98-.1-.25.03-.29-.19-.06-.35 1.46-1.03 3.86-.73 4.14-.39.28.35-.07 2.75-1.45 3.9-.21.18-.41.08-.32-.15.31-.78 1-2.5.67-2.91z",
  figma: "M8.5 2h3.5v7H8.5a3.5 3.5 0 1 1 0-7zm3.5 0h3.5a3.5 3.5 0 1 1 0 7H12V2zm3.5 7a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM5 12.5A3.5 3.5 0 0 1 8.5 9H12v7H8.5A3.5 3.5 0 0 1 5 12.5zm0 7A3.5 3.5 0 0 1 8.5 16H12v3.5a3.5 3.5 0 1 1-7 0z",
  vercel: "M12 1.608 24 22.392H0L12 1.608Z",
}

export function SocialProviderBrandIcon({
  provider,
  ...props
}: React.SVGProps<SVGSVGElement> & { provider: SocialIdentityProviderId }) {
  if (provider === "google") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
        <path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
        <path fill="#34A853" d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z" />
        <path fill="#FBBC05" d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z" />
        <path fill="#EA4335" d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d={SOCIAL_PROVIDER_BRAND_PATHS[provider]} />
    </svg>
  )
}

export function detectIdentityAgentPlatform(
  userAgent?: string | null
): "apple" | "microsoft" | "other" {
  if (!userAgent) return "other"
  if (/\\b(?:Windows NT|Win64|Win32|Windows Phone|Xbox)\\b/i.test(userAgent)) {
    return "microsoft"
  }
  if (/\\b(?:Android|CrOS)\\b/i.test(userAgent)) {
    return "other"
  }
  if (/\\b(?:Macintosh|Mac OS X|iPhone|iPad|iPod|AppleTV|Watch OS|visionOS)\\b/i.test(userAgent)) {
    return "apple"
  }
  return "other"
}

export function DefaultOAuthAndPasskeyButtons({
  mode = "login",
  nextQuery = "",
  visitorUserAgent,
  enableGoogle = ${params.auth.googleOAuth ? 'true' : 'false'},
  enableApple = ${params.auth.appleOAuth ? 'true' : 'false'},
  enableMicrosoft = ${params.auth.microsoftOAuth ? 'true' : 'false'},
  enableMeta = ${params.auth.metaOAuth ? 'true' : 'false'},
  enableGitHub = ${params.auth.githubOAuth ? 'true' : 'false'},
  enableGitLab = ${params.auth.gitlabOAuth ? 'true' : 'false'},
  enableBitbucket = ${params.auth.bitbucketOAuth ? 'true' : 'false'},
  enableLinkedIn = ${params.auth.linkedinOAuth ? 'true' : 'false'},
  enableSlack = ${params.auth.slackOAuth ? 'true' : 'false'},
  enableDiscord = ${params.auth.discordOAuth ? 'true' : 'false'},
  enableX = ${params.auth.xOAuth ? 'true' : 'false'},
  enableAmazon = ${params.auth.amazonOAuth ? 'true' : 'false'},
  enableFigma = ${params.auth.figmaOAuth ? 'true' : 'false'},
  enableVercel = ${params.auth.vercelOAuth ? 'true' : 'false'},
  enablePasskey = ${params.auth.passkeys ? 'true' : 'false'},
  onPasskeySignIn,
  disabled = false,
  onActionBusyChange,
}: {
  mode?: "login" | "signup"
  nextQuery?: string
  visitorUserAgent?: string | null
  enableGoogle?: boolean
  enableApple?: boolean
  enableMicrosoft?: boolean
  enableMeta?: boolean
  enableGitHub?: boolean
  enableGitLab?: boolean
  enableBitbucket?: boolean
  enableLinkedIn?: boolean
  enableSlack?: boolean
  enableDiscord?: boolean
  enableX?: boolean
  enableAmazon?: boolean
  enableFigma?: boolean
  enableVercel?: boolean
  enablePasskey?: boolean
  onPasskeySignIn?: () => Promise<void>
  disabled?: boolean
  onActionBusyChange?: (busy: boolean) => void
}) {
  const [ua, setUa] = React.useState<string | null>(visitorUserAgent ?? null)
  const [busyKey, setBusyKey] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (typeof navigator !== "undefined" && navigator.userAgent) {
      setUa(navigator.userAgent)
    }
    const resetBusy = () => {
      setBusyKey(null)
      onActionBusyChange?.(false)
    }
    window.addEventListener("pageshow", resetBusy)
    return () => window.removeEventListener("pageshow", resetBusy)
  }, [onActionBusyChange])

  const anyBusy = Boolean(disabled || busyKey)

  const agentPlatform = detectIdentityAgentPlatform(ua)
  const verb = mode === "signup" ? "Sign up" : "Sign in"
  const activeProviders: Array<{ id: SocialIdentityProviderId; label: string }> = [
    ...(enableGoogle ? [{ id: "google" as const, label: "Google" }] : []),
    ...(enableApple && agentPlatform === "apple" ? [{ id: "apple" as const, label: "Apple" }] : []),
    ...(enableMicrosoft && agentPlatform === "microsoft" ? [{ id: "microsoft" as const, label: "Microsoft" }] : []),
    ...(enableMeta ? [{ id: "meta" as const, label: "Meta" }] : []),
    ...(enableGitHub ? [{ id: "github" as const, label: "GitHub" }] : []),
    ...(enableGitLab ? [{ id: "gitlab" as const, label: "GitLab" }] : []),
    ...(enableBitbucket ? [{ id: "bitbucket" as const, label: "Bitbucket" }] : []),
    ...(enableLinkedIn ? [{ id: "linkedin" as const, label: "LinkedIn" }] : []),
    ...(enableSlack ? [{ id: "slack" as const, label: "Slack" }] : []),
    ...(enableDiscord ? [{ id: "discord" as const, label: "Discord" }] : []),
    ...(enableX ? [{ id: "x" as const, label: "X" }] : []),
    ...(enableAmazon ? [{ id: "amazon" as const, label: "Amazon" }] : []),
    ...(enableFigma ? [{ id: "figma" as const, label: "Figma" }] : []),
    ...(enableVercel ? [{ id: "vercel" as const, label: "Vercel" }] : []),
  ]

  return (
    <div className="flex flex-col gap-2.5">
      {activeProviders.map((prov, index) => (
        <Button
          key={prov.id}
          size="lg"
          variant={prov.id === "google" ? "outline" : index === 0 ? "default" : "outline"}
          className="w-full"
          disabled={anyBusy}
          nativeButton={false}
          onClick={(e) => {
            if (anyBusy) {
              e.preventDefault()
              return
            }
            setBusyKey(prov.id)
            onActionBusyChange?.(true)
          }}
          render={<a href={\`/auth/\${prov.id}\${nextQuery}\`} />}
        >
          <SocialProviderBrandIcon provider={prov.id} data-icon="inline-start" />
          {busyKey === prov.id ? \`Connecting \${prov.label}...\` : \`\${verb} with \${prov.label}\`}
        </Button>
      ))}
      {mode === "login" && enablePasskey && onPasskeySignIn && (
        <Button
          type="button"
          size="lg"
          variant="secondary"
          className="w-full"
          disabled={anyBusy}
          onClick={async () => {
            if (anyBusy) return
            setBusyKey("passkey")
            onActionBusyChange?.(true)
            try {
              await onPasskeySignIn()
            } finally {
              setBusyKey(null)
              onActionBusyChange?.(false)
            }
          }}
        >
          <FingerprintIcon data-icon="inline-start" />
          {busyKey === "passkey" ? "Waiting for Passkey..." : "Sign in with a Passkey"}
        </Button>
      )}
    </div>
  )
}

export const OFFICIAL_SOCIAL_PROVIDER_CONSOLE_LINKS: Record<
  SocialIdentityProviderId,
  { label: string; consoleUrl: string }
> = {
  google: { label: "Google", consoleUrl: "https://console.cloud.google.com/apis/credentials" },
  apple: { label: "Apple", consoleUrl: "https://developer.apple.com/account/resources/identifiers/list/serviceId" },
  microsoft: { label: "Microsoft", consoleUrl: "https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade" },
  meta: { label: "Meta", consoleUrl: "https://developers.facebook.com/apps/" },
  github: { label: "GitHub", consoleUrl: "https://github.com/settings/developers" },
  gitlab: { label: "GitLab", consoleUrl: "https://gitlab.com/-/user_settings/applications" },
  bitbucket: { label: "Bitbucket", consoleUrl: "https://support.atlassian.com/bitbucket-cloud/docs/use-oauth-on-bitbucket-cloud/" },
  linkedin: { label: "LinkedIn", consoleUrl: "https://www.linkedin.com/developers/apps" },
  slack: { label: "Slack", consoleUrl: "https://api.slack.com/apps" },
  discord: { label: "Discord", consoleUrl: "https://discord.com/developers/applications" },
  x: { label: "X", consoleUrl: "https://developer.x.com/en/portal/dashboard" },
  amazon: { label: "Amazon", consoleUrl: "https://developer.amazon.com/loginwithamazon/console/site/lwa/overview.html" },
  figma: { label: "Figma", consoleUrl: "https://www.figma.com/developers/apps" },
  vercel: { label: "Vercel", consoleUrl: "https://vercel.com/dashboard" },
}

export function SocialIdentityProvidersProfileCard({
  providers,
  appOrigin,
  onUnlinkProvider,
}: {
  providers: Array<{
    id: SocialIdentityProviderId
    configured: boolean
    connected: boolean
    accountHandle?: string | null
  }>
  appOrigin?: string
  onUnlinkProvider: (provider: SocialIdentityProviderId) => Promise<void>
}) {
  const [unlinkingId, setUnlinkingId] = React.useState<SocialIdentityProviderId | null>(null)
  const [copiedId, setCopiedId] = React.useState<SocialIdentityProviderId | null>(null)
  const resolvedOrigin =
    appOrigin ||
    (typeof window !== "undefined" ? window.location.origin : "http://localhost:3000")

  async function handleDisconnect(providerId: SocialIdentityProviderId) {
    if (unlinkingId) return
    setUnlinkingId(providerId)
    try {
      await onUnlinkProvider(providerId)
    } finally {
      setUnlinkingId(null)
    }
  }

  function handleCopyCallback(providerId: SocialIdentityProviderId) {
    const callbackUrl = \`\${resolvedOrigin.replace(/\\/+$/, "")}/auth/\${providerId}/callback\`
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(callbackUrl)
      setCopiedId(providerId)
      window.setTimeout(() => setCopiedId((prev) => (prev === providerId ? null : prev)), 1800)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Connected Social Accounts</CardTitle>
        <CardDescription>
          Zero-touch PKCE S256 &amp; auto-callback identity linking across all 14 providers.
        </CardDescription>
        <CardAction>
          <Badge variant="secondary">Auto PKCE · Auto Callback · Auto Apple ES256</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="grid min-w-0 gap-3 @xl/main:grid-cols-2">
        {providers.map((item) => {
          const meta = OFFICIAL_SOCIAL_PROVIDER_CONSOLE_LINKS[item.id]
          const isUnlinkingThis = unlinkingId === item.id
          return (
            <div
              key={item.id}
              className="flex min-w-0 flex-wrap items-center justify-between gap-2.5 rounded-lg border p-3"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-muted/40">
                  <SocialProviderBrandIcon provider={item.id} className="size-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-medium">{meta.label}</span>
                    {item.connected && <Badge variant="secondary">Connected</Badge>}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {item.connected
                      ? item.accountHandle || "Linked to your account"
                      : item.configured
                        ? \`/auth/\${item.id}/callback\`
                        : "Paste Client ID & Secret in .env"}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {item.connected ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isUnlinkingThis}
                    onClick={() => void handleDisconnect(item.id)}
                  >
                    {isUnlinkingThis ? (
                      <Loader2Icon className="animate-spin" data-icon="inline-start" />
                    ) : (
                      <UnlinkIcon data-icon="inline-start" />
                    )}
                    Disconnect
                  </Button>
                ) : item.configured ? (
                  <Button
                    size="sm"
                    variant="outline"
                    nativeButton={false}
                    render={<a href={\`/auth/\${item.id}?mode=link&next=/profile\`} />}
                  >
                    Connect
                  </Button>
                ) : (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => handleCopyCallback(item.id)}
                    >
                      {copiedId === item.id ? (
                        <CheckIcon data-icon="inline-start" />
                      ) : (
                        <CopyIcon data-icon="inline-start" />
                      )}
                      {copiedId === item.id ? "Copied" : "Callback"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      nativeButton={false}
                      render={
                        <a
                          href={meta.consoleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        />
                      }
                    >
                      Get Keys
                      <ExternalLinkIcon data-icon="inline-end" />
                    </Button>
                  </>
                )}
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

export function PostSocialSignupPasswordDialog({
  cookieName = "eggy_pw_onboarding",
  hasPassword,
  onSavePassword,
}: {
  cookieName?: string
  hasPassword: boolean
  onSavePassword: (newPassword: string) => Promise<void>
}) {
  const [providerLabel, setProviderLabel] = React.useState<string | null>(null)
  const [password, setPassword] = React.useState("")
  const [confirmPassword, setConfirmPassword] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null)
  const savingLockRef = React.useRef(false)

  const clearPromptCookie = React.useCallback(() => {
    if (typeof document === "undefined") return
    const secure =
      typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : ""
    document.cookie = \`\${cookieName}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax\${secure}\`
  }, [cookieName])

  React.useEffect(() => {
    if (hasPassword || typeof document === "undefined") return
    const prefix = \`\${cookieName}=\`
    for (const part of document.cookie.split(";")) {
      const trimmed = part.trim()
      if (trimmed.startsWith(prefix)) {
        const raw = trimmed.slice(prefix.length)
        if (raw) {
          try {
            setProviderLabel(decodeURIComponent(raw).trim() || "Social Login")
          } catch {
            setProviderLabel(raw.trim() || "Social Login")
          }
        }
        return
      }
    }
  }, [cookieName, hasPassword])

  function handleDoItLater() {
    if (savingLockRef.current || saving) return
    clearPromptCookie()
    setProviderLabel(null)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (savingLockRef.current || saving) return
    if (password.length < 8) {
      setErrorMsg("Password must be at least 8 characters.")
      return
    }
    if (password.length > 128) {
      setErrorMsg("Password cannot exceed 128 characters.")
      return
    }
    if (password !== confirmPassword) {
      setErrorMsg("Passwords do not match.")
      return
    }
    setErrorMsg(null)
    savingLockRef.current = true
    setSaving(true)
    try {
      await onSavePassword(password)
      clearPromptCookie()
      setProviderLabel(null)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not save password.")
    } finally {
      savingLockRef.current = false
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={Boolean(providerLabel && !hasPassword)}
      onOpenChange={(open) => {
        if (!open && !savingLockRef.current && !saving) {
          handleDoItLater()
        }
      }}
    >
      <DialogContent className="max-h-[min(90svh,calc(100vh-2rem))] overflow-x-hidden overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Create a Password for Your Account</DialogTitle>
          <DialogDescription>
            You signed up with {providerLabel || "Social Login"}. Add an optional password now for direct email sign-in, or do it later in Profile settings.
          </DialogDescription>
        </DialogHeader>
        <form data-eggy-submitting={saving ? "true" : undefined} onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="social-onboard-pw">New Password</FieldLabel>
            <Input
              id="social-onboard-pw"
              type="password"
              autoComplete="new-password"
              placeholder="Minimum 8 characters"
              maxLength={128}
              disabled={saving}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="social-onboard-pw-confirm">Confirm Password</FieldLabel>
            <Input
              id="social-onboard-pw-confirm"
              type="password"
              autoComplete="new-password"
              placeholder="Re-enter password"
              maxLength={128}
              disabled={saving}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </Field>
          {errorMsg && <p className="text-xs text-destructive">{errorMsg}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" disabled={saving} onClick={handleDoItLater}>
              Do It Later
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? (
                <Loader2Icon className="animate-spin" data-icon="inline-start" />
              ) : (
                <KeyRoundIcon data-icon="inline-start" />
              )}
              Save Password
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function AutoVerifyTotpCard({
  onVerifyCode,
  onCancel,
  variant = "verify",
}: {
  onVerifyCode: (sixDigitCode: string) => Promise<void>
  onCancel?: () => void
  variant?: "verify" | "enable" | "disable"
}) {
  const [code, setCode] = React.useState("")
  const [verifying, setVerifying] = React.useState(false)
  const [validationError, setValidationError] = React.useState<string | null>(null)
  const inputRef = React.useRef<HTMLInputElement | null>(null)
  const lockRef = React.useRef(false)
  const lastAutoCodeRef = React.useRef("")

  async function runVerify(targetCode: string) {
    if (lockRef.current) return
    const cleanTarget = targetCode.trim()
    const isValidLen =
      variant === "disable"
        ? /^\\d{6}$/.test(cleanTarget) || cleanTarget.replace(/[^A-Z0-9]/gi, "").length >= 8
        : /^\\d{6}$/.test(cleanTarget)
    if (!isValidLen) {
      setValidationError(
        variant === "disable"
          ? "Enter your 6-digit Authenticator code or 8-character recovery code."
          : "Enter all 6 digits from your Authenticator App."
      )
      inputRef.current?.focus()
      return
    }
    setValidationError(null)
    lockRef.current = true
    setVerifying(true)
    try {
      await onVerifyCode(cleanTarget)
    } catch (err) {
      setValidationError(
        err instanceof Error ? err.message : "Verification code was not accepted."
      )
    } finally {
      lockRef.current = false
      setVerifying(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-heading text-lg">
          {variant === "disable"
            ? "Disable Two-Factor Authentication"
            : variant === "enable"
              ? "Enable Authenticator App (2FA)"
              : "Two-Factor Authenticator"}
        </CardTitle>
        <CardDescription>
          Enter the 6-digit code from your Authenticator App. Verification starts automatically on the 6th digit.
        </CardDescription>
        <CardAction>
          <Badge variant="outline">
            <ShieldCheckIcon data-icon="inline-start" />
            6-Digit Code
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent>
        <form
          data-eggy-submitting={verifying ? "true" : undefined}
          onSubmit={(e) => {
            e.preventDefault()
            void runVerify(code)
          }}
          className={
            variant === "disable"
              ? "mx-auto inline-flex max-w-full flex-col items-stretch gap-3 text-center"
              : "flex flex-col gap-3"
          }
        >
          <Input
            ref={inputRef}
            size={variant === "disable" ? 6 : undefined}
            inputMode={variant === "disable" ? "text" : "numeric"}
            autoComplete="one-time-code"
            aria-label={
              variant === "disable"
                ? "6-Digit Authenticator or Recovery Code"
                : "6-Digit Authenticator Code"
            }
            placeholder={variant === "disable" ? "123456" : "123456"}
            maxLength={variant === "disable" ? 12 : 6}
            value={code}
            disabled={verifying}
            aria-invalid={validationError ? true : undefined}
            className={
              variant === "disable"
                ? "w-full px-3 text-center font-mono font-medium tracking-normal"
                : "h-11 w-full px-3 text-center font-mono text-lg font-semibold tracking-normal md:text-lg"
            }
            onChange={(e) => {
              const rawVal = e.target.value
              const cleaned =
                variant === "disable"
                  ? rawVal.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 12)
                  : rawVal.replace(/[^\\d]/g, "").slice(0, 6)
              setCode(cleaned)
              if (validationError) setValidationError(null)
              if (!/^\\d{6}$/.test(cleaned)) {
                lastAutoCodeRef.current = ""
                return
              }
              if (lastAutoCodeRef.current !== cleaned && !lockRef.current) {
                lastAutoCodeRef.current = cleaned
                void runVerify(cleaned)
              }
            }}
          />
          {validationError && (
            <p className="text-center text-xs text-destructive">{validationError}</p>
          )}
          <Separator className="w-full" />
          {variant === "disable" ? (
            <div className="flex w-full flex-wrap items-center justify-center gap-2">
              {onCancel && (
                <Button type="button" variant="ghost" size="sm" disabled={verifying} onClick={onCancel}>
                  Cancel
                </Button>
              )}
              <Button type="submit" variant="destructive" size="sm" disabled={verifying}>
                {verifying && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {verifying ? "Disabling 2FA..." : "Confirm Disable 2FA"}
              </Button>
            </div>
          ) : variant === "enable" ? (
            <div className="flex flex-col items-center gap-2">
              <Button type="submit" className="w-full" disabled={verifying}>
                {verifying ? (
                  <Loader2Icon data-icon="inline-start" className="animate-spin" />
                ) : (
                  <ShieldCheckIcon data-icon="inline-start" />
                )}
                {verifying ? "Verifying..." : "Verify & Enable 2FA"}
              </Button>
              {onCancel && (
                <Button type="button" variant="ghost" disabled={verifying} onClick={onCancel}>
                  Cancel
                </Button>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <Button type="submit" size="lg" className="w-full" disabled={verifying}>
                {verifying ? (
                  <Loader2Icon data-icon="inline-start" className="animate-spin" />
                ) : (
                  <SmartphoneIcon data-icon="inline-start" />
                )}
                {verifying ? "Verifying..." : "Verify 6-Digit Code"}
              </Button>
              {onCancel && (
                <Button type="button" variant="outline" size="lg" disabled={verifying} onClick={onCancel}>
                  Cancel
                </Button>
              )}
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  )
}

export interface PasskeyItemSummary {
  id: string
  name: string
  deviceType: "singleDevice" | "multiDevice"
  backedUp: boolean
  createdAt: string
}

export function PasskeysAndMfaSecurityCard({
  passkeys,
  totpEnabled,
  recoveryCodesRemaining = 0,
  freshRecoveryCodes = null,
  totpIssuer = "${brandTitle}",
  accountEmail,
  showOptionalTurnstileLink = false,
  onAddPasskey,
  onRenamePasskey,
  onRemovePasskey,
  onDismissRecoveryCodes,
}: {
  passkeys: PasskeyItemSummary[]
  totpEnabled: boolean
  recoveryCodesRemaining?: number
  freshRecoveryCodes?: string[] | null
  totpIssuer?: string
  accountEmail?: string
  showOptionalTurnstileLink?: boolean
  onAddPasskey: (label?: string) => Promise<void>
  onRenamePasskey: (id: string, nextName: string) => Promise<void>
  onRemovePasskey: (id: string) => Promise<void>
  onDismissRecoveryCodes?: () => void
}) {
  const [newLabel, setNewLabel] = React.useState("")
  const [adding, setAdding] = React.useState(false)
  const [editingId, setEditingId] = React.useState<string | null>(null)
  const [editingName, setEditingName] = React.useState("")
  const [renamingIds, setRenamingIds] = React.useState<Record<string, boolean>>({})
  const [removingIds, setRemovingIds] = React.useState<Record<string, boolean>>({})
  const [hasSavedRecoveryCodes, setHasSavedRecoveryCodes] = React.useState(false)
  const [dismissedCodesKey, setDismissedCodesKey] = React.useState<string | null>(null)
  const addingLockRef = React.useRef(false)
  const renamingLockSetRef = React.useRef<Set<string>>(new Set())
  const removingLockSetRef = React.useRef<Set<string>>(new Set())

  const activeCodesKey =
    Array.isArray(freshRecoveryCodes) && freshRecoveryCodes.length > 0
      ? freshRecoveryCodes.join("|")
      : null

  React.useEffect(() => {
    setHasSavedRecoveryCodes(false)
  }, [activeCodesKey])

  const visibleRecoveryCodes =
    activeCodesKey && activeCodesKey !== dismissedCodesKey && Array.isArray(freshRecoveryCodes)
      ? freshRecoveryCodes
      : []

  function handleDownloadRecoveryCodes() {
    if (visibleRecoveryCodes.length === 0 || typeof window === "undefined") return
    const lines = [
      \`\${totpIssuer} — 2FA Backup Recovery Codes\`,
      "===========================================",
      ...(accountEmail ? [\`Account: \${accountEmail}\`] : []),
      \`Generated: \${new Date().toISOString()}\`,
      "",
      "Store these single-use backup codes in a password manager.",
      "Each code can be used once if you lose access to your Authenticator App.",
      "",
      ...visibleRecoveryCodes.map((code, idx) => \`\${String(idx + 1).padStart(2, " ")}. \${code}\`),
      "",
    ]
    const blob = new Blob([lines.join("\\n")], { type: "text/plain;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = "2fa-recovery-codes.txt"
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    setHasSavedRecoveryCodes(true)
  }

  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle className="font-heading text-lg">
          Passkeys &amp; Two-Factor Authentication
        </CardTitle>
        <CardDescription>
          Sign in with 1 tap using Touch ID, Face ID, Windows Hello, or a security key, and protect your account with a 6-digit Authenticator App.
        </CardDescription>
        <CardAction className="flex flex-wrap items-center gap-2">
          <Badge variant={totpEnabled || passkeys.length > 0 ? "secondary" : "outline"}>
            <KeyRoundIcon data-icon="inline-start" />
            {totpEnabled
              ? \`2FA Active (\${recoveryCodesRemaining}/10 Backup Codes)\`
              : passkeys.length > 0
                ? \`\${passkeys.length} Passkey\${passkeys.length === 1 ? "" : "s"}\`
                : "100% Auto-Provisioned"}
          </Badge>
          {showOptionalTurnstileLink && (
            <Button
              size="xs"
              variant="outline"
              nativeButton={false}
              render={
                <a
                  href="https://dash.cloudflare.com/?to=/:account/turnstile"
                  target="_blank"
                  rel="noopener noreferrer"
                />
              }
            >
              Turnstile Keys
              <ExternalLinkIcon data-icon="inline-end" />
            </Button>
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {(() => {
          const anyPasskeyBusy =
            adding ||
            Object.values(renamingIds).some(Boolean) ||
            Object.values(removingIds).some(Boolean)
          return (
            <>
        <form
          data-eggy-submitting={anyPasskeyBusy ? "true" : undefined}
          onSubmit={async (e) => {
            e.preventDefault()
            if (addingLockRef.current || anyPasskeyBusy) return
            addingLockRef.current = true
            setAdding(true)
            try {
              await onAddPasskey(newLabel.trim() || undefined)
              setNewLabel("")
            } finally {
              addingLockRef.current = false
              setAdding(false)
            }
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <Input
            aria-label="Passkey label"
            placeholder="e.g. MacBook Pro Touch ID, iPhone, YubiKey"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            maxLength={64}
            disabled={anyPasskeyBusy}
            className="flex-1"
          />
          <Button type="submit" disabled={anyPasskeyBusy}>
            {adding ? (
              <Loader2Icon data-icon="inline-start" className="animate-spin" />
            ) : (
              <PlusIcon data-icon="inline-start" />
            )}
            {adding ? "Waiting for device..." : "Add Passkey"}
          </Button>
        </form>

        {visibleRecoveryCodes.length > 0 && (
          <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-medium text-foreground">
                  Save Your 10 Single-Use 2FA Backup Recovery Codes
                </span>
                <span className="text-xs text-muted-foreground">
                  Store these codes safely. Each code works once and will not be shown again.
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={anyPasskeyBusy}
                  onClick={() => {
                    void navigator.clipboard?.writeText(visibleRecoveryCodes.join("\\n"))
                    setHasSavedRecoveryCodes(true)
                  }}
                >
                  <CopyIcon data-icon="inline-start" />
                  Copy All
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={anyPasskeyBusy}
                  onClick={handleDownloadRecoveryCodes}
                >
                  <DownloadIcon data-icon="inline-start" />
                  Download .txt
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5 font-mono text-xs sm:grid-cols-5">
              {visibleRecoveryCodes.map((code) => (
                <code
                  key={code}
                  className="rounded-md border border-border bg-background px-2 py-1 text-center font-semibold tracking-wider text-foreground"
                >
                  {code}
                </code>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
              <span className="text-xs text-muted-foreground">
                Copy or download your backup codes first to unlock confirmation.
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={!hasSavedRecoveryCodes || anyPasskeyBusy}
                onClick={() => {
                  setDismissedCodesKey(activeCodesKey)
                  setHasSavedRecoveryCodes(false)
                  onDismissRecoveryCodes?.()
                }}
              >
                <CheckIcon data-icon="inline-start" />
                I&apos;ve Saved My Backup Codes
              </Button>
            </div>
          </div>
        )}

        {passkeys.length > 0 && (
          <div className="flex flex-col gap-2">
            {passkeys.map((pk) => {
              const isEditing = editingId === pk.id
              const isRenaming = Boolean(renamingIds[pk.id])
              const isRemoving = Boolean(removingIds[pk.id])
              return (
                <div
                  key={pk.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 p-3"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <FingerprintIcon className="size-4 shrink-0 text-primary" />
                    {isEditing ? (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault()
                          if (
                            renamingLockSetRef.current.has(pk.id) ||
                            anyPasskeyBusy ||
                            !editingName.trim()
                          ) {
                            return
                          }
                          renamingLockSetRef.current.add(pk.id)
                          setRenamingIds((p) => ({ ...p, [pk.id]: true }))
                          try {
                            await onRenamePasskey(pk.id, editingName.trim())
                            setEditingId(null)
                            setEditingName("")
                          } finally {
                            renamingLockSetRef.current.delete(pk.id)
                            setRenamingIds((p) => {
                              const next = { ...p }
                              delete next[pk.id]
                              return next
                            })
                          }
                        }}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <Input
                          aria-label="Edit Passkey name"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          maxLength={64}
                          disabled={anyPasskeyBusy}
                          className="h-8 max-w-xs"
                        />
                        <Button type="submit" size="sm" disabled={anyPasskeyBusy || !editingName.trim()}>
                          {isRenaming ? "Saving..." : "Save"}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={anyPasskeyBusy}
                          onClick={() => {
                            setEditingId(null)
                            setEditingName("")
                          }}
                        >
                          Cancel
                        </Button>
                      </form>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-foreground">{pk.name}</span>
                        <Badge variant="secondary">
                          {pk.deviceType === "multiDevice" ? "Synced Passkey" : "Hardware Key"}
                        </Badge>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {!isEditing && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={anyPasskeyBusy}
                        onClick={() => {
                          setEditingId(pk.id)
                          setEditingName(pk.name)
                        }}
                      >
                        <PencilIcon data-icon="inline-start" />
                        Rename
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={anyPasskeyBusy}
                      onClick={async () => {
                        if (removingLockSetRef.current.has(pk.id) || anyPasskeyBusy) {
                          return
                        }
                        removingLockSetRef.current.add(pk.id)
                        setRemovingIds((p) => ({ ...p, [pk.id]: true }))
                        try {
                          await onRemovePasskey(pk.id)
                        } finally {
                          removingLockSetRef.current.delete(pk.id)
                          setRemovingIds((p) => {
                            const next = { ...p }
                            delete next[pk.id]
                            return next
                          })
                        }
                      }}
                    >
                      <Trash2Icon data-icon="inline-start" />
                      {isRemoving ? "Removing..." : "Remove"}
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
            </>
          )
        })()}
      </CardContent>
    </Card>
  )
}

export function OptimisticSwitch({
  id,
  checked,
  disabled = false,
  ariaLabel,
  rollbackSettleMs = 160,
  onToggle,
}: {
  id?: string
  checked: boolean
  disabled?: boolean
  ariaLabel?: string
  rollbackSettleMs?: number
  onToggle: (
    nextChecked: boolean
  ) => Promise<boolean | { ok: boolean } | void>
}) {
  const [optimisticChecked, setOptimisticChecked] = React.useState<boolean | null>(null)
  const [busy, setBusy] = React.useState(false)
  const lockRef = React.useRef(false)
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)

  React.useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
      }
    }
  }, [])

  const effectiveChecked = optimisticChecked ?? checked

  async function handleChange(nextChecked: boolean) {
    if (lockRef.current || busy || disabled) return
    const previousChecked = effectiveChecked
    lockRef.current = true
    setBusy(true)
    setOptimisticChecked(nextChecked)

    let ok = true
    try {
      const result = await onToggle(nextChecked)
      if (
        result === false ||
        (typeof result === "object" && result !== null && result.ok === false)
      ) {
        ok = false
      }
    } catch {
      ok = false
    }

    if (ok) {
      setOptimisticChecked(null)
      lockRef.current = false
      setBusy(false)
      return
    }

    // Revert back to previousChecked FIRST while still disabled, then re-enable
    setOptimisticChecked(previousChecked)
    if (rollbackSettleMs > 0) {
      await new Promise<void>((resolve) => {
        timerRef.current = setTimeout(() => {
          timerRef.current = null
          resolve()
        }, rollbackSettleMs)
      })
    }
    setOptimisticChecked(null)
    lockRef.current = false
    setBusy(false)
  }

  return (
    <Switch
      id={id}
      checked={effectiveChecked}
      disabled={disabled || busy}
      aria-label={ariaLabel}
      onCheckedChange={(next) => void handleChange(next)}
    />
  )
}

export const MESSAGING_OFFICIAL_TOKEN_LINKS = [
  {
    id: "whatsapp-cloud",
    label: "Get Meta WhatsApp Token",
    url: "https://business.facebook.com/settings/system-users",
  },
  {
    id: "telegram-bot",
    label: "Open @BotFather",
    url: "https://t.me/BotFather",
  },
  {
    id: "telegram-gateway",
    label: "Get Telegram Gateway Token",
    url: "https://gateway.telegram.org/account/api",
  },
  {
    id: "twilio",
    label: "Open Twilio Console",
    url: "https://console.twilio.com",
  },
  {
    id: "zenziva",
    label: "Open Zenziva Console",
    url: "https://console.zenziva.net",
  },
] as const

export function MessagingOfficialTokenLinksBar() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {MESSAGING_OFFICIAL_TOKEN_LINKS.map((item) => (
        <Button
          key={item.id}
          size="xs"
          variant="outline"
          nativeButton={false}
          render={
            <a href={item.url} target="_blank" rel="noopener noreferrer" />
          }
        >
          {item.label}
        </Button>
      ))}
    </div>
  )
}

export const COOKIE_CONSENT_NAME = "eggy_cookie_consent"
export const COOKIE_CONSENT_MAX_AGE_SECONDS = 365 * 24 * 60 * 60
export const COOKIE_CONSENT_UPDATED_EVENT = "eggy:cookie-consent-updated"
export const COOKIE_CONSENT_OPEN_EVENT = "eggy:cookie-consent-open"

export interface ScaffoldCookieConsentPreferences {
  version: 1
  confirmed: true
  essential: true
  preferences: boolean
  analytics: boolean
  updatedAt: string
}

export function parseScaffoldCookieConsent(
  raw: string | null | undefined
): ScaffoldCookieConsentPreferences | null {
  if (!raw || typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 512) return null
  const m = /^v1\\.p([01])\\.a([01])\\.(\\d{9,12})$/.exec(trimmed)
  if (!m) return null
  const sec = Number(m[3])
  if (!Number.isSafeInteger(sec) || sec <= 0) return null
  return {
    version: 1,
    confirmed: true,
    essential: true,
    preferences: m[1] === "1",
    analytics: m[2] === "1",
    updatedAt: new Date(sec * 1000).toISOString(),
  }
}

export function readBrowserCookieConsent(): ScaffoldCookieConsentPreferences | null {
  if (typeof document === "undefined") return null
  const prefix = \`\${COOKIE_CONSENT_NAME}=\`
  for (const part of document.cookie.split(";")) {
    const trimmed = part.trim()
    if (trimmed.startsWith(prefix)) {
      return parseScaffoldCookieConsent(trimmed.slice(prefix.length))
    }
  }
  return null
}

export function isBrowserGlobalPrivacyControlEnabled(): boolean {
  if (typeof navigator === "undefined") return false
  return (
    (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true ||
    navigator.doNotTrack === "1"
  )
}

export function writeBrowserCookieConsent(input: {
  preferences: boolean
  analytics: boolean
}): ScaffoldCookieConsentPreferences {
  const now = new Date()
  const gpcHonored = isBrowserGlobalPrivacyControlEnabled()
  const saved: ScaffoldCookieConsentPreferences = {
    version: 1,
    confirmed: true,
    essential: true,
    preferences: input.preferences,
    analytics: gpcHonored ? false : input.analytics,
    updatedAt: now.toISOString(),
  }
  if (typeof document !== "undefined") {
    const val = \`v1.p\${saved.preferences ? "1" : "0"}.a\${saved.analytics ? "1" : "0"}.\${Math.floor(now.getTime() / 1000)}\`
    const secure =
      typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : ""
    document.cookie = \`\${COOKIE_CONSENT_NAME}=\${val}; Path=/; Max-Age=\${COOKIE_CONSENT_MAX_AGE_SECONDS}; SameSite=Lax\${secure}\`
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_UPDATED_EVENT, { detail: saved }))
    const origin = window.location?.origin
    if (typeof origin === "string" && origin.startsWith("http") && typeof fetch === "function") {
      void fetch("/api/cookie-consent", {
        method: "POST",
        credentials: "include",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferences: saved.preferences,
          analytics: saved.analytics,
          gpcHonored,
          surface: "web",
          updatedAt: saved.updatedAt,
        }),
      }).catch(() => undefined)
    }
  }
  return saved
}

export function openCookieConsentPreferencesDialog(): void {
  if (typeof window === "undefined") return
  window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_OPEN_EVENT))
}

export function CookiePreferencesActionLink() {
  return (
    <a
      href="#cookie-preferences"
      aria-label="Cookie preferences"
      onClick={(event) => {
        event.preventDefault()
        openCookieConsentPreferencesDialog()
      }}
      className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
    >
      Cookie
    </a>
  )
}

let activePrimaryScaffoldCookieDialogs = 0
const primaryScaffoldCookieDialogListeners = new Set<() => void>()

function subscribePrimaryScaffoldCookieDialogs(listener: () => void): () => void {
  primaryScaffoldCookieDialogListeners.add(listener)
  return () => {
    primaryScaffoldCookieDialogListeners.delete(listener)
  }
}

function getPrimaryScaffoldCookieDialogCount(): number {
  return activePrimaryScaffoldCookieDialogs
}

function notifyPrimaryScaffoldCookieDialogListeners(): void {
  for (const listener of primaryScaffoldCookieDialogListeners) {
    listener()
  }
}

export function CookieConsentDialog({
  initialConsent = null,
  surface = "landing",
  fallbackOnly = false,
}: {
  initialConsent?: ScaffoldCookieConsentPreferences | null
  surface?: "landing" | "dashboard"
  fallbackOnly?: boolean
}) {
  const primaryDialogCount = React.useSyncExternalStore(
    subscribePrimaryScaffoldCookieDialogs,
    getPrimaryScaffoldCookieDialogCount,
    () => 0
  )
  const isSuppressedFallback = fallbackOnly && primaryDialogCount > 0
  const [consent, setConsent] = React.useState<ScaffoldCookieConsentPreferences | null>(
    initialConsent
  )
  const [hydrated, setHydrated] = React.useState(false)
  const [reopened, setReopened] = React.useState(false)
  const [customizing, setCustomizing] = React.useState(false)
  const [preferencesEnabled, setPreferencesEnabled] = React.useState(
    initialConsent?.preferences ?? false
  )
  const [analyticsEnabled, setAnalyticsEnabled] = React.useState(
    initialConsent?.analytics ?? false
  )
  const [gpcHonored, setGpcHonored] = React.useState(false)

  React.useEffect(() => {
    if (fallbackOnly) return
    activePrimaryScaffoldCookieDialogs += 1
    notifyPrimaryScaffoldCookieDialogListeners()
    return () => {
      activePrimaryScaffoldCookieDialogs = Math.max(
        0,
        activePrimaryScaffoldCookieDialogs - 1
      )
      notifyPrimaryScaffoldCookieDialogListeners()
    }
  }, [fallbackOnly])

  React.useEffect(() => {
    const gpc = isBrowserGlobalPrivacyControlEnabled()
    setGpcHonored(gpc)
    const live = readBrowserCookieConsent()
    if (live) {
      setConsent(live)
      setPreferencesEnabled(live.preferences)
      setAnalyticsEnabled(gpc ? false : live.analytics)
    } else if (gpc) {
      setAnalyticsEnabled(false)
    }
    setHydrated(true)

    const onUpdated = () => {
      const next = readBrowserCookieConsent()
      if (next) {
        setConsent(next)
        setPreferencesEnabled(next.preferences)
        setAnalyticsEnabled(next.analytics)
        setReopened(false)
        setCustomizing(false)
      }
    }
    const onOpen = () => {
      const current = readBrowserCookieConsent()
      if (current) {
        setConsent(current)
        setPreferencesEnabled(current.preferences)
        setAnalyticsEnabled(current.analytics)
      }
      setCustomizing(true)
      setReopened(true)
    }
    window.addEventListener(COOKIE_CONSENT_UPDATED_EVENT, onUpdated)
    window.addEventListener(COOKIE_CONSENT_OPEN_EVENT, onOpen)
    return () => {
      window.removeEventListener(COOKIE_CONSENT_UPDATED_EVENT, onUpdated)
      window.removeEventListener(COOKIE_CONSENT_OPEN_EVENT, onOpen)
    }
  }, [])

  const needsInitialConfirmation = consent === null
  const isOpen =
    !isSuppressedFallback &&
    hydrated &&
    (fallbackOnly ? reopened : needsInitialConfirmation || reopened)

  React.useEffect(() => {
    if (typeof document === "undefined" || isSuppressedFallback) return
    const root = document.documentElement
    if (isOpen) {
      root.style.setProperty("--eggy-cookie-clearance", customizing ? "26rem" : "16rem")
    } else {
      root.style.removeProperty("--eggy-cookie-clearance")
    }
    return () => {
      root.style.removeProperty("--eggy-cookie-clearance")
    }
  }, [customizing, isOpen, isSuppressedFallback])

  if (!isOpen) return null

  function save(preferences: boolean, analytics: boolean) {
    const saved = writeBrowserCookieConsent({ preferences, analytics })
    setConsent(saved)
    setPreferencesEnabled(saved.preferences)
    setAnalyticsEnabled(saved.analytics)
    setReopened(false)
    setCustomizing(false)
  }

  return (
    <Dialog
      open={isOpen}
      modal={false}
      disablePointerDismissal
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setReopened(false)
          setCustomizing(false)
        }
      }}
    >
      <DialogContent
        showOverlay={false}
        showCloseButton
        data-surface={surface}
        data-position="bottom-right"
        data-blocking="false"
        data-slot="cookie-consent-dialog"
        className="top-auto right-4 bottom-4 left-auto max-h-[85svh] w-[calc(100%-2rem)] max-w-md translate-x-0 translate-y-0 gap-4 overflow-x-hidden overflow-y-auto p-5 shadow-2xl ring-1 ring-border sm:right-6 sm:bottom-6"
      >
        <DialogHeader className="gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex size-7 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <CookieIcon className="size-4" />
              </div>
              <DialogTitle>Cookie Confirmation</DialogTitle>
            </div>
            <Badge variant="secondary">
              <ShieldCheckIcon data-icon="inline-start" />
              {gpcHonored ? "Sec-GPC Honored" : "Privacy First"}
            </Badge>
          </div>
          <DialogDescription className="text-xs leading-relaxed">
            We use essential cookies to keep your sign-in session and security protections active, plus optional preference and privacy-safe analytics cookies to improve your experience. Read our{" "}
            <Link href="/privacy" className="font-medium text-foreground">
              Privacy Policy
            </Link>
            .
          </DialogDescription>
        </DialogHeader>

        {customizing && (
          <div className="flex flex-col gap-3 rounded-2xl border border-border bg-muted/30 p-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-medium text-foreground">
                    Essential &amp; Security
                  </span>
                  <Badge variant="outline">Always Active</Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  Required for sign-in sessions, CSRF protection, and bot defense.
                </p>
              </div>
              <Switch size="sm" checked disabled aria-label="Essential cookies (always active)" />
            </div>
            <Separator />
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-medium text-foreground">Workspace Preferences</span>
                <p className="text-xs text-muted-foreground">
                  Remembers your active workspace view, theme, and layout settings.
                </p>
              </div>
              <Switch
                size="sm"
                checked={preferencesEnabled}
                onCheckedChange={(v) => setPreferencesEnabled(Boolean(v))}
                aria-label="Workspace preference cookies"
              />
            </div>
            <Separator />
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-medium text-foreground">Privacy-Safe Analytics</span>
                <p className="text-xs text-muted-foreground">
                  Anonymous reliability metrics with zero personal data tracking.
                </p>
              </div>
              <Switch
                size="sm"
                checked={gpcHonored ? false : analyticsEnabled}
                disabled={gpcHonored}
                onCheckedChange={(v) => setAnalyticsEnabled(Boolean(v))}
                aria-label="Privacy-safe analytics cookies"
              />
            </div>
          </div>
        )}

        <DialogFooter className="sm:flex-wrap">
          {customizing ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (fallbackOnly || (reopened && !needsInitialConfirmation)) {
                    setReopened(false)
                    setCustomizing(false)
                  } else {
                    setCustomizing(false)
                  }
                }}
              >
                {fallbackOnly || (reopened && !needsInitialConfirmation)
                  ? "Cancel"
                  : "Back"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => save(preferencesEnabled, gpcHonored ? false : analyticsEnabled)}
              >
                Save Preferences
              </Button>
              <Button type="button" size="sm" onClick={() => save(true, !gpcHonored)}>
                <CheckIcon data-icon="inline-start" />
                Accept All
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setCustomizing(true)}
              >
                <SlidersHorizontalIcon data-icon="inline-start" />
                Customize
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => save(false, false)}
              >
                Essential Only
              </Button>
              <Button type="button" size="sm" onClick={() => save(true, !gpcHonored)}>
                <CheckIcon data-icon="inline-start" />
                Accept Cookies
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
`
}
