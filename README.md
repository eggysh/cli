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

## Complete 37-Command Catalog

Full flag-by-flag documentation for every command lives on [`docs.eggy.sh/guides/cli`](https://docs.eggy.sh/guides/cli).

### 1. Setup & Brownfield Adoption

| Command | Aliases | Description |
| :--- | :--- | :--- |
| **`eggy create [repo]`** | `new`, `scaffold` | End-to-end security-first repository bootstrap: preflight checks, empty repo hardening, GitHub-signed initial commit, 6 signed Branch/Tag/Dependabot-Pool Rulesets, automatic GitHub Apps attachment (`eggysh`, `coderabbitai`, `codecov`), `chore: dependabot` pool, `feat/init-feat` scaffolding, `shadcn/ui` (`b44FiwNyC`), NestJS/Prisma/Supabase, 14-provider Social OAuth, 2FA/Passkeys, and 4-stage CI/CD (`135+` flags) |
| **`eggy clone <repo>`** | `checkout-repo` | Clone an Eggy repository, check out `feat/init-feat`, activate `.githooks/*`, and bootstrap `0600` `.env` |
| **`eggy init`** | `adopt` | Adopt any existing brownfield or polyglot repo (Node, Go, Rust, Python, JVM, .NET, Ruby, PHP) into Eggy governance, Rulesets, hooks, and `eggy/*` AI specs |

### 2. Daily Governed Delivery & Zero-Garbage-Branch Hygiene

| Command | Aliases | Description |
| :--- | :--- | :--- |
| **`eggy task [type] "<title>"`** | `branch`, `issue` | 10-step governed task bootstrap: conflict preflight, auto-stash (`--carry` default), base checkout (`dev`, `hotfix/v*` via `--hotfix`, `release/v*` via `--release`), Issue creation/reuse & self-assignment, 1:1 linked remote branch (`createLinkedBranch`), fetch/prune, stale local branch cleanup, and task checkout |
| **`eggy commit`** | `ci-local`, `checkpoint` | Sync remote/local base (`origin/<base>`), run fast uncommitted checks (`--check`), scan staged files for secrets/`50 MiB`/symlinks/nested `.git`/BiDi characters, and create a local Conventional Commit without pushing (`1 Prompt Completed = 1 Local Commit`) |
| **`eggy push`** | `pr`, `ship` | Run `eggy commit`, push, open/update Draft PR (`1 Issue = 1 Branch = 1 PR`), gate CI & Codecov, promote Ready for Review, gate CodeRabbit & required approvals (or hand off with `--async`), squash-merge into `dev`/`release/v*`/`hotfix/v*`, auto-close Issue, delete remote & local task branch, unlock clean secondary worktrees, and return local workspace cleanly to `dev` |
| **`eggy status`** | `st`, `info` | Fast local + remote telemetry: active branch, linked Issue, ahead/behind delta, `devQueueLock` status, parked Dependabot PR count, and next calculated SemVer tag |
| **`eggy sync`** | `pull` | Fetch/prune remotes & tags, detach clean secondary worktrees locking standing refs, fast-forward `main` & `dev`, prune squash-merged (`git merge-tree`) & remote-deleted local branches, prune stale remote merged/orphan branches (`--prune-remote` default, disable via `--no-prune-remote`), sweep untracked merged local branches with `--clean`, self-heal disabled Eggy Rulesets, and carry WIP edits (`--carry`) |

### 3. Staging, Production, Hotfixes & Rollbacks

| Command | Aliases | Description |
| :--- | :--- | :--- |
| **`eggy release`** | `rel`, `stage`, `staging` | Compute monotonic SemVer 2.0, require typed `<owner>/<repo> v<version>` confirmation (or `--confirm`), create Release Issue & linked `release/v<version>` from `dev` to deploy Staging (`stg`), gate CI/Codecov, prune stale `release/v<old>` refs, and auto-supersede outdated staging PRs via `--sync-dev` when `dev` advances SemVer with `0` unmerged UAT commits |
| **`eggy production`** | `prod`, `promote` | Promote staged `release/v<version>` (or `hotfix/v<patch>` via `--hotfix`) into `main` via GitHub-Verified Merge Commit, publish **100% cloud-signed annotated SemVer & floating tags** (`@eggyshbot` Ed25519 `SSHSIG` via `api.eggy.sh`, zero local user GPG), publish GitHub Release notes, trigger CD & attested packages, delete the ephemeral release branch, and run 3-Tier Zero-Sync-Commit `main -> dev` hash alignment |
| **`eggy hotfix <slug>`** | `hf` | Create or fast-forward `hotfix/v<patch>` from `main`, open Issue `fix: <summary>`, and check out linked `fix/<slug>` for emergency production patching |
| **`eggy rollback [vX.Y.Z]`** | `undo` | Prepare an immutable, auditable monotonic patch revert (`fix/rollback-<tag>`) without deleting SemVer tags or force-pushing `main` |

### 4. Dependency Pool Governance

| Command | Aliases | Description |
| :--- | :--- | :--- |
| **`eggy deps <subcommand>`** | `dependabot` | Manage the bot-only `chore/dependabot` pool (`status`, `init-pool`, `rebase`, `promote [--pool \| --all \| <pr...>]`) and Virtual Draft Pool |

### 5. Cloud, Self-Hosted, & Tokenless NPM OIDC Provisioning

| Command | Aliases | Description |
| :--- | :--- | :--- |
| **`eggy vercel`** | `serverless` | Link Vercel Serverless project, wire Supabase/Neon/MongoDB + NestJS Devtools/Observe/Mau + 3rd-party APIs, sync encrypted env vars & `gh` secrets, and auto-open deployment URL |
| **`eggy coolify`** | `self-host`, `selfhost`, `vps` | Provision & harden a self-hosted Coolify v4 VPS over Ed25519 SSH (GCP/AWS/DigitalOcean/Azure/Hetzner/Custom) with Zero-Trust Tailscale, Resend, Cloudflare R2, and automated `main` release deploys |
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

# Start a governed feature task, commit per prompt, and ship via squash-merge to dev
eggy task feat "add team billing portal" --scope billing --desc "Implement workspace plan upgrades"
eggy commit --check
eggy push

# Sync local clone & purge all merged/orphan local and remote garbage branches
eggy sync --clean

# Stage release on stg, fix UAT bugs if needed, then ship signed production release
eggy release --confirm my-org/my-fullstack-app@v0.2.0
eggy task fix "resolve uat checkout timeout" --release
eggy push
eggy production --confirm my-org/my-fullstack-app@v0.2.0

# Configure 1-time hands-free tokenless npmjs.com OIDC Trusted Publishing
eggy npm trust
eggy npm status
```

## Verification

```sh
pnpm verify
```

## Contributing & Support

- [Documentation (`docs.eggy.sh`)](https://docs.eggy.sh)
- [Strict Eggy GitFlow](./eggy/GITFLOW_STRICT.md)
- [Contributing Guidelines](./CONTRIBUTING.md)
- [Code of Conduct](./CODE_OF_CONDUCT.md)
- [Support](./SUPPORT.md)
- [Security Policy](./SECURITY.md)

## License

[MIT](./LICENSE)
