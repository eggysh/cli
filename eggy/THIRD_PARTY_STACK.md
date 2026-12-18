# World-Class Zero-Upfront ($0 Free-Tier First) 3rd-Party Stack Catalog — `eggy-cli`

While `eggy-cli` itself runs with **zero external runtime dependencies**, `eggy create` scaffolds the complete `$0` Free-Tier First production stack for downstream repositories:

| CLI Flag | Default (`fullstack`) | Zero-Cost Free-Tier Provider |
| --- | --- | --- |
| `--eggy` / `--actions` | `actions` (or `app` via `--eggy`) | **Eggy (`https://eggy.sh`)** — Signed Rulesets, OIDC broker, & GitFlow automation |
| `--auto-reviewer` | `coderabbit` (`free`) | **CodeRabbit Free Plan** — AI PR review on Ready-for-Review PRs |
| `--auto-tester` | `codecov` (`free`) | **Codecov Free Plan** — OIDC tokenless coverage checks |
| `--auth` | Enabled (`github`, `google`, `manual`) | **Built-in Scrypt + GitHub OAuth + Google OIDC PKCE** (`$0`) |
| `--bot-protection` | `turnstile` | **Cloudflare Turnstile Free** — Unlimited zero-CAPTCHA assessments |
| `--email-provider` | `resend` (`free`) | **Resend Free Plan** — 3,000 emails/mo + `onboarding@resend.dev` + Svix inbound |
| `--monitoring-provider` | `sentry` (`free`) | **Sentry Developer Free + W3C OpenTelemetry** (`sendDefaultPii: false`, Axiom 500 GB/mo Free) |
| `--uptime-provider` | `betterstack` | **Better Stack Uptime Free** — 10 monitors + hosted `status.<domain>` probing `/api/health` |
| `--analytics-provider` | `posthog` | **PostHog Free Tier** — 1,000,000 events/mo + feature flags (`$ip: null`) |
| `--cache-provider` | `upstash-redis` | **Upstash Serverless Redis Free** — 10,000 commands/day |
| `--queue-provider` | `inngest` | **Inngest Free** (50k runs/mo) / **Upstash QStash Free** (500 msg/day) / **Trigger.dev Free** |
| `--billing-provider` | `polar` | **Polar.sh** (`$0/mo` Developer MoR with global VAT/GST) / **Stripe** (`$0/mo` fixed) |
| `--storage-provider` | `cloudflare-r2` | **Cloudflare R2 Free** — 10 GB/mo + `$0` egress forever (pure-crypto AWS SigV4) |
| `--e2e-provider` | `playwright` | **Playwright** — `$0` open-source browser & API E2E testing |
