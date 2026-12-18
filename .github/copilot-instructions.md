# GitHub Copilot Instructions — eggy-cli

This repository implements **Eggy CLI** (`@eggysh/cli`), a zero-runtime-dependency, 100% deterministic non-AI **Node 24** TypeScript ESM CLI (`eggy`) for creating, hardening, protecting, and scaffolding world-class production GitHub repositories.

See [AGENTS.md](../AGENTS.md), [eggy/AI_AUTOPILOT.md](../eggy/AI_AUTOPILOT.md), [eggy/PRODUCTION_READINESS.md](../eggy/PRODUCTION_READINESS.md), [eggy/THIRD_PARTY_STACK.md](../eggy/THIRD_PARTY_STACK.md), and [CONTRIBUTING.md](../CONTRIBUTING.md) for complete rules.

## Key Review & Coding Rules

- Keep zero npm runtime dependencies (Node 24 built-ins only) and keep CLI execution 100% usable without AI.
- Emit all downstream AI specifications and scaffolding blueprints inside `eggy/*` (`eggy/README.md`, `eggy/AI_AUTOPILOT.md`, `eggy/PRODUCTION_READINESS.md`, `eggy/THIRD_PARTY_STACK.md`, `eggy/FEATURES_SETUP.md`, `eggy/scaffolding/*`).
- Never accept tokens via CLI flags (`--token`), never write tokens to `.git/config`, and never pass user input through a shell (`execFileSync` with fixed argument arrays only).
- Enforce HTTPS on `GITHUB_API_URL` (HTTP allowed only for loopback in local tests), `redirect: "error"`, and `AbortSignal.timeout(...)` on every `fetch`.
- Ensure Repository Rulesets created by `eggy create` enforce `required_signatures`, `allowed_merge_methods: ["merge"]` on `main`, and `allowed_merge_methods: ["squash"]` + linear history on `dev`/`hotfix`.
- Pin all GitHub Actions in `.github/workflows/*.yml` to full 40-char commit SHAs with `persist-credentials: false`.
- Ensure every work branch is 100% up to date with `origin/dev` before pushing (`eggy push` fails closed on conflicts); when conflicts occur, resolve them semantically preserving both `origin/dev` and branch intent, pass `pnpm verify`, and conclude the merge (`git add <files> && git commit --no-edit`).
- Run `pnpm verify` (`pnpm typecheck && pnpm build && pnpm test`) and add tests in `test/` for every behavioral change.
