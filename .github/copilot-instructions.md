# GitHub Copilot Instructions — @eggysh/cli

This repository implements **Eggy CLI** (`@eggysh/cli`), a zero-runtime-dependency, 100% deterministic non-AI **Node 24** TypeScript ESM CLI (`eggy`) for creating, hardening, protecting, and scaffolding world-class production GitHub repositories.

See [AGENTS.md](../AGENTS.md), [eggy/GITFLOW_STRICT.md](../eggy/GITFLOW_STRICT.md), [eggy/AI_AUTOPILOT.md](../eggy/AI_AUTOPILOT.md), [eggy/PRODUCTION_READINESS.md](../eggy/PRODUCTION_READINESS.md), [eggy/THIRD_PARTY_STACK.md](../eggy/THIRD_PARTY_STACK.md), and [CONTRIBUTING.md](../CONTRIBUTING.md) for complete rules.

## Key Review & Coding Rules

- Keep zero npm runtime dependencies (Node 24 built-ins only) and keep CLI execution 100% usable without AI.
- Emit all downstream AI specifications and scaffolding blueprints inside `eggy/*` (`eggy/README.md`, `eggy/GITFLOW_STRICT.md`, `eggy/AI_AUTOPILOT.md`, `eggy/PRODUCTION_READINESS.md`, `eggy/THIRD_PARTY_STACK.md`, `eggy/FEATURES_SETUP.md`, `eggy/scaffolding/*`).
- Never accept tokens via CLI flags (`--token`), never write tokens to `.git/config`, and never pass user input through a shell (`execFileSync` with fixed argument arrays only).
- Enforce HTTPS on `GITHUB_API_URL` (HTTP allowed only for loopback in local tests), `redirect: "error"`, and `AbortSignal.timeout(...)` on every `fetch`.
- Ensure Repository Rulesets created by `eggy create` enforce `required_signatures`, `allowed_merge_methods: ["merge"]` on `main`, and `allowed_merge_methods: ["squash"]` + linear history on `dev`/`hotfix`.
- Pin all GitHub Actions in `.github/workflows/*.yml` to full 40-char commit SHAs with `persist-credentials: false`.
- **Per-Prompt Base-Branch Sync, Fast Uncommitted Re-Check, & Local Auto-Commit (`1 Prompt Completed = 1 New Commit` via `eggy commit`):** Every single time you finish executing **any** user prompt that changes files (`git status --porcelain` non-empty) and passes 100% of unit tests, security checks, typechecks, and verifiers, always sync from `origin/dev` first (resolving any conflicts semantically preserving both `origin/dev` and branch intent), re-run fast checks scoped to uncommitted changes (`eggy commit --check`) until 100% pass, and auto-commit locally before ending your reply via `eggy commit --check` (or `npx --yes @eggysh/cli commit --check` if `eggy` is not globally installed; following task scope when relevant or omitting unrelated scope, without pushing unless explicitly requested).
- Run `pnpm verify` (`pnpm typecheck && pnpm build && pnpm test`) and add tests in `test/` for every behavioral change.
