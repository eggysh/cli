# Eggy World-Class Production Hub (`eggy/`) — `@eggysh/cli`

This `eggy/` directory centralizes **100% of the AI instructions, architecture specifications, zero-cost 3rd-party stack blueprints, and production readiness rules** for `@eggysh/cli` (`eggy`), keeping the repository root clean and keeping the CLI binary itself **100% deterministic, zero-runtime-dependency, and non-AI**.

---

## Dual-Mode Developer Experience

1. **100% Non-AI Deterministic CLI Runtime (`src/*.ts`):**
   - `@eggysh/cli` has **zero npm runtime dependencies**, **zero AI/LLM runtime dependencies** (Node 24 built-ins only), and **no web deployment domain** (published strictly as an npm / GitHub Packages CLI package).
   - Users working without AI execute `eggy create`, `eggy task`, `eggy commit`, `eggy push`, `eggy hotfix`, `eggy release`, `eggy production`, and `eggy daemon` directly in any terminal.
2. **Centralized `eggy/` AI Hub for AI-Assisted Contributors & Scaffolded Projects:**
   - Every repository initialized by `eggy create` receives a tailored `eggy/` directory (`eggy/README.md`, `eggy/GITFLOW_STRICT.md`, `eggy/AI_AUTOPILOT.md`, `eggy/PRODUCTION_READINESS.md`, `eggy/THIRD_PARTY_STACK.md`, `eggy/FEATURES_SETUP.md`, `eggy/DESIGN_SYSTEM.md`, `eggy/NEXTJS_BEST_PRACTICES.md`, `eggy/BACKEND_ARCHITECTURE.md`, `eggy/scaffolding/*`) so AI users only need to type feature prompts.

---

## Contents of `eggy/`

| File | Purpose |
| --- | --- |
| `eggy/GITFLOW_STRICT.md` | Strict Eggy GitFlow, 5 Strict Mandatory Task Rules (100% unit test coverage / zero untested code, integration/E2E/component tests, `README.md` sync, ESLint `--max-warnings=0`, zero-risk security checks), post-task base-sync/auto-commit, & zero out-of-band deployment/publish discipline |
| `eggy/AI_AUTOPILOT.md` | Prompt-Only Feature Autopilot, zero-untested-code QA gate, & semantic conflict resolution protocol for AI coding agents |
| `eggy/PRODUCTION_READINESS.md` | Non-negotiable supply-chain security, `scripts/verify-security.mjs` + `scripts/verify-production-readiness.mjs`, ESLint `--max-warnings=0`, 40-char SHA workflows, CodeQL, subprocess & transport allowlist rules |
| `eggy/SECRET_ENV_POLICY.md` | **Universal Private Secret & Env Policy** — always store secrets as `sensitive` / encrypted Secrets / runtime-only across Vercel & all 3rd parties |
| `eggy/THIRD_PARTY_STACK.md` | Zero-upfront (`$0` Free-Tier First) 3rd-party ecosystem catalog scaffolded by `eggy create` |
| `eggy/FEATURES_SETUP.md` | Quick reference for GitHub OAuth / `gh auth` & zero-cost CI/QA services (`eggy`, `coderabbit`, `codecov`) |
| `eggy/scaffolding/integrations-blueprint.ts` | Reference zero-dependency Node 24 TypeScript integrations emitted into scaffolded projects |
| `eggy/scaffolding/playwright.config.ts` | Reference Playwright E2E configuration emitted into scaffolded projects |

- [`LEGAL_COMPLIANCE.md`](./LEGAL_COMPLIANCE.md) — **International Legal, IP, Privacy & Regulatory Compliance Policy** (mandatory Pre-Execution AI Confirmation Gate — STOP and confirm with the user first whenever a prompt could violate any legal rule).
- [`COPYRIGHT_AND_AUTHOR.md`](./COPYRIGHT_AND_AUTHOR.md) — **Internal Eggy Copyright (`Eggy`), Author (`Muhammad Rendra`), & Zero-Exposed-Email Policy** (mandatory for every AI agent creating or editing Eggy repository files).
- [`EGGYSH_LATEST_VERSION_POLICY.md`](./EGGYSH_LATEST_VERSION_POLICY.md) — **Mandatory Immediate Latest-Version Policy for All `https://github.com/eggysh` Sources** (`eggysh/*` & `@eggysh/*` latest-version bump + Dependabot `cooldown.exclude`).
