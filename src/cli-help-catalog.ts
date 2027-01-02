/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CliError } from './auth.js'
import {
  AUDIT_HELP,
  BILLING_HELP,
  CHAT_HELP,
  CONFIG_HELP,
  DEVICE_HELP,
  GRAPH_HELP,
  INTEGRATIONS_HELP,
  MONITORING_HELP,
  NOTIFICATIONS_HELP,
  ORG_HELP,
  PROFILE_HELP,
  REPO_HELP,
  SPACES_HELP,
  TEAM_HELP
} from './commands/cloud.js'
import {
  DEFAULT_TASK_TYPES,
  isSupportedTaskType,
  resolveCandidateTaskConfig
} from './commands/task.js'
import { defaultExecRunner, type ExecRunner } from './git.js'
import type { GovernanceAccountMode } from './github.js'

export const ROOT_HELP = `Usage:
  eggy <command> [options]
  eggy task [<commit-convention>] ["<task-title>"] [--scope <scope-name>] [--desc "<description>"]

Setup & Governance Adoption:
  create [name|owner/name]   Create, protect, harden, and scaffold a new GitHub repository
  clone <owner/repo> [dir]   Clone an Eggy-governed repository, check out 'feat/init-feat', & bootstrap 0600 .env
  init [options]             Adopt an existing brownfield or polyglot repo (Node, Go, Rust, Python, JVM) into Eggy governance

Daily Governed Delivery:
  task [type] ["<title>"]    Create & assign Issue '<type>(<scope>): <title>', create '<type>/<slug>' from dev (or hotfix/release for fix), sync, & check out
  commit [options]           Sync remote/local base branch, verify uncommitted changes, stage, & commit with Eggy convention + diff description
  push [options]             Run 'eggy commit', push, open Draft PR, gate Codecov & CodeRabbit (or --async cloud handoff), & squash-merge
  watch <pr> [options]       Stream zero-token PR CI & Universal Multi-Reviewer checks until ready, blocked, or merged
  status [options]           Show current branch, linked Issue, dev queue lock state, ahead/behind counts, & next calculated SemVer tag
  sync [options]             Fetch & prune remotes/tags, fast-forward main & dev, prune merged local branches, & carry uncommitted work
  stash [action] [options]   Inspect, clean 100%-redundant stashes, apply/pop/drop, or promote a stash to a governed Issue+branch
  deps [action] [options]    Inspect, initialize, pool, check, rebase, & promote Dependabot pool PRs into dev (alias: dependabot)

Staging, Production & Recovery:
  release [options]          Calculate SemVer, confirm repo+version, cut linked 'release/v<ver>' -> Staging (stg), & gate checks/CodeRabbit
  production [options]       Merge staged 'release/v<ver>' (or 'hotfix') into main via Signed Merge Commit, publish Signed Tag/Release, & deploy Production
  hotfix <slug> [options]    Sync hotfix from main, create Issue 'fix: <summary>', and check out 'fix/<slug>' for signed squash delivery
  rollback [tag] [options]   Prepare a signed monotonic patch revert ('fix/rollback-<tag>') without force-pushing or deleting tags

Cloud & Self-Hosted Provisioning:
  vercel [options]           Link Vercel Serverless project, sync Supabase/Neon + NestJS Devtools/Observe/Mau + 3rd-party APIs, & auto-open URL
  coolify [options]          Provision & harden a self-hosted Coolify v4 VPS over Ed25519 SSH (Tailscale, Resend, R2, & auto-deploy on main release)
  slack [options]            Auto-setup, provision, & scaffold Zero-PII Slack Operations Hub (24/8 channels, manifest, CI/webhook bridges, & secrets)
  npm <trust|status|approve> Link 1-time tokenless npmjs.com OIDC Trusted Publishing for hands-free forever releases (zero manual /access setup)

Eggy Studio Workspaces, Graph, Config & Observability:
  spaces [options]           Show 2-level Repository Owner (Personal / Team) -> Repository hierarchy & active repo
  org [status] [options]     Inspect Self-Hosted Eggy Instance Organization metadata
  team <action> [options]    Manage Personal & Team Repository Owners (list, create, rename, invite, join, members, delete, sync-github)
  repo <action> [options]    Manage Repositories (<owner>/<repo>) & switch active Eggy Studio repository context
  graph [options]            Render multi-lane Git Branch Graph (--gui warns available on Eggy desktop app)
  integrations <action>      Manage 12-category 3rd-Party Integrations Hub & encrypted 1-click Vercel env sync
  config <action> [options]  Inspect, validate, simulate PR/OIDC policies, or sync .github/eggy.json
  monitoring <status|test>   Inspect Sentry/OpenTelemetry health probes or dispatch a synthetic test event
  audit [list] [options]     Inspect signed GitHub Webhook deliveries & OIDC Token Minting audit logs
  notifications <action>     List, mark read, test, or configure Notification Center preferences
  chat [prompt] [options]    Inspect Eggy AI Assistant models (interactive chat available on Eggy desktop app)
  profile <section>          Manage Profile, Social OAuth, Passkeys, 2FA, Multi-Channel Phone OTP, & @eggyshbot
  billing <action>           Inspect plan tier, workspace entitlements, or open billing upgrade URL
  device <list|revoke>       Inspect or revoke authorized CLI & Desktop workstation device sessions

Account, Daemon & Reference:
  login [options]            Sign in to Eggy SaaS Cloud (https://eggy.sh) via OAuth Device Code authorization
  whoami [options]           Show active Eggy SaaS Cloud session, workspace tier, and connected account
  logout [options]           Revoke local Eggy SaaS Cloud credentials (~/.config/eggy/credentials.json)
  daemon <action>            Manage background local IPC daemon (start, stop, status, register) — foundation for Eggy Desktop v0.2.0
  version [options]          Show CLI SemVer version or local toolchain diagnostics (--verbose, --doctor, --json)
  help [command] [options]   Show help for a command, full manual (--all), or machine-readable catalog (--json)
  man [--raw]                Open the Eggy CLI manual page

Task Conventions ('eggy task [commit-convention]'):
  feat, fix (default: dev | --hotfix | --release), security, perf, refactor, docs, build, ci, chore, test, style, revert

Lifecycle Quick-Start:
  eggy create my-app  ->  eggy task feat "user login"  ->  eggy commit  ->  eggy push  ->  eggy release  ->  eggy production

Global Options:
  -C, --cwd <dir>            Run as if started in <dir> (like 'git -C <dir>')
  -h, --help                 Show help
  -v, --version              Show CLI version

Documentation:
  https://docs.eggy.sh (Guides, CLI Reference, GitOps Action, & 4-Stage Distribution)
`

