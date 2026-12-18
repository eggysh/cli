@eggy/AI_AUTOPILOT.md
@eggy/PRODUCTION_READINESS.md
@eggy/THIRD_PARTY_STACK.md

# AGENTS.md

Instructions for AI coding agents working in **eggy-cli** (a zero-runtime-dependency, 100% deterministic non-AI Node 24 TypeScript ESM CLI providing the `eggy` command for creating, hardening, protecting, and scaffolding world-class production GitHub repositories).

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
- `src/commands/{create,push,task,hotfix,release,daemon}.ts` — End-to-end deterministic CLI command orchestrators.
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
4. **Follow GitOps discipline.** Follow `CONTRIBUTING.md` (`<type>: <summary>` or `release: v<version>`); do not commit, tag, or push unless explicitly requested by the user.
5. **Base-branch (`origin/dev`) up-to-date invariant & AI automated conflict resolution.** Before pushing, the active work branch MUST be 100% up to date with `origin/dev` (`HEAD..origin/dev == 0`). `eggy push` intentionally fails closed (exit code `1`, zero CLI auto-resolution) on Git conflicts. Whenever asked to run `eggy push`, sync `dev`, or fix conflicts — or whenever `eggy push` / `git merge origin/dev` stops on conflicts — the AI coding agent MUST automatically resolve all `<<<<<<< / ======= / >>>>>>>` markers by semantically preserving both upstream `origin/dev` changes and the branch's intent (never blindly dropping changes with `--ours`/`--theirs`), run `pnpm verify`, conclude the merge (`git add <files> && git commit --no-edit`), and re-run `eggy push` if pushing was requested (escalating to the user only on genuine business-logic contradictions).
