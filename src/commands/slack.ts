/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { execFileSync } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { CliError, resolveGitHubToken } from '../auth.js'
import { stampEggyGeneratedFileHeader } from '../blueprints/generated-header.js'
import { upsertVercelEnvVarPrivate } from '../blueprints/secret-env-policy.js'
import { defaultExecRunner, type ExecRunner } from '../git.js'
import { createGitHubClient, inspectRemoteRepositoryProtection } from '../github.js'
import type { Prompter } from '../prompts.js'
import { parseGitHubRepoFromRemoteUrl } from './push.js'

export const SLACK_PRESETS = ['full', 'compact'] as const
export type SlackPreset = (typeof SLACK_PRESETS)[number]

export const SLACK_CONFLICT_POLICIES = ['prefix-conflict', 'reuse', 'prefix-all'] as const
export type SlackConflictPolicy = (typeof SLACK_CONFLICT_POLICIES)[number]

export const SLACK_CHANNEL_KEYS = [
  'executive',
  'agy',
  'tern',
  'github',
  'ci',
  'releases',
  'coderabbit',
  'codeql',
  'vercel',
  'sentry',
  'betterstack',
  'observability',
  'resend',
  'whatsapp',
  'sms',
  'telegram',
  'notifications',
  'supabase',
  'upstash',
  'cloudflare',
  'billing',
  'support',
  'auth',
  'watchdog'
] as const
export type SlackChannelKey = (typeof SLACK_CHANNEL_KEYS)[number]

export interface SlackChannelSpec {
  key: SlackChannelKey
  channelName: string
  envVar: string
  isPrivate: boolean
  topic: string
}

export interface SlackChannelCatalog {
  prefix: string
  preset: SlackPreset
  channelsToCreate: Array<{
    name: string
    isPrivate: boolean
    topic: string
    keys: SlackChannelKey[]
  }>
  keyToChannelName: Record<SlackChannelKey, string>
  keyToEnvVar: Record<SlackChannelKey, string>
}

export interface SlackWorkflowOptions {
  cwd?: string
  homeDirectory?: string
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  fetchImpl?: typeof fetch
  openBrowserImpl?: (url: string) => boolean
  prompter?: Prompter
  isInteractiveTty?: boolean
  yes?: boolean
  dryRun?: boolean
  scaffoldOnly?: boolean
  noScaffold?: boolean
  noMountRoutes?: boolean
  noBrowser?: boolean
  noSyncSecrets?: boolean
  noSyncVercel?: boolean
  noSyncWebhooks?: boolean
  noPrefix?: boolean
  renameLegacyPrefix?: boolean
  onConflict?: string
  allStages?: boolean
  allPrivate?: boolean
  setupLocal?: boolean
  withTern?: boolean
  testPing?: boolean
  prefix?: string
  preset?: string
  appName?: string
  appDomain?: string
  ownerEmail?: string
  ownerUserId?: string
  repo?: string
  mainBranch?: string
  log?: (msg: string) => void
}

export interface SlackWorkflowResult {
  mode: 'dry-run' | 'scaffold-only' | 'provisioned'
  prefix: string
  repoSlug: string
  preset: SlackPreset
  conflictPolicy: SlackConflictPolicy
  appName: string
  repository: string | null
  mainBranch: string
  license: string
  appDomain: string | null
  workspaceName: string | null
  ownerResolved: boolean
  channelCount: number
  createdChannels: string[]
  reusedChannels: string[]
  renamedChannels: string[]
  writtenFiles: string[]
  mountedRouteFiles: string[]
  updatedEnvFiles: string[]
  localBridgesInstalled: string[]
  syncedGithubSecrets: string[]
  syncedVercelProjects: string[]
  registeredWebhooks: string[]
  vercelWebhookRegistered: boolean
  testPingSentCount: number
  browserOpened: boolean
  openedBrowserUrl: string | null
  warnings: string[]
}

const SLACK_BRIDGE_SECRET_KEYS = [
  'VERCEL_WEBHOOK_SECRET',
  'SENTRY_WEBHOOK_SECRET',
  'BETTERSTACK_WEBHOOK_SECRET',
  'EGGY_SLACK_BRIDGE_SECRET'
] as const

const SENSITIVE_SUBPROCESS_ENV_KEYS = [
  'SLACK_BOT_TOKEN',
  'SLACK_GITHUB_WEBHOOK_SECRET',
  'VERCEL_TOKEN',
  'VERCEL_WEBHOOK_SECRET',
  'SENTRY_WEBHOOK_SECRET',
  'BETTERSTACK_WEBHOOK_SECRET',
  'EGGY_SLACK_BRIDGE_SECRET',
  'NPM_TOKEN',
  'CLOUDFLARE_API_TOKEN',
  'RESEND_API_KEY',
  'POLAR_ACCESS_TOKEN',
  'STRIPE_SECRET_KEY'
] as const

const CHANNEL_BASE_SPECS: Record<
  SlackChannelKey,
  { suffix: string; envVar: string; isPrivate: boolean; topic: string; compactGroup: string }
> = {
  executive: {
    suffix: 'executive',
    envVar: 'SLACK_CHANNEL_EXECUTIVE',
    isPrivate: true,
    topic: 'Founder/Owner private escalations & critical operational alerts (Zero-PII)',
    compactGroup: 'executive'
  },
  agy: {
    suffix: 'agy',
    envVar: 'SLACK_CHANNEL_AGY',
    isPrivate: false,
    topic: 'Antigravity (AGY) agent turns, hook alerts, and task completions',
    compactGroup: 'watchdog'
  },
  tern: {
    suffix: 'tern',
    envVar: 'SLACK_CHANNEL_TERN',
    isPrivate: false,
    topic: 'Tern terminal multiplexing events, long-running commands, and pane exits',
    compactGroup: 'watchdog'
  },
  github: {
    suffix: 'github',
    envVar: 'SLACK_CHANNEL_GITHUB',
    isPrivate: false,
    topic: 'GitHub App webhooks, PRs, Issues, and Ruleset governance events',
    compactGroup: 'github'
  },
  ci: {
    suffix: 'ci',
    envVar: 'SLACK_CHANNEL_CI',
    isPrivate: false,
    topic: 'GitHub Actions CI, ESLint, typecheck, and Codecov coverage reports',
    compactGroup: 'ci'
  },
  releases: {
    suffix: 'releases',
    envVar: 'SLACK_CHANNEL_RELEASES',
    isPrivate: false,
    topic: 'SemVer releases, signed tags, and package registry publishes',
    compactGroup: 'releases'
  },
  coderabbit: {
    suffix: 'coderabbit',
    envVar: 'SLACK_CHANNEL_CODERABBIT',
    isPrivate: false,
    topic: 'CodeRabbit AI PR reviews and actionable review summaries',
    compactGroup: 'github'
  },
  codeql: {
    suffix: 'codeql-security',
    envVar: 'SLACK_CHANNEL_CODEQL',
    isPrivate: false,
    topic: 'CodeQL SAST, Dependabot security updates, and secret/Trojan-Source scans',
    compactGroup: 'security'
  },
  vercel: {
    suffix: 'vercel',
    envVar: 'SLACK_CHANNEL_VERCEL',
    isPrivate: false,
    topic: 'Vercel deployments, build errors, and serverless cron status',
    compactGroup: 'deployments'
  },
  sentry: {
    suffix: 'sentry',
    envVar: 'SLACK_CHANNEL_SENTRY',
    isPrivate: false,
    topic: 'Sentry runtime exceptions and zero-PII error telemetry alerts',
    compactGroup: 'observability'
  },
  betterstack: {
    suffix: 'betterstack',
    envVar: 'SLACK_CHANNEL_BETTERSTACK',
    isPrivate: false,
    topic: 'Better Stack Uptime incidents, probes, and status monitor events',
    compactGroup: 'observability'
  },
  observability: {
    suffix: 'observability',
    envVar: 'SLACK_CHANNEL_OBSERVABILITY',
    isPrivate: false,
    topic: 'Axiom OpenTelemetry (OTLP) and PostHog zero-PII observability alerts',
    compactGroup: 'observability'
  },
  resend: {
    suffix: 'resend',
    envVar: 'SLACK_CHANNEL_RESEND',
    isPrivate: false,
    topic: 'Resend transactional/inbound email webhooks (bounces, complaints, masked metadata)',
    compactGroup: 'watchdog'
  },
  whatsapp: {
    suffix: 'whatsapp',
    envVar: 'SLACK_CHANNEL_WHATSAPP',
    isPrivate: false,
    topic: 'Meta WhatsApp Cloud API delivery, template readiness, and webhook alerts (Zero-OTP)',
    compactGroup: 'watchdog'
  },
  sms: {
    suffix: 'sms',
    envVar: 'SLACK_CHANNEL_SMS',
    isPrivate: false,
    topic: 'SMS providers (Twilio, Zenziva, Telnyx, Vonage, AWS SNS) balance & failover alerts',
    compactGroup: 'watchdog'
  },
  telegram: {
    suffix: 'telegram',
    envVar: 'SLACK_CHANNEL_TELEGRAM',
    isPrivate: false,
    topic: 'Telegram Bot API & Gateway API operational alerts and webhook events',
    compactGroup: 'watchdog'
  },
  notifications: {
    suffix: 'notifications',
    envVar: 'SLACK_CHANNEL_NOTIFICATIONS',
    isPrivate: false,
    topic: 'Ably Realtime, Pusher Channels, and Web Push VAPID delivery alerts',
    compactGroup: 'watchdog'
  },
  supabase: {
    suffix: 'supabase',
    envVar: 'SLACK_CHANNEL_SUPABASE',
    isPrivate: false,
    topic: 'Supabase / PostgreSQL reachability, auto-restore, and pooler alerts',
    compactGroup: 'deployments'
  },
  upstash: {
    suffix: 'upstash',
    envVar: 'SLACK_CHANNEL_UPSTASH',
    isPrivate: false,
    topic: 'Upstash Serverless Redis anti-replay and QStash background queue alerts',
    compactGroup: 'deployments'
  },
  cloudflare: {
    suffix: 'cloudflare',
    envVar: 'SLACK_CHANNEL_CLOUDFLARE',
    isPrivate: false,
    topic: 'Cloudflare DDoS, SSL, Turnstile anti-bot, and R2 storage alerts',
    compactGroup: 'security'
  },
  billing: {
    suffix: 'billing',
    envVar: 'SLACK_CHANNEL_BILLING',
    isPrivate: false,
    topic: 'Polar.sh MoR & Stripe subscription lifecycle and payment alerts (Zero-PII)',
    compactGroup: 'watchdog'
  },
  support: {
    suffix: 'support',
    envVar: 'SLACK_CHANNEL_SUPPORT',
    isPrivate: false,
    topic: 'Support tickets and status incident alerts',
    compactGroup: 'watchdog'
  },
  auth: {
    suffix: 'auth-security',
    envVar: 'SLACK_CHANNEL_AUTH',
    isPrivate: false,
    topic: 'Backoffice VPN gate, RBAC mutations, and OAuth security alerts',
    compactGroup: 'security'
  },
  watchdog: {
    suffix: 'watchdog',
    envVar: 'SLACK_CHANNEL_WATCHDOG',
    isPrivate: false,
    topic: '3rd-party integration watchdog digest across connected services',
    compactGroup: 'watchdog'
  }
}

const COMPACT_GROUP_TOPICS: Record<string, { isPrivate: boolean; topic: string }> = {
  executive: {
    isPrivate: true,
    topic: 'Founder/Owner private escalations & critical alerts (Zero-PII)'
  },
  github: {
    isPrivate: false,
    topic: 'GitHub PRs, Issues, Installations, and CodeRabbit AI reviews'
  },
  ci: {
    isPrivate: false,
    topic: 'GitHub Actions CI, ESLint, typecheck, and Codecov coverage reports'
  },
  releases: {
    isPrivate: false,
    topic: 'SemVer releases, signed tags, and package publishes'
  },
  security: {
    isPrivate: false,
    topic: 'CodeQL SAST, Dependabot, Cloudflare DDoS/SSL, and Auth/RBAC security alerts'
  },
  deployments: {
    isPrivate: false,
    topic: 'Vercel/Coolify deployments, Supabase DB, and Upstash Redis/QStash alerts'
  },
  observability: {
    isPrivate: false,
    topic: 'Sentry errors, Axiom OTLP, PostHog analytics, and Better Stack uptime'
  },
  watchdog: {
    isPrivate: false,
    topic: 'Resend, WhatsApp, SMS, Telegram, Realtime/Push, Billing, Support, & Watchdog alerts'
  }
}

function buildSanitizedSubprocessEnv(baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = { ...baseEnv }
  for (const key of SENSITIVE_SUBPROCESS_ENV_KEYS) {
    delete clean[key]
  }
  return clean
}

function assertNotSymlinkTarget(filePath: string, rootDir?: string): void {
  const absPath = resolve(filePath)
  let lst: ReturnType<typeof lstatSync> | null = null
  try {
    lst = lstatSync(absPath)
  } catch {
    lst = null
  }
  if (lst?.isSymbolicLink()) {
    throw new CliError(`Refusing to overwrite symbolic link '${filePath}' for security.`)
  }
  if (!rootDir) return

  const resolvedRoot = resolve(rootDir)
  mkdirSync(resolvedRoot, { recursive: true })
  if (lstatSync(resolvedRoot).isSymbolicLink()) {
    throw new CliError(`Refusing to write inside symlinked root directory '${resolvedRoot}'.`)
  }
  const realRoot = realpathSync(resolvedRoot)
  if (
    absPath === resolvedRoot ||
    (!absPath.startsWith(`${resolvedRoot}${sep}`) &&
      !absPath.startsWith(`${resolvedRoot}/`) &&
      !absPath.startsWith(`${resolvedRoot}\\`))
  ) {
    throw new CliError(`Refusing to write '${filePath}' outside root directory '${resolvedRoot}'.`)
  }

  let cursor = dirname(absPath)
  while (cursor.length >= resolvedRoot.length) {
    let curLst: ReturnType<typeof lstatSync> | null = null
    try {
      curLst = lstatSync(cursor)
    } catch {
      curLst = null
    }
    if (curLst) {
      if (curLst.isSymbolicLink()) {
        throw new CliError(
          `Refusing to write '${filePath}' through symlinked ancestor directory '${cursor}'.`
        )
      }
      const realAncestor = realpathSync(cursor)
      if (
        realAncestor !== realRoot &&
        !realAncestor.startsWith(`${realRoot}${sep}`) &&
        !realAncestor.startsWith(`${realRoot}/`) &&
        !realAncestor.startsWith(`${realRoot}\\`)
      ) {
        throw new CliError(
          `Refusing to write '${filePath}' outside root directory '${resolvedRoot}'.`
        )
      }
      break
    }
    const nextCursor = dirname(cursor)
    if (nextCursor === cursor) break
    cursor = nextCursor
  }
}

function stripTrailingChar(value: string, charCode: number): string {
  let end = value.length
  while (end > 0 && value.charCodeAt(end - 1) === charCode) {
    end -= 1
  }
  return value.slice(0, end)
}

function stripTrailingSlashes(value: string): string {
  return stripTrailingChar(value, 47)
}

export function normalizeSlackPrefix(rawPrefix?: string, fallbackRepoName?: string): string {
  let raw = (rawPrefix || fallbackRepoName || 'app').trim().toLowerCase()
  if (raw.startsWith('@')) {
    const slashIdx = raw.indexOf('/')
    if (slashIdx > 1) {
      raw = raw.slice(slashIdx + 1)
    }
  }
  let normalized = ''
  let prevDash = false
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    const isAlphaNum =
      (code >= 97 && code <= 122) || (code >= 48 && code <= 57)
    if (isAlphaNum) {
      normalized += raw[i]
      prevDash = false
    } else if (normalized.length > 0 && !prevDash) {
      normalized += '-'
      prevDash = true
    }
  }
  const candidate = stripTrailingChar(
    stripTrailingChar(normalized, 45).slice(0, 20),
    45
  )
  return candidate.length >= 2 ? candidate : 'app'
}