export const CREATE_HELP = `Usage:
  eggy create [name|owner/name] [options]

Description:
  End-to-end interactive (or flag-driven) GitHub repository bootstrapper:
    1. Verifies git, gh, internet connection, GitHub API health, and auth scopes.
    2. Checks repository name availability (max 100 chars; empty uses current directory
       name) and prepares local directory ("." or new folder).
    3. Creates an empty GitHub repo (auto_init: false), immediately locks repository
       security settings & tag rulesets, then commits README.md via GitHub's Contents
       API ("chore: init commit" — automatically Verified/signed by GitHub).
    4. Creates "dev" from "main" (or e.g. "master") and applies Branch Rulesets
       enforcing signed commits, merge-commit-only on main, and squash-only on dev/hotfix.
    5. Auto-installs/attaches Eggy (default: eggy), CodeRabbit (coderabbitai, Free plan),
       Codecov (codecov, Free plan), and optional Mergify onto the repo.
    6. Creates Issue "feat: init scaff" + branch "feat/init-scaff" from "dev",
       commits & squash-merges runnable scaffolding into "dev", then opens Issue
       "feat: init feat" and checks out linked branch "feat/init-feat" ready for coding.

Options:
  --dir <path>                 Local target directory ("." for current dir, default: <repo>)
  -d, --description <text>     Repository description (default: "Created by Eggy.")
  --public                     Set visibility to public (default)
  --private                    Set visibility to private
  --homepage <url>             Repository homepage URL (http:// or https://)
  --hash <sha-1|sha-256>       Local Git hash algorithm (default: sha-1)
  --license <spdx|none>        Initial license: MIT, Apache-2.0, ISC, BSD-3-Clause, MPL-2.0, GPL-3.0, Unlicense, none (default: MIT)
  --main-branch <name>         Main branch name, e.g. main or master (default: main)
  --dev-branch <name>          Development branch name, e.g. dev or development (default: dev)
  --commit-message <text>      Initial Verified commit title (default: "chore: init commit")
  --commit-description <text>  Initial Verified commit body (default: "Initial commit.")
  --account-type <mode>        Ruleset preset: personal or organization
  --bot-reviewer <app-slug>    Optional GitHub App bot reviewer override (e.g. coderabbit)
  --eggy <slug|none>           Eggy GitHub App to auto-install (default: eggysh)
  --reviewer <provider|csv>    AI PR reviewer(s): coderabbit,copilot,gemini,codex,claude,cursor,qodo,greptile,sourcery,none (default: coderabbit)
  --reviewer-plan <free|pro>   CodeRabbit plan tier (default: free)
  --[no-]reviewer-drafts       Auto-review Draft PRs before Ready for Review (default: false)
  --[no-]coderabbit-cli        Enable/disable local CodeRabbit CLI review pre-push probe (default: off)
  --tester <codecov|none>      Automated test coverage app (default: codecov)
  --tester-plan <free|pro>     Codecov plan tier (default: free)
  --merger <builtin|mergify|none> Automated squash merger (default: builtin)
  --merger-plan <free|pro>     Mergify plan tier when --merger mergify (default: free)
  --gitops-mode <app|actions>  Scaffolding mode: app (default with --eggy) or actions (default with --eggy none)
  --eggy-preset <eBase62>      Apply a 9-character Base62 Eggy Preset-Token (e.g. eWcaxXOyy) from https://eggy.sh/create (alias: --preset)
  --broker-url <https://...>   Override Eggy Cloud / OIDC broker origin URL (default: https://api.eggy.sh)
  --print-preset               Compute & print the ultra-short Eggy Preset-Token for the given flags and exit
  --project-type <type>        Project type: fullstack (default), frontend, backend, mobile, desktop, cli, npm-library, docker, github-app, github-action, or custom
  --custom-layers <csv>        Layers when --project-type custom: web,backend,mobile,desktop,package,docker,github-app,github-action,custom
  --languages <csv>            Built-in programming languages (typescript,javascript,go,rust,python,java,kotlin,swift,dart,csharp,php,ruby,cpp)
  --custom-languages <csv>     Custom polyglot language labels when 'custom' layer is enabled
  --web-framework <tpl>        Web framework: next (default), start, vite, react-router, laravel, astro
  --[no-]use-shadcn            Enable/disable shadcn/ui design system layer (default: true)
  --[no-]use-tailwind          Enable/disable Tailwind CSS v4 layer (default: true)
  --[no-]use-nestjs            Enable/disable NestJS 11 backend layer (default: true)
  --mobile-framework <fw>      Mobile framework: expo (default), flutter, ionic, native
  --mobile-platforms <target>  Mobile target platforms: both (default), android, ios
  --desktop-framework <fw>     Desktop framework: tauri (default), electron, neutralinojs, native
  --shell-mode <mode>          Mobile/Desktop UI shell mode: webview (default) or native
  --bundle-id <reverse-dns>    Mobile App Bundle ID / Package Name (e.g. com.myteam.myapp)
  --apple-team-id <10-char>    10-char Apple Developer Team ID for iOS TestFlight / App Store
  --ios-app-store-id <digits>  Numeric Apple App Store Connect App ID
  --play-track <track>         Android Play Store track: internal-until-v1 (default), internal, closed-alpha, open-beta, production
  --ios-track <track>          iOS release track: testflight-until-v1 (default), testflight-internal, testflight-external, app-store-production
  --play-store-url <https>     Public Google Play Store listing URL (https://)
  --desktop-app-id <rev-dns>   Desktop App Bundle Identifier (e.g. com.myteam.myapp)
  --desktop-os <target>        Desktop OS build matrix: all (default), macos-windows, macos, windows, linux
  --download-url <https>       Desktop direct download page URL (e.g. https://<domain>/download)
  --[no-]mac-app-store         Enable/disable Apple Mac App Store & Notarization channel
  --[no-]microsoft-store       Enable/disable Microsoft Store WinGet/MSIX channel
  --[no-]homebrew-tap          Enable/disable Homebrew Cask SHA-256 formula generation
  --npm-registry <target>      NPM registry target: npmjs-and-github (default), npmjs, github-packages
  --npm-package-name <name>    Override published NPM package name (e.g. @scope/pkg)
  --docker-registry <target>   Container registry target: dockerhub-and-ghcr (default), ghcr, dockerhub
  --docker-namespace <ns/img>  Override Docker Hub image namespace (e.g. myorg/myservice)
  --docker-runtime <runtime>   OCI base runtime: node24-alpine (default), go-distroless, rust-distroless, python312-slim, custom-dockerfile
  --docker-platforms <arch>    OCI multi-arch build matrix: linux/amd64,linux/arm64 (default), linux/amd64, linux/arm64
  --marketplace-category <cat> Primary GitHub Marketplace category (default: continuous-integration)
  --marketplace-secondary-category <cat|none> Secondary GitHub Marketplace category (default: security)
  --marketplace-icon <path>    Custom square SVG, PNG, or WebP icon file (<= 256 KiB) committed to assets/marketplace-icon.*
  --action-icon <feather-icon> Official action.yml branding icon (default: send)
  --action-color <color>       Official action.yml badge color: red (default), purple, blue, green, orange, yellow, gray-dark, white
  --app-permissions <preset>   GitHub App manifest permission preset: checks-and-prs (default), gitops-release, read-only-auditor
  --app-events <csv>           GitHub App subscribed webhook events (default: pull_request,issue_comment,push,release)
  --[no-]floating-action-tags  Sync Verified signed floating v1 & v1.0 annotated tags via Git Data API (default: true)
  --default-theme <dark|light> Initial UI theme mode (default: dark; alias: --shadcn-default-theme)
  --preview-ui                 Request interactive Live Design System preview (available on Eggy desktop app)
  --add-db <engine[:orm[:prov]]> Add additional database engine (repeatable, e.g. redis:ioredis:upstash-redis, mongodb:prisma:mongodb-atlas)
  --prod-subdomain <mode>      Production hostname mode: root (default), app, www, or custom prefix
  --stg-subdomain <prefix|none> Staging subdomain prefix (default: stg; 'none' disables)
  --hotfix-subdomain <pre|none> Hotfix subdomain prefix (default: hot; 'none' or --no-hotfix-subdomain disables)
  --dev-subdomain <prefix|none> Development subdomain prefix (default: dev; 'none' disables)
  --[no-]api-subdomain         Enable/disable dedicated api.<domain> subdomain (default: true when backend enabled)
  --[no-]backoffice-subdomain  Enable/disable dedicated backoffice.<domain> subdomain (default: true for fullstack web+backend, false otherwise)
  --[no-]coolify-subdomain     Enable/disable coolify.<domain> dashboard subdomain (default: true on coolify)
  --subdomains <csv>           Additional custom subdomains (e.g. docs,cdn,status,webhooks)
  --surfaces <csv>             Active app surfaces: landing,auth,dashboard,profile,cookie-dialog,backoffice (or all/none)
  --[no-]surface-landing       Enable/disable Landing Page surface (default: true)
  --[no-]surface-auth          Enable/disable Auth (/login & /signup) surface (default: true)
  --[no-]surface-dashboard     Enable/disable Dashboard Shell surface (default: true)
  --[no-]surface-profile       Enable/disable User Profile & Security surface (default: true)
  --[no-]surface-cookie-dialog Enable/disable non-blocking Cookie Consent surface (default: true)
  --[no-]surface-backoffice    Enable/disable VPN-only Backoffice app (apps/backoffice, alias: --[no-]backoffice; default: true for fullstack web+backend, false otherwise)
  --[no-]backoffice            Alias for --[no-]surface-backoffice (scaffolds apps/backoffice with Passkey-primary + Google + Password login)
  --social-auth <csv>          Select up to 3 Social OAuth providers (e.g. github,google,apple or none)
  --[no-]auth-password-reset   Enable/disable self-service forgot/reset password flow (default: true)
  --[no-]notif-in-app          Enable/disable In-App Notification Center (default: true)
  --[no-]notif-web-push        Enable/disable Browser Web Push VAPID notifications (default: true)
  --[no-]notif-email           Enable/disable Transactional Email notifications (default: true)
  --[no-]notif-desktop-ipc     Enable/disable Desktop native OS tray notifications IPC (default: false)
  --notif-transport <mode>     Realtime transport: sse-builtin (default), ably, pusher, supabase-realtime
  --payment-gateways <csv>     Multi-select payment gateways (default: none; xendit,midtrans,doku,stripe,polar,lemonsqueezy,paddle,paypal)
  --ai-model <id>              Initial AI prompt recommended model (gemini-3.1-pro, gemini-3-flash, claude-opus-4-6, claude-sonnet-4-6, gpt-5.4)
  --thinking-level <level>     Initial AI prompt thinking level: low, medium, high (default), max
  --ai-prompt <text|@file>     Initial AI product prompt saved to eggy/INITIAL_AI_PROMPT.md
  --execute-ai-prompt          Request autonomous AI agent build execution (available on Eggy desktop app)
  --deployment <method>        Deployment method: vercel (default, auto-runs 'eggy vercel'), coolify (auto-runs 'eggy coolify'), mau, or none
  --[no-]vercel-dedupe-builds  Disable duplicate native Vercel Git builds so vercel-deploy.yml orchestrates single builds (default: false)
  --coolify-provider <cloud>   Cloud provider when --deployment coolify (google-cloud, aws, digitalocean, azure, hetzner, custom-server)
  --coolify-host <ip|fqdn>     Target Linux VPS IP/FQDN when --deployment coolify (pass TAILSCALE_AUTH_KEY via env or prompt)
  --coolify-user <username>    SSH user when --deployment coolify (default: root)
  --coolify-port <1..65535>    SSH port when --deployment coolify (default: 22)
  --coolify-ssh-key <path>     SSH private key path when --deployment coolify
  --coolify-generate-ssh-key   Auto-generate dedicated 0600 Ed25519 SSH keypair when --deployment coolify
  --provision-vm               Auto-provision a new Linux cloud VM when --deployment coolify
  --domain <fqdn>              Optional custom domain (auto-maps <domain>, stg.<domain>, & dev.<domain>)
  --phone <e164>               Optional phone number for WhatsApp & SMS Gateway setup (+62 -> Zenziva, Global -> Twilio)
  --skip-install               Skip automatic local pnpm install during repository creation
  --async                      Hand off initial Draft PR CI/CodeRabbit/Squash-Merge to Eggy Cloud in background and check out feat/init-feat immediately
  --bot-assignee <login>       Optional GitHub bot account login to assign automated init issues to
  --shadcn-preset <token>      Official shadcn Base62 preset token or style name (default: b44FiwNyC)
  --shadcn-style <style>       Official shadcn style: nova, vega, maia (default), lyra, mira, luma, sera, rhea
  --shadcn-base <base>         Official shadcn base: base (default), radix, aria, ui-sdk
  --shadcn-base-color <color>  Official shadcn base color: neutral (default), stone, zinc, gray, mauve, olive, mist, taupe
  --shadcn-theme <color>       Official shadcn theme color (default: pink)
  --shadcn-chart-color <color> Official shadcn chart color (default: pink)
  --shadcn-heading <font>      Official shadcn heading font or inherit (default: outfit)
  --shadcn-font <font>         Official shadcn body font (default: outfit)
  --shadcn-icon-library <lib>  Official shadcn icon library: lucide (default), hugeicons, tabler, phosphor, remixicon
  --shadcn-radius <radius>     Official shadcn radius: default, none, small, medium, large
  --shadcn-menu-color <mode>   Official shadcn menu: default, inverted, default-translucent, inverted-translucent
  --shadcn-menu-accent <mode>  Official shadcn menu accent: subtle (default), bold
  --shadcn-template <tpl>      Official shadcn template: next (default), start, vite, react-router, laravel, astro
  --[no-]shadcn-monorepo       Enable/disable frontend monorepo layout (default: true)
  --[no-]shadcn-pointer        Enable/disable pointer cursor on buttons (default: true)
  --[no-]shadcn-rtl            Enable/disable RTL support (default: false)
  --backend-database <engine>  Backend database: postgres (default), mysql, sqlite, mongodb, cockroachdb, sqlserver, none
  --backend-orm <orm>          Backend ORM: prisma (default), typeorm, drizzle, mongoose, none
  --backend-db-provider <host> Database host: supabase (default), neon, mongodb-atlas, railway, rds, cloud-sql, self-hosted, none
  --backend-deployment <cloud> Deployment target: vercel (default), mau (Official NestJS Cloud), or coolify (self-hosted VPS)
  --[no-]backend-monorepo      Enable/disable NestJS monorepo mode (default: true)
  --[no-]backend-strict        Enable/disable NestJS strict TypeScript preset (default: true)
  --[no-]nestjs-devtools       Enable/disable Official NestJS Devtools (@nestjs/devtools-integration)
  --[no-]nestjs-observe        Enable/disable Official NestJS Observe runtime route & DI diagnostics
  --[no-]nestjs-mau            Enable/disable Official NestJS Mau Managed Cloud API configuration
  --[no-]auth                  Enable/disable Authentication scaffolding preset (default: true for app projects)
  --[no-]auth-credentials      Enable/disable manual password credentials (default: true)
  --[no-]auth-username         Enable/disable username sign-in alongside email (default: true)
  --[no-]auth-google           Enable/disable Google OAuth 2.0 / OIDC sign-in (default: true)
  --[no-]auth-apple            Enable/disable Sign in with Apple OIDC + PKCE on Apple User-Agents (default: true)
  --[no-]auth-microsoft        Enable/disable Microsoft OIDC + PKCE on Microsoft/Windows User-Agents (default: true)
  --[no-]auth-meta             Enable/disable Meta (Facebook) OAuth 2.0 sign-in (default: false)
  --[no-]auth-github           Enable/disable GitHub OAuth 2.0 + PKCE sign-in (default: false)
  --[no-]auth-gitlab           Enable/disable GitLab OAuth 2.0 + PKCE sign-in (default: false)
  --[no-]auth-bitbucket        Enable/disable Atlassian Bitbucket OAuth 2.0 sign-in (default: false)
  --[no-]auth-linkedin         Enable/disable LinkedIn OpenID Connect sign-in (default: false)
  --[no-]auth-slack            Enable/disable Sign in with Slack OpenID Connect (default: false)
  --[no-]auth-discord          Enable/disable Discord OAuth 2.0 sign-in (default: false)
  --[no-]auth-x                Enable/disable X (Twitter) OAuth 2.0 + PKCE sign-in (default: false)
  --[no-]auth-amazon           Enable/disable Login with Amazon OAuth 2.0 sign-in (default: false)
  --[no-]auth-figma            Enable/disable Figma OAuth 2.0 sign-in (default: false)
  --[no-]auth-vercel           Enable/disable Sign in with Vercel OIDC + PKCE (default: false)
  --[no-]auth-passkeys         Enable/disable WebAuthn / FIDO2 Passkeys sign-in & step-up (default: true)
  --[no-]auth-mfa              Enable/disable Profile RFC 6238 Authenticator App MFA + 6-digit auto-verify (default: true)
  --email-provider <provider>  Email template preset: resend (default for app projects) or none
  --email-plan <plan>          Resend plan preset: free (default, 3,000/mo) or pro
  --[no-]email-outbound        Enable/disable Resend outbound sending template (default: true)
  --[no-]email-inbound         Enable/disable Resend inbound Svix webhook receiver (default: true)
  --monitoring-provider <prov> Monitoring preset: sentry (Sentry Free Plan + OTel), otel, or none (default: none)
  --monitoring <prov>          Alias for --monitoring-provider
  --monitoring-plan <plan>     Sentry plan preset: free (default, 5,000 errors/mo) or team
  --[no-]monitoring-tracing    Enable/disable W3C OpenTelemetry traceparent tracing (default: true)
  --[no-]monitoring-uptime     Enable/disable /api/health uptime probe scaffolding (default: true)
  --bot-protection <provider>  Anti-bot preset: turnstile (Cloudflare Turnstile) or none
  --uptime-provider <provider> Uptime & status page preset: betterstack (Free), checkly, or none
  --analytics-provider <prov>  Zero-PII analytics preset: posthog (Free 1M/mo), vercel, plausible, or none
  --cache-provider <provider>  Serverless Redis preset: upstash-redis (Free 10k/day) or none
  --queue-provider <provider>  Durable background jobs preset: inngest (Free), qstash, triggerdev, or none
  --billing-provider <prov>    Global SaaS billing preset: polar (MoR), stripe, lemonsqueezy, or none
  --storage-provider <prov>    Object storage preset: cloudflare-r2 (zero-egress S3), supabase-storage, uploadthing, or none
  --e2e-provider <provider>    E2E browser testing preset: playwright (Open Source) or none
  --ai-provider <provider>     AI Foundation Model preset: gemini (gemini-4-hydrogen), claude, chatgpt, or none
  --messaging-provider <prov>  Team ChatOps preset: slack, discord, telegram, or none (default: none)
  --slack                      Opt-in: auto-run 'eggy slack' setup & provisioning after scaffolding (default: off)
  --slack-preset <full|compact> Slack channel topology when --slack is enabled (default: full)
  --slack-prefix <slug>        Optional channel prefix override when --slack is enabled (default: unprefixed)
  --slack-on-conflict <mode>   Existing channel collision policy: prefix-conflict (default), reuse, or prefix-all
  --pm-provider <provider>     Project Management preset: linear, notion, clickup, jira, or none
  --container-registry <prov>  Container Registry preset: docker (Docker Hub) or none
  --whatsapp-gateway <prov>    WhatsApp Gateway preset: meta-cloud (Meta Direct), twilio-whatsapp, custom-webhook, or none
  --telegram-gateway <prov>    Telegram Gateway preset: telegram-bot (@BotFather — Default), telegram-gateway (Phone OTP), custom-webhook, or none
  --sms-gateway <provider>     Free-First SMS Gateway: twilio (Default Global >200 countries), zenziva (Default Indonesia +62), telnyx, vonage, aws-sms, custom-webhook (Custom BYO), or none
  --messaging-routing <mode>   Channel routing: geo-smart (default), whatsapp-first, or sms-first
  -y, --yes                    Accept default values for unspecified prompts
  --json                       Output structured JSON result
  --dry-run                    Preview empty GitHub repository creation payload & architecture plan only
  --timeout-ms <ms>            HTTP timeout in milliseconds (default: 15000)
  -h, --help                   Show this help message

Examples:
  eggy create my-saas-app
  eggy create my-org/my-saas-app --project-type fullstack --domain acme.io --yes
  eggy create my-cli --project-type cli --dry-run
`

