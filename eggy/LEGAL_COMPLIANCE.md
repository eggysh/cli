# Eggy International Legal, IP, Privacy & Regulatory Compliance Policy (Mandatory Pre-Execution AI Gate)

> **INTERNAL EGGY GOVERNANCE SPECIFICATION (NON-NEGOTIABLE):** **International Law is Tier 1 and the FIRST PRIORITY** across every Eggy repository (`@eggysh/core`, `@eggysh/cli`, `@eggysh/platform`, `@eggysh/docs`, `@eggysh/gitops`, and any future public or private Eggy repository). Eggy is built for **international developers and organizations worldwide** (EU/EEA, United Kingdom, Switzerland, United States, Canada, Singapore, Japan, Australia, South Korea, India, Brazil, LATAM, APAC, and globally).

## Tier-1 Governing Hierarchy: International Law & Global Standards First

1. **Tier 1 (Primary & Controlling Standard — Worldwide International Law):** Every legal, architectural, product, privacy, IP, billing, and UX decision across Eggy MUST comply first and foremost with the strictest binding international legal regimes:
   - **International IP & Open-Source Treaties:** Berne Convention, TRIPS Agreement, WIPO Copyright Treaty (WCT), SPDX International Standards, U.S. DMCA (17 U.S.C. § 512), and EU Copyright Directive.
   - **Global Data Protection & Cross-Border Transfer Regimes:** EU/EEA GDPR (Reg. (EU) 2016/679) + 2021 European Commission Standard Contractual Clauses (EU SCCs) + ePrivacy Directive 2002/58/EC (*Planet49* C-673/17), UK GDPR + UK IDTA, Swiss revFADP, U.S. CCPA/CPRA & Multi-State Privacy Laws (Virginia VCDPA, Colorado CPA, Connecticut CTDPA, Texas TDPSA + universal `Sec-GPC: 1` opt-out) + COPPA (`16+` minimum age), Canada PIPEDA / Quebec Law 25 / CASL, Singapore PDPA, Japan APPI, Australia Privacy Act (APPs), South Korea PIPA, India DPDP Act, and Brazil LGPD.
   - **Global Consumer Protection, E-Commerce, Platform Safety & Accessibility:** EU Digital Services Act (DSA Reg. (EU) 2022/2065), EU Consumer Rights Directive 2011/83/EU Art. 16(m) & UK CCRs Reg. 37 (14-day digital withdrawal right & express immediate-performance waiver), EU Unfair Contract Terms Directive 93/13/EEC / German BGB §§ 307–309 & § 312k (*Kündigungsbutton*) / UK Consumer Rights Act 2015, U.S. FTC Act § 5 / ROSCA Click-to-Cancel / California ARL / TCPA, Australian Consumer Law (ACL), European Accessibility Act (EAA / WCAG 2.1 AA), and RFC 9116 `/.well-known/security.txt` / EU CRA vulnerability coordination.
   - **Global Tax, Export Controls, Sanctions, Anti-Bribery & International Arbitration:** Global VAT/GST/JCT/Sales Tax via Polar.sh Merchant of Record or Stripe automatic tax; U.S. BIS EAR (15 C.F.R. commercial encryption), U.S. OFAC SDN, EU Consolidated Sanctions, UK OFSI, UN Security Council Sanctions, U.S. FCPA & UK Bribery Act 2010; and **1958 New York Convention English-language international commercial arbitration under SIAC / UNCITRAL Rules** (CISG excluded, preserving mandatory local statutory consumer rights worldwide).
2. **Tier 2 (Secondary Publisher-Domicile Supplemental Layer):** Statutory obligations tied solely to the publisher's domicile (e.g., Indonesia UU PDP 72h notices, PPN PMSE, and a collapsed-by-default statutory Bahasa Indonesia annex for UU No. 24/2009 Art. 31) are fulfilled strictly as a secondary background safeguard that **never weakens Tier-1 International Law standards or clutters global English UX**.

---

## 0. Mandatory Pre-Execution AI Confirmation Gate (STOP & ASK FIRST)

