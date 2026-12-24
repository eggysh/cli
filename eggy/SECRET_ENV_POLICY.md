# Eggy Universal Private Secret & Sensitive Environment Policy (`SECRET_ENV_POLICY.md`)

> **NON-NEGOTIABLE ECOSYSTEM SPECIFICATION:** Every secret, API key, token, webhook secret, private key, password, or database connection string MUST **ALWAYS** be stored as **private / Sensitive / Secret** across **every** 3rd-party platform and local store, strictly following each provider's official security best practices so provider security scanners emit **zero** warnings.

## 1. Fail-Closed Default-Private Rule

1. **Allowlist-Only Plaintext (`PUBLIC_PLAIN_ENV_KEYS`):** Only explicitly verified non-secret configuration keys (URLs, feature flags, model names, public IDs) and safe client-prefixed variables (`NEXT_PUBLIC_*`, `VITE_*`, `EXPO_PUBLIC_*`, `PUBLIC_*` without secret suffixes) may be stored as plain environment variables.
2. **Everything Else Defaults to Private:** Any key matching secret patterns (including `POSTHOG_PROJECT_API_KEY`, `SLACK_BOT_TOKEN`, `*_WEBHOOK_SECRET`, `*_CLIENT_SECRET`, `*_API_KEY`, `DATABASE_URL`, `DIRECT_URL`) or any unrecognized server-side environment variable **MUST** default to private/secret (`type: "sensitive"` on Vercel, encrypted Secret on GitHub Actions, write-only runtime Secret on Coolify, `secret_text` on Cloudflare, `--visibility secret` on Expo EAS, `is_secret: true` on Netlify).
3. **Zero Secrets in Client Prefixes:** NEVER place secrets in `NEXT_PUBLIC_*`, `VITE_*`, `EXPO_PUBLIC_*`, `NUXT_PUBLIC_*`, or `PUBLIC_*` (enforced by `assertNoClientExposedSecret`, preventing client bundle leaks and Vercel `env-vars-exposed-web-app-fwk` alerts).

---

## 2. Multi-Provider Best-Practice Matrix

| 3rd-Party Provider | Secret Storage Mode | Mandatory Isolation & Security Best Practices |
| --- | --- | --- |
| **Vercel** | `type: "sensitive"` (NEVER `encrypted` or `plain` for secrets) | Split `["production"]` into its own env group (`[["production"], ["preview", "development"]]`); reconcile legacy combined entries before upsert; audit with `vercel security check env-vars-non-sensitive` & `eggy vercel harden-secrets --all`. |
| **Vercel Labs Deepsec (`.deepsec/`)** | Local gitignored `.deepsec/` + Vercel AI Gateway / private LLM keys | NEVER commit `.deepsec/` (contains vulnerability findings, scan logs, & AI Gateway links); run opt-in pre-release audits with budget caps (`pnpm security:deepsec` / `eggy vercel deepsec --max-cost-usd 10 --max-duration 30m`), NEVER in per-commit hooks or unbudgeted CI. |
| **GitHub Actions** | `gh secret set` over `stdin` (Libsodium encrypted Secrets) | NEVER use `gh variable set` or CLI flags for secrets; scope per environment (`--env production`); rewrite reserved `GITHUB_*` -> `GH_*`; pass secrets via `env:` rather than inline `${{ secrets.* }}` in shell `run:`. |
| **Coolify v4 (Self-Hosted)** | `is_shown_once: true`, `is_build_time: false`, `is_literal: true`, `is_preview: false` | Keep secrets write-only in the UI, inject at runtime only (never baked into Docker build layers), preserve `$` literals, and isolate production secrets from PR preview deployments. |
| **Cloudflare Workers / Pages** | `wrangler secret put` (`stdin`) / `type: "secret_text"` | NEVER store secrets in `wrangler.toml [vars]` or `plain_text`; keep local secrets in gitignored `0600` `.dev.vars`. |
| **Supabase (DB & Edge Functions)** | `supabase secrets set` / Management Secrets API | Separate public RLS-protected `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from server-only `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `DATABASE_URL`, and `DIRECT_URL`. |
| **Expo EAS (Mobile)** | `eas env:create --visibility secret` | Always isolate per environment (`production` separate from `preview`/`development`); pass values via stdin/env, never CLI argv. |
| **Docker / OCI Builds** | BuildKit `--secret` + `RUN --mount=type=secret` | NEVER pass secrets via `ARG`, `--build-arg`, or `ENV` in `Dockerfile` (prevents image history/layer leaks). |
| **Netlify / Fly.io / Render** | Provider Secret Vault (`is_secret: true` / `fly secrets set` / `sync: false`) | Restrict Netlify secrets to `["functions", "runtime"]` (exclude client `builds`) and isolate `production` context. |
| **Local Disk & CLI** | POSIX `0600` `.env*` & `~/.config/*` (gitignored) | NEVER pass secrets via CLI flags (`--value`, `--token`, `--secret`); enforce `.githooks/pre-commit` + `scripts/verify-security.mjs`. |

---

## 3. Single Source of Truth Enforcement (`@eggysh/core`)

- Canonical implementation: [`core/src/blueprints/secret-env-policy.ts`](./core/src/blueprints/secret-env-policy.ts) (synced to `@eggysh/cli` and `@eggysh/platform`).
- CLI commands enforcing this policy: `eggy vercel env set`, `eggy vercel harden-secrets`, `eggy vercel deepsec`, `eggy vercel`, `eggy slack`, and `eggy coolify`.