export const COMMIT_HELP = `Usage:
  eggy commit [options] ["<summary>" | <file>...]

Description:
  Governed local staging, remote-first base-branch sync, fast uncommitted file
  verification, secret/BiDi/symlink/gitlink protection, and automatic Eggy
  Conventional Commit + code-change description generation (without pushing):
    1. Rejects detached HEAD or direct commits on protected branches (<main-branch>,
       <dev-branch>, release/*, hotfix/*) with a 1-command '--carry' rescue hint,
       and verifies '<type>/<slug>' branch governance.
    2. Syncs latest base branch first — prioritizing remote 'origin/<base-branch>'
       (falling back to local '<base-branch>' when offline) — and fails closed on
       unresolved Git conflict markers ('<<<<<<< / ======= / >>>>>>>').
    3. Runs fast incremental checks on uncommitted files (JSON/JS AST syntax, plus
       trust-gated cross-platform '--check' TypeScript/ESLint/targeted unit tests)
       and local governance verifiers without redundant pre-commit hook re-runs.
    4. Stages changes ('git add -A', '--staged', '--tracked', or specific '<file>...'
       paths), scans NUL-delimited staged paths/content for secrets, 50 MiB limits,
       symlink escapes, orphan nested '.git' gitlinks, and Trojan Source BiDi chars,
       and commits using Eggy's commit convention ('<type>[(<scope>)]: <summary>' —
       inheriting task scope when relevant or omitting unrelated scope; auto-prefixing
       plain '-m' summaries; differentiating consecutive branch commits) plus an
       auto-generated code-change description.

Options:
  -t, --title <summary>        Explicit Conventional Commit header or plain summary (auto-prefixed with branch type)
  -m, --message <summary>      Alias for --title
  -d, --desc <text>            Explicit multi-line commit body description (default: auto-summarized from staged diff)
      --description <text>     Alias for --desc
  -s, --scope <scope-name>     Explicit Conventional Commit scope override
      --no-scope               Omit Conventional Commit scope even when task branch has a scope
  -b, --breaking               Mark commit as a Conventional Commits 1.0.0 breaking change ('!' + BREAKING CHANGE footer)
      --ai                     Synthesize commit summary & description via configured AI provider (with multi-key failover & global secret redaction)
      --staged                 Commit only pre-staged Git index files instead of running 'git add -A'
  -u, --tracked                Stage & commit only modified/deleted tracked files ('git add -u'), leaving untracked files untouched
  -f, --file <path>            Stage & commit only the specified repository file/path (repeatable)
      --check                  Run incremental TypeScript, ESLint, & targeted unit tests on uncommitted files before committing
      --skip-verify            Skip fast local governance & syntax verifier checks before committing
      --no-sync                Skip fetching/merging latest base branch before committing
      --allow-empty            Allow creating an empty checkpoint commit when no files changed
      --set-task-title         Persist explicit --title as the branch's canonical PR/Squash task title (must match branch '<type>/')
      --base <name>            Target base branch override (auto-detected from branch.<name>.eggyBase or dev)
      --hotfix                 Target the configured hotfix branch (requires a 'fix/<slug>' work branch)
      --dev-branch <name>      Target integration branch override (default: from .github/eggy.json or dev)
  -C, --cwd <dir>              Run as if started in <dir> (like 'git -C <dir>')
      --repo <owner/repo>      Explicit GitHub repository override (default: inferred from origin)
      --dry-run                Preview resolved commit title, auto-generated description, scope decision, & files without committing
  -y, --yes                    Non-interactive flag (accepted for CI/script parity)
      --json                   Output structured JSON result
  -h, --help                   Show this help message

Examples:
  eggy commit
  eggy commit --check
  eggy commit -m "implement passkey session rotation"
  eggy commit --tracked --check
  eggy commit src/auth/pkce.ts test/auth.test.ts
  eggy commit --staged --desc "Refactor OAuth PKCE verifier and add replay unit tests"
  eggy commit --dry-run
`

export const PUSH_HELP = `Usage:
  eggy push [options]

Description:
  End-to-end automated branch delivery, Draft PR verification, CodeRabbit review,
  Squash & Merge into dev, and local/remote branch cleanup:
    1. Executes 'eggy commit' first — failing closed on unresolved conflicts,
       syncing latest 'origin/<dev-branch>', running fast governance verifiers,
       guarding against secrets/BiDi/symlinks/gitlinks, and committing local changes
       with Eggy Conventional Commit header + code-change description (or keeping
       existing ahead commits when working tree is already clean).
    2. Pushes the up-to-date branch to origin, resolves/updates or auto-creates a
       matching Issue (PR Title = First Commit Title = Issue Title), opens/updates a
       Draft PR targeting <dev-branch>, and assigns the committing user.
    3. Waits while Draft for CI & Codecov checks with live progress heartbeats; stops
       with an actionable report if tests fail so you can fix locally and re-run 'eggy push'.
    4. Promotes Draft PR to Ready for Review and requests CodeRabbit review; stops
       with file/line findings if changes are requested or review threads remain open.
    5. Squash-merges into <dev-branch>, deletes the merged remote branch, checks out
       <dev-branch> locally, runs 'git fetch --all --prune', safely deletes stale local
       branches (preserving any with unmerged commits), and pulls latest <dev-branch>.

Options:
  -C, --cwd <dir>              Run as if started in <dir> (like 'git -C <dir>')
  --repo <owner/repo>          Explicit GitHub repository override (default: inferred from origin)
  --base <name>                Target base branch override (e.g. dev or hotfix; auto-detected from branch.<name>.eggyBase)
  --hotfix                     Target the configured hotfix branch (requires a 'fix/<slug>' work branch)
  --dev-branch <name>          Target integration branch override (default: from .github/eggy.json or dev)
  -t, --title <summary>        Override Conventional Commit / Issue / PR / Squash title for current branch
  -m, --message <summary>      Alias for --title
  -d, --desc <text>            Explicit multi-line commit body description when committing local changes
      --description <text>     Alias for --desc
  -s, --scope <scope-name>     Explicit Conventional Commit scope override
      --no-scope               Omit Conventional Commit scope
  -b, --breaking               Mark commit/PR as a Conventional Commits 1.0.0 breaking change ('!')
      --ai                     Synthesize commit summary & description from scrubbed staged diff when AI API key is set
      --staged                 Commit only pre-staged Git index files instead of staging all working-tree changes
  -u, --tracked                Commit only modified/deleted tracked files ('git add -u'), leaving untracked files untouched
  -f, --file <path>            Commit only the specified repository file/path (repeatable)
      --check                  Run incremental TypeScript, ESLint, & targeted unit tests on uncommitted files before pushing
      --skip-verify            Skip fast local governance verifier scripts (scripts/verify-*.mjs) before pushing
      --next <type/slug>       Automatically check out a fresh local work branch after squash-merging
      --draft-only             Commit, push, and open/update Draft PR without waiting for checks or merging
      --ready-only             Gate CI/Codecov & CodeRabbit and mark Ready for Review without auto-merging (ideal for org human review)
      --async                  Commit, push, open/update Draft PR, and return immediately while Eggy Cloud Auto-Merge completes in background
      --dry-run                Validate branch governance, local conflicts, and planned PR/Squash title without committing or calling network APIs
      --[no-]create-issue      Auto-create matching Issue when none exists (default: true)
      --wait-timeout-ms <ms>   Max wait time per CI/review gate in milliseconds (default: 900000)
      --poll-interval-ms <ms>  Polling interval in milliseconds (default: 5000)
      --timeout-ms <ms>        Per-request HTTP timeout in milliseconds (default: 15000)
  -y, --yes                    Non-interactive flag (accepted for CI/script parity)
      --json                   Output structured JSON result
  -h, --help                   Show this help message

Examples:
  eggy push
  eggy push --check
  eggy push --async
  eggy push --staged --ready-only
  eggy push --dry-run
`

export const HOTFIX_HELP = `Usage:
  eggy hotfix <slug|fix/slug> [options]

Description:
  Prepare an isolated, GitHub-signed production hotfix workflow without requiring
  local GPG/SSH commit signing:
    1. Resolves the latest Verified commit on <main-branch> and creates or
       fast-forwards remote <hotfix-branch> to match <main-branch>.
    2. Finds or auto-creates & assigns Issue 'fix: <summary>' and creates linked
       branch 'fix/<slug>' from <hotfix-branch>.
    3. Fetches locally, checks out 'fix/<slug>', locks local <hotfix-branch>
       against local merges, and sets 'branch.fix/<slug>.eggyBase = <hotfix-branch>'.
    4. After coding your fix locally (even with unsigned local commits), run
       'eggy push' to Squash & Merge 'fix/<slug> -> <hotfix-branch>' (signed as
       Verified by GitHub), then promote '<hotfix-branch> -> <main-branch>' via
       'eggy production --hotfix' (which automatically syncs 100% of <main-branch>
       commit hashes back into <dev-branch>).

Options:
  --repo <owner/repo>          Explicit GitHub repository override (default: inferred from origin)
  --main-branch <name>         Release branch override (default: from .github/eggy.json or main)
  --hotfix-branch <name>       Hotfix staging branch override (default: from .github/eggy.json or hotfix)
  --[no-]create-issue          Auto-create matching 'fix: <summary>' Issue (default: true)
  -d, --desc <text>            Custom incident summary text for the created hotfix Issue
  --carry                      Auto-stash uncommitted local work and re-apply onto 'fix/<slug>'
  --allow-stacked              Allow branching onto <hotfix-branch> when unreleased hotfix commits already exist
  --dry-run                    Preview hotfix branch & Issue plan locally without calling GitHub APIs
  --timeout-ms <ms>            Per-request HTTP timeout in milliseconds (default: 15000)
  -y, --yes                    Non-interactive flag (accepted for CI/script parity)
  --json                       Output structured JSON result
  -h, --help                   Show this help message

Examples:
  eggy hotfix auth-token-leak
  eggy hotfix auth-token-leak --desc "Patch expired JWT clock-skew check" --carry
  eggy hotfix auth-token-leak --dry-run
  eggy task fix "auth token leak" --hotfix
`