export function normalizeSlackPreset(raw?: string): SlackPreset {
  const val = (raw || 'full').trim().toLowerCase()
  if (val === 'full' || val === 'compact') return val
  throw new CliError(`Invalid --preset '${raw}'. Expected one of: ${SLACK_PRESETS.join(', ')}.`)
}

export function normalizeSlackConflictPolicy(raw?: string): SlackConflictPolicy {
  const val = (raw || 'prefix-conflict').trim().toLowerCase()
  if (val === 'prefix-conflict' || val === 'reuse' || val === 'prefix-all') return val
  throw new CliError(
    `Invalid --on-conflict '${raw}'. Expected one of: ${SLACK_CONFLICT_POLICIES.join(', ')}.`
  )
}

export function buildSlackChannelCatalog(
  prefixRaw: string | undefined,
  preset: SlackPreset
): SlackChannelCatalog {
  const prefix = prefixRaw && prefixRaw.trim() ? normalizeSlackPrefix(prefixRaw) : ''
  const keyToChannelName = {} as Record<SlackChannelKey, string>
  const keyToEnvVar = {} as Record<SlackChannelKey, string>

  if (preset === 'full') {
    const channelsToCreate = SLACK_CHANNEL_KEYS.map((key) => {
      const spec = CHANNEL_BASE_SPECS[key]
      const name = (prefix ? `${prefix}-${spec.suffix}` : spec.suffix).slice(0, 80)
      keyToChannelName[key] = name
      keyToEnvVar[key] = spec.envVar
      return {
        name,
        isPrivate: spec.isPrivate,
        topic: spec.topic,
        keys: [key]
      }
    })
    return { prefix, preset, channelsToCreate, keyToChannelName, keyToEnvVar }
  }

  const groupMap = new Map<
    string,
    { name: string; isPrivate: boolean; topic: string; keys: SlackChannelKey[] }
  >()
  for (const key of SLACK_CHANNEL_KEYS) {
    const spec = CHANNEL_BASE_SPECS[key]
    const group = spec.compactGroup
    const meta = COMPACT_GROUP_TOPICS[group] ?? COMPACT_GROUP_TOPICS.watchdog!
    const name = (prefix ? `${prefix}-${group}` : group).slice(0, 80)
    keyToChannelName[key] = name
    keyToEnvVar[key] = spec.envVar
    const existing = groupMap.get(group)
    if (existing) {
      existing.keys.push(key)
    } else {
      groupMap.set(group, {
        name,
        isPrivate: meta.isPrivate,
        topic: meta.topic,
        keys: [key]
      })
    }
  }
  return {
    prefix,
    preset,
    channelsToCreate: Array.from(groupMap.values()),
    keyToChannelName,
    keyToEnvVar
  }
}

export function renderSlackAppManifest(params: {
  appName: string
  description?: string
}): string {
  const cleanName = params.appName.trim().slice(0, 35) || 'Project Ops'
  const cleanDesc = (
    params.description ||
    'Zero-PII operational alerting hub for CI/CD, deployments, security, messaging, billing, and observability.'
  )
    .trim()
    .slice(0, 140)
  return `${JSON.stringify(
    {
      display_information: {
        name: cleanName,
        description: cleanDesc,
        background_color: '#111111'
      },
      features: {
        bot_user: {
          display_name: cleanName,
          always_online: true
        },
        incoming_webhooks: {
          incoming_webhooks_enabled: true
        }
      },
      oauth_config: {
        scopes: {
          bot: [
            'chat:write',
            'chat:write.public',
            'channels:manage',
            'channels:read',
            'channels:join',
            'groups:write',
            'groups:read',
            'im:write',
            'users:read',
            'users:read.email',
            'incoming-webhook'
          ]
        }
      },
      settings: {
        org_deploy_enabled: false,
        socket_mode_enabled: false,
        token_rotation_enabled: false
      }
    },
    null,
    2
  )}\n`
}

export function renderUserSlackOpsRuntimeModule(params: {
  prefix?: string
  license: string
}): string {
  const prefix = params.prefix && params.prefix.trim() ? normalizeSlackPrefix(params.prefix) : ''
  const defaultChannelExpr = prefix
    ? `\`#${prefix}-\${input.channel}\``
    : `\`#\${input.channel}\``
  const body = `import { createHmac, timingSafeEqual } from 'node:crypto'
import { env as processEnv } from 'node:process'

export type SlackOpsSeverity = 'info' | 'success' | 'warning' | 'critical'
export type SlackBridgeProvider =
  | 'vercel'
  | 'sentry'
  | 'betterstack'
  | 'github'
  | 'resend'
  | 'posthog'
  | 'axiom'
  | 'cloudflare'
  | 'generic'

export const SLACK_OPS_CHANNEL_KEYS = [
  'executive',
  'agy',
  'tern',
  'github',
  'ci',
  'releases',
  'coderabbit',
  'codeql',
  'vercel',
  'sentry',
  'betterstack',
  'observability',
  'resend',
  'whatsapp',
  'sms',
  'telegram',
  'notifications',
  'supabase',
  'upstash',
  'cloudflare',
  'billing',
  'support',
  'auth',
  'watchdog',
] as const

const VALID_CHANNELS = new Set<string>(SLACK_OPS_CHANNEL_KEYS)
const CHANNEL_ID_RE = /^[CGD][A-Z0-9_]{2,31}$/
const CHANNEL_NAME_RE = /^#[a-z0-9][a-z0-9_-]{0,79}$/
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/gi
const PHONE_RE = /(?:\\+?\\d[\\d\\s().-]{7,}\\d)/g
const OTP_RE = /\\b(otp|code|pin|passcode|verification(?:\\s+code)?|verify)\\b(\\s*[:=#-]?\\s*)(\\d{4,8})\\b/gi
const SLACK_TOKEN_RE = /\\bxox[baprs]-[A-Za-z0-9-]{6,}\\b/g
const SLACK_WEBHOOK_RE = /https:\\/\\/hooks\\.slack\\.com\\/services\\/[^\\s"'<>]+/gi
const BEARER_RE = /\\bBearer\\s+[A-Za-z0-9._~+/-]+=*/gi

export function sanitizeSlackOpsText(raw: unknown, maxChars = 1500): string {
  const scrubbed = String(raw ?? '')
    .replace(SLACK_TOKEN_RE, '[REDACTED_SLACK_TOKEN]')
    .replace(SLACK_WEBHOOK_RE, '[REDACTED_SLACK_WEBHOOK]')
    .replace(BEARER_RE, 'Bearer [REDACTED]')
    .replace(OTP_RE, '$1$2[REDACTED_OTP]')
    .replace(EMAIL_RE, (email) => {
      const [local = 'u', domain = 'example'] = email.split('@')
      return \`\${local.slice(0, 1)}***@\${domain}\`
    })
    .replace(PHONE_RE, (match) => {
      const digits = match.replace(/\\D/g, '')
      return digits.length >= 9 && digits.length <= 15 ? \`***\${digits.slice(-4)}\` : match
    })
  return scrubbed.length > maxChars ? \`\${scrubbed.slice(0, maxChars)}…\` : scrubbed
}

function parseChannelMap(raw: string): Record<string, string> {
  let candidate = raw.trim()
  if (!candidate) return {}
  if (candidate.startsWith("'") && candidate.endsWith("'") && candidate.length >= 2) {
    candidate = candidate.slice(1, -1).trim()
  }
  const extract = (text: string): Record<string, string> | null => {
    try {
      let parsed: unknown = JSON.parse(text)
      if (typeof parsed === 'string') parsed = JSON.parse(parsed)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
      const out: Record<string, string> = {}
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'string' && (CHANNEL_ID_RE.test(v.trim()) || CHANNEL_NAME_RE.test(v.trim()))) {
          out[k] = v.trim()
        }
      }
      return out
    } catch {
      return null
    }
  }
  const direct = extract(candidate)
  if (direct) return direct
  if (candidate.includes('\\\\"')) {
    let unwrapped = candidate
    if (unwrapped.startsWith('"') && unwrapped.endsWith('"') && unwrapped.length >= 2) {
      unwrapped = unwrapped.slice(1, -1)
    }
    return extract(unwrapped.replace(/\\\\"/g, '"').replace(/\\\\\\\\/g, '\\\\')) ?? {}
  }
  return {}
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB)
}

function verifyResendSvixSignature(rawBody: string, headers: Headers, secret: string): boolean {
  const svixId = (headers.get('svix-id') || '').trim()
  const svixTs = (headers.get('svix-timestamp') || '').trim()
  const svixSig = (headers.get('svix-signature') || '').trim()
  if (!svixId || !svixTs || !svixSig || !/^\\d{9,12}$/.test(svixTs)) return false
  if (Math.abs(Math.floor(Date.now() / 1000) - Number.parseInt(svixTs, 10)) > 300) return false
  const rawKey = secret.startsWith('whsec_') ? Buffer.from(secret.slice(6), 'base64') : Buffer.from(secret, 'utf8')
  const expected = createHmac('sha256', rawKey).update(\`\${svixId}.\${svixTs}.\${rawBody}\`, 'utf8').digest('base64')
  for (const part of svixSig.split(/\\s+/)) {
    const [, sigVal] = part.split(',')
    if (sigVal && safeEqual(sigVal, expected)) return true
  }
  return false
}

export function getSlackOpsPublicStatus(env: NodeJS.ProcessEnv = processEnv): {
  ok: true
  configured: boolean
  mode: 'bot_api' | 'standby'
  configuredChannelCount: number
  totalChannels: number
  channels: string[]
} {
  const token = (env.SLACK_BOT_TOKEN || '').trim()
  const map = parseChannelMap(env.SLACK_CHANNEL_MAP_JSON || '')
  const configuredKeys = new Set<string>(Object.keys(map).filter((k) => VALID_CHANNELS.has(k)))
  for (const key of SLACK_OPS_CHANNEL_KEYS) {
    const envName = \`SLACK_CHANNEL_\${key.toUpperCase()}\`
    const val = (env[envName] || '').trim()
    if (val && (CHANNEL_ID_RE.test(val) || CHANNEL_NAME_RE.test(val))) {
      configuredKeys.add(key)
    }
  }
  return {
    ok: true,
    configured: Boolean(token),
    mode: token ? 'bot_api' : 'standby',
    configuredChannelCount: configuredKeys.size,
    totalChannels: SLACK_OPS_CHANNEL_KEYS.length,
    channels: Array.from(configuredKeys),
  }
}

export function verifySlackBridgeSignature(params: {
  provider: SlackBridgeProvider
  rawBody: string
  headers: Headers
  env?: NodeJS.ProcessEnv
}): { ok: boolean; status: 200 | 401 | 503; reason: string } {
  const env = params.env ?? processEnv
  const { provider, rawBody, headers } = params
  const rawTs = (headers.get('x-eggy-slack-timestamp') || '').trim()
  if (rawTs) {
    const ts = Number.parseInt(rawTs, 10)
    if (!/^\\d{9,12}$/.test(rawTs) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) {
      return { ok: false, status: 401, reason: 'Expired or invalid x-eggy-slack-timestamp.' }
    }
  }

  if (provider === 'vercel') {
    const secret = (env.VERCEL_WEBHOOK_SECRET || '').trim()
    if (!secret) return { ok: false, status: 503, reason: 'VERCEL_WEBHOOK_SECRET not configured.' }
    const sig = (headers.get('x-vercel-signature') || '').trim().toLowerCase()
    const expected = createHmac('sha1', secret).update(rawBody, 'utf8').digest('hex').toLowerCase()
    return sig && safeEqual(sig, expected)
      ? { ok: true, status: 200, reason: 'verified' }
      : { ok: false, status: 401, reason: 'Invalid x-vercel-signature.' }
  }
  if (provider === 'sentry') {
    const secret = (env.SENTRY_WEBHOOK_SECRET || '').trim()
    if (!secret) return { ok: false, status: 503, reason: 'SENTRY_WEBHOOK_SECRET not configured.' }
    const sig = (headers.get('sentry-hook-signature') || '').trim().toLowerCase()
    const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex').toLowerCase()
    return sig && safeEqual(sig, expected)
      ? { ok: true, status: 200, reason: 'verified' }
      : { ok: false, status: 401, reason: 'Invalid sentry-hook-signature.' }
  }
  if (provider === 'betterstack') {
    const secret = (env.BETTERSTACK_WEBHOOK_SECRET || '').trim()
    if (!secret) return { ok: false, status: 503, reason: 'BETTERSTACK_WEBHOOK_SECRET not configured.' }
    const sig = (headers.get('x-betterstack-signature') || '').trim().toLowerCase()
    if (sig && safeEqual(sig, createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex').toLowerCase())) {
      return { ok: true, status: 200, reason: 'verified' }
    }
    const auth = (headers.get('authorization') || '').trim()
    if (auth.startsWith('Bearer ') && safeEqual(auth.slice(7).trim(), secret)) {
      return { ok: true, status: 200, reason: 'verified' }
    }
    return { ok: false, status: 401, reason: 'Invalid Better Stack webhook signature.' }
  }
  if (provider === 'github') {
    const secret =
      (env.SLACK_GITHUB_WEBHOOK_SECRET || '').trim() ||
      (env.GITHUB_WEBHOOK_SECRET || '').trim() ||
      (env.EGGY_SLACK_BRIDGE_SECRET || '').trim()
    if (!secret) {
      return {
        ok: false,
        status: 503,
        reason: 'SLACK_GITHUB_WEBHOOK_SECRET, GITHUB_WEBHOOK_SECRET, or EGGY_SLACK_BRIDGE_SECRET not configured.'
      }
    }
    const hubSig = (headers.get('x-hub-signature-256') || '').trim().replace(/^sha256=/i, '').toLowerCase()
    const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex').toLowerCase()
    return hubSig && safeEqual(hubSig, expected)
      ? { ok: true, status: 200, reason: 'verified' }
      : { ok: false, status: 401, reason: 'Invalid x-hub-signature-256.' }
  }
  if (provider === 'resend') {
    const resendSecret = (env.RESEND_WEBHOOK_SECRET || '').trim()
    if (resendSecret && verifyResendSvixSignature(rawBody, headers, resendSecret)) {
      return { ok: true, status: 200, reason: 'verified' }
    }
    const bridgeSecret = (env.EGGY_SLACK_BRIDGE_SECRET || '').trim()
    if (!resendSecret && !bridgeSecret) {
      return { ok: false, status: 503, reason: 'RESEND_WEBHOOK_SECRET or EGGY_SLACK_BRIDGE_SECRET not configured.' }
    }
    if (bridgeSecret) {
      const sig = (headers.get('x-eggy-slack-signature') || '').trim().replace(/^sha256=/i, '').toLowerCase()
      if (sig && safeEqual(sig, createHmac('sha256', bridgeSecret).update(rawBody, 'utf8').digest('hex').toLowerCase())) {
        return { ok: true, status: 200, reason: 'verified' }
      }
      const auth = (headers.get('authorization') || '').trim()
      if (auth.startsWith('Bearer ') && safeEqual(auth.slice(7).trim(), bridgeSecret)) {
        return { ok: true, status: 200, reason: 'verified' }
      }
    }
    return { ok: false, status: 401, reason: 'Invalid Resend webhook signature.' }
  }

  const secret = (env.EGGY_SLACK_BRIDGE_SECRET || '').trim()
  if (!secret) return { ok: false, status: 503, reason: 'EGGY_SLACK_BRIDGE_SECRET not configured.' }
  if (provider === 'cloudflare') {
    const cfAuth = (headers.get('cf-webhook-auth') || '').trim()
    if (cfAuth && safeEqual(cfAuth, secret)) return { ok: true, status: 200, reason: 'verified' }
  }
  const sig = (headers.get('x-eggy-slack-signature') || '').trim().replace(/^sha256=/i, '').toLowerCase()
  if (sig && safeEqual(sig, createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex').toLowerCase())) {
    return { ok: true, status: 200, reason: 'verified' }
  }
  const auth = (headers.get('authorization') || '').trim()
  if (auth.startsWith('Bearer ') && safeEqual(auth.slice(7).trim(), secret)) {
    return { ok: true, status: 200, reason: 'verified' }
  }
  return { ok: false, status: 401, reason: 'Invalid bridge webhook credentials.' }
}

export async function dispatchSlackOpsNotification(
  input: {
    channel: string
    title: string
    summary: string
    severity?: SlackOpsSeverity
    source?: string
  },
  options: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch } = {}
): Promise<{ sent: boolean; target: string | null; executiveEscalated: boolean }> {
  const env = options.env ?? processEnv
  const fetchImpl = options.fetchImpl ?? fetch
  const token = (env.SLACK_BOT_TOKEN || '').trim()
  if (!token) return { sent: false, target: null, executiveEscalated: false }

  const channelMap = parseChannelMap(env.SLACK_CHANNEL_MAP_JSON || '')
  const explicitEnvTarget = (env[\`SLACK_CHANNEL_\${input.channel.toUpperCase()}\`] || '').trim()
  const ownerUserId = (env.SLACK_OWNER_USER_ID || '').trim()
  const severity = input.severity ?? 'info'
  const badge =
    severity === 'critical'
      ? '[CRITICAL]'
      : severity === 'warning'
        ? '[WARNING]'
        : severity === 'success'
          ? '[OK]'
          : '[INFO]'

  const execTarget = channelMap.executive || (env.SLACK_CHANNEL_EXECUTIVE || '').trim() || ''
  // Never leak private executive alerts into a public default channel
  const target =
    input.channel === 'executive'
      ? execTarget
      : channelMap[input.channel] ||
        explicitEnvTarget ||
        (env.SLACK_DEFAULT_CHANNEL_ID || '').trim() ||
        ${defaultChannelExpr}

  if (!target) return { sent: false, target: null, executiveEscalated: false }

  const post = async (dest: string, heading: string, mention = ''): Promise<boolean> => {
    const text = \`\${mention}\${badge} \${sanitizeSlackOpsText(heading, 140)} — \${sanitizeSlackOpsText(input.summary, 1200)}\`
    const res = await fetchImpl('https://slack.com/api/chat.postMessage', {
      method: 'POST',
      headers: {
        authorization: \`Bearer \${token}\`,
        'content-type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({ channel: dest, text, unfurl_links: false, unfurl_media: false }),
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    })
    if (!res.ok) return false
    const data = (await res.json().catch(() => null)) as { ok?: boolean } | null
    return Boolean(data?.ok)
  }

  const sent = await post(target, input.title, input.channel === 'executive' && ownerUserId ? \`<@\${ownerUserId}> \` : '')
  let executiveEscalated = false
  if (severity === 'critical' && input.channel !== 'executive' && execTarget) {
    executiveEscalated = await post(
      execTarget,
      \`Escalation (\${input.channel}): \${input.title}\`,
      ownerUserId ? \`<@\${ownerUserId}> \` : ''
    )
  }
  return { sent, target, executiveEscalated }
}

function mapGitHubEventToSlackAlert(
  eventName: string,
  body: Record<string, unknown>
): { channel: string; severity: SlackOpsSeverity; title: string; summary: string } {
  const repo = String((body.repository as { full_name?: unknown } | undefined)?.full_name || 'repository')
  const action = String(body.action || 'event')
  const sender = String((body.sender as { login?: unknown } | undefined)?.login || '')

  if (eventName === 'deployment_status') {
    const state = String((body.deployment_status as { state?: unknown } | undefined)?.state || 'updated')
    const envName = String((body.deployment as { environment?: unknown } | undefined)?.environment || 'production')
    const failed = state === 'failure' || state === 'error'
    return {
      channel: 'vercel',
      severity: failed ? 'critical' : state === 'success' ? 'success' : 'info',
      title: \`Deployment \${state} (\${repo} / \${envName})\`,
      summary: String((body.deployment_status as { description?: unknown } | undefined)?.description || \`Deployment state: \${state}\`),
    }
  }
  if (eventName === 'code_scanning_alert' || eventName === 'dependabot_alert' || eventName === 'secret_scanning_alert') {
    return {
      channel: 'codeql',
      severity: action === 'fixed' || action === 'resolved' ? 'success' : 'critical',
      title: \`Security \${eventName} \${action} (\${repo})\`,
      summary: String((body.alert as { rule?: { description?: unknown } } | undefined)?.rule?.description || \`Security alert \${action} on \${repo}\`),
    }
  }
  if ((eventName === 'issue_comment' || eventName === 'pull_request_review') && /coderabbit/i.test(sender)) {
    return {
      channel: 'coderabbit',
      severity: 'info',
      title: \`CodeRabbit \${eventName} on \${repo}\`,
      summary: String(
        (body.comment as { body?: unknown } | undefined)?.body ||
          (body.review as { body?: unknown } | undefined)?.body ||
          'CodeRabbit review posted.'
      ).slice(0, 280),
    }
  }
  if (eventName === 'release') {
    const tag = String((body.release as { tag_name?: unknown } | undefined)?.tag_name || '')
    return {
      channel: 'releases',
      severity: 'success',
      title: \`Release \${tag || action} (\${repo})\`,
      summary: \`GitHub release \${action} for \${repo}.\`,
    }
  }
  if (eventName === 'workflow_run') {
    const wf = body.workflow_run as { name?: unknown; conclusion?: unknown; head_branch?: unknown } | undefined
    const wfName = String(wf?.name || 'CI')
    const conclusion = String(wf?.conclusion || action)
    const ch = wfName === 'Release' ? 'releases' : wfName === 'CodeQL' ? 'codeql' : 'ci'
    return {
      channel: ch,
      severity: conclusion === 'failure' || conclusion === 'timed_out' ? 'critical' : 'success',
      title: \`\${wfName} \${conclusion} (\${repo})\`,
      summary: \`Branch: \${String(wf?.head_branch || 'main')}\`,
    }
  }
  return {
    channel: 'github',
    severity: 'info',
    title: \`GitHub \${eventName} \${action} (\${repo})\`,
    summary: \`Actor: \${sender || 'github'}\`,
  }
}

export async function handleInboundSlackBridgeRequest(
  providerRaw: string,
  request: Request,
  env: NodeJS.ProcessEnv = processEnv,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const provider = providerRaw.trim().toLowerCase() as SlackBridgeProvider
  if (
    !['vercel', 'sentry', 'betterstack', 'github', 'resend', 'posthog', 'axiom', 'cloudflare', 'generic'].includes(
      provider
    )
  ) {
    return Response.json({ ok: false, error: 'Unsupported Slack bridge provider.' }, { status: 400 })
  }
  const rawBody = await request.text()
  if (Buffer.byteLength(rawBody, 'utf8') > 256 * 1024) {
    return Response.json({ ok: false, error: 'Payload exceeds 256 KiB limit.' }, { status: 413 })
  }
  const verified = verifySlackBridgeSignature({ provider, rawBody, headers: request.headers, env })
  if (!verified.ok) {
    return Response.json({ ok: false, error: verified.reason }, { status: verified.status })
  }
  let body: Record<string, unknown>
  try {
    const parsed = JSON.parse(rawBody || '{}') as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return Response.json({ ok: false, error: 'JSON object payload required.' }, { status: 400 })
    }
    body = parsed as Record<string, unknown>
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON payload.' }, { status: 400 })
  }

  let channel: string
  let severity: SlackOpsSeverity
  let title: string
  let summary: string

  if (provider === 'github') {
    const ghEvent = (request.headers.get('x-github-event') || String(body.event || 'github')).trim().toLowerCase()
    const mapped = mapGitHubEventToSlackAlert(ghEvent, body)
    channel = mapped.channel
    severity = mapped.severity
    title = mapped.title
    summary = mapped.summary
  } else if (provider === 'resend') {
    const evType = String(body.type || 'email.event')
    channel = 'resend'
    severity = /bounced|complained|failed/i.test(evType) ? 'critical' : 'info'
    title = \`Resend \${evType}\`
    summary = String(body.summary || (body.data as { subject?: unknown } | undefined)?.subject || \`Resend event \${evType} received.\`)
  } else {
    const requestedChannel = String(body.channel || 'watchdog').trim().toLowerCase()
    channel =
      provider === 'posthog' || provider === 'axiom'
        ? 'observability'
        : provider === 'generic'
          ? VALID_CHANNELS.has(requestedChannel)
            ? requestedChannel
            : 'watchdog'
          : provider
    severity = /critical|error|failed|attack/i.test(String(body.severity || body.type || body.level || ''))
      ? 'critical'
      : 'info'
    title = String(body.title || body.type || \`\${provider.toUpperCase()} Alert\`)
    summary = String(body.summary || body.message || body.text || \`Event received from \${provider}.\`)
  }

  const out = await dispatchSlackOpsNotification(
    { channel, severity, source: provider, title, summary },
    { env, fetchImpl }
  )
  return Response.json({ ok: true, provider, channel, sent: out.sent, executiveEscalated: out.executiveEscalated })
}

export async function runSlackIntegrationsWatchdog(
  request: Request,
  env: NodeJS.ProcessEnv = processEnv,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const cronSecret = (env.CRON_SECRET || env.EGGY_SLACK_BRIDGE_SECRET || '').trim()
  if (!cronSecret) {
    return Response.json({ ok: false, error: 'CRON_SECRET or EGGY_SLACK_BRIDGE_SECRET not configured.' }, { status: 503 })
  }
  const auth = (request.headers.get('authorization') || '').trim()
  if (!auth.startsWith('Bearer ') || !safeEqual(auth.slice(7).trim(), cronSecret)) {
    return Response.json({ ok: false, error: 'Unauthorized watchdog trigger.' }, { status: 401 })
  }

  const slackStatus = getSlackOpsPublicStatus(env)
  const checks = [
    { name: 'slack-ops', ok: slackStatus.configured && slackStatus.configuredChannelCount > 0 },
    { name: 'database', ok: Boolean((env.DATABASE_URL || '').trim()) },
    { name: 'email-resend', ok: Boolean((env.RESEND_API_KEY || '').trim()) },
    { name: 'observability', ok: Boolean((env.SENTRY_DSN || env.NEXT_PUBLIC_SENTRY_DSN || env.AXIOM_TOKEN || '').trim()) },
  ]
  const criticalCount = slackStatus.configured && slackStatus.configuredChannelCount === 0 ? 1 : 0
  await dispatchSlackOpsNotification(
    {
      channel: 'watchdog',
      severity: criticalCount > 0 ? 'critical' : 'info',
      source: 'integrations-watchdog',
      title: 'Integrations Watchdog Digest',
      summary: \`Slack channels mapped: \${slackStatus.configuredChannelCount}/\${slackStatus.totalChannels}; configured checks: \${checks.filter((c) => c.ok).length}/\${checks.length}\`,
    },
    { env, fetchImpl }
  )
  return Response.json({ ok: true, critical: criticalCount, slack: slackStatus, checks })
}
`
  return stampEggyGeneratedFileHeader('eggy/scaffolding/slack-ops-runtime.ts', body, {
    license: params.license
  })
}

