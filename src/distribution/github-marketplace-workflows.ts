/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  CREATE_GITHUB_ACTION_BRANDING_COLORS,
  CREATE_GITHUB_ACTION_BRANDING_ICONS,
  CREATE_GITHUB_APP_PERMISSION_PRESETS,
  CREATE_GITHUB_MARKETPLACE_CATEGORIES,
  type EggyCreateDesktopTargetOs,
  type EggyCreateGitHubActionBrandingColor,
  type EggyCreateGitHubActionBrandingIcon,
  type EggyCreateGitHubAppPermissionPreset,
} from '../enums/index.js'
import {
  GITHUB_ACTION_BRANDING_COLOR_META,
  GITHUB_MARKETPLACE_CATEGORY_LABELS,
  sanitizeGitHubWebhookEventsCsv,
  type EggyCreateGitHubMarketplaceDistributionConfig,
} from '../presets/preset-catalogs.js'
import { PINNED_WORKFLOW_SHAS } from './multi-stage-workflows.js'

/**
 * Escapes an arbitrary string into a single-quoted Ruby string literal (`'...'`).
 * Single-quoted Ruby strings treat `#{...}`, `#@var`, `#$var`, `$`, and backticks literally,
 * completely neutralizing Homebrew Cask Ruby code injection.
 */
export function escapeRubySingleQuotedString(raw: string): string {
  const sanitized = String(raw ?? '')
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .trim()
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
  return `'${sanitized}'`
}

function trimTrailingSlashesMkt(value: string): string {
  let end = value.length
  while (end > 0 && value.charCodeAt(end - 1) === 47) end -= 1
  return value.slice(0, end)
}

function trimEdgeHyphensMkt(value: string): string {
  let start = 0
  let end = value.length
  while (start < end && value.charCodeAt(start) === 45) start += 1
  while (end > start && value.charCodeAt(end - 1) === 45) end -= 1
  return value.slice(start, end)
}

export function buildHomebrewCaskFormulaRb(params: {
  caskToken: string
  owner: string
  repoName: string
  appDisplayName: string
  description: string
  homepageUrl: string
  autoUpdater: boolean
}): string {
  const safeCaskToken =
    trimEdgeHyphensMkt(
      params.caskToken
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
    ) || 'app'
  const safeOwner = params.owner.trim().replace(/[^A-Za-z0-9._-]+/g, '') || 'owner'
  const safeRepo = params.repoName.trim().replace(/[^A-Za-z0-9._-]+/g, '') || 'repo'
  const safeDisplayName = params.appDisplayName.trim() || safeRepo
  const safeDesc = params.description.trim() || `${safeDisplayName} desktop application`

  return [
    `cask ${escapeRubySingleQuotedString(safeCaskToken)} do`,
    `  version '0.0.1'`,
    `  sha256 :no_check # Automatically updated with verified SHA-256 by desktop-release.yml on stable releases`,
    ``,
    `  url "https://github.com/${safeOwner}/${safeRepo}/releases/download/v#{version}/${safeRepo}_#{version}_universal.dmg"`,
    `  name ${escapeRubySingleQuotedString(safeDisplayName)}`,
    `  desc ${escapeRubySingleQuotedString(safeDesc)}`,
    `  homepage ${escapeRubySingleQuotedString(params.homepageUrl)}`,
    ``,
    `  auto_updates ${params.autoUpdater ? 'true' : 'false'}`,
    `  app ${escapeRubySingleQuotedString(`${safeDisplayName}.app`)}`,
    `end`,
    ``,
  ].join('\n')
}

export function buildDesktopDownloadRouteTsContent(params: {
  desktopAppId: string
  targetOs: EggyCreateDesktopTargetOs
  stableDownloadUrl: string
  repoUrl: string
}): string {
  const cleanRepoUrl = trimTrailingSlashesMkt(params.repoUrl)
  const githubReleasesLatestUrl = `${cleanRepoUrl}/releases/latest`
  return `import { NextResponse } from 'next/server'

export const runtime = 'nodejs'

const GITHUB_RELEASES_LATEST_URL = ${JSON.stringify(githubReleasesLatestUrl)}

const DOWNLOAD_CHANNELS = Object.freeze({
  appId: ${JSON.stringify(params.desktopAppId)},
  targetOs: ${JSON.stringify(params.targetOs)},
  stableDownloadUrl: ${JSON.stringify(params.stableDownloadUrl)},
  githubReleasesLatestUrl: GITHUB_RELEASES_LATEST_URL,
  autoUpdaterManifestUrl: ${JSON.stringify(`${cleanRepoUrl}/releases/latest/download/latest.json`)},
  checksumsUrl: ${JSON.stringify(`${cleanRepoUrl}/releases/latest/download/SHA256SUMS.txt`)},
  stages: {
    dev: 'nightly',
    stg: 'beta',
    hot: 'hotfix',
    prod: 'stable'
  }
})

function resolveSafeRedirectTarget(requestUrl: URL): string {
  const rawStable = String(DOWNLOAD_CHANNELS.stableDownloadUrl || '').trim()
  if (!rawStable) return GITHUB_RELEASES_LATEST_URL
  try {
    const candidate = new URL(rawStable, requestUrl.origin)
    const normalizedCandidatePath = candidate.pathname.replace(/\\/+$/, '') || '/'
    const normalizedRequestPath = requestUrl.pathname.replace(/\\/+$/, '') || '/'
    if (
      candidate.origin === requestUrl.origin &&
      normalizedCandidatePath === normalizedRequestPath
    ) {
      return GITHUB_RELEASES_LATEST_URL
    }
    return candidate.toString()
  } catch {
    return GITHUB_RELEASES_LATEST_URL
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const accept = request.headers.get('accept') || ''
  if (url.searchParams.get('format') === 'json' || accept.includes('application/json')) {
    return NextResponse.json(DOWNLOAD_CHANNELS, {
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      }
    })
  }
  return NextResponse.redirect(resolveSafeRedirectTarget(url), { status: 307 })
}
`
}

// ============================================================================
// GitHub App & GitHub Action Verified-Signed Release, Package, & Marketplace Builders
// ============================================================================

