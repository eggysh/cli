# Eggy CLI (`@eggysh/cli`)

Zero-dependency **Node 24** CLI (`eggy`) for creating, hardening, protecting, scaffolding, and shipping GitHub repositories with GitOps governance ([https://eggy.sh](https://eggy.sh)).

## Requirements

- **Node.js 24+**
- **Git** (`git`)
- **GitHub CLI** (`gh`) authenticated via `gh auth login --scopes repo,read:org,workflow` **or** environment variable `GH_TOKEN` / `GITHUB_TOKEN`

## Installation & Local Development

```sh
pnpm install
pnpm build

# Check help, version, and manual page
./dist/cli.js --help
./dist/cli.js version
./dist/cli.js man
```

## Usage

### End-to-End Repository Bootstrap (`eggy create`)

Running `eggy create` executes the complete security-first setup automatically:

1. **Preflight Checks:** Verifies `git` and `gh` installations, internet connectivity, GitHub API health, login status, and token authorization scopes.
2. **Safe Naming & Directory Setup:** Validates repository names against combined Git, GitHub, and cross-platform OS directory rules (`1..100` characters; leaving the name empty defaults to the current directory's name), checks availability on GitHub, and safely prepares the target local directory (`.` or `<repo-name>`, blocking `/`, `$HOME`, symlinks, and nested Git repositories).
3. **Pre-Commit Repository Hardening:** Creates a completely empty GitHub repository (`auto_init: false`) and **immediately** secures repository settings (disables rebase merges, enforces 40-char Action SHA pinning, locks default `GITHUB_TOKEN` permissions to `read`, and enables Secret Scanning + Push Protection, Private Vulnerability Reporting, and Dependabot alerts + security fixes) plus signed/immutable Tag Rulesets **before** the first commit is written.
4. **GitHub-Signed Initial Commit (At Least 1 File, Zero Local Push):** Commits `README.md` via GitHub's Contents API (`chore: init commit` / `Initial commit.`) onto the main branch (default `main`, customizable e.g. `master`), producing an automatically **Verified** (green) commit without requiring local GPG/SSH key setup or `git push`.
5. **Branch Topology & GitHub Branch Rulesets:** Creates `dev` (or a custom integration branch such as `development`) on GitHub from the main branch (`main` / `master`) and applies active **GitHub Branch Rulesets**:
   - **Mandatory Signed Commits (`required_signatures`)** on `main` (or `master`), `dev`, `hotfix`, and `release`.
   - **`main` (or custom main branch):** Accepts **Merge Commits only** (`allowed_merge_methods: ["merge"]` — Squash & Rebase disabled).
   - **`dev`, `hotfix`, `release`, & `chore/dependabot`:** Accept **Squash & Merge only** (`allowed_merge_methods: ["squash"]` — Merge Commit & Rebase disabled for feature/fix PRs, while allowing Eggy post-release fast-forward / signed merge sync so `dev` preserves 100% of `main` commit hashes, and isolating verified dependency bot bumps in the 6th Ruleset `Eggy dependabot Pool Protection`).
   - **Personal vs Organization Review Preset:** `0` required human approvals on `personal` (with `required_review_thread_resolution: true` when CodeRabbit is enabled so unresolved review threads block merging without self-approval deadlock), or strict 2-member review (`1` author + `1` distinct reviewer with `require_last_push_approval` + `CODEOWNERS`) on `organization`.
6. **Automatic GitHub Apps Installation:** Immediately after repository and branch security are active, inspects `/user/installations` and automatically attaches:
   - [**Eggy**](https://github.com/apps/eggysh) (`--eggy eggysh`, default)
   - [**CodeRabbit**](https://github.com/apps/coderabbitai) (`--reviewer coderabbit --reviewer-plan free`, default Free plan)
   - [**Codecov**](https://github.com/apps/codecov) (`--tester codecov --tester-plan free`, default Free plan with tokenless OIDC)
   - Optional [**Mergify**](https://github.com/apps/mergify) (`--merger mergify --merger-plan free`)
7. **Initial Feature, Dependabot Pool, & Complete Ecosystem Scaffolding:** Creates Issue **`feat: init feat`**, creates & links branch **`feat/init-feat`** from `dev`, automatically provisions Day-0 Issue **`chore: dependabot`** + linked bot-only branch **`chore/dependabot`** (in Eggy App mode) + 6th Ruleset **`Eggy dependabot Pool Protection`**, runs `git init` + `git fetch --all --prune`, checks out `<main-branch>` → `dev` → `feat/init-feat`, enables `.githooks/pre-commit`, and populates all Eggy scaffolding files (`.gitignore`, `.editorconfig`, `.gitattributes`, `LICENSE`, `.coderabbit.yaml`, `codecov.yml`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`, `SECURITY.md`, `SUPPORT.md`, `.github/CODEOWNERS`, `.github/ISSUE_TEMPLATE.md`, `.github/PULL_REQUEST_TEMPLATE.md`, `.github/copilot-instructions.md`, `.github/dependabot.yml`, `.github/eggy.json`, `.github/eggy-token-policy.json`, and `.github/workflows/{ci,issue,pr,release}.yml`).

### Dependabot Pool Management (`eggy deps` / `eggy dependabot`)

- `eggy deps status` — Inspect open Dependabot/Renovate/StepSecurity PRs and `chore/dependabot` alignment with `dev`.
- `eggy deps init-pool` — Idempotently create/sync Issue `chore: dependabot`, linked branch `chore/dependabot`, and `Eggy dependabot Pool Protection`.
- `eggy deps rebase` — Rebase open dependency bot PRs cleanly against the latest pool base.
- `eggy deps promote [--pool | --all | <pr-number...>]` — Promote pooled updates from `chore/dependabot` (or Virtual Draft Pool) into `dev` via GitHub-signed Squash Merge and automatically reset/re-sync `chore/dependabot`.

### Governed Task Provisioning (`eggy task [commit-convention] "<task-title>"`)

Running `eggy task` interactively (which prompts you to select `feat`, `fix`, `fix --hotfix`, `fix --release`, `chore`, etc.) or `eggy task <commit-convention> "<task-title>" [--scope <scope-name>] [--desc "<description>"] [--breaking|-b] [--hotfix | --release [vX.Y.Z]] [--carry|--pop-stash]` (for any Conventional Commit type such as `feat`, `fix`, `security`, `perf`, `refactor`, `docs`, `build`, `ci`, `chore`, `test`, `style`, `revert`) provisions a governed work task in 10 automated steps:

1. **Conflict Preflight:** Fails closed with a resolve-conflict error if local Git conflicts or an in-progress merge/rebase exist.
2. **Auto-Stash:** Automatically stashes uncommitted local changes (`git stash push --include-untracked`).
3. **Switch to Base Branch (`dev`, `hotfix`, or `release/v*`):** Checks out `dev` by default; exclusively for `eggy task fix`, passing `--hotfix` creates `fix/*` from `hotfix` and passing `--release` creates `fix/*` from the active `release/v*` UAT branch (strictly enforcing `fix/...` non-breaking branch names on both `hotfix` and `release/v*`).
4. **Create (or Reuse) GitHub Issue:** Creates an Issue titled `<task-type>(<scope>): <task-title>` (or `<task-type>(<scope>)!: <task-title>` when `--breaking` / `-b` is passed) with `--desc` (accepting inline Markdown text, `<filepath>`, or `@<filepath>` with symlink/realpath secret-file protection), or idempotently reuses an orphaned open Issue with the exact same title on retry.
5. **Self-Assign Issue:** Assigns the Issue to the authenticated creator.
6. **Create Strictly Linked Remote Branch (`1 Issue = 1 Branch = 1 PR`):** Creates `<task-type>/<scope>/<task-slug>` (e.g. `feat/auth/init-aut`), `<task-type>/<task-slug>` (e.g. `feat/init-aut`), or `<task-type>-breaking/[<scope>/]<task-slug>` (when `--breaking` is passed, e.g. `feat-breaking/auth/drop-v1` <-> `feat(auth)!: drop v1`) on GitHub directly from `dev`, strictly linked to the Issue via GitHub's `createLinkedBranch` GraphQL API. Individual commits inside the work branch may use distinct Conventional Commit messages via `eggy commit`.
7. **Fetch & Pull Prune:** Runs `git fetch --all --prune` and `git pull --all --prune --ff-only`.
8. **Verify Sync & Branch Availability:** Ensures local `dev` matches `origin/dev` and the created branch is fetched locally.
9. **Prune Remote-Deleted Local Branches:** Safely deletes stale local branches whose remote tracking branches were deleted on remote (preserving any unpushed or unmerged work).
10. **Checkout Task Branch (& Optional `--carry`):** Checks out the created branch locally ready for `eggy push` (and automatically pops stashed WIP edits onto the new branch when `--carry` / `--pop-stash` is passed).

### Automated Feature Delivery (`eggy push`)

Running `eggy push [--draft-only | --ready-only]` from any work branch (`<type>/<slug>`, `<type>/<scope>/<slug>`, or `<type>-breaking/[<scope>/]<slug>`) automates the entire delivery cycle:

1. **Fail-Closed Conflict Guard & Mandatory `origin/dev` Up-to-Date Sync:** Never auto-resolves Git conflicts in CLI — immediately stops with exit code `1` and lists conflicted files so you or your AI coding agent (per `AGENTS.md`) can resolve them safely. Before pushing, fetches `origin` and guarantees the branch is **100% up to date with `origin/dev`** (`HEAD..origin/dev == 0`).
2. **Conventional Commit & Push:** Stages local edits and commits with the branch-derived Conventional Commit title (`feat/init-feat` → `feat: init feat`, `feat-breaking/auth/drop-v1` → `feat(auth)!: drop v1`, resilient even if intermediate local `wip` checkpoints were committed earlier), verifies up-to-date alignment with `origin/dev`, then pushes to `origin`.
3. **Draft PR & Standardized Description (`--draft-only` Exit Point):** Matches or auto-creates an Issue with the identical title (`1 Issue = 1 Branch = 1 PR`; individual work-branch commits may use distinct messages), opens/updates a **Draft PR** targeting `dev` (or `hotfix/v*` / `release/v*`) using the standardized Eggy description (`BREAKING CHANGE: ...` at the very top when breaking, followed by `issues:\n- <title> (#<number>)` and `commits:\n- <subject> (<7-char-sha>)`), and assigns the committing user. Passing `--draft-only` exits `0` right here (`organization` repos default `devQueueLock` to `"ready-only"` so teammates' Draft PRs run CI/Codecov in parallel without blocking `dev`).
4. **Draft Codecov / CI Gate → Ready for Review → CodeRabbit Gate (`--ready-only` Exit Point):** Waits for CI & Codecov while Draft; promotes to **Ready for Review** once green; triggers and waits for **CodeRabbit** review (stopping with actionable file/line findings if fixes are needed so you can fix locally and re-run `eggy push`). Passing `--ready-only` exits `0` once ready and green so human teammates can review/approve.
5. **Safe Post-Merge Sync & Branch Pruning:** Squash-merges into `dev` (or `hotfix`), deletes the merged remote branch, switches locally to the base branch, pulls latest `origin/<base>` (`--ff-only`) **before** deleting local branches, and prunes stale remote-deleted tracking branches (never deleting unpushed local branches or branches with unmerged commits).

### Semantic Versioning, UAT Staging, & Signed Releases (`eggy release`)

`main` **only** accepts **Merge Commits** (`merge_method: "merge"` — never squash or rebase) from **`release/v<version>`** or **`hotfix`** (direct `dev -> main` PRs are blocked so every release can optionally stage in UAT first):

1. **Zero-Dependency SemVer 2.0 Calculation & Preview:** Inspects commits ahead of `main` (`--breaking` / `!:` / `BREAKING CHANGE:` → Major `v1.0.0` or `v(X+1).0.0`; `feat:` → Minor `vX.(Y+1).0`; any other commit including `fix:`, `chore:`, `docs:` → Patch `vX.Y.(Z+1)`, or `v0.1.0` on first release) and logs the complete release preview.
2. **Typed Repo+Version Confirmation & `--confirm` Bypass:** Prompts you to re-type `<owner>/<repo> v<version>` interactively, or verifies `--confirm <owner>/<repo>@v<version>` in one command (failing closed if the calculated version differs).
3. **Issue `release: v<version>` + Linked `release/v<version>` + Standardized Draft PR:** Creates and self-assigns `release: v<version>`, cuts linked branch `release/v<version>` from latest `dev`, and opens a Draft PR targeting `main` with `BREAKING CHANGE:` (on top if breaking) + `issues:` + `commits:`.
4. **UAT Staging (`eggy release` + `eggy task fix ... --release`), Codecov & CodeRabbit Gates, & Signed Production Merge (`eggy production`):** Run `eggy release` to stage on `release/v<version>` after Draft CI/Codecov pass for UAT testing (fixing UAT bugs via `eggy task fix "<title>" --release` + `eggy push`), then run `eggy production` to promote Ready for Review, pass CodeRabbit & peer review, and Merge Commit into `main`.
5. **Cloud-Signed Annotated Tags (`@eggyshbot`, Zero Local User GPG), Auto-Generated Release Notes, Attested Packages, & `main -> dev` Hash Sync:** Verifies GitHub-signed merge commit + cloud-signed annotated SemVer & floating tags (`@eggyshbot` Ed25519 `SSHSIG` on `api.eggy.sh`, green `Verified` on both `/releases` and `/tags` with zero local GPG setup) + GitHub Release (`POST /releases/generate-notes`) + Sigstore-attested `.github/workflows/release.yml` (tokenless `npmjs.com` OIDC Trusted Publishing with automatic `npm stage publish` fallback when `Allowed actions` restricts direct `npm publish`), prunes `release/v<version>`, and syncs 100% of `main` commit hashes back into `dev` so only `main` and `dev` remain locally.

### Signed Production Hotfixes (`eggy task fix "<title>" --hotfix` / `eggy hotfix`)

When an urgent production bug occurs on `main` (even while `dev` has unreleased features and even if local developer commits are unsigned):

1. `eggy hotfix <slug>` creates or fast-forwards `hotfix/v<patch>` from `main`, opens Issue `fix: <summary>`, checks out linked `fix/<slug>`, and pins `branch.fix/<slug>.eggyBase = hotfix/v<patch>`.
2. Code the fix locally (unsigned local commits on `fix/<slug>` are allowed) and run `eggy push` — GitHub squash-merges `fix/<slug> -> hotfix/v<patch>` as a **GitHub-signed (`Verified`)** commit.
3. Run `eggy production` (or promote the `hotfix/v<patch> -> main` Release PR via `/production` / `/release`) — Eggy merges `hotfix/v<patch> -> main` with a **GitHub-signed Merge Commit**, publishes the cloud-signed annotated tag (`@eggyshbot`) & GitHub Release, and **automatically syncs 100% of `main`'s exact commit hashes into `dev`** via 3-Tier Zero-Sync-Commit alignment.

```sh
# Interactive wizard
eggy create

# Non-interactive with defaults (Eggy + CodeRabbit Free + Codecov Free)
eggy create my-new-repo --yes

# Start a new Conventional Commit task (interactive task-type picker or explicit one-liner)
eggy task
eggy task feat "init aut" --scope auth --desc "Bootstrap authentication module"
eggy task fix "resolve token expiry" --desc "Bound OAuth token clock skew"
eggy task chore "update github workflows" --desc ./docs/oauth2-spec.md
eggy task feat "drop legacy v1 session" --scope auth --breaking --carry

# Ship current feature branch (full squash-merge, or team non-blocking stages)
eggy push
eggy push --draft-only
eggy push --ready-only

# Stage a release on release/vX.Y.Z for UAT, ship a UAT bugfix, then release to main
eggy release --stage
eggy task fix "resolve uat checkout timeout" --release
eggy push
eggy release --confirm my-org/my-new-repo@v0.1.0

# One-line major breaking release
eggy release --breaking --confirm my-org/my-new-repo@v1.0.0

# Signed production hotfix (fix/... -> squash into hotfix -> release hotfix to main -> auto-sync dev)
eggy task fix "urgent auth bug" --hotfix
eggy push
eggy release --hotfix --confirm my-org/my-new-repo@v1.0.1

# Start a signed production hotfix (fix/<slug> -> squash into hotfix -> release to main -> auto-sync dev)
eggy hotfix urgent-auth-bug
eggy push

# Initialize inside the current directory for an organization with custom options
eggy create my-org/my-new-repo --dir . --private --dev-branch development --account-type organization --eggy eggysh --reviewer coderabbit --tester codecov --yes

# SaaS GitHub App mode (omits in-repo GitOps workflow YAML files)
eggy create my-new-repo --gitops-mode app --yes

# Web frontend repository with strict shadcn UI Design System governance (default preset b44FiwNyC, rtl: false)
eggy create my-web-app --project-type web-frontend --yes

# Web frontend with a custom official shadcn preset token or enumerable overrides
eggy create my-web-app --project-type web-frontend --shadcn-preset b44FiwNyC --shadcn-template next --yes

# Backend repository with NestJS + pnpm monorepo + PostgreSQL/Prisma on Supabase + Vercel Serverless
eggy create my-api-repo --project-type backend --yes

# Fullstack monorepo combining strict shadcn UI Design System + NestJS Supabase Prisma backend
eggy create my-fullstack-repo --project-type fullstack --yes

# Preview empty GitHub repository creation payload without side effects
eggy create my-new-repo --dry-run

# Version, Help, & Manual
eggy version
eggy help create
eggy help push
eggy man
```

## Verification

```sh
pnpm verify
```

## Contributing & Support

- [Contributing Guidelines](./CONTRIBUTING.md)
- [Code of Conduct](./CODE_OF_CONDUCT.md)
- [Support](./SUPPORT.md)
- [Security Policy](./SECURITY.md)

## License

[MIT](./LICENSE)
