/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import * as React from 'react'
import Link from 'next/link'
import { Badge } from '@workspace/ui/components/badge'
import { Button } from '@workspace/ui/components/button'
import { Dialog, DialogContent, DialogTitle } from '@workspace/ui/components/dialog'
import { Label } from '@workspace/ui/components/label'
import { Switch } from '@workspace/ui/components/switch'
import { cn } from '@workspace/ui/lib/utils'
import { FeedbackActionLink } from '@/components/feedback-action-dialog'
import {
  APP_VERSION,
  SITE_NAME,
  type RuntimeStageLabel,
} from '@/lib/site-config'

export interface SiteLegalFooterProps {
  variant?: 'standalone' | 'dashboard'
  stage?: RuntimeStageLabel
  stageLabel?: RuntimeStageLabel
  defaultEmail?: string
  surface?:
    | 'backoffice-console'
    | 'backoffice-footer'
    | 'backoffice-legal'
    | 'backoffice-error'
  className?: string
}

export function SiteLegalFooter({
  variant = 'standalone',
  defaultEmail = '',
  surface,
  className,
}: SiteLegalFooterProps) {
  const year = new Date().getFullYear()
  const isDashboard = variant === 'dashboard'
  const resolvedSurface =
    surface ?? (isDashboard ? 'backoffice-console' : 'backoffice-footer')
  const [cookieOpen, setCookieOpen] = React.useState(false)
  const [preferencesEnabled, setPreferencesEnabled] = React.useState(false)
  const [gpcHonored, setGpcHonored] = React.useState(false)

  React.useEffect(() => {
    if (typeof navigator !== 'undefined' && (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true) {
      setGpcHonored(true)
      setPreferencesEnabled(false)
    }
  }, [])

  React.useEffect(() => {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    if (cookieOpen) {
      root.style.setProperty('--eggy-cookie-clearance', '16rem')
    } else {
      root.style.removeProperty('--eggy-cookie-clearance')
    }
    return () => {
      root.style.removeProperty('--eggy-cookie-clearance')
    }
  }, [cookieOpen])

  function saveCookieChoice(preferences: boolean) {
    const allowedPreferences = gpcHonored ? false : preferences
    if (typeof document !== 'undefined') {
      const val = `v1.p${allowedPreferences ? '1' : '0'}.a0.${Math.floor(Date.now() / 1000)}`
      const secure =
        typeof window !== 'undefined' && window.location.protocol === 'https:'
          ? '; Secure'
          : ''
      document.cookie = `eggy_cookie_consent=${val}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`
    }
    setPreferencesEnabled(allowedPreferences)
    setCookieOpen(false)
  }

  return (
    <footer
      className={cn(
        'mt-auto mb-(--eggy-cookie-clearance,0px) w-full shrink-0 border-t text-xs text-muted-foreground transition-[margin-bottom] duration-150',
        isDashboard ? 'bg-background/60 px-4 py-3 md:rounded-b-xl' : 'py-4',
        className
      )}
    >
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-x-4 gap-y-2',
          isDashboard ? 'w-full' : 'mx-auto w-full max-w-6xl px-4 sm:px-6'
        )}
      >
        <span>
          &copy; {year} {SITE_NAME}. All rights reserved.{' '}
          <span className="whitespace-nowrap">&mdash; {APP_VERSION}</span>
        </span>
        <nav aria-label="Legal" className="flex flex-wrap items-center gap-3">
          <Link
            href="/terms"
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            Terms of Service
          </Link>
          <Link
            href="/privacy"
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            Privacy Policy
          </Link>
          <FeedbackActionLink
            defaultEmail={defaultEmail}
            surface={resolvedSurface}
          />
          <a
            href="#cookie-preferences"
            aria-label="Cookie preferences"
            onClick={(event: React.MouseEvent<HTMLAnchorElement>) => {
              event.preventDefault()
              setCookieOpen(true)
            }}
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            Cookie
          </a>
        </nav>
      </div>
      <Dialog open={cookieOpen} onOpenChange={setCookieOpen} modal={false}>
        <DialogContent
          className="fixed top-auto right-4 bottom-4 left-auto z-40 w-full max-w-sm translate-x-0 translate-y-0 rounded-2xl border border-border bg-popover p-4 text-xs text-popover-foreground shadow-lg sm:right-6 sm:bottom-6"
        >
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <DialogTitle className="text-xs font-medium text-foreground">Cookie Confirmation</DialogTitle>
              <Badge variant="secondary">{gpcHonored ? 'Sec-GPC Honored' : 'Privacy First'}</Badge>
            </div>
            <p className="text-muted-foreground">
              Strictly necessary session cookies stay active for security. Optional UI preferences default to off.
            </p>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-2">
              <Label htmlFor="cookie-ui-preferences" className="text-xs text-foreground">
                Optional UI preferences
              </Label>
              <Switch
                id="cookie-ui-preferences"
                checked={gpcHonored ? false : preferencesEnabled}
                disabled={gpcHonored}
                onCheckedChange={(checked: boolean) => setPreferencesEnabled(checked)}
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setCookieOpen(false)}>
                Cancel
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => saveCookieChoice(false)}>
                Essential Only
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => saveCookieChoice(preferencesEnabled)}
              >
                Save Preferences
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </footer>
  )
}