export const TASK_HELP = `Usage:
  eggy task [<commit-convention>] ["<task-title>"] [--scope <scope-name>] [--desc <description|file|@file>] [options]
  eggy task

Examples:
  eggy task
  eggy task feat "init aut" --scope auth --desc "Bootstrap authentication module"
  eggy task fix "resolve token expiry check" --desc "Ensure clock skew tolerance is bounded"
  eggy task fix "urgent auth patch" --hotfix --desc "Hotfix token signature regression from main"
  eggy task fix "resolve uat checkout edge case" --release --desc "Patch active staging release/v* branch"
  eggy task chore "update github workflows" --desc ./docs/workflow-notes.md

Task Types ([commit-convention]):
  ${DEFAULT_TASK_TYPES.join(', ')} (or custom 'allowedTypes' in .github/eggy.json)
  Interactive 'eggy task' presents a selection menu including 'feat', 'fix', 'fix --hotfix', 'fix --release', 'chore', etc.

Description:
  Start a governed work task in 10 automated steps:
    1. Fails closed with a resolve-conflict error if local Git conflicts exist.
    2. Auto-stashes any uncommitted local changes ('git stash push --include-untracked').
    3. Checks out the target base branch locally (<dev-branch> by default; <hotfix-branch> for
       'eggy task fix --hotfix'; active 'release/v*' branch for 'eggy task fix --release').
    4. Creates a new GitHub Issue titled '<type>(<scope>): <task-title>' (or
       '<type>: <task-title>') using --desc (inline text or external file path).
    5. Assigns the newly created Issue to its creator.
    6. Creates linked branch '<type>/<scope>/<task-slug>' (or '<type>/<task-slug>'
       without --scope) on GitHub from the target base branch, strictly linked to the
       created Issue (Issue = Commit = Branch).
    7. Runs 'git fetch --all --prune' and 'git pull --all --prune --ff-only'.
    8. Verifies local base branch matches 'origin/<base>' and the new branch is fetched.
    9. Deletes stale local branches whose remote tracking branches were deleted on remote.
   10. Checks out the created branch ready for coding and 'eggy push'.

Options:
  -s, --scope <scope-name>     Optional Conventional Commit scope (lowercase a-z, 0-9, and '-'; max 32 chars)
  -b, --breaking               Mark task as a Conventional Commits 1.0.0 breaking change ('<type>!' & '<type>-breaking/...')
      --hotfix                 ('eggy task fix' only) Create 'fix/*' branch from <hotfix-branch> instead of <dev-branch>
      --release [vX.Y.Z]       ('eggy task fix' only) Create 'fix/*' branch from active 'release/v*' branch instead of <dev-branch>
      --release-branch <name>  ('eggy task fix' only) Explicit 'release/v<semver>' branch target
      --cherry-pick <shas>     [NOT RECOMMENDED] ('eggy task fix --release|--hotfix' only) Backport specific non-breaking 'fix' commit SHA(s) via governed 'fix/*' PR
      --carry                  Automatically re-apply stashed local changes onto the newly checked-out branch (default: true)
      --no-carry               Keep uncommitted changes stashed without re-applying
      --pop-stash              Alias for --carry
      --offline                Create governed local '<type>/<slug>' branch offline and defer 1:1 Issue creation until first online 'eggy push'
  -d, --desc <text|file|@file> Optional Issue description text or path to an external Markdown/text file
      --description <value>    Alias for --desc
      --desc-file <path>       Explicitly read Issue description from an external file path
      --repo <owner/repo>      Explicit GitHub repository override (default: inferred from origin)
      --dev-branch <name>      Development branch override (default: from .github/eggy.json or dev)
      --dry-run                Preview validated Issue title, linked branch name, and base target without calling GitHub APIs
      --timeout-ms <ms>        Per-request HTTP timeout in milliseconds (default: 15000)
  -y, --yes                    Non-interactive flag (accepted for CI/script parity)
      --json                   Output structured JSON result
  -h, --help                   Show this help message
`

export const RELEASE_HELP = `Usage:
  eggy release [options]

Description:
  End-to-end Semantic Versioning & Staging (stg) release preparation:
    1. Calculates the next monotonic SemVer 2.0 tag from commits ahead of <main-branch>
       (--breaking / '!' -> Major, 'feat:' -> Minor, any other commit including
       'fix:', 'chore:', 'docs:' -> Patch; initial release defaults to v0.1.0 or v1.0.0)
       and prints a complete Release Plan preview.
    2. Prompts you to re-type '<owner>/<repo> v<version>' to confirm (or verifies
       '--confirm <owner>/<repo>@v<version>' in one command, failing closed on mismatch).
    3. Creates & assigns Issue 'release: v<version>', creates direct temporary branch
       'release/v<version>' from latest <dev-branch> (auto-deploying Staging 'stg'),
       and opens a Draft PR targeting <main-branch>.
    4. Waits for Draft CI & Codecov checks, promotes to Ready for Review, gates
       CodeRabbit & peer review, and pauses ready on Staging ('stg') so you can verify
       UAT ('eggy task fix "<title>" --release && eggy push' if needed) before running
       'eggy production' to ship to <main-branch> & Production (or pass '--merge' to
       merge into <main-branch> in one command).

Options:
  -b, --breaking, --major      Increment Major version (e.g. v0.1.0 -> v1.0.0 or v1.2.3 -> v2.0.0)
      --minor                  Force at least a Minor version increment
      --prerelease <channel>   Publish pre-release tag channel: alpha, beta, or rc
      --version <vX.Y.Z>       Explicit SemVer target (must be strictly higher than latest tag)
      --confirm <token>        One-line confirmation bypass ('<owner>/<repo>@v<version>' or 'v<version>')
  -y, --yes                    Auto-confirm calculated SemVer release version (CI/non-interactive parity)
      --domain <fqdn>          Optional custom root domain for Staging/Production URL display
      --hotfix                 Prepare release from <hotfix-branch> -> <main-branch> instead of <dev-branch>
      --resume                 Advance an already-staged frozen 'release/v*' PR through CI/CodeRabbit without pulling newer <dev-branch> commits
      --sync-dev               [NOT RECOMMENDED] Sync newer non-breaking 'fix' commits from <dev-branch> into active 'release/v*' (breaks release freeze; forbidden on --hotfix; re-runs CI & CodeRabbit)
      --sync-main              Merge <main-branch> server-side into candidate branch when behind <main-branch>
      --allow-failing-source   Allow cutting a release branch even if <dev-branch> HEAD has a failing CI check
      --ignore-stashes         Proceed even if unapplied [conflict] Eggy auto-stashes remain in 'git stash list'
      --merge                  Immediately Merge Commit into <main-branch> after checks & review pass
      --stage                  Pause right after Draft CI/Codecov pass before CodeRabbit review
      --draft-only             Open/update Draft Release PR and exit immediately
      --ready-only             Gate CI/Codecov & CodeRabbit and mark Ready for Review without merging
      --dry-run                Preview calculated SemVer, commit list, and confirmation token only
      --repo <owner/repo>      Explicit GitHub repository override (default: inferred from origin)
      --main-branch <name>     Release target branch override (default: from .github/eggy.json or main)
      --dev-branch <name>      Integration source branch override (default: from .github/eggy.json or dev)
      --wait-timeout-ms <ms>   Max wait time per CI/review gate in milliseconds (default: 900000)
      --poll-interval-ms <ms>  Polling interval in milliseconds (default: 5000)
      --timeout-ms <ms>        Per-request HTTP timeout in milliseconds (default: 15000)
      --json                   Output structured JSON result
  -h, --help                   Show this help message

Examples:
  eggy release
  eggy release --dry-run
  eggy release --prerelease rc --yes
`

export const PRODUCTION_HELP = `Usage:
  eggy production [options]

Description:
  Promote an active Staging release ('release/v<version> -> <main-branch>') or an urgent
  '<hotfix-branch> -> <main-branch>' delivery into Production:
    1. Resolves the active 'release/v<version> -> <main-branch>' PR (or unreleased
       '<hotfix-branch>' strictly branched from <main-branch>).
    2. Verifies CI, Codecov, and CodeRabbit gates and merges into <main-branch>
       exclusively via Signed Merge Commit ('merge_method: merge' — never squash/rebase).
    3. Automatically deletes the ephemeral 'release/v<version>' or '<hotfix-branch>' branch.
    4. Ensures & cryptographically verifies Signed Annotated Tag, Signed GitHub Release
       with Auto-Generated Release Notes, SLSA Sigstore provenance package workflow
       (for npm-library & cli), Production deployment, and 100% commit-hash sync of
       <main-branch> back into <dev-branch>.

Options:
      --confirm <token>        One-line confirmation bypass ('<owner>/<repo>@v<version>' or 'v<version>')
  -y, --yes                    Auto-confirm the currently staged Ready-for-Review release version
      --hotfix                 Force production promotion from <hotfix-branch> -> <main-branch>
      --sync-main              Merge <main-branch> server-side into staged branch when behind <main-branch> (e.g. after hotfix)
      --allow-draft            Allow promoting a Draft 'release/v*' PR directly into <main-branch>
      --ignore-stashes         Proceed even if unapplied [conflict] Eggy auto-stashes remain in 'git stash list'
      --wait-deploy            Wait for post-release CD & package GitHub Actions workflows to finish green
      --health-check           Verify live HTTPS '<production-url>/api/health' returns 2xx after promotion
      --health-path <path>     Custom relative path for HTTPS Production health probe (implies --health-check)
      --domain <fqdn>          Optional custom root domain override for Production URL display
      --dry-run                Preview target production version, branch flow, and confirmation token
      --repo <owner/repo>      Explicit GitHub repository override (default: inferred from origin)
      --main-branch <name>     Production target branch override (default: from .github/eggy.json or main)
      --dev-branch <name>      Integration branch override for post-release hash sync (default: dev)
      --wait-timeout-ms <ms>   Max wait time per CI/review gate in milliseconds (default: 900000)
      --poll-interval-ms <ms>  Polling interval in milliseconds (default: 5000)
      --timeout-ms <ms>        Per-request HTTP timeout in milliseconds (default: 15000)
      --json                   Output structured JSON result
  -h, --help                   Show this help message

Examples:
  eggy production
  eggy production --wait-deploy --health-check
  eggy production --hotfix --yes
  eggy production --dry-run
`

export const COOLIFY_HELP = `Usage:
  eggy coolify [options]

Description:
  Provision, harden, and wire a self-hosted Linux VPS running Coolify v4 with
  Zero-Trust security, 3rd-party integrations, and automatic
  deployment exclusively when a verified Release merges into <main-branch>:
    1. Prompts for required server & domain inputs (IP/FQDN, SSH user, SSH port,
       Ed25519 SSH private key or auto-generated keypair — passwords over CLI are
       strictly disabled, application domain, Tailscale/Cloudflare Tunnel, & stack).
    2. Acquires & verifies SSH access via BatchMode Ed25519 key authentication
       (TOFU host-key pinning or explicit --host-fingerprint SHA256:<...> check),
       verifying Linux distro, root/sudo privilege, RAM, and free disk space.
    3. Streams an idempotent, hardened bootstrap over SSH stdin configuring 2 GB
       swap, sshd key-only auth, Fail2ban, Docker log rotation (10m x 3),
       Tailscale Zero-Trust Mesh VPN (blocking public access to Coolify :8000),
       optional Cloudflare Tunnel (0 open inbound ports), UFW, and Coolify v4.
    4. Emits hardened Dockerfile, .dockerignore, coolify.compose.yaml,
       eggy/COOLIFY_SELF_HOSTING.md, and .github/workflows/coolify-deploy.yml
       (auto-deploying on main release merge + live /api/health verification),
       and syncs Coolify secrets to GitHub Actions via 'gh secret set' stdin.

Options:
      --provider <cloud>           Cloud host (Default: google-cloud): google-cloud, aws, digitalocean, azure, hetzner, or custom-server
      --region <region>            Cloud provider region/zone override (e.g. us-central1-a, ap-southeast-1, sgp1, southeastasia, sin)
      --instance-type <size>       Cloud VM shape/size override (e.g. e2-medium, e2-micro, t4g.small, s-2vcpu-4gb, Standard_B2pts_v2, cax11)
      --instance-name <name>       Cloud VM instance name (default: <repo>-coolify)
      --provision-vm               Automatically create a brand-new Linux VM on the selected cloud provider via REST API or cloud CLI
      --host <ip|fqdn>             Target Linux server IPv4, IPv6, Tailscale MagicDNS, or FQDN
      --user <username>            SSH username with root or passwordless sudo (default: root)
      --port <1..65535>            SSH port (default: 22)
      --ssh-key <path>             Path to SSH private key (Ed25519 recommended; auto-detected in ~/.ssh)
      --generate-ssh-key           Auto-generate a dedicated 0600 Ed25519 SSH keypair if missing
      --host-fingerprint <sha256>  Pin expected server SSH fingerprint ('SHA256:<base64>') against MITM
      --user-domain <domain>       Your custom root domain (e.g. mydomain.com -> https://coolify.<domain> & https://app.<domain>; leave omitted for free https://coolify.<ip>.sslip.io HTTPS)
      --root-domain <domain>       Alias for --user-domain
      --domain <fqdn>              Production application domain override (default: app.<user-domain> or app.<ip>.sslip.io)
      --coolify-domain <fqdn>      Coolify HTTPS dashboard domain override (default: coolify.<user-domain> or coolify.<ip>.sslip.io; 'none' = private Tailscale/SSH-tunnel :8000)
      --coolify-url <url>          Explicit Coolify API base URL override
      --coolify-app-uuid <uuid>    Coolify Application UUID pinned to <main-branch> (auto-created on 1st run if omitted)
      --admin-email <email>        Initial Coolify root admin email on 1st boot (default: admin@<user-domain>)
      --network-security <mode>    Control-plane Zero-Trust security: tailscale (default) or ufw-only
      --ingress <mode>             Public ingress: traefik (default, Let's Encrypt 80/443) or cloudflare-tunnel (0 open ports)
      --db-mode <mode>             Database mode: supabase (default) or coolify-postgres or none
      --redis-mode <mode>          Redis mode: upstash-redis (default) or coolify-redis or none
      --backup-provider <prov>     Off-server encrypted S3 backups: cloudflare-r2 (default, zero egress) or none
      --email-provider <prov>      SMTP & transactional email: resend (default, smtp.resend.com:465) or none
      --billing-provider <prov>    Billing integration: polar (default, MoR), stripe, or none
      --app-port <1..65535>        Application container port (default: 3000)
      --repo <owner/repo>          Explicit GitHub repository override (default: inferred from origin)
      --main-branch <name>         Release branch that triggers auto-deploy (default: from .github/eggy.json or main)
      --no-browser                 Skip auto-opening https://coolify.<user-domain> in a new browser tab after completion
      --overwrite-dockerfile       Replace an existing custom Dockerfile with Eggy's Node 24 multi-stage template
      --scaffold-only              Generate local Coolify Dockerfile/Compose/Workflow files without SSH connection
      --no-scaffold                Provision remote server only without writing local repository files
      --no-sync-secrets            Skip syncing COOLIFY_* secrets to GitHub Actions via 'gh secret set'
      --dry-run                    Preview full SSH, firewall, Coolify, & 3rd-party plan without executing
  -y, --yes                        Non-interactive mode (accept defaults for unspecified prompts)
      --json                       Output structured JSON result
  -h, --help                       Show this help message

Examples:
  eggy coolify
  eggy coolify --host 203.0.113.55 --user-domain acme.io --generate-ssh-key
  eggy coolify --provider google-cloud --provision-vm --dry-run
`

