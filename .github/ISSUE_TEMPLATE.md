---
name: Issue
about: Create a task, bug fix, chore, or release issue
title: "feat: "
labels: ""
assignees: ""
---

<!--
MANDATORY ISSUE RULES:
1. Title format (REQUIRED):
   - Regular issue: `<type>: <short-summary>` using Conventional Commits
     (`feat`, `fix`, `security`, `perf`, `refactor`, `docs`, `build`, `ci`, `chore`, `test`, `style`, `revert`)
     Examples: `chore: update md files`, `feat: add repo ruleset preset`, `fix: handle 422 error`
   - Release issue: `release: v<major>.<minor>.<patch>` (must be strictly higher than existing latest release)
     Examples: `release: v0.1.0`, `release: v1.0.0`
2. Creating a regular issue automatically creates a dedicated branch checked out from `dev` (`release/v*` and `hotfix/v*` strictly accept non-breaking `fix: <short-summary>` / `fix/*` tasks only via `eggy task fix "<summary>" --release` or `--hotfix`; all non-`fix` tasks branch exclusively from `dev`).
3. Security vulnerabilities: DO NOT open a public issue — report privately via SECURITY.md.
   Never paste GitHub personal access tokens or installation tokens.
-->

## Summary

<!-- Describe what needs to be done or released and why. -->

## Acceptance Criteria

- [ ]

## Mandatory Eggy Task Checklist (Strict Definition of Done)

- [ ] **1. Zero-Untested-Code Automated Tests Added/Updated:** Maintain 100% unit test coverage across all `src/**/*.ts` modules (zero untested code), plus integration tests, E2E tests, and UI component tests for every UI component.
- [ ] **2. `README.md` Synchronized:** Update `README.md` whenever this task relates to documented behavior or affects repository users/readers.
- [ ] **3. All Test Suites Executed (100% Pass):** Run unit, integration, component, and E2E tests (`pnpm test`) with 100% pass.
- [ ] **4. Code Lint Check Executed (`eslint --max-warnings=0`):** Run ESLint (`pnpm lint`) with zero errors and zero warnings.
- [ ] **5. Zero-Risk Security Check Executed:** Run `pnpm check:security` (`node scripts/verify-security.mjs && node scripts/verify-production-readiness.mjs`) with zero security risks.
