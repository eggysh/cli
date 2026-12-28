# Eggy CLI Technical Code Invariants (`.coderabbit/CODE_INVARIANTS.md`)

Copyright (c) 2026 Eggy. Author: [Muhammad Rendra](https://github.com/mnrendra).

1. **Zero Runtime Dependencies & Non-AI Deterministic CLI (Node 24 Built-Ins Only):** `@eggysh/cli` declares zero npm runtime `"dependencies"`. Never require external runtime packages, never use `shell: true`, never accept secrets via `ps`-visible CLI flags, and enforce `redirect: "error"` + `AbortSignal.timeout(...)` on outbound `fetch` calls.
2. **Fail-Closed Simplicity Over Multi-Step Rollbacks (`Authority(HEAD) <= Authority(merge-base)`):** When mutating external APIs or stores that lack multi-key transactions, fail closed during preflight validation (5–15 lines) or use a single atomic primitive (`EVAL` Lua / single `PATCH`). Never demand sidecar journals, custom IPC socket locks, or multi-step `DELETE`-then-`POST` rollback state machines.
3. **100% Cloud-Signed Release Tags (`api.eggy.sh`):** Release tags (`vX.Y.Z`, `vX.Y`, `vX`) are signed in the cloud via Ed25519 `SSHSIG` over Git Smart-HTTP (`POST /api/tag-sign`). Never ask users for local GPG/SSH keys.
4. **Unprotected Private Repository Warn-and-Allow Policy:** GitHub Free private repositories return HTTP `403` on Branch/Tag Rulesets and may block org Draft PRs. Preserve warn-and-allow compatibility alongside the 5 compensating software guards (`delete_branch_on_merge: false`, software CI/review merge checks, `.githooks/*`, plan-scoped Draft PR fallback, and strict `main`-only `/api/tag-sign`).
5. **Single Source of Truth (`@eggysh/core`):** Shared blueprints and enums in `src/blueprints/*` and `src/enums/*` are synchronized deterministically from `@eggysh/core`.