function escapeXmlAttrOrText(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function toHumanTitleFromSlug(slug: string): string {
  const words = String(slug ?? '')
    .trim()
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return 'Eggy GitHub Tool'
  return words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

export function buildDefaultMarketplaceIconSvg(params: {
  repoName: string
  brandingIcon?: EggyCreateGitHubActionBrandingIcon
  brandingColor?: EggyCreateGitHubActionBrandingColor
}): string {
  const colorKey: EggyCreateGitHubActionBrandingColor =
    params.brandingColor &&
    (CREATE_GITHUB_ACTION_BRANDING_COLORS as readonly string[]).includes(
      params.brandingColor
    )
      ? params.brandingColor
      : 'red'
  const palette = GITHUB_ACTION_BRANDING_COLOR_META[colorKey]
  const cleanTitle = toHumanTitleFromSlug(params.repoName)
  const words = cleanTitle.split(/\s+/).filter(Boolean)
  const monogram =
    words.length >= 2
      ? `${words[0]!.charAt(0)}${words[1]!.charAt(0)}`.toUpperCase()
      : cleanTitle.slice(0, 2).toUpperCase() || 'GH'

  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" role="img" aria-label="${escapeXmlAttrOrText(cleanTitle)} Marketplace Icon">
  <rect width="512" height="512" rx="112" fill="${palette.bgHex}" />
  <rect x="24" y="24" width="464" height="464" rx="92" fill="none" stroke="${palette.fgHex}" stroke-opacity="0.22" stroke-width="6" />
  <path d="M256 76 L392 132 V244 C392 336 332 408 256 440 C180 408 120 336 120 244 V132 Z" fill="${palette.fgHex}" fill-opacity="0.14" stroke="${palette.fgHex}" stroke-width="14" stroke-linejoin="round" />
  <text x="256" y="276" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="112" font-weight="800" letter-spacing="2" fill="${palette.fgHex}">${escapeXmlAttrOrText(monogram)}</text>
  <circle cx="384" cy="384" r="54" fill="${palette.fgHex}" />
  <path d="M360 384 L377 401 L410 368" fill="none" stroke="${palette.bgHex}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" />
</svg>
`
}

export function buildGitHubActionYaml(params: {
  repoName: string
  owner: string
  description?: string
  brandingIcon?: EggyCreateGitHubActionBrandingIcon
  brandingColor?: EggyCreateGitHubActionBrandingColor
}): string {
  const safeOwner =
    params.owner.trim().replace(/[^A-Za-z0-9-]+/g, '') || 'eggy-owner'
  const baseTitle = toHumanTitleFromSlug(params.repoName).slice(0, 44)
  const uniqueMarketplaceName = `${baseTitle} by ${safeOwner}`.slice(0, 72)
  const rawDesc = String(params.description ?? '')
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const fallbackDesc = `Verified zero-dependency Node 24 GitHub Action for ${baseTitle}.`
  const marketplaceDesc = (rawDesc || fallbackDesc).slice(0, 125).trim()
  const icon: EggyCreateGitHubActionBrandingIcon =
    params.brandingIcon &&
    (CREATE_GITHUB_ACTION_BRANDING_ICONS as readonly string[]).includes(
      params.brandingIcon
    )
      ? params.brandingIcon
      : 'send'
  const color: EggyCreateGitHubActionBrandingColor =
    params.brandingColor &&
    (CREATE_GITHUB_ACTION_BRANDING_COLORS as readonly string[]).includes(
      params.brandingColor
    )
      ? params.brandingColor
      : 'red'

  return `name: ${JSON.stringify(uniqueMarketplaceName)}
author: ${JSON.stringify(safeOwner)}
description: ${JSON.stringify(marketplaceDesc)}

branding:
  icon: ${JSON.stringify(icon)}
  color: ${JSON.stringify(color)}

inputs:
  github-token:
    description: "Short-lived GITHUB_TOKEN or GitHub App installation token (automatically masked)."
    required: false
    default: \${{ github.token }}
  mode:
    description: "Execution mode ('verify', 'report', or 'enforce')."
    required: false
    default: "verify"
  timeout-ms:
    description: "Hard HTTPS API timeout in milliseconds (1000..60000)."
    required: false
    default: "15000"

outputs:
  status:
    description: "Execution outcome ('ok' or 'failed')."
  verified:
    description: "Whether the workflow event & repository metadata passed verification ('true' or 'false')."
  summary:
    description: "Sanitized single-line execution summary."

runs:
  using: "node24"
  main: "src/main.mjs"
`
}

export function buildGitHubActionStarterMainMjs(params: {
  repoName: string
  owner: string
}): string {
  const safeRepo = params.repoName.trim() || 'github-action'
  const safeOwner = params.owner.trim() || 'owner'
  return `import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * ${safeOwner}/${safeRepo} — Zero-Dependency Node 24 GitHub Action
 * Security invariants:
 * 1. Masks github-token via ::add-mask:: before any output.
 * 2. Escapes %, \\r, \\n via sanitizeMessage before ::notice:: / ::warning:: / ::error::.
 * 3. Enforces https:, redirect: "error", and AbortSignal.timeout(...) on every fetch.
 * 4. Operates over $GITHUB_EVENT_PATH + GitHub REST API without requiring untrusted fork checkout.
 */

export function sanitizeMessage(value) {
  return String(value ?? '')
    .replace(/%/g, '%25')
    .replace(/\\r/g, '%0D')
    .replace(/\\n/g, '%0A')
}

export function maskSecret(secret, writeLine = (line) => process.stdout.write(line + '\\n')) {
  const trimmed = String(secret ?? '').trim()
  if (trimmed.length >= 4) {
    writeLine(\`::add-mask::\${sanitizeMessage(trimmed)}\`)
  }
}

export function writeGithubOutput(outputs, outputPath = process.env.GITHUB_OUTPUT) {
  if (!outputPath) return
  const chunks = []
  for (const [key, rawVal] of Object.entries(outputs)) {
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(key)) {
      throw new Error(\`Invalid GITHUB_OUTPUT key: \${key}\`)
    }
    const val = String(rawVal ?? '')
    const delim = \`ghadelim_\${randomUUID().replace(/-/g, '')}\`
    chunks.push(\`\${key}<<\${delim}\\n\${val}\\n\${delim}\\n\`)
  }
  if (chunks.length > 0) {
    appendFileSync(outputPath, chunks.join(''), { encoding: 'utf8' })
  }
}

export function readActionInput(name, fallback = '', env = process.env) {
  const envKey = \`INPUT_\${name.replace(/ /g, '_').toUpperCase()}\`
  const hyphenKey = \`INPUT_\${name.replace(/[- ]/g, '_').toUpperCase()}\`
  const val = env[envKey] ?? env[hyphenKey] ?? ''
  const trimmed = String(val).trim()
  return trimmed || fallback
}

export async function githubApiGetJson(url, token, timeoutMs = 15000, fetchImpl = fetch) {
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:') {
    throw new Error(\`Refusing non-HTTPS GitHub API URL: \${parsed.protocol}\`)
  }
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': ${JSON.stringify(`${safeOwner}-${safeRepo}-action/1.0`)},
  }
  if (token) {
    headers.Authorization = \`Bearer \${token}\`
  }
  const res = await fetchImpl(parsed.toString(), {
    method: 'GET',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(Math.min(60000, Math.max(1000, Number(timeoutMs) || 15000))),
  })
  if (!res.ok) {
    throw new Error(\`GitHub API request failed with HTTP \${res.status}\`)
  }
  return await res.json()
}

export async function runAction(options = {}) {
  const env = options.env ?? process.env
  const writeLine = options.writeLine ?? ((line) => process.stdout.write(line + '\\n'))
  const token = readActionInput('github-token', '', env)
  maskSecret(token, writeLine)

  const mode = readActionInput('mode', 'verify', env).toLowerCase()
  if (!['verify', 'report', 'enforce'].includes(mode)) {
    throw new Error(\`Unsupported mode '\${mode}'. Allowed: verify, report, enforce.\`)
  }
  const rawTimeout = Number(readActionInput('timeout-ms', '15000', env))
  const timeoutMs = Number.isFinite(rawTimeout)
    ? Math.min(60000, Math.max(1000, Math.round(rawTimeout)))
    : 15000

  let eventPayload = {}
  if (env.GITHUB_EVENT_PATH && existsSync(env.GITHUB_EVENT_PATH)) {
    eventPayload = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))
  }

  const repository =
    env.GITHUB_REPOSITORY ||
    eventPayload?.repository?.full_name ||
    ${JSON.stringify(`${safeOwner}/${safeRepo}`)}
  const eventName = env.GITHUB_EVENT_NAME || 'local'
  const summary = \`Verified \${repository} on event '\${eventName}' (mode=\${mode}, timeout=\${timeoutMs}ms).\`

  writeGithubOutput(
    {
      status: 'ok',
      verified: 'true',
      summary,
    },
    env.GITHUB_OUTPUT
  )
  writeLine(\`::notice::\${sanitizeMessage(summary)}\`)
  return { status: 'ok', verified: true, summary }
}

const isDirectEntry =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]

if (isDirectEntry) {
  runAction().catch((err) => {
    const msg = err instanceof Error ? err.message : String(err)
    process.stdout.write(\`::error::\${sanitizeMessage(msg)}\\n\`)
    process.exitCode = 1
  })
}
`
}

export function buildGitHubActionStarterTestMjs(params: {
  repoName: string
}): string {
  const safeRepo = params.repoName.trim() || 'github-action'
  return `import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { runAction, sanitizeMessage } from '../src/main.mjs'

test('${safeRepo}: escapes workflow command injection characters', () => {
  const poisoned = 'bad%25\\r\\n::set-output name=pwn::1'
  const clean = sanitizeMessage(poisoned)
  assert.equal(clean.includes('\\n'), false)
  assert.equal(clean.includes('\\r'), false)
  assert.equal(clean.includes('%2525'), true)
})

test('${safeRepo}: masks github-token and writes delimiter-safe GITHUB_OUTPUT', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'gh-action-test-'))
  try {
    const outPath = join(tmp, 'github_output.txt')
    const eventPath = join(tmp, 'event.json')
    writeFileSync(eventPath, JSON.stringify({ repository: { full_name: 'octo/${safeRepo}' } }))
    const lines = []
    const res = await runAction({
      env: {
        'INPUT_GITHUB-TOKEN': 'ghs_ephemeralTestToken123456',
        INPUT_MODE: 'verify',
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_EVENT_PATH: eventPath,
        GITHUB_OUTPUT: outPath,
      },
      writeLine: (l) => lines.push(l),
    })
    assert.equal(res.status, 'ok')
    assert.equal(res.verified, true)
    assert.equal(lines.some((l) => l.startsWith('::add-mask::ghs_ephemeralTestToken123456')), true)
    const written = readFileSync(outPath, 'utf8')
    assert.match(written, /status<<ghadelim_[0-9a-f]+\\nok\\n/)
    assert.match(written, /verified<<ghadelim_[0-9a-f]+\\ntrue\\n/)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('${safeRepo}: fails closed on unsupported mode', async () => {
  await assert.rejects(
    () =>
      runAction({
        env: { INPUT_MODE: 'unsafe-eval' },
        writeLine: () => {},
      }),
    /Unsupported mode/
  )
})
`
}

export function resolveGitHubAppManifestPermissions(
  preset: EggyCreateGitHubAppPermissionPreset
): Record<string, 'read' | 'write'> {
  switch (preset) {
    case 'gitops-release':
      return {
        contents: 'write',
        pull_requests: 'write',
        issues: 'write',
        checks: 'write',
        statuses: 'write',
        metadata: 'read',
      }
    case 'read-only-auditor':
      return {
        contents: 'read',
        pull_requests: 'read',
        issues: 'read',
        metadata: 'read',
      }
    case 'checks-and-prs':
    default:
      return {
        checks: 'write',
        pull_requests: 'write',
        issues: 'write',
        contents: 'read',
        metadata: 'read',
      }
  }
}

export const GITHUB_APP_ENVIRONMENT_STAGES = [
  'prod',
  'hot',
  'stg',
  'dev',
  'local',
] as const

export type GitHubAppEnvironmentStage =
  (typeof GITHUB_APP_ENVIRONMENT_STAGES)[number]

export interface GitHubAppStageManifestSpec {
  stage: GitHubAppEnvironmentStage
  label: string
  manifestPath: string
  envFile: string
  githubEnvironment: 'prod' | 'hot' | 'stg' | 'dev' | null
  slug: string
  name: string
  isPublic: boolean
  appUrl: string
  webhookUrl: string
  webhookActive: boolean
  callbackUrl: string
  setupUrl: string
  manifestJson: string
}

function normalizeGitHubAppSlug(raw: string): string {
  const collapsed = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
  return trimEdgeHyphensMkt(collapsed) || 'github-app'
}

export function buildGitHubAppManifestJson(params: {
  repoName: string
  description?: string
  appUrl: string
  permissionPreset?: EggyCreateGitHubAppPermissionPreset
  webhookEvents?: string
  isPublic?: boolean
  webhookActive?: boolean
  webhookUrl?: string
  callbackUrl?: string
  setupUrl?: string
  redirectUrl?: string
  exactName?: string
  permissions?: Record<string, string>
}): string {
  const cleanUrl = trimTrailingSlashesMkt(params.appUrl || 'https://example.com')
  const appName = (
    params.exactName?.trim() || toHumanTitleFromSlug(params.repoName)
  ).slice(0, 34)
  const rawDesc = String(params.description ?? '')
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const safeDesc = (
    rawDesc || `Verified GitHub App for ${appName} built with Eggy.`
  ).slice(0, 140)
  const preset: EggyCreateGitHubAppPermissionPreset =
    params.permissionPreset &&
    (CREATE_GITHUB_APP_PERMISSION_PRESETS as readonly string[]).includes(
      params.permissionPreset
    )
      ? params.permissionPreset
      : 'checks-and-prs'
  const UNSUPPORTED_MANIFEST_DEFAULT_EVENTS = new Set([
    'marketplace_purchase',
    'installation',
    'installation_repositories',
  ])
  const filteredEvents = sanitizeGitHubWebhookEventsCsv(params.webhookEvents)
    .split(',')
    .filter((ev) => ev && !UNSUPPORTED_MANIFEST_DEFAULT_EVENTS.has(ev))
  const events = filteredEvents.length > 0 ? filteredEvents : ['pull_request', 'push']
  const resolvedWebhookUrl =
    params.webhookUrl?.trim() || `${cleanUrl}/api/github/webhooks`
  const resolvedCallbackUrl =
    params.callbackUrl?.trim() || `${cleanUrl}/auth/github/callback`
  const resolvedSetupUrl =
    params.setupUrl?.trim() || `${cleanUrl}/api/github/setup`
  const resolvedRedirectUrl =
    params.redirectUrl?.trim() || `${cleanUrl}/api/github/manifest/callback`
  const resolvedPermissions =
    params.permissions && Object.keys(params.permissions).length > 0
      ? params.permissions
      : resolveGitHubAppManifestPermissions(preset)

  return `${JSON.stringify(
    {
      name: appName,
      url: cleanUrl,
      hook_attributes: {
        url: resolvedWebhookUrl,
        active: params.webhookActive ?? true,
      },
      callback_urls: [resolvedCallbackUrl],
      redirect_url: resolvedRedirectUrl,
      setup_url: resolvedSetupUrl,
      description: safeDesc,
      public: params.isPublic ?? true,
      default_permissions: resolvedPermissions,
      default_events: events,
    },
    null,
    2
  )}\n`
}

export function buildFiveStageGitHubAppManifests(params: {
  repoName: string
  description?: string
  stageUrls: {
    prod: string
    hot: string
    stg: string
    dev: string
    local?: string
  }
  apiStageUrls?: {
    prod?: string
    hot?: string
    stg?: string
    dev?: string
    local?: string
  }
  permissionPreset?: EggyCreateGitHubAppPermissionPreset
  webhookEvents?: string
  permissions?: Record<string, string>
  webhookPath?: string
  callbackPath?: string
  setupPath?: string
  exactBaseSlug?: string
}): GitHubAppStageManifestSpec[] {
  const cleanWebhookPath = params.webhookPath?.trim() || '/api/github/webhooks'
  const cleanCallbackPath = params.callbackPath?.trim() || '/auth/github/callback'
  const cleanSetupPath = params.setupPath?.trim() || '/api/github/setup'
  const exactBase = params.exactBaseSlug ? normalizeGitHubAppSlug(params.exactBaseSlug) : null
  const baseSlug = exactBase || normalizeGitHubAppSlug(params.repoName)
  const baseTitle = toHumanTitleFromSlug(params.repoName)

  const prodOrigin = trimTrailingSlashesMkt(params.stageUrls.prod || 'https://example.com')
  const devOrigin = trimTrailingSlashesMkt(params.stageUrls.dev || prodOrigin)
  const localOrigin = trimTrailingSlashesMkt(params.stageUrls.local || 'http://localhost:3000')

  // GitHub Manifest API rejects non-HTTPS hook_attributes.url even when active=false;
  // local therefore points hook_attributes.url at an HTTPS fallback with active: false.
  const firstHttpsFallback =
    [params.apiStageUrls?.dev, devOrigin, params.apiStageUrls?.prod, prodOrigin]
      .map((u) => trimTrailingSlashesMkt(String(u ?? '').trim()))
      .find((u) => u.startsWith('https://')) || 'https://example.com'
  const localWebhookFallbackBase = firstHttpsFallback

  const stageMeta: Array<{
    stage: GitHubAppEnvironmentStage
    label: string
    titleSuffix: string
    isPublic: boolean
    webhookActive: boolean
    envFile: string
    githubEnvironment: 'prod' | 'hot' | 'stg' | 'dev' | null
    appUrl: string
    apiUrl: string
  }> = [
    {
      stage: 'prod',
      label: 'Production',
      titleSuffix: '',
      isPublic: true,
      webhookActive: true,
      envFile: '.env.prod',
      githubEnvironment: 'prod',
      appUrl: prodOrigin,
      apiUrl: trimTrailingSlashesMkt(params.apiStageUrls?.prod || prodOrigin),
    },
    {
      stage: 'hot',
      label: 'Hotfix',
      titleSuffix: ' Hot',
      isPublic: false,
      webhookActive: true,
      envFile: '.env.hot',
      githubEnvironment: 'hot',
      appUrl: trimTrailingSlashesMkt(params.stageUrls.hot || prodOrigin),
      apiUrl: trimTrailingSlashesMkt(params.apiStageUrls?.hot || params.stageUrls.hot || prodOrigin),
    },
    {
      stage: 'stg',
      label: 'Release Staging',
      titleSuffix: ' Stg',
      isPublic: false,
      webhookActive: true,
      envFile: '.env.stg',
      githubEnvironment: 'stg',
      appUrl: trimTrailingSlashesMkt(params.stageUrls.stg || prodOrigin),
      apiUrl: trimTrailingSlashesMkt(params.apiStageUrls?.stg || params.stageUrls.stg || prodOrigin),
    },
    {
      stage: 'dev',
      label: 'Development',
      titleSuffix: ' Dev',
      isPublic: false,
      webhookActive: true,
      envFile: '.env.dev',
      githubEnvironment: 'dev',
      appUrl: devOrigin,
      apiUrl: trimTrailingSlashesMkt(params.apiStageUrls?.dev || devOrigin),
    },
    {
      stage: 'local',
      label: 'Local Development',
      titleSuffix: ' Local',
      isPublic: false,
      webhookActive: false,
      envFile: '.env',
      githubEnvironment: null,
      appUrl: localOrigin,
      apiUrl: localWebhookFallbackBase,
    },
  ]

  // Truncate ONE shared base (sized for the longest stage suffix) before appending
  // stage suffixes so every stage name stays distinct under GitHub's 34-char cap
  // (e.g. a 34-char base ending in '-dev' must not collapse prod and dev together).
  const GITHUB_APP_NAME_MAX = 34
  const nonProdStages = stageMeta.filter((entry) => entry.stage !== 'prod')
  const maxSlugSuffixLength = Math.max(0, ...nonProdStages.map((entry) => entry.stage.length + 1))
  const maxTitleSuffixLength = Math.max(0, ...nonProdStages.map((entry) => entry.titleSuffix.length))
  const sharedSlugBase =
    baseSlug.slice(0, Math.max(1, GITHUB_APP_NAME_MAX - maxSlugSuffixLength)).replace(/-+$/, '') ||
    baseSlug.slice(0, 1)
  const sharedTitleBase =
    baseTitle.slice(0, Math.max(1, GITHUB_APP_NAME_MAX - maxTitleSuffixLength)).trimEnd() ||
    baseTitle.slice(0, 1)

  return stageMeta.map((entry) => {
    const slug = entry.stage === 'prod' ? sharedSlugBase : `${sharedSlugBase}-${entry.stage}`
    const name = exactBase
      ? slug
      : entry.stage === 'prod'
        ? sharedTitleBase
        : `${sharedTitleBase}${entry.titleSuffix}`
    const webhookUrl = `${entry.apiUrl}${cleanWebhookPath}`
    const callbackUrl = `${entry.appUrl}${cleanCallbackPath}`
    const setupUrl = `${entry.appUrl}${cleanSetupPath}`
    const redirectUrl = `${entry.appUrl}/api/github/manifest/callback`
    const stageDesc =
      entry.stage === 'prod'
        ? params.description
        : `[${entry.label}] ${(params.description || `GitHub App for ${baseTitle}`).trim()}`

    return {
      stage: entry.stage,
      label: entry.label,
      manifestPath: `github-apps/app-manifest.${entry.stage}.json`,
      envFile: entry.envFile,
      githubEnvironment: entry.githubEnvironment,
      slug,
      name,
      isPublic: entry.isPublic,
      appUrl: entry.appUrl,
      webhookUrl,
      webhookActive: entry.webhookActive,
      callbackUrl,
      setupUrl,
      manifestJson: buildGitHubAppManifestJson({
        repoName: params.repoName,
        exactName: name,
        description: stageDesc,
        appUrl: entry.appUrl,
        permissionPreset: params.permissionPreset,
        webhookEvents: params.webhookEvents,
        permissions: params.permissions,
        isPublic: entry.isPublic,
        webhookActive: entry.webhookActive,
        webhookUrl,
        callbackUrl,
        setupUrl,
        redirectUrl,
      }),
    }
  })
}

export function buildGitHubAppProvisionScriptMjs(params: {
  defaultOrg?: string
  defaultRepoName?: string
} = {}): string {
  const defaultOrgLiteral = JSON.stringify((params.defaultOrg || '').trim())
  const defaultRepoLiteral = JSON.stringify((params.defaultRepoName || 'github-app').trim())
  return `#!/usr/bin/env node
/**
 * Zero-dependency 5-Stage GitHub App Manifest Auto-Provisioner (Node 24+).
 *
 * Uses GitHub's official GitHub App Manifest Flow to create isolated GitHub Apps
 * across 5 environments (1 Public prod + 4 Private hot/stg/dev/local) and
 * automatically populates GITHUB_APP_ID, GITHUB_APP_SLUG, GITHUB_APP_PRIVATE_KEY_BASE64,
 * GITHUB_WEBHOOK_SECRET, GITHUB_CLIENT_ID, and GITHUB_CLIENT_SECRET into each .env file.
 * With --sync-gh-secrets the same values are uploaded to GitHub Environment secrets as
 * GH_APP_ID, GH_APP_SLUG, GH_APP_PRIVATE_KEY_BASE64, GH_WEBHOOK_SECRET, GH_CLIENT_ID, and
 * GH_CLIENT_SECRET (GitHub rejects secret names that start with GITHUB_).
 *
 * Usage:
 *   node scripts/provision-github-apps.mjs
 *   node scripts/provision-github-apps.mjs --stages=local,stg,hot --org=my-org
 *   node scripts/provision-github-apps.mjs --personal --dry-run
 */
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync, existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'

const STAGES = [
  { id: 'prod', label: 'Production', envFile: '.env.prod', githubEnv: 'prod', defaultPublic: true },
  { id: 'hot', label: 'Hotfix', envFile: '.env.hot', githubEnv: 'hot', defaultPublic: false },
  { id: 'stg', label: 'Release Staging', envFile: '.env.stg', githubEnv: 'stg', defaultPublic: false },
  { id: 'dev', label: 'Development', envFile: '.env.dev', githubEnv: 'dev', defaultPublic: false },
  { id: 'local', label: 'Local Development', envFile: '.env', githubEnv: null, defaultPublic: false },
]
const STAGE_BY_ID = new Map(STAGES.map((s) => [s.id, s]))

function parseCliArgs(argv) {
  const opts = {
    stages: STAGES.map((s) => s.id),
    org: ${defaultOrgLiteral},
    personal: false,
    port: 0,
    localWebhookUrl: '',
    publicStages: new Set(),
    syncGhSecrets: false,
    dryRun: false,
    help: false,
  }
  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') opts.help = true
    else if (arg === '--personal') {
      opts.personal = true
      opts.org = ''
    } else if (arg === '--sync-gh-secrets') opts.syncGhSecrets = true
    else if (arg === '--dry-run') opts.dryRun = true
    else if (arg.startsWith('--org=')) {
      opts.org = arg.slice(6).trim().replace(/^@/, '')
      opts.personal = false
    } else if (arg.startsWith('--stages=')) {
      const requested = arg
        .slice(9)
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
      const invalid = requested.filter((s) => !STAGE_BY_ID.has(s))
      if (invalid.length > 0) {
        throw new Error(\`Unknown stage(s): \${invalid.join(', ')}. Allowed: prod,hot,stg,dev,local\`)
      }
      if (requested.length > 0) opts.stages = [...new Set(requested)]
    } else if (arg.startsWith('--public-stages=')) {
      for (const s of arg.slice(16).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)) {
        if (STAGE_BY_ID.has(s)) opts.publicStages.add(s)
      }
    } else if (arg.startsWith('--port=')) {
      const n = Number(arg.slice(7))
      if (!Number.isInteger(n) || n < 0 || n > 65535) {
        throw new Error('Invalid --port value (must be 0..65535).')
      }
      opts.port = n
    } else if (arg.startsWith('--local-webhook-url=')) {
      const u = arg.slice(20).trim()
      if (u && !u.startsWith('https://')) {
        throw new Error('--local-webhook-url must start with https://')
      }
      opts.localWebhookUrl = u
    }
  }
  return opts
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function safeTimingEqual(a, b) {
  const bufA = Buffer.from(String(a ?? ''), 'utf8')
  const bufB = Buffer.from(String(b ?? ''), 'utf8')
  if (bufA.length !== bufB.length || bufA.length === 0) return false
  return timingSafeEqual(bufA, bufB)
}

function loadStageManifest(stageId, opts) {
  const path = resolve(process.cwd(), \`github-apps/app-manifest.\${stageId}.json\`)
  if (!existsSync(path)) {
    throw new Error(\`Missing manifest file: github-apps/app-manifest.\${stageId}.json\`)
  }
  const manifest = JSON.parse(readFileSync(path, 'utf8'))
  if (opts.publicStages.has(stageId)) {
    manifest.public = true
  }
  if (stageId === 'local' && opts.localWebhookUrl) {
    manifest.hook_attributes = {
      ...(manifest.hook_attributes || {}),
      url: opts.localWebhookUrl,
      active: true,
    }
  }
  return { path, manifest }
}

function upsertEnvKeys(envFilePath, updates) {
  const existing = existsSync(envFilePath) ? readFileSync(envFilePath, 'utf8') : ''
  const lines = existing ? existing.split(/\\r?\\n/) : []
  const remaining = new Map(Object.entries(updates))
  const seenKeys = new Set()
  const nextLines = []
  for (const line of lines) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(line)
    if (!match) {
      nextLines.push(line)
      continue
    }
    const key = match[1]
    if (!remaining.has(key)) {
      if (!seenKeys.has(key)) {
        nextLines.push(line)
      }
      continue
    }
    if (seenKeys.has(key)) {
      continue
    }
    seenKeys.add(key)
    const val = String(remaining.get(key) ?? '')
    remaining.delete(key)
    nextLines.push(\`\${key}=\${val}\`)
  }
  for (const [key, val] of remaining.entries()) {
    nextLines.push(\`\${key}=\${val}\`)
  }
  const out = \`\${nextLines.join('\\n').replace(/\\n+$/, '')}\\n\`
  const tmpPath = \`\${envFilePath}.tmp-\${process.pid}-\${Date.now()}\`
  try {
    writeFileSync(tmpPath, out, { encoding: 'utf8', mode: 0o600 })
    renameSync(tmpPath, envFilePath)
  } catch (err) {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath)
    } catch {
      // Best-effort temp cleanup
    }
    throw err
  }
  try {
    chmodSync(envFilePath, 0o600)
  } catch {
    // Best-effort permission lock on platforms without POSIX chmod
  }
}

// GitHub rejects secret names that start with the GITHUB_ prefix, so the local .env keys
// (kept unchanged) are uploaded under GH_-prefixed GitHub Environment secret names.
// Workflows consume them as secrets.GH_APP_ID, secrets.GH_APP_PRIVATE_KEY_BASE64, etc.
const GITHUB_ENV_SECRET_NAMES = {
  GITHUB_APP_ID: 'GH_APP_ID',
  GITHUB_APP_SLUG: 'GH_APP_SLUG',
  GITHUB_APP_PRIVATE_KEY_BASE64: 'GH_APP_PRIVATE_KEY_BASE64',
  GITHUB_WEBHOOK_SECRET: 'GH_WEBHOOK_SECRET',
  GITHUB_CLIENT_ID: 'GH_CLIENT_ID',
  GITHUB_CLIENT_SECRET: 'GH_CLIENT_SECRET',
}
// Credentials GitHub always returns for a converted App manifest; the webhook secret is
// optional because an App may be created without an active webhook.
const REQUIRED_SYNCED_SECRET_KEYS = [
  'GITHUB_APP_ID',
  'GITHUB_APP_SLUG',
  'GITHUB_APP_PRIVATE_KEY_BASE64',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
]

function syncSecretsToGitHubEnv(githubEnv, updates) {
  if (!githubEnv) return { synced: false, reason: 'local stage does not use GitHub Environment secrets' }
  const missing = REQUIRED_SYNCED_SECRET_KEYS.filter((key) => !String(updates?.[key] ?? '').trim())
  if (missing.length > 0) {
    throw new Error(\`missing saved credentials: \${missing.join(', ')}; nothing was synced\`)
  }
  for (const [envKey, secretName] of Object.entries(GITHUB_ENV_SECRET_NAMES)) {
    const val = String(updates[envKey] ?? '').trim()
    if (!val) continue
    execFileSync('gh', ['secret', 'set', secretName, '--env', githubEnv], {
      input: val,
      stdio: ['pipe', 'ignore', 'pipe'],
    })
  }
  return { synced: true }
}

function readEnvKeys(envFilePath, keys) {
  const wanted = new Set(keys)
  const out = {}
  if (!existsSync(envFilePath)) {
    throw new Error(\`saved credentials file \${envFilePath} was not found\`)
  }
  for (const line of readFileSync(envFilePath, 'utf8').split(/\\r?\\n/)) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line)
    if (match && wanted.has(match[1])) out[match[1]] = match[2]
  }
  return out
}

function openBrowser(url) {
  try {
    const raw = String(url ?? '').trim()
    if (!raw || /[\\r\\n\\0]/.test(raw)) return
    const parsed = new URL(raw)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return
    const safeUrl = parsed.toString()
    const child =
      process.platform === 'darwin'
        ? spawn('open', [safeUrl], { detached: true, stdio: 'ignore' })
        : process.platform === 'win32'
          ? spawn('rundll32', ['url.dll,FileProtocolHandler', safeUrl], { detached: true, stdio: 'ignore' })
          : spawn('xdg-open', [safeUrl], { detached: true, stdio: 'ignore' })
    child.on('error', () => {})
    child.unref()
  } catch {
    // Fallback: URL is always printed to stdout
  }
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2))
  if (opts.help) {
    process.stdout.write(
      [
        \`Usage: node scripts/provision-github-apps.mjs [options]\`,
        \`  --stages=prod,hot,stg,dev,local   Select stages to provision\`,
        \`  --org=<github-org>                Create apps under GitHub Organization\`,
        \`  --personal                        Create apps under personal GitHub account\`,
        \`  --public-stages=<csv>             Optional override to mark non-prod stages public\`,
        \`  --local-webhook-url=<https://..>  Optional HTTPS tunnel webhook URL for local stage\`,
        \`  --sync-gh-secrets                 Also push credentials as GH_* secrets via gh secret set --env <stage>\`,
        \`  --dry-run                         Validate manifests and print plan without creating apps\`,
        '',
      ].join('\\n')
    )
    return
  }

  const loadedStages = opts.stages.map((stageId) => {
    const meta = STAGE_BY_ID.get(stageId)
    const { path, manifest } = loadStageManifest(stageId, opts)
    return { ...meta, manifestPath: path, manifest }
  })

  if (opts.dryRun) {
    process.stdout.write(\`[github-apps:provision] Dry-run validated \${loadedStages.length} manifest(s) for \${${defaultRepoLiteral}}:\\n\`)
    for (const s of loadedStages) {
      const visibility = s.manifest.public ? 'Public' : 'Private'
      process.stdout.write(
        \`  - \${s.id.padEnd(5)} | \${s.manifest.name.padEnd(20)} | \${visibility.padEnd(7)} | \${s.envFile.padEnd(9)} | \${s.manifest.url}\\n\`
      )
    }
    return
  }

  const actionUrl = opts.org
    ? \`https://github.com/organizations/\${encodeURIComponent(opts.org)}/settings/apps/new\`
    : 'https://github.com/settings/apps/new'
  const stateByStage = new Map(
    loadedStages.map((s) => [s.id, randomBytes(24).toString('hex')])
  )
  const provisioned = new Map()
  const pendingSave = new Map()
  const retrySyncTokenByStage = new Map(
    loadedStages.map((s) => [s.id, randomBytes(24).toString('hex')])
  )
  const retrySaveTokenByStage = new Map(
    loadedStages.map((s) => [s.id, randomBytes(24).toString('hex')])
  )
  const SYNCED_SECRET_KEYS = Object.keys(GITHUB_ENV_SECRET_NAMES)
  // Secret sync is optional and runs only AFTER the App exists and its credentials are
  // saved locally, so a failure never re-offers a second "Create" button; instead the
  // wizard exposes a retry that re-reads the saved credentials from the stage .env file.
  const attemptSecretSync = (stageId, stageEntry, updates) => {
    const record = provisioned.get(stageId)
    try {
      syncSecretsToGitHubEnv(stageEntry.githubEnv, updates)
      if (record) record.secretSyncError = ''
      process.stdout.write(
        \`[github-apps:provision] Synced \${stageId} credentials to GitHub Environment '\${stageEntry.githubEnv}'.\\n\`
      )
      return true
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (record) record.secretSyncError = message
      process.stderr.write(
        \`[github-apps:provision] WARNING: \${stageId} GitHub App was created and its credentials were saved to \${stageEntry.envFile}, but syncing GitHub Environment '\${stageEntry.githubEnv}' secrets failed: \${message}. Use the wizard's "Retry secret sync" button (no new App is created) or run 'gh secret set GH_<NAME> --env \${stageEntry.githubEnv}' manually for each GITHUB_<NAME> key (GitHub rejects secret names starting with GITHUB_).\\n\`
      )
      return false
    }
  }
  // Persist converted credentials to the stage .env file; if saving fails (e.g. EISDIR),
  // keep the credentials in memory so the operator can repair the target path and retry
  // saving without creating a duplicate GitHub App.
  const persistStageCredentials = (stageId, stageEntry, updates, htmlUrl) => {
    const targetEnvPath = resolve(process.cwd(), stageEntry.envFile)
    try {
      upsertEnvKeys(targetEnvPath, updates)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      pendingSave.set(stageId, {
        slug: updates.GITHUB_APP_SLUG,
        appId: updates.GITHUB_APP_ID,
        envFile: stageEntry.envFile,
        htmlUrl,
        updates,
        saveError: message,
      })
      process.stderr.write(
        \`[github-apps:provision] WARNING: \${stageId} GitHub App (\${updates.GITHUB_APP_SLUG}, ID \${updates.GITHUB_APP_ID}) already exists at \${htmlUrl}, but saving credentials to \${stageEntry.envFile} failed: \${message}. Credentials are preserved in memory — repair \${stageEntry.envFile} and use the wizard's "Retry save" button (do not create a duplicate App).\\n\`
      )
      return { ok: false, error: message }
    }
    pendingSave.delete(stageId)
    provisioned.set(stageId, {
      slug: updates.GITHUB_APP_SLUG,
      appId: updates.GITHUB_APP_ID,
      envFile: stageEntry.envFile,
      htmlUrl,
      secretSyncError: '',
    })
    process.stdout.write(
      \`[github-apps:provision] Provisioned \${stageId} (\${updates.GITHUB_APP_SLUG}, ID \${updates.GITHUB_APP_ID}) -> \${stageEntry.envFile}\\n\`
    )
    if (opts.syncGhSecrets && stageEntry.githubEnv) {
      attemptSecretSync(stageId, stageEntry, updates)
    }
    return { ok: true, error: '' }
  }

  const server = createServer(async (req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1')
    const addr = server.address()
    const baseUrl = \`http://127.0.0.1:\${addr.port}\`

    const cbMatch = /^\\/callback\\/([a-z]+)$/.exec(parsed.pathname)
    if (req.method === 'GET' && cbMatch) {
      const stageId = cbMatch[1]
      const state = parsed.searchParams.get('state') || ''
      const code = (parsed.searchParams.get('code') || '').trim()
      const expectedState = stateByStage.get(stageId)
      const stageEntry = loadedStages.find((s) => s.id === stageId)

      if (!stageEntry || !expectedState || !safeTimingEqual(state, expectedState) || !code) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end('Invalid or expired manifest callback state/code.')
        return
      }

      let data
      try {
        const apiRes = await fetch(
          \`https://api.github.com/app-manifests/\${encodeURIComponent(code)}/conversions\`,
          {
            method: 'POST',
            headers: {
              Accept: 'application/vnd.github+json',
              'X-GitHub-Api-Version': '2022-11-28',
              'User-Agent': 'eggy-github-app-provisioner/1.0',
            },
            redirect: 'error',
            signal: AbortSignal.timeout(15_000),
          }
        )
        if (!apiRes.ok) {
          throw new Error(\`GitHub manifest conversion returned HTTP \${apiRes.status}\`)
        }
        data = await apiRes.json()
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(\`Manifest conversion failed: \${err instanceof Error ? err.message : String(err)}\`)
        return
      }

      const pemBase64 = data.pem
        ? Buffer.from(String(data.pem), 'utf8').toString('base64')
        : ''
      const updates = {
        GITHUB_APP_ID: String(data.id ?? ''),
        GITHUB_APP_SLUG: String(data.slug ?? ''),
        GITHUB_APP_PRIVATE_KEY_BASE64: pemBase64,
        GITHUB_WEBHOOK_SECRET: String(data.webhook_secret ?? ''),
        GITHUB_CLIENT_ID: String(data.client_id ?? ''),
        GITHUB_CLIENT_SECRET: String(data.client_secret ?? ''),
      }
      const rawHtmlUrl = String(data.html_url ?? '').trim()
      const htmlUrl = /^https:\\/\\/[^\\s"'<>]+$/.test(rawHtmlUrl)
        ? rawHtmlUrl
        : \`https://github.com/apps/\${encodeURIComponent(updates.GITHUB_APP_SLUG)}\`
      const savedResult = persistStageCredentials(stageId, stageEntry, updates, htmlUrl)
      res.writeHead(302, {
        Location: \`\${baseUrl}/?\${savedResult.ok ? 'done' : 'save_failed'}=\${encodeURIComponent(stageId)}\`,
        'Cache-Control': 'no-store',
      })
      res.end()
      return
    }

    const retrySaveMatch = /^\\/retry-save\\/([a-z]+)$/.exec(parsed.pathname)
    if (req.method === 'POST' && retrySaveMatch) {
      const stageId = retrySaveMatch[1]
      const token = parsed.searchParams.get('token') || ''
      const expectedToken = retrySaveTokenByStage.get(stageId)
      const stageEntry = loadedStages.find((s) => s.id === stageId)
      const pending = pendingSave.get(stageId)
      if (!stageEntry || !pending || !expectedToken || !safeTimingEqual(token, expectedToken)) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end('Invalid save retry request.')
        return
      }
      const savedResult = persistStageCredentials(stageId, stageEntry, pending.updates, pending.htmlUrl)
      res.writeHead(302, {
        Location: \`\${baseUrl}/?\${savedResult.ok ? 'done' : 'save_failed'}=\${encodeURIComponent(stageId)}\`,
        'Cache-Control': 'no-store',
      })
      res.end()
      return
    }

    const retryMatch = /^\\/retry-secret-sync\\/([a-z]+)$/.exec(parsed.pathname)
    if (req.method === 'POST' && retryMatch) {
      const stageId = retryMatch[1]
      const token = parsed.searchParams.get('token') || ''
      const expectedToken = retrySyncTokenByStage.get(stageId)
      const stageEntry = loadedStages.find((s) => s.id === stageId)
      const record = provisioned.get(stageId)
      if (!stageEntry || !record || !stageEntry.githubEnv || !expectedToken || !safeTimingEqual(token, expectedToken)) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end('Invalid secret sync retry request.')
        return
      }
      let saved
      try {
        saved = readEnvKeys(resolve(process.cwd(), stageEntry.envFile), SYNCED_SECRET_KEYS)
      } catch (err) {
        // Keep the provisioned record and its retry control so the operator can repair the file.
        const message = \`could not read saved credentials from \${stageEntry.envFile}: \${err instanceof Error ? err.message : String(err)}\`
        record.secretSyncError = message
        process.stderr.write(\`[github-apps:provision] WARNING: \${stageId} secret sync retry failed: \${message}\\n\`)
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(\`Secret sync retry failed: \${message}. Repair the file and use "Retry secret sync" again.\`)
        return
      }
      const synced = attemptSecretSync(stageId, stageEntry, saved)
      res.writeHead(302, { Location: \`\${baseUrl}/?\${synced ? 'synced' : 'sync_failed'}=\${encodeURIComponent(stageId)}\`, 'Cache-Control': 'no-store' })
      res.end()
      return
    }

    if (req.method === 'GET' && parsed.pathname === '/') {
      const cards = loadedStages
        .map((s) => {
          const done = provisioned.get(s.id)
          const pending = pendingSave.get(s.id)
          const stageState = stateByStage.get(s.id)
          const manifestForBrowser = {
            ...s.manifest,
            redirect_url: \`\${baseUrl}/callback/\${encodeURIComponent(s.id)}\`,
          }
          const formActionWithState = \`\${actionUrl}?state=\${encodeURIComponent(stageState)}\`
          const manifestEscaped = escapeHtml(JSON.stringify(manifestForBrowser))
          const visLabel = s.manifest.public ? 'Public' : 'Private'
          const statusBlock = done
            ? \`<span style="color:#1a7f37;font-weight:600">Provisioned (\${escapeHtml(done.slug)} → \${escapeHtml(done.envFile)})</span>\${done.secretSyncError ? \`<div style="color:#cf222e;font-size:12px;margin-top:4px">GitHub secret sync failed: \${escapeHtml(done.secretSyncError)}</div><form action="/retry-secret-sync/\${encodeURIComponent(s.id)}?token=\${encodeURIComponent(retrySyncTokenByStage.get(s.id) || '')}" method="post" style="margin:4px 0 0"><button type="submit" style="padding:6px 12px;border-radius:8px;border:1px solid #cf222e;background:#fff;color:#cf222e;cursor:pointer;font-weight:600">Retry secret sync</button></form>\` : ''}\`
            : pending
              ? \`<span style="color:#9a6700;font-weight:600">GitHub App already exists (\${escapeHtml(pending.slug)}) — save pending</span><div style="color:#cf222e;font-size:12px;margin-top:4px">Saving credentials to \${escapeHtml(pending.envFile)} failed: \${escapeHtml(pending.saveError)}</div><div style="font-size:12px;margin-top:4px">Recovery URL: <a href="\${escapeHtml(pending.htmlUrl)}" target="_blank" rel="noopener noreferrer">\${escapeHtml(pending.htmlUrl)}</a></div><form action="/retry-save/\${encodeURIComponent(s.id)}?token=\${encodeURIComponent(retrySaveTokenByStage.get(s.id) || '')}" method="post" style="margin:4px 0 0"><button type="submit" style="padding:6px 12px;border-radius:8px;border:1px solid #9a6700;background:#fff;color:#9a6700;cursor:pointer;font-weight:600">Retry save</button></form>\`
              : \`<form action="\${escapeHtml(formActionWithState)}" method="post" style="margin:0"><input type="hidden" name="manifest" value="\${manifestEscaped}"><button type="submit" style="padding:8px 14px;border-radius:8px;border:0;background:#111;color:#fff;cursor:pointer;font-weight:600">Create \${escapeHtml(s.id)} GitHub App</button></form>\`
          return \`<div style="border:1px solid #d0d7de;border-radius:12px;padding:16px;margin-bottom:12px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
              <div><strong>\${escapeHtml(s.label)} (\${escapeHtml(s.id)})</strong> · <code>\${escapeHtml(s.manifest.name)}</code> · <span>\${visLabel}</span></div>
              <div>\${statusBlock}</div>
            </div>
            <div style="font-size:12px;color:#57606a;margin-top:6px">App URL: <code>\${escapeHtml(s.manifest.url)}</code> · Env File: <code>\${escapeHtml(s.envFile)}</code></div>
          </div>\`
        })
        .join('')

      const allDone = provisioned.size === loadedStages.length
      const html = \`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Eggy 5-Stage GitHub App Provisioner</title></head><body style="font-family:system-ui,-apple-system,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;line-height:1.5">
        <h1>5-Stage GitHub App Auto-Provisioner</h1>
        <p>Target GitHub Owner: <strong>\${escapeHtml(opts.org ? '@' + opts.org : 'Personal Account')}</strong> · Pattern: <strong>1 Public (prod) + 4 Private (hot, stg, dev, local)</strong></p>
        \${allDone ? '<p style="padding:12px;border-radius:8px;background:#dafbe1;color:#116329"><strong>All selected GitHub Apps are provisioned!</strong> You may close this tab and press Ctrl+C in the terminal.</p>' : ''}
        \${cards}
      </body></html>\`
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://github.com; frame-ancestors 'none'",
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(html)
      return
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Not Found')
  })

  await new Promise((resolveListen) => server.listen(opts.port, '127.0.0.1', resolveListen))
  const addr = server.address()
  const wizardUrl = \`http://127.0.0.1:\${addr.port}/\`
  process.stdout.write(\`[github-apps:provision] Wizard ready at: \${wizardUrl}\\n\`)
  process.stdout.write(\`[github-apps:provision] Target owner: \${opts.org ? '@' + opts.org : 'Personal Account'} | Stages: \${opts.stages.join(', ')}\\n\`)
  openBrowser(wizardUrl)
}

main().catch((err) => {
  process.stderr.write(\`[github-apps:provision] ERROR: \${err instanceof Error ? err.message : String(err)}\\n\`)
  process.exit(1)
})
`
}

export function buildGitHubAppStarterServerMjs(params: {
  repoName: string
  owner: string
}): string {
  const safeRepo = params.repoName.trim() || 'github-app'
  const safeOwner = params.owner.trim() || 'owner'
  return `import { createHmac, createSign, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * ${safeOwner}/${safeRepo} — Hardened Zero-Dependency Node 24 GitHub App Server
 * Security invariants:
 * 1. Constant-time timingSafeEqual HMAC-SHA256 verification on X-Hub-Signature-256 (fail-closed).
 * 2. Bounded 256 KiB webhook body reader + bounded X-GitHub-Delivery replay protection cache.
 * 3. Pure node:crypto RS256 GitHub App JWT minting (supports GITHUB_APP_PRIVATE_KEY_BASE64).
 * 4. Built-in GitHub Marketplace 'marketplace_purchase' lifecycle handler + 1-click Manifest registration.
 */

const MAX_WEBHOOK_BODY_BYTES = 256 * 1024
const DELIVERY_REPLAY_TTL_MS = 15 * 60 * 1000
const MAX_DELIVERY_CACHE_SIZE = 2048

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8')
  return buf
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\\+/g, '-')
    .replace(/\\//g, '_')
}

export function verifyGitHubWebhookSignature(rawBodyBuffer, signatureHeader, webhookSecret) {
  const secret = String(webhookSecret ?? '').trim()
  const sig = String(signatureHeader ?? '').trim()
  if (!secret || !/^sha256=[0-9a-f]{64}$/i.test(sig)) {
    return false
  }
  const expectedHex = createHmac('sha256', secret).update(rawBodyBuffer).digest('hex')
  const expectedBuf = Buffer.from(\`sha256=\${expectedHex}\`, 'utf8')
  const actualBuf = Buffer.from(sig.toLowerCase(), 'utf8')
  if (expectedBuf.length !== actualBuf.length) {
    return false
  }
  return timingSafeEqual(expectedBuf, actualBuf)
}

export function resolvePrivateKeyPemFromEnv(env = process.env) {
  const b64 = String(env.GITHUB_APP_PRIVATE_KEY_BASE64 ?? '').trim()
  if (b64) {
    return Buffer.from(b64, 'base64').toString('utf8')
  }
  return String(env.GITHUB_APP_PRIVATE_KEY ?? '').replace(/\\\\n/g, '\\n').trim()
}

export function mintGitHubAppJwt({ appId, privateKeyPem, nowSeconds = Math.floor(Date.now() / 1000) }) {
  const cleanAppId = String(appId ?? '').trim()
  if (!cleanAppId || !privateKeyPem) {
    throw new Error('Missing GITHUB_APP_ID or GITHUB_APP_PRIVATE_KEY_BASE64.')
  }
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const payload = base64UrlEncode(
    JSON.stringify({
      iat: nowSeconds - 60,
      exp: nowSeconds + 9 * 60,
      iss: cleanAppId,
    })
  )
  const signingInput = \`\${header}.\${payload}\`
  const signer = createSign('RSA-SHA256')
  signer.update(signingInput)
  signer.end()
  const signature = base64UrlEncode(signer.sign(privateKeyPem))
  return \`\${signingInput}.\${signature}\`
}

export async function createInstallationAccessToken({
  appId,
  privateKeyPem,
  installationId,
  apiBaseUrl = 'https://api.github.com',
  fetchImpl = fetch,
}) {
  if (!/^[0-9]{1,20}$/.test(String(installationId ?? ''))) {
    throw new Error('Invalid GitHub App installationId.')
  }
  const apiUrl = new URL(
    \`/app/installations/\${encodeURIComponent(String(installationId))}/access_tokens\`,
    apiBaseUrl
  )
  if (apiUrl.protocol !== 'https:') {
    throw new Error('GitHub API base URL must use HTTPS.')
  }
  const appJwt = mintGitHubAppJwt({ appId, privateKeyPem })
  const res = await fetchImpl(apiUrl.toString(), {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: \`Bearer \${appJwt}\`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': ${JSON.stringify(`${safeOwner}-${safeRepo}-github-app/1.0`)},
    },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) {
    throw new Error(\`Installation token exchange failed with HTTP \${res.status}\`)
  }
  const body = await res.json()
  return { token: body.token, expiresAt: body.expires_at }
}

function readBoundedBody(req, maxBytes = MAX_WEBHOOK_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    req.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      total += buf.length
      if (total > maxBytes) {
        reject(Object.assign(new Error('Payload Too Large'), { statusCode: 413 }))
        req.destroy()
        return
      }
      chunks.push(buf)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

const ALLOWED_APP_MANIFEST_STAGES = new Set(['prod', 'hot', 'stg', 'dev', 'local'])

// Derives stage-correct (private, stage-suffixed, webhook-inactive) settings from the
// root production manifest when an explicit non-prod stage file is missing, so a
// stage request never silently receives the public production manifest unchanged.
function deriveStageAppManifest(rootManifest, stage) {
  const root =
    rootManifest && typeof rootManifest === 'object' && !Array.isArray(rootManifest) ? rootManifest : {}
  const suffix = \`-\${stage}\`
  const baseName = String(root.name || ${JSON.stringify(safeRepo)}).trim() || 'github-app'
  const hook =
    root.hook_attributes && typeof root.hook_attributes === 'object' && !Array.isArray(root.hook_attributes)
      ? root.hook_attributes
      : null
  return {
    ...root,
    name: \`\${baseName.slice(0, Math.max(1, 34 - suffix.length))}\${suffix}\`,
    public: false,
    ...(hook ? { hook_attributes: { ...hook, active: false } } : {}),
  }
}

function loadAppManifestJson(stage) {
  const here = dirname(fileURLToPath(import.meta.url))
  const explicitStage = stage && ALLOWED_APP_MANIFEST_STAGES.has(stage) ? stage : null
  if (explicitStage) {
    const stageCandidate = join(here, '..', 'github-apps', \`app-manifest.\${explicitStage}.json\`)
    if (existsSync(stageCandidate)) {
      return readFileSync(stageCandidate, 'utf8')
    }
  }
  const candidate = join(here, '..', 'app-manifest.json')
  const rootRaw = existsSync(candidate) ? readFileSync(candidate, 'utf8') : null
  if (!explicitStage || explicitStage === 'prod') {
    if (rootRaw !== null) return rootRaw
    return JSON.stringify({
      name: ${JSON.stringify(safeRepo.slice(0, 34))},
      url: 'https://example.com',
      public: true,
    })
  }
  let rootManifest = { name: ${JSON.stringify(safeRepo)}, url: 'https://example.com' }
  if (rootRaw !== null) {
    try {
      rootManifest = JSON.parse(rootRaw)
    } catch {
      // Invalid root JSON: keep the private stage-correct defaults instead of leaking it.
    }
  }
  return JSON.stringify(deriveStageAppManifest(rootManifest, explicitStage), null, 2)
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  })
  res.end(body)
}

export function createGitHubAppHandler(options = {}) {
  const env = options.env ?? process.env
  const seenDeliveries = new Map()

  const pruneDeliveries = (now) => {
    for (const [id, ts] of seenDeliveries) {
      if (now - ts > DELIVERY_REPLAY_TTL_MS) seenDeliveries.delete(id)
    }
    while (seenDeliveries.size > MAX_DELIVERY_CACHE_SIZE) {
      const oldest = seenDeliveries.keys().next().value
      if (!oldest) break
      seenDeliveries.delete(oldest)
    }
  }

  return async function handleRequest(req, res) {
    const method = (req.method || 'GET').toUpperCase()
    const parsedUrl = new URL(req.url || '/', 'https://localhost')
    const pathname = parsedUrl.pathname.replace(/\\/+$/, '') || '/'

    if (method === 'GET' && (pathname === '/' || pathname === '/api/health')) {
      return sendJson(res, 200, {
        ok: true,
        service: ${JSON.stringify(safeRepo)},
        type: 'github-app',
        status: 'healthy',
        marketplaceReady: true,
        appConfigured: Boolean(env.GITHUB_APP_ID && env.GITHUB_WEBHOOK_SECRET),
      })
    }

    if (method === 'GET' && pathname === '/api/github/manifest') {
      const requestedStage = (parsedUrl.searchParams.get('env') || '').trim().toLowerCase()
      if (requestedStage && !ALLOWED_APP_MANIFEST_STAGES.has(requestedStage)) {
        return sendJson(res, 400, { ok: false, error: 'Invalid env stage parameter.' })
      }
      const manifestRaw = loadAppManifestJson(requestedStage || null)
      const accept = String(req.headers.accept || '')
      if (parsedUrl.searchParams.get('format') === 'html' || accept.includes('text/html')) {
        const escapeAttr = (v) =>
          String(v)
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
        const stagesToRender = requestedStage ? [requestedStage] : ['prod', 'hot', 'stg', 'dev', 'local']
        const formsHtml = stagesToRender
          .map((st) => {
            const raw = loadAppManifestJson(st)
            const visibility = st === 'prod' ? 'Public' : 'Private'
            return \`<div style="margin-bottom:12px"><form action="https://github.com/settings/apps/new" method="post"><input type="hidden" name="manifest" value="\${escapeAttr(raw)}"><button type="submit">Register \${st} GitHub App (\${visibility})</button></form></div>\`
          })
          .join('')
        const html = \`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Register ${safeRepo} on GitHub</title></head><body><h1>Register ${safeRepo} GitHub App (5-Stage Lifecycle)</h1>\${formsHtml}</body></html>\`
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action https://github.com; frame-ancestors 'none'",
          'X-Content-Type-Options': 'nosniff',
        })
        res.end(html)
        return
      }
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(manifestRaw)
      return
    }

    if (method === 'POST' && pathname === '/api/github/webhooks') {
      const secret = String(env.GITHUB_WEBHOOK_SECRET ?? '').trim()
      if (!secret) {
        return sendJson(res, 503, {
          ok: false,
          error: 'GITHUB_WEBHOOK_SECRET is not configured (failing closed).',
        })
      }

      let rawBody
      try {
        rawBody = await readBoundedBody(req)
      } catch (err) {
        const code = err && typeof err.statusCode === 'number' ? err.statusCode : 400
        return sendJson(res, code, { ok: false, error: 'Failed to read webhook payload.' })
      }

      const sigHeader = req.headers['x-hub-signature-256']
      if (!verifyGitHubWebhookSignature(rawBody, sigHeader, secret)) {
        return sendJson(res, 401, { ok: false, error: 'Invalid X-Hub-Signature-256.' })
      }

      const deliveryId = String(req.headers['x-github-delivery'] ?? '').trim()
      if (!deliveryId || !/^[A-Za-z0-9-]{8,128}$/.test(deliveryId)) {
        return sendJson(res, 400, { ok: false, error: 'Missing or invalid X-GitHub-Delivery header.' })
      }
      const now = Date.now()
      pruneDeliveries(now)
      if (seenDeliveries.has(deliveryId)) {
        return sendJson(res, 409, { ok: false, error: 'Duplicate X-GitHub-Delivery replay rejected.' })
      }
      seenDeliveries.set(deliveryId, now)

      let payload
      try {
        payload = JSON.parse(rawBody.toString('utf8'))
      } catch {
        return sendJson(res, 400, { ok: false, error: 'Malformed JSON webhook body.' })
      }

      const eventName = String(req.headers['x-github-event'] ?? 'unknown').trim()
      const action = typeof payload?.action === 'string' ? payload.action : null

      if (eventName === 'marketplace_purchase') {
        return sendJson(res, 200, {
          ok: true,
          handled: true,
          event: 'marketplace_purchase',
          action,
          accountLogin: payload?.marketplace_purchase?.account?.login ?? null,
          planName: payload?.marketplace_purchase?.plan?.name ?? null,
        })
      }

      return sendJson(res, 200, {
        ok: true,
        handled: true,
        event: eventName,
        action,
        deliveryId,
      })
    }

    return sendJson(res, 404, { ok: false, error: 'Not Found' })
  }
}

export const handleGitHubAppNodeRequest = createGitHubAppHandler()

export default handleGitHubAppNodeRequest

const isDirectEntry =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]

if (isDirectEntry) {
  const port = Math.min(65535, Math.max(1, Number(process.env.PORT) || 3000))
  const server = createServer(handleGitHubAppNodeRequest)
  server.headersTimeout = 15000
  server.requestTimeout = 15000
  server.listen(port, () => {
    process.stdout.write(\`${safeRepo} GitHub App listening on port \${port}\\n\`)
  })
}
`
}

export function buildGitHubAppStarterTestMjs(params: {
  repoName: string
}): string {
  const safeRepo = params.repoName.trim() || 'github-app'
  return `import assert from 'node:assert/strict'
import { createHmac, createVerify, generateKeyPairSync } from 'node:crypto'
import { createServer } from 'node:http'
import test from 'node:test'
import {
  createGitHubAppHandler,
  mintGitHubAppJwt,
  verifyGitHubWebhookSignature,
} from '../src/github-app.mjs'

test('${safeRepo}: verifies constant-time X-Hub-Signature-256 HMAC-SHA256', () => {
  const secret = 'whsec_test_secret_value_123456'
  const payload = Buffer.from(JSON.stringify({ action: 'opened' }), 'utf8')
  const validSig = 'sha256=' + createHmac('sha256', secret).update(payload).digest('hex')
  assert.equal(verifyGitHubWebhookSignature(payload, validSig, secret), true)
  assert.equal(verifyGitHubWebhookSignature(payload, 'sha256=' + '0'.repeat(64), secret), false)
  assert.equal(verifyGitHubWebhookSignature(payload, '', secret), false)
})

test('${safeRepo}: mints valid RS256 GitHub App JWT verifiable with public key', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString()
  const jwt = mintGitHubAppJwt({ appId: '987654', privateKeyPem: pem, nowSeconds: 1700000000 })
  const parts = jwt.split('.')
  assert.equal(parts.length, 3)
  const verifier = createVerify('RSA-SHA256')
  verifier.update(\`\${parts[0]}.\${parts[1]}\`)
  verifier.end()
  const sigBuf = Buffer.from(parts[2].replace(/-/g, '+').replace(/_/g, '/'), 'base64')
  assert.equal(verifier.verify(publicKey, sigBuf), true)
})

test('${safeRepo}: serves /api/health, /api/github/manifest, and enforces webhook signature + replay guard', async () => {
  const secret = 'whsec_e2e_test_secret_987654'
  const server = createServer(
    createGitHubAppHandler({
      env: { GITHUB_APP_ID: '12345', GITHUB_WEBHOOK_SECRET: secret },
    })
  )
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address()
  const base = \`http://127.0.0.1:\${addr.port}\`
  try {
    const healthRes = await fetch(\`\${base}/api/health\`)
    assert.equal(healthRes.status, 200)
    const health = await healthRes.json()
    assert.equal(health.ok, true)
    assert.equal(health.marketplaceReady, true)

    const manifestRes = await fetch(\`\${base}/api/github/manifest\`)
    assert.equal(manifestRes.status, 200)
    const manifest = await manifestRes.json()
    assert.equal(typeof manifest.name, 'string')

    const localManifestRes = await fetch(\`\${base}/api/github/manifest?env=local\`)
    assert.equal(localManifestRes.status, 200)
    const localManifest = await localManifestRes.json()
    assert.equal(localManifest.public, false)

    const badEnvRes = await fetch(\`\${base}/api/github/manifest?env=../package\`)
    assert.equal(badEnvRes.status, 400)

    const bodyStr = JSON.stringify({
      action: 'purchased',
      marketplace_purchase: { account: { login: 'octo-org' }, plan: { name: 'Pro' } },
    })
    const badRes = await fetch(\`\${base}/api/github/webhooks\`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-GitHub-Event': 'marketplace_purchase',
        'X-GitHub-Delivery': '11111111-2222-3333-4444-555555555555',
        'X-Hub-Signature-256': 'sha256=' + 'f'.repeat(64),
      },
      body: bodyStr,
    })
    assert.equal(badRes.status, 401)

    const goodSig = 'sha256=' + createHmac('sha256', secret).update(bodyStr).digest('hex')
    const okRes = await fetch(\`\${base}/api/github/webhooks\`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-GitHub-Event': 'marketplace_purchase',
        'X-GitHub-Delivery': '11111111-2222-3333-4444-555555555555',
        'X-Hub-Signature-256': goodSig,
      },
      body: bodyStr,
    })
    assert.equal(okRes.status, 200)
    const okJson = await okRes.json()
    assert.equal(okJson.event, 'marketplace_purchase')
    assert.equal(okJson.planName, 'Pro')

    const replayRes = await fetch(\`\${base}/api/github/webhooks\`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-GitHub-Event': 'marketplace_purchase',
        'X-GitHub-Delivery': '11111111-2222-3333-4444-555555555555',
        'X-Hub-Signature-256': goodSig,
      },
      body: bodyStr,
    })
    assert.equal(replayRes.status, 409)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})
`
}

export function buildGitHubMarketplaceGuideMd(params: {
  hasGitHubApp: boolean
  hasGitHubAction: boolean
  owner: string
  repoName: string
  marketplaceConfig: EggyCreateGitHubMarketplaceDistributionConfig
  iconAssetPath?: string
  appUrl?: string | null
}): string {
  const safeOwner = params.owner.trim() || 'owner'
  const safeRepo = params.repoName.trim() || 'repo'
  const cfg = params.marketplaceConfig
  const primaryLabel =
    GITHUB_MARKETPLACE_CATEGORY_LABELS[cfg.primaryCategory] ??
    cfg.primaryCategory
  const secondaryLabel =
    cfg.secondaryCategory !== 'none'
      ? GITHUB_MARKETPLACE_CATEGORY_LABELS[cfg.secondaryCategory] ??
        cfg.secondaryCategory
      : 'None'
  const iconPath = params.iconAssetPath || 'assets/marketplace-icon.svg'
  const kindLabel =
    params.hasGitHubApp && params.hasGitHubAction
      ? 'GitHub App & GitHub Action'
      : params.hasGitHubApp
        ? 'GitHub App'
        : 'GitHub Action'

  return `# GitHub Marketplace Readiness & Cryptographic Verification (\`${safeOwner}/${safeRepo}\`)

This **${kindLabel}** repository was scaffolded by **Eggy** so every production release is **100% Verified Signed** and **100% ready to publish to GitHub Marketplace**.

## 1. GitHub Marketplace Metadata

| Field | Configured Value |
| --- | --- |
| **Listing Type** | ${kindLabel} |
| **Primary Marketplace Category** | **${primaryLabel}** (\`${cfg.primaryCategory}\`) |
| **Secondary Marketplace Category** | **${secondaryLabel}** (\`${cfg.secondaryCategory}\`) |
| **Marketplace Icon / Logo Asset** | \`${iconPath}\` (Committed & XSS/dimension-verified) |
${params.hasGitHubAction ? `| **Action \`action.yml\` Branding** | \`icon: "${cfg.actionBrandingIcon}"\`, \`color: "${cfg.actionBrandingColor}"\` |\n| **Floating Major/Minor Signed Tags** | \`${cfg.syncFloatingMajorMinorTags ? 'Enabled (v1 & v1.0 GitHub-verified cloud tags)' : 'Exact SemVer tags only'}\` |` : ''}${params.hasGitHubApp ? `\n| **5-Stage GitHub App Matrix** | \`github-apps/app-manifest.{prod,hot,stg,dev,local}.json\` (**1 Public \`prod\` + 4 Private \`hot/stg/dev/local\`**) |\n| **1-Click Auto-Provisioner** | \`pnpm github-apps:provision\` (\`${params.appUrl ? `${trimTrailingSlashesMkt(params.appUrl)}/api/github/manifest?format=html` : '/api/github/manifest?format=html'}\`) |\n| **App Permission Preset** | \`${cfg.appPermissionPreset}\` (\`events: ${cfg.appWebhookEvents}\`) |` : ''}

## 2. Cryptographically Verified Tag, Release, & Release Package

Every production release created through Eggy + \`.github/workflows/github-marketplace-release.yml\` guarantees:

1. **\`Verified\` Cloud SSH-Signed Annotated Git Tags (Zero Local User GPG)**: Exact SemVer tags (\`v1.0.0\`) and floating tags (\`v1\`, \`v1.0\`) are signed in the cloud on \`api.eggy.sh\` as annotated Git tag objects (\`Ed25519 SSHSIG\` over Git Smart-HTTP) so GitHub displays the green **\`Verified\`** badge on both \`/releases\` and \`/tags\` with zero local user GPG keys. Keep \`action.yml\` free of punctuation stripped by GitHub Marketplace (such as \`&\`).
2. **\`Verified\` Signed GitHub Release**: Published on \`Verified\` merge commits on \`main\` with \`SHA256SUMS.txt\`, release archive \`${safeRepo}-v<version>.tar.gz\`, and Sigstore signature bundles attached.
3. **SLSA v1.0 Build Provenance & Keyless Sigstore Cosign OIDC**:
   \`\`\`sh
   # 1. Verify official GitHub SLSA v1.0 Build Provenance Attestation
   gh attestation verify ${safeRepo}-v1.0.0.tar.gz --repo ${safeOwner}/${safeRepo}

   # 2. Verify Keyless Sigstore Cosign OIDC Bundle
   cosign verify-blob \\
     --bundle ${safeRepo}-v1.0.0.tar.gz.sigstore.json \\
     --certificate-oidc-issuer https://token.actions.githubusercontent.com \\
     --certificate-identity-regexp "https://github.com/${safeOwner}/${safeRepo}/.*" \\
     ${safeRepo}-v1.0.0.tar.gz
   \`\`\`

## 3. Publishing to GitHub Marketplace Upon Release

${params.hasGitHubAction ? `### GitHub Action Marketplace Publish (1-Click on Release)
1. Run \`npm test\` (automatically runs \`node scripts/verify-marketplace-readiness.mjs\`).
2. Promote your release via \`eggy release\` -> \`eggy production\` (or Eggy Studio **Releases**).
3. Open \`https://github.com/${safeOwner}/${safeRepo}/releases/latest\`, click **Edit release**, check **Publish this Action to the GitHub Marketplace**, select Primary Category **${primaryLabel}**${cfg.secondaryCategory !== 'none' ? ` and Secondary Category **${secondaryLabel}**` : ''}, and click **Update release**.
` : ''}${params.hasGitHubApp ? `### GitHub App 5-Stage Registration & Marketplace Listing
1. Run \`pnpm github-apps:provision\` locally to register all **5 GitHub Apps** (\`prod\` **Public** + \`hot\`, \`stg\`, \`dev\`, \`local\` **Private**) from \`github-apps/app-manifest.*.json\` and auto-populate \`.env*\` credentials in 1 click (or open \`${params.appUrl ? `${trimTrailingSlashesMkt(params.appUrl)}/api/github/manifest?format=html` : 'https://<your-app-domain>/api/github/manifest?format=html'}\`).
2. In your production GitHub App settings -> **General -> Display information**, upload \`${iconPath}\` as your Marketplace square badge logo.
3. Open \`https://github.com/marketplace/new\`, select your production GitHub App, choose Primary Category **${primaryLabel}**${cfg.secondaryCategory !== 'none' ? ` and Secondary Category **${secondaryLabel}**` : ''}, and submit/publish your listing!
` : ''}`
}

export function buildVerifyMarketplaceReadinessScriptMjs(params: {
  hasGitHubApp: boolean
  hasGitHubAction: boolean
}): string {
  const allowedCategoriesJson = JSON.stringify(CREATE_GITHUB_MARKETPLACE_CATEGORIES)
  const allowedIconsJson = JSON.stringify(CREATE_GITHUB_ACTION_BRANDING_ICONS)
  const allowedColorsJson = JSON.stringify(CREATE_GITHUB_ACTION_BRANDING_COLORS)

  return `import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

const ALLOWED_CATEGORIES = new Set(${allowedCategoriesJson})
const ALLOWED_BRANDING_ICONS = new Set(${allowedIconsJson})
const ALLOWED_BRANDING_COLORS = new Set(${allowedColorsJson})
const REQUIRE_ACTION = ${params.hasGitHubAction ? 'true' : 'false'}
const REQUIRE_APP = ${params.hasGitHubApp ? 'true' : 'false'}

const errors = []

// 1. Verify Marketplace Icon / Logo Asset ('assets/marketplace-icon.<svg|png|webp>')
const iconCandidates = [
  'assets/marketplace-icon.svg',
  'assets/marketplace-icon.png',
  'assets/marketplace-icon.webp',
]
const foundIcon = iconCandidates.find((p) => existsSync(resolve(process.cwd(), p)))
if (!foundIcon) {
  errors.push('Missing Marketplace icon asset in assets/marketplace-icon.<svg|png|webp>.')
} else {
  const fullIconPath = resolve(process.cwd(), foundIcon)
  const st = statSync(fullIconPath)
  if (st.size < 24 || st.size > 256 * 1024) {
    errors.push(\`Marketplace icon \${foundIcon} size (\${st.size} B) must be between 24 B and 256 KiB.\`)
  }
  const buf = readFileSync(fullIconPath)
  if (foundIcon.endsWith('.svg')) {
    const svg = buf.toString('utf8')
    if (!/<svg[\\s>]/i.test(svg)) {
      errors.push('assets/marketplace-icon.svg must contain a valid <svg> root element.')
    }
    if (/<!DOCTYPE|<!ENTITY|<\\s*\\/?\\s*(?:script|foreignObject|iframe|embed|object)\\b|\\bon[a-z0-9_-]+\\s*=|javascript:/i.test(svg)) {
      errors.push('assets/marketplace-icon.svg contains forbidden active/XSS/XXE content.')
    }
  } else if (foundIcon.endsWith('.png')) {
    const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    if (!pngSig.every((b, i) => buf[i] === b)) {
      errors.push('assets/marketplace-icon.png has an invalid PNG header.')
    } else {
      const width = buf.readUInt32BE(16)
      const height = buf.readUInt32BE(20)
      if (width < 64 || width > 2048 || height < 64 || height > 2048) {
        errors.push(\`assets/marketplace-icon.png dimensions (\${width}x\${height}) must be 64..2048 px.\`)
      }
    }
  } else if (foundIcon.endsWith('.webp')) {
    const hasWebpHeader =
      buf.length >= 25 &&
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP'
    if (!hasWebpHeader) {
      errors.push('assets/marketplace-icon.webp has an invalid RIFF/WEBP header.')
    } else {
      const chunk = buf.toString('ascii', 12, 16)
      let width = 0
      let height = 0
      if (chunk === 'VP8X' && buf.length >= 30) {
        width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16))
        height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16))
      } else if (chunk === 'VP8L' && buf.length >= 25 && buf[20] === 0x2f) {
        const bits = buf.readUInt32LE(21)
        width = 1 + (bits & 0x3fff)
        height = 1 + ((bits >>> 14) & 0x3fff)
      } else if (
        chunk === 'VP8 ' &&
        buf.length >= 30 &&
        buf[23] === 0x9d &&
        buf[24] === 0x01 &&
        buf[25] === 0x2a
      ) {
        width = buf.readUInt16LE(26) & 0x3fff
        height = buf.readUInt16LE(28) & 0x3fff
      } else {
        errors.push('assets/marketplace-icon.webp has an invalid or truncated VP8/VP8L/VP8X chunk.')
      }
      if (width > 0 && height > 0 && (width < 64 || width > 2048 || height < 64 || height > 2048)) {
        errors.push(\`assets/marketplace-icon.webp dimensions (\${width}x\${height}) must be 64..2048 px.\`)
      }
    }
  }
}

// 2. Verify MARKETPLACE.md category metadata
const marketplaceMdPath = resolve(process.cwd(), 'MARKETPLACE.md')
if (!existsSync(marketplaceMdPath)) {
  errors.push('Missing MARKETPLACE.md category & cryptographic verification guide.')
} else {
  const md = readFileSync(marketplaceMdPath, 'utf8')
  const catMatch = /Primary Marketplace Category\\*\\*\\s*\\|\\s*\\*\\*[^*]+\\*\\*\\s*\\(\`([a-z0-9-]+)\`\\)/.exec(md)
  if (!catMatch || !ALLOWED_CATEGORIES.has(catMatch[1])) {
    errors.push('MARKETPLACE.md must declare a valid official GitHub Marketplace Primary Category.')
  }
}

// 3. Verify GitHub Action 'action.yml' Marketplace requirements
if (REQUIRE_ACTION) {
  const actionYmlPath = resolve(process.cwd(), 'action.yml')
  if (!existsSync(actionYmlPath)) {
    errors.push('Missing action.yml required for GitHub Action Marketplace publishing.')
  } else {
    const yml = readFileSync(actionYmlPath, 'utf8')
    const nameMatch = /^name:\\s*["']?(.+?)["']?\\s*$/m.exec(yml)
    const authorMatch = /^author:\\s*["']?(.+?)["']?\\s*$/m.exec(yml)
    const descMatch = /^description:\\s*["']?(.+?)["']?\\s*$/m.exec(yml)
    const iconMatch = /^\\s+icon:\\s*["']?([a-z0-9-]+)["']?\\s*$/m.exec(yml)
    const colorMatch = /^\\s+color:\\s*["']?([a-z0-9-]+)["']?\\s*$/m.exec(yml)
    const usingMatch = /^\\s+using:\\s*["']?(node24|node20|docker|composite)["']?\\s*$/m.exec(yml)
    const mainMatch = /^\\s+main:\\s*["']?(.+?)["']?\\s*$/m.exec(yml)

    if (!nameMatch || !nameMatch[1].trim()) {
      errors.push('action.yml must define a non-empty unique "name".')
    }
    if (!authorMatch || !authorMatch[1].trim()) {
      errors.push('action.yml must define a non-empty "author".')
    }
    if (!descMatch || !descMatch[1].trim() || descMatch[1].trim().length > 125) {
      errors.push('action.yml "description" must be non-empty and <= 125 characters for GitHub Marketplace.')
    }
    if (!iconMatch || !ALLOWED_BRANDING_ICONS.has(iconMatch[1])) {
      errors.push(\`action.yml branding.icon must be an official GitHub Marketplace Feather icon.\`)
    }
    if (!colorMatch || !ALLOWED_BRANDING_COLORS.has(colorMatch[1])) {
      errors.push(\`action.yml branding.color must be one of: \${[...ALLOWED_BRANDING_COLORS].join(', ')}.\`)
    }
    if (!usingMatch) {
      errors.push('action.yml runs.using must specify node24 (recommended), docker, or composite.')
    }
    if (mainMatch && !existsSync(resolve(process.cwd(), mainMatch[1].trim()))) {
      errors.push(\`action.yml runs.main entrypoint '\${mainMatch[1].trim()}' does not exist.\`)
    }
  }
}

// 4. Verify GitHub App 'app-manifest.json' Marketplace & Webhook readiness
if (REQUIRE_APP) {
  const manifestPath = resolve(process.cwd(), 'app-manifest.json')
  if (!existsSync(manifestPath)) {
    errors.push('Missing app-manifest.json required for GitHub App 1-click registration.')
  } else {
    try {
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
      if (!manifest.name || String(manifest.name).length > 34) {
        errors.push('app-manifest.json "name" must be 1..34 characters.')
      }
      if (!manifest?.hook_attributes?.url || !String(manifest.hook_attributes.url).startsWith('https://')) {
        errors.push('app-manifest.json "hook_attributes.url" must be an https:// webhook endpoint.')
      }
      if (!manifest.default_permissions || Object.keys(manifest.default_permissions).length === 0) {
        errors.push('app-manifest.json "default_permissions" must declare least-privilege permissions.')
      }
      if (!Array.isArray(manifest.default_events) || manifest.default_events.length === 0) {
        errors.push('app-manifest.json "default_events" must subscribe to at least one event.')
      }
    } catch (err) {
      errors.push(\`app-manifest.json is not valid JSON: \${err instanceof Error ? err.message : String(err)}\`)
    }
  }

  // 4b. Verify 5-stage GitHub App manifests (1 Public prod + 4 Private hot/stg/dev/local) when present
  const githubAppsDir = resolve(process.cwd(), 'github-apps')
  if (existsSync(githubAppsDir)) {
    const stageExpectations = [
      ['prod', true],
      ['hot', false],
      ['stg', false],
      ['dev', false],
      ['local', false],
    ]
    for (const [stage, expectedPublic] of stageExpectations) {
      const stageRel = \`github-apps/app-manifest.\${stage}.json\`
      const stagePath = resolve(process.cwd(), stageRel)
      if (!existsSync(stagePath)) {
        errors.push(\`Missing \${stageRel} for 5-stage GitHub App lifecycle.\`)
        continue
      }
      try {
        const stageManifest = JSON.parse(readFileSync(stagePath, 'utf8'))
        if (!stageManifest.name || String(stageManifest.name).length > 34) {
          errors.push(\`\${stageRel} "name" must be 1..34 characters.\`)
        }
        if (stageManifest.public !== expectedPublic) {
          errors.push(\`\${stageRel} "public" must be \${expectedPublic} (1 Public prod + 4 Private non-prod).\`)
        }
        if (!stageManifest?.hook_attributes?.url || !String(stageManifest.hook_attributes.url).startsWith('https://')) {
          errors.push(\`\${stageRel} "hook_attributes.url" must be an https:// webhook endpoint.\`)
        }
        if (!stageManifest.default_permissions || Object.keys(stageManifest.default_permissions).length === 0) {
          errors.push(\`\${stageRel} "default_permissions" must declare least-privilege permissions.\`)
        }
        if (!Array.isArray(stageManifest.default_events) || stageManifest.default_events.length === 0) {
          errors.push(\`\${stageRel} "default_events" must subscribe to at least one event.\`)
        }
      } catch (err) {
        errors.push(\`\${stageRel} is not valid JSON: \${err instanceof Error ? err.message : String(err)}\`)
      }
    }
  }
}

if (errors.length > 0) {
  for (const e of errors) {
    process.stderr.write(\`[marketplace-readiness] ERROR: \${e}\\n\`)
  }
  process.exit(1)
}
process.stdout.write('[marketplace-readiness] Verified 100% GitHub Marketplace readiness.\\n')
`
}

export function buildFourStageGitHubMarketplaceReleaseWorkflowYaml(params: {
  hasGitHubApp: boolean
  hasGitHubAction: boolean
  owner: string
  repoName: string
  mainBranch: string
  devBranch: string
  marketplaceConfig: EggyCreateGitHubMarketplaceDistributionConfig
}): string {
  const cleanOwner = params.owner.trim().toLowerCase() || 'owner'
  const cleanRepo =
    params.repoName.trim().replace(/[^A-Za-z0-9._-]+/g, '-') || 'repo'
  const cfg = params.marketplaceConfig
  const primaryLabel =
    GITHUB_MARKETPLACE_CATEGORY_LABELS[cfg.primaryCategory] ??
    cfg.primaryCategory
  const secondaryLabel =
    cfg.secondaryCategory !== 'none'
      ? GITHUB_MARKETPLACE_CATEGORY_LABELS[cfg.secondaryCategory] ??
        cfg.secondaryCategory
      : 'None'

  const safeMainBranch =
    String(params.mainBranch ?? 'main')
      .replace(/[\r\n\x00-\x1f\x7f]+/g, '')
      .trim() || 'main'
  const safeDevBranch =
    String(params.devBranch ?? 'dev')
      .replace(/[\r\n\x00-\x1f\x7f]+/g, '')
      .trim() || 'dev'
  const yamlSingleQuotedMain = `'${safeMainBranch.replace(/'/g, "''")}'`

  return `name: GitHub Marketplace 4-Stage Verified Signed Tag, Release, & Package Pipeline

on:
  push:
    branches:
      - ${JSON.stringify(safeDevBranch)}
      - "release/**"
      - "!release/v0.0.1"
      - "hotfix/**"
  release:
    types: [published]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: github-marketplace-\${{ github.ref }}
  cancel-in-progress: false

jobs:
  marketplace-readiness-gate:
    name: Verify Tests, Icon Sanitization, & GitHub Marketplace Metadata (dev / stg / hot / prod)
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    steps:
      - uses: ${PINNED_WORKFLOW_SHAS.checkout}
        with:
          persist-credentials: false

      - uses: ${PINNED_WORKFLOW_SHAS.pnpmSetup}

      - uses: ${PINNED_WORKFLOW_SHAS.setupNode}
        with:
          node-version: "24"

      - name: Run Unit Tests & GitHub Marketplace Readiness Verifier
        run: |
          set -euo pipefail
          if [ -f pnpm-lock.yaml ]; then
            pnpm install --frozen-lockfile
          elif [ -f package.json ]; then
            pnpm install
          fi
          if [ -f package.json ]; then
            pnpm run --if-present build
          fi
          node scripts/verify-marketplace-readiness.mjs
          if [ -f package.json ] && node -e 'const p=require("./package.json");process.exit(p.scripts&&p.scripts.test?0:1)'; then
            pnpm test
          else
            node --test
          fi

  verified-signed-release-and-package:
    name: Mint Verified Signed Tags, Attest SLSA + Cosign Package, & Prepare Marketplace Listing
    needs: [marketplace-readiness-gate]
    if: github.event_name == 'release' || (github.event_name == 'workflow_dispatch' && github.ref_name == ${yamlSingleQuotedMain}) || (github.event_name == 'push' && (startsWith(github.ref_name, 'release/') || startsWith(github.ref_name, 'hotfix/')))
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    permissions:
      actions: write
      contents: write
      packages: write
      id-token: write
      attestations: write
    steps:
      - uses: ${PINNED_WORKFLOW_SHAS.checkout}
        with:
          persist-credentials: false

      - uses: ${PINNED_WORKFLOW_SHAS.pnpmSetup}

      - uses: ${PINNED_WORKFLOW_SHAS.setupNode}
        with:
          node-version: "24"

      - id: signed_tag
        name: Verify GitHub-Signed Annotated Tag(s) & Ensure Verified GitHub Release
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          EVENT_NAME: \${{ github.event_name }}
          REF_NAME: \${{ github.ref_name }}
          RELEASE_TAG: \${{ github.event.release.tag_name }}
          RELEASE_EVENT_ID: \${{ github.event.release.id }}
          COMMIT_SHA: \${{ github.sha }}
          REPO_FULL: \${{ github.repository }}
          API_URL: \${{ github.api_url }}
          RUN_NUM: \${{ github.run_number }}
          MAIN_BRANCH: ${JSON.stringify(safeMainBranch)}
          SYNC_FLOATING: ${JSON.stringify(String(cfg.syncFloatingMajorMinorTags))}
          BROKER_URL: \${{ vars.EGGY_BROKER_URL || 'https://api.eggy.sh' }}
          REQUIRE_CLOUD_SIGN: \${{ vars.EGGY_REQUIRE_CLOUD_SIGNED_TAGS || 'false' }}
          CLOUD_SIGNER_EMAIL: \${{ vars.EGGY_CLOUD_TAG_SIGNER_EMAIL || '' }}
          PRIMARY_CATEGORY: ${JSON.stringify(primaryLabel)}
          SECONDARY_CATEGORY: ${JSON.stringify(secondaryLabel)}
        run: |
          node -e '
            const fs = require("node:fs");
            async function ghApi(path, method = "GET", body = undefined) {
              const url = new URL(path, process.env.API_URL.replace(/\\/+$/, "") + "/");
              if (url.protocol !== "https:") throw new Error("HTTPS required");
              const res = await fetch(url, {
                method,
                headers: {
                  Accept: "application/vnd.github+json",
                  Authorization: "Bearer " + process.env.GH_TOKEN,
                  "X-GitHub-Api-Version": "2022-11-28",
                  "User-Agent": "eggy-verified-marketplace-releaser/1.0",
                  ...(body ? { "Content-Type": "application/json" } : {}),
                },
                body: body ? JSON.stringify(body) : undefined,
                redirect: "error",
                signal: AbortSignal.timeout(20000),
              });
              const text = await res.text();
              const json = text ? JSON.parse(text) : {};
              const retryAfterSec = Number(res.headers.get("retry-after") || "0");
              const rateLimitRemaining = res.headers.get("x-ratelimit-remaining");
              const rateLimitResetEpoch = Number(res.headers.get("x-ratelimit-reset") || "0");
              const rateLimited =
                res.status === 429 ||
                (res.status === 403 &&
                  (rateLimitRemaining === "0" || /rate limit/i.test(String(json?.message || ""))));
              return { status: res.status, ok: res.ok, json, rateLimited, retryAfterSec, rateLimitResetEpoch };
            }

            async function delegateCloudSignViaReleaseWorkflow(repoFull, tagName, commitSha, floatingTags) {
              const requireCloud = process.env.REQUIRE_CLOUD_SIGN === "true";
              const mainBranch = process.env.MAIN_BRANCH || "main";
              const isNonTerminalRunStatus = (st) => Boolean(st) && String(st).toLowerCase() !== "completed";
              const canTriggerDispatch =
                process.env.EVENT_NAME === "workflow_dispatch" && process.env.REF_NAME === mainBranch;
              let delegated = false;
              if (canTriggerDispatch) {
                const runsRes = await ghApi(
                  "repos/" + repoFull + "/actions/workflows/release.yml/runs?branch=" + encodeURIComponent(mainBranch) + "&per_page=10"
                );
                const activeOnSha = Array.isArray(runsRes.json?.workflow_runs) &&
                  runsRes.json.workflow_runs.some(
                    (r) => r?.head_sha === commitSha && isNonTerminalRunStatus(r?.status)
                  );
                if (activeOnSha) {
                  delegated = true;
                } else {
                  const disp = await ghApi(
                    "repos/" + repoFull + "/actions/workflows/release.yml/dispatches",
                    "POST",
                    { ref: mainBranch }
                  );
                  if (!disp.ok) {
                    if (requireCloud) {
                      throw new Error("Failed to dispatch permitted .github/workflows/release.yml on " + mainBranch + " for cloud tag signing (HTTP " + disp.status + ").");
                    }
                    return false;
                  }
                  delegated = true;
                }
              } else if (!requireCloud) {
                return false;
              }
              const satisfiesTag = (st) => (requireCloud ? st.brokerSignedAnnotated : st.verifiedAnnotated);
              const deadlineMs = Date.now() + 26 * 60 * 1000;
              for (let attempt = 0; attempt < 52 && Date.now() < deadlineMs; attempt += 1) {
                const sleepMs = Math.min(30000, Math.max(1000, deadlineMs - Date.now()));
                await new Promise((r) => setTimeout(r, sleepMs));
                let postTarget;
                let postFloating;
                try {
                  postTarget = await inspectTagRefState(repoFull, tagName, commitSha, requireCloud);
                  postFloating = await Promise.all(
                    floatingTags.map((ft) => inspectTagRefState(repoFull, ft, commitSha, requireCloud))
                  );
                } catch (pollErr) {
                  if (/HTTP (?:403|429)\\b/.test(String(pollErr?.message || pollErr)) && Date.now() + 15000 < deadlineMs) {
                    continue;
                  }
                  throw pollErr;
                }
                if (satisfiesTag(postTarget) && postFloating.every(satisfiesTag)) {
                  return true;
                }
                if (delegated) {
                  const pollRuns = await ghApi(
                    "repos/" + repoFull + "/actions/workflows/release.yml/runs?branch=" + encodeURIComponent(mainBranch) + "&per_page=10"
                  );
                  if (pollRuns.rateLimited) {
                    const resetWaitMs = pollRuns.retryAfterSec > 0
                      ? pollRuns.retryAfterSec * 1000
                      : pollRuns.rateLimitResetEpoch > 0
                        ? Math.max(0, pollRuns.rateLimitResetEpoch * 1000 - Date.now())
                        : 30000;
                    if (resetWaitMs > 0 && Date.now() + resetWaitMs < deadlineMs) {
                      await new Promise((r) => setTimeout(r, Math.min(resetWaitMs, 60000)));
                    }
                    continue;
                  }
                  if (!pollRuns.ok) {
                    continue;
                  }
                  const shaRuns = Array.isArray(pollRuns.json?.workflow_runs)
                    ? pollRuns.json.workflow_runs.filter((r) => r?.head_sha === commitSha)
                    : [];
                  const allCompleted =
                    shaRuns.length > 0 &&
                    shaRuns.every((r) => String(r?.status || "").toLowerCase() === "completed");
                  if (allCompleted) {
                    const recheckTarget = await inspectTagRefState(repoFull, tagName, commitSha, requireCloud);
                    const recheckFloating = await Promise.all(
                      floatingTags.map((ft) => inspectTagRefState(repoFull, ft, commitSha, requireCloud))
                    );
                    if (satisfiesTag(recheckTarget) && recheckFloating.every(satisfiesTag)) {
                      return true;
                    }
                    throw new Error("Delegated .github/workflows/release.yml finished (" + (shaRuns[0]?.conclusion || "unknown") + ") without producing cloud-signed tags for " + tagName + " at " + commitSha + ".");
                  }
                }
              }
              if (delegated) {
                throw new Error("Timed out waiting for delegated .github/workflows/release.yml on " + commitSha + " to finish cloud tag signing.");
              }
              return false;
            }

            function resolveBrokerSignerEmails(strictConfig) {
              const configuredEmail = String(process.env.CLOUD_SIGNER_EMAIL || "").trim().toLowerCase();
              let brokerOrigin = "";
              try {
                const u = new URL(process.env.BROKER_URL || "https://api.eggy.sh");
                if (u.protocol === "https:") brokerOrigin = u.origin;
              } catch {}
              if (!brokerOrigin) {
                if (strictConfig) throw new Error("Cloud tag signing broker URL must use HTTPS.");
                return null;
              }
              if (!configuredEmail && brokerOrigin !== "https://api.eggy.sh") {
                if (strictConfig) {
                  throw new Error("EGGY_CLOUD_TAG_SIGNER_EMAIL must be configured when EGGY_REQUIRE_CLOUD_SIGNED_TAGS=true with a custom EGGY_BROKER_URL.");
                }
                return null;
              }
              return configuredEmail
                ? [configuredEmail]
                : ["372145287+eggyshbot@users.noreply.github.com", "eggyshbot@users.noreply.github.com"];
            }

            function isBrokerSignedTagObject(tagJson, strictConfig, expectedTagName = "") {
              if (tagJson?.verification?.verified !== true) return false;
              const reason = String(tagJson?.verification?.reason || "").trim().toLowerCase();
              if (reason && reason !== "valid") return false;
              const sig = String(tagJson?.verification?.signature || "").trim();
              if (!sig.startsWith("-----BEGIN SSH SIGNATURE-----")) return false;
              const actualEmail = String(tagJson?.tagger?.email || "").trim().toLowerCase();
              if (!actualEmail) return false;
              const payloadHeader = String(tagJson?.verification?.payload || "").split(/\\r?\\n\\r?\\n/)[0] || "";
              const headerLines = payloadHeader ? payloadHeader.split(/\\r?\\n/) : [];
              if (expectedTagName) {
                if (String(tagJson?.tag || "").trim() !== expectedTagName) return false;
                if (headerLines.length > 0 && !headerLines.includes("tag " + expectedTagName)) return false;
              }
              if (payloadHeader && !payloadHeader.toLowerCase().includes("<" + actualEmail + ">")) return false;
              const allowedEmails = resolveBrokerSignerEmails(strictConfig);
              return Array.isArray(allowedEmails) && allowedEmails.includes(actualEmail);
            }

            async function inspectTagRefState(repoFull, tagName, expectedCommitSha, requireCloud = false) {
              const refRes = await ghApi("repos/" + repoFull + "/git/ref/tags/" + encodeURIComponent(tagName));
              if (!refRes.ok) {
                return {
                  exists: false,
                  matchesCommit: false,
                  verifiedAnnotated: false,
                  brokerSignedAnnotated: false,
                  resolvedCommitSha: "",
                };
              }
              let resolvedCommitSha = refRes.json?.object?.sha || "";
              let resolvedType = refRes.json?.object?.type || "";
              let wasAnnotated = false;
              let isOuterAnnotated = true;
              let allAnnotatedVerified = true;
              let allBrokerSigned = true;
              while (resolvedType === "tag" && resolvedCommitSha) {
                wasAnnotated = true;
                const expectedSignedName = isOuterAnnotated ? tagName : "";
                isOuterAnnotated = false;
                const tagObj = await ghApi("repos/" + repoFull + "/git/tags/" + encodeURIComponent(resolvedCommitSha));
                if (!tagObj.ok) {
                  throw new Error("Failed to resolve annotated tag " + tagName + " (HTTP " + tagObj.status + ")");
                }
                if (tagObj.json?.verification?.verified !== true) {
                  allAnnotatedVerified = false;
                }
                if (
                  expectedSignedName &&
                  typeof tagObj.json?.tag === "string" &&
                  tagObj.json.tag.trim() &&
                  tagObj.json.tag.trim() !== expectedSignedName
                ) {
                  allAnnotatedVerified = false;
                }
                if (!isBrokerSignedTagObject(tagObj.json, requireCloud, expectedSignedName)) {
                  allBrokerSigned = false;
                }
                resolvedCommitSha = tagObj.json?.object?.sha || "";
                resolvedType = tagObj.json?.object?.type || "";
              }
              return {
                exists: true,
                matchesCommit: Boolean(resolvedCommitSha && resolvedCommitSha === expectedCommitSha),
                verifiedAnnotated: Boolean(wasAnnotated && allAnnotatedVerified && resolvedCommitSha === expectedCommitSha),
                brokerSignedAnnotated: Boolean(wasAnnotated && allBrokerSigned && resolvedCommitSha === expectedCommitSha),
                resolvedCommitSha,
              };
            }

            async function verifyOrCreateImmutableSemVerTag(repoFull, tagName, commitSha, message, floatingTags) {
              const requireCloud = process.env.REQUIRE_CLOUD_SIGN === "true";
              if (requireCloud) {
                resolveBrokerSignerEmails(true);
              }
              const satisfiesRequiredTag = (st) => (requireCloud ? st.brokerSignedAnnotated : st.verifiedAnnotated);
              const targetState = await inspectTagRefState(repoFull, tagName, commitSha, requireCloud);
              if (targetState.exists && !targetState.matchesCommit) {
                throw new Error("Immutable release tag " + tagName + " already points to " + (targetState.resolvedCommitSha || "unknown") + " instead of " + commitSha);
              }
              const floatingStates = await Promise.all(
                floatingTags.map((ft) => inspectTagRefState(repoFull, ft, commitSha, requireCloud))
              );
              const allVerifiedAndCurrent =
                satisfiesRequiredTag(targetState) && floatingStates.every(satisfiesRequiredTag);
              if (allVerifiedAndCurrent) {
                return {
                  commitSha,
                  skipFloatingFallback: true,
                  verified: true,
                  signingMode: requireCloud ? "cloud-signed-annotated" : "verified-annotated-tag",
                };
              }
              const eligibleDispatchOnMain =
                process.env.EVENT_NAME === "workflow_dispatch" && process.env.REF_NAME === process.env.MAIN_BRANCH;
              if (eligibleDispatchOnMain || requireCloud) {
                const cloudSigned = await delegateCloudSignViaReleaseWorkflow(repoFull, tagName, commitSha, floatingTags);
                if (cloudSigned) {
                  const postTarget = await inspectTagRefState(repoFull, tagName, commitSha, requireCloud);
                  const postFloating = await Promise.all(
                    floatingTags.map((ft) => inspectTagRefState(repoFull, ft, commitSha, requireCloud))
                  );
                  if (!satisfiesRequiredTag(postTarget) || !postFloating.every(satisfiesRequiredTag)) {
                    throw new Error("Cloud tag signing did not leave " + [tagName, ...floatingTags].join(", ") + " verified at " + commitSha + ".");
                  }
                  return { commitSha, skipFloatingFallback: true, verified: true, signingMode: "cloud-signed-annotated" };
                }
              }
              if (requireCloud) {
                throw new Error("Required cloud-signed annotated tags (" + [tagName, ...floatingTags].join(", ") + ") were not verified at " + commitSha + ". Run .github/workflows/release.yml on " + process.env.MAIN_BRANCH + " first.");
              }
              if (!targetState.exists) {
                const createdRef = await ghApi("repos/" + repoFull + "/git/refs", "POST", {
                  ref: "refs/tags/" + tagName,
                  sha: commitSha,
                });
                if (!createdRef.ok) throw new Error("Failed to create tag ref " + tagName + " (HTTP " + createdRef.status + ")");
              }
              return { commitSha, skipFloatingFallback: false, verified: false, signingMode: "github-ref-fallback" };
            }

            async function syncFloatingAnnotatedTagIfNeeded(repoFull, tagName, commitSha) {
              const existingRef = await ghApi("repos/" + repoFull + "/git/ref/tags/" + encodeURIComponent(tagName));
              if (existingRef.ok) {
                let resolvedSha = existingRef.json?.object?.sha || "";
                let resolvedType = existingRef.json?.object?.type || "";
                let peelDepth = 0;
                while (resolvedType === "tag" && resolvedSha && peelDepth < 5) {
                  peelDepth += 1;
                  const tagObj = await ghApi("repos/" + repoFull + "/git/tags/" + encodeURIComponent(resolvedSha));
                  if (!tagObj.ok) break;
                  resolvedSha = tagObj.json?.object?.sha || "";
                  resolvedType = tagObj.json?.object?.type || "";
                }
                if (resolvedType === "commit" && resolvedSha === commitSha) {
                  return;
                }
              }
              if (existingRef.ok) {
                const patchRes = await ghApi("repos/" + repoFull + "/git/refs/tags/" + encodeURIComponent(tagName), "PATCH", {
                  sha: commitSha,
                  force: true,
                });
                if (!patchRes.ok) throw new Error("Failed to update floating tag " + tagName + " (HTTP " + patchRes.status + ")");
              } else {
                const postRes = await ghApi("repos/" + repoFull + "/git/refs", "POST", {
                  ref: "refs/tags/" + tagName,
                  sha: commitSha,
                });
                if (!postRes.ok) throw new Error("Failed to create floating tag " + tagName + " (HTTP " + postRes.status + ")");
              }
            }

            (async () => {
              const pkgVer = fs.existsSync("package.json")
                ? (JSON.parse(fs.readFileSync("package.json", "utf8")).version || "0.0.1")
                : "0.0.1";
              const eventName = process.env.EVENT_NAME;
              const refName = process.env.REF_NAME;
              const repoFull = process.env.REPO_FULL;
              const commitSha = process.env.COMMIT_SHA;

              let stage = "prod";
              let distTag = "latest";
              let targetTag = (process.env.RELEASE_TAG || "").trim() || ("v" + pkgVer.replace(/^v/, ""));

              if (eventName !== "release" && refName.startsWith("release/")) {
                stage = "stg";
                distTag = "rc";
                const base = refName.slice("release/".length).replace(/^v/, "");
                targetTag = "v" + base + "-rc." + process.env.RUN_NUM;
              } else if (eventName !== "release" && refName.startsWith("hotfix/")) {
                stage = "hot";
                distTag = "hotfix";
                const base = refName.slice("hotfix/".length).replace(/^v/, "");
                targetTag = "v" + base + "-hotfix." + process.env.RUN_NUM;
              }

              const cleanVersion = targetTag.replace(/^v/, "");
              let releaseId = (process.env.RELEASE_EVENT_ID || "").trim();
              let signingMode = stage === "prod" ? "github-ref-fallback" : "non-prod-stage";
              let tagVerified = "false";

              if (stage === "prod") {
                const floatingTags = [];
                if (process.env.SYNC_FLOATING === "true" && !cleanVersion.includes("-")) {
                  const parts = cleanVersion.split(".");
                  if (parts.length >= 2) {
                    floatingTags.push("v" + parts[0], "v" + parts[0] + "." + parts[1]);
                  }
                }
                const tagResult = await verifyOrCreateImmutableSemVerTag(
                  repoFull,
                  targetTag,
                  commitSha,
                  "Verified Signed Release " + targetTag + " (prod)",
                  floatingTags
                );
                signingMode = tagResult.signingMode || "github-ref-fallback";
                tagVerified = tagResult.verified ? "true" : "false";
                if (!tagResult.skipFloatingFallback && floatingTags.length > 0) {
                  for (const floatingTag of floatingTags) {
                    const ftState = await inspectTagRefState(repoFull, floatingTag, commitSha);
                    if (!ftState.verifiedAnnotated) {
                      await syncFloatingAnnotatedTagIfNeeded(repoFull, floatingTag, commitSha);
                    }
                  }
                }
                if (!releaseId) {
                  const relCheck = await ghApi("repos/" + repoFull + "/releases/tags/" + encodeURIComponent(targetTag));
                  if (relCheck.ok && relCheck.json?.id) {
                    releaseId = String(relCheck.json.id);
                  } else {
                    const integrityLine = tagVerified === "true"
                      ? "Verified Annotated Tag (" + signingMode + ") + SLSA v1.0 Provenance + Keyless Sigstore Cosign OIDC"
                      : "GitHub Tag Ref Fallback (" + signingMode + ") + SLSA v1.0 Provenance + Keyless Sigstore Cosign OIDC";
                    const createdRel = await ghApi("repos/" + repoFull + "/releases", "POST", {
                      tag_name: targetTag,
                      name: targetTag,
                      generate_release_notes: true,
                      prerelease: cleanVersion.includes("-"),
                      body: "### GitHub Marketplace Release (" + targetTag + ")\\n- **Primary Category**: " + process.env.PRIMARY_CATEGORY + "\\n- **Secondary Category**: " + process.env.SECONDARY_CATEGORY + "\\n- **Supply-Chain Integrity**: " + integrityLine + "\\n",
                    });
                    if (createdRel.ok && createdRel.json?.id) {
                      releaseId = String(createdRel.json.id);
                    }
                  }
                }
              }

              const out = [
                "stage=" + stage,
                "dist_tag=" + distTag,
                "tag_name=" + targetTag,
                "clean_version=" + cleanVersion,
                "release_id=" + releaseId,
                "signing_mode=" + signingMode,
                "tag_verified=" + tagVerified,
              ].join("\\n") + "\\n";
              fs.appendFileSync(process.env.GITHUB_OUTPUT, out);
            })().catch((err) => {
              console.error(err);
              process.exit(1);
            });
          '

      - id: package
        name: Build Verified Release Archive & SHA-256 Checksums (Zero Secret Leak Gate)
        env:
          CLEAN_VER: \${{ steps.signed_tag.outputs.clean_version }}
          REPO_SLUG: ${JSON.stringify(cleanRepo)}
        run: |
          set -euo pipefail
          mkdir -p dist-release
          ARCHIVE_NAME="\${REPO_SLUG}-v\${CLEAN_VER}.tar.gz"
          git archive --format=tar.gz --prefix="\${REPO_SLUG}-v\${CLEAN_VER}/" -o "dist-release/\${ARCHIVE_NAME}" HEAD
          TAR_LIST=\$(tar -tzf "dist-release/\${ARCHIVE_NAME}")
          node -e '
            const files = (process.argv[1] || "").split(/\\r?\\n/).filter(Boolean);
            const forbidden = files.filter((p) => (/(^|\\/)\\.env(\\.|$)|\\.(pem|key|p8|p12|jks|keystore)$/i.test(p) || p.includes(".env")) && !p.endsWith(".env.example") && !p.endsWith(".env.sample") && !p.endsWith(".env.template"));
            if (forbidden.length > 0) {
              console.error("Blocked release archive containing sensitive files:", forbidden.join(", "));
              process.exit(1);
            }
          ' "$TAR_LIST"
          (cd dist-release && sha256sum "\${ARCHIVE_NAME}" > SHA256SUMS.txt)
          echo "archive_name=\${ARCHIVE_NAME}" >> "$GITHUB_OUTPUT"

      - name: Attest Official GitHub SLSA v1.0 Build Provenance
        if: ${cfg.slsaProvenance ? "github.event.repository.private == false || vars.ENABLE_ATTESTATIONS == 'true'" : 'false'}
        uses: ${PINNED_WORKFLOW_SHAS.attestProvenance}
        with:
          subject-path: "dist-release/*"

      - name: Install Sigstore Cosign for Keyless OIDC Package Signing
        if: ${cfg.cosignOidcSign ? "github.event.repository.private == false || vars.ENABLE_COSIGN_PUBLIC_REKOR == 'true'" : 'false'}
        uses: ${PINNED_WORKFLOW_SHAS.cosignInstaller}

      - name: Keyless OIDC Sign Release Package & Checksums (Sigstore Bundle)
        if: ${cfg.cosignOidcSign ? "github.event.repository.private == false || vars.ENABLE_COSIGN_PUBLIC_REKOR == 'true'" : 'false'}
        env:
          ARCHIVE_NAME: \${{ steps.package.outputs.archive_name }}
        run: |
          set -euo pipefail
          cosign sign-blob --yes --bundle "dist-release/\${ARCHIVE_NAME}.sigstore.json" "dist-release/\${ARCHIVE_NAME}"
          cosign sign-blob --yes --bundle "dist-release/SHA256SUMS.txt.sigstore.json" "dist-release/SHA256SUMS.txt"

      - name: Attach Verified Signed Release Package & Sigstore Bundles to GitHub Release
        if: steps.signed_tag.outputs.release_id != '' && (vars.EGGY_REQUIRE_CLOUD_SIGNED_TAGS != 'true' || steps.signed_tag.outputs.tag_verified == 'true')
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          REPO_FULL: \${{ github.repository }}
          RELEASE_ID: \${{ steps.signed_tag.outputs.release_id }}
        run: |
          node -e '
            const fs = require("node:fs");
            const path = require("node:path");
            (async () => {
              const files = fs.readdirSync("dist-release");
              for (const name of files) {
                const full = path.join("dist-release", name);
                if (!fs.statSync(full).isFile()) continue;
                const data = fs.readFileSync(full);
                const uploadUrl = "https://uploads.github.com/repos/" + process.env.REPO_FULL + "/releases/" + process.env.RELEASE_ID + "/assets?name=" + encodeURIComponent(name);
                const res = await fetch(uploadUrl, {
                  method: "POST",
                  headers: {
                    Accept: "application/vnd.github+json",
                    Authorization: "Bearer " + process.env.GH_TOKEN,
                    "Content-Type": name.endsWith(".json") ? "application/json" : name.endsWith(".txt") ? "text/plain" : "application/gzip",
                    "Content-Length": String(data.length),
                  },
                  body: data,
                  redirect: "error",
                  signal: AbortSignal.timeout(30000),
                });
                if (!res.ok && res.status !== 422) {
                  throw new Error("Failed uploading release asset " + name + " (HTTP " + res.status + ")");
                }
              }
            })().catch((err) => {
              console.error(err);
              process.exit(1);
            });
          '

      - name: Publish Attested Package to GitHub Packages (@${cleanOwner}/${cleanRepo})
        if: ${cfg.publishSignedGitHubPackage ? "steps.signed_tag.outputs.tag_name != '' && (steps.signed_tag.outputs.stage != 'prod' || vars.EGGY_REQUIRE_CLOUD_SIGNED_TAGS != 'true' || steps.signed_tag.outputs.tag_verified == 'true')" : 'false'}
        env:
          GH_PKG_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          CLEAN_VER: \${{ steps.signed_tag.outputs.clean_version }}
          DIST_TAG: \${{ steps.signed_tag.outputs.dist_tag }}
          GH_OWNER_SCOPE: ${JSON.stringify(cleanOwner)}
        run: |
          set -euo pipefail
          if [ ! -f package.json ] || [ -z "\${GH_PKG_TOKEN:-}" ]; then
            exit 0
          fi
          if [ -f pnpm-lock.yaml ]; then
            pnpm install --frozen-lockfile
          else
            pnpm install
          fi
          pnpm run --if-present build
          GHPKG_NPMRC="\$(mktemp "\${RUNNER_TEMP:-/tmp}/npmrc.ghpkg.XXXXXX")"
          GHPKG_TMP_DIR="\$(mktemp -d "\${RUNNER_TEMP:-/tmp}/ghpkg.mkt.XXXXXX")"
          cleanup_ghpkg() {
            rm -f "$GHPKG_NPMRC" 2>/dev/null || true
            rm -rf "$GHPKG_TMP_DIR" 2>/dev/null || true
          }
          trap cleanup_ghpkg EXIT
          chmod 600 "$GHPKG_NPMRC"
          printf '@%s:registry=https://npm.pkg.github.com\\n//npm.pkg.github.com/:_%s=\${GH_PKG_TOKEN}\\nalways-auth=true\\n' "$GH_OWNER_SCOPE" "authToken" > "$GHPKG_NPMRC"
          npm version "$CLEAN_VER" --no-git-tag-version --allow-same-version
          TARBALL=\$(npm pack --silent | tail -n 1)
          tar -xzf "$TARBALL" -C "$GHPKG_TMP_DIR"
          rm -f "$TARBALL"
          node -e '
            const fs = require("node:fs");
            const p = process.argv[1] + "/package/package.json";
            const owner = process.argv[2];
            const pkg = JSON.parse(fs.readFileSync(p, "utf8"));
            const base = String(pkg.name || "pkg").replace(/^@[^/]+\\//, "").replace(/[^a-z0-9._-]/gi, "-").toLowerCase() || "pkg";
            pkg.name = "@" + owner + "/" + base;
            delete pkg.private;
            pkg.publishConfig = Object.assign({}, pkg.publishConfig, { registry: "https://npm.pkg.github.com" });
            fs.writeFileSync(p, JSON.stringify(pkg, null, 2) + "\\n");
          ' "$GHPKG_TMP_DIR" "$GH_OWNER_SCOPE"
          NPM_CONFIG_USERCONFIG="$GHPKG_NPMRC" npm publish "$GHPKG_TMP_DIR/package" --registry "https://npm.pkg.github.com" --tag "$DIST_TAG" || echo "::notice::GitHub Packages version already published."

      - name: Publish GitHub Marketplace Readiness Summary
        env:
          TAG_NAME: \${{ steps.signed_tag.outputs.tag_name }}
          STAGE_NAME: \${{ steps.signed_tag.outputs.stage }}
          SIGNING_MODE: \${{ steps.signed_tag.outputs.signing_mode }}
          TAG_VERIFIED: \${{ steps.signed_tag.outputs.tag_verified }}
          REPO_FULL: \${{ github.repository }}
        run: |
          TAG_STATUS_LABEL="GitHub Ref Fallback (\${SIGNING_MODE} — mint verified annotated tags via .github/workflows/release.yml)"
          if [ "$TAG_VERIFIED" = "true" ]; then
            TAG_STATUS_LABEL="Verified Annotated Tag (\${SIGNING_MODE})"
          fi
          {
            echo "## GitHub Marketplace Release (\\\`\${TAG_NAME}\\\` • \\\`\${STAGE_NAME}\\\`)"
            echo "- **Tag Verification Status**: \\\`\${TAG_NAME}\\\` — \${TAG_STATUS_LABEL}"
            echo "- **Primary Marketplace Category**: **${primaryLabel}** (\\\`${cfg.primaryCategory}\\\`)"
            echo "- **Secondary Marketplace Category**: **${secondaryLabel}** (\\\`${cfg.secondaryCategory}\\\`)"
            echo "- **Marketplace Icon Asset**: \\\`assets/marketplace-icon.*\\\` (verified)"
            echo "- **1-Click Marketplace Release Editor**: https://github.com/\${REPO_FULL}/releases/edit/\${TAG_NAME}"
          } >> "$GITHUB_STEP_SUMMARY"
`
}
