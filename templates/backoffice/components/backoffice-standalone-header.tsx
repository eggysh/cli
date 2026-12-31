/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
"use client"

import * as React from 'react'
import { Moon, Sun } from 'lucide-react'
import { Button } from '@workspace/ui/components/button'
import { resolveMainLandingUrl, SITE_NAME } from '@/lib/site-config'

export function BackofficeStandaloneHeader() {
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

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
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
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Toggle color theme"
          onClick={toggleTheme}
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </div>
    </header>
  )
}