export function renderUserSlackOpsWorkflowYaml(params: {
  prefix?: string
  mainBranch: string
  license: string
}): string {
  const prefix = params.prefix && params.prefix.trim() ? normalizeSlackPrefix(params.prefix) : ''
  const mainBranch = params.mainBranch.trim() || 'main'
  const fallbackPrefixExpr = prefix ? `#${prefix}-` : '#'
  const yaml = `name: Slack Ops Notifications

on:
  workflow_run:
    workflows: ["CI", "Release", "CodeQL"]
    types: [completed]

permissions:
  contents: read

jobs:
  notify-slack:
    if: github.event.workflow_run.conclusion == 'failure' || github.event.workflow_run.head_branch == '${mainBranch}' || github.event.workflow_run.head_branch == 'dev' || startsWith(github.event.workflow_run.head_branch, 'release/') || startsWith(github.event.workflow_run.head_branch, 'hotfix/')
    runs-on: ubuntu-latest
    timeout-minutes: 2
    continue-on-error: true
    steps:
      - name: Notify Slack Operations Hub
        env:
          SLACK_BOT_TOKEN: \${{ secrets.SLACK_BOT_TOKEN }}
          SLACK_CHANNEL_MAP_JSON: \${{ secrets.SLACK_CHANNEL_MAP_JSON }}
          WF_NAME: \${{ github.event.workflow_run.name }}
          WF_CONCLUSION: \${{ github.event.workflow_run.conclusion }}
          WF_BRANCH: \${{ github.event.workflow_run.head_branch }}
          WF_URL: \${{ github.event.workflow_run.html_url }}
          REPO_NAME: \${{ github.repository }}
        run: |
          node -e '
            const token = (process.env.SLACK_BOT_TOKEN || "").trim();
            if (!token) process.exit(0);
            const wfName = (process.env.WF_NAME || "CI").trim();
            const key = wfName === "Release" ? "releases" : wfName === "CodeQL" ? "codeql" : "ci";
            let channel = "${fallbackPrefixExpr}" + (key === "codeql" ? "codeql-security" : key);
            try {
              const map = JSON.parse(process.env.SLACK_CHANNEL_MAP_JSON || "{}");
              if (map[key]) channel = map[key];
            } catch {}
            const failed = process.env.WF_CONCLUSION === "failure" || process.env.WF_CONCLUSION === "timed_out";
            const status = failed ? "[CRITICAL] FAILED" : "[OK] " + String(process.env.WF_CONCLUSION || "completed").toUpperCase();
            const text = status + " — " + wfName + " (" + process.env.REPO_NAME + " @ " + process.env.WF_BRANCH + ")\\nRun: " + process.env.WF_URL;
            (async () => {
              try {
                await fetch("https://slack.com/api/chat.postMessage", {
                  method: "POST",
                  headers: { authorization: "Bearer " + token, "content-type": "application/json; charset=utf-8" },
                  body: JSON.stringify({ channel, text, unfurl_links: false, unfurl_media: false }),
                  redirect: "error",
                  signal: AbortSignal.timeout(8000),
                });
              } catch {}
            })();
          '
`
  return stampEggyGeneratedFileHeader('.github/workflows/slack-ops-notify.yml', yaml, {
    license: params.license
  })
}

