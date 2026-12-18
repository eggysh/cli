# AI Prompt-to-Production Autopilot Playbook (`eggy/AI_AUTOPILOT.md`)

> **Core Mission:** Keep `@eggysh/cli` 100% deterministic, zero-runtime-dependency (Node 24 built-ins only), and fully operable without AI — while ensuring every `eggy create` template equips downstream users with world-class `eggy/*` AI instructions and `$0` Free-Tier 3rd-party blueprints.

---

## Mandatory Engineering & GitOps Protocol

1. **Zero Runtime Dependencies & Subprocess Safety:**
   - Never add `"dependencies"` to `package.json`. Keep `src/*.ts` strictly on Node 24 built-ins (`node:crypto`, `node:child_process`, `node:fs`, `node:http`, `node:https`, `node:path`, `node:readline`, `node:url`, `node:util`).
   - Invoke `git` and `gh` exclusively via `execFileSync` with fixed argument arrays (`shell: false`), enforce HTTPS on `GITHUB_API_URL` (except loopback for local tests), and set `redirect: "error"` + `AbortSignal.timeout(...)` on every `fetch`.
2. **Keep `eggy/` Blueprint Parity Across `eggy-cli` and `eggy-app`:**
   - Whenever updating `src/eggy-blueprint.ts`, `src/features-preset.ts`, `src/shadcn-preset.ts`, `src/backend-preset.ts`, or `src/templates.ts`, ensure all generated `.md` specifications and code blueprints live inside `eggy/*` with thin `@eggy/...` root pointers.
3. **Run Mandatory Verification Before Declaring Done:**
   ```sh
   node scripts/verify-production-readiness.mjs
   pnpm verify
   ```
4. **Automated Semantic Conflict Resolution on `origin/dev`:**
   - `eggy push` intentionally fails closed (exit code `1`) on merge conflicts. Resolve any `<<<<<<< / ======= / >>>>>>>` markers semantically preserving both `origin/dev` and branch intent, run `pnpm verify`, and conclude the merge cleanly.
