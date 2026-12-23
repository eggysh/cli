@eggy/COPYRIGHT_AND_AUTHOR.md
@eggy/GITFLOW_STRICT.md
@eggy/AI_AUTOPILOT.md
@eggy/PRODUCTION_READINESS.md
@eggy/THIRD_PARTY_STACK.md

# AGENTS.md

Instructions for AI coding agents working in **@eggysh/cli** (a zero-runtime-dependency, 100% deterministic non-AI Node 24 TypeScript ESM CLI providing the `eggy` command for creating, hardening, protecting, and scaffolding world-class production GitHub repositories).

> **CENTRALIZED EGGY AI & ARCHITECTURE HUB (`eggy/`):** All AI autopilot rules, production readiness invariants, and `$0` Free-Tier 3rd-party scaffolding catalogs live inside [`eggy/`](./eggy/README.md).

## Repository Layout

- `eggy/` — **Centralized AI Autopilot, Production Readiness Specification, & Zero-Cost 3rd-Party Blueprints** (`eggy/README.md`, `eggy/AI_AUTOPILOT.md`, `eggy/PRODUCTION_READINESS.md`, `eggy/THIRD_PARTY_STACK.md`, `eggy/FEATURES_SETUP.md`, `eggy/scaffolding/*`).
- `package.json` — Package metadata (`@eggysh/cli`), `eggy` binary (`./dist/cli.js`), `man` page (`./man/eggy.1`), zero runtime `dependencies`, Node 24 engine constraint, and scripts (`build`, `typecheck`, `test`, `verify`).
- `src/auth.ts` — GitHub token resolution (`GH_TOKEN` / `GITHUB_TOKEN` env vars + `gh auth token --hostname <host>` fallback) and login instructions.
- `src/github.ts` — Hardened GitHub REST, GraphQL, and Status client (`HTTPS` enforced except loopback for tests, `redirect: "error"`, `AbortSignal.timeout`), GitHub-signed initial commit via Contents API, Repository Rulesets (`required_signatures`, `main` merge-only, `dev`/`hotfix` squash-only), repository security baseline hardening, and linked issue branch creation.
- `src/git.ts` — Local `git` & `gh` prerequisite checks, dangerous-directory/symlink/nested-repo guards, `git init`, authenticated `fetch --all --prune`, branch checkout, `.githooks` activation, and commit/tag signing configuration.
- `src/eggy-blueprint.ts` — Generators for the centralized `eggy/` directory (`eggy/README.md`, `eggy/AI_AUTOPILOT.md`, `eggy/THIRD_PARTY_STACK.md`, `eggy/scaffolding/integrations-blueprint.ts`, `eggy/scaffolding/playwright.config.ts`) emitted into every scaffolded repository.
- `src/features-preset.ts` — Validators and `.env.example` / `eggy/FEATURES_SETUP.md` generators for built-in Auth, Resend, Sentry+OTel, Cloudflare Turnstile, Better Stack, PostHog, Upstash Redis, Inngest/QStash/Trigger.dev, Polar.sh/Stripe, Cloudflare R2, and Playwright (`WorldClassStackConfiguration`).
- `src/shadcn-preset.ts` — Official `shadcn` preset enumerables, strict Base62 bitpack encoder/decoder (`b44FiwNyC` default, `rtl: false`), and `eggy/DESIGN_SYSTEM.md` + `scripts/verify-design-system.mjs` template generators for `web-frontend` / `fullstack` projects.
- `src/backend-preset.ts` — Configurable NestJS + `pnpm` + monorepo + PostgreSQL/Prisma/Supabase + Vercel backend preset validators and `eggy/BACKEND_ARCHITECTURE.md` + `scripts/verify-backend-architecture.mjs` template generators for `backend` / `fullstack` projects.
- `src/templates.ts` — Generators for `.gitignore`, `LICENSE`, `README.md`, `.githooks/pre-commit` secret/branch/UI/backend guard, and Eggy GitOps + `eggy/*` scaffolding (`actions` vs `app` SaaS mode).
- `src/prompts.ts` — Interactive `node:readline/promises` prompter and static non-interactive prompter.
- `src/man.ts`, `man/eggy.1` — `eggy man` command and troff manual page.
- `src/commands/{create,commit,push,task,hotfix,release,daemon}.ts` — End-to-end deterministic CLI command orchestrators.
- `src/cli.ts`, `src/index.ts` — Executable CLI entrypoint and programmatic exports.
- `test/*.test.ts` — Unit and mock GitHub + real local Git repository end-to-end tests (`node:test`).

## Required Verification Commands

```sh
pnpm verify
```

## Non-Negotiable Security & Engineering Rules

1. **Zero npm runtime dependencies & 100% Non-AI CLI runtime.** Keep `src/*.ts` strictly on Node 24 built-in modules (never require an LLM/AI key to run `eggy`).
2. **Protect tokens & subprocesses.**
   - Never accept GitHub tokens via CLI flags (`ps`-visible) or invoke shells (`shell: true` is forbidden; use `execFileSync` with fixed argument arrays).
   - Never log or write tokens into `.git/config`, stdout, stderr, or error messages.
   - Enforce HTTPS on `GITHUB_API_URL` (HTTP allowed only on `localhost`, `127.0.0.1`, `[::1]` for local tests), set `redirect: "error"`, and apply `AbortSignal.timeout(...)` on every `fetch`.
