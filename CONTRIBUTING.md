# Contributing Guidelines

Thank you for your interest in contributing to **eggy-cli**! By participating in this project, you agree to abide by our [Code of Conduct](./CODE_OF_CONDUCT.md). Report security vulnerabilities privately via [SECURITY.md](./SECURITY.md).

## Prerequisites

- **Node.js 24+**
- **pnpm**
- **Git**

This CLI intentionally uses **zero npm runtime dependencies**.

## GitOps Workflow (Mandatory)

This repository follows Eggy's automated GitFlow branch and release workflow enforced by [`eggysh/gitops`](https://github.com/eggysh/gitops):

1. **Open an Issue** ([.github/ISSUE_TEMPLATE.md](./.github/ISSUE_TEMPLATE.md)):
   - Work issue: `<type>: <summary>` (e.g., `chore: update md files`, `feat: add repo settings preset`) — automatically creates `<type>/<slug>` from `dev`.
   - Release issue: `release: v<major>.<minor>.<patch>` (strictly greater than the latest existing release).
2. **Verify Locally**:
   ```sh
   pnpm install
   pnpm verify
   # (runs `pnpm typecheck`, `pnpm build`, and `pnpm test`)
   ```
3. **Open a Pull Request** ([.github/PULL_REQUEST_TEMPLATE.md](./.github/PULL_REQUEST_TEMPLATE.md)):
   - **1 PR = 1 Issue** with identical title (`issues:` and `commits:` are populated automatically by `eggy-gitops`, and merging closes the linked Issue).
   - **Any branch → `dev`**: Squash & Merge.
   - **`dev` → `main`**: Open a Release PR titled `release: v<version>` with a concise release note summary (and `BREAKING CHANGE:` in both PR & merge commit descriptions if incrementing the major version), then comment `/release` so the release bot merges it as a Verified merge commit and publishes signed tags, GitHub Release, and GitHub Package.

## Maintainer

[@mnrendra](https://github.com/mnrendra)
