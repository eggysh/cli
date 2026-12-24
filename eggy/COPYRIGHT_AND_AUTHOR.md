# Internal Eggy Copyright, Author Attribution & Zero-Exposed-Email Policy (Non-Negotiable)

> **INTERNAL EGGY ECOSYSTEM SPECIFICATION:** This document applies strictly to all official Eggy repositories (`@eggysh/core`, `@eggysh/cli`, `@eggysh/platform`, `@eggysh/docs`, `@eggysh/gitops`, and any future public or private Eggy repository). It is **not** scaffolded into external end-user repositories.

## Purpose

Every engineer, reviewer, auditor, or AI coding agent reading **any** file across **any** Eggy repository — **including private repositories such as `@eggysh/platform`** — must immediately know:

- **Copyright Holder:** **Eggy** (`https://eggy.sh`)
- **Author:** **[Muhammad Rendra](https://github.com/mnrendra)**
- **License Split:**
  - **Public Open-Source Repositories** (`@eggysh/core`, `@eggysh/cli`, `@eggysh/docs`, `eggysh/gitops`): **`MIT`** (`@license MIT`)
  - **Private Commercial SaaS Repository** (`@eggysh/platform`, including `apps/*`, `desktop/`, `scripts/`, and platform-native `packages/*`): **`PROPRIETARY`** (`@license PROPRIETARY`, All Rights Reserved), **except** shared SSoT files synchronized from `@eggysh/core` into `platform/packages/core/src/*` via `core/scripts/sync-consumers.mjs` (which preserve their upstream `@license MIT` headers for byte-for-byte SHA-256 parity) and untouched upstream `packages/ui/src/components/**`.

---

## 1. Mandatory Rule for Every AI Agent Creating or Editing Files in Eggy Repositories

Whenever an AI coding agent creates **any new file** — or edits an existing Eggy file that does not yet carry the required attribution — across any Eggy repository, it **MUST** include **Copyright Eggy** and **Author Muhammad Rendra (`https://github.com/mnrendra`)** using the exact canonical format for that file type below (using `MIT` in public OSS repos and synced `@eggysh/core` files, and `PROPRIETARY` in private `@eggysh/platform`-native files).

### Canonical Header Templates by File Type

1. **TypeScript, JavaScript, JSX/TSX, ESM, & Rust (`.ts`, `.tsx`, `.mjs`, `.js`, `.mts`, `.cts`, `.rs`):**
   ```ts
   /**
    * Copyright (c) 2026 Eggy
    * @author Muhammad Rendra <https://github.com/mnrendra>
    * @license MIT // or PROPRIETARY in private @eggysh/platform-native files
    */
   ```
   - **Shebang rule:** If line 1 begins with `#!` (e.g. `#!/usr/bin/env node`), keep the `#!` line untouched on line 1 byte 0 and insert the block comment immediately on line 2.
   - **Directive prologue rule:** Placing the block comment before `"use client"` or `"use server"` is valid and preserved by Next.js and `scripts/verify-nextjs-best-practices.mjs`.

2. **Stylesheets (`.css`, `.scss`):**
   ```css
   /*!
    * Copyright (c) 2026 Eggy
    * Author: Muhammad Rendra (https://github.com/mnrendra)
    * License: MIT
    */
   ```
   *(Use `License: PROPRIETARY` in private `@eggysh/platform`-native stylesheets.)*

3. **Prisma Schema (`schema.prisma`):**
   ```prisma
   /// Copyright (c) 2026 Eggy
   /// Author: Muhammad Rendra (https://github.com/mnrendra)
   /// License: PROPRIETARY
   ```

4. **YAML, TOML, Shell Scripts, & Git Hooks (`.yml`, `.yaml`, `.toml`, `.sh`, `.githooks/*`):**
   ```yaml
   # Copyright (c) 2026 Eggy
   # Author: Muhammad Rendra (https://github.com/mnrendra)
   ```
   - Keep any leading `#!/usr/bin/env sh` / `#!/bin/sh` / `# syntax=` / `#cloud-config` directive on line 1 byte 0.

5. **Package Manifests (`package.json`):**
   ```json
   "author": {
     "name": "Muhammad Rendra",
     "url": "https://github.com/mnrendra"
   }
   ```
   - Set `"license": "MIT"` in public OSS packages and `"license": "PROPRIETARY"` with `"private": true` across `@eggysh/platform`.

6. **Licenses (`LICENSE`), Next.js `app/layout.tsx`, & Repository `README.md`:**
   - `LICENSE`: `Copyright (c) 2026 Eggy` + `Author: Muhammad Rendra (https://github.com/mnrendra)` (MIT in public OSS repos; Proprietary All Rights Reserved in `@eggysh/platform`).
   - Next.js `app/layout.tsx` metadata: `authors: [{ name: "Muhammad Rendra", url: "https://github.com/mnrendra" }]`, `creator: "Muhammad Rendra"`, `publisher: SITE_NAME`
   - `README.md`: `Copyright (c) 2026 Eggy. Author: [Muhammad Rendra](https://github.com/mnrendra).` + matching license statement and third-party trademark non-affiliation notice.

### Explicit Exclusions (Do Not Add Comment Headers)

- Untouched official upstream `shadcn/ui` primitives (`packages/ui/src/components/**`, `src/components/ui/**`).
- Auto-generated build/ORM artifacts (`src/generated/**`, `*.d.ts`, `dist/**`, `.next/**`, `*.tsbuildinfo`).
- Checksummed applied Prisma SQL migrations (`prisma/migrations/**/*.sql`).
- Lockfiles (`pnpm-lock.yaml`), raw JSON data files (`*.json` other than `package.json` `"author"`), binary/image/icon assets (`.png`, `.ico`, `.svg`), and gitignored secret `.env*` files.

---

## 2. User-Generated & Scaffolded Files Rule (`Eggy (https://eggy.sh)` Blueprint Attribution + Customer License Fidelity)

Every file generated or scaffolded by Eggy (`@eggysh/core`, `@eggysh/cli`, `@eggysh/platform`) for external end-user repositories **MUST** pass through `stampEggyGeneratedFileHeader` (`core/src/blueprints/generated-header.ts`) so generated source, workflow, hook, config, and Markdown files carry crystal-clear tool attribution **without** claiming ownership over the customer's application code or overriding the customer's chosen license:

- `Scaffolded with Eggy (https://eggy.sh)`
- `Blueprint engine Copyright (c) <year> Eggy (https://eggy.sh) (MIT License).`
- `Project source code belongs to the repository owner.`
- `@license <projectLicense>` / `Project License: <projectLicense>` — respecting 100% of the customer's chosen SPDX license (`UNLICENSED` when `license: "none"`, never coerced to `MIT`).
- Customer `LICENSE` files are **never** mutated with appended Eggy copyright lines so SPDX / GitHub `licensee` detection remains 100% intact.

---

## 3. Strict Author Identity Privacy & Zero-Exposed-Email Rule

1. **Canonical Author Name Only:** Always write **Muhammad Rendra** (`https://github.com/mnrendra`). **NEVER** include the author's middle name, full legal name variant, or alternate spelling in any file across any Eggy repository.
2. **Zero Exposed Real Emails Outside Gitignored Secret `.env*` Files:**
   - **NEVER** commit personal email addresses, founder/staff email handles, or active `@eggy.sh` operational inboxes into source code, `.env.example`, `SECURITY.md`, `SUPPORT.md`, `/terms`, `/privacy`, UI dialogs, or unit/E2E tests.
   - Public support, legal, privacy, and billing inquiries must route through the **Eggy Support Portal** (`https://support.eggy.sh/?tab=ticket`), and public security disclosures must route through **GitHub Private Vulnerability Reporting on a public repository** (`https://github.com/eggysh/core/security/advisories/new`, never private `eggysh/platform`) plus `https://support.eggy.sh/?tab=ticket&category=security` and RFC 9116 `/.well-known/security.txt`.
   - Operational email addresses belong **exclusively** in gitignored secret `.env*` files (and hosting platform secret environment variables).
   - All tests, mocks, and placeholders must use IETF RFC 2606 / RFC 6761 reserved non-routable domains (`@example.com`, `@example.org`, `@eggy.example`, `@*.test`, `@*.local`) or Resend's official pre-domain sandbox sink (`@resend.dev`).

---

## 4. Automated Enforcement

Every Eggy repository enforces this specification automatically inside `scripts/verify-production-readiness.mjs` (executed by `pnpm verify` and `eggy commit --check`). Any new or modified non-excluded source file missing `Copyright (c)` + `Eggy` + `Muhammad Rendra` (`https://github.com/mnrendra`), or any file leaking forbidden identity/email strings, fails verification immediately.
