# Strict Eggy GitFlow & Deployment Discipline (Non-Negotiable, Zero-Exception)

This specification defines the **immutable, zero-exception Eggy GitFlow, Branch Governance, Post-Task Local Auto-Commit, Release, and Deployment rule** for **@eggysh/cli**. Every AI coding agent and contributor **MUST** obey every rule below without exception.

---

## 1. Mandatory Per-Prompt Local Auto-Commit (`1 Prompt Completed = 1 New Commit` via `eggy commit`) vs. Zero Unauthorized Push/Deploy

1. **Mandatory Per-Prompt Remote-First Base-Sync, Conflict Resolution, Fast Re-Check, & Local Auto-Commit (`1 Prompt Completed = 1 New Commit Whenever Files Changed`):**
   - **Strict Per-Prompt Rule:** Every single time an AI coding agent finishes executing **any** user prompt that modifies, adds, or deletes any file (`git status --porcelain` non-empty; pure read-only Q&A with 0 changed files skips committing) on a governed work branch (`<type>/<slug>` or `<type>/<scope>/<slug>`, branched from `dev`, `hotfix/v*`, or `release/v*`) and **100% of unit tests, security checks, lint, typechecks, and governance verifiers have passed**:
     1. **Always Sync from Base Branch First (Remote-First Priority):** Fetch and sync/pull from the remote base branch first (`origin/<baseBranch>`, e.g. `origin/dev`), falling back to local `<baseBranch>` only when offline.
     2. **Immediate Semantic Conflict Resolution:** If syncing from `<baseBranch>` encounters any conflict markers (`<<<<<<< / ======= / >>>>>>>`), immediately resolve every conflict semantically (preserving **both** upstream `<baseBranch>` changes and the task branch's intent — never blindly drop changes with `--ours`/`--theirs`).
     3. **Fast Incremental Re-Check of Uncommitted Changes (100% Pass Required):** After base-branch sync (and after any conflict resolution), re-run **non-committing** checks scoped strictly to **only the uncommitted / newly affected changes** (targeted unit tests, security checks, typecheck, and governance verifiers) so verification stays fast while guaranteeing **100% pass** across all checks. Do **not** run `eggy commit --check` here: it stages and commits the changes once its checks pass.
     4. **Automatic Local Task-Branch Commit (`eggy commit`):** Before ending your reply to the user, immediately auto-commit locally on the active task branch by running `eggy commit --check --title "<type>[(<scope>)]: <summary>" --desc "<concise change description>"` **exactly once** with the final message, which re-runs the checks before committing (or `npx --yes @eggysh/cli commit --check ...` if `eggy` is not globally in `PATH`). Follow the task's scope (`<type>(<scope>): <summary>`) when the task was created with a scope and the modified code pertains to that scope; omit the scope (`<type>: <summary>`) when the task has no scope or when the committed changes are unrelated to the task's scope. Producing **1 clean local commit per completed prompt** squashes into a single verified commit upon PR merge into `dev`.
2. **Never Push, Tag, Merge Into Protected Branches, Release, or Publish Without Explicit User Instruction:**
   - Local auto-commit applies **only** to `eggy commit` on active task branches (`<type>/<slug>`).
   - Unless the user **explicitly** requests that exact action in the current prompt, you **MUST NEVER** execute `git push`, `git tag`, `git merge` into protected branches, `eggy push`, `eggy release`, `eggy production`, `npm publish`, `pnpm publish`, or any out-of-band release/deployment command.

---

## 2. Protected Branch, Hook, & Signature Integrity

1. **Never Commit Directly on Protected Branches:**
   - Direct local commits and local merges on `main`, `dev`, `release/*`, and `hotfix/*` are strictly forbidden.
2. **Never Bypass Git Hooks or Branch Protections:**
   - `--no-verify`, `--force`, `--force-with-lease` on shared/protected refs, disabling `.githooks/*`, or weakening `.github/eggy.json` / GitHub Rulesets to bypass checks are strictly forbidden.
3. **Zero-Garbage-Branch & Worktree Hygiene (Local & Remote):**
   - **Idle Local Clone Invariant:** After explicit `eggy push` (squash-merge into `dev`), `eggy production` (release into `main`), or `eggy sync --clean`, an idle local clone **MUST** retain **only `main` and `dev`** (checked out on `dev` aligned with `origin/dev`), with **zero** leftover merged topic branches, **zero** local ephemeral branches (`release/*`, `hotfix/*`, `chore/dependabot`), and **zero** abandoned linked `git worktree` directories (`git worktree prune`).
   - **Remote Branch Hygiene Invariant:** On `origin`, only standing branches (`main`, `dev`, `chore/dependabot`) plus branches backed by an active **open** Pull Request or **open** linked Issue may remain; merged PR branches, closed-orphan 0-ahead branches, and already-released `release/v*` / `hotfix/v*` branches **MUST** be pruned automatically via `eggy push`, `eggy production`, or `eggy sync --clean`.