export const SLACK_HELP = `Usage:
  eggy slack [options]

Description:
  Auto-setup, provision, and scaffold a Zero-PII, Zero-OTP Slack Operations Hub
  for your repository (just like 'eggy coolify' and 'eggy vercel'):
    1. Scaffolds slack/<repo>-ops-app-manifest.json (with incoming webhooks
       enabled and zero '(local)' suffix), eggy/scaffolding/slack-ops-runtime.ts,
       .github/workflows/slack-ops-notify.yml, eggy/SLACK_OPS_SETUP.md, empty
       placeholders in .env.example, and auto-mounts Next.js App Router live routes
       (/api/webhooks/slack-bridge/[provider], /api/slack/status, and
       /api/cron/integrations-watchdog) respecting your project SPDX license.
    2. Authenticates via SLACK_BOT_TOKEN (env var, 0600 .env, or interactive
       prompt — CLI secret flags like --token are strictly forbidden for security),
       auto-creates/reuses all 24 clean unprefixed channels (#executive, #github,
       #ci, #releases, #vercel, ...) or 8 with --preset compact using HTTP 429
       Retry-After backoff, Smart Collision Guard, topics, and Owner invites.
    3. Generates 256-bit webhook bridge secrets, writes clean single-quoted
       SLACK_CHANNEL_MAP_JSON to 0600 .env (or all 5 stages with --all-stages),
       syncs GitHub Actions secrets via 'gh secret set' stdin, auto-registers
       GitHub Repo Webhooks (PRs, Issues, CodeRabbit, CodeQL, $0 Vercel fallback)
       and Resend/Vercel webhooks when credentials & --app-domain exist, plus
       optional local AGY/Tern hooks.

Options:
      --prefix <slug>          Optional channel prefix (default: clean unprefixed #github, #ci, ...)
      --no-prefix              Explicitly force clean unprefixed channel names (default)
      --on-conflict <policy>   Foreign channel collision policy: prefix-conflict (default), reuse, or prefix-all
      --rename-legacy-prefix   In-place rename own legacy #<repo>-* channels to clean unprefixed names
      --preset <full|compact>  Channel topology: full (24 channels, default) or compact (8 channels)
      --app-name <name>        Slack App display name (default: '<Repo> Ops')
      --app-domain <domain>    Production app domain for webhook bridge URLs (e.g. api.acme.com)
      --domain <domain>        Alias for --app-domain
      --owner-email <email>    Workspace Owner/Founder email for Slack user resolution
      --owner-user-id <U...>   Explicit Slack Owner/Founder user ID override
      --repo <owner/repo>      Explicit GitHub repository override (default: inferred from origin)
      --main-branch <name>     Release branch for workflow notifications (default: main)
      --all-stages             Write clean Slack envs to .env, .env.dev, .env.stg, .env.hot, & .env.prod
      --private                Create all provisioned channels as private channels
      --setup-local            Install local AGY (& Tern when detected) Zero-PII Slack bridges
      --with-tern              Include Tern Luau plugin when --setup-local is enabled
      --test-ping              Send an [OK] verification ping to every provisioned Slack channel
      --scaffold-only          Write Slack manifest, runtime, routes, workflow, & guide without API calls
      --no-scaffold            Provision remote Slack channels & secrets without writing repo files
      --no-mount-routes        Skip auto-mounting Next.js App Router API routes
      --no-sync-secrets        Skip syncing SLACK_* secrets to GitHub Actions via 'gh secret set'
      --no-sync-vercel         Skip syncing private Sensitive (type: 'sensitive') Slack env vars to Vercel
      --no-sync-webhooks       Skip auto-registering GitHub/Resend/Vercel outbound webhooks
      --no-browser             Skip auto-opening api.slack.com/apps?new_app=1 when token is missing
      --dry-run                Preview full Slack scaffolding & channel plan without writing files
  -y, --yes                    Non-interactive mode (accept defaults / fall back to scaffold-only if no token)
      --json                   Output structured JSON result
  -h, --help                   Show this help message

Examples:
  eggy slack
  SLACK_BOT_TOKEN=xoxb-... eggy slack --test-ping --all-stages
  eggy slack --preset compact --scaffold-only
  SLACK_BOT_TOKEN=xoxb-... eggy slack --on-conflict prefix-conflict --app-domain api.acme.io
`

export const VERSION_HELP = `Usage:
  eggy version [options]
  eggy --version | eggy -v

Description:
  Display the installed Eggy CLI SemVer version, or inspect local Node 24+, Git,
  GitHub CLI (gh), OS/architecture, and active workspace governance diagnostics
  offline with zero network requests.

Options:
  -s, --short      Print only the bare SemVer version string (default)
  -V, --verbose    Show Node 24+ engine status, OS/arch, git/gh versions, and workspace governance
      --doctor     Verify local toolchain readiness (Node >= 24, git, gh) and exit non-zero if missing
      --json       Output structured JSON metadata
  -h, --help       Show this help message

Examples:
  eggy version
  eggy version --verbose
  eggy version --doctor
  eggy version --verbose --json
`

export const MAN_HELP = `Usage:
  eggy man [command] [options]

Description:
  Open the Eggy CLI manual page using 'man' (with credential-stripped pager env)
  or render formatted plain-text / topic manual output.

Options:
      --raw        Print raw troff manual source (eggy.1)
      --plain      Print formatted plain-text manual without launching an interactive pager
      --no-pager   Alias for --plain
      --json       Output structured JSON manual metadata
  -h, --help       Show this help message

Examples:
  eggy man
  eggy man create
  eggy man --plain
  eggy man --raw
`

const STRICT_SEMVER_VERSION_RE =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/

export function readPackageVersion(): string {
  for (const rel of ['../package.json', '../../package.json']) {
    try {
      const pkgPath = fileURLToPath(new URL(rel, import.meta.url))
      if (lstatSync(pkgPath).isSymbolicLink()) continue
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: unknown }
      if (typeof pkg.version === 'string') {
        const cleaned = stripControlChars(pkg.version).trim()
        if (cleaned && STRICT_SEMVER_VERSION_RE.test(cleaned) && cleaned.length <= 128) {
          return cleaned
        }
      }
    } catch {
      // Try next candidate path.
    }
  }
  return '0.0.0-development'
}

export interface VersionDiagnosticsSnapshot {
  name: '@eggysh/cli'
  version: string
  node: string
  nodeEngineRequired: '>=24.0.0'
  nodeCompatible: boolean
  platform: NodeJS.Platform
  arch: string
  openssl: string | null
  tools?: {
    git: string | null
    gh: string | null
    coderabbit?: string | null
  }
  workspace?: {
    governed: boolean
    projectType: string | null
    gitopsMode: string | null
    mainBranch: string | null
    devBranch: string | null
    releaseBranch?: string | null
    hotfixBranch?: string | null
  }
}

export function collectVersionDiagnostics(options: {
  version: string
  includeToolsAndWorkspace: boolean
  cwd?: string
  env: NodeJS.ProcessEnv
  exec?: ExecRunner
}): VersionDiagnosticsSnapshot {
  const nodeMajor = Number.parseInt(process.versions.node.split('.')[0] ?? '0', 10)
  const snapshot: VersionDiagnosticsSnapshot = {
    name: '@eggysh/cli',
    version: options.version,
    node: process.version,
    nodeEngineRequired: '>=24.0.0',
    nodeCompatible: Number.isInteger(nodeMajor) && nodeMajor >= 24,
    platform: process.platform,
    arch: process.arch,
    openssl: process.versions.openssl ?? null
  }
  if (!options.includeToolsAndWorkspace) {
    return snapshot
  }

  const execRunner = options.exec ?? defaultExecRunner
  const cleanProbeEnv: NodeJS.ProcessEnv = { ...options.env }
  for (const secretKey of [
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'EGGY_TOKEN',
    'NPM_TOKEN',
    'DIGITALOCEAN_ACCESS_TOKEN',
    'HCLOUD_TOKEN',
    'CLOUDFLARE_API_TOKEN',
    'VERCEL_TOKEN',
    'COOLIFY_API_TOKEN'
  ]) {
    delete cleanProbeEnv[secretKey]
  }
  const probeTool = (bin: string): string | null => {
    try {
      const firstLine =
        execRunner(bin, ['--version'], {
          cwd: options.cwd,
          env: cleanProbeEnv,
          timeoutMs: 3_000
        })
          .split(/\r?\n/)
          .map((l) => stripControlChars(l).trim())
          .find(Boolean) ?? null
      return firstLine
    } catch {
      return null
    }
  }

  let workspaceInfo: NonNullable<VersionDiagnosticsSnapshot['workspace']> = {
    governed: false,
    projectType: null,
    gitopsMode: null,
    mainBranch: null,
    devBranch: null,
    releaseBranch: null,
    hotfixBranch: null
  }
  const resolvedCwd = resolve(options.cwd ?? process.cwd())
  const eggyCfgPath = join(resolvedCwd, '.github', 'eggy.json')
  if (existsSync(eggyCfgPath)) {
    try {
      const lst = lstatSync(eggyCfgPath)
      if (lst.isFile() && !lst.isSymbolicLink() && lst.size <= 256 * 1024) {
        const parsed = JSON.parse(readFileSync(eggyCfgPath, 'utf8')) as {
          projectType?: unknown
          gitopsMode?: unknown
          mainBranch?: unknown
          devBranch?: unknown
          releaseBranch?: unknown
          hotfixBranch?: unknown
          branches?: { main?: unknown; dev?: unknown; release?: unknown; hotfix?: unknown }
        }
        const readStr = (primary: unknown, legacy: unknown, fallback: string): string =>
          typeof primary === 'string' && primary.trim()
            ? stripControlChars(primary.trim())
            : typeof legacy === 'string' && legacy.trim()
              ? stripControlChars(legacy.trim())
              : fallback
        const resolvedHotfix =
          parsed.hotfixBranch === null ||
          (typeof parsed.hotfixBranch === 'string' &&
            parsed.hotfixBranch.trim().toLowerCase() === 'none')
            ? null
            : readStr(parsed.hotfixBranch, parsed.branches?.hotfix, 'hotfix/v*')
        workspaceInfo = {
          governed: true,
          projectType:
            typeof parsed.projectType === 'string' ? stripControlChars(parsed.projectType) : null,
          gitopsMode:
            typeof parsed.gitopsMode === 'string' ? stripControlChars(parsed.gitopsMode) : null,
          mainBranch: readStr(parsed.mainBranch, parsed.branches?.main, 'main'),
          devBranch: readStr(parsed.devBranch, parsed.branches?.dev, 'dev'),
          releaseBranch: readStr(parsed.releaseBranch, parsed.branches?.release, 'release/v*'),
          hotfixBranch: resolvedHotfix
        }
      }
    } catch {
      // Leave workspaceInfo.governed = false on malformed config
    }
  }

  snapshot.tools = {
    git: probeTool('git'),
    gh: probeTool('gh'),
    coderabbit: probeTool('coderabbit')
  }
  snapshot.workspace = workspaceInfo
  return snapshot
}

