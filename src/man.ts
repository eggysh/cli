/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

function buildCleanManPagerEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = { ...baseEnv }
  for (const key of [
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'EGGY_TOKEN',
    'NPM_TOKEN',
    'VERCEL_TOKEN',
    'COOLIFY_API_TOKEN',
    'SUPABASE_ACCESS_TOKEN',
    'NEON_API_KEY',
    'RESEND_API_KEY',
    'CLOUDFLARE_API_TOKEN',
    'DIGITALOCEAN_ACCESS_TOKEN',
    'HCLOUD_TOKEN'
  ]) {
    delete clean[key]
  }
  return clean
}

export function resolveManPagePath(): string | null {
  for (const rel of ['../man/eggy.1', '../../man/eggy.1']) {
    try {
      const candidate = fileURLToPath(new URL(rel, import.meta.url))
      if (!existsSync(candidate)) continue
      const lst = lstatSync(candidate)
      if (lst.isSymbolicLink() || !lst.isFile()) continue
      return candidate
    } catch {
      // Try next candidate path.
    }
  }
  return null
}

export function readRawManPage(): string {
  const path = resolveManPagePath()
  if (path) {
    return readFileSync(path, 'utf8')
  }
  return '.TH EGGY 1\n.SH NAME\neggy - Eggy CLI\n'
}

export function renderPlainManPage(): string {
  return `EGGY(1)                         Eggy CLI Manual                        EGGY(1)

NAME
    eggy - zero-dependency Node 24 CLI to create, harden, protect, scaffold, and ship GitHub repositories

SYNOPSIS
    eggy <command> [options]
    eggy create [name|owner/name] [options]
    eggy clone <owner/repo | url> [directory] [options]
    eggy init [options]
    eggy task [<commit-convention>] ["<task-title>"] [--scope <scope-name>] [--desc <description>]
    eggy commit [options]
    eggy push [options]
    eggy release [options]
    eggy production [options]
    eggy status [options]
    eggy sync [options]
    eggy hotfix <slug> [options]
    eggy rollback [vX.Y.Z] [options]
    eggy vercel [options]
    eggy coolify [options]
    eggy slack [options]
    eggy login | whoami | logout [options]
    eggy daemon <start|stop|status|list|register|unregister|run> [dir]
    eggy version [--short|--verbose|--doctor|--json]
    eggy help [command] [--all] [--json]
    eggy man [command] [--raw|--plain|--no-pager|--json]

DESCRIPTION
    eggy provisions and delivers GitHub repositories end-to-end with GitOps & security governance:
      1. Verifies git, gh, internet connectivity, GitHub API health, and auth scopes.
      2. Validates repository naming (max 100 chars; empty uses current directory name),
         checks availability on GitHub, and safely prepares the local folder.
      3. Creates an empty GitHub repository (auto_init: false), immediately hardens
         repository security & tag rulesets, then commits README.md via GitHub's
         Contents API ("chore: init commit" — automatically Verified by GitHub).
      4. Creates "dev" from "main" (or e.g. "master") and applies Branch Rulesets
         enforcing signed commits, merge-commit-only on "main", and squash-only on "dev".
      5. Auto-installs/attaches the Eggy GitHub App (default: eggysh), CodeRabbit
         (coderabbitai, Free plan), Codecov (codecov, Free plan), and optional Mergify.
      6. Opens Issue "feat: init feat", creates & links branch "feat/init-feat" from
         "dev", fetches & prunes locally, checks out "dev" -> "feat/init-feat", activates
         .githooks/pre-commit, and writes all Eggy scaffolding files.
      7. With 'eggy push', syncs latest "dev", commits & pushes the feature branch,
         opens a Draft PR, gates CI & Codecov on Draft, promotes to Ready for Review,
         gates CodeRabbit review, squash-merges into "dev", and prunes merged branches.

COMMANDS
    create [name|owner/name]   Interactive or flag-driven repository bootstrapper
    clone <owner/repo> [dir]   Clone an Eggy repository, check out 'feat/init-feat', & bootstrap 0600 .env
    init [options]             Adopt an existing brownfield or polyglot repo into Eggy governance
    task [type] ["<title>"]    Create/reuse 1:1 Issue & create-or-checkout '<type>/<slug>' from dev (release/v* & hotfix/v* accept fix/* only)
    commit [options]           Sync remote/local base branch, verify uncommitted files, stage, & commit with Eggy convention + diff description
    push [options]             Run 'eggy commit', push, open Draft PR, gate Codecov/CodeRabbit, squash-merge, & prune
    release [options]          Stage monotonic SemVer release branch 'release/v<ver>' -> Staging (stg) & gate checks/CodeRabbit
    production [options]       Promote staged release/hotfix into main via Signed Merge Commit, publish Signed Tag/Release, & deploy Production
    npm <trust|status|approve> Configure 1-time tokenless npmjs.com OIDC Trusted Publishing & inspect/approve staged releases
    status [options]           Show current branch, linked Issue, dev queue lock state, ahead/behind counts, & next SemVer tag
    sync [options]             Fetch & prune remotes/tags, fast-forward main & dev, prune merged branches, & carry uncommitted work
    hotfix <slug> [options]    Cut/sync hotfix/v<version> from main and check out fix/<slug> for signed squash delivery
    rollback [tag] [options]   Prepare a signed monotonic patch revert ('fix/rollback-to-<tag>') without force-pushing or deleting tags
    vercel [options]           Link Vercel Serverless project, sync Supabase/Neon + NestJS suite + 3rd-party APIs, & auto-open URL
    slack [options]            Auto-setup, provision, & scaffold Zero-PII Slack Operations Hub (24/8 channels, manifest, CI/webhook bridges, & secrets)
    coolify [options]          Provision & harden a self-hosted Coolify v4 VPS over Ed25519 SSH (Tailscale, Resend, R2)
    spaces | org | team | repo Manage Multi-Org, Multi-Team, & Multi-Repository workspaces and active repository context
    graph [options]            Render multi-lane Git Branch Graph (--gui warns available on Eggy desktop app)
    integrations <action>      Manage 12-category 3rd-Party Integrations Hub & encrypted 1-click Vercel env sync
    config <action>            Inspect, validate, simulate PR/OIDC policies, or sync .github/eggy.json
    monitoring | audit         Inspect Sentry/OTel health probes & signed Webhook / OIDC Token Mint audit logs
    notifications | chat       Manage Notification Center & Eggy AI Assistant readiness
    profile | billing | device Manage Profile, Social Auth, Passkeys, 2FA, Phone OTP, Billing, & Workstation Devices
    login | whoami | logout    Manage Eggy SaaS Cloud workstation authentication (~/.config/eggy/credentials.json)
    daemon <action>            Manage optional background local loopback IPC daemon for Eggy Desktop (v0.2.0+)
    version [options]          Display CLI SemVer version or local toolchain diagnostics (--verbose, --doctor, --json)
    help [command] [options]   Display help for a command, full manual (--all), or JSON catalog (--json)
    man [--raw]                Open manual page (or print raw troff source with --raw)

SEE ALSO
    Run 'eggy help --all', 'eggy help <command>', or 'eggy help --json' for complete flags, workflows, and defaults.

AUTHOR
    Muhammad Rendra (https://github.com/mnrendra)

COPYRIGHT
    Copyright (c) 2026 Eggy. Licensed under the MIT License.`
}

