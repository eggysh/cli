# Eggy First-Party Latest-Version Policy (`https://github.com/eggysh`) (Non-Negotiable)

> **INTERNAL EGGY ECOSYSTEM SPECIFICATION:** This document applies strictly to all official Eggy repositories published under `https://github.com/eggysh` (`@eggysh/gitops`, `@eggysh/core`, `@eggysh/cli`, `@eggysh/platform`, `@eggysh/docs`, and any future public or private Eggy repository). It is **not** scaffolded into external end-user repositories.

**Copyright (c) 2026 Eggy.** **Author: [Muhammad Rendra](https://github.com/mnrendra).**

---

## Purpose

Every first-party dependency, GitHub Action, scaffolding constant, workflow template, and documentation command originating from **`https://github.com/eggysh`** (`eggysh/*` GitHub Actions and `@eggysh/*` npm packages) **MUST immediately track the latest stable SemVer release (`vX.Y.Z`)**. Third-party dependencies keep their supply-chain cooldown windows, whereas first-party Eggy sources must never lag behind on older versions.

---

## 1. Mandatory Immediate Bump for All `https://github.com/eggysh` Sources

1. **Zero Stale First-Party Version Pins:** Whenever any official `https://github.com/eggysh/*` source (`eggysh/gitops`, `@eggysh/core`, `@eggysh/cli`, `@eggysh/docs`, `@eggysh/platform`) publishes a new stable SemVer release (`vX.Y.Z`), all downstream consumer references across every Eggy repository MUST be bumped immediately:
   - `.github/workflows/{issue,pr,release}.yml` across `@eggysh/core`, `@eggysh/cli`, `@eggysh/platform`, and `@eggysh/docs`
   - Scaffolding constants in `@eggysh/core` (`src/scaffolding/action-pins-and-config.ts`: `PUBLISHED_ACTION_REFS.eggyshGitops` & `eggyAppPlaceholder`), synchronized to `@eggysh/platform` (`packages/core/src/scaffolding/action-pins-and-config.ts`), and `@eggysh/cli` (`src/templates.ts`: `GITOPS_REF`)
   - Workflow templates and README examples in `@eggysh/gitops` (`templates/workflows/{issue,pr,release}.yml` and `README.md`)
   - Public guides and CLI command examples in `@eggysh/docs` (`content/guides/gitops.md`, `content/cli/*.md`) and repository `README.md` files
2. **No Partial Rollouts:** Leaving even one sibling repository (such as `@eggysh/platform`) on an older `eggysh/gitops` SHA while other sibling repositories are already on the latest release is strictly prohibited.

---

## 2. Immutable 40-Char Commit SHA Pinning Paired with Latest Release Tag

1. **GitHub Actions Pin Format (`eggysh/gitops@<latest-40-hex-sha> # vX.Y.Z`):**
   - For `uses: eggysh/gitops@...`, "latest version" strictly means the **immutable 40-character hexadecimal commit SHA** of the latest stable `vX.Y.Z` tag of `https://github.com/eggysh/gitops`, paired with its trailing `# vX.Y.Z` version comment (for example: `eggysh/gitops@587828086e617cb3d7e6e7f704deca8ca405d4ab # v0.3.0`).
   - Mutable tag or branch references (`@latest`, `@main`, `@v0`, `@v0.3.0`) remain strictly forbidden under Eggy's GitHub Actions supply-chain security policy (`eggy/PRODUCTION_READINESS.md`).
   - Once a newer stable `vX.Y.Z` tag exists on `https://github.com/eggysh/gitops`, older 40-char tag SHAs are immediately considered stale and must be upgraded across all consumers.
2. **Single Intentional Self-Repository Exception (`@eggysh/gitops` Own Workflows):**
   - `.github/workflows/{issue,pr,release}.yml` inside `@eggysh/gitops` itself intentionally use `uses: ./` so `@eggysh/gitops` executes and tests its own checked-out commit without circular self-dependency.
   - All consumer-facing files inside `@eggysh/gitops` (`templates/workflows/{issue,pr,release}.yml` and `README.md`) MUST still pin the latest released `eggysh/gitops@<40-char-sha> # vX.Y.Z`.

---

## 3. Zero Dependabot Cooldown for `eggysh/*` & `@eggysh/*` (`cooldown.exclude`)

While third-party GitHub Actions and npm packages remain protected by a 7-day (or configured) Dependabot supply-chain cooldown, **first-party `https://github.com/eggysh` sources MUST always bypass cooldown** in `.github/dependabot.yml` across both official Eggy repositories and Eggy-scaffolded user repositories:

```yaml
  - package-ecosystem: github-actions
    cooldown:
      default-days: 7
      exclude:
        - "eggysh/*"
  - package-ecosystem: npm
    cooldown:
      default-days: 7
      exclude:
        - "@eggysh/*"
```

This guarantees Dependabot opens immediate version-bump PRs the moment a new `eggysh/*` Action or `@eggysh/*` npm release is published.

---

## 4. Latest-Version CLI & Documentation Invocations

Public CLI documentation and quickstarts (`@eggysh/docs` and repository `README.md` files) MUST invoke **`npx @eggysh/cli@latest`** (and document the current stable baseline, e.g. `v0.3.0+`) rather than pinning stale historical SemVer ranges such as `@eggysh/cli@^0.1.0`.

---

## 5. Topological Release Propagation & Automated Enforcement

1. **Topological Rollout Order:** Ship across the 5 repositories in dependency order: **`platform` (`api.eggy.sh`) -> `gitops` -> `core` -> `cli` -> `docs`**.
2. **Immediate Post-Tag Bump Checklist:** Immediately after publishing a new `eggysh/gitops` tag `vX.Y.Z` (commit SHA `<40-hex-sha>`):
   1. Update `PUBLISHED_ACTION_REFS.eggyshGitops` (and `eggyAppPlaceholder` comment) in `core/src/scaffolding/action-pins-and-config.ts`.
   2. Update `GITOPS_REF` in `cli/src/templates.ts`.
   3. Update `.github/workflows/{issue,pr,release}.yml` in `core`, `cli`, `platform`, and `docs`.
   4. Update `templates/workflows/{issue,pr,release}.yml` and `README.md` in `gitops`, plus `content/guides/gitops.md` in `docs`.
   5. Run `node /Users/mnrendra/Projects/@eggysh/core/scripts/sync-consumers.mjs` followed by `node /Users/mnrendra/Projects/@eggysh/core/scripts/sync-consumers.mjs --check`.
3. **Automated Verification Gates:**
   - **`core/scripts/sync-consumers.mjs`** resolves the latest stable `vX.Y.Z` tag SHA from sibling `../gitops`, enforces 100% parity across all 5 sibling repositories' workflows, templates, scaffolding constants, and docs, and keeps `eggy/EGGYSH_LATEST_VERSION_POLICY.md` byte-identical across all 5 repositories.
   - **`scripts/verify-production-readiness.mjs`** in every Eggy repository enforces the presence and AI-entrypoint wiring of `eggy/EGGYSH_LATEST_VERSION_POLICY.md`, verifies `.github/dependabot.yml` cooldown exclusions (`"eggysh/*"` and `"@eggysh/*"`), and verifies standalone internal `eggysh/gitops@...` parity during every `pnpm verify` and `eggy commit --check`.