export function stripControlChars(value: string): string {
  return value.replace(/[\r\n\t]+/g, ' ').replace(/[\x00-\x1f\x7f]/g, '')
}

export function validateAccountTypeFlag(raw: string): GovernanceAccountMode {
  const normalized = raw.trim().toLowerCase()
  if (normalized === 'personal' || normalized === 'organization') {
    return normalized
  }
  throw new CliError(
    `Invalid --account-type '${raw}'. Expected 'personal' or 'organization'.`
  )
}

export const VERCEL_HELP = `Usage:
  eggy vercel [options]
  eggy vercel env set <KEY> [--from-env] [--project <name>] [--team <slug>] [--target <csv>] [--plain] [--dry-run] [--json]
  eggy vercel harden-secrets [--project <name> | --all] [--team <slug>] [--dry-run] [--json]
  eggy vercel deepsec [--max-cost-usd <n>] [--max-duration <dur>] [--agent <claude|codex>] [--model-auth <gateway|direct|local>] [--diff <working|staged|branch>] [--package-manager <pnpm|npm>] [--headless] [--dry-run] [--json]

Description:
  Turnkey Non-Self-Hosted Vercel + Full 3rd-Party Cloud Provisioner:
    1. Scaffolds apps/api/vercel.json, .github/workflows/vercel-deploy.yml,
       eggy/VERCEL_INTEGRATIONS.md, and optional Official NestJS Mau files.
    2. Verifies VERCEL_TOKEN via https://api.vercel.com/v2/user and creates or links
       your Vercel Project (including GitHub repository linkage).
    3. Verifies & wires Serverless PostgreSQL (Supabase Management API + Supavisor :6543
       OR Neon Serverless Postgres API v2 + -pooler SSL endpoints), Official NestJS
       Devtools, NestJS Observe, NestJS Mau, Upstash Redis/QStash, Inngest/Trigger.dev,
       Resend+Svix, Sentry+OTel, Better Stack Uptime, Turnstile, Cloudflare R2 & DNS,
       PostHog/Plausible/Vercel Analytics, Polar.sh/Stripe/Lemon Squeezy, and turnkey
       $0 Serverless Backoffice Tailscale OAuth (devices:core:read) + First-Time Owner bootstrap.
    4. Stores all secret/sensitive & unknown server env vars as Always-Private
       type 'sensitive' with isolated 'production' target groups (eggy/SECRET_ENV_POLICY.md),
       syncs CI secrets via 'gh secret set', audits/upgrades legacy readable secrets
       via 'eggy vercel harden-secrets --all', and auto-opens your live HTTPS URL in the browser.

Options:
  --project <name>             Vercel project name (default: <repo-name>)
  --team <id-or-slug>          Vercel Team / Org ID or slug (optional)
  --db-provider <provider>     Cloud Database: supabase (default), neon, mongodb-atlas, or none
  --user-domain <domain>       Your custom root domain (e.g. mydomain.com; omitted = free <project>.vercel.app HTTPS)
  --domain <fqdn>              Explicit custom production domain override (e.g. app.mydomain.com)
  --[no-]nestjs-devtools       Enable/disable Official NestJS Devtools snapshot (default: true)
  --[no-]nestjs-observe        Enable/disable Official NestJS Observe diagnostics (default: true)
  --[no-]nestjs-mau            Enable/disable Official NestJS Mau hybrid/cloud API deployment (default: false)
  --[no-]dedupe-builds         Disable duplicate native Vercel Git builds so vercel-deploy.yml orchestrates single builds (default: false)
  --[no-]backoffice            Enable/disable automatic Backoffice $0 Tailscale OAuth verification, sensitive secret sync, & Owner bootstrap (default: auto-detected)
  --[no-]isolate-production-secrets  Target sensitive secrets strictly to Vercel 'production' only (excluding preview PR builds)
  --repo <owner/repo>          GitHub repository slug (auto-detected from origin)
  --main-branch <name>         Production release branch (default: main)
  --scaffold-only              Emit Vercel + NestJS files locally without calling external APIs
  --dry-run                    Preview planned Vercel files & resolved URLs without writing or calling APIs
  --no-browser                 Skip auto-opening the live Vercel deployment URL in a new browser tab
  -y, --yes                    Run non-interactively using environment variables and defaults
  --json                       Output structured JSON result
  -h, --help                   Show this help message

Examples:
  eggy vercel
  eggy vercel --user-domain acme.io --db-provider supabase
  eggy vercel --dry-run
`

export const INIT_HELP = `Usage:
  eggy init [options]

Description:
  Adopt an existing brownfield or polyglot GitHub repository (Node.js, Go, Rust,
  Python, JVM, .NET, Ruby, or PHP) into Eggy GitOps governance:
    1. Auto-detects repository language/ecosystem and GitHub remote (<owner>/<repo>).
    2. Applies repository security hardening, immutable tag rulesets, and signed
       Branch Rulesets (squash-only into dev, merge-commit-only into main).
    3. Auto-verifies Eggy, CodeRabbit, and Codecov GitHub Apps, and scaffolds
       .github/eggy.json, .githooks/*, .coderabbit.yaml, codecov.yml, AI agent
       instructions (AGENTS.md, CLAUDE.md, GEMINI.md, .github/copilot-instructions.md,
       eggy/GITFLOW_STRICT.md, eggy/AI_AUTOPILOT.md enforcing 'eggy commit' on every
       completed prompt with file changes), and ecosystem-appropriate CI verification
       without overwriting existing files unless --overwrite is passed.

Options:
  --repo <owner/repo>              Target GitHub repository (default: detected from origin)
  --main-branch <name>             Production default branch (default: main)
  --dev-branch <name>              Integration development branch (default: dev)
  --account-type <personal|org>    Governance review preset: personal or organization
  --eggy <slug|none>               Eggy GitHub App slug to verify/install (default: eggysh)
  --overwrite                      Replace existing governance workflow files
  --dry-run                        Preview detected ecosystem and governance files without writing or calling APIs
  --timeout-ms <ms>                Per-request HTTP timeout in milliseconds
  --json                           Output structured JSON result
  -h, --help                       Show this help message

Examples:
  eggy init
  eggy init --dry-run
  eggy init --account-type organization --overwrite
`

export const WATCH_HELP = `Usage: eggy watch <pr-number> [--pr <n>] [--repo <owner/repo>] [--reviewer <csv>] [--interval-sec 5] [--timeout-sec 1800] [--auto-trigger] [--json]
Stream zero-token PR CI checks & 3-signal Universal Multi-Reviewer gates (CodeRabbit, Greptile, Cursor Bugbot, Copilot, Gemini, Claude) until merged, ready, or blocked (with Anti-Flip-Flop memory & Hard 2-Round Circuit Breaker).
`

export const STATUS_HELP = `Usage:
  eggy status [options]

Description:
  Inspect your repository's live GitOps & SemVer governance state:
    - Active local branch, working tree cleanliness, and linked GitHub Issue (#N)
    - Ahead/behind commit delta relative to dev
    - Dev merge-queue lock state (active open PRs targeting dev)
    - Latest published release tag and next calculated monotonic SemVer tag

Options:
  --repo <owner/repo>    Target GitHub repository (default: detected from origin)
  --dev-branch <name>    Integration branch to compare against (default: dev)
  --offline              Inspect local Git & tag state only with zero network requests
  --timeout-ms <ms>      Per-request HTTP timeout in milliseconds
  --json                 Output structured JSON snapshot
  -h, --help             Show this help message

Examples:
  eggy status
  eggy status --offline
  eggy status --json
`

export const DEPS_HELP = `Usage:
  eggy deps [status|init-pool|rebase|pool|check|promote] [<pr-number>] [options]
  eggy dependabot [status|init-pool|rebase|pool|check|promote] [<pr-number>] [options]

Manage, retarget, rebase, pool-merge, verify, and safely promote trusted dependency
bot PRs (dependabot[bot], renovate[bot], step-security-bot[bot]) parked in Eggy's
Virtual Draft Pool or bot-only 'chore/dependabot' branch pool onto 'dev'.

Subactions:
  status                 List open dependency bot PRs on 'dev', 'main', & pool (default)
  init-pool              Initialize bot-only 'chore/dependabot' pool branch + 'chore: dependabot' Issue
  rebase [<pr>]          Retarget security PRs to 'dev'/pool (if on 'main') and request bot rebase
  pool [<pr>]            Sync 'dev' -> 'chore/dependabot' & squash-merge open bot PRs into the pool
  check                  Verify remote CI & isolated local 'pnpm verify' on 'chore/dependabot'
  promote [<pr>]         Promote verified 'chore/dependabot' pool (--pool) or single PR into 'dev'

Options:
  -C, --cwd <dir>        Run as if started in <dir>
  --all                  Apply rebase/pool/promote sequentially to all open trusted bot PRs
  --pool                 Promote the pooled 'chore/dependabot' branch into 'dev' (branch-pool mode)
  --no-wait              Mark Ready & trigger checks/review without waiting to merge
  --no-local-verify      Skip isolated local worktree 'pnpm verify' during 'eggy deps check'
  --dry-run              Preview planned actions without mutating GitHub PRs
  --repo <owner/name>    Target GitHub repository (defaults to origin remote)
  --dev-branch <name>    Override target integration branch (default: 'dev')
  --timeout-ms <ms>      GitHub API/wait timeout in milliseconds (default: 30000)
  --json                 Emit machine-readable JSON output
  -h, --help             Show this help message
`

export const SYNC_HELP = `Usage:
  eggy sync [options]

Description:
  Synchronize your local clone safely with remote governance branches:
    1. Fetches & prunes remote-tracking refs and tags across origin (pruning stale worktrees).
    2. Fast-forwards local main and dev branches cleanly (unlocking clean secondary worktrees).
    3. Prunes already-merged & squash-merged local branches (plus stale remote merged/orphan
       branches with 0 open PRs/Issues) while strictly preserving active unmerged work.
    4. Carries uncommitted working-tree changes safely by default (disable via --no-carry).

Options:
  --dev-branch <name>    Integration branch to fast-forward & check out (default: dev)
  --carry                Auto-stash and re-apply uncommitted changes (default: true)
  --no-carry             Keep uncommitted changes stashed without re-applying
  --clean                Also prune never-pushed local branches with 0 unmerged changes and 100% redundant manual stashes
  --resolve [mode]       Check out active Tier-3 chore/sync-<main>-* branch and linearly cherry-pick remaining dev commits (mode: auto, ours, theirs)
  --prune-remote         Prune stale merged/orphan remote branches on origin (default: true when online)
  --no-prune-remote      Skip remote garbage-branch pruning on origin
  --dry-run              Preview local branch & uncommitted stash plan without fetching or mutating refs
  --json                 Output structured JSON result
  -h, --help             Show this help message

Examples:
  eggy sync
  eggy sync --clean
  eggy sync --resolve
  eggy sync --no-carry
  eggy sync --no-prune-remote
  eggy sync --dry-run
`

export const STASH_HELP = `Usage:
  eggy stash [list|show|clean|apply|pop|drop|branch] [options]

Description:
  Pure non-AI local stash hygiene and Zero-Orphan-Stash manager:
    - list                  Classify all stashes (REDUNDANT, EGGY-CONFLICT, EGGY-PARKED, MANUAL)
                            using read-only 3-parent (S, S^2, S^3) cryptographic merge-tree proof
    - show [index|ref]      Inspect tracked diff and untracked (S^3) files inside a stash
    - clean                 Drop ONLY stashes proven 100% redundant in origin/<dev> or origin/<main>
                            (0% chance of touching any stash with unique unmerged work)
    - apply / pop [index]   Apply (and OID-verified drop on pop) onto an active work branch
    - drop <index|ref>      OID-verified drop (requires --force or confirmation for manual WIP)
    - branch <type> "<t>"   Create a governed 1:1 Issue + remote work branch and apply stash onto it

Options:
  --stash <index|ref>    Target stash index or selector for 'branch' (default: stash@{0})
  --eggy-only            With 'clean': prune only Eggy auto-stashes (leave redundant manual stashes)
  --force                With 'drop': allow dropping a non-redundant manual stash non-interactively
  --scope <scope>        With 'branch': optional Conventional Commit scope
  --breaking             With 'branch': mark governed task branch as breaking (!)
  --dry-run              With 'clean': preview redundant stashes without dropping them
  --json                 Emit machine-readable JSON output
  -h, --help             Show this help message

Examples:
  eggy stash
  eggy stash list
  eggy stash clean
  eggy stash show 0
  eggy stash branch fix "restore stashed hotfix" --stash 0
`