export function renderTopicManPage(canonicalCommand: string, topicHelpText: string): string {
  const upper = canonicalCommand.toUpperCase()
  const indentedBody = topicHelpText
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `    ${line}` : ''))
    .join('\n')
  return [
    `EGGY-${upper}(1)                  Eggy CLI Manual                 EGGY-${upper}(1)`,
    '',
    'NAME',
    `    eggy-${canonicalCommand} - Eggy CLI '${canonicalCommand}' subcommand manual`,
    '',
    'REFERENCE',
    indentedBody,
    '',
    'SEE ALSO',
    "    eggy(1), 'eggy man', 'eggy help --all'"
  ].join('\n')
}

export function displayManPage(options?: {
  raw?: boolean
  plain?: boolean
  json?: boolean
  topic?: string
  topicHelpText?: string
  env?: NodeJS.ProcessEnv
  isInteractiveTty?: boolean
  stdout?: (line: string) => void
}): number {
  const stdout = options?.stdout ?? ((line: string) => console.log(line))
  const manPath = resolveManPagePath()
  const topic = options?.topic?.trim() || null
  const renderedPlain =
    topic && options?.topicHelpText
      ? renderTopicManPage(topic, options.topicHelpText)
      : renderPlainManPage()

  if (options?.json) {
    stdout(
      JSON.stringify(
        {
          section: 1,
          title: topic ? `EGGY-${topic.toUpperCase()}(1)` : 'EGGY(1)',
          topic: topic ?? 'eggy',
          manPath,
          plainText: renderedPlain,
          ...(options.raw ? { rawTroff: readRawManPage().trimEnd() } : {})
        },
        null,
        2
      )
    )
    return 0
  }

  if (options?.raw) {
    stdout(readRawManPage().trimEnd())
    return 0
  }

  const isTty =
    options?.isInteractiveTty ?? Boolean(process.stdin.isTTY && process.stdout.isTTY)

  if (isTty && !options?.plain && !topic && manPath) {
    const res = spawnSync('man', [manPath], {
      stdio: 'inherit',
      env: buildCleanManPagerEnv(options?.env)
    })
    if (res.status === 0) {
      return 0
    }
  }

  stdout(renderedPlain)
  return 0
}
