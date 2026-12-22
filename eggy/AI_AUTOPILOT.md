# AI Prompt-to-Production Autopilot Playbook (`eggy/AI_AUTOPILOT.md`)

> **Core Mission:** Keep `@eggysh/cli` 100% deterministic, zero-runtime-dependency (Node 24 built-ins only), and fully operable without AI — while ensuring every `eggy create` template equips downstream users with world-class `eggy/*` AI instructions and `$0` Free-Tier 3rd-party blueprints.

---

## Mandatory Engineering & GitOps Protocol

1. **Zero Runtime Dependencies & Subprocess Safety:**
   - Never add `"dependencies"` to `package.json`. Keep `src/*.ts` strictly on Node 24 built-ins (`node:crypto`, `node:child_process`, `node:fs`, `node:http`, `node:https`, `node:path`, `node:readline`, `node:url`, `node:util`).
   - Invoke `git` and `gh` exclusively via `execFileSync` with fixed argument arrays (`shell: false`), enforce HTTPS on `GITHUB_API_URL` (except loopback for local tests), and set `redirect: "error"` + `AbortSignal.timeout(...)` on every `fetch`.
2. **Keep `eggy/` Blueprint Parity Across `@eggysh/core`, `@eggysh/cli`, and `@eggysh/platform`:**
   - Whenever updating `src/eggy-blueprint.ts`, `src/features-preset.ts`, `src/shadcn-preset.ts`, `src/backend-preset.ts`, or `src/templates.ts`, ensure all generated `.md` specifications and code blueprints live inside `eggy/*` with thin `@eggy/...` root pointers.
3. **Run Mandatory Verification Before Declaring Done:**
   ```sh
   node scripts/verify-production-readiness.mjs
   pnpm verify
   ```
4. **Mandatory Per-Prompt Base-Branch Sync, Semantic Conflict Resolution, Fast Uncommitted Re-Check, & Local Auto-Commit (`1 Prompt Completed = 1 New Commit` via `eggy commit`):**
   - Every single time you finish executing **any** user prompt that modifies, adds, or deletes any file (`git status --porcelain` non-empty; pure read-only Q&A skips committing) and passes 100% of unit tests, security checks, typechecks, and verifiers: (a) always sync from the task's base branch first (`origin/<baseBranch>`, e.g. `origin/dev`, falling back to local `<baseBranch>` only when offline); (b) if any conflict markers (`<<<<<<< / ======= / >>>>>>>`) appear, immediately resolve every conflict semantically preserving both `origin/<baseBranch>` and branch intent; (c) re-run fast **non-committing** checks scoped to uncommitted changes (incremental lint, security, typecheck, and targeted unit tests — do **not** run `eggy commit --check` here because it stages and commits once checks pass) until 100% pass; and (d) before ending your reply, auto-commit locally on the task branch by running `eggy commit --check` **exactly once** with the final message (or `npx --yes @eggysh/cli commit --check` if `eggy` is not globally installed — **1 completed prompt = 1 new local commit**, without pushing unless explicitly requested by the user).
5. **Zero-Garbage-Branch & Worktree Hygiene:** Whenever the user explicitly requests pushing/merging (`eggy push`), releasing (`eggy production`), or syncing (`eggy sync --clean`), ensure all merged/squash-merged local branches, remote merged/orphan branches (with 0 open PRs and 0 open linked Issues), and abandoned linked `git worktree` directories (`git worktree prune`) are cleaned up so an idle local workspace stays on `dev` with **only `main` and `dev`** locally.