export const ROLLBACK_HELP = `Usage:
  eggy rollback [vX.Y.Z] [options]

Description:
  Prepare an auditable, signed monotonic patch rollback without force-pushing
  protected branches or deleting immutable SemVer tags:
    1. Resolves the target release tag to restore (defaults to the prior stable vX.Y.Z tag).
    2. Creates & assigns a governed rollback Issue and linked branch ('fix/rollback-to-<tag>').
    3. Restores the exact repository tree of <vX.Y.Z> (or reverts only that single release
       commit when '--revert-commit' is passed) targeting the next monotonic patch release.

Options:
  --repo <owner/repo>    Target GitHub repository (default: detected from origin)
  --revert-commit        Revert only the single release commit <vX.Y.Z> instead of restoring <vX.Y.Z>'s full tree
  --dry-run              Preview target release tag, next monotonic patch version, and rollback branch locally
  --timeout-ms <ms>      Per-request HTTP timeout in milliseconds
  --json                 Output structured JSON result
  -h, --help             Show this help message

Examples:
  eggy rollback
  eggy rollback v1.4.0
  eggy rollback --dry-run
`

export const LOGIN_HELP = `Usage:
  eggy login [options]

Description:
  Authenticate your workstation with Eggy SaaS Cloud (https://eggy.sh) via
  OAuth 2.0 Device Code flow and store credentials with strict 0600 permissions
  at ~/.config/eggy/credentials.json (enabling --async cloud handoff & notifications).

Options:
  --url <https://api.eggy.sh>    Custom Eggy SaaS API origin (HTTPS or loopback)
  --client-name <label>          Workstation label shown in your Eggy security profile
  --no-browser                   Print verification URL & device code without opening a browser
  --json                         Output structured JSON session metadata
  -h, --help                     Show this help message

Examples:
  eggy login
  eggy login --no-browser
`

export const WHOAMI_HELP = `Usage:
  eggy whoami [options]

Description:
  Display your active Eggy SaaS Cloud user identity, email, workspace plan tier,
  and connected API origin.

Options:
  --offline              Read cached local session without making an online verification call
  --json                 Output structured JSON session status
  -h, --help             Show this help message

Examples:
  eggy whoami
  eggy whoami --offline --json
`

export const LOGOUT_HELP = `Usage:
  eggy logout [options]

Description:
  Revoke your active Eggy SaaS Cloud session online (best-effort) and remove
  local credentials (~/.config/eggy/credentials.json) from this workstation.

Options:
  --offline              Remove local credentials without making an online revocation call
  --json                 Output structured JSON confirmation
  -h, --help             Show this help message

Examples:
  eggy logout
  eggy logout --offline
`

export const DAEMON_HELP = `Usage:
  eggy daemon <start|stop|status|list|register|unregister|run> [dir] [options]

Description:
  Manage the optional local loopback IPC daemon (127.0.0.1 only, authenticated)
  that powers real-time workspace status & Eggy Desktop (v0.2.0+). Never started
  automatically by 'eggy create' — runs strictly on explicit user command.

Actions:
  start                  Launch the detached background daemon on 127.0.0.1
  stop                   Gracefully stop the running local daemon
  status                 Inspect daemon health, PID, loopback port, and workspace count
  list                   List registered local workspaces and their GitOps telemetry
  register [dir]         Register a local Eggy repository path (default: current directory)
  unregister [dir]       Unregister a local Eggy repository path
  run                    Run the daemon server in the foreground (used by process supervisors)

Options:
  --json                 Output structured JSON response
  -h, --help             Show this help message

Examples:
  eggy daemon status
  eggy daemon start
  eggy daemon register .
  eggy daemon list
  eggy daemon stop
`

export const CLONE_HELP = `Usage:
  eggy clone <owner/repo | https://github.com/owner/repo> [directory] [options]

Description:
  Clone an Eggy-governed repository created on https://eggy.sh/create (or via 'eggy create')
  and immediately prepare your local workspace for coding:
    1. Clones '<owner>/<repo>' via HTTPS (or SSH with --ssh) with symlink & flag-injection guards.
    2. Fetches & prunes remotes, configures local 'dev' tracking 'origin/dev', and automatically
       checks out active feature branch 'feat/init-feat' (or '--branch <name>').
    3. Excludes '.env' & '.env.local' in '.git/info/exclude', activates trusted '.githooks/*',
       binds the open GitHub Issue ('feat: init feat'), and bootstraps a 0600 '.env' file with
       fresh cryptographic secrets from '.env.example'.
    4. Installs workspace dependencies via 'pnpm install' when 'package.json' is present
       (pass '--skip-install' / '--no-install' to skip).

Options:
  --dir <path>                 Local target directory (defaults to positional [directory] or <repo>)
  -b, --branch <name>          Branch to check out after cloning (default: feat/init-feat)
  --main-branch <name>         Primary release branch name (default: main)
  --dev-branch <name>          Integration branch name (default: dev)
  --ssh                        Clone via SSH ('git@github.com:<owner>/<repo>.git') instead of HTTPS
  --host <hostname>            GitHub hostname override for GitHub Enterprise Server (default: github.com)
  --skip-install, --no-install Skip automatic 'pnpm install' after cloning
  --trust-hooks                Mark '.githooks/*' trusted on third-party repositories not owned by you
  --dry-run                    Preview resolved clone URL, target directory, & checkout branch only
  --json                       Output structured JSON result
  --timeout-ms <ms>            HTTP timeout in milliseconds for GitHub Issue discovery (default: 10000)
  -h, --help                   Show this help message

Examples:
  npx @eggysh/cli clone mnrendra/my-app
  eggy clone mnrendra/my-app
  eggy clone https://github.com/mnrendra/my-app my-local-folder
  eggy clone mnrendra/my-app --ssh --skip-install
`

export const NPM_HELP = `Usage:
  eggy npm [trust|status|approve] [options]

Description:
  1-time CLI setup for 100% hands-free forever npmjs.com OIDC Trusted Publishing
  with Sigstore Provenance (zero manual npmjs.com/package/<pkg>/access browser
  visits and zero long-lived NPM_TOKEN secrets):
    • trust (default)  Checks npm >= 11.15.0 & npm login, bootstraps initial
                       v0.0.1 publish if package returns 404 on registry.npmjs.org,
                       upgrades any stage-only trust config, and runs
                       'npm trust github ... --allow-publish --allow-stage-publish -y'.
                       Safe under Eggy's 0-bypass signed 'main' Ruleset & 40-char
                       SHA-pinned workflows.
    • status           Shows live registry version, npm login, Trusted Publisher
                       permissions, and any pending staged releases.
    • approve [id]     Approves pending staged releases ('npm stage approve <id>')
                       when '--staged-only' policy is intentionally enabled.

Options:
  --package <name>         Override package name (default: package.json "name")
  --repo <owner/repo>      Override GitHub repository (default: origin remote)
  --file <workflow.yml>    Override GitHub Actions workflow filename (default: auto-detected release.yml)
  --environment <name>     Optional GitHub Actions Environment bound to the OIDC trust
  --registry <url>         npm registry URL (default: https://registry.npmjs.org)
  --staged-only            Restrict Trusted Publisher to 'npm stage publish' (requires manual 2FA per release)
  --no-bootstrap           Do not run initial 'npm publish --access public' if package is 404 on npmjs.com
  --dry-run                Preview trust configuration commands without modifying npmjs.com
  --json                   Output structured JSON result
  -h, --help               Show this help message

Examples:
  eggy npm trust
  eggy npm trust --dry-run
  eggy npm status
  eggy npm approve
`

export const HELP_HELP = `Usage:
  eggy help [command] [options]
  eggy <command> --help

Description:
  Display detailed usage, workflow behavior, options, and examples for any Eggy CLI
  command, print the complete consolidated CLI reference (--all), or export a
  machine-readable command catalog (--json) for AI agents and developer tooling.

Options:
  -a, --all              Print the complete consolidated help reference for every command
      --json             Output machine-readable JSON command & help metadata
  -h, --help             Show this help message

Examples:
  eggy help
  eggy help create
  eggy help task
  eggy help --all
  eggy help --json
`

export interface CliCommandCatalogEntry {
  command: string
  category:
    | 'setup'
    | 'delivery'
    | 'release'
    | 'provisioning'
    | 'workspace-and-cloud'
    | 'account-and-reference'
  usage: string
  summary: string
  aliases: string[]
}

