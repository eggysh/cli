# GitHub & Production Readiness Specification (Non-Negotiable)

This document defines the **immutable, zero-exception GitHub Supply-Chain, Repository Governance, Security, and Production Readiness specification** for **@eggysh/cli**. Every AI coding agent and human contributor **MUST** obey every rule in this specification and pass `pnpm check:security` (`node scripts/verify-security.mjs && node scripts/verify-production-readiness.mjs`), `pnpm lint` (`eslint --max-warnings=0`), and **100% automated test coverage** (`pnpm test`, zero untested `src/**/*.ts` modules).

---

## 1. GitHub Repository & Actions Best Practices

1. **40-Char Commit SHA Pinning (`uses: owner/repo@<40-hex-sha> # vX.Y.Z`):**
   - Every external GitHub Action in `.github/workflows/*.yml` **MUST** be pinned to an immutable 40-character hexadecimal commit SHA (never mutable `@v4`, `@latest`, or `@main` refs).
2. **Least-Privilege `GITHUB_TOKEN`, Timeouts, & Zero Persisted Credentials:**
   - Declare minimal explicit `permissions:` (`contents: read` by default), explicit `timeout-minutes:` on every job, `concurrency:` groups, and `persist-credentials: false` on every `actions/checkout` step.
3. **Zero Workflow Script Injection:**
   - Never interpolate untrusted GitHub event expressions (`github.event.issue.title`, `github.event.issue.body`, `github.event.pull_request.title`, `github.event.pull_request.body`, `github.event.comment.body`, `github.head_ref`) directly inside `run:` shell scripts. Pass values exclusively through `env:` variables or verified Node 24 actions.
4. **Automated SAST (`CodeQL`), Dependency Review, & Dependabot:**
   - Keep `.github/workflows/codeql.yml` (CodeQL static analysis), PR `dependency-review` in `.github/workflows/ci.yml`, and weekly `.github/dependabot.yml` updates active.
5. **Repository Governance, Zero-Untested-Code QA, ESLint, & Zero-Risk Security Discipline:**
   - Protect critical paths (`/eggy/`, `/.github/`, `/.githooks/`, `/scripts/verify-security.mjs`, `/scripts/verify-production-readiness.mjs`, `/eslint.config.mjs`) via `.github/CODEOWNERS`, maintain private vulnerability reporting instructions in `SECURITY.md`, enforce signed commits + branch/tag rulesets across `dev` and `main`, enforce **100% unit test coverage** across all `src/**/*.ts` modules (zero untested code) + integration tests + E2E tests + ESLint (`--max-warnings=0`) + zero-risk security checks (`pnpm check:security`), and run `.githooks/pre-commit` locally (`git config core.hooksPath .githooks`).

---

## 2. Production CLI Security & Reliability Invariants (`@eggysh/cli`)

1. **Zero Runtime Dependencies, Remote Transport Allowlist, & Subprocess Safety:**
   - Keep `src/*.ts` strictly on Node 24 built-ins, never accept tokens via CLI flags (`ps`-visible), never write tokens into `.git/config`, enforce an explicit Git remote transport allowlist (`https://`, `ssh://`, SCP SSH, `file://`, and loopback-only `http://`, rejecting `ext::`, `<helper>::`, `git://`, `ftp://`, and embedded URL credentials), and execute `git`/`gh` subprocesses exclusively via `execFileSync` with fixed argument arrays (`shell: false`).
2. **Hardened Outbound HTTP, Secret Hygiene, & Partial-Failure Recovery:**
   - Enforce HTTPS on `GITHUB_API_URL` (HTTP allowed only for loopback in local tests), set `redirect: "error"`, apply `AbortSignal.timeout(...)` on every `fetch`, emit actionable partial-progress recovery guidance if a post-creation GitHub step fails, and never commit `.env*` secrets or `package-lock.json` / `yarn.lock`.
3. **Cloud-Signed Tags & Attested CLI Package Releases (No Web Deployment Domain):**
   - Verify tarball integrity via `pnpm pack --dry-run`, keep `dist/cli.js` strictly aligned with `src/`, and publish exclusively through governed SemVer releases (`.github/workflows/release.yml` requests cloud-signed annotated tags via `api.eggy.sh` `@eggyshbot` Ed25519 `SSHSIG`, packs via `pnpm pack --out "%s-%v.tgz"`, attests the tarball via `actions/attest` on public repos or when `vars.ENABLE_ATTESTATIONS == 'true'`, publishes to GitHub Packages `https://npm.pkg.github.com` via `--registry` and `npmjs.com` `https://registry.npmjs.org` via `publish-npmjs` tokenless OIDC Trusted Publishing configured once via `eggy npm trust` with automatic `npm stage publish` fallback if `--staged-only` is active, and uploads the attested tarball to GitHub Releases).
4. **Unprotected Private Repository Compatibility (`eggy/GITFLOW_STRICT.md` Section 3):**
   - Unprotected repositories (including GitHub Free Private repositories without GitHub Pro/Team/Enterprise Rulesets) are allowed to push, release, and deploy with a mandatory persistent upgrade/protection warning on every push & deploy, protected by Eggy's 5 compensating software guards (`delete_branch_on_merge: false` rollback, software CI/review/base-drift gates, `.githooks/pre-push` blocking `main`/`dev`/`release/*`/`hotfix/*`/`v*`, plan-scoped Draft PR fallback, and private-repo guards on `actions/attest` & public-Rekor `cosign`). Future auditors MUST NOT re-introduce hard blocks for missing GitHub Rulesets or weaken the 5 compensating guards.
