# Eggy First-Party Latest-Version & Auto-Update Policy (`https://github.com/eggysh`) (Non-Negotiable)

> **ECOSYSTEM & END-USER AUTO-UPDATE SPECIFICATION:** This policy governs all official Eggy repositories published under `https://github.com/eggysh` (`@eggysh/gitops`, `@eggysh/core`, `@eggysh/cli`, `@eggysh/platform`, `@eggysh/docs`) **and** the scaffolding, Dependabot, CLI, and GitOps automation shipped to all Eggy users and end-user repositories.

**Copyright (c) 2026 Eggy.** **Author: [Muhammad Rendra](https://github.com/mnrendra).**

---

## Purpose

Every first-party source originating from **`https://github.com/eggysh`** — including **npm / GitHub Packages (`@eggysh/*` in `package.json`)**, **GitHub Actions (`eggysh/*`)**, **CLI invocations (`npx @eggysh/cli@latest`)**, **workflow templates**, and **documentation** — **MUST immediately bump to the latest official stable SemVer release (`vX.Y.Z`)** so both Eggy repositories and all end-user repositories auto-update without delay. Third-party dependencies keep their supply-chain cooldown windows, whereas official Eggy stable releases bypass third-party delays automatically.

---

## 1. `package.json` Dependencies (`@eggysh/*` npm & GitHub Packages)

1. **Always Track Latest Official Stable SemVer:** Whenever any repository (`package.json` across `dependencies`, `devDependencies`, `peerDependencies`, or `optionalDependencies`) depends on `@eggysh/*` (`@eggysh/core`, `@eggysh/cli`, or any future `@eggysh/*` package), it MUST target the latest official stable SemVer range (`^<latest-stable>`, e.g. `^0.3.0`) and immediately bump upon new stable releases (`pnpm up "@eggysh/*" --latest`). Stale ranges (`0.0.x`, `0.1.x`, `0.2.x`) and pre-release tags (`-alpha`, `-beta`, `-rc`) are forbidden in production manifests.
2. **Zero-Dependency & Monorepo SSoT Note:** `@eggysh/core`, `@eggysh/cli`, and `@eggysh/gitops` intentionally declare zero runtime `"dependencies"` (Node 24 built-ins only), and `@eggysh/platform` synchronizes `packages/core/src/*` via `core/scripts/sync-consumers.mjs` for standalone `turbopack.root` isolation. Whenever any Eggy or user `package.json` does declare an `"@eggysh/*"` dependency, automated verification and Dependabot fast-tracking enforce latest-stable parity immediately.

---

## 2. GitHub Actions (`eggysh/*`) — Latest 40-Char Immutable Commit SHA

1. **Pin Format (`eggysh/gitops@<latest-40-hex-sha> # vX.Y.Z`):**
   - For `uses: eggysh/gitops@...`, "latest version" strictly means the **immutable 40-character hexadecimal commit SHA** of the latest stable `vX.Y.Z` tag of `https://github.com/eggysh/gitops`, paired with its trailing `# vX.Y.Z` comment (for example: `eggysh/gitops@587828086e617cb3d7e6e7f704deca8ca405d4ab # v0.3.0`).
   - Mutable tag or branch refs (`@latest`, `@main`, `@v0`, `@v0.3.0`) remain strictly forbidden under Eggy's GitHub Actions supply-chain policy (`eggy/PRODUCTION_READINESS.md`).
   - Once a newer stable `vX.Y.Z` tag exists on `https://github.com/eggysh/gitops`, older 40-char tag SHAs are immediately stale and must be upgraded across every workflow, scaffolding constant (`PUBLISHED_ACTION_REFS.eggyshGitops`, `GITOPS_REF`), template, and guide.
2. **Single Self-Repository Exception (`@eggysh/gitops` Own Workflows):**
   - `.github/workflows/{issue,pr,release}.yml` inside `@eggysh/gitops` itself intentionally use `uses: ./` to run and test the checked-out commit without circular self-dependency.
   - All consumer-facing files in `@eggysh/gitops` (`templates/workflows/{issue,pr,release}.yml` and `README.md`) MUST still pin the latest released `eggysh/gitops@<40-char-sha> # vX.Y.Z`.

---

## 3. CLI & AI Autopilot Invocations (`npx @eggysh/cli@latest`)

All public CLI guides (`@eggysh/docs`), Eggy Studio / Support copy-paste commands, repository `README.md` files, and AI Autopilot instructions (`AGENTS.md`, `eggy/GITFLOW_STRICT.md`, `eggy/AI_AUTOPILOT.md`, `.github/copilot-instructions.md`) MUST invoke **`npx @eggysh/cli@latest`** (or **`npx --yes @eggysh/cli@latest`**) rather than bare `npx @eggysh/cli` or stale ranges like `@eggysh/cli@^0.1.0`, so `npx` always resolves the official latest stable release instead of reusing a stale `~/.npm/_npx` cache.

---

## 4. Dependabot Zero-Cooldown & Dedicated Isolated `groups.eggysh` (`.github/dependabot.yml`)

Across **all 5 official Eggy repositories AND all end-user repositories scaffolded by Eggy**, `.github/dependabot.yml` MUST:
1. Bypass the 7-day (or configured) third-party supply-chain cooldown via `cooldown.exclude: ["eggysh/*"]` (for `github-actions`) and `cooldown.exclude: ["@eggysh/*"]` (for `npm`).
2. Isolate official Eggy updates into a dedicated `eggysh` group (covering all stable update types, including `0.x` minor and major releases) and exclude `"eggysh/*"` / `"@eggysh/*"` from the generic `"*"` third-party group via `exclude-patterns` so Eggy updates are never blocked behind third-party dependency PRs:

```yaml
  - package-ecosystem: github-actions
    cooldown:
      default-days: 7
      exclude:
        - "eggysh/*"
    groups:
      eggysh:
        patterns:
          - "eggysh/*"
      codeql-action:
        patterns:
          - "github/codeql-action*"
      github-actions:
        patterns:
          - "*"
        exclude-patterns:
          - "eggysh/*"
        update-types:
          - "minor"
          - "patch"
  - package-ecosystem: npm
    cooldown:
      default-days: 7
      exclude:
        - "@eggysh/*"
    groups:
      eggysh:
        patterns:
          - "@eggysh/*"
      npm-minor-and-patch:
        patterns:
          - "*"
        exclude-patterns:
          - "@eggysh/*"
        update-types:
          - "minor"
          - "patch"
```

---

## 5. Eggy GitOps First-Party Auto-Update Fast-Track (`isOfficialEggyFirstPartyDependabotUpdate`)

Both **`eggysh/gitops`** (GitHub Marketplace Action) and **Eggy App (`api.eggy.sh`)** automatically fast-track trusted Dependabot PRs whose updated packages belong **100% exclusively** to official stable `eggysh/*` or `@eggysh/*` releases (never mixed with third-party packages, never pre-releases like `-rc`/`-beta`, never breaking `!` commits):
- **Never Parked in Draft:** Official first-party Eggy PRs (including `0.x` minor releases such as `0.2.0 -> 0.3.0`) stay **Ready for review** immediately in both `branch-pool` and `draft-pool` modes.
- **Zero Pool Soak & Zero Schedule Wait:** Pure official-Eggy commits in `chore/dependabot` bypass `poolSoakHours` (0h soak) and weekly Wednesday schedule holds (`isEggyFirstPartyOnly`), promoting and auto-merging into `dev` immediately once CI checks pass.
- **100% Supply-Chain Security Preserved:** Fast-tracked Eggy updates still require same-repo trusted `Bot` identity, safe dependency/workflow file paths only, mandatory 40-char commit SHA pinning on workflow `uses:`, zero `package.json` `preinstall`/`install`/`postinstall` script modifications, absence of kill-switch labels, and 100% passing required CI checks.

---

## 6. Topological Rollout & Automated Verification Gates

1. **Topological Rollout Order:** Ship in dependency order: **`platform` (`api.eggy.sh`) -> `gitops` -> `core` -> `cli` -> `docs`**.
2. **Automated Enforcement:**
   - **`core/scripts/sync-consumers.mjs`** validates `PUBLISHED_ACTION_REFS.eggyshGitops` against the latest stable `vX.Y.Z` tag SHA in sibling `../gitops`, checks all 17 workflow/template/README/docs pins across all 5 repos, checks any `@eggysh/*` entries in workspace `package.json` manifests, and keeps `eggy/EGGYSH_LATEST_VERSION_POLICY.md` byte-identical across all 5 repos.
   - **`scripts/verify-production-readiness.mjs`** (in all 5 official Eggy repos AND scaffolded end-user repos) enforces `.github/dependabot.yml` `eggysh/*` + `@eggysh/*` cooldown exclusions and `eggysh` groups, rejects mutable/wildcard, pre-release, and legacy `0.0.x`–`0.2.x` `@eggysh/*` ranges in `package.json` (while `core/scripts/sync-consumers.mjs` enforces exact latest-stable tag parity across sibling repos), and verifies internal `eggysh/gitops@...` pin parity on every `pnpm verify` and `eggy commit --check`.
