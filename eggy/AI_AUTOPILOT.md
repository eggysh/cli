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
4. **Strict `release/*` & `hotfix/v*` `fix/*`-Only Routing & Mandatory `eggy task` Issue/Branch Provisioning:**
   - Never create branches manually with `git checkout -b` or `git switch -c` — always use `eggy task` so the 1:1 GitHub Issue and linked remote branch are created immediately, and keep **only standing `main` and `dev` branches locally** once tasks/releases merge.
   - `release/*` (`release/v*`) and `hotfix/v*` strictly accept **ONLY non-breaking `fix/*` (`fix: <summary>`)** task branches (`eggy task fix "<summary>" --release` or `eggy task fix "<summary>" --hotfix`). Whenever the user prompts **ANY non-`fix` task** (`feat`, `docs`, `refactor`, `perf`, `chore`, `test`, `ci`, `build`, `style`, `security`, `revert`, or breaking `!`) — even while checked out on `release/*`, `hotfix/v*`, `main`, `dev`, or a `fix/*` staging/hotfix branch — immediately run `eggy task <type> "<summary>"` (onto `dev`) to create the 1:1 GitHub Issue immediately and create-or-checkout `<type>/<slug>` from `origin/dev`.
   - **Strict Default Release Freeze:** Newer `dev` commits are strictly excluded from active `release/v*` / `hotfix/v*` by default; `eggy release` blocks while any `release/v*` or `hotfix/v*` is active or `dev` is behind `main`; `eggy production` promotes only the frozen release/hotfix (active `hotfix/v*` takes strict priority) and syncs `main -> dev`; `--resume` advances a frozen Draft `release/v*` without pulling `dev`; `--sync-dev` (forbidden on `hotfix/v*`) and `--cherry-pick <fix-sha>` are `[NOT RECOMMENDED]` non-breaking `fix`-only escape hatches.
5. **Mandatory Per-Prompt Base-Branch Sync, Semantic Conflict Resolution, Fast Uncommitted Re-Check, & Local Auto-Commit (`1 Prompt Completed = 1 New Commit` via `eggy commit`):**
   - Every single time you finish executing **any** user prompt that modifies, adds, or deletes any file (`git status --porcelain` non-empty; pure read-only Q&A skips committing) and passes 100% of unit tests, security checks, typechecks, and verifiers: (a) always sync from the task's base branch first (`origin/<baseBranch>`, e.g. `origin/dev`, falling back to local `<baseBranch>` only when offline); (b) if any conflict markers (`<<<<<<< / ======= / >>>>>>>`) appear, immediately resolve every conflict semantically preserving both `origin/<baseBranch>` and branch intent; (c) re-run fast **non-committing** checks scoped to uncommitted changes (incremental lint, security, typecheck, and targeted unit tests — do **not** run `eggy commit --check` here because it stages and commits once checks pass) until 100% pass; and (d) before ending your reply, auto-commit locally on the task branch by running `eggy commit --check` **exactly once** with the final message (or `npx --yes @eggysh/cli commit --check` if `eggy` is not globally installed — **1 completed prompt = 1 new local commit**, without pushing unless explicitly requested by the user).
5. **Zero-Garbage-Branch & Worktree Hygiene:** Whenever the user explicitly requests pushing/merging (`eggy push`), releasing (`eggy production`), or syncing (`eggy sync --clean`), ensure all merged/squash-merged local branches, remote merged/orphan branches (with 0 open PRs, 0 open linked Issues, and 0 commits ahead), and abandoned linked `git worktree` directories (verified empty of work to preserve, removed via `git worktree remove`, then `git worktree prune`) are cleaned up so an idle local workspace stays on `dev` with **only `main` and `dev`** locally (except unrelated local branches that still contain unmerged commits).
