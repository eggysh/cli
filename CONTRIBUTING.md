# Contributing Guidelines

Thank you for your interest in contributing to **@eggysh/cli**! By participating in this project, you agree to abide by our [Code of Conduct](./CODE_OF_CONDUCT.md). Report security vulnerabilities privately via [SECURITY.md](./SECURITY.md).

## Prerequisites

- **Node.js 24+**
- **pnpm**
- **Git**

This CLI intentionally uses **zero npm runtime dependencies**.

## GitOps Workflow (Mandatory)

This repository follows Eggy's automated GitFlow branch and release workflow enforced by [`eggysh/gitops`](https://github.com/eggysh/gitops):

1. **Open an Issue** ([.github/ISSUE_TEMPLATE.md](./.github/ISSUE_TEMPLATE.md)):
   - Work issue: `<type>: <summary>` (e.g., `chore: update md files`, `feat: add repo settings preset`) — automatically creates `<type>/<slug>` from `dev` via `eggy task`.
   - Release issue: `release: v<major>.<minor>.<patch>` (strictly greater than the latest existing release, cut onto `release/v<version>` via `eggy release`).
2. **Verify Locally**:
   ```sh
   pnpm install
   pnpm verify
   # (runs production readiness, typecheck, build, and tests)
   ```
3. **Open a Pull Request** ([.github/PULL_REQUEST_TEMPLATE.md](./.github/PULL_REQUEST_TEMPLATE.md)):
   - **1 Issue = 1 Branch = 1 PR** with identical title (individual commits inside a task branch may use distinct Conventional Commit messages via `eggy commit`; `issues:` and `commits:` are populated automatically by `eggysh/gitops`, and merging closes the linked Issue and deletes the branch).
   - **Work branch → `dev`**: Squash & Merge (`eggy push`).
   - **`dev` → `release/v<version>` → `main`**: Stage on `release/v<version>` via `eggy release`, verify CI & reviews, and promote via `eggy production` (or `/production`) so Eggy merges as a GitHub-Verified Merge Commit, mints cloud-signed annotated SemVer tags via `@eggyshbot` (zero local user GPG), publishes the GitHub Release, and publishes Sigstore Provenance packages to GitHub Packages & `npmjs.com`.

## Maintainer

[@mnrendra](https://github.com/mnrendra)