export function renderUserSlackOpsSetupGuide(params: {
  prefix?: string
  repoSlug: string
  appName: string
  appDomain: string | null
  preset: SlackPreset
  license: string
}): string {
  const prefix = params.prefix && params.prefix.trim() ? normalizeSlackPrefix(params.prefix) : ''
  const slug = normalizeSlackPrefix(params.repoSlug)
  const origin = params.appDomain
    ? `https://${stripTrailingSlashes(params.appDomain.replace(/^https?:\/\//, ''))}`
    : 'https://<your-app-domain>'
  const chanPattern = prefix ? `\`#${prefix}-*\`` : '`#github`, `#ci`, `#releases`, `#vercel`, `#executive`, ... (clean unprefixed)'
  const obsChannel = prefix ? `#${prefix}-observability` : '#observability'
  const channelSummary =
    params.preset === 'compact'
      ? `8 focused ${chanPattern} channels (mapping all 24 logical operational keys)`
      : `24 dedicated ${chanPattern} channels (including private \`#${prefix ? `${prefix}-` : ''}executive\`)`

  const md = `# Slack Operations Hub Setup Guide (${params.appName})

Zero-PII, zero-OTP operational alerting hub provisioned via \`eggy slack\`.

## 1. Create Your Slack Workspace & App From Manifest (Zero \`(local)\` Suffix)

1. Choose a clean workspace URL matching your brand without \`-org\`: **\`https://${slug}.slack.com\`** (only fall back to \`${slug}sh.slack.com\` or \`${slug}-hq.slack.com\` if \`${slug}.slack.com\` is already taken globally on Slack).
2. Open \`https://api.slack.com/apps?new_app=1\` -> **Create New App** -> **From an app manifest**.
3. Select your Slack workspace and paste \`slack/${slug}-ops-app-manifest.json\`.
4. Click **Install to Workspace** -> **Allow** and copy the **Bot User OAuth Token** (\`xoxb-...\`).
   - Do **not** use \`slack create --environment local\`, which appends \`(local)\` to your Slack App name.

## 2. Auto-Provision Channels, Secrets, & Bridges in One Command

\`\`\`sh
SLACK_BOT_TOKEN=xoxb-... npx @eggysh/cli@latest slack --preset ${params.preset}${prefix ? ` --prefix ${prefix}` : ''} --test-ping
\`\`\`

> **Security:** Never pass \`SLACK_BOT_TOKEN\` as a CLI flag (\`--token\` is intentionally blocked to protect process tables and shell history). Pass it via environment variable, \`0600\` \`.env\`, or the interactive TTY prompt.

This single command automatically:
- Creates or reuses ${channelSummary}, sets topics, joins the bot, and invites your Workspace Owner/Founder to every channel.
- Protects pre-existing human channels in shared workspaces via the **Smart Collision Guard** (\`--on-conflict prefix-conflict|reuse|prefix-all\`): channels already owned by your bot or \`.env\` are auto-reused; colliding foreign human/archived channels or names reserved by installed Slack App bot handles (such as \`@vercel\`, \`@coderabbit\`, or \`@betterstack\` returning \`name_taken\`) automatically isolate to \`#${slug}-<channel>\` without crashing or touching human discussions.
- Auto-mounts live Next.js App Router endpoints (\`/api/webhooks/slack-bridge/[provider]\`, \`/api/slack/status\`, \`/api/cron/integrations-watchdog\`) when a Next.js App Router is detected.
- Generates 256-bit bridge secrets (\`VERCEL_WEBHOOK_SECRET\`, \`SENTRY_WEBHOOK_SECRET\`, \`BETTERSTACK_WEBHOOK_SECRET\`, \`EGGY_SLACK_BRIDGE_SECRET\`) and writes clean single-quoted \`SLACK_CHANNEL_MAP_JSON\` into \`0600\` \`.env\`.
- Syncs \`SLACK_BOT_TOKEN\` and \`SLACK_CHANNEL_MAP_JSON\` to GitHub Actions Secrets via \`gh secret set\` over \`stdin\`, registers a GitHub Repository Webhook (when \`--app-domain\` is provided, covering PRs, Issues, Releases, CodeRabbit, CodeQL, Dependabot, and \`$0\` Vercel \`deployment_status\`), and syncs private Sensitive (\`type: 'sensitive'\`, isolated \`production\`) Slack secrets and plain channel maps to Vercel per \`eggy/SECRET_ENV_POLICY.md\` / Resend webhooks when credentials are present.

## 3. Auto-Mounted Webhook Endpoints

- **Health Status:** \`GET ${origin}/api/slack/status\` (zero-secret channel readiness)
- **Watchdog Cron:** \`GET|POST ${origin}/api/cron/integrations-watchdog\` (\`Authorization: Bearer $CRON_SECRET\`)
- **GitHub (PR/Issue/CodeRabbit/CodeQL/Vercel \`$0\` fallback):** \`${origin}/api/webhooks/slack-bridge/github\` (\`x-hub-signature-256\`)
- **Vercel:** \`${origin}/api/webhooks/slack-bridge/vercel\` (\`x-vercel-signature\` + \`VERCEL_WEBHOOK_SECRET\`)
- **Sentry:** \`${origin}/api/webhooks/slack-bridge/sentry\` (\`sentry-hook-signature\` + \`SENTRY_WEBHOOK_SECRET\`)
- **Better Stack:** \`${origin}/api/webhooks/slack-bridge/betterstack\` (\`x-betterstack-signature\` / \`Bearer\` + \`BETTERSTACK_WEBHOOK_SECRET\`)
- **Resend:** \`${origin}/api/webhooks/slack-bridge/resend\` (Svix \`RESEND_WEBHOOK_SECRET\` or \`EGGY_SLACK_BRIDGE_SECRET\`)
- **Cloudflare / PostHog / Axiom / Generic:** \`${origin}/api/webhooks/slack-bridge/{cloudflare|posthog|axiom|generic}\` (\`cf-webhook-auth\`, \`Authorization: Bearer\`, or \`x-eggy-slack-signature\` + optional \`x-eggy-slack-timestamp\` ±300s replay guard using \`EGGY_SLACK_BRIDGE_SECRET\`)
- **Axiom \`$0\` Free Plan Tip:** Because \`slack/${slug}-ops-app-manifest.json\` enables Incoming Webhooks, you can activate an Incoming Webhook for \`${obsChannel}\` in Slack App settings and select Axiom's native **Slack** notifier at \`$0\`.

## 4. Zero-PII & Privacy Compliance

\`sanitizeSlackOpsText\` automatically scrubs API keys/tokens, Slack webhooks, raw email addresses (\`u***@domain\`), phone numbers (\`***1234\`), and 4–8 digit OTP codes (\`[REDACTED_OTP]\`) before dispatch. If you customize handlers to transmit personal customer data to Slack, disclose Slack in your Privacy Policy subprocessors.
`
  return stampEggyGeneratedFileHeader('eggy/SLACK_OPS_SETUP.md', md, {
    license: params.license
  })
}

function parseEnvFile(content: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    let val = trimmed.slice(eq + 1).trim()
    if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
      try {
        val = String(JSON.parse(val))
      } catch {
        val = val.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\')
      }
    } else if (val.startsWith("'") && val.endsWith("'") && val.length >= 2) {
      val = val.slice(1, -1)
    }
    map.set(key, val)
  }
  return map
}

function formatEnvValue(rawVal: string): string {
  const val = String(rawVal)
  if ((val.startsWith('{') || val.startsWith('[')) && !val.includes('\n') && !val.includes("'")) {
    return `'${val}'`
  }
  const needsQuotes = /[\s#]/.test(val) || val.startsWith('{') || val.startsWith('[')
  return needsQuotes ? JSON.stringify(val) : val
}

function upsertEnvContent(existing: string, updates: Record<string, string>): string {
  const lines = existing ? existing.split(/\r?\n/) : []
  const seen = new Set<string>()
  const out = lines.map((line) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) return line
    const eq = trimmed.indexOf('=')
    if (eq <= 0) return line
    const key = trimmed.slice(0, eq).trim()
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      seen.add(key)
      return `${key}=${formatEnvValue(updates[key]!)}`
    }
    return line
  })
  for (const [key, rawVal] of Object.entries(updates)) {
    if (seen.has(key)) continue
    out.push(`${key}=${formatEnvValue(rawVal)}`)
  }
  return `${stripTrailingChar(out.join('\n'), 10)}\n`
}

function detectProjectLicense(cwd: string): string {
  const pkgPath = join(cwd, 'package.json')
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { license?: unknown }
      if (typeof pkg.license === 'string' && pkg.license.trim()) {
        const clean = pkg.license.trim()
        return clean.toLowerCase() === 'none' ? 'UNLICENSED' : clean
      }
    } catch {
      // Fall back to default
    }
  }
  return 'MIT'
}

function detectMainBranch(cwd: string, override?: string): string {
  if (override?.trim()) return override.trim()
  const eggyPath = join(cwd, '.github', 'eggy.json')
  if (existsSync(eggyPath)) {
    try {
      const parsed = JSON.parse(readFileSync(eggyPath, 'utf8')) as { mainBranch?: unknown }
      if (typeof parsed.mainBranch === 'string' && parsed.mainBranch.trim()) {
        return parsed.mainBranch.trim()
      }
    } catch {
      // Ignore malformed eggy.json
    }
  }
  return 'main'
}

function resolveSafeApiBase(rawEnv: string | undefined, defaultUrl: string): string {
  const raw = stripTrailingSlashes((rawEnv || '').trim())
  if (!raw) return defaultUrl
  if (/^http:\/\/127\.0\.0\.1:\d+(?:\/api)?$/.test(raw)) return raw
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new CliError(`Invalid API base URL '${raw}'.`)
  }
  if (parsed.protocol !== 'https:') {
    throw new CliError(`API base URL '${raw}' must use HTTPS (except 127.0.0.1 loopback in tests).`)
  }
  return raw
}

function resolveVercelCliToken(env: NodeJS.ProcessEnv, homeDir: string): string | null {
  const fromEnv = (env.VERCEL_TOKEN || '').trim()
  if (fromEnv) return fromEnv
  const candidates = [
    join(homeDir, 'Library', 'Application Support', 'com.vercel.cli', 'auth.json'),
    join(homeDir, '.local', 'share', 'com.vercel.cli', 'auth.json')
  ]
  for (const authPath of candidates) {
    if (!existsSync(authPath)) continue
    try {
      const parsed = JSON.parse(readFileSync(authPath, 'utf8')) as { token?: unknown }
      if (typeof parsed.token === 'string' && parsed.token.trim()) {
        return parsed.token.trim()
      }
    } catch {
      // Ignore malformed auth file
    }
  }
  return null
}

async function fetchWithRateLimitRetry(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs = 10_000
): Promise<Response> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const res = await fetchImpl(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (res.status !== 429 || attempt === 3) {
      return res
    }
    const retrySec = Math.min(10, Math.max(0.05, Number(res.headers.get('retry-after') || '1') || 1))
    await new Promise((r) => setTimeout(r, Math.round(retrySec * 1000)))
  }
  throw new CliError('Slack API retry limit exceeded after repeated HTTP 429 responses.')
}

function renderLocalNotifyScript(prefix: string): string {
  return `#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const CONFIG_PATH = join(homedir(), '.config', '${prefix}-slack', 'config.json')
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/gi
const PHONE_RE = /(?:\\+?\\d[\\d\\s().-]{7,}\\d)/g
const OTP_RE = /\\b(otp|code|pin|passcode|verification(?:\\s+code)?|verify)\\b(\\s*[:=#-]?\\s*)(\\d{4,8})\\b/gi
const SLACK_WEBHOOK_RE = /https:\\/\\/hooks\\.slack\\.com\\/services\\/[^\\s"'<>]+/gi

function scrub(raw, maxLen = 1200) {
  const str = String(raw ?? '')
    .replace(/\\bxox[baprs]-[A-Za-z0-9-]{6,}\\b/g, '[REDACTED_SLACK_TOKEN]')
    .replace(SLACK_WEBHOOK_RE, '[REDACTED_SLACK_WEBHOOK]')
    .replace(/\\bBearer\\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(OTP_RE, '$1$2[REDACTED_OTP]')
    .replace(EMAIL_RE, (e) => {
      const [local = 'u', domain = 'example'] = e.split('@')
      return \`\${local.slice(0, 1)}***@\${domain}\`
    })
    .replace(PHONE_RE, (m) => {
      const d = m.replace(/\\D/g, '')
      return d.length >= 9 && d.length <= 15 ? \`***\${d.slice(-4)}\` : m
    })
  return str.length > maxLen ? \`\${str.slice(0, maxLen)}…\` : str
}

const args = { channel: 'agy', title: 'Local Notification', summary: '', severity: 'info', source: 'local' }
for (let i = 2; i < process.argv.length; i += 1) {
  const a = process.argv[i]
  if (a === '--channel' && process.argv[i + 1]) args.channel = process.argv[++i]
  else if (a === '--title' && process.argv[i + 1]) args.title = process.argv[++i]
  else if (a === '--summary' && process.argv[i + 1]) args.summary = process.argv[++i]
  else if (a === '--severity' && process.argv[i + 1]) args.severity = process.argv[++i]
  else if (a === '--source' && process.argv[i + 1]) args.source = process.argv[++i]
}

async function main() {
  if (!existsSync(CONFIG_PATH)) return
  let cfg
  try {
    cfg = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'))
  } catch {
    return
  }
  const botToken = typeof cfg?.botToken === 'string' ? cfg.botToken.trim() : ''
  if (!botToken.startsWith('xox' + 'b-')) return
  const channels = cfg?.channels && typeof cfg.channels === 'object' ? cfg.channels : {}
  const target = channels[args.channel] || cfg?.defaultChannelId || '#${prefix}-' + args.channel
  const badge = args.severity === 'critical' ? '[CRITICAL]' : args.severity === 'warning' ? '[WARNING]' : args.severity === 'success' ? '[OK]' : '[INFO]'
  const post = async (dest, title, mention = '') => {
    const text = \`\${mention}\${badge} \${scrub(title, 140)} — \${scrub(args.summary, 800)}\`
    await fetch('https://slack.com/api/chat.postMessage', {
      method: 'POST',
      headers: { authorization: \`Bearer \${botToken}\`, 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ channel: dest, text, unfurl_links: false, unfurl_media: false }),
      redirect: 'error',
      signal: AbortSignal.timeout(3_000),
    }).catch(() => null)
  }
  const ownerId = typeof cfg?.ownerUserId === 'string' ? cfg.ownerUserId.trim() : ''
  await post(target, args.title, args.channel === 'executive' && ownerId ? \`<@\${ownerId}> \` : '')
  if (args.severity === 'critical' && args.channel !== 'executive' && channels.executive) {
    await post(channels.executive, \`Escalation (\${args.channel}): \${args.title}\`, ownerId ? \`<@\${ownerId}> \` : '')
  }
}
void main().finally(() => process.exit(0))
`
}

function renderLocalAgyHookScript(): string {
  return `#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const NOTIFY_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'notify.mjs')
try {
  const payload = JSON.parse(readFileSync(0, 'utf8') || '{}')
  const eventName = String(payload.hookEventName || 'Stop')
  const cwd = String(payload.cwd || payload.workspacePaths?.[0] || '')
  const repoName = cwd ? cwd.split('/').filter(Boolean).pop() || 'workspace' : 'workspace'
  if (eventName === 'Stop' || (eventName === 'PostToolUse' && payload.error)) {
    const err = String(payload.error || '').trim()
    const severity = err ? 'critical' : 'success'
    const title = err ? \`AGY Error (\${repoName})\` : \`AGY Turn Completed (\${repoName})\`
    const summary = err ? \`Error: \${err.slice(0, 200)}\` : \`Reason: \${String(payload.terminationReason || 'NO_TOOL_CALL')}\`
    const child = spawn(process.execPath, [NOTIFY_SCRIPT, '--channel', 'agy', '--severity', severity, '--source', 'antigravity-hook', '--title', title, '--summary', summary], { detached: true, stdio: 'ignore' })
    child.unref()
  }
} catch {
  // Fail open
}
process.stdout.write('{}\\n')
`
}

function detectNextAppRouterRoot(cwd: string): string | null {
  const monoWebApp = join(cwd, 'apps', 'web', 'app')
  if (existsSync(monoWebApp)) return 'apps/web/app'
  const srcApp = join(cwd, 'src', 'app')
  if (existsSync(srcApp)) return 'src/app'
  const rootApp = join(cwd, 'app')
  if (existsSync(rootApp)) {
    const hasNextConfig =
      existsSync(join(cwd, 'next.config.ts')) ||
      existsSync(join(cwd, 'next.config.mjs')) ||
      existsSync(join(cwd, 'next.config.js'))
    let hasNextDep = false
    const pkgPath = join(cwd, 'package.json')
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
          dependencies?: Record<string, unknown>
          devDependencies?: Record<string, unknown>
        }
        hasNextDep = Boolean(pkg.dependencies?.next || pkg.devDependencies?.next)
      } catch {
        hasNextDep = false
      }
    }
    if (hasNextConfig || hasNextDep || existsSync(join(rootApp, 'api'))) {
      return 'app'
    }
  }
  return null
}

