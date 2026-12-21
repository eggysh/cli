# World-Class Zero-Upfront ($0 Free-Tier First) 3rd-Party Stack Catalog — `@eggysh/cli`

While `@eggysh/cli` itself runs with **zero external runtime dependencies** and **no web deployment domain** (published strictly as an npm / GitHub Packages CLI binary), `eggy create` scaffolds the complete `$0` Free-Tier First production stack for downstream repositories:

| CLI Flag | Default (`fullstack`) | Zero-Cost Free-Tier Provider |
| --- | --- | --- |
| `--eggy` / `--actions` | `actions` (or `app` via `--eggy`) | **Eggy (`https://eggy.sh`)** — Signed Rulesets, OIDC broker, & GitFlow automation |
| `--auto-reviewer` | `coderabbit` (`free`) | **CodeRabbit Free Plan** — AI PR review on Ready PRs |
| `--tester` | `codecov` (`free`) | **Codecov Free Plan** — Tokenless OIDC test coverage reporting |
| `--auth` | Built-in `scrypt` + OAuth/Passkeys/TOTP | **Zero-cost Built-in Auth** — OAuth 2.0/OIDC PKCE + RFC 6238 TOTP + passkey registration/sign-in placeholder scaffold (wire WebAuthn assertion verification before production passkey use) |
| `--email-provider` | `resend` (`free`) | **Resend Free Tier** — 3,000 emails/mo + Svix inbound webhook |
| `--monitoring-provider` | `sentry` (`free`) | **Sentry Developer Free + W3C OTel** — 5,000 errors/mo (`sendDefaultPii: false`) |
| `--bot-protection` | `turnstile` | **Cloudflare Turnstile Free** — Unlimited anti-bot verification |
| `--uptime-provider` | `betterstack` | **Better Stack Uptime Free** — 10 monitors + hosted `status.<domain>` probing `/api/health` |
| `--analytics-provider` | `posthog` | **PostHog Free Tier** — 1,000,000 events/mo (`$ip: null` zero-PII) |
| `--cache-provider` | `upstash-redis` | **Upstash Serverless Redis Free** — 10,000 commands/day |
| `--queue-provider` | `inngest` | **Inngest Free Tier** — 50,000 runs/mo |
| `--billing-provider` | `polar` | **Polar.sh** — `$0/mo` Developer Merchant of Record (global VAT/GST) |
| `--storage-provider` | `cloudflare-r2` | **Cloudflare R2 Free** — 10 GB/mo + `$0` egress forever |
| `--e2e-provider` | `playwright` | **Playwright** — Open-source End-to-End browser & API testing |
