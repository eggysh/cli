# Eggy CLI (`@eggysh/cli`)

Eggy CLI to create, manage, and release projects effortlessly.

*Zero-runtime-dependency, 100% deterministic Node 24 command-line tool (`eggy`) for creating, hardening, adopting, governing, provisioning, and shipping GitHub repositories with strict GitOps automation ([`eggy.sh`](https://eggy.sh) · [`docs.eggy.sh`](https://docs.eggy.sh)).*

## Requirements

- **Node.js 24+**
- **Git** (`git`)
- **GitHub CLI** (`gh`) authenticated via `gh auth login --scopes repo,read:org,workflow` **or** `GH_TOKEN` / `GITHUB_TOKEN` environment variable

## Installation & Quick Start

```sh
# Zero-install execution
npx @eggysh/cli@latest --help

# Global install with pnpm
pnpm add -g @eggysh/cli
eggy version --doctor
```

Local development inside this repository:

```sh
pnpm install
pnpm build
./dist/cli.js --help
./dist/cli.js version --doctor
./dist/cli.js man
```

## Complete 40-Command Catalog

Full flag-by-flag documentation for every command lives on [`docs.eggy.sh/guides/cli`](https://docs.eggy.sh/guides/cli). Global `-C <dir>` / `--cwd <dir>` works before or after any subcommand.

### 1. Setup & Brownfield Adoption

| Command | Aliases | Description |
| :--- | :--- | :--- |
| **`eggy create [repo]`** | `new`, `scaffold` | End-to-end security-first repository bootstrap: preflight checks, empty repo hardening, GitHub-signed initial commit, 6 signed Branch/Tag/Dependabot-Pool Rulesets, automatic GitHub Apps attachment (`eggysh`, multi-reviewer `--reviewer coderabbit,greptile,cursor,copilot,gemini,claude`, `codecov`), `chore: dependabot` pool, `feat/init-feat` scaffolding, `shadcn/ui` (`b44FiwNyC`), NestJS/Prisma/Supabase, 14-provider Social OAuth, 2FA/Passkeys, and 4-stage CI/CD (`135+` flags) |
| **`eggy clone <repo>`** | `checkout-repo` | Clone an Eggy repository, check out `feat/init-feat`, activate `.githooks/*`, and bootstrap `0600` `.env` |
| **`eggy init`** | `adopt` | Adopt any existing brownfield or polyglot repo (Node, Go, Rust, Python, JVM, .NET, Ruby, PHP) into Eggy governance, Rulesets, Universal Multi-Reviewer configs (`--reviewer`), hooks, and 2-layer `eggy/*` AI specs |

### 2. Daily Governed Delivery & Zero-Garbage-Branch Hygiene

| Command | Aliases | Description |
| :--- | :--- | :--- |
| **`eggy task [type] "<title>"`** | `branch`, `issue` | 10-step governed task bootstrap (including `--offline` local branch creation with deferred Issue reconciliation on first online `eggy push`): conflict preflight, auto-stash (`--carry` default), context-aware base routing (`release/v*` & `hotfix/v*` **strictly accept non-breaking `fix/*` only**; any non-`fix`/breaking task always routes onto `dev`), immediate 1:1 Issue creation/reuse embedding Eggy's **5 Smart Mandatory Task Rules** DoD checklist, idempotent linked remote branch create-or-checkout, fetch/prune, local ephemeral cleanup, and task checkout |
| **`eggy commit`** | `ci-local`, `checkpoint` | Sync remote/local base (`origin/<base>` with smart 5-min `FETCH_HEAD` TTL), run deduplicated task verification (`--check`: TypeScript, **ESLint** `eslint --max-warnings=0`, real behavioral test suites, zero-risk security checks), scan staged files for secrets/`50 MiB`/symlinks/nested `.git`/BiDi characters, synthesize optional `--ai` messages (`gemini-3.5-flash-lite` / `claude-sonnet-4-6` / `gpt-4.1-mini`), and create a local Conventional Commit without pushing (`1 Prompt Completed = 1 Local Commit`) |
| **`eggy push`** | `pr`, `ship` | Run `eggy commit`, push, open/update Draft PR (`1 Issue = 1 Branch = 1 PR`), gate CI & Codecov, promote Ready for Review, gate 3-signal Universal Multi-Reviewer checks (CodeRabbit, Greptile, Cursor Bugbot, Copilot, Gemini, Claude) & required approvals (fail-closed against unresolved blocking findings or human `CHANGES_REQUESTED`), squash-merge into `dev`/`release/v*`/`hotfix/v*`, auto-close Issue, delete remote & local task branch, and return local workspace cleanly to `dev` |
| **`eggy watch <pr>`** | `watch-pr`, `wait-pr` | Real-time zero-token Pull Request CI and 3-signal Universal Multi-Reviewer watcher (`--reviewer`, `--auto-trigger`, `--json`) with Anti-Flip-Flop resolved-file memory and Hard 2-Round Circuit Breaker |
| **`eggy status`** | `st`, `info` | Fast local + remote telemetry: active branch, linked Issue, ahead/behind delta, local stash summary (`conflict` / `redundant`), `devQueueLock` status, parked Dependabot PR count, and next calculated SemVer tag |
| **`eggy sync`** | `pull` | Fetch-first zero-stash fast-path, prune remotes & tags, detach clean secondary worktrees locking standing refs, fast-forward `main` & `dev`, resolve Tier-3 sync branches (`--resolve [auto\|ours\|theirs]`), prune squash-merged & remote-deleted local branches, prune stale remote merged/orphan branches (`--prune-remote` default), auto-clean redundant Eggy stashes, self-heal disabled Eggy Rulesets, and carry WIP edits (`--carry`) |
| **`eggy stash [action]`** | `stashes` | Pure non-AI local Zero-Orphan-Stash manager (`list`, `show`, `clean`, `apply`, `pop`, `drop`, `branch` — all supporting `--dry-run`): 3-parent (`S`, `S^2`, `S^3`) cryptographic redundancy proof against `origin/dev` & `origin/main`, TOCTOU-safe OID-verified drop, and 1-command governed Issue+branch promotion |

### 3. Staging, Production, Hotfixes & Rollbacks

| Command | Aliases | Description |
| :--- | :--- | :--- |
| **`eggy release`** | `rel`, `stage`, `staging` | Compute monotonic SemVer 2.0, pre-flight sweep redundant stashes & gate unapplied `[conflict]` Eggy auto-stashes (`--ignore-stashes` override; never blocks `--no-carry` or manual stashes), require typed `<owner>/<repo> v<version>` confirmation (or `--confirm`), create Release Issue & linked `release/v<version>` from `dev` to deploy Staging (`stg`), gate CI/Codecov, prune stale `release/v<old>` refs, and enforce `fix/*`-only commits via `--sync-dev` on active staging branches |
| **`eggy production`** | `prod`, `promote` | Promote staged `release/v<version>` (or `hotfix/v<patch>` via `--hotfix`) into `main` via GitHub-Verified Merge Commit, publish **100% cloud-signed annotated SemVer & floating tags** (`@eggyshbot` Ed25519 `SSHSIG` via `api.eggy.sh`, zero local user GPG), publish GitHub Release notes, trigger CD & attested packages, delete the ephemeral release/hotfix branch, and run 3-Tier Zero-Sync-Commit `main -> dev` hash alignment |
| **`eggy hotfix <slug>`** | `hf` | Create or fast-forward `hotfix/v<patch>` from `main`, open Issue `fix: <summary>` (with `eggy-task-base`), and idempotently create-or-checkout linked `fix/<slug>` for emergency production patching (`fix/*`-only) |
| **`eggy rollback [vX.Y.Z]`** | `undo` | Prepare an immutable, auditable monotonic patch rollback restoring `<tag>`'s exact repository tree (`fix/rollback-to-<tag>`, or single-commit `--revert-commit` as `fix/revert-release-<tag>`) without deleting SemVer tags or force-pushing `main` |

### 4. Dependency Pool Governance

| Command | Aliases | Description |
| :--- | :--- | :--- |
| **`eggy deps <subcommand>`** | `dependabot` | Manage the bot-only `chore/dependabot` pool (`status`, `init-pool`, `rebase`, `pool [--all \| <pr...>]`, `check`, `promote [--pool \| --all \| <pr...>]`) and Virtual Draft Pool |

### 5. Cloud, Self-Hosted, & Tokenless NPM OIDC Provisioning

| Command | Aliases | Description |
| :--- | :--- | :--- |
| **`eggy vercel`** | `serverless` | Link Vercel Serverless project, wire Supabase/Neon/MongoDB + NestJS Devtools/Observe/Mau + 3rd-party APIs + turnkey `$0` Backoffice Tailscale OAuth (`devices:core:read`) & First-Time Owner bootstrap, enforce Always-Private `sensitive` env vars + isolated `production` (`--isolate-production-secrets`, `eggy vercel env set`, `eggy vercel harden-secrets`), run opt-in budgeted Deepsec AI audits (`eggy vercel deepsec --max-cost-usd 10 --max-duration 30m` / `pnpm security:deepsec`) with `.deepsec/` gitignored, & `gh secret set` CI secrets, and auto-open deployment URL |
| **`eggy coolify`** | `self-host`, `selfhost`, `vps` | Provision & harden a self-hosted Coolify v4 VPS over Ed25519 SSH (GCP/AWS/DigitalOcean/Azure/Hetzner/Custom) with Zero-Trust Tailscale, Resend, Cloudflare R2, and automated `main` release deploys |
| **`eggy slack`** | `chatops`, `slack-ops` | Auto-setup, provision, & scaffold a Zero-PII, Zero-OTP Slack Operations Hub (clean unprefixed 24/8 channels by default with Smart Collision Guard `--on-conflict`, Slack App manifest, auto-mounted Next.js/API webhook & watchdog routes, GitHub/Resend/Vercel webhooks, `0600` `.env`, GitHub Actions `stdin` secrets, & encrypted Vercel env sync; opt-in on `eggy create --slack`) |
| **`eggy npm [trust\|status\|approve]`** | `npmjs`, `trust-npm` | 1-time CLI setup for hands-free forever tokenless `npmjs.com` OIDC Trusted Publishing with Sigstore Provenance (`npm >= 11.15.0`, zero manual `/access` browser toggles and zero static `NPM_TOKEN` secrets; supports `--staged-only` + `eggy npm approve`) |

### 6. Eggy Studio Cloud Parity (11 Commands)

`eggy spaces` · `eggy org` · `eggy team` · `eggy repo` · `eggy graph` · `eggy integrations` · `eggy config` · `eggy monitoring` · `eggy audit` · `eggy notifications` · `eggy chat`

### 7. Account, Profile, Billing, Device, Daemon & Reference (10 Commands)

`eggy login` · `eggy whoami` · `eggy logout` · `eggy profile` · `eggy billing` · `eggy device` · `eggy daemon` · `eggy version` · `eggy help` · `eggy man`

## Common Examples

```sh
# Create a new fullstack repository (strict shadcn b44FiwNyC + NestJS + Supabase Prisma)
eggy create my-fullstack-app --project-type fullstack --yes

# Adopt an existing polyglot repository into Eggy governance
eggy init

# Start a governed feature task (embeds the 5 Strict Mandatory Eggy Task Rules checklist),
# add unit/integration/E2E tests & update README.md if relevant, verify lint + tests + security, and ship
eggy task feat "add team billing portal" --scope billing --desc "Implement workspace plan upgrades"
eggy commit --check
eggy push

# Sync local clone & purge all merged/orphan local and remote garbage branches
eggy sync --clean

# Stage release on stg, ship a UAT bugfix (fix/* only on release/v*), then promote to main
eggy release --stage --confirm my-org/my-fullstack-app@v0.2.0
eggy task fix "resolve uat checkout timeout" --release
eggy push
eggy production --confirm my-org/my-fullstack-app@v0.2.0

# Non-fix work while on release/v* or hotfix/v* automatically routes onto dev with 1:1 Issue creation
eggy task "feat(ui): add billing overview"

# Signed production hotfix (fix/* only -> hotfix/v* -> main -> auto-sync dev)
eggy hotfix "urgent auth bug"
eggy push
eggy production --hotfix --confirm my-org/my-fullstack-app@v0.2.1

# Configure 1-time hands-free tokenless npmjs.com OIDC Trusted Publishing
eggy npm trust
eggy npm status
```

## Verification

`@eggysh/cli` enforces **zero untested code** (100% of `src/**/*.ts` modules covered by unit tests, plus cross-command integration tests and compiled binary E2E tests), **ESLint** (`eslint --max-warnings=0`), and **zero-risk security checks** (`scripts/verify-security.mjs` + `scripts/verify-production-readiness.mjs`):

```sh
pnpm check:security
pnpm lint
pnpm test:unit
pnpm test:integration
pnpm test:e2e
pnpm verify
```

## Contributing & Support

- [Documentation (`docs.eggy.sh`)](https://docs.eggy.sh)
- [Strict Eggy GitFlow](./eggy/GITFLOW_STRICT.md)
- [Contributing Guidelines](./CONTRIBUTING.md)
- [Code of Conduct](./CODE_OF_CONDUCT.md)
- [Support](./SUPPORT.md)
- [Security Policy](./SECURITY.md)

## License & Trademarks

Copyright (c) 2026 Eggy. Author: [Muhammad Rendra](https://github.com/mnrendra). Licensed under the [MIT License](./LICENSE). See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

All third-party product names and marks referenced in CLI commands or templates (including GitHub, Google, Apple, Microsoft, Meta, AWS, Vercel, Supabase, Neon, Cloudflare, Resend, Polar.sh, Stripe, Coolify, Tailscale, Docker, npm, and Tauri) are trademarks of their respective owners and are excluded from the MIT license grant. Eggy is an independent platform and is not affiliated with, sponsored by, or endorsed by any third-party provider.