function renderAutoMountedNextRoutes(params: {
  cwd: string
  appRootRel: string
  runtimeRelPath: string
  prefix?: string
  license: string
}): Array<{ relPath: string; content: string }> {
  const isMonorepoWeb = params.appRootRel === 'apps/web/app'
  const out: Array<{ relPath: string; content: string }> = []
  let importTarget = (routeRelPath: string): string => {
    const rel = relative(dirname(join(params.cwd, routeRelPath)), join(params.cwd, params.runtimeRelPath))
      .replace(/\\/g, '/')
      .replace(/\.ts$/, '')
    return rel.startsWith('.') ? rel : `./${rel}`
  }

  if (isMonorepoWeb) {
    // Keep Next.js 16 Turbopack imports strictly inside `apps/web` boundary
    const webHelperRel = 'apps/web/lib/slack-ops.ts'
    const rawRuntime = renderUserSlackOpsRuntimeModule({
      prefix: params.prefix,
      license: params.license
    })
    out.push({ relPath: webHelperRel, content: rawRuntime })
    importTarget = (routeRelPath: string): string => {
      const rel = relative(dirname(join(params.cwd, routeRelPath)), join(params.cwd, webHelperRel))
        .replace(/\\/g, '/')
        .replace(/\.ts$/, '')
      return rel.startsWith('.') ? rel : `./${rel}`
    }
  }

  const bridgeRel = `${params.appRootRel}/api/webhooks/slack-bridge/[provider]/route.ts`
  const statusRel = `${params.appRootRel}/api/slack/status/route.ts`
  const cronRel = `${params.appRootRel}/api/cron/integrations-watchdog/route.ts`

  out.push(
    {
      relPath: bridgeRel,
      content: stampEggyGeneratedFileHeader(
        bridgeRel,
        `import { handleInboundSlackBridgeRequest } from '${importTarget(bridgeRel)}'\n\nexport const runtime = 'nodejs'\nexport const dynamic = 'force-dynamic'\n\nexport async function POST(\n  request: Request,\n  context: { params: Promise<{ provider: string }> }\n): Promise<Response> {\n  const { provider } = await context.params\n  return handleInboundSlackBridgeRequest(provider, request)\n}\n`,
        { license: params.license }
      )
    },
    {
      relPath: statusRel,
      content: stampEggyGeneratedFileHeader(
        statusRel,
        `import { getSlackOpsPublicStatus } from '${importTarget(statusRel)}'\n\nexport const runtime = 'nodejs'\nexport const dynamic = 'force-dynamic'\n\nexport async function GET(): Promise<Response> {\n  return Response.json(getSlackOpsPublicStatus(), {\n    headers: { 'Cache-Control': 'no-store' },\n  })\n}\n`,
        { license: params.license }
      )
    },
    {
      relPath: cronRel,
      content: stampEggyGeneratedFileHeader(
        cronRel,
        `import { runSlackIntegrationsWatchdog } from '${importTarget(cronRel)}'\n\nexport const runtime = 'nodejs'\nexport const dynamic = 'force-dynamic'\n\nexport async function GET(request: Request): Promise<Response> {\n  return runSlackIntegrationsWatchdog(request)\n}\n\nexport async function POST(request: Request): Promise<Response> {\n  return runSlackIntegrationsWatchdog(request)\n}\n`,
        { license: params.license }
      )
    }
  )

  return out
}