Before modifying any file, database schema, dependency, external integration, UI surface, Terms of Service, Privacy Policy, billing flow, cookie banner, or scaffolding template in response to **any** user prompt, every AI coding agent **MUST** check whether the requested change could violate, weaken, contradict, or create legal exposure under any of the **12 Binding International Legal Pillars** below.

**If ANY part of a user prompt directly or indirectly risks violating these rules, the AI agent MUST:**

1. **STOP BEFORE EXECUTING** — do **not** edit files, alter schemas, install non-compliant dependencies, or run mutating commands yet.
2. **Present a concise pre-execution legal warning to the user** stating:
   - The exact Pillar number in `LEGAL_COMPLIANCE.md` and applicable international law/regulation at risk;
   - The concrete legal, regulatory, IP, or litigation consequence for Eggy and its international users; and
   - A legally compliant alternative approach that satisfies the user's goal safely.
3. **Wait for the user's explicit confirmation** before executing any change that touches that legal boundary.

---

## 1. The 12 Binding International Legal & Compliance Pillars

### Pillar 1 — Public OSS (`MIT`) vs. Private Control-Plane (`PROPRIETARY`) License Split
- Public repositories (`@eggysh/core`, `@eggysh/cli`, `@eggysh/docs`, `eggysh/gitops`) remain licensed under `MIT`.
- Private SaaS control-plane repository (`@eggysh/platform`, including `apps/*`, `desktop/`, `scripts/`, and platform-native `packages/*`) remains strictly **`PROPRIETARY` (All Rights Reserved)** — except the SSoT files synchronized from `@eggysh/core` into `platform/packages/core/src/*` (which retain `@license MIT`) and untouched upstream `packages/ui/src/components/**`.
- **Gate Trigger:** Stop and confirm if asked to change `@eggysh/platform` to an open-source license, publish private `platform` packages publicly, or copy proprietary control-plane code into a public repository without explicit extraction approval.

### Pillar 2 — 100% Customer IP Ownership & Scaffolding License Fidelity (`stampEggyGeneratedFileHeader`)
- Customers retain 100% ownership of all applications and repositories scaffolded with Eggy.
- Never stamp raw Eggy copyright ownership claims onto customer application source code, never append Eggy copyright lines inside customer `LICENSE` files, and never coerce customer projects configured as `none`/`UNLICENSED`/`Proprietary` or non-MIT (`Apache-2.0`, `GPL-3.0`, `MPL-2.0`, `BSD-3-Clause`, `ISC`, `Unlicense`) to `MIT`.
- Always separate Eggy blueprint engine attribution (`Scaffolded with Eggy (https://eggy.sh) — Blueprint engine Copyright (c) <year> Eggy (https://eggy.sh) (MIT License)`) from the customer's chosen project license (`UNLICENSED` when `none`).
- **Gate Trigger:** Stop and confirm if asked to claim Eggy ownership over customer-generated code, hardcode `"license": "MIT"` on customer manifests, or inject text into customer `LICENSE` files.

### Pillar 3 — Zero Plagiarism, Copyleft Hygiene, & `THIRD_PARTY_NOTICES.md`
- Never copy unattributed third-party source code or introduce GPL/AGPL/SSPL/BSL/CC-BY-NC runtime dependencies into Eggy packages or SaaS services.
- Keep `core`, `cli`, and `gitops` at zero npm runtime dependencies.
- Preserve upstream notices for `shadcn/ui`, Lucide/Feather inline icon strokes, weak-copyleft build/image dependencies (`MPL-2.0`, `EPL-2.0`, `LGPL-3.0`), and Tauri v2 (`MIT OR Apache-2.0` + Linux `webkit2gtk` dynamic linking) inside `THIRD_PARTY_NOTICES.md`.
- **Gate Trigger:** Stop and confirm if asked to add a copyleft/non-commercial dependency, vendor third-party code without notice, or strip upstream copyright headers.

