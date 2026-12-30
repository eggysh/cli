/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { CliError } from '../auth.js'
import { deriveExpectedBranchFromCommitTitle } from './commit.js'
import { isSystemMainToDevSyncBranch } from '../sync-linear.js'
import {
  CREATE_AI_MODELS,
  CREATE_AI_THINKING_LEVELS,
  DESKTOP_ONLY_CLI_WARNING_TEXT
} from '../eggy-preset-token.js'
import { defaultExecRunner, type ExecRunner } from '../git.js'
import { assertPublicDnsResolution, isLoopbackHostname } from '../github.js'
import type { Prompter } from '../prompts.js'
import {
  normalizeEggyPlatformUrl,
  readStoredEggyCloudCredentials,
  type StoredEggyCloudCredentials
} from './login.js'

const NATIVE_FETCH = globalThis.fetch

export interface CloudCommandIoContext {
  stdout: (line: string) => void
  stderr: (line: string) => void
  env?: NodeJS.ProcessEnv
  cwd?: string
  homeDirectory?: string
  exec?: ExecRunner
  prompter?: Prompter
  isInteractiveTty?: boolean
  fetchImpl?: typeof fetch
}

function stripCtrl(raw: unknown): string {
  return String(raw ?? '').replace(/[\x00-\x1f\x7f]/g, '')
}

function parseTimeoutOption(raw?: string): number {
  if (!raw) return 12_000
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 250 || n > 120_000) {
    throw new CliError(`Invalid --timeout-ms '${raw}'. Expected 250..120000.`)
  }
  return Math.floor(n)
}

export function requireCloudSession(
  ctx: CloudCommandIoContext,
  explicitUrl?: string
): { creds: StoredEggyCloudCredentials; platformUrl: string } {
  const env = ctx.env ?? process.env
  const stored = readStoredEggyCloudCredentials(env, ctx.homeDirectory)
  if (!stored) {
    throw new CliError(
      'Not signed in to Eggy SaaS Cloud. Run `eggy login` first to authorize this workstation.'
    )
  }
  const normalizedStoredUrl = normalizeEggyPlatformUrl(stored.platformUrl)
  if (explicitUrl && explicitUrl.trim()) {
    const normalizedExplicitUrl = normalizeEggyPlatformUrl(explicitUrl)
    if (normalizedExplicitUrl !== normalizedStoredUrl) {
      throw new CliError(
        `Active session belongs to '${normalizedStoredUrl}'. Run 'eggy login --url ${normalizedExplicitUrl}' first.`
      )
    }
    return { creds: stored, platformUrl: normalizedExplicitUrl }
  }
  return { creds: stored, platformUrl: normalizedStoredUrl }
}