export async function runSlackWorkflow(options: SlackWorkflowOptions = {}): Promise<SlackWorkflowResult> {
  const cwd = resolve(options.cwd ?? process.cwd())
  const homeDir = resolve(options.homeDirectory ?? homedir())
  const env = options.env ?? process.env
  const exec = options.exec ?? defaultExecRunner
  const fetchImpl = options.fetchImpl ?? fetch
  const log = options.log ?? (() => {})
  const warnings: string[] = []

  const preset = normalizeSlackPreset(options.preset)
  let conflictPolicy = normalizeSlackConflictPolicy(options.onConflict)
  let repo = options.repo?.trim() || null
  if (!repo) {
    try {
      const remoteUrl = exec('git', ['remote', 'get-url', 'origin'], {
        cwd,
        env: buildSanitizedSubprocessEnv(env)
      }).trim()
      const parsedRemote = parseGitHubRepoFromRemoteUrl(remoteUrl)
      repo = parsedRemote ? `${parsedRemote.owner}/${parsedRemote.repo}` : null
    } catch {
      repo = null
    }
  }
  const repoName = repo ? repo.split('/')[1] || basename(cwd) : basename(cwd)
  const repoSlug = normalizeSlackPrefix(options.prefix, repoName)
  // Default to clean unprefixed channel names unless --prefix is explicitly supplied
  const explicitPrefix =
    !options.noPrefix && options.prefix && options.prefix.trim()
      ? normalizeSlackPrefix(options.prefix)
      : ''
  let effectivePrefix = explicitPrefix
  const mainBranch = detectMainBranch(cwd, options.mainBranch)
  const license = detectProjectLicense(cwd)
  const titlePrefix = repoSlug
    .split('-')
    .map((p) => (p ? `${p[0]!.toUpperCase()}${p.slice(1)}` : ''))
    .join(' ')
  const appName = (options.appName || `${titlePrefix} Ops`).trim().slice(0, 35)
  const appDomain = options.appDomain?.trim()
    ? stripTrailingSlashes(options.appDomain.trim().replace(/^https?:\/\//, ''))
    : null

  let catalog = buildSlackChannelCatalog(effectivePrefix, preset)
  const manifestRelPath = `slack/${repoSlug}-ops-app-manifest.json`
  const runtimeRelPath = 'eggy/scaffolding/slack-ops-runtime.ts'
  const workflowRelPath = '.github/workflows/slack-ops-notify.yml'
  const guideRelPath = 'eggy/SLACK_OPS_SETUP.md'

  const writtenFiles: string[] = []
  const mountedRouteFiles: string[] = []
  const scaffoldFiles: Array<{ relPath: string; content: string }> = [
    { relPath: manifestRelPath, content: renderSlackAppManifest({ appName }) },
    { relPath: runtimeRelPath, content: renderUserSlackOpsRuntimeModule({ prefix: effectivePrefix, license }) },
    { relPath: workflowRelPath, content: renderUserSlackOpsWorkflowYaml({ prefix: effectivePrefix, mainBranch, license }) },
    {
      relPath: guideRelPath,
      content: renderUserSlackOpsSetupGuide({
        prefix: effectivePrefix,
        repoSlug,
        appName,
        appDomain,
        preset,
        license
      })
    }
  ]

  const detectedAppRoot = !options.noMountRoutes ? detectNextAppRouterRoot(cwd) : null
  const autoRoutes = detectedAppRoot
    ? renderAutoMountedNextRoutes({
        cwd,
        appRootRel: detectedAppRoot,
        runtimeRelPath,
        prefix: effectivePrefix,
        license
      })
    : []

  if (options.dryRun) {
    const chLabel = effectivePrefix ? `#${effectivePrefix}-*` : 'unprefixed (#github, #ci, #executive, ...)'
    log(
      `Dry-run: would scaffold ${scaffoldFiles.length + autoRoutes.length} file(s) and configure ${catalog.channelsToCreate.length} Slack channel(s) (${chLabel}).`
    )
    return {
      mode: 'dry-run',
      prefix: effectivePrefix,
      repoSlug,
      preset,
      conflictPolicy,
      appName,
      repository: repo,
      mainBranch,
      license,
      appDomain,
      workspaceName: null,
      ownerResolved: false,
      channelCount: catalog.channelsToCreate.length,
      createdChannels: [],
      reusedChannels: [],
      renamedChannels: [],
      writtenFiles: options.noScaffold
        ? []
        : [...scaffoldFiles.map((f) => f.relPath), ...autoRoutes.map((f) => f.relPath)],
      mountedRouteFiles: options.noScaffold ? [] : autoRoutes.map((f) => f.relPath),
      updatedEnvFiles: [],
      localBridgesInstalled: [],
      syncedGithubSecrets: [],
      syncedVercelProjects: [],
      registeredWebhooks: [],
      vercelWebhookRegistered: false,
      testPingSentCount: 0,
      browserOpened: false,
      openedBrowserUrl: null,
      warnings
    }
  }

  const envPath = join(cwd, '.env')
  const existingEnvText = existsSync(envPath) ? readFileSync(envPath, 'utf8') : ''
  const existingEnvMap = parseEnvFile(existingEnvText)
  let botToken = (env.SLACK_BOT_TOKEN || existingEnvMap.get('SLACK_BOT_TOKEN') || '').trim()

  const targetEnvNames = options.allStages
    ? ['.env', '.env.dev', '.env.stg', '.env.hot', '.env.prod']
    : ['.env']
  const slackTokenPrefix = `xox${'b-'}`
  const runProvisionDestinationPreflight = (candidateToken: string): void => {
    if (!candidateToken.startsWith(slackTokenPrefix)) {
      throw new CliError("SLACK_BOT_TOKEN must be a valid Bot User OAuth Token starting with 'xoxb-'.")
    }
    if (existsSync(join(cwd, '.git'))) {
      const gitCommandExitsZero = (gitArgs: string[]): boolean => {
        try {
          execFileSync('git', gitArgs, { cwd, stdio: 'ignore' })
          return true
        } catch {
          return false
        }
      }
      for (const envName of targetEnvNames) {
        if (gitCommandExitsZero(['ls-files', '--error-unmatch', '--', envName])) {
          throw new CliError(
            `Refusing to write Slack secrets into Git-tracked file '${envName}'. Untrack and ignore it first.`
          )
        }
        if (!gitCommandExitsZero(['check-ignore', '-q', '--', envName])) {
          const gitignorePath = join(cwd, '.gitignore')
          assertNotSymlinkTarget(gitignorePath, cwd)
          const hadGitignore = existsSync(gitignorePath)
          const prevIgnore = hadGitignore ? readFileSync(gitignorePath, 'utf8') : ''
          const suffix = prevIgnore && !prevIgnore.endsWith('\n') ? '\n' : ''
          writeFileSync(gitignorePath, `${prevIgnore}${suffix}${envName}\n`, 'utf8')
          if (!gitCommandExitsZero(['check-ignore', '-q', '--', envName])) {
            if (hadGitignore) writeFileSync(gitignorePath, prevIgnore, 'utf8')
            throw new CliError(
              `Refusing to write Slack secrets into '${envName}' because it is not ignored by Git (.gitignore negation detected).`
            )
          }
        }
      }
    }
    for (const envName of targetEnvNames) {
      assertNotSymlinkTarget(join(cwd, envName), cwd)
    }
  }

  if (!options.scaffoldOnly && botToken) {
    runProvisionDestinationPreflight(botToken)
  }

  if (!options.noScaffold) {
    for (const file of scaffoldFiles) {
      const absTarget = join(cwd, file.relPath)
      assertNotSymlinkTarget(absTarget, cwd)
      mkdirSync(dirname(absTarget), { recursive: true })
      writeFileSync(absTarget, file.content, 'utf8')
      writtenFiles.push(file.relPath)
    }

    for (const routeFile of autoRoutes) {
      const absTarget = join(cwd, routeFile.relPath)
      assertNotSymlinkTarget(absTarget, cwd)
      mkdirSync(dirname(absTarget), { recursive: true })
      writeFileSync(absTarget, routeFile.content, 'utf8')
      writtenFiles.push(routeFile.relPath)
      mountedRouteFiles.push(routeFile.relPath)
    }

    const envExamplePath = join(cwd, '.env.example')
    assertNotSymlinkTarget(envExamplePath, cwd)
    const existingExample = existsSync(envExamplePath) ? readFileSync(envExamplePath, 'utf8') : ''
    const exampleKeys: Record<string, string> = {
      SLACK_BOT_TOKEN: '',
      SLACK_OWNER_USER_ID: '',
      SLACK_DEFAULT_CHANNEL_ID: '',
      SLACK_CHANNEL_MAP_JSON: '',
      SLACK_GITHUB_WEBHOOK_SECRET: '',
      VERCEL_WEBHOOK_SECRET: '',
      SENTRY_WEBHOOK_SECRET: '',
      BETTERSTACK_WEBHOOK_SECRET: '',
      EGGY_SLACK_BRIDGE_SECRET: ''
    }
    const existingExampleMap = parseEnvFile(existingExample)
    const missingExampleUpdates: Record<string, string> = {}
    for (const [k, v] of Object.entries(exampleKeys)) {
      if (!existingExampleMap.has(k)) missingExampleUpdates[k] = v
    }
    if (Object.keys(missingExampleUpdates).length > 0 || !existsSync(envExamplePath)) {
      writeFileSync(envExamplePath, upsertEnvContent(existingExample, missingExampleUpdates), 'utf8')
      writtenFiles.push('.env.example')
    }
  }

  let browserOpened = false
  let openedBrowserUrl: string | null = null
  if (!botToken && !options.scaffoldOnly && options.isInteractiveTty && !options.yes && options.prompter) {
    const newAppUrl = 'https://api.slack.com/apps?new_app=1'
    log(`Import '${manifestRelPath}' at ${newAppUrl} -> Create New App -> From an app manifest -> Install to Workspace.`)
    if (!options.noBrowser && options.openBrowserImpl) {
      browserOpened = options.openBrowserImpl(newAppUrl)
      if (browserOpened) openedBrowserUrl = newAppUrl
    }
    const entered = (
      await options.prompter.askText({
        label: 'Paste Bot User OAuth Token (xoxb-..., or press Enter to finish in scaffold-only mode)',
        defaultValue: '',
        required: false
      })
    ).trim()
    if (entered) {
      runProvisionDestinationPreflight(entered)
      botToken = entered
    }
  }

  if (options.scaffoldOnly || !botToken) {
    if (!options.scaffoldOnly && !botToken) {
      warnings.push(
        `SLACK_BOT_TOKEN not provided; completed scaffolding ('${manifestRelPath}'). Re-run with SLACK_BOT_TOKEN=xoxb-... eggy slack to auto-provision channels & sync secrets.`
      )
    }
    return {
      mode: 'scaffold-only',
      prefix: effectivePrefix,
      repoSlug,
      preset,
      conflictPolicy,
      appName,
      repository: repo,
      mainBranch,
      license,
      appDomain,
      workspaceName: null,
      ownerResolved: false,
      channelCount: catalog.channelsToCreate.length,
      createdChannels: [],
      reusedChannels: [],
      renamedChannels: [],
      writtenFiles,
      mountedRouteFiles,
      updatedEnvFiles: [],
      localBridgesInstalled: [],
      syncedGithubSecrets: [],
      syncedVercelProjects: [],
      registeredWebhooks: [],
      vercelWebhookRegistered: false,
      testPingSentCount: 0,
      browserOpened,
      openedBrowserUrl,
      warnings
    }
  }

  // Resolve GitHub client once (non-fatal when offline/unauthenticated) for protection warning and repo webhook registration
  let ghAuth: ReturnType<typeof resolveGitHubToken> | null = null
  if (repo) {
    try {
      ghAuth = resolveGitHubToken({ env })
    } catch {
      ghAuth = null
    }
  }
  const ghClient = ghAuth
    ? createGitHubClient({
        token: ghAuth.token,
        apiUrl: env.GITHUB_API_URL,
        fetch: fetchImpl
      })
    : null

  // Unprotected private repo warn-and-allow check when connected to GitHub
  if (repo && ghClient) {
    try {
      const [owner, repoSlugPart] = repo.split('/')
      if (owner && repoSlugPart) {
        const protection = await inspectRemoteRepositoryProtection(ghClient, {
          owner,
          repo: repoSlugPart,
          mainBranch,
          devBranch: 'dev'
        })
        if (protection.warning) {
          warnings.push(protection.warning)
        }
      }
    } catch {
      // Non-fatal offline/unauthenticated check
    }
  }

  const slackApiBase = resolveSafeApiBase(env.SLACK_API_BASE, 'https://slack.com/api')
  const slackPost = async (method: string, payload: Record<string, unknown> = {}) => {
    const res = await fetchWithRateLimitRetry(fetchImpl, `${slackApiBase}/${method}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${botToken}`,
        'content-type': 'application/json; charset=utf-8'
      },
      body: JSON.stringify(payload)
    })
    return (await res.json().catch(() => ({ ok: false, error: `http_${res.status}` }))) as Record<
      string,
      unknown
    >
  }

  const authTest = await slackPost('auth.test')
  if (!authTest.ok) {
    throw new CliError(`Slack auth.test failed (${String(authTest.error || 'unknown_error')}).`)
  }
  const workspaceName = String(authTest.team || 'Slack Workspace')
  const botUserId = String(authTest.user_id || '')
  log(`Authenticated Slack workspace '${workspaceName}'.`)

  // Resolve Workspace Owner / Founder user ID
  let ownerUserId = (
    options.ownerUserId ||
    env.SLACK_OWNER_USER_ID ||
    existingEnvMap.get('SLACK_OWNER_USER_ID') ||
    ''
  ).trim()
  const ownerEmail = (options.ownerEmail || env.EGGY_FOUNDER_EMAIL || '').trim()
  if (!ownerUserId && ownerEmail) {
    const lookupRes = await fetchWithRateLimitRetry(
      fetchImpl,
      `${slackApiBase}/users.lookupByEmail?email=${encodeURIComponent(ownerEmail)}`,
      { headers: { authorization: `Bearer ${botToken}` } }
    )
    const lookupBody = (await lookupRes.json().catch(() => null)) as {
      ok?: boolean
      user?: { id?: string }
    } | null
    if (lookupBody?.ok && lookupBody.user?.id) {
      ownerUserId = lookupBody.user.id
    }
  }
  if (!ownerUserId) {
    const usersRes = await fetchWithRateLimitRetry(fetchImpl, `${slackApiBase}/users.list?limit=100`, {
      headers: { authorization: `Bearer ${botToken}` }
    })
    const usersBody = (await usersRes.json().catch(() => null)) as {
      ok?: boolean
      members?: Array<{
        id?: string
        deleted?: boolean
        is_bot?: boolean
        is_primary_owner?: boolean
        is_owner?: boolean
        is_admin?: boolean
      }>
    } | null
    if (usersBody?.ok && Array.isArray(usersBody.members)) {
      const primary = usersBody.members.find(
        (m) => !m.deleted && !m.is_bot && m.is_primary_owner === true
      )
      const fallback = usersBody.members.find(
        (m) => !m.deleted && !m.is_bot && (m.is_owner === true || m.is_admin === true)
      )
      ownerUserId = primary?.id || fallback?.id || ''
    }
  }

  // List existing public & private channels (including creator for Smart Collision Guard)
  type ExistingChannelRec = {
    id: string
    name: string
    isMember: boolean
    isPrivate: boolean
    topic: string
    creator: string
  }
  const existingByName = new Map<string, ExistingChannelRec>()
  let cursor = ''
  for (let page = 0; page < 10; page += 1) {
    const params = new URLSearchParams({
      types: 'public_channel,private_channel',
      exclude_archived: 'true',
      limit: '200'
    })
    if (cursor) params.set('cursor', cursor)
    const listRes = await fetchWithRateLimitRetry(
      fetchImpl,
      `${slackApiBase}/conversations.list?${params.toString()}`,
      { headers: { authorization: `Bearer ${botToken}` } }
    )
    const listBody = (await listRes.json().catch(() => null)) as {
      ok?: boolean
      channels?: Array<{
        id?: string
        name?: string
        is_member?: boolean
        is_private?: boolean
        creator?: string
        topic?: { value?: string }
      }>
      response_metadata?: { next_cursor?: string }
    } | null
    if (!listBody?.ok || !Array.isArray(listBody.channels)) break
    for (const ch of listBody.channels) {
      if (ch.name && ch.id) {
        existingByName.set(ch.name, {
          id: ch.id,
          name: ch.name,
          isMember: Boolean(ch.is_member),
          isPrivate: Boolean(ch.is_private),
          topic: String(ch.topic?.value || ''),
          creator: String(ch.creator || '')
        })
      }
    }
    cursor = listBody.response_metadata?.next_cursor || ''
    if (!cursor) break
  }

  // Gather previously mapped Channel IDs from .env so re-runs are 100% idempotent
  const mappedEnvIds = new Set<string>()
  const rawPrevMap = existingEnvMap.get('SLACK_CHANNEL_MAP_JSON') || ''
  if (rawPrevMap) {
    try {
      const parsed = JSON.parse(rawPrevMap) as Record<string, unknown>
      if (parsed && typeof parsed === 'object') {
        for (const v of Object.values(parsed)) {
          if (typeof v === 'string' && v.trim()) mappedEnvIds.add(v.trim())
        }
      }
    } catch {
      // Ignore malformed previous map
    }
  }
  for (const key of SLACK_CHANNEL_KEYS) {
    const val = (existingEnvMap.get(CHANNEL_BASE_SPECS[key].envVar) || '').trim()
    if (val) mappedEnvIds.add(val)
  }

  const isOwnChannel = (ch: ExistingChannelRec | undefined, topic: string): boolean =>
    Boolean(
      ch &&
        (mappedEnvIds.has(ch.id) ||
          (botUserId && ch.creator === botUserId) ||
          (ch.isMember && ch.topic === topic))
    )

  // Smart Collision Guard detection when running unprefixed
  if (!effectivePrefix) {
    const foreignCollisions = catalog.channelsToCreate
      .filter((chSpec) => {
        const ex = existingByName.get(chSpec.name)
        return Boolean(ex && !isOwnChannel(ex, chSpec.topic))
      })
      .map((c) => `#${c.name}`)

    if (foreignCollisions.length > 0) {
      if (options.isInteractiveTty && !options.yes && options.prompter && !options.onConflict) {
        conflictPolicy = await options.prompter.askChoice({
          label: `Existing channel(s) detected (${foreignCollisions.slice(0, 5).join(', ')}). How should eggy slack handle collisions?`,
          choices: ['prefix-conflict', 'reuse', 'prefix-all'] as const,
          defaultValue: 'prefix-conflict',
          descriptions: {
            'prefix-conflict': `Keep clean unprefixed names and isolate ONLY colliding channels as #${repoSlug}-<name>`,
            reuse: 'Reuse existing channels without overwriting human topics (auto-fallback if archived/private)',
            'prefix-all': `Prefix all ${catalog.channelsToCreate.length} channels with #${repoSlug}-* for multi-repo isolation`
          }
        })
      }
      if (conflictPolicy === 'prefix-all') {
        effectivePrefix = repoSlug
        catalog = buildSlackChannelCatalog(effectivePrefix, preset)
      }
    }
  }

  const createdChannels: string[] = []
  const reusedChannels: string[] = []
  const renamedChannels: string[] = []
  const resolvedChannelNameBySpecName = new Map<string, string>()
  const channelNameToId = new Map<string, string>()

  for (const chSpec of catalog.channelsToCreate) {
    const legacyPrefixedName = `${repoSlug}-${chSpec.name}`.slice(0, 80)
    let desiredName = chSpec.name
    let existing = existingByName.get(desiredName)
    let preserveHumanTopic = false

    // Optional in-place legacy prefix rename (e.g. #acme-github -> #github preserving Channel ID)
    if (!existing && !effectivePrefix && options.renameLegacyPrefix) {
      const legacyCh = existingByName.get(legacyPrefixedName)
      if (legacyCh && isOwnChannel(legacyCh, chSpec.topic)) {
        const renamed = await slackPost('conversations.rename', {
          channel: legacyCh.id,
          name: desiredName
        })
        if (renamed.ok) {
          existing = { ...legacyCh, name: desiredName }
          existingByName.delete(legacyPrefixedName)
          existingByName.set(desiredName, existing)
          renamedChannels.push(`${legacyPrefixedName}->${desiredName}`)
        } else {
          warnings.push(
            `Could not rename #${legacyPrefixedName} -> #${desiredName}: ${String(renamed.error || 'unknown')}`
          )
          existing = legacyCh
          desiredName = legacyPrefixedName
        }
      }
    }

    // Smart Collision Guard on foreign pre-existing channels
    const requiresPrivate = Boolean(options.allPrivate || chSpec.isPrivate)
    if (existing && !effectivePrefix && !isOwnChannel(existing, chSpec.topic)) {
      if (conflictPolicy === 'prefix-conflict') {
        desiredName = legacyPrefixedName
        existing = existingByName.get(desiredName)
        warnings.push(
          `Existing non-bot channel #${chSpec.name} detected; isolated this project's channel as #${desiredName}.`
        )
      } else if (conflictPolicy === 'reuse') {
        preserveHumanTopic = Boolean(existing.topic.trim())
      }
    }
    if (requiresPrivate && existing && !existing.isPrivate) {
      if (!effectivePrefix && desiredName !== legacyPrefixedName) {
        warnings.push(
          `Existing channel #${desiredName} is public; isolating required private channel as #${legacyPrefixedName}.`
        )
        desiredName = legacyPrefixedName
        const candidateFallback = existingByName.get(desiredName)
        if (candidateFallback && !candidateFallback.isPrivate) {
          throw new CliError(
            `Refusing to provision Slack Operations Hub: required private channel '#${chSpec.name}' and fallback '#${desiredName}' both collide with existing public channels.`
          )
        }
        existing = candidateFallback?.isPrivate ? candidateFallback : undefined
      } else {
        throw new CliError(
          `Refusing to provision Slack Operations Hub: existing channel '#${desiredName}' is public and cannot satisfy the private channel requirement.`
        )
      }
    }

    let channelId = existing?.id || ''
    if (!channelId) {
      const created = await slackPost('conversations.create', {
        name: desiredName,
        is_private: requiresPrivate
      })
      const createdId = (created.channel as { id?: string } | undefined)?.id
      if (created.ok && createdId) {
        channelId = createdId
        createdChannels.push(desiredName)
      } else if (
        !effectivePrefix &&
        (created.error === 'name_taken' || created.error === 'is_archived')
      ) {
        // Hidden private or archived channel collision -> safe automatic fallback to #<repoSlug>-<name>
        desiredName = legacyPrefixedName
        const fallbackExisting = existingByName.get(desiredName)
        if (fallbackExisting?.id && (!requiresPrivate || fallbackExisting.isPrivate)) {
          channelId = fallbackExisting.id
          existing = fallbackExisting
          reusedChannels.push(desiredName)
        } else if (fallbackExisting?.id && requiresPrivate && !fallbackExisting.isPrivate) {
          throw new CliError(
            `Refusing to provision Slack Operations Hub: fallback channel '#${desiredName}' is public and cannot satisfy the private channel requirement.`
          )
        } else {
          const fallbackCreated = await slackPost('conversations.create', {
            name: desiredName,
            is_private: requiresPrivate
          })
          const fallbackId = (fallbackCreated.channel as { id?: string } | undefined)?.id
          if (fallbackCreated.ok && fallbackId) {
            channelId = fallbackId
            createdChannels.push(desiredName)
            warnings.push(
              `Channel #${chSpec.name} is unavailable (${String(created.error)}); created fallback #${desiredName}.`
            )
          } else if (requiresPrivate) {
            throw new CliError(
              `Refusing to provision Slack Operations Hub: failed to create required private channel '#${chSpec.name}' or fallback '#${desiredName}' (${String(fallbackCreated.error || created.error || 'unknown')}).`
            )
          } else {
            warnings.push(
              `Failed to create #${chSpec.name} or fallback #${desiredName}: ${String(fallbackCreated.error || created.error || 'unknown')}`
            )
            continue
          }
        }
      } else if (requiresPrivate) {
        throw new CliError(
          `Refusing to provision Slack Operations Hub: failed to create required private channel '#${desiredName}' (${String(created.error || 'unknown')}).`
        )
      } else {
        warnings.push(`Failed to create #${desiredName}: ${String(created.error || 'unknown')}`)
        continue
      }
    } else {
      reusedChannels.push(desiredName)
    }

    resolvedChannelNameBySpecName.set(chSpec.name, desiredName)
    channelNameToId.set(desiredName, channelId)

    if (!chSpec.isPrivate && !options.allPrivate && !existing?.isMember) {
      await slackPost('conversations.join', { channel: channelId }).catch(() => null)
    }
    if (!preserveHumanTopic && existing?.topic !== chSpec.topic) {
      await slackPost('conversations.setTopic', {
        channel: channelId,
        topic: chSpec.topic
      }).catch(() => null)
    }
    if (ownerUserId) {
      const inv = await slackPost('conversations.invite', {
        channel: channelId,
        users: ownerUserId
      }).catch(() => null)
      if (inv && !inv.ok && inv.error !== 'already_in_channel') {
        warnings.push(`Could not invite owner to #${desiredName}: ${String(inv.error)}`)
      }
    }
  }

  const channelMap: Record<string, string> = {}
  const envUpdates: Record<string, string> = {
    SLACK_BOT_TOKEN: botToken,
    ...(ownerUserId ? { SLACK_OWNER_USER_ID: ownerUserId } : {})
  }
  for (const key of SLACK_CHANNEL_KEYS) {
    const specName = catalog.keyToChannelName[key]
    const resolvedName = resolvedChannelNameBySpecName.get(specName) ?? specName
    const chId = channelNameToId.get(resolvedName)
    if (chId) {
      channelMap[key] = chId
      envUpdates[catalog.keyToEnvVar[key]] = chId
    }
  }
  const defaultChannelId = channelMap.watchdog || channelMap.github || Object.values(channelMap)[0] || ''
  if (defaultChannelId) {
    envUpdates.SLACK_DEFAULT_CHANNEL_ID = defaultChannelId
  }
  const cleanMapJson = JSON.stringify(channelMap)
  envUpdates.SLACK_CHANNEL_MAP_JSON = cleanMapJson

  const existingSlackGithubSecret = (
    env.SLACK_GITHUB_WEBHOOK_SECRET ||
    existingEnvMap.get('SLACK_GITHUB_WEBHOOK_SECRET') ||
    ''
  ).trim()
  const hadExistingBridgeSecret = Boolean(existingSlackGithubSecret)
  const hadExistingEggyBridgeSecret = Boolean(
    (env.EGGY_SLACK_BRIDGE_SECRET || existingEnvMap.get('EGGY_SLACK_BRIDGE_SECRET') || '').trim()
  )
  const hadExistingVercelWebhookSecret = Boolean(
    (env.VERCEL_WEBHOOK_SECRET || existingEnvMap.get('VERCEL_WEBHOOK_SECRET') || '').trim()
  )
  const bridgeSecrets: Record<string, string> = {}
  for (const secretKey of SLACK_BRIDGE_SECRET_KEYS) {
    const existingVal = (env[secretKey] || existingEnvMap.get(secretKey) || '').trim()
    const finalVal = existingVal || randomBytes(32).toString('hex')
    bridgeSecrets[secretKey] = finalVal
    envUpdates[secretKey] = finalVal
  }
  if (!options.noSyncWebhooks || existingSlackGithubSecret) {
    const ghHookSecret = existingSlackGithubSecret || randomBytes(32).toString('hex')
    bridgeSecrets.SLACK_GITHUB_WEBHOOK_SECRET = ghHookSecret
    envUpdates.SLACK_GITHUB_WEBHOOK_SECRET = ghHookSecret
  }
  const existingResendWebhookSecret = (
    env.RESEND_WEBHOOK_SECRET ||
    existingEnvMap.get('RESEND_WEBHOOK_SECRET') ||
    ''
  ).trim()
  if (existingResendWebhookSecret) {
    envUpdates.RESEND_WEBHOOK_SECRET = existingResendWebhookSecret
  }

  let existingGitHubHook:
    | { id?: number; events?: string[]; config?: { url?: string } }
    | undefined
  let githubHookFetchFailedMsg = ''
  if (!options.noSyncWebhooks && appDomain && repo && ghClient) {
    const [owner, repoSlugPart] = repo.split('/')
    if (owner && repoSlugPart) {
      const targetUrl = `https://${appDomain}/api/webhooks/slack-bridge/github`
      try {
        const hooksRes = await ghClient.request<
          Array<{ id?: number; events?: string[]; config?: { url?: string } }>
        >(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoSlugPart)}/hooks`)
        if (hooksRes.ok && Array.isArray(hooksRes.data)) {
          existingGitHubHook = hooksRes.data.find((h) => h?.config?.url === targetUrl)
        }
      } catch (err) {
        githubHookFetchFailedMsg = err instanceof Error ? err.message : String(err)
      }
    }
  }

  // Sync clean encrypted env vars to verified Vercel receiver BEFORE rotating outbound webhook secrets
  const syncedVercelProjects: string[] = []
  let vercelWebhookRegistered = false
  let resolvedVercelProjId = ''
  let resolvedVercelProjLabel = ''
  let vercelBridgeSecretSynced = false
  let vercelWebhookSecretSynced = false
  let alreadyHasVercelWebhook = false
  let existingVercelWebhookReturnedSecret = ''
  let preserveExistingLiveBridgeSecret = false
  let vercelApiBase = ''
  let vercelTeamId: string | null = null
  let vercelTeamQs = ''
  let vercelHeaders: Record<string, string> = {}
  const vercelToken = options.noSyncVercel ? null : resolveVercelCliToken(env, homeDir)
  if (vercelToken) {
    vercelApiBase = resolveSafeApiBase(env.VERCEL_API_BASE, 'https://api.vercel.com')
    vercelTeamId = (env.VERCEL_ORG_ID || env.VERCEL_TEAM_ID || '').trim() || null
    vercelTeamQs = vercelTeamId ? `?teamId=${encodeURIComponent(vercelTeamId)}` : ''
    let configuredProjectRef = (env.VERCEL_PROJECT_ID || '').trim()
    if (!configuredProjectRef) {
      const eggyCfgPath = join(cwd, '.github', 'eggy.json')
      if (existsSync(eggyCfgPath)) {
        try {
          if (!lstatSync(eggyCfgPath).isSymbolicLink()) {
            const parsedCfg = JSON.parse(readFileSync(eggyCfgPath, 'utf8')) as {
              repository?: unknown
              vercel?: { projectName?: unknown }
            }
            const cfgRepo =
              typeof parsedCfg?.repository === 'string' ? parsedCfg.repository.trim() : ''
            if (
              (!repo || !cfgRepo || cfgRepo.toLowerCase() === repo.toLowerCase()) &&
              typeof parsedCfg?.vercel?.projectName === 'string' &&
              parsedCfg.vercel.projectName.trim()
            ) {
              configuredProjectRef = parsedCfg.vercel.projectName.trim()
            }
          }
        } catch {
          // Ignore unreadable .github/eggy.json and fall back to repoName
        }
      }
    }
    const targetProjectLookup = configuredProjectRef || repoName
    resolvedVercelProjLabel = targetProjectLookup
    vercelHeaders = {
      authorization: `Bearer ${vercelToken}`,
      'content-type': 'application/json; charset=utf-8'
    }
    try {
      const projRes = await fetchImpl(
        `${vercelApiBase}/v9/projects/${encodeURIComponent(targetProjectLookup)}${vercelTeamQs}`,
        {
          headers: vercelHeaders,
          redirect: 'error',
          signal: AbortSignal.timeout(15_000)
        }
      )
      if (!projRes.ok) {
        warnings.push(
          `Could not locate Vercel project '${targetProjectLookup}' for Slack environment sync (HTTP ${projRes.status}).`
        )
      }
      if (projRes.ok) {
        const proj = (await projRes.json()) as {
          id?: string
          name?: string
          alias?: unknown
          link?: { org?: unknown; repo?: unknown }
          targets?: { production?: { alias?: unknown } }
        }
        if (proj.id) {
          resolvedVercelProjLabel = proj.name || targetProjectLookup
          const linkedRepo =
            typeof proj.link?.repo === 'string' ? proj.link.repo.trim().toLowerCase() : ''
          const linkedOrg =
            typeof proj.link?.org === 'string' ? proj.link.org.trim().toLowerCase() : ''
          const linkedFull = linkedOrg && linkedRepo ? `${linkedOrg}/${linkedRepo}` : ''
          const rawAliases: string[] = [
            ...(Array.isArray(proj.alias)
              ? proj.alias.filter((a): a is string => typeof a === 'string')
              : []),
            ...(Array.isArray(proj.targets?.production?.alias)
              ? proj.targets.production.alias.filter((a): a is string => typeof a === 'string')
              : [])
          ]
          const explicitRepoMismatch = Boolean(
            linkedRepo &&
              (repo
                ? linkedFull
                  ? linkedFull !== repo.toLowerCase()
                  : linkedRepo !== repoName.toLowerCase()
                : linkedRepo !== repoName.toLowerCase())
          )
          const matchesRepoName =
            targetProjectLookup.toLowerCase() === repoName.toLowerCase() ||
            (proj.name || '').toLowerCase() === repoName.toLowerCase()
          const matchesAlias = Boolean(
            appDomain && rawAliases.some((a) => a.trim().toLowerCase() === appDomain.toLowerCase())
          )
          const projectVerified =
            !explicitRepoMismatch && (matchesRepoName || Boolean(linkedRepo) || matchesAlias)
          if (!projectVerified) {
            warnings.push(
              explicitRepoMismatch
                ? `Refusing to sync Slack credentials to Vercel project '${resolvedVercelProjLabel}' because it is linked to '${linkedFull || linkedRepo}' instead of '${repo || repoName}'.`
                : `Refusing to sync Slack credentials to Vercel project '${resolvedVercelProjLabel}' because it has no verified repository link to '${repo || repoName}'${appDomain ? ` or domain '${appDomain}'` : ''}.`
            )
          } else {
            resolvedVercelProjId = proj.id
            if (!options.noSyncWebhooks && appDomain) {
              const targetVercelWebhookUrl = `https://${appDomain}/api/webhooks/slack-bridge/vercel`
              const listHooksRes = await fetchImpl(`${vercelApiBase}/v1/webhooks${vercelTeamQs}`, {
                method: 'GET',
                headers: vercelHeaders,
                redirect: 'error',
                signal: AbortSignal.timeout(15_000)
              }).catch(() => null)
              const listHooksBody = listHooksRes?.ok
                ? ((await listHooksRes.json().catch(() => null)) as
                    | Array<{ url?: unknown; secret?: unknown }>
                    | { webhooks?: Array<{ url?: unknown; secret?: unknown }> }
                    | null)
                : null
              const existingHooksList = Array.isArray(listHooksBody)
                ? listHooksBody
                : Array.isArray(listHooksBody?.webhooks)
                  ? listHooksBody.webhooks
                  : []
              const matchedVercelHook = existingHooksList.find(
                (h) => typeof h?.url === 'string' && h.url === targetVercelWebhookUrl
              )
              if (matchedVercelHook) {
                alreadyHasVercelWebhook = true
                if (typeof matchedVercelHook.secret === 'string' && matchedVercelHook.secret.trim()) {
                  existingVercelWebhookReturnedSecret = matchedVercelHook.secret.trim()
                  bridgeSecrets.VERCEL_WEBHOOK_SECRET = existingVercelWebhookReturnedSecret
                  envUpdates.VERCEL_WEBHOOK_SECRET = existingVercelWebhookReturnedSecret
                } else if (!hadExistingVercelWebhookSecret) {
                  delete bridgeSecrets.VERCEL_WEBHOOK_SECRET
                  delete envUpdates.VERCEL_WEBHOOK_SECRET
                }
              }
            }
            if (existingGitHubHook?.id && !hadExistingBridgeSecret) {
              const envListRes = await fetchImpl(
                `${vercelApiBase}/v9/projects/${encodeURIComponent(proj.id)}/env${vercelTeamQs}`,
                {
                  headers: vercelHeaders,
                  redirect: 'error',
                  signal: AbortSignal.timeout(15_000)
                }
              ).catch(() => null)
              const envListBody = envListRes?.ok
                ? ((await envListRes.json().catch(() => null)) as {
                    envs?: Array<{ key?: string }>
                  } | null)
                : null
              const vercelHasEggyBridgeKey = Boolean(
                Array.isArray(envListBody?.envs) &&
                  envListBody.envs.some((e) => e?.key === 'EGGY_SLACK_BRIDGE_SECRET')
              )
              const vercelHasBridgeSecret = Boolean(
                vercelHasEggyBridgeKey ||
                  (Array.isArray(envListBody?.envs) &&
                    envListBody.envs.some(
                      (e) =>
                        e?.key === 'SLACK_GITHUB_WEBHOOK_SECRET' ||
                        e?.key === 'GITHUB_WEBHOOK_SECRET'
                    ))
              )
              if (vercelHasBridgeSecret) {
                preserveExistingLiveBridgeSecret = true
                delete bridgeSecrets.SLACK_GITHUB_WEBHOOK_SECRET
                delete envUpdates.SLACK_GITHUB_WEBHOOK_SECRET
                if (!hadExistingEggyBridgeSecret && vercelHasEggyBridgeKey) {
                  delete bridgeSecrets.EGGY_SLACK_BRIDGE_SECRET
                  delete envUpdates.EGGY_SLACK_BRIDGE_SECRET
                }
              }
            }
            const syncMap: Record<string, string> = {
              SLACK_BOT_TOKEN: botToken,
              ...(ownerUserId ? { SLACK_OWNER_USER_ID: ownerUserId } : {}),
              ...(defaultChannelId ? { SLACK_DEFAULT_CHANNEL_ID: defaultChannelId } : {}),
              SLACK_CHANNEL_MAP_JSON: cleanMapJson,
              ...(envUpdates.RESEND_WEBHOOK_SECRET
                ? { RESEND_WEBHOOK_SECRET: envUpdates.RESEND_WEBHOOK_SECRET }
                : {}),
              ...bridgeSecrets
            }
            let allOk = true
            for (const [k, v] of Object.entries(syncMap)) {
              const res = await upsertVercelEnvVarPrivate({
                fetchFn: fetchImpl,
                apiBase: vercelApiBase,
                token: vercelToken,
                projectRef: proj.id,
                teamId: vercelTeamId,
                key: k,
                value: v,
                targets: ['production', 'preview', 'development'],
                timeoutMs: 15_000
              })
              if (!res.ok) {
                allOk = false
                warnings.push(
                  `Failed to sync '${k}' to Vercel project '${resolvedVercelProjLabel}' (HTTP ${res.status}).`
                )
              } else if (k === 'SLACK_GITHUB_WEBHOOK_SECRET') {
                vercelBridgeSecretSynced = true
              } else if (k === 'VERCEL_WEBHOOK_SECRET') {
                vercelWebhookSecretSynced = true
              }
            }
            if (allOk) syncedVercelProjects.push(resolvedVercelProjLabel)
          }
        } else {
          warnings.push(
            `Vercel project '${targetProjectLookup}' response did not contain a project ID; skipped Slack environment sync.`
          )
        }
      }
    } catch (err) {
      warnings.push(
        `Vercel Slack sync skipped: ${err instanceof Error ? err.message : String(err)}`
      )
    }
  }

  // Register outbound 3rd-party API webhooks (GitHub Repo Webhook + Resend Webhook + Vercel Webhook) when appDomain is known
  const registeredWebhooks: string[] = []
  if (!options.noSyncWebhooks && appDomain) {
    if (repo && ghClient) {
      try {
        if (githubHookFetchFailedMsg) {
          throw new Error(githubHookFetchFailedMsg)
        }
        const [owner, repoSlugPart] = repo.split('/')
        if (owner && repoSlugPart) {
          const targetUrl = `https://${appDomain}/api/webhooks/slack-bridge/github`
          const existingHook = existingGitHubHook
          const hookEvents = [
            'pull_request',
            'pull_request_review',
            'issue_comment',
            'issues',
            'release',
            'deployment_status',
            'workflow_run',
            'code_scanning_alert',
            'dependabot_alert',
            'secret_scanning_alert'
          ]
          const githubSigningSecret =
            bridgeSecrets.SLACK_GITHUB_WEBHOOK_SECRET || bridgeSecrets.EGGY_SLACK_BRIDGE_SECRET
          if (existingHook?.id) {
            const mergedEvents =
              Array.isArray(existingHook.events) && existingHook.events.includes('*')
                ? ['*']
                : Array.from(
                    new Set([
                      ...(Array.isArray(existingHook.events) ? existingHook.events : []),
                      ...hookEvents
                    ])
                  )
            if (preserveExistingLiveBridgeSecret) {
              const patchEventsOnly = await ghClient.request(
                `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoSlugPart)}/hooks/${encodeURIComponent(String(existingHook.id))}`,
                {
                  method: 'PATCH',
                  body: {
                    active: true,
                    events: mergedEvents
                  }
                }
              )
              if (patchEventsOnly.ok) {
                registeredWebhooks.push('github')
              } else {
                warnings.push(
                  `Could not reconcile existing GitHub repository webhook events (HTTP ${patchEventsOnly.status}).`
                )
              }
            } else if (vercelToken && !vercelBridgeSecretSynced) {
              warnings.push(
                `Skipped rotating existing GitHub repository webhook secret for ${targetUrl} because Vercel receiver secret sync did not succeed.`
              )
            } else {
              const probeBody = '[]'
              const probeSig = `sha256=${createHmac('sha256', githubSigningSecret)
                .update(probeBody, 'utf8')
                .digest('hex')}`
              const probeRes = await fetchImpl(targetUrl, {
                method: 'POST',
                headers: {
                  'content-type': 'application/json; charset=utf-8',
                  'x-github-event': 'ping',
                  'x-hub-signature-256': probeSig
                },
                body: probeBody,
                redirect: 'error',
                signal: AbortSignal.timeout(5_000)
              }).catch(() => null)
              const probeJson =
                probeRes?.status === 400
                  ? ((await probeRes.json().catch(() => null)) as { error?: unknown } | null)
                  : null
              const liveReceiverAcceptsSecret =
                probeRes?.status === 400 && probeJson?.error === 'JSON object payload required.'
              if (!liveReceiverAcceptsSecret) {
                await ghClient.request(
                  `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoSlugPart)}/hooks/${encodeURIComponent(String(existingHook.id))}`,
                  {
                    method: 'PATCH',
                    body: {
                      active: true,
                      events: mergedEvents
                    }
                  }
                )
                warnings.push(
                  `Deferred rotating existing GitHub webhook secret for ${targetUrl} until the deployed receiver verifies SLACK_GITHUB_WEBHOOK_SECRET; redeploy and re-run 'eggy slack' to finalize rotation.`
                )
              } else {
                const patchHook = await ghClient.request(
                  `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoSlugPart)}/hooks/${encodeURIComponent(String(existingHook.id))}`,
                  {
                    method: 'PATCH',
                    body: {
                      active: true,
                      events: mergedEvents,
                      config: {
                        url: targetUrl,
                        content_type: 'json',
                        secret: githubSigningSecret,
                        insecure_ssl: '0'
                      }
                    }
                  }
                )
                if (patchHook.ok) {
                  registeredWebhooks.push('github')
                } else {
                  warnings.push(
                    `Could not reconcile existing GitHub repository webhook secret (HTTP ${patchHook.status}); update ${targetUrl} secret manually.`
                  )
                }
              }
            }
          } else {
            const createHook = await ghClient.request(
              `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoSlugPart)}/hooks`,
              {
                method: 'POST',
                body: {
                  name: 'web',
                  active: true,
                  events: hookEvents,
                  config: {
                    url: targetUrl,
                    content_type: 'json',
                    secret: githubSigningSecret,
                    insecure_ssl: '0'
                  }
                }
              }
            )
            if (createHook.ok) {
              registeredWebhooks.push('github')
            } else {
              warnings.push(
                `Could not auto-register GitHub repository webhook (HTTP ${createHook.status}); ensure token has admin:repo_hook or configure ${targetUrl} manually.`
              )
            }
          }
        }
      } catch (err) {
        warnings.push(
          `GitHub repository webhook registration skipped: ${err instanceof Error ? err.message : String(err)}`
        )
      }
    }

    const resendApiKey = (env.RESEND_API_KEY || existingEnvMap.get('RESEND_API_KEY') || '').trim()
    if (resendApiKey) {
      try {
        const resendApiBase = resolveSafeApiBase(env.RESEND_API_BASE, 'https://api.resend.com')
        const targetUrl = `https://${appDomain}/api/webhooks/slack-bridge/resend`
        const resendHeaders = {
          authorization: `Bearer ${resendApiKey}`,
          'content-type': 'application/json; charset=utf-8'
        }
        const listRes = await fetchImpl(`${resendApiBase}/webhooks`, {
          headers: resendHeaders,
          redirect: 'error',
          signal: AbortSignal.timeout(10_000)
        })
        const listData = listRes.ok
          ? ((await listRes.json().catch(() => null)) as { data?: Array<{ endpoint?: string }> } | null)
          : null
        const alreadyExists = Array.isArray(listData?.data)
          ? listData.data.some((h) => h?.endpoint === targetUrl)
          : false
        if (alreadyExists) {
          registeredWebhooks.push('resend')
        } else {
          const createRes = await fetchImpl(`${resendApiBase}/webhooks`, {
            method: 'POST',
            headers: resendHeaders,
            body: JSON.stringify({
              endpoint: targetUrl,
              events: [
                'email.sent',
                'email.delivered',
                'email.delivery_delayed',
                'email.complained',
                'email.bounced'
              ]
            }),
            redirect: 'error',
            signal: AbortSignal.timeout(10_000)
          })
          if (createRes.ok) {
            const created = (await createRes.json().catch(() => null)) as {
              signing_secret?: string
            } | null
            let resendSecretSynced = true
            if (typeof created?.signing_secret === 'string' && created.signing_secret.trim()) {
              const newResendSecret = created.signing_secret.trim()
              envUpdates.RESEND_WEBHOOK_SECRET = newResendSecret
              if (vercelToken && resolvedVercelProjId) {
                const resendUpsert = await upsertVercelEnvVarPrivate({
                  fetchFn: fetchImpl,
                  apiBase: vercelApiBase,
                  token: vercelToken,
                  projectRef: resolvedVercelProjId,
                  teamId: vercelTeamId,
                  key: 'RESEND_WEBHOOK_SECRET',
                  value: newResendSecret,
                  targets: ['production', 'preview', 'development'],
                  timeoutMs: 15_000
                })
                if (!resendUpsert.ok) {
                  resendSecretSynced = false
                  const projIdx = syncedVercelProjects.indexOf(resolvedVercelProjLabel)
                  if (projIdx >= 0) syncedVercelProjects.splice(projIdx, 1)
                  warnings.push(
                    `Resend webhook created, but failed to sync RESEND_WEBHOOK_SECRET to Vercel project '${resolvedVercelProjLabel}' (HTTP ${resendUpsert.status}).`
                  )
                }
              }
            }
            if (resendSecretSynced) {
              registeredWebhooks.push('resend')
            }
          } else {
            warnings.push(`Could not auto-register Resend webhook (HTTP ${createRes.status}).`)
          }
        }
      } catch (err) {
        warnings.push(
          `Resend webhook registration skipped: ${err instanceof Error ? err.message : String(err)}`
        )
      }
    }

    if (vercelToken) {
      if (!resolvedVercelProjId) {
        warnings.push(
          `Skipped Vercel webhook registration because target Vercel project '${resolvedVercelProjLabel}' was not verified for secret sync.`
        )
      } else {
        try {
          const targetVercelWebhookUrl = `https://${appDomain}/api/webhooks/slack-bridge/vercel`
          if (alreadyHasVercelWebhook) {
            if (existingVercelWebhookReturnedSecret && vercelWebhookSecretSynced) {
              vercelWebhookRegistered = true
              registeredWebhooks.push('vercel')
            } else if (hadExistingVercelWebhookSecret && vercelWebhookSecretSynced) {
              const vProbeBody = '[]'
              const vProbeSig = createHmac('sha1', bridgeSecrets.VERCEL_WEBHOOK_SECRET || '')
                .update(vProbeBody, 'utf8')
                .digest('hex')
              const vProbeRes = await fetchImpl(targetVercelWebhookUrl, {
                method: 'POST',
                headers: {
                  'content-type': 'application/json; charset=utf-8',
                  'x-vercel-signature': vProbeSig
                },
                body: vProbeBody,
                redirect: 'error',
                signal: AbortSignal.timeout(5_000)
              }).catch(() => null)
              const vProbeJson =
                vProbeRes?.status === 400
                  ? ((await vProbeRes.json().catch(() => null)) as { error?: unknown } | null)
                  : null
              if (vProbeRes?.status === 400 && vProbeJson?.error === 'JSON object payload required.') {
                vercelWebhookRegistered = true
                registeredWebhooks.push('vercel')
              } else {
                warnings.push(
                  `Existing Vercel webhook found for ${targetVercelWebhookUrl}, but its signing secret could not be verified against the deployed receiver.`
                )
              }
            } else {
              warnings.push(
                `Existing Vercel webhook found for ${targetVercelWebhookUrl}; preserved existing configuration because its signing secret could not be verified.`
              )
            }
          } else {
            const hookRes = await fetchImpl(`${vercelApiBase}/v1/webhooks${vercelTeamQs}`, {
              method: 'POST',
              headers: vercelHeaders,
              body: JSON.stringify({
                url: targetVercelWebhookUrl,
                events: [
                  'deployment.created',
                  'deployment.succeeded',
                  'deployment.error',
                  'deployment.canceled',
                  'deployment.promoted'
                ]
              }),
              redirect: 'error',
              signal: AbortSignal.timeout(15_000)
            })
            if (hookRes.ok) {
              const hookBody = (await hookRes.json().catch(() => null)) as { secret?: unknown } | null
              const returnedSecret =
                typeof hookBody?.secret === 'string' ? hookBody.secret.trim() : ''
              let webhookSecretSynced = true
              if (returnedSecret) {
                bridgeSecrets.VERCEL_WEBHOOK_SECRET = returnedSecret
                envUpdates.VERCEL_WEBHOOK_SECRET = returnedSecret
                const secretUpsertRes = await upsertVercelEnvVarPrivate({
                  fetchFn: fetchImpl,
                  apiBase: vercelApiBase,
                  token: vercelToken,
                  projectRef: resolvedVercelProjId,
                  teamId: vercelTeamId,
                  key: 'VERCEL_WEBHOOK_SECRET',
                  value: returnedSecret,
                  targets: ['production', 'preview', 'development'],
                  timeoutMs: 15_000
                })
                if (!secretUpsertRes.ok) {
                  webhookSecretSynced = false
                  const projIdx = syncedVercelProjects.indexOf(resolvedVercelProjLabel)
                  if (projIdx >= 0) syncedVercelProjects.splice(projIdx, 1)
                  warnings.push(
                    `Vercel webhook created, but failed to sync VERCEL_WEBHOOK_SECRET to Vercel project '${resolvedVercelProjLabel}' (HTTP ${secretUpsertRes.status}).`
                  )
                }
              }
              if (webhookSecretSynced) {
                vercelWebhookRegistered = true
                registeredWebhooks.push('vercel')
              }
            } else if (hookRes.status === 402 || hookRes.status === 403) {
              warnings.push(
                'Vercel account webhooks require Vercel Pro/Team. Use the $0 GitHub deployment_status webhook fallback instead (already supported).'
              )
            }
          }
        } catch (err) {
          warnings.push(
            `Vercel webhook registration skipped: ${err instanceof Error ? err.message : String(err)}`
          )
        }
      }
    }
  }

  const updatedEnvFiles: string[] = []
  for (const envName of targetEnvNames) {
    const fullEnvPath = join(cwd, envName)
    assertNotSymlinkTarget(fullEnvPath, cwd)
    const baseText = existsSync(fullEnvPath) ? readFileSync(fullEnvPath, 'utf8') : ''
    writeFileSync(fullEnvPath, upsertEnvContent(baseText, envUpdates), { mode: 0o600 })
    chmodSync(fullEnvPath, 0o600)
    updatedEnvFiles.push(envName)
  }

  let testPingSentCount = 0
  if (options.testPing) {
    for (const [chName, chId] of channelNameToId.entries()) {
      const pingRes = await slackPost('chat.postMessage', {
        channel: chId,
        text: `[OK] ${appName} connected for #${chName}`
      })
      if (pingRes.ok) testPingSentCount += 1
    }
  }

  const localBridgesInstalled: string[] = []
  if (options.setupLocal) {
    const cfgDir = join(homeDir, '.config', `${repoSlug}-slack`)
    const cfgPath = join(cfgDir, 'config.json')
    const notifyPath = join(cfgDir, 'notify.mjs')
    const agyHookPath = join(cfgDir, 'agy-hook.mjs')
    const geminiHooksPath = join(homeDir, '.gemini', 'config', 'hooks.json')

    assertNotSymlinkTarget(cfgPath, homeDir)
    assertNotSymlinkTarget(notifyPath, homeDir)
    assertNotSymlinkTarget(agyHookPath, homeDir)
    assertNotSymlinkTarget(geminiHooksPath, homeDir)

    mkdirSync(cfgDir, { recursive: true, mode: 0o700 })
    writeFileSync(
      cfgPath,
      `${JSON.stringify(
        {
          botToken,
          ownerUserId,
          defaultChannelId,
          channels: channelMap
        },
        null,
        2
      )}\n`,
      { mode: 0o600 }
    )
    chmodSync(cfgPath, 0o600)
    writeFileSync(notifyPath, renderLocalNotifyScript(repoSlug), { mode: 0o755 })
    chmodSync(notifyPath, 0o755)
    writeFileSync(agyHookPath, renderLocalAgyHookScript(), { mode: 0o755 })
    chmodSync(agyHookPath, 0o755)
    localBridgesInstalled.push(cfgPath)

    mkdirSync(dirname(geminiHooksPath), { recursive: true })
    let hooksJson: Record<string, unknown> = {}
    if (existsSync(geminiHooksPath)) {
      try {
        hooksJson = JSON.parse(readFileSync(geminiHooksPath, 'utf8')) as Record<string, unknown>
      } catch {
        hooksJson = {}
      }
    }
    hooksJson[`eggy-slack-${repoSlug}`] = {
      enabled: true,
      Stop: [{ type: 'command', command: `node "${agyHookPath}"`, timeout: 5 }],
      PostToolUse: [
        {
          matcher: '*',
          hooks: [{ type: 'command', command: `node "${agyHookPath}"`, timeout: 5 }]
        }
      ]
    }
    writeFileSync(geminiHooksPath, `${JSON.stringify(hooksJson, null, 2)}\n`, 'utf8')
    localBridgesInstalled.push(geminiHooksPath)

    const ternRoot = join(homeDir, 'Library', 'Application Support', 'Tern')
    if (options.withTern || existsSync(ternRoot)) {
      const ternPluginDir = join(ternRoot, 'plugins', `${repoSlug}-slack`)
      const tomlPath = join(ternPluginDir, 'plugin.toml')
      const luauPath = join(ternPluginDir, 'host.luau')
      assertNotSymlinkTarget(tomlPath, homeDir)
      assertNotSymlinkTarget(luauPath, homeDir)
      mkdirSync(ternPluginDir, { recursive: true })
      const ternChLabel = effectivePrefix ? `#${effectivePrefix}-tern` : '#tern'
      writeFileSync(
        tomlPath,
        `schema = 1\nid = "${repoSlug}-slack"\nname = "${appName} Tern Bridge"\nversion = "0.1.0"\ndescription = "Forwards Tern command failures and long command completions to ${ternChLabel}."\nicon = "bell"\nhost = "host.luau"\n`,
        'utf8'
      )
      writeFileSync(
        luauPath,
        `local home = tern.getenv("HOME") or ""\nlocal notify_script = home .. "/.config/${repoSlug}-slack/notify.mjs"\nlocal function send(sev, title, summary)\n  if home == "" then return end\n  tern.process.run({"node", notify_script, "--channel", "tern", "--source", "tern-host", "--severity", sev, "--title", title, "--summary", summary}, { timeout_ms = 5000 }, function() end)\nend\ntern.on("command_finished", function(ev)\n  local status = tonumber(ev.status or 0) or 0\n  local took = tonumber(ev.took_ms or 0) or 0\n  local exe = ((tostring(ev.program or "")):match("([^/%s]+)$")) or "command"\n  if status ~= 0 then send("warning", "Tern command failed (exit " .. tostring(status) .. ")", "Executable: " .. exe .. " (" .. tostring(took) .. "ms)")\n  elseif took >= 15000 then send("success", "Tern long command finished (" .. tostring(math.floor(took / 1000)) .. "s)", "Executable: " .. exe .. " (exit 0)") end\nend)\n`,
        'utf8'
      )
      localBridgesInstalled.push(ternPluginDir)
    }
  }

  // Sync GitHub Actions Secrets via stdin (NEVER --body on argv)
  const syncedGithubSecrets: string[] = []
  if (!options.noSyncSecrets && repo) {
    const cleanSubEnv = buildSanitizedSubprocessEnv(env)
    for (const [secretName, secretVal] of [
      ['SLACK_BOT_TOKEN', botToken],
      ['SLACK_CHANNEL_MAP_JSON', cleanMapJson]
    ] as const) {
      try {
        exec('gh', ['secret', 'set', secretName, '--repo', repo], {
          cwd,
          env: cleanSubEnv,
          input: secretVal
        })
        syncedGithubSecrets.push(secretName)
      } catch (err) {
        warnings.push(
          `Could not sync GitHub Actions secret ${secretName}: ${err instanceof Error ? err.message : String(err)}`
        )
      }
    }
  }

  return {
    mode: 'provisioned',
    prefix: effectivePrefix,
    repoSlug,
    preset,
    conflictPolicy,
    appName,
    repository: repo,
    mainBranch,
    license,
    appDomain,
    workspaceName,
    ownerResolved: Boolean(ownerUserId),
    channelCount: channelNameToId.size,
    createdChannels,
    reusedChannels,
    renamedChannels,
    writtenFiles,
    mountedRouteFiles,
    updatedEnvFiles,
    localBridgesInstalled,
    syncedGithubSecrets,
    syncedVercelProjects,
    registeredWebhooks,
    vercelWebhookRegistered,
    testPingSentCount,
    browserOpened,
    openedBrowserUrl,
    warnings
  }
}
