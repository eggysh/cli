/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import type { Metadata, Viewport } from 'next'
import { JetBrains_Mono, Outfit } from 'next/font/google'
import '@workspace/ui/globals.css'
import { resolveBackofficeOrigin, SITE_NAME } from '@/lib/site-config'

const fontSans = Outfit({ subsets: ['latin'], display: 'swap', variable: '--font-sans' })
const fontMono = JetBrains_Mono({ subsets: ['latin'], display: 'swap', variable: '--font-mono' })

export const metadata: Metadata = {
  metadataBase: new URL(resolveBackofficeOrigin()),
  title: {
    default: SITE_NAME,
    template: `%s | ${SITE_NAME}`,
  },
  description: "__EGGY_BO_LAYOUT_DESC__",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false },
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="__EGGY_BO_HTML_CLASS__" suppressHydrationWarning>
      <body className={`${fontSans.variable} ${fontMono.variable} min-h-svh bg-background font-sans text-foreground antialiased has-data-[variant=inset]:bg-sidebar`}>
        {children}
      </body>
    </html>
  )
}
