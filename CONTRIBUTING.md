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
   - Work issue: `<type>: <summary>` (e.g., `chore: update md files`, `feat: add repo settings preset`) — automatically creates `<type>/<slug>` from `dev` via `eggy task` (never create branches manually with `git checkout -b` / `git switch -c`).
   - Staging / hotfix bug-fix issue (`fix/*` ONLY): `release/v*` and `hotfix/v*` strictly accept non-breaking `fix/*` (`fix: <summary>`) tasks only (`eggy task fix "<summary>" --release` or `eggy task fix "<summary>" --hotfix`); all non-`fix` tasks branch exclusively from `dev`.
   - Release issue: `release: v<major>.<minor>.<patch>` (strictly greater than the latest existing release, cut onto `release/v<version>` via `eggy release`).
2. **Verify Locally (5 Strict Eggy Task Rules — Zero Untested Code, ESLint, & Zero-Risk Security)**:
   - Maintain **100% unit test coverage** across all `src/**/*.ts` modules (**zero untested code**), plus **integration tests** (`test/integration/`), **E2E tests** (`test/e2e/`), and **UI component tests** for every UI component in scaffolded blueprints.
   - Update `README.md` whenever changes relate to documented behavior or affect users/readers.
   - Run the complete security, ESLint (`--max-warnings=0`), TypeScript, build, and unit/integration/E2E verification gate:
   ```sh
   pnpm install
   pnpm verify
   # (runs check:security, lint, typecheck, build, and unit/integration/E2E tests)
   ```
3. **Open a Pull Request** ([.github/PULL_REQUEST_TEMPLATE.md](./.github/PULL_REQUEST_TEMPLATE.md)):
   - **1 Issue = 1 Branch = 1 PR** with identical title (individual commits inside a task branch may use distinct Conventional Commit messages via `eggy commit`; `issues:` and `commits:` are populated automatically by `eggysh/gitops`, and merging closes the linked Issue, deletes the branch, and leaves only standing `main` and `dev` branches locally).
   - **Work branch → `dev`**: Squash & Merge (`eggy push`).
   - **`fix/<slug>` → `release/v<version>` / `hotfix/v<version>`**: Squash & Merge non-breaking bug fixes only (`eggy push`).
   - **`dev` → `release/v<version>` → `main`**: Stage on `release/v<version>` via `eggy release`, verify CI & reviews, and promote via `eggy production` (or `/production`) so Eggy merges as a GitHub-Verified Merge Commit, mints cloud-signed annotated SemVer tags via `@eggyshbot` (zero local user GPG), publishes the GitHub Release, and publishes Sigstore Provenance packages to GitHub Packages & `npmjs.com`.

## Maintainer

[Muhammad Rendra](https://github.com/mnrendra)