3. **GitHub Actions & Production Readiness (`eggy/PRODUCTION_READINESS.md`).** Obey [eggy/PRODUCTION_READINESS.md](./eggy/PRODUCTION_READINESS.md), pin all third-party `uses:` in `.github/workflows/*.yml` to full 40-char commit SHAs with `# vX.Y.Z` comments, CodeQL, Dependency Review, and `persist-credentials: false`, and pass `pnpm check:production`.
4. **Follow strict Eggy GitFlow discipline (`eggy/GITFLOW_STRICT.md`).** Follow [eggy/GITFLOW_STRICT.md](./eggy/GITFLOW_STRICT.md) and `CONTRIBUTING.md` (`<type>: <summary>` or `release: v<version>`): never commit directly on protected branches (`main`, `dev`, `release/*`, `hotfix/*`), never create branches manually via `git checkout -b` / `git switch -c` (always use `eggy task` so the 1:1 GitHub Issue and linked remote branch are created immediately), keep **only standing `main` and `dev` branches locally** once tasks/releases merge, and never tag, push, merge into protected branches, release, or publish (`eggy push`, `git push`, `eggy release`, `eggy production`, `npm publish`) unless explicitly requested by the user. **`release/*` (`release/v*`) and `hotfix/v*` strictly accept ONLY non-breaking `fix/*` (`fix: <summary>`) task branches** (`eggy task fix "<summary>" --release` or `eggy task fix "<summary>" --hotfix`); whenever the user prompts **any non-`fix` task** (`feat`, `docs`, `refactor`, `perf`, `chore`, `test`, `ci`, `build`, `style`, `security`, `revert`, or any breaking `!` change) — **even while checked out on `release/*`, `hotfix/v*`, `main`, `dev`, or an active `fix/*` staging/hotfix branch** — immediately run `eggy task <type> "<summary>"` (onto `dev`) to create the 1:1 GitHub Issue and automatically create-or-checkout `<type>/<slug>` from `origin/dev`. **Default Release Freeze:** newer `dev` commits are strictly excluded from active `release/v*` / `hotfix/v*` by default; `eggy release` blocks while any `release/v*` or `hotfix/v*` is active or `dev` is behind `main`; `eggy production` promotes only the frozen release/hotfix (active `hotfix/v*` takes strict priority) and syncs `main -> dev`; `--resume` advances a frozen Draft `release/v*` without pulling `dev`; `--sync-dev` (forbidden on `hotfix/v*`) and `--cherry-pick <fix-sha>` are `[NOT RECOMMENDED]` non-breaking `fix`-only escape hatches.
5. **Mandatory per-prompt remote-first base sync, conflict resolution, fast uncommitted re-check, & local auto-commit (`1 prompt completed = 1 new commit` via `eggy commit`).** Every single time you finish executing **any** user prompt that modifies, adds, or deletes any file (`git status --porcelain` non-empty; pure read-only Q&A with 0 changed files skips committing) on an active work branch (`<type>/<slug>` or `<type>/<scope>/<slug>`) and passes **100%** of unit tests, security checks, typechecks, and verifiers: (a) always sync/pull from its base branch first — prioritizing remote `origin/<baseBranch>` (e.g. `origin/dev`, falling back to local `<baseBranch>` only when offline); (b) if any conflict markers (`<<<<<<< / ======= / >>>>>>>`) occur, immediately resolve all conflicts semantically preserving both upstream `origin/<baseBranch>` changes and the branch's intent (never blindly dropping changes with `--ours`/`--theirs`); (c) re-run **non-committing** checks scoped strictly to **only the uncommitted / newly affected files** (incremental lint, security, typecheck, and targeted unit tests — do **not** run `eggy commit --check` here because it stages and commits once checks pass) so checking stays fast while guaranteeing **100% pass**; and (d) **before ending your reply**, auto-commit locally on the task branch by running `eggy commit --check` **exactly once** with the final message (or `npx --yes @eggysh/cli commit --check` if `eggy` is not globally in `PATH`; following the task's scope when applicable or omitting scope when unscoped/unrelated, without pushing — **1 completed prompt = 1 new local commit**, all squashing cleanly when merged into `dev`).
6. **Zero-Garbage-Branch & Worktree Hygiene.** After any explicit `eggy push`, `eggy production`, or `eggy sync --clean`, ensure all merged/squash-merged local branches, remote merged/orphan garbage branches (with 0 open PRs, 0 open linked Issues, and 0 commits ahead), and abandoned linked `git worktree` directories (verified empty of work to preserve, removed via `git worktree remove`, then `git worktree prune`) are cleaned up so an idle local workspace stays on `dev` with **only `main` and `dev`** locally (except unrelated local branches that still contain unmerged commits).