async function requestEggyCloudJson<T = Record<string, unknown>>(params: {
  ctx: CloudCommandIoContext
  path: string
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: Record<string, unknown>
  platformUrlOverride?: string
  timeoutMs?: number
}): Promise<T> {
  const { creds, platformUrl } = requireCloudSession(
    params.ctx,
    params.platformUrlOverride
  )
  const fetchFn = params.ctx.fetchImpl ?? globalThis.fetch
  const parsedPlatform = new URL(platformUrl)
  if (!isLoopbackHostname(parsedPlatform.hostname) && fetchFn === NATIVE_FETCH) {
    await assertPublicDnsResolution(parsedPlatform.hostname, 'Eggy SaaS Cloud')
  }
  const url = `${platformUrl}${params.path.startsWith('/') ? params.path : `/${params.path}`}`
  const method = params.method ?? 'GET'
  let res: Response
  try {
    res = await fetchFn(url, {
      method,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${creds.accessToken}`,
        'User-Agent': 'eggy-cli/0.1',
        ...(params.body ? { 'Content-Type': 'application/json' } : {})
      },
      ...(params.body ? { body: JSON.stringify(params.body) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(params.timeoutMs ?? 12_000)
    })
  } catch (err) {
    throw new CliError(
      `Unable to reach Eggy SaaS Cloud at '${platformUrl}' (${err instanceof Error ? err.message : String(err)}).`
    )
  }

  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  if (text.trim()) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>
    } catch {
      parsed = { raw: text.slice(0, 500) }
    }
  }
  if (!res.ok) {
    const errMsg =
      typeof parsed.error === 'string'
        ? stripCtrl(parsed.error)
        : typeof parsed.message === 'string'
          ? stripCtrl(parsed.message)
          : `HTTP ${res.status}`
    throw new CliError(`Eggy Cloud request '${method} ${params.path}' failed: ${errMsg}`)
  }
  return parsed as unknown as T
}

export const SPACES_HELP = `Usage:
  eggy spaces [options]

Description:
  Inspect your GitHub-style 2-level Repository Owner (Personal / Team) -> Repository
  workspace hierarchy and active repository context synchronized with Eggy Studio (/spaces).

Options:
  --url <origin>         Eggy SaaS API origin override
  --timeout-ms <ms>      HTTP timeout in milliseconds (default: 12000)
  --json                 Output structured JSON hierarchy
  -h, --help             Show this help message
`

export const ORG_HELP = `Usage:
  eggy org [status] [options]

Description:
  Inspect Self-Hosted Eggy Instance Organization metadata. Top-level Organizations do not
  exist on Eggy Cloud and are only resolved automatically when self-hosting Eggy at
  eggy.<companyname>.com -> companyname. To manage Personal & Organization/Team repository
  owners, use 'eggy team' and 'eggy repo'.

Options:
  --url <origin>         Eggy API origin override
  --timeout-ms <ms>      HTTP timeout in milliseconds
  --json                 Output structured JSON response
  -h, --help             Show this help message
`

export const TEAM_HELP = `Usage:
  eggy team <list|create|rename|invite|join|members|add-member|remove-member|delete|sync-github> [options]

Description:
  Manage Eggy Repository Owners (Personal & Team / GitHub Organization owners), single-use
  team invites, collaborators, and GitHub Organization synchronization.

Options:
  --team <id>            Target team / owner ID
  --name <text>          Team display name (for create/rename)
  --slug <slug>          Optional owner slug (for create)
  --desc <text>          Optional team description
  --repo <repo-name>     Optional starter repository name (for create)
  --role <role>          Team role: owner, admin, maintainer, or member (default: member)
  --code <invite-code>   Single-use team invite code (for join)
  --user <id-or-handle>  Target user ID, @username, or email (for add-member/remove-member)
  --url <origin>         Eggy SaaS API origin override
  --timeout-ms <ms>      HTTP timeout in milliseconds
  --json                 Output structured JSON response
  -h, --help             Show this help message
`

export const REPO_HELP = `Usage:
  eggy repo <list|active|select|add|move|remove> [repo-id-or-slug] [options]

Description:
  Manage Repositories (<owner>/<repo>) across Personal & Team Repository Owners and switch
  your active Eggy Studio repository context.

Options:
  --team <id>            Repository owner / team ID (for add or move target)
  --repo <id-or-slug>    Target repository ID or owner/name
  --owner <login>        GitHub owner login override (for add)
  --name <repo-name>     Repository name (for add)
  --project-type <type>  Project type preset (default: fullstack)
  --private              Mark added repository metadata as private
  --offline              Inspect local .github/eggy.json without calling Eggy Cloud
  --url <origin>         Eggy SaaS API origin override
  --timeout-ms <ms>      HTTP timeout in milliseconds
  --json                 Output structured JSON response
  -h, --help             Show this help message
`

export const GRAPH_HELP = `Usage:
  eggy graph [options]

Description:
  Render the governed multi-lane Git Branch Graph (main, dev, release/v*, hotfix, & <type>/* work branches)
  in the terminal from local Git or Eggy Cloud (/git-graph).

Options:
  --repo <id-or-slug>    Repository ID or owner/repo for cloud Git Graph query
  --limit <n>            Max commit rows to render (default: 20)
  --cloud                Fetch branch graph from Eggy Cloud (/platform/git-graph) instead of local Git
  --gui, --visual        Request interactive SVG swimlane GUI (emits desktop app availability notice)
  --url <origin>         Eggy SaaS API origin override
  --timeout-ms <ms>      HTTP timeout in milliseconds
  --json                 Output structured JSON graph
  -h, --help             Show this help message
`

export const INTEGRATIONS_HELP = `Usage:
  eggy integrations <list|status|connect|disconnect|sync-vercel> [provider-id] [options]

Description:
  Inspect and manage your 12-category 3rd-Party Integrations Hub (/integrations) and encrypted
  1-click Vercel environment synchronization. Secrets are read strictly from environment variables
  (e.g. EGGY_INTEGRATION_SECRET or provider env vars) — never pass raw API keys on CLI argv!

Options:
  --provider <id>        Integration provider ID (e.g. vercel, supabase, resend, sentry, upstash-redis)
  --env-var <NAME>       Environment variable name holding the secret token to connect
  --project <id-or-name> Target Vercel project ID/name (for sync-vercel)
  --url <origin>         Eggy SaaS API origin override
  --timeout-ms <ms>      HTTP timeout in milliseconds
  --json                 Output structured JSON response
  -h, --help             Show this help message
`

export const CONFIG_HELP = `Usage:
  eggy config <show|validate|simulate|export|sync> [options]

Description:
  Inspect, validate, simulate, and synchronize repository governance (.github/eggy.json &
  .github/eggy-token-policy.json) and run the PR / OIDC Policy Simulator (/config).

Options:
  --head <branch>        Source head branch for 'simulate' (e.g. feat/user-auth or release/v0.2.0)
  --base <branch>        Target base branch for 'simulate' (e.g. dev, main, or hotfix)
  --title <pr-title>     Pull Request title for 'simulate' (e.g. "feat: user auth")
  --repo <id>            Cloud repository ID for 'sync'
  --push                 Push local .github/eggy.json to Eggy Cloud during 'sync'
  --gui, --chart         Request interactive Radar Posture Chart GUI (emits desktop app notice)
  --url <origin>         Eggy SaaS API origin override
  --timeout-ms <ms>      HTTP timeout in milliseconds
  --json                 Output structured JSON response
  -h, --help             Show this help message
`

export const MONITORING_HELP = `Usage:
  eggy monitoring <status|test> [options]

Description:
  Inspect Sentry + OpenTelemetry + /api/health observability readiness or trigger a live
  synthetic telemetry probe (/monitoring).

Options:
  --url <origin>         Eggy SaaS API origin override
  --timeout-ms <ms>      HTTP timeout in milliseconds
  --json                 Output structured JSON response
  -h, --help             Show this help message
`

export const AUDIT_HELP = `Usage:
  eggy audit [list] [options]

Description:
  Inspect signed GitHub App webhook deliveries and ephemeral OIDC token-minting security
  audit logs (/audit).

Options:
  --limit <n>            Maximum audit entries to display (default: 20)
  --kind <all|webhooks|tokens> Filter audit stream (default: all)
  --url <origin>         Eggy SaaS API origin override
  --timeout-ms <ms>      HTTP timeout in milliseconds
  --json                 Output structured JSON audit snapshot
  -h, --help             Show this help message
`

export const NOTIFICATIONS_HELP = `Usage:
  eggy notifications <list|read|test|preferences|browser-push|tray> [options]

Description:
  Inspect real-time notifications, mark alerts read, dispatch a test notification, or update
  delivery channel preferences.

Options:
  --unread               Show unread notifications only
  --category <cat>       Filter by category: all, security, gitops, release, billing, system
  --id <notif-id>        Notification ID to mark read (omit with --all to mark all read)
  --all                  Mark all notifications as read
  --in-app <on|off>      Toggle in-app notification center preference
  --email <on|off>       Toggle transactional email alert preference
  --desktop-toast <on|off> Toggle desktop OS toast preference
  --url <origin>         Eggy SaaS API origin override
  --timeout-ms <ms>      HTTP timeout in milliseconds
  --json                 Output structured JSON response
  -h, --help             Show this help message
`

export const CHAT_HELP = `Usage:
  eggy chat [prompt] [options]

Description:
  Inspect Eggy AI Assistant model catalog & readiness (interactive streaming AI Chat &
  autonomous coding agent execution runs inside Eggy Desktop App).

Options:
  --model <id>           Model ID (${CREATE_AI_MODELS.join(', ')})
  --thinking <level>     Thinking level (${CREATE_AI_THINKING_LEVELS.join(', ')})
  --json                 Output structured JSON metadata
  -h, --help             Show this help message
`

export const PROFILE_HELP = `Usage:
  eggy profile <show|update|avatar|oauth|passkey|mfa|phone|telegram|password|delete-account> [sub-action] [options]

Description:
  Manage your Eggy account profile, 14 Social OAuth connections, WebAuthn Passkeys,
  RFC 6238 Authenticator App 2FA, Multi-Channel Phone OTP (SMS + WhatsApp + Telegram + @eggyshbot),
  password rotation, and account deletion (/profile).

Subcommands:
  show                           Show authenticated profile, linked OAuth providers, MFA, & phone channels
  update [--name] [--username]   Update display name, @username, bio, company, or location
  avatar                         Interactive Canvas avatar cropper (desktop app GUI notice)
  oauth <list|unlink>            List or unlink a connected Social Identity Provider (--provider <id>)
  passkey <list|add|rename|delete> Manage WebAuthn Passkeys ('add' requires biometric GUI on Eggy desktop app)
  mfa <status|setup|enable|disable|recovery> Manage 2FA Authenticator App & recovery codes
  phone <status|send-code|verify|preferences|remove-channel|remove> Manage SMS/WhatsApp/Telegram phone security
  telegram <connect|verify|disconnect> Pair or disconnect official @eggyshbot instant alerts
  password                       Change password safely (reads EGGY_CURRENT_PASSWORD & EGGY_NEW_PASSWORD from env)
  delete-account --confirm "..." Permanently delete account with explicit confirmation phrase

Options:
  --name <text>          Display name or Passkey label
  --username <handle>    New @username
  --bio <text>           Profile bio
  --company <text>       Profile company
  --location <text>      Profile location
  --provider <id>        Social OAuth provider ID
  --id <credential-id>   Passkey credential ID
  --phone <e164>         E.164 phone number (e.g. +6281234567890)
  --channel <ch>         Phone channel: auto, whatsapp, sms, telegram
  --code <digits>        6-digit verification or TOTP code
  --security-alerts <on|off> Toggle High-Priority Security Alerts (default: off)
  --backup-mfa <on|off>  Toggle Backup 2FA Sign-In Codes (default: off)
  --release-alerts <on|off> Toggle Release & Incident Notifications (default: off)
  --confirm <phrase>     Account deletion confirmation phrase
  --url <origin>         Eggy SaaS API origin override
  --timeout-ms <ms>      HTTP timeout in milliseconds
  --json                 Output structured JSON response
  -h, --help             Show this help message
`

export const BILLING_HELP = `Usage:
  eggy billing <status|plans|upgrade|cancel> [options]

Description:
  Inspect your active Eggy SaaS subscription tier, repository seat entitlements, generate
  a secure checkout session URL, or cancel your subscription (/billing).

Options:
  --plan <free|pro|enterprise> Target plan for 'upgrade' (default: pro)
  --immediate            Cancel immediately instead of at current billing period end
  --url <origin>         Eggy SaaS API origin override
  --timeout-ms <ms>      HTTP timeout in milliseconds
  --json                 Output structured JSON response
  -h, --help             Show this help message
`

export const DEVICE_HELP = `Usage:
  eggy device <list|revoke> [device-id] [options]

Description:
  Inspect active Eggy CLI & Eggy Desktop device sessions authorized on your account or
  revoke a workstation token (/device).

Options:
  --id <device-id>       Device session ID to revoke
  --url <origin>         Eggy SaaS API origin override
  --timeout-ms <ms>      HTTP timeout in milliseconds
  --json                 Output structured JSON response
  -h, --help             Show this help message
`

interface HierarchySnapshotShape {
  selfHostedOrganization?: {
    slug: string
    name: string
    domain?: string | null
    source?: string
  } | null
  activeTeamId?: string | null
  activeRepositoryId?: string | null
  activeContext?: {
    teamId: string
    teamSlug: string
    teamName: string
    ownerType?: 'personal' | 'organization'
    isPersonalOwner?: boolean
    repositoryId: string
    repositoryFullName: string
  } | null
  teams?: Array<{
    id: string
    slug: string
    name: string
    ownerType?: 'personal' | 'organization'
    isPersonal?: boolean
    myRole?: string
    canEditName?: boolean
    repositories?: Array<{
      id: string
      ownerLogin: string
      name: string
      fullName: string
      visibility?: string
      projectType?: string
    }>
  }>
  repositories?: Array<{
    id: string
    teamId: string
    teamSlug?: string
    teamName?: string
    ownerType?: 'personal' | 'organization'
    isPersonalOwner?: boolean
    ownerLogin: string
    name: string
    fullName: string
    visibility?: string
    projectType?: string
  }>
}

function resolveActiveIdsFromHierarchy(hierarchy: HierarchySnapshotShape): {
  activeTeamId: string | null
  activeRepositoryId: string | null
} {
  return {
    activeTeamId:
      hierarchy.activeContext?.teamId ?? hierarchy.activeTeamId ?? null,
    activeRepositoryId:
      hierarchy.activeContext?.repositoryId ??
      hierarchy.activeRepositoryId ??
      null
  }
}

function emitDesktopAppWarning(
  ctx: CloudCommandIoContext,
  featureDescription: string
): string {
  const msg = `${featureDescription} — ${DESKTOP_ONLY_CLI_WARNING_TEXT}`
  ctx.stderr(`Warning: ${msg}`)
  return msg
}

export async function runCloudParityCommand(
  canonicalCommand: string,
  restArgs: string[],
  ctx: CloudCommandIoContext
): Promise<number> {
  const { stdout, stderr } = ctx
  const env = ctx.env ?? process.env
  const cwd = ctx.cwd ?? process.cwd()

  if (canonicalCommand === 'spaces') {
    if (restArgs.includes('-h') || restArgs.includes('--help')) {
      stdout(SPACES_HELP.trimEnd())
      return 0
    }
    const parsed = parseArgs({
      args: restArgs,
      allowPositionals: false,
      strict: true,
      options: {
        url: { type: 'string' },
        'timeout-ms': { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    const data = await requestEggyCloudJson<{ hierarchy?: HierarchySnapshotShape } & HierarchySnapshotShape>({
      ctx,
      path: '/platform/hierarchy',
      platformUrlOverride: parsed.values.url as string | undefined,
      timeoutMs: parseTimeoutOption(parsed.values['timeout-ms'] as string | undefined)
    })
    const hierarchy: HierarchySnapshotShape = data.hierarchy ?? data
    if (parsed.values.json) {
      stdout(JSON.stringify(hierarchy, null, 2))
      return 0
    }
    const { activeTeamId, activeRepositoryId } =
      resolveActiveIdsFromHierarchy(hierarchy)
    if (hierarchy.selfHostedOrganization) {
      const sh = hierarchy.selfHostedOrganization
      stdout(
        `Self-Hosted Organization: ${stripCtrl(sh.name)} (@${stripCtrl(sh.slug)})${sh.domain ? ` [${stripCtrl(sh.domain)}]` : ''}`
      )
    }
    const owners = hierarchy.teams ?? []
    const flatRepos = hierarchy.repositories ?? []
    stdout(`Eggy Repository Owners (${owners.length} owner(s)):`)
    for (const owner of owners) {
      const activeOwnerMark = owner.id === activeTeamId ? ' [ACTIVE OWNER]' : ''
      const ownerKind = owner.isPersonal || owner.ownerType === 'personal' ? 'personal' : 'team'
      stdout(
        `  Owner: ${stripCtrl(owner.name)} (@${stripCtrl(owner.slug)}, type=${ownerKind}, id=${stripCtrl(owner.id)})${activeOwnerMark}`
      )
      const ownerRepos =
        owner.repositories ?? flatRepos.filter((r) => r.teamId === owner.id)
      for (const repo of ownerRepos) {
        const activeRepoMark = repo.id === activeRepositoryId ? ' *ACTIVE*' : ''
        stdout(
          `    Repo: ${stripCtrl(repo.fullName)} (id=${stripCtrl(repo.id)}, ${stripCtrl(repo.projectType ?? 'fullstack')})${activeRepoMark}`
        )
      }
    }
    return 0
  }

  if (canonicalCommand === 'org') {
    if (restArgs.includes('-h') || restArgs.includes('--help')) {
      stdout(ORG_HELP.trimEnd())
      return 0
    }
    const firstPositional = restArgs.find((a) => !a.startsWith('-'))?.trim().toLowerCase()
    if (firstPositional && firstPositional !== 'status' && firstPositional !== 'list') {
      throw new CliError(
        "Top-level Organizations do not exist on Eggy Cloud and are only resolved automatically on Self-Hosted Eggy instances (eggy.<companyname>.com -> companyname). Use `eggy team` to manage Team / Organization repository owners and `eggy repo` to manage repositories."
      )
    }
    const parsed = parseArgs({
      args: restArgs,
      allowPositionals: true,
      strict: true,
      options: {
        url: { type: 'string' },
        'timeout-ms': { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    const data = await requestEggyCloudJson<{ hierarchy?: HierarchySnapshotShape } & HierarchySnapshotShape>({
      ctx,
      path: '/platform/hierarchy',
      platformUrlOverride: parsed.values.url as string | undefined,
      timeoutMs: parseTimeoutOption(parsed.values['timeout-ms'] as string | undefined)
    })
    const hierarchy = data.hierarchy ?? data
    if (parsed.values.json) {
      stdout(
        JSON.stringify(
          { selfHostedOrganization: hierarchy.selfHostedOrganization ?? null },
          null,
          2
        )
      )
      return 0
    }
    if (hierarchy.selfHostedOrganization) {
      const sh = hierarchy.selfHostedOrganization
      stdout(
        `Self-Hosted Organization: ${stripCtrl(sh.name)} (@${stripCtrl(sh.slug)})${sh.domain ? ` [${stripCtrl(sh.domain)}]` : ''}`
      )
    } else {
      stdout(
        "Top-level Organizations are not enabled on Eggy Cloud (only resolved automatically on Self-Hosted Eggy at eggy.<companyname>.com). Use 'eggy team' to manage Personal & Team repository owners."
      )
    }
    return 0
  }

  if (canonicalCommand === 'team') {
    if (restArgs.includes('-h') || restArgs.includes('--help')) {
      stdout(TEAM_HELP.trimEnd())
      return 0
    }
    const parsed = parseArgs({
      args: restArgs,
      allowPositionals: true,
      strict: true,
      options: {
        team: { type: 'string' },
        name: { type: 'string' },
        slug: { type: 'string' },
        desc: { type: 'string' },
        repo: { type: 'string' },
        role: { type: 'string' },
        code: { type: 'string' },
        user: { type: 'string' },
        url: { type: 'string' },
        'timeout-ms': { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    const action = (parsed.positionals[0] ?? 'list').trim().toLowerCase()
    const timeoutMs = parseTimeoutOption(parsed.values['timeout-ms'] as string | undefined)
    const urlOverride = parsed.values.url as string | undefined

    if (action === 'sync-github') {
      const res = await requestEggyCloudJson<{ hierarchy?: HierarchySnapshotShape }>({
        ctx,
        path: '/platform/hierarchy',
        method: 'POST',
        body: { action: 'sync_github' },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout('✅ Synced repository owners, repositories, and permissions from GitHub.')
      return 0
    }
    if (action === 'list') {
      const data = await requestEggyCloudJson<{ hierarchy?: HierarchySnapshotShape } & HierarchySnapshotShape>({
        ctx,
        path: '/platform/hierarchy',
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      const hierarchy = data.hierarchy ?? data
      const teams = hierarchy.teams ?? []
      if (parsed.values.json) {
        stdout(JSON.stringify({ teams }, null, 2))
        return 0
      }
      for (const t of teams) {
        const ownerKind = t.isPersonal || t.ownerType === 'personal' ? 'personal' : 'team'
        stdout(
          `• ${stripCtrl(t.name)} (@${stripCtrl(t.slug)}) [id=${stripCtrl(t.id)}, type=${ownerKind}, role=${stripCtrl(t.myRole ?? 'owner')}, canEditName=${t.canEditName !== false}]`
        )
      }
      return 0
    }
    if (action === 'members') {
      let teamId = ((parsed.values.team as string | undefined) ?? parsed.positionals[1] ?? '').trim()
      if (!teamId) {
        const data = await requestEggyCloudJson<{ hierarchy?: HierarchySnapshotShape } & HierarchySnapshotShape>({
          ctx, path: '/platform/hierarchy', platformUrlOverride: urlOverride, timeoutMs
        })
        const hierarchy = data.hierarchy ?? data
        teamId = resolveActiveIdsFromHierarchy(hierarchy).activeTeamId ?? hierarchy.teams?.[0]?.id ?? ''
      }
      if (!teamId) throw new CliError('Usage: `eggy team members --team <team-id>`')
      const res = await requestEggyCloudJson<{
        members?: Array<{ userId?: string; username?: string; email?: string; role?: string }>
      }>({ ctx, path: `/platform/teams/members?teamId=${encodeURIComponent(teamId)}`, platformUrlOverride: urlOverride, timeoutMs })
      const members = res.members ?? []
      if (parsed.values.json) stdout(JSON.stringify({ teamId, members }, null, 2))
      else {
        stdout(`Team Members for '${stripCtrl(teamId)}' (${members.length}):`)
        for (const m of members) {
          stdout(`  • @${stripCtrl(m.username ?? m.userId ?? 'member')} [role=${stripCtrl(m.role ?? 'member')}${m.email ? `, ${stripCtrl(m.email)}` : ''}]`)
        }
      }
      return 0
    }
    if (action === 'create') {
      const name = (parsed.values.name as string | undefined) ?? parsed.positionals[1] ?? ''
      if (!name.trim()) {
        throw new CliError('Usage: `eggy team create --name "<team-name>" [--slug <slug>]`')
      }
      const res = await requestEggyCloudJson({
        ctx,
        path: '/platform/teams',
        method: 'POST',
        body: {
          name: name.trim(),
          ...(parsed.values.slug ? { slug: String(parsed.values.slug) } : {}),
          ...(parsed.values.desc ? { description: String(parsed.values.desc) } : {}),
          ...(parsed.values.repo ? { initialRepoName: String(parsed.values.repo) } : {})
        },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout(`✅ Created team '${stripCtrl(name.trim())}'.`)
      return 0
    }
    if (action === 'rename') {
      const teamId = (parsed.values.team as string | undefined) ?? parsed.positionals[1] ?? ''
      const name = (parsed.values.name as string | undefined) ?? parsed.positionals[2] ?? ''
      if (!teamId || !name) {
        throw new CliError('Usage: `eggy team rename --team <team-id> --name "<new-name>"`')
      }
      const res = await requestEggyCloudJson({
        ctx,
        path: '/platform/teams',
        method: 'PATCH',
        body: {
          teamId,
          name,
          ...(parsed.values.desc !== undefined ? { description: String(parsed.values.desc) } : {})
        },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout(`✅ Renamed team '${stripCtrl(teamId)}' -> '${stripCtrl(name)}'.`)
      return 0
    }
    if (action === 'invite') {
      const teamId = (parsed.values.team as string | undefined) ?? parsed.positionals[1] ?? ''
      if (!teamId) throw new CliError('Missing `--team <team-id>` for `eggy team invite`.')
      const res = await requestEggyCloudJson<{ invite?: { inviteCode?: string; code?: string; expiresAt?: string } }>({
        ctx,
        path: '/platform/teams/join',
        method: 'POST',
        body: {
          action: 'create_invite',
          teamId,
          role: (parsed.values.role as string | undefined) ?? 'member'
        },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout(`✅ Invite code created: ${stripCtrl(res.invite?.inviteCode ?? res.invite?.code ?? 'ready')}`)
      return 0
    }
    if (action === 'join') {
      const inviteCode = (parsed.values.code as string | undefined) ?? parsed.positionals[1] ?? ''
      if (!inviteCode) throw new CliError('Missing invite code. Pass `--code <invite-code>`.')
      const res = await requestEggyCloudJson({
        ctx,
        path: '/platform/teams/join',
        method: 'POST',
        body: { inviteCode },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout('✅ Joined team.')
      return 0
    }
    if (action === 'add-member') {
      const teamId = (parsed.values.team as string | undefined) ?? ''
      const identifier = (parsed.values.user as string | undefined) ?? parsed.positionals[1] ?? ''
      if (!teamId || !identifier) {
        throw new CliError('Usage: `eggy team add-member --team <team-id> --user <username-or-email> [--role member]`')
      }
      const res = await requestEggyCloudJson({
        ctx,
        path: '/platform/teams/members',
        method: 'POST',
        body: {
          teamId,
          identifier,
          role: (parsed.values.role as string | undefined) ?? 'member'
        },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout(`✅ Added '${stripCtrl(identifier)}' to team '${stripCtrl(teamId)}'.`)
      return 0
    }
    if (action === 'remove-member') {
      const teamId = (parsed.values.team as string | undefined) ?? ''
      const userId = (parsed.values.user as string | undefined) ?? parsed.positionals[1] ?? ''
      if (!teamId || !userId) {
        throw new CliError('Usage: `eggy team remove-member --team <team-id> --user <user-id>`')
      }
      const res = await requestEggyCloudJson({
        ctx,
        path: '/platform/teams/members',
        method: 'DELETE',
        body: { teamId, userId },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout(`✅ Removed member '${stripCtrl(userId)}' from team '${stripCtrl(teamId)}'.`)
      return 0
    }
    if (action === 'delete') {
      const teamId = (parsed.values.team as string | undefined) ?? parsed.positionals[1] ?? ''
      if (!teamId) throw new CliError('Missing `--team <team-id>` for `eggy team delete`.')
      const res = await requestEggyCloudJson({
        ctx,
        path: '/platform/teams',
        method: 'DELETE',
        body: { teamId },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout(`✅ Deleted team '${stripCtrl(teamId)}'.`)
      return 0
    }
    throw new CliError(
      `Unknown 'eggy team' action '${stripCtrl(action)}'. Supported: list, create, rename, invite, join, members, add-member, remove-member, delete, sync-github.`
    )
  }

  if (canonicalCommand === 'repo') {
    if (restArgs.includes('-h') || restArgs.includes('--help')) {
      stdout(REPO_HELP.trimEnd())
      return 0
    }
    const parsed = parseArgs({
      args: restArgs,
      allowPositionals: true,
      strict: true,
      options: {
        team: { type: 'string' },
        repo: { type: 'string' },
        owner: { type: 'string' },
        name: { type: 'string' },
        'project-type': { type: 'string' },
        private: { type: 'boolean' },
        offline: { type: 'boolean' },
        url: { type: 'string' },
        'timeout-ms': { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    const action = (parsed.positionals[0] ?? 'list').trim().toLowerCase()
    const timeoutMs = parseTimeoutOption(parsed.values['timeout-ms'] as string | undefined)
    const urlOverride = parsed.values.url as string | undefined

    if (action === 'active' && parsed.values.offline) {
      const localCfgPath = join(cwd, '.github', 'eggy.json')
      if (!existsSync(localCfgPath) || lstatSync(localCfgPath).isSymbolicLink()) {
        throw new CliError('No local .github/eggy.json found in current directory.')
      }
      const cfg = JSON.parse(readFileSync(localCfgPath, 'utf8')) as Record<string, unknown>
      if (parsed.values.json) stdout(JSON.stringify({ source: 'local', config: cfg }, null, 2))
      else stdout(`Active local repository config: projectType=${stripCtrl(cfg.projectType ?? 'general')}, dev=${stripCtrl(cfg.devBranch ?? 'dev')} -> main=${stripCtrl(cfg.mainBranch ?? 'main')}`)
      return 0
    }

    if (action === 'list' || action === 'active') {
      const data = await requestEggyCloudJson<{ hierarchy?: HierarchySnapshotShape } & HierarchySnapshotShape>({
        ctx,
        path: '/platform/hierarchy',
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      const hierarchy = data.hierarchy ?? data
      const { activeRepositoryId } = resolveActiveIdsFromHierarchy(hierarchy)
      const teamMap = new Map(
        (hierarchy.teams ?? []).map((t) => [t.id, t])
      )
      const rawRepos =
        hierarchy.repositories ??
        (hierarchy.teams ?? []).flatMap((t) =>
          (t.repositories ?? []).map((r) => ({
            ...r,
            teamId: t.id,
            teamSlug: t.slug,
            teamName: t.name,
            ownerType: t.ownerType,
            isPersonalOwner: t.isPersonal
          }))
        )
      const allRepos = rawRepos.map((r) => {
        const parent = teamMap.get(r.teamId)
        return {
          ...r,
          teamName: r.teamName ?? parent?.name ?? r.ownerLogin,
          teamSlug: r.teamSlug ?? parent?.slug ?? r.ownerLogin,
          ownerKind:
            r.isPersonalOwner || r.ownerType === 'personal' || parent?.isPersonal
              ? 'personal'
              : 'team',
          active: r.id === activeRepositoryId
        }
      })
      const target = action === 'active' ? allRepos.filter((r) => r.active) : allRepos
      if (parsed.values.json) {
        stdout(JSON.stringify({ activeRepositoryId, repositories: target }, null, 2))
        return 0
      }
      for (const r of target) {
        stdout(
          `${r.active ? '* ' : '  '}${stripCtrl(r.fullName)} [id=${stripCtrl(r.id)}, owner=@${stripCtrl(r.teamSlug)} (${r.ownerKind})]`
        )
      }
      return 0
    }
    if (action === 'select' || action === 'use') {
      const repositoryId =
        (parsed.values.repo as string | undefined) ?? parsed.positionals[1] ?? ''
      if (!repositoryId) throw new CliError('Usage: `eggy repo select <repository-id>`')
      const res = await requestEggyCloudJson({
        ctx,
        path: '/platform/context',
        method: 'POST',
        body: { repositoryId },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout(`✅ Active repository switched to '${stripCtrl(repositoryId)}'.`)
      return 0
    }
    if (action === 'add') {
      const teamId = (parsed.values.team as string | undefined) ?? ''
      const rawSlug = (parsed.values.name as string | undefined) ?? parsed.positionals[1] ?? ''
      if (!teamId || !rawSlug) {
        throw new CliError('Usage: `eggy repo add --team <team-id> --name <repo-or-owner/repo>`')
      }
      const slugParts = rawSlug.includes('/') ? rawSlug.split('/') : [parsed.values.owner, rawSlug]
      const ownerLogin = slugParts[0] ? String(slugParts[0]) : undefined
      const repoName = String(slugParts[1] ?? rawSlug)
      const res = await requestEggyCloudJson({
        ctx,
        path: '/platform/repositories',
        method: 'POST',
        body: {
          teamId,
          name: repoName,
          ...(ownerLogin ? { ownerLogin } : {}),
          visibility: parsed.values.private ? 'private' : 'public',
          projectType: (parsed.values['project-type'] as string | undefined) ?? 'fullstack'
        },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout(`✅ Added repository '${stripCtrl(repoName)}' under team '${stripCtrl(teamId)}'.`)
      return 0
    }
    if (action === 'move') {
      const repositoryId =
        (parsed.values.repo as string | undefined) ?? parsed.positionals[1] ?? ''
      const targetTeamId = (parsed.values.team as string | undefined) ?? ''
      if (!repositoryId || !targetTeamId) {
        throw new CliError('Usage: `eggy repo move --repo <repo-id> --team <target-team-id>`')
      }
      const res = await requestEggyCloudJson({
        ctx,
        path: '/platform/repositories',
        method: 'POST',
        body: { action: 'transfer_team', repositoryId, targetTeamId },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout(`✅ Moved repository '${stripCtrl(repositoryId)}' to team '${stripCtrl(targetTeamId)}'.`)
      return 0
    }
    if (action === 'remove' || action === 'delete') {
      const repositoryId =
        (parsed.values.repo as string | undefined) ?? parsed.positionals[1] ?? ''
      if (!repositoryId) throw new CliError('Usage: `eggy repo remove <repository-id>`')
      const res = await requestEggyCloudJson({
        ctx,
        path: '/platform/repositories',
        method: 'DELETE',
        body: { repositoryId },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout(`✅ Removed repository '${stripCtrl(repositoryId)}'.`)
      return 0
    }
    throw new CliError(
      `Unknown 'eggy repo' action '${stripCtrl(action)}'. Supported: list, active, select, add, move, remove.`
    )
  }

  if (canonicalCommand === 'graph') {
    if (restArgs.includes('-h') || restArgs.includes('--help')) {
      stdout(GRAPH_HELP.trimEnd())
      return 0
    }
    const parsed = parseArgs({
      args: restArgs,
      allowPositionals: false,
      strict: true,
      options: {
        repo: { type: 'string' },
        limit: { type: 'string' },
        cloud: { type: 'boolean' },
        gui: { type: 'boolean' },
        visual: { type: 'boolean' },
        url: { type: 'string' },
        'timeout-ms': { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    const warnings: string[] = []
    if (parsed.values.gui || parsed.values.visual) {
      warnings.push(
        emitDesktopAppWarning(
          ctx,
          'Interactive visual SVG swimlane Git Branch Graph GUI'
        )
      )
    }
    const limitNum = Math.min(100, Math.max(1, Number(parsed.values.limit ?? '20') || 20))

    if (parsed.values.cloud) {
      const qs = parsed.values.repo
        ? `?repositoryId=${encodeURIComponent(String(parsed.values.repo))}`
        : ''
      const cloudGraph = await requestEggyCloudJson<{
        repositoryFullName?: string
        commits?: Array<{ sha?: string; lane?: string; branchLabel?: string; title?: string; verified?: boolean }>
      }>({
        ctx,
        path: `/platform/git-graph${qs}`,
        platformUrlOverride: parsed.values.url as string | undefined,
        timeoutMs: parseTimeoutOption(parsed.values['timeout-ms'] as string | undefined)
      })
      if (parsed.values.json) {
        stdout(JSON.stringify({ ...cloudGraph, warnings }, null, 2))
        return 0
      }
      stdout(`Git Branch Graph — ${stripCtrl(cloudGraph.repositoryFullName ?? 'cloud')}`)
      for (const c of (cloudGraph.commits ?? []).slice(0, limitNum)) {
        stdout(
          `  * ${stripCtrl((c.sha ?? '').slice(0, 7))} [${stripCtrl(c.branchLabel ?? c.lane ?? 'dev')}] ${c.verified ? '(Verified) ' : ''}${stripCtrl(c.title ?? '')}`
        )
      }
      return 0
    }

    const exec = ctx.exec ?? defaultExecRunner
    let lines: string[] = []
    try {
      const cleanGitEnv: NodeJS.ProcessEnv = { ...env, GIT_TERMINAL_PROMPT: '0' }
      delete cleanGitEnv.GH_TOKEN
      delete cleanGitEnv.GITHUB_TOKEN
      const out = exec(
        'git',
        ['log', '--graph', '--oneline', '--decorate', `-n`, String(limitNum), '--all'],
        { cwd, env: cleanGitEnv }
      )
      lines = out.split(/\r?\n/).filter(Boolean)
    } catch {
      lines = ['* (no local git commits found in current directory; pass --cloud to inspect Eggy Cloud)']
    }
    if (parsed.values.json) {
      stdout(JSON.stringify({ source: 'local-git', lines, warnings }, null, 2))
      return 0
    }
    for (const line of lines) {
      stdout(stripCtrl(line))
    }
    return 0
  }

  if (canonicalCommand === 'integrations') {
    if (restArgs.includes('-h') || restArgs.includes('--help')) {
      stdout(INTEGRATIONS_HELP.trimEnd())
      return 0
    }
    const parsed = parseArgs({
      args: restArgs,
      allowPositionals: true,
      strict: true,
      options: {
        provider: { type: 'string' },
        'env-var': { type: 'string' },
        project: { type: 'string' },
        url: { type: 'string' },
        'timeout-ms': { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    const action = (parsed.positionals[0] ?? 'list').trim().toLowerCase()
    const timeoutMs = parseTimeoutOption(parsed.values['timeout-ms'] as string | undefined)
    const urlOverride = parsed.values.url as string | undefined

    if (action === 'list' || action === 'status') {
      const snap = await requestEggyCloudJson<{
        integrations?: Array<{ providerId?: string; name?: string; connected?: boolean; category?: string }>
      }>({
        ctx,
        path: '/platform/integrations',
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) {
        stdout(JSON.stringify(snap, null, 2))
        return 0
      }
      const list = snap.integrations ?? []
      stdout(`3rd-Party Integrations Hub (${list.length} provider(s)):`)
      for (const item of list) {
        stdout(
          `  • ${stripCtrl(item.providerId ?? item.name ?? 'provider')} [${stripCtrl(item.category ?? 'cloud')}] — ${item.connected ? 'connected' : 'not connected'}`
        )
      }
      return 0
    }
    if (action === 'connect') {
      const providerId =
        (parsed.values.provider as string | undefined) ?? parsed.positionals[1] ?? ''
      if (!providerId) {
        throw new CliError('Usage: `eggy integrations connect <provider-id> [--env-var VAR_NAME]`')
      }
      const envKey =
        (parsed.values['env-var'] as string | undefined) || 'EGGY_INTEGRATION_SECRET'
      const secretVal = (env[envKey] || '').trim()
      if (!secretVal) {
        throw new CliError(
          `Missing credential in environment variable '${stripCtrl(envKey)}'. Export ${stripCtrl(envKey)} in your shell (never pass raw secret tokens as CLI flags).`
        )
      }
      const res = await requestEggyCloudJson({
        ctx,
        path: '/platform/integrations',
        method: 'POST',
        body: { providerId, credentials: { apiKey: secretVal, token: secretVal } },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout(`✅ Connected integration '${stripCtrl(providerId)}'.`)
      return 0
    }
    if (action === 'disconnect') {
      const providerId =
        (parsed.values.provider as string | undefined) ?? parsed.positionals[1] ?? ''
      if (!providerId) throw new CliError('Usage: `eggy integrations disconnect <provider-id>`')
      const res = await requestEggyCloudJson({
        ctx,
        path: '/platform/integrations',
        method: 'DELETE',
        body: { providerId },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout(`✅ Disconnected integration '${stripCtrl(providerId)}'.`)
      return 0
    }
    if (action === 'sync-vercel') {
      const res = await requestEggyCloudJson({
        ctx,
        path: '/integrations/sync',
        method: 'POST',
        body: {
          ...(parsed.values.project ? { vercelProjectId: String(parsed.values.project) } : {})
        },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout('✅ Synchronized connected integration env vars to Vercel.')
      return 0
    }
    throw new CliError(
      `Unknown 'eggy integrations' action '${stripCtrl(action)}'. Supported: list, status, connect, disconnect, sync-vercel.`
    )
  }

  if (canonicalCommand === 'config') {
    if (restArgs.includes('-h') || restArgs.includes('--help')) {
      stdout(CONFIG_HELP.trimEnd())
      return 0
    }
    const parsed = parseArgs({
      args: restArgs,
      allowPositionals: true,
      strict: true,
      options: {
        head: { type: 'string' },
        base: { type: 'string' },
        title: { type: 'string' },
        repo: { type: 'string' },
        push: { type: 'boolean' },
        gui: { type: 'boolean' },
        chart: { type: 'boolean' },
        url: { type: 'string' },
        'timeout-ms': { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    const action = (parsed.positionals[0] ?? 'show').trim().toLowerCase()
    const warnings: string[] = []
    if (parsed.values.gui || parsed.values.chart) {
      warnings.push(
        emitDesktopAppWarning(
          ctx,
          'Interactive visual Governance Posture Radar chart & GUI configurator'
        )
      )
    }

    const eggyJsonPath = resolve(cwd, '.github', 'eggy.json')
    const policyJsonPath = resolve(cwd, '.github', 'eggy-token-policy.json')
    const readSafeLocalJson = (p: string): Record<string, unknown> | null => {
      if (!existsSync(p)) return null
      const lst = lstatSync(p)
      if (lst.isSymbolicLink() || !lst.isFile() || lst.size > 262_144) return null
      return JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>
    }

    if (action === 'show' || action === 'validate' || action === 'export') {
      const cfg = readSafeLocalJson(eggyJsonPath)
      const tokenPolicy = readSafeLocalJson(policyJsonPath)
      const issues: string[] = []
      if (!cfg) {
        issues.push('Missing .github/eggy.json in current directory.')
      } else {
        if (cfg.mainBranch && cfg.devBranch && cfg.mainBranch === cfg.devBranch) {
          issues.push('mainBranch and devBranch must be distinct.')
        }
      }
      const valid = issues.length === 0
      if (parsed.values.json) {
        stdout(
          JSON.stringify(
            { valid, issues, config: cfg, tokenPolicy, warnings },
            null,
            2
          )
        )
      } else if (!cfg) {
        stdout('No local .github/eggy.json found (run `eggy init` or `eggy config sync`).')
      } else {
        stdout(
          `Governance Config (${valid ? 'VALID' : 'INVALID'}): main=${stripCtrl(cfg.mainBranch ?? 'main')}, dev=${stripCtrl(cfg.devBranch ?? 'dev')}, mode=${stripCtrl(cfg.gitopsMode ?? 'app')}${cfg.eggyPresetToken ? `, preset=${stripCtrl(cfg.eggyPresetToken)}` : ''}`
        )
      }
      if (action === 'validate' && !valid) {
        throw new CliError(issues.join(' '))
      }
      return 0
    }

    if (action === 'simulate') {
      const cfg = readSafeLocalJson(eggyJsonPath) ?? {}
      const mainBr = typeof cfg.mainBranch === 'string' ? cfg.mainBranch : 'main'
      const devBr = typeof cfg.devBranch === 'string' ? cfg.devBranch : 'dev'
      const relRaw = typeof cfg.releaseBranch === 'string' ? cfg.releaseBranch : 'release/v*'
      const releaseStem = relRaw.replace(/\/v\*$/, '').replace(/\/+$/, '') || 'release'
      const hfRaw = typeof cfg.hotfixBranch === 'string' ? cfg.hotfixBranch : 'hotfix/v*'
      const hotfixStem = hfRaw.replace(/\/v\*$/, '').replace(/\/+$/, '') || 'hotfix'
      const poolBranch =
        typeof cfg.dependabotPoolBranch === 'string' && cfg.dependabotPoolBranch.trim()
          ? cfg.dependabotPoolBranch.trim()
          : 'chore/dependabot'
      const head = String(parsed.values.head ?? 'feat/sample-feature').trim()
      const base = String(parsed.values.base ?? devBr).trim()
      const title = String(parsed.values.title ?? 'feat: sample feature').trim()

      let allowed = false
      let requiredMergeMethod: 'squash' | 'merge' = 'squash'
      let reason = ''

      const isReleaseHead = head.startsWith(`${releaseStem}/v`)
      const isHotfixHead = head === hotfixStem || head.startsWith(`${hotfixStem}/v`)
      const isReleaseBase = base.startsWith(`${releaseStem}/v`)
      const isHotfixBase = base === hotfixStem || base.startsWith(`${hotfixStem}/v`)

      if (base === mainBr) {
        requiredMergeMethod = 'merge'
        allowed = isReleaseHead || isHotfixHead
        reason = allowed
          ? `Allowed into '${mainBr}' via Signed Merge Commit.`
          : `Blocked: '${mainBr}' only accepts '${releaseStem}/v*' or '${hotfixStem}/v*' (got '${head}').`
      } else if (isHotfixBase || isReleaseBase) {
        requiredMergeMethod = 'squash'
        allowed = head.startsWith('fix/') && !head.startsWith('fix-breaking/')
        reason = allowed
          ? `Allowed into '${base}' via Signed Squash & Merge.`
          : `Blocked: '${base}' strictly accepts non-breaking 'fix/*' branches only (got '${head}').`
      } else if (base === devBr) {
        requiredMergeMethod = 'squash'
        allowed =
          /^(?:feat|fix|security|perf|refactor|docs|build|ci|chore|test|style|revert)(?:-breaking)?\//.test(
            head
          ) ||
          head === mainBr ||
          head === poolBranch
        reason = allowed
          ? `Allowed into '${base}' via Signed Squash & Merge.`
          : `Blocked by branch matrix: '${head}' cannot target '${base}'.`
      } else {
        reason = `Unknown target base branch '${base}'.`
      }

      const titleValid =
        /^(?:release: v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?|(?:feat|fix|security|perf|refactor|docs|build|ci|chore|test|style|revert)(?:\([a-z0-9._-]+\))?!?: \S+)/.test(
          title
        )
      const isWorkBranchTarget =
        (base === devBr || isHotfixBase || isReleaseBase) &&
        head !== mainBr &&
        head !== poolBranch &&
        head !== 'chore/dependabot' &&
        !isSystemMainToDevSyncBranch(head, mainBr)
      const expectedWorkBranch = isWorkBranchTarget
        ? deriveExpectedBranchFromCommitTitle(title)
        : null
      const slugMatches =
        !isWorkBranchTarget ||
        !titleValid ||
        (Boolean(expectedWorkBranch) &&
          (head === expectedWorkBranch ||
            (head.startsWith(`${expectedWorkBranch}-`) &&
              /^\d+$/.test(head.slice(expectedWorkBranch!.length + 1)))))
      const simulation = {
        allowed: allowed && titleValid && slugMatches,
        branchAllowed: allowed && slugMatches,
        titleValid,
        head,
        base,
        title,
        requiredMergeMethod,
        reason: !titleValid
          ? `Invalid Conventional PR/Issue title '${title}'.`
          : !slugMatches
            ? `Branch '${head}' must match Issue/Pull Request title '${title}' 1:1 (expected branch '${expectedWorkBranch}').`
            : reason,
        warnings
      }
      if (parsed.values.json) {
        stdout(JSON.stringify(simulation, null, 2))
      } else {
        stdout(
          `${simulation.allowed ? '✅ ALLOWED' : '❌ BLOCKED'} [${stripCtrl(head)} -> ${stripCtrl(base)}] (${simulation.requiredMergeMethod}): ${stripCtrl(simulation.reason)}`
        )
      }
      return 0
    }

    if (action === 'sync') {
      const repoId = (parsed.values.repo as string | undefined) ?? ''
      const timeoutMs = parseTimeoutOption(parsed.values['timeout-ms'] as string | undefined)
      const urlOverride = parsed.values.url as string | undefined
      if (parsed.values.push) {
        const localCfg = readSafeLocalJson(eggyJsonPath)
        if (!localCfg) throw new CliError('No local .github/eggy.json found to push.')
        if (!repoId) throw new CliError('Pass `--repo <repository-id>` when pushing config to Eggy Cloud.')
        const res = await requestEggyCloudJson({
          ctx,
          path: '/platform/repositories/config',
          method: 'PATCH',
          body: { repositoryId: repoId, config: localCfg },
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
        else stdout(`✅ Synced local .github/eggy.json to Eggy Cloud repository '${stripCtrl(repoId)}'.`)
        return 0
      }
      const qs = repoId ? `?repositoryId=${encodeURIComponent(repoId)}` : ''
      const res = await requestEggyCloudJson({
        ctx,
        path: `/platform/repositories/config${qs}`,
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout('✅ Fetched repository configuration from Eggy Cloud.')
      return 0
    }

    throw new CliError(
      `Unknown 'eggy config' action '${stripCtrl(action)}'. Supported: show, validate, simulate, export, sync.`
    )
  }

  if (canonicalCommand === 'monitoring') {
    if (restArgs.includes('-h') || restArgs.includes('--help')) {
      stdout(MONITORING_HELP.trimEnd())
      return 0
    }
    const parsed = parseArgs({
      args: restArgs,
      allowPositionals: true,
      strict: true,
      options: {
        url: { type: 'string' },
        'timeout-ms': { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    const action = (parsed.positionals[0] ?? 'status').trim().toLowerCase()
    const timeoutMs = parseTimeoutOption(parsed.values['timeout-ms'] as string | undefined)
    const urlOverride = parsed.values.url as string | undefined

    if (action === 'status') {
      const res = await requestEggyCloudJson({
        ctx,
        path: '/monitoring/status',
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout(`Monitoring & Sentry Status: ${JSON.stringify(res)}`)
      return 0
    }
    if (action === 'test') {
      const res = await requestEggyCloudJson({
        ctx,
        path: '/monitoring/test',
        method: 'POST',
        body: { source: 'eggy-cli' },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout('✅ Dispatched synthetic Sentry & OpenTelemetry verification event.')
      return 0
    }
    throw new CliError(`Unknown 'eggy monitoring' action '${stripCtrl(action)}'. Expected 'status' or 'test'.`)
  }

  if (canonicalCommand === 'audit') {
    if (restArgs.includes('-h') || restArgs.includes('--help')) {
      stdout(AUDIT_HELP.trimEnd())
      return 0
    }
    const parsed = parseArgs({
      args: restArgs,
      allowPositionals: true,
      strict: true,
      options: {
        limit: { type: 'string' },
        kind: { type: 'string' },
        url: { type: 'string' },
        'timeout-ms': { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    const limit = Math.min(100, Math.max(1, Number(parsed.values.limit ?? '20') || 20))
    const kind = String(parsed.values.kind ?? 'all').trim().toLowerCase()
    const dash = await requestEggyCloudJson<{
      webhookAudits?: Array<Record<string, unknown>>
      tokenAudits?: Array<Record<string, unknown>>
    }>({
      ctx,
      path: '/platform/dashboard',
      platformUrlOverride: parsed.values.url as string | undefined,
      timeoutMs: parseTimeoutOption(parsed.values['timeout-ms'] as string | undefined)
    })
    const webhookAudits = kind === 'tokens' ? [] : (dash.webhookAudits ?? []).slice(0, limit)
    const tokenAudits = kind === 'webhooks' ? [] : (dash.tokenAudits ?? []).slice(0, limit)
    if (parsed.values.json) {
      stdout(JSON.stringify({ webhookAudits, tokenAudits }, null, 2))
      return 0
    }
    stdout(`Security Audit Logs (${webhookAudits.length} webhook(s), ${tokenAudits.length} OIDC token mint(s)):`)
    for (const w of webhookAudits) {
      stdout(`  [webhook] ${stripCtrl(w.event ?? 'github')} — ${stripCtrl(w.repository ?? '')} (${stripCtrl(w.status ?? 'verified')})`)
    }
    for (const t of tokenAudits) {
      stdout(`  [oidc]    ${stripCtrl(t.workflow ?? 'workflow')} — ${stripCtrl(t.repository ?? '')} (${stripCtrl(t.createdAt ?? '')})`)
    }
    return 0
  }

  if (canonicalCommand === 'notifications') {
    if (restArgs.includes('-h') || restArgs.includes('--help')) {
      stdout(NOTIFICATIONS_HELP.trimEnd())
      return 0
    }
    const parsed = parseArgs({
      args: restArgs,
      allowPositionals: true,
      strict: true,
      options: {
        unread: { type: 'boolean' },
        category: { type: 'string' },
        id: { type: 'string' },
        all: { type: 'boolean' },
        'in-app': { type: 'string' },
        email: { type: 'string' },
        'desktop-toast': { type: 'string' },
        tray: { type: 'boolean' },
        'browser-push': { type: 'boolean' },
        url: { type: 'string' },
        'timeout-ms': { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    const action = (parsed.positionals[0] ?? 'list').trim().toLowerCase()
    if (
      action === 'browser-push' ||
      action === 'tray' ||
      parsed.values.tray ||
      parsed.values['browser-push']
    ) {
      const warning = emitDesktopAppWarning(
        ctx,
        'Browser Service Worker VAPID Push & native OS Tray notifications'
      )
      if (parsed.values.json) {
        stdout(JSON.stringify({ ok: false, desktopOnly: true, warning }, null, 2))
      }
      return 0
    }

    const timeoutMs = parseTimeoutOption(parsed.values['timeout-ms'] as string | undefined)
    const urlOverride = parsed.values.url as string | undefined

    if (action === 'list') {
      const params = new URLSearchParams()
      if (parsed.values.unread) params.set('unreadOnly', 'true')
      if (parsed.values.category) params.set('category', String(parsed.values.category))
      const qs = params.toString() ? `?${params.toString()}` : ''
      const res = await requestEggyCloudJson<{
        unreadCount?: number
        items?: Array<{ id?: string; title?: string; severity?: string; readAt?: string | null }>
      }>({
        ctx,
        path: `/notifications${qs}`,
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) {
        stdout(JSON.stringify(res, null, 2))
        return 0
      }
      stdout(`Notifications (${res.unreadCount ?? 0} unread):`)
      for (const n of res.items ?? []) {
        stdout(
          `  ${n.readAt ? ' ' : '•'} [${stripCtrl(n.severity ?? 'info')}] ${stripCtrl(n.title ?? '')} (id=${stripCtrl(n.id ?? '')})`
        )
      }
      return 0
    }
    if (action === 'read') {
      const notifId = (parsed.values.id as string | undefined) ?? parsed.positionals[1]
      const res = await requestEggyCloudJson({
        ctx,
        path: '/notifications/read',
        method: 'POST',
        body: parsed.values.all || !notifId ? { markAll: true } : { ids: [notifId] },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout('✅ Marked notification(s) as read.')
      return 0
    }
    if (action === 'test') {
      const res = await requestEggyCloudJson({
        ctx,
        path: '/notifications/test',
        method: 'POST',
        body: { source: 'eggy-cli' },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout('✅ Sent test notification.')
      return 0
    }
    if (action === 'preferences') {
      const body: Record<string, unknown> = {}
      if (parsed.values['in-app'] !== undefined) {
        body.inAppEnabled = String(parsed.values['in-app']).toLowerCase() === 'on'
      }
      if (parsed.values.email !== undefined) {
        body.emailEnabled = String(parsed.values.email).toLowerCase() === 'on'
      }
      if (parsed.values['desktop-toast'] !== undefined) {
        body.desktopToastEnabled =
          String(parsed.values['desktop-toast']).toLowerCase() === 'on'
      }
      const res = await requestEggyCloudJson({
        ctx,
        path: '/notifications/preferences',
        method: 'PATCH',
        body,
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout('✅ Updated notification preferences.')
      return 0
    }
    throw new CliError(
      `Unknown 'eggy notifications' action '${stripCtrl(action)}'. Supported: list, read, test, preferences, browser-push, tray.`
    )
  }

  if (canonicalCommand === 'chat') {
    if (restArgs.includes('-h') || restArgs.includes('--help')) {
      stdout(CHAT_HELP.trimEnd())
      return 0
    }
    const parsed = parseArgs({
      args: restArgs,
      allowPositionals: true,
      strict: true,
      options: {
        model: { type: 'string' },
        thinking: { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    const model = String(parsed.values.model ?? 'gemini-3.1-pro')
    const thinking = String(parsed.values.thinking ?? 'high')
    const warning = emitDesktopAppWarning(
      ctx,
      'Interactive Eggy AI Chat Assistant & autonomous workspace coding agent'
    )
    if (parsed.values.json) {
      stdout(
        JSON.stringify(
          {
            desktopOnly: true,
            warning,
            model,
            thinkingLevel: thinking,
            supportedModels: CREATE_AI_MODELS
          },
          null,
          2
        )
      )
      return 0
    }
    stdout(`Eggy AI Assistant (model=${stripCtrl(model)}, thinking=${stripCtrl(thinking)}): ${warning}`)
    return 0
  }

  if (canonicalCommand === 'profile') {
    if (restArgs.includes('-h') || restArgs.includes('--help')) {
      stdout(PROFILE_HELP.trimEnd())
      return 0
    }
    const parsed = parseArgs({
      args: restArgs,
      allowPositionals: true,
      strict: true,
      options: {
        name: { type: 'string' },
        username: { type: 'string' },
        bio: { type: 'string' },
        company: { type: 'string' },
        location: { type: 'string' },
        provider: { type: 'string' },
        id: { type: 'string' },
        phone: { type: 'string' },
        channel: { type: 'string' },
        code: { type: 'string' },
        'security-alerts': { type: 'string' },
        'backup-mfa': { type: 'string' },
        'release-alerts': { type: 'string' },
        confirm: { type: 'string' },
        url: { type: 'string' },
        'timeout-ms': { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    const section = (parsed.positionals[0] ?? 'show').trim().toLowerCase()
    const subAction = (parsed.positionals[1] ?? '').trim().toLowerCase()
    const timeoutMs = parseTimeoutOption(parsed.values['timeout-ms'] as string | undefined)
    const urlOverride = parsed.values.url as string | undefined

    if (section === 'avatar') {
      const warning = emitDesktopAppWarning(
        ctx,
        'Interactive Canvas avatar image cropper & media upload preview'
      )
      if (parsed.values.json) {
        stdout(JSON.stringify({ ok: false, desktopOnly: true, warning }, null, 2))
      }
      return 0
    }

    if (section === 'passkey' && (subAction === 'add' || subAction === 'register' || !subAction)) {
      if (subAction === 'add' || subAction === 'register') {
        const warning = emitDesktopAppWarning(
          ctx,
          'Biometric WebAuthn / FIDO2 Passkey hardware authenticator registration'
        )
        if (parsed.values.json) {
          stdout(JSON.stringify({ ok: false, desktopOnly: true, warning }, null, 2))
        }
        return 0
      }
      const mfa = await requestEggyCloudJson<{ passkeys?: Array<{ id?: string; name?: string }> }>({
        ctx,
        path: '/auth/mfa/status',
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(mfa, null, 2))
      else {
        stdout(`Registered Passkeys (${(mfa.passkeys ?? []).length}):`)
        for (const pk of mfa.passkeys ?? []) {
          stdout(`  • ${stripCtrl(pk.name ?? 'Passkey')} (id=${stripCtrl(pk.id ?? '')})`)
        }
      }
      return 0
    }

    if (section === 'passkey') {
      if (subAction === 'list') {
        const mfa = await requestEggyCloudJson({
          ctx,
          path: '/auth/mfa/status',
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        stdout(JSON.stringify(mfa, null, 2))
        return 0
      }
      if (subAction === 'rename') {
        const credentialId = (parsed.values.id as string | undefined) ?? parsed.positionals[2] ?? ''
        const name = (parsed.values.name as string | undefined) ?? ''
        if (!credentialId || !name) {
          throw new CliError('Usage: `eggy profile passkey rename --id <passkey-id> --name "<label>"`')
        }
        const res = await requestEggyCloudJson({
          ctx,
          path: '/auth/passkey',
          method: 'PATCH',
          body: { credentialId, name },
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
        else stdout(`✅ Renamed Passkey '${stripCtrl(credentialId)}'.`)
        return 0
      }
      if (subAction === 'delete' || subAction === 'remove') {
        const credentialId = (parsed.values.id as string | undefined) ?? parsed.positionals[2] ?? ''
        if (!credentialId) throw new CliError('Usage: `eggy profile passkey delete --id <passkey-id>`')
        const res = await requestEggyCloudJson({
          ctx,
          path: '/auth/passkey/delete',
          method: 'POST',
          body: { credentialId },
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
        else stdout(`✅ Removed Passkey '${stripCtrl(credentialId)}'.`)
        return 0
      }
    }

    if (section === 'show') {
      const session = await requestEggyCloudJson<{
        authenticated?: boolean
        user?: Record<string, unknown> | null
      }>({
        ctx,
        path: '/auth/session',
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) {
        stdout(JSON.stringify(session, null, 2))
        return 0
      }
      const u = session.user ?? {}
      stdout(`Profile: ${stripCtrl(u.name ?? '')} (@${stripCtrl(u.username ?? '')}) <${stripCtrl(u.email ?? '')}>`)
      return 0
    }

    if (section === 'update') {
      const body: Record<string, unknown> = {}
      if (parsed.values.name !== undefined) body.name = parsed.values.name
      if (parsed.values.username !== undefined) body.username = parsed.values.username
      if (parsed.values.bio !== undefined) body.bio = parsed.values.bio
      if (parsed.values.company !== undefined) body.company = parsed.values.company
      if (parsed.values.location !== undefined) body.location = parsed.values.location
      const res = await requestEggyCloudJson({
        ctx,
        path: '/auth/profile',
        method: 'PATCH',
        body,
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout('✅ Profile updated.')
      return 0
    }

    if (section === 'oauth') {
      const act = subAction || 'list'
      if (act === 'list') {
        const session = await requestEggyCloudJson<{ user?: { linkedProviders?: unknown[] } }>({
          ctx,
          path: '/auth/session',
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        if (parsed.values.json) stdout(JSON.stringify(session.user?.linkedProviders ?? [], null, 2))
        else stdout(`Linked Social Providers: ${JSON.stringify(session.user?.linkedProviders ?? [])}`)
        return 0
      }
      if (act === 'unlink') {
        const provider = (parsed.values.provider as string | undefined) ?? parsed.positionals[2] ?? ''
        if (!provider) throw new CliError('Usage: `eggy profile oauth unlink --provider <provider-id>`')
        const res = await requestEggyCloudJson({
          ctx,
          path: '/auth/providers/unlink',
          method: 'POST',
          body: { provider },
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
        else stdout(`✅ Unlinked social provider '${stripCtrl(provider)}'.`)
        return 0
      }
    }

    if (section === 'mfa') {
      const act = subAction || 'status'
      if (act === 'status') {
        const res = await requestEggyCloudJson({
          ctx,
          path: '/auth/mfa/status',
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        stdout(JSON.stringify(res, null, 2))
        return 0
      }
      if (act === 'setup') {
        const res = await requestEggyCloudJson({
          ctx,
          path: '/auth/mfa/totp/setup',
          method: 'POST',
          body: {},
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        stdout(JSON.stringify(res, null, 2))
        return 0
      }
      if (act === 'enable' || act === 'disable') {
        const code = (parsed.values.code as string | undefined) ?? ''
        if (!code) throw new CliError(`Pass \`--code <6-digit-totp>\` for \`eggy profile mfa ${act}\`.`)
        const res = await requestEggyCloudJson({
          ctx,
          path: `/auth/mfa/totp/${act}`,
          method: 'POST',
          body: { code },
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
        else stdout(`✅ 2FA Authenticator ${act}d.`)
        return 0
      }
      if (act === 'recovery') {
        const res = await requestEggyCloudJson({
          ctx,
          path: '/auth/mfa/recovery/regenerate',
          method: 'POST',
          body: { ...(parsed.values.code ? { code: String(parsed.values.code) } : {}) },
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        stdout(JSON.stringify(res, null, 2))
        return 0
      }
    }

    if (section === 'phone') {
      const act = subAction || 'status'
      if (act === 'status') {
        const session = await requestEggyCloudJson<{ user?: { phoneSecurity?: unknown } }>({
          ctx,
          path: '/auth/session',
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        stdout(JSON.stringify(session.user?.phoneSecurity ?? null, null, 2))
        return 0
      }
      if (act === 'send-code') {
        const phone = (parsed.values.phone as string | undefined) ?? ''
        const channel = (parsed.values.channel as string | undefined) ?? 'auto'
        if (!phone) throw new CliError('Usage: `eggy profile phone send-code --phone <+E164> [--channel sms|whatsapp|telegram]`')
        const res = await requestEggyCloudJson({
          ctx,
          path: '/auth/phone/send-code',
          method: 'POST',
          body: { phone, channel },
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
        else stdout(`✅ Sent verification code to '${stripCtrl(phone)}' via '${stripCtrl(channel)}'.`)
        return 0
      }
      if (act === 'verify') {
        const code = (parsed.values.code as string | undefined) ?? ''
        if (!code) throw new CliError('Usage: `eggy profile phone verify --code <6-digit-otp>`')
        const res = await requestEggyCloudJson({
          ctx,
          path: '/auth/phone/verify',
          method: 'POST',
          body: {
            code,
            ...(parsed.values.phone ? { phone: String(parsed.values.phone) } : {}),
            ...(parsed.values.channel ? { channel: String(parsed.values.channel) } : {})
          },
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
        else stdout('✅ Phone channel verified.')
        return 0
      }
      if (act === 'preferences') {
        const body: Record<string, unknown> = {}
        if (parsed.values.channel) body.preferredChannel = String(parsed.values.channel)
        if (parsed.values['security-alerts'] !== undefined) {
          body.securityAlertsEnabled =
            String(parsed.values['security-alerts']).toLowerCase() === 'on'
        }
        if (parsed.values['backup-mfa'] !== undefined) {
          body.backupMfaEnabled = String(parsed.values['backup-mfa']).toLowerCase() === 'on'
        }
        if (parsed.values['release-alerts'] !== undefined) {
          body.gitopsAlertsEnabled =
            String(parsed.values['release-alerts']).toLowerCase() === 'on'
        }
        const res = await requestEggyCloudJson({
          ctx,
          path: '/auth/phone/preferences',
          method: 'PATCH',
          body,
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
        else stdout('✅ Updated phone channel & alert preferences.')
        return 0
      }
      if (act === 'remove-channel') {
        const channel = (parsed.values.channel as string | undefined) ?? ''
        if (!channel) throw new CliError('Usage: `eggy profile phone remove-channel --channel <sms|whatsapp|telegram>`')
        const res = await requestEggyCloudJson({
          ctx,
          path: '/auth/phone/channel/remove',
          method: 'POST',
          body: { channel },
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
        else stdout(`✅ Removed verified phone channel '${stripCtrl(channel)}'.`)
        return 0
      }
      if (act === 'remove') {
        const res = await requestEggyCloudJson({
          ctx,
          path: '/auth/phone/remove',
          method: 'POST',
          body: {},
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
        else stdout('✅ Removed phone number from profile.')
        return 0
      }
    }

    if (section === 'telegram') {
      const act = subAction || 'connect'
      if (act === 'connect') {
        const res = await requestEggyCloudJson<{ deepLink?: string; botUsername?: string }>({
          ctx,
          path: '/auth/telegram/link/start',
          method: 'POST',
          body: {},
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
        else stdout(`Open Telegram pairing link for @${stripCtrl(res.botUsername ?? 'eggyshbot')}: ${stripCtrl(res.deepLink ?? '')}`)
        return 0
      }
      if (act === 'verify') {
        const res = await requestEggyCloudJson({
          ctx,
          path: '/auth/telegram/link/verify',
          method: 'POST',
          body: {},
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        stdout(JSON.stringify(res, null, 2))
        return 0
      }
      if (act === 'disconnect') {
        const res = await requestEggyCloudJson({
          ctx,
          path: '/auth/telegram/unlink',
          method: 'POST',
          body: {},
          platformUrlOverride: urlOverride,
          timeoutMs
        })
        if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
        else stdout('✅ Disconnected Telegram Bot.')
        return 0
      }
    }

    if (section === 'password') {
      const currentPassword = (env.EGGY_CURRENT_PASSWORD || '').trim()
      const newPassword = (env.EGGY_NEW_PASSWORD || '').trim()
      if (!newPassword) {
        throw new CliError(
          'Set EGGY_NEW_PASSWORD (and EGGY_CURRENT_PASSWORD if a password is already set) in your shell environment; passwords are never accepted on CLI argv.'
        )
      }
      const res = await requestEggyCloudJson({
        ctx,
        path: '/auth/password',
        method: 'POST',
        body: { currentPassword, newPassword },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout('✅ Password updated.')
      return 0
    }

    if (section === 'delete-account') {
      const confirmPhrase = (parsed.values.confirm as string | undefined) ?? ''
      if (!confirmPhrase) {
        throw new CliError('Pass `--confirm "DELETE MY ACCOUNT"` to permanently delete your account.')
      }
      const res = await requestEggyCloudJson({
        ctx,
        path: '/auth/account/delete',
        method: 'POST',
        body: { confirmPhrase },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout('✅ Account deleted.')
      return 0
    }

    throw new CliError(
      `Unknown 'eggy profile' subcommand '${stripCtrl(section)}'. Supported: show, update, avatar, oauth, passkey, mfa, phone, telegram, password, delete-account.`
    )
  }

  if (canonicalCommand === 'billing') {
    if (restArgs.includes('-h') || restArgs.includes('--help')) {
      stdout(BILLING_HELP.trimEnd())
      return 0
    }
    const parsed = parseArgs({
      args: restArgs,
      allowPositionals: true,
      strict: true,
      options: {
        plan: { type: 'string' },
        immediate: { type: 'boolean' },
        url: { type: 'string' },
        'timeout-ms': { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    const action = (parsed.positionals[0] ?? 'status').trim().toLowerCase()
    const timeoutMs = parseTimeoutOption(parsed.values['timeout-ms'] as string | undefined)
    const urlOverride = parsed.values.url as string | undefined

    if (action === 'plans') {
      const plans = [
        { id: 'free', name: 'Free Forever', price: 'Free', summary: 'Unlimited personal public GitOps & open-source CLI' },
        { id: 'pro', name: 'Pro Studio', price: '$4/mo ($36/yr)', summary: 'Private repos, cloud auto-merge, & 1-click Vercel env sync' },
        { id: 'enterprise', name: 'Enterprise Sovereign', price: 'Custom', summary: 'Dedicated OIDC broker, SAML/OIDC SSO, & SLA' }
      ]
      if (parsed.values.json) stdout(JSON.stringify({ plans }, null, 2))
      else {
        for (const p of plans) {
          stdout(`  • ${p.name} (${p.id} — ${p.price}): ${p.summary}`)
        }
      }
      return 0
    }
    if (action === 'status') {
      const dash = await requestEggyCloudJson<{
        personalPlan?: string
        subscriptions?: unknown[]
      }>({
        ctx,
        path: '/platform/dashboard',
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) {
        stdout(
          JSON.stringify(
            { plan: dash.personalPlan ?? 'free', subscriptions: dash.subscriptions ?? [] },
            null,
            2
          )
        )
      } else {
        stdout(`Active Plan Tier: ${stripCtrl(dash.personalPlan ?? 'free')}`)
      }
      return 0
    }
    if (action === 'upgrade') {
      const plan = String(parsed.values.plan ?? 'pro').trim().toLowerCase()
      const res = await requestEggyCloudJson<{ checkoutUrl?: string; url?: string }>({
        ctx,
        path: '/billing/checkout',
        method: 'POST',
        body: { plan },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout(`Open Billing Checkout URL: ${stripCtrl(res.checkoutUrl ?? res.url ?? '')}`)
      return 0
    }
    if (action === 'cancel') {
      const atPeriodEnd = !parsed.values.immediate
      const res = await requestEggyCloudJson<{ canceled?: boolean; status?: string; cancelAtPeriodEnd?: boolean }>({
        ctx, path: '/billing/cancel', method: 'POST', body: { atPeriodEnd }, platformUrlOverride: urlOverride, timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout(atPeriodEnd ? '✅ Subscription scheduled to cancel at the end of the current billing period.' : '✅ Subscription canceled immediately.')
      return 0
    }
    throw new CliError(`Unknown 'eggy billing' action '${stripCtrl(action)}'. Supported: status, plans, upgrade, cancel.`)
  }

  if (canonicalCommand === 'device') {
    if (restArgs.includes('-h') || restArgs.includes('--help')) {
      stdout(DEVICE_HELP.trimEnd())
      return 0
    }
    const parsed = parseArgs({
      args: restArgs,
      allowPositionals: true,
      strict: true,
      options: {
        id: { type: 'string' },
        url: { type: 'string' },
        'timeout-ms': { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    const action = (parsed.positionals[0] ?? 'list').trim().toLowerCase()
    const timeoutMs = parseTimeoutOption(parsed.values['timeout-ms'] as string | undefined)
    const urlOverride = parsed.values.url as string | undefined

    if (action === 'list') {
      const dash = await requestEggyCloudJson<{
        activeDevices?: Array<{ id?: string; clientType?: string; clientName?: string; createdAt?: string }>
      }>({
        ctx,
        path: '/platform/dashboard',
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      const devices = dash.activeDevices ?? []
      if (parsed.values.json) {
        stdout(JSON.stringify({ devices }, null, 2))
        return 0
      }
      stdout(`Authorized CLI & Desktop Devices (${devices.length}):`)
      for (const d of devices) {
        stdout(
          `  • ${stripCtrl(d.clientName ?? 'workstation')} [${stripCtrl(d.clientType ?? 'cli')}] (id=${stripCtrl(d.id ?? '')})`
        )
      }
      return 0
    }
    if (action === 'revoke') {
      const deviceId = (parsed.values.id as string | undefined) ?? parsed.positionals[1] ?? ''
      if (!deviceId) throw new CliError('Usage: `eggy device revoke <device-id>`')
      const res = await requestEggyCloudJson({
        ctx,
        path: '/device/revoke',
        method: 'POST',
        body: { deviceId },
        platformUrlOverride: urlOverride,
        timeoutMs
      })
      if (parsed.values.json) stdout(JSON.stringify(res, null, 2))
      else stdout(`✅ Revoked device session '${stripCtrl(deviceId)}'.`)
      return 0
    }
    throw new CliError(`Unknown 'eggy device' action '${stripCtrl(action)}'. Supported: list, revoke.`)
  }

  stderr(`Unknown cloud parity command '${stripCtrl(canonicalCommand)}'.`)
  return 1
}
