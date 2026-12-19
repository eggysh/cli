# AI Prompt-to-Production Autopilot Playbook (`eggy/AI_AUTOPILOT.md`)

> **Core Mission:** Keep `@eggysh/cli` 100% deterministic, zero-runtime-dependency (Node 24 built-ins only), and fully operable without AI — while ensuring every `eggy create` template equips downstream users with world-class `eggy/*` AI instructions and `$0` Free-Tier 3rd-party blueprints.

---

## Mandatory Engineering & GitOps Protocol

1. **Zero Runtime Dependencies & Subprocess Safety:**
   - Never add `"dependencies"` to `package.json`. Keep `src/*.ts` strictly on Node 24 built-ins (`node:crypto`, `node:child_process`, `node:fs`, `node:http`, `node:https`, `node:path`, `node:readline`, `node:url`, `node:util`).
   - Invoke `git` and `gh` exclusively via `execFileSync` with fixed argument arrays (`shell: false`), enforce HTTPS on `GITHUB_API_URL` (except loopback for local tests), and set `redirect: "error"` + `AbortSignal.timeout(...)` on every `fetch`.
2. **Keep `eggy/` Blueprint Parity Across `eggy-cli` and `eggy-app`:**
   - Whenever updating `src/eggy-blueprint.ts`, `src/features-preset.ts`, `src/shadcn-preset.ts`, `src/backend-preset.ts`, or `src/templates.ts`, ensure all generated `.md` specifications and code blueprints live inside `eggy/*` with thin `@eggy/...` root pointers.
3. **Run Mandatory Verification Before Declaring Done:**
   ```sh
   node scripts/verify-production-readiness.mjs
   pnpm verify
   ```
4. **Mandatory Post-Task Base-Branch Sync, Semantic Conflict Resolution, Fast Uncommitted Re-Check, & Local Auto-Commit (`eggy commit`):**
   - Every time a task on an active work branch (`<type>/<slug>` or `<type>/<scope>/<slug>`) passes 100% of unit tests, security checks, typechecks, and verifiers: (a) always sync from `origin/dev` first (falling back to local `dev` only when offline); (b) if any conflict markers (`<<<<<<< / ======= / >>>>>>>`) appear, immediately resolve every conflict semantically preserving both `origin/dev` and branch intent; (c) re-run fast checks scoped to uncommitted changes (`eggy commit --check` & targeted unit tests) until 100% pass; and (d) auto-commit locally on the task branch via `eggy commit` (following task scope when applicable or omitting unrelated scope, without pushing unless explicitly requested by the user).
