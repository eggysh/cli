/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
export type RuntimeStageLabel = 'LOCAL' | 'DEV' | 'STG' | 'HOT' | 'PROD'

export const BRAND_NAME = "__EGGY_BO_BRAND_NAME__"
export const SITE_NAME = "__EGGY_BO_SITE_NAME__"
export const APP_VERSION = (
  process.env.NEXT_PUBLIC_APP_VERSION ||
  process.env.APP_VERSION ||
  'v0.0.1'
).trim()

export const BACKOFFICE_DEFAULT_LOGIN_METHODS = [
  'passkey',
  'google',
  'email-password',
] as const

export function resolveRuntimeStageLabel(host?: string | null): RuntimeStageLabel {
  const rawHost = String(host ?? '').trim().toLowerCase()
  const rawEnv = String(
    process.env.APP_ENV || process.env.NEXT_PUBLIC_APP_ENV || process.env.NODE_ENV || 'development'
  )
    .trim()
    .toLowerCase()
  if (rawHost.includes('localhost') || rawHost.includes('127.0.0.1') || rawEnv === 'development') {
    return 'LOCAL'
  }
  if (rawHost.includes('-dev.') || rawHost.startsWith('dev.') || rawEnv === 'dev') return 'DEV'
  if (rawHost.includes('-stg.') || rawHost.startsWith('stg.') || rawEnv === 'staging') return 'STG'
  if (rawHost.includes('-hot.') || rawHost.startsWith('hot.') || rawEnv === 'hotfix') return 'HOT'
  return 'PROD'
}

export function resolveBackofficeOrigin(): string {
  const configured = String(
    process.env.NEXT_PUBLIC_BACKOFFICE_URL || process.env.BACKOFFICE_URL || ''
  ).trim()
  if (configured.startsWith('https://') || configured.startsWith('http://')) {
    return configured.replace(/\/+$/, '')
  }
  return "__EGGY_BO_ORIGIN__"
}

export function sanitizeRelativeCallbackPath(raw: unknown): string {
  if (typeof raw !== 'string') return '/'
  const trimmed = raw.trim()
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /[\r\n\0]/.test(trimmed)
  ) {
    return '/'
  }
  return trimmed
}

/**
 * Top-left Brand Mark click ALWAYS navigates to the main application Landing Page.
 */
export function resolveMainLandingUrl(): string {
  const configured = String(
    process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || ''
  ).trim()
  if (configured.startsWith('https://') || configured.startsWith('http://')) {
    return configured.replace(/\/+$/, '')
  }
  return "__EGGY_BO_PROD_ORIGIN__"
}

function resolveSiblingSurfaceOrigin(
  surface: 'docs' | 'support' | 'status',
  explicitEnv: string | undefined,
  localPort: number,
  stageOrHost?: RuntimeStageLabel | string
): string {
  const configured = String(explicitEnv ?? '').trim()
  if (configured.startsWith('https://') || configured.startsWith('http://')) {
    return configured.replace(/\/+$/, '')
  }
  const stage =
    stageOrHost === 'LOCAL' ||
    stageOrHost === 'DEV' ||
    stageOrHost === 'STG' ||
    stageOrHost === 'HOT' ||
    stageOrHost === 'PROD'
      ? stageOrHost
      : resolveRuntimeStageLabel(stageOrHost)
  if (stage === 'LOCAL') {
    return `http://localhost:${localPort}`
  }
  try {
    const main = new URL("__EGGY_BO_PROD_ORIGIN__")
    const rootHost = main.hostname.replace(/^(?:www|app|docs|support|status|backoffice)(?:-(?:dev|stg|hot))?\./i, '')
    const stageSuffix =
      stage === 'DEV' ? '-dev' : stage === 'STG' ? '-stg' : stage === 'HOT' ? '-hot' : ''
    return `${main.protocol}//${surface}${stageSuffix}.${rootHost}`
  } catch {
    return `http://localhost:${localPort}`
  }
}

function joinSurfacePath(origin: string, pathAndHash = '/'): string {
  const raw = String(pathAndHash ?? '').trim()
  if (!raw || raw === '/') return origin
  if (raw.startsWith('#')) return `${origin}/${raw}`
  return `${origin}${raw.startsWith('/') ? raw : `/${raw}`}`
}

export function resolveDocsUrl(
  pathAndHash = '/',
  stageOrHost?: RuntimeStageLabel | string
): string {
  return joinSurfacePath(
    resolveSiblingSurfaceOrigin(
      'docs',
      process.env.NEXT_PUBLIC_DOCS_URL || process.env.DOCS_URL,
      3002,
      stageOrHost
    ),
    pathAndHash
  )
}

export function resolveSupportUrl(
  pathAndHash = '/',
  stageOrHost?: RuntimeStageLabel | string
): string {
  return joinSurfacePath(
    resolveSiblingSurfaceOrigin(
      'support',
      process.env.NEXT_PUBLIC_SUPPORT_URL || process.env.SUPPORT_URL,
      3003,
      stageOrHost
    ),
    pathAndHash
  )
}

export function resolveStatusUrl(
  pathAndHash = '/',
  stageOrHost?: RuntimeStageLabel | string
): string {
  return joinSurfacePath(
    resolveSiblingSurfaceOrigin(
      'status',
      process.env.NEXT_PUBLIC_STATUS_URL || process.env.STATUS_URL,
      3004,
      stageOrHost
    ),
    pathAndHash
  )
}