export const CLI_COMMAND_CATALOG: readonly CliCommandCatalogEntry[] = [
  {
    command: 'create',
    category: 'setup',
    usage: 'eggy create [name|owner/name] [options]',
    summary: 'Create, protect, harden, and scaffold a new GitHub repository',
    aliases: ['new', 'scaffold']
  },
  {
    command: 'clone',
    category: 'setup',
    usage: 'eggy clone <owner/repo | url> [directory] [options]',
    summary: "Clone an Eggy repository, automatically check out 'feat/init-feat', & bootstrap 0600 .env",
    aliases: ['checkout-repo']
  },
  {
    command: 'init',
    category: 'setup',
    usage: 'eggy init [options]',
    summary: 'Adopt an existing brownfield or polyglot repo into Eggy governance',
    aliases: ['adopt']
  },
  {
    command: 'task',
    category: 'delivery',
    usage: 'eggy task [<commit-convention>] ["<task-title>"] [options]',
    summary: 'Create & assign Issue, create linked work branch from dev/hotfix/release, sync, & check out',
    aliases: ['branch', 'issue']
  },
  {
    command: 'commit',
    category: 'delivery',
    usage: 'eggy commit [options]',
    summary: 'Sync base branch, verify uncommitted files, stage, & commit locally with Eggy convention + diff description',
    aliases: ['ci-local', 'checkpoint']
  },
  {
    command: 'push',
    category: 'delivery',
    usage: 'eggy push [options]',
    summary: "Run 'eggy commit', push, open Draft PR, gate CI/Codecov/CodeRabbit, & squash-merge",
    aliases: ['pr', 'ship']
  },
  {
    command: 'status',
    category: 'delivery',
    usage: 'eggy status [options]',
    summary: 'Show current branch, linked Issue, dev queue lock state, ahead/behind counts, & next SemVer tag',
    aliases: ['st', 'info']
  },
  {
    command: 'watch',
    category: 'delivery',
    usage: 'eggy watch <pr> [--reviewer <csv>] [--auto-trigger] [--json]',
    summary: 'Stream zero-token PR CI & Universal Multi-Reviewer checks until ready, blocked, or merged',
    aliases: ['watch-pr', 'wait-pr']
  },
  {
    command: 'sync',
    category: 'delivery',
    usage: 'eggy sync [options]',
    summary: 'Fetch & prune remotes/tags, fast-forward main & dev, prune merged branches, & carry uncommitted work',
    aliases: ['pull']
  },
  {
    command: 'stash',
    category: 'delivery',
    usage: 'eggy stash [list|show|clean|apply|pop|drop|branch] [options]',
    summary: 'Inspect, auto-clean 100% redundant stashes, apply/pop/drop, or promote a stash to a governed Issue+branch',
    aliases: ['stashes']
  },
  {
    command: 'deps',
    category: 'delivery',
    usage: 'eggy deps [status|init-pool|rebase|pool|check|promote] [<pr>] [options]',
    summary: 'List, rebase, pool-merge, verify, & promote dependency bot PRs into chore/dependabot and dev',
    aliases: ['dependabot']
  },
  {
    command: 'release',
    category: 'release',
    usage: 'eggy release [options]',
    summary: 'Calculate SemVer, confirm repo+version, cut linked release/v<ver> -> Staging (stg), & gate checks/CodeRabbit',
    aliases: ['rel', 'stage', 'staging']
  },
  {
    command: 'production',
    category: 'release',
    usage: 'eggy production [options]',
    summary: 'Merge staged release/v<ver> (or hotfix) into main via Signed Merge Commit, publish Signed Tag/Release, & deploy Production',
    aliases: ['prod', 'promote']
  },
  {
    command: 'hotfix',
    category: 'release',
    usage: 'eggy hotfix <slug|fix/slug> [options]',
    summary: 'Sync hotfix from main, create Issue fix: <summary>, and check out fix/<slug> for urgent production repair',
    aliases: ['hf']
  },
  {
    command: 'rollback',
    category: 'release',
    usage: 'eggy rollback [vX.Y.Z] [options]',
    summary: 'Prepare a signed monotonic patch revert (fix/rollback-<tag>) without force-pushing or deleting tags',
    aliases: ['undo']
  },
  {
    command: 'vercel',
    category: 'provisioning',
    usage: 'eggy vercel [options]',
    summary: 'Link Vercel Serverless project, sync Supabase/Neon + NestJS suite + 3rd-party APIs, & auto-open HTTPS URL',
    aliases: ['serverless']
  },
  {
    command: 'coolify',
    category: 'provisioning',
    usage: 'eggy coolify [options]',
    summary: 'Provision & harden a self-hosted Coolify v4 VPS over Ed25519 SSH with Zero-Trust Tailscale, Resend, & R2',
    aliases: ['self-host', 'selfhost', 'vps']
  },
  {
    command: 'slack',
    category: 'provisioning',
    usage: 'eggy slack [options]',
    summary: 'Auto-setup, provision, & scaffold Zero-PII Slack Operations Hub (24/8 channels, manifest, CI/webhook bridges, & secrets)',
    aliases: ['chatops', 'slack-ops']
  },
  {
    command: 'npm',
    category: 'provisioning',
    usage: 'eggy npm [trust|status|approve] [options]',
    summary: 'Configure 1-time tokenless npmjs.com OIDC Trusted Publishing for hands-free forever releases',
    aliases: ['npmjs', 'trust-npm']
  },
  {
    command: 'spaces',
    category: 'workspace-and-cloud',
    usage: 'eggy spaces [--json]',
    summary: 'Inspect 2-level Repository Owner (Personal / Team) -> Repository workspace hierarchy & active repo',
    aliases: ['workspaces']
  },
  {
    command: 'org',
    category: 'workspace-and-cloud',
    usage: 'eggy org [status] [--json]',
    summary: 'Inspect Self-Hosted Eggy Instance Organization metadata',
    aliases: ['orgs', 'organization']
  },
  {
    command: 'team',
    category: 'workspace-and-cloud',
    usage: 'eggy team <list|create|rename|invite|join|members|add-member|remove-member|delete|sync-github> [options]',
    summary: 'Manage Personal & Team Repository Owners, single-use team invites, & GitHub sync',
    aliases: ['teams']
  },
  {
    command: 'repo',
    category: 'workspace-and-cloud',
    usage: 'eggy repo <list|active|select|add|move|remove> [options]',
    summary: 'Manage Repositories (<owner>/<repo>) under an Owner and switch active repository context',
    aliases: ['repos', 'repository']
  },
  {
    command: 'graph',
    category: 'workspace-and-cloud',
    usage: 'eggy graph [--cloud] [--limit <n>] [--gui] [--json]',
    summary: 'Render multi-lane Git Branch Graph in terminal (--gui notifies available on Eggy desktop app)',
    aliases: ['git-graph']
  },
  {
    command: 'integrations',
    category: 'workspace-and-cloud',
    usage: 'eggy integrations <list|status|connect|disconnect|sync-vercel> [options]',
    summary: 'Manage 12-category 3rd-Party Integrations Hub & encrypted 1-click Vercel env sync',
    aliases: ['integration']
  },
  {
    command: 'config',
    category: 'workspace-and-cloud',
    usage: 'eggy config <show|validate|simulate|export|sync> [options]',
    summary: 'Inspect, validate, simulate PR/OIDC policies, or sync .github/eggy.json',
    aliases: ['cfg', 'policy']
  },
  {
    command: 'monitoring',
    category: 'workspace-and-cloud',
    usage: 'eggy monitoring <status|test> [--json]',
    summary: 'Inspect Sentry + OpenTelemetry observability readiness or send synthetic test probe',
    aliases: ['monit']
  },
  {
    command: 'audit',
    category: 'workspace-and-cloud',
    usage: 'eggy audit [list] [--kind <all|webhooks|tokens>] [--json]',
    summary: 'Inspect signed GitHub Webhook deliveries & OIDC Token Minting audit logs',
    aliases: ['audits', 'logs']
  },
  {
    command: 'notifications',
    category: 'workspace-and-cloud',
    usage: 'eggy notifications <list|read|test|preferences|browser-push|tray> [options]',
    summary: 'Inspect Notification Center alerts, mark read, dispatch test, or configure preferences',
    aliases: ['notif']
  },
  {
    command: 'chat',
    category: 'workspace-and-cloud',
    usage: 'eggy chat [prompt] [--model <id>] [--thinking <level>]',
    summary: 'Inspect Eggy AI Assistant models (interactive chat available on Eggy desktop app)',
    aliases: ['ai', 'assistant']
  },
  {
    command: 'profile',
    category: 'account-and-reference',
    usage: 'eggy profile <show|update|avatar|oauth|passkey|mfa|phone|telegram|password|delete-account> [options]',
    summary: 'Manage Profile, Social Auth, Passkeys, 2FA, Multi-Channel Phone OTP, & @eggyshbot',
    aliases: ['account']
  },
  {
    command: 'billing',
    category: 'account-and-reference',
    usage: 'eggy billing <status|plans|upgrade|cancel> [options]',
    summary: 'Inspect workspace subscription tier, entitlements, upgrade checkout URL, or cancel subscription',
    aliases: ['plan']
  },
  {
    command: 'device',
    category: 'account-and-reference',
    usage: 'eggy device <list|revoke> [device-id] [options]',
    summary: 'Inspect or revoke authorized CLI & Desktop workstation device sessions',
    aliases: ['devices']
  },
  {
    command: 'login',
    category: 'account-and-reference',
    usage: 'eggy login [options]',
    summary: 'Sign in to Eggy SaaS Cloud (https://eggy.sh) via OAuth Device Code authorization',
    aliases: ['auth', 'signin']
  },
  {
    command: 'whoami',
    category: 'account-and-reference',
    usage: 'eggy whoami [options]',
    summary: 'Show active Eggy SaaS Cloud session, workspace tier, and connected account',
    aliases: ['me']
  },
  {
    command: 'logout',
    category: 'account-and-reference',
    usage: 'eggy logout [options]',
    summary: 'Revoke local Eggy SaaS Cloud credentials (~/.config/eggy/credentials.json)',
    aliases: ['signout']
  },
  {
    command: 'daemon',
    category: 'account-and-reference',
    usage: 'eggy daemon <start|stop|status|register|unregister|run> [dir]',
    summary: 'Manage optional background local loopback IPC daemon for Eggy Desktop (v0.2.0+)',
    aliases: ['bg']
  },
  {
    command: 'version',
    category: 'account-and-reference',
    usage: 'eggy version [--short|--verbose|--doctor|--json]',
    summary: 'Show CLI SemVer version or local Node/Git/gh toolchain diagnostics',
    aliases: ['doctor']
  },
  {
    command: 'help',
    category: 'account-and-reference',
    usage: 'eggy help [command] [--all] [--json]',
    summary: 'Show help for a command, full CLI reference (--all), or JSON catalog (--json)',
    aliases: []
  },
  {
    command: 'man',
    category: 'account-and-reference',
    usage: 'eggy man [--raw]',
    summary: 'Open the Eggy CLI manual page',
    aliases: ['manual']
  }
]

function computeBoundedEditDistance(a: string, b: string, maxDist = 3): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1
  const prev = new Array<number>(b.length + 1)
  const curr = new Array<number>(b.length + 1)
  for (let j = 0; j <= b.length; j += 1) prev[j] = j
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i
    let rowMin = curr[0]!
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost)
      if (curr[j]! < rowMin) rowMin = curr[j]!
    }
    if (rowMin > maxDist) return maxDist + 1
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j]!
  }
  return prev[b.length]!
}

export function suggestClosestCliCommand(rawInput: string): string | null {
  const candidate = stripControlChars(rawInput).trim().toLowerCase().replace(/^-+/, '')
  if (!candidate || candidate.length > 32) return null

  for (const entry of CLI_COMMAND_CATALOG) {
    if (entry.aliases.includes(candidate)) {
      return entry.command
    }
  }
  const prefixHit = CLI_COMMAND_CATALOG.find(
    (entry) => candidate.length >= 3 && entry.command.startsWith(candidate)
  )
  if (prefixHit) return prefixHit.command

  let bestCmd: string | null = null
  let bestScore = 3
  const maxAllowed = candidate.length <= 4 ? 1 : 2
  for (const entry of CLI_COMMAND_CATALOG) {
    const dist = computeBoundedEditDistance(candidate, entry.command, maxAllowed)
    if (dist <= maxAllowed && dist < bestScore) {
      bestScore = dist
      bestCmd = entry.command
    }
  }
  return bestCmd
}

export function resolveCanonicalHelpTopic(topic: string, cwd?: string): string | null {
  const normalized = stripControlChars(topic).trim().toLowerCase().replace(/^-+/, '')
  if (!normalized) return ''
  for (const entry of CLI_COMMAND_CATALOG) {
    if (entry.command === normalized || entry.aliases.includes(normalized)) {
      return entry.command
    }
  }
  if (isSupportedTaskType(normalized, resolveCandidateTaskConfig(cwd).allowedTypes)) {
    return 'task'
  }
  return null
}

export function renderTopicHelpByCanonicalName(canonical: string): string {
  switch (canonical) {
    case '':
      return ROOT_HELP.trimEnd()
    case 'create':
      return CREATE_HELP.trimEnd()
    case 'clone':
      return CLONE_HELP.trimEnd()
    case 'init':
      return INIT_HELP.trimEnd()
    case 'task':
      return TASK_HELP.trimEnd()
    case 'commit':
      return COMMIT_HELP.trimEnd()
    case 'push':
      return PUSH_HELP.trimEnd()
    case 'watch':
      return WATCH_HELP.trimEnd()
    case 'release':
      return RELEASE_HELP.trimEnd()
    case 'production':
      return PRODUCTION_HELP.trimEnd()
    case 'status':
      return STATUS_HELP.trimEnd()
    case 'sync':
      return SYNC_HELP.trimEnd()
    case 'stash':
      return STASH_HELP.trimEnd()
    case 'deps':
    case 'dependabot':
      return DEPS_HELP.trimEnd()
    case 'rollback':
      return ROLLBACK_HELP.trimEnd()
    case 'hotfix':
      return HOTFIX_HELP.trimEnd()
    case 'coolify':
      return COOLIFY_HELP.trimEnd()
    case 'slack':
    case 'chatops':
    case 'slack-ops':
      return SLACK_HELP.trimEnd()
    case 'vercel':
      return VERCEL_HELP.trimEnd()
    case 'npm':
      return NPM_HELP.trimEnd()
    case 'spaces':
      return SPACES_HELP.trimEnd()
    case 'org':
      return ORG_HELP.trimEnd()
    case 'team':
      return TEAM_HELP.trimEnd()
    case 'repo':
      return REPO_HELP.trimEnd()
    case 'graph':
      return GRAPH_HELP.trimEnd()
    case 'integrations':
      return INTEGRATIONS_HELP.trimEnd()
    case 'config':
      return CONFIG_HELP.trimEnd()
    case 'monitoring':
      return MONITORING_HELP.trimEnd()
    case 'audit':
      return AUDIT_HELP.trimEnd()
    case 'notifications':
      return NOTIFICATIONS_HELP.trimEnd()
    case 'chat':
      return CHAT_HELP.trimEnd()
    case 'profile':
      return PROFILE_HELP.trimEnd()
    case 'billing':
      return BILLING_HELP.trimEnd()
    case 'device':
      return DEVICE_HELP.trimEnd()
    case 'login':
      return LOGIN_HELP.trimEnd()
    case 'whoami':
      return WHOAMI_HELP.trimEnd()
    case 'logout':
      return LOGOUT_HELP.trimEnd()
    case 'daemon':
      return DAEMON_HELP.trimEnd()
    case 'version':
      return VERSION_HELP.trimEnd()
    case 'man':
      return MAN_HELP.trimEnd()
    case 'help':
      return HELP_HELP.trimEnd()
    default:
      return ROOT_HELP.trimEnd()
  }
}

export function renderAllCommandsHelpReference(): string {
  const sections: string[] = [ROOT_HELP.trimEnd()]
  for (const entry of CLI_COMMAND_CATALOG) {
    sections.push(
      `${'='.repeat(72)}\nCOMMAND: eggy ${entry.command}\n${'='.repeat(72)}\n${renderTopicHelpByCanonicalName(entry.command)}`
    )
  }
  return sections.join('\n\n')
}

export function getTopicHelp(topic?: string, cwd?: string): string {
  if (!topic || !topic.trim()) return ROOT_HELP.trimEnd()
  const canonical = resolveCanonicalHelpTopic(topic, cwd)
  if (canonical !== null) {
    return renderTopicHelpByCanonicalName(canonical)
  }
  const safeShownTopic = stripControlChars(topic).trim().slice(0, 80)
  const suggestion = suggestClosestCliCommand(safeShownTopic)
  const didYouMean = suggestion ? ` Did you mean '${suggestion}'?` : ''
  throw new CliError(
    `Unknown help topic '${safeShownTopic}'.${didYouMean} Run 'eggy --help' to list all commands.`
  )
}