### Pillar 4 — Third-Party Trademarks & OAuth Brand Guidelines
- Third-party names, logos, and SVG marks belong exclusively to their owners and are explicitly excluded from Eggy's MIT license grants. Never imply official sponsorship, endorsement, or partnership without written authorization.
- Obey Google Identity Branding Guidelines (official 4-color `"G"` mark on neutral/outline buttons) and Apple Human Interface Guidelines for OAuth sign-in controls.
- **Gate Trigger:** Stop and confirm if asked to recolor Google's official `"G"` mark onto primary-colored buttons, claim third-party endorsement, or add third-party logos without trademark non-affiliation notice.

### Pillar 5 — Author Identity Privacy, Zero Exposed Emails, & Reachable Public Security Channels
- Obey `COPYRIGHT_AND_AUTHOR.md`: attribute `Copyright (c) 2026 Eggy` and `Author: Muhammad Rendra (https://github.com/mnrendra)`. Never write the author's full middle-name variant or personal/active `@eggy.sh` email addresses outside gitignored secret `.env*` files.
- Public vulnerability disclosure links MUST point to reachable public channels (`https://github.com/eggysh/core/security/advisories/new`, `https://support.eggy.sh/?tab=ticket&category=security`, and RFC 9116 `/.well-known/security.txt`) — never to private 404 GitHub repository URLs (`eggysh/platform/security/advisories/new`).
- **Gate Trigger:** Stop and confirm if asked to hardcode real operational/personal emails in source/docs or link public pages to private repository URLs.

### Pillar 6 — Enforceable Clickwrap Assent, Singapore Governing Law + SIAC Arbitration, & Bilingual (`EN` + `ID`) Statutory Annex (`UU No. 24/2009 Art. 31`)
- Signup forms (including first-time OAuth signup) MUST preserve affirmative unchecked-by-default clickwrap assent (`#auth-accept-legal`) + durable encrypted consent audit storage (`internal:legal_consent`), never reverting to unenforceable footer-only browsewrap.
- `Eggy Terms of Service` (`/terms` §18) and `Eggy Privacy Policy` (`/privacy`) are governed by the **laws of the Republic of Singapore** (excluding conflict-of-laws rules and the UN CISG), with binding individual English-language international arbitration seated in **Singapore** under **SIAC Rules** (1958 New York Convention), class-action waiver, mandatory local statutory consumer forum & liability carve-outs worldwide (EU Unfair Terms Directive / German BGB §§ 307–309, UK Consumer Rights Act 2015, Australian Consumer Law, Indonesia UU PK), DMCA 17 U.S.C. § 512 takedown/repeat-infringer procedures, EU DSA Art. 16 notice-and-action, **and** the complete official Bahasa Indonesia statutory translation annex (`UU No. 24 Tahun 2009 Pasal 31`).
- **Gate Trigger:** Stop and confirm if asked to remove signup clickwrap, remove the Governing Law or Singapore Arbitral Seat, remove the Bahasa Indonesia statutory translation, remove mandatory EU/UK/local consumer carve-outs, or remove DMCA/DSA clauses.

### Pillar 7 — 1:1 Truthfulness Between `/privacy`, `schema.prisma`, OAuth Scopes, & Subprocessors
- Under FTC Act § 5, GDPR Art. 13, CCPA § 1798.100, and Indonesia UU PDP Art. 21, every personal data field persisted in PostgreSQL, every OAuth scope requested, and every third-party subprocessor wired in code (email, SMS, WhatsApp, Telegram, analytics, error monitoring, billing, storage, AI) MUST be disclosed accurately in `/privacy` (EN & ID) in the same commit.
- **Gate Trigger:** Stop and confirm if asked to add new PII fields, new tracking/analytics tools, broader OAuth scopes, or new external data processors without updating `/privacy`.

### Pillar 8 — EU *Planet49* Cookie Defaults & Global Privacy Control (`Sec-GPC: 1`)
- Non-essential cookie toggles (`preferences`, `analytics`) in `CookieConsentDialog` (both `platform` and scaffolded user blueprints) MUST default to `false` (unchecked) per CJEU Case C-673/17 (*Planet49*).
- `SiteLegalFooter` MUST retain a persistent `Cookie` preferences withdrawal control (`CookiePreferencesActionLink`), and analytics capture (`PostHog`) MUST respect opt-out consent (`a0`) and `Sec-GPC: 1` / `DNT: 1` signals.
- **Gate Trigger:** Stop and confirm if asked to pre-enable non-essential cookies, remove the `Cookie` preferences withdrawal control, or bypass `Sec-GPC: 1` / analytics consent checks.

### Pillar 9 — Telecom, Messaging & Email Law Compliance (US TCPA / CTIA / Meta / Telegram / RFC 8058)
- Use official messaging APIs exclusively (Meta WhatsApp Cloud API, Telegram Bot/Gateway API, Twilio, Telnyx, Vonage, AWS SNS, Zenziva) — never unofficial scrapers or automation clients.
- Preserve anti-SMS-pumping rate limits, TCPA/CTIA opt-in and `STOP`/`HELP` disclosures on phone verification forms, Turnstile anti-abuse protection on public subscription endpoints, and RFC 8058 `List-Unsubscribe` headers on recurring/alert emails.
- **Gate Trigger:** Stop and confirm if asked to use an unofficial WhatsApp/Telegram client, weaken OTP rate limits, remove TCPA opt-in notices, or send bulk emails without `List-Unsubscribe`.

### Pillar 10 — Right to Erasure, Upstream Billing Cancellation on Delete, Self-Service DSAR Export, & Retention TTLs
- Account deletion (`handleDeleteAccount` / `deleteUserAccount`) MUST cancel active upstream Stripe/Polar subscriptions before deleting local records and purge/anonymize orphaned PII (`SupportTicket`, `EmailEventLog`, `TeamInvite`, `StatusIncident`).
- Preserve self-service JSON personal data export (`GET /auth/account/export`), automated retention pruning (`/cron/privacy-retention`), and jurisdiction-accurate statutory SLA disclosures (`3 x 24h` Indonesia UU PDP, `15d` Brazil LGPD, `30d` EU/UK GDPR, `45d` California CCPA/CPRA).
- **Gate Trigger:** Stop and confirm if asked to bypass upstream subscription cancellation on account delete, store PII logs indefinitely without TTL pruning, or remove self-service DSAR export.

### Pillar 11 — Global SaaS Tax (MoR-First / Automatic Tax), FTC Click-to-Cancel / German § 312k BGB, & EU 14-Day Digital Withdrawal Waiver
- Default direct checkout to Merchant of Record (`Polar.sh`) when configured; on direct Stripe Checkout always keep `automatic_tax[enabled]=true`, `billing_address_collection=required`, and `tax_id_collection[enabled]=true`.
- Disclose upfront annual billing totals (`$36/year`), require affirmative auto-renewal and EU/UK 14-day immediate-performance digital withdrawal waiver before checkout, provision paid entitlements reliably for non-GitHub (`Email`/`Google`) users via deterministic synthetic owner IDs, and preserve 1-click in-app `Cancel Subscription` (`POST /billing/cancel`).
- **Gate Trigger:** Stop and confirm if asked to disable tax collection on international direct Stripe checkout, hide annual upfront totals, remove the EU withdrawal waiver, or remove 1-click online subscription cancellation.

### Pillar 12 — Cryptographic Supply-Chain & Vault Custody Guards (`/api/tag-sign` & `ENCRYPTION_MASTER_KEY`)
- Restrict `/api/tag-sign` strictly to `release.yml` on `refs/heads/main` with `main`-ancestry verification and monotonic SemVer checks.
- Encrypt sensitive MFA challenge metadata (`mfa_challenges.metadata_json`) and customer integration secrets with record-bound AAD, and preserve `EGGY_REQUIRE_DEDICATED_ENCRYPTION_KEY=1` separation from `AUTH_SECRET`.
- **Gate Trigger:** Stop and confirm if asked to relax `/api/tag-sign` branch/workflow/ancestry restrictions or store customer/MFA credentials in plaintext.

---

## 2. Automated Enforcement

Every Eggy repository enforces the existence and AI-entrypoint wiring of `eggy/LEGAL_COMPLIANCE.md` (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.github/copilot-instructions.md`) inside `scripts/verify-production-readiness.mjs`.
