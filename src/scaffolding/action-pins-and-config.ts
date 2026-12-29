/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  createDefaultBackendConfiguration,
  validateBackendConfiguration,
  type BackendConfiguration,
} from '../backend-preset.js'
import { getCoolifyCloudProviderPreset } from '../cloud-providers.js'
import {
  EGGY_LICENSE_IDS,
  EGGY_WORKFLOW_MODES,
  type CoolifyCloudProvider,
  type EggyLicenseId,
  type EggyProjectType,
  type EggyWorkflowMode,
  type GovernanceAccountMode,
} from '../enums/index.js'
import {
  createDefaultAuthFeatureConfiguration,
  createDefaultEmailFeatureConfiguration,
  createDefaultMergerFeatureConfiguration,
  createDefaultMonitoringFeatureConfiguration,
  createDefaultReviewerFeatureConfiguration,
  createDefaultStackFeatureConfiguration,
  createDefaultTesterFeatureConfiguration,
  resolveReviewerGitHubAppSlug,
  validateAuthFeatureConfiguration,
  validateEmailFeatureConfiguration,
  validateMergerFeatureConfiguration,
  validateMonitoringFeatureConfiguration,
  validateReviewerFeatureConfiguration,
  validateStackFeatureConfiguration,
  validateTesterFeatureConfiguration,
  type AuthFeatureConfiguration,
  type EmailFeatureConfiguration,
  type MergerFeatureConfiguration,
  type MonitoringFeatureConfiguration,
  type ReviewerFeatureConfiguration,
  type TesterFeatureConfiguration,
  type WorldClassStackConfiguration,
} from '../features-preset.js'
import {
  DEFAULT_BRANCH_AUTHOR_ASSOCIATIONS,
  DEFAULT_COMMIT_TYPES,
  DEFAULT_DEPENDABOT_POOL_BRANCH,
  DEFAULT_DEV_ALLOWED_BOTS,
  DEFAULT_HOTFIX_BRANCH_PATTERN,
  DEFAULT_RELEASE_BRANCH_PATTERN,
  type DependabotPoolMode,
  extractVersionedBranchStem,
  formatOptionalHotfixBranchPattern,
  formatVersionedBranchPattern,
  GitOpsError,
  resolveDependabotPromoteConfig,
  type ResolvedDependabotPromoteConfig,
  validateDependabotPoolBranch,
} from '../gitops.js'
import { normalizeBrokerUrl } from '../oidc-client.js'
import type { DynamicPolicyRule } from '../policy.js'
import {
  resolveExplicitFourStageDomains,
  resolveFourStageCustomDomains,
} from '../presets/preset-state-and-matrix.js'
import {
  createDefaultShadcnConfiguration,
  projectHasBackend,
  projectHasWebFrontend,
  projectPublishesGitHubApp,
  projectPublishesNpmPackage,
  validateProjectType,
  validateShadcnConfiguration,
  type ShadcnUiConfiguration,
} from '../shadcn-preset.js'

export { EGGY_LICENSE_IDS, EGGY_WORKFLOW_MODES, type EggyLicenseId, type EggyWorkflowMode }

export const LEGACY_BROKER_ALLOWED_PERMISSIONS = [
  'contents',
  'pull_requests',
  'issues',
  'actions',
  'metadata'
] as const

const GITHUB_OWNER_HANDLE_RE = /^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,37}[A-Za-z0-9])?$/
const REPO_SLUG_NAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9_])?$/
const APP_SLUG_RE = /^[A-Za-z0-9_-]{1,64}$/
const REQUIRED_CHECK_NAME_RE = /^[A-Za-z0-9_./ -]{1,100}$/

export function validateGitHubOwnerHandle(raw: string, label = 'owner'): string {
  const clean = String(raw ?? '')
    .trim()
    .replace(/^@+/, '')
  if (!GITHUB_OWNER_HANDLE_RE.test(clean)) {
    throw new GitOpsError(
      `Invalid GitHub ${label} '${raw}'. Use 1-39 alphanumeric, '-', or '_' characters.`
    )
  }
  return clean
}

export function validateRepositorySlugName(raw: string): string {
  const clean = String(raw ?? '').trim()
  if (
    !clean ||
    clean.length > 100 ||
    clean.includes('..') ||
    /\.git$/i.test(clean) ||
    /\.lock$/i.test(clean) ||
    !REPO_SLUG_NAME_RE.test(clean)
  ) {
    throw new GitOpsError(`Invalid repository name '${raw}'.`)
  }
  return clean
}

export function validateAppSlugInput(raw: string, label = 'GitHub App slug'): string {
  const clean = String(raw ?? '')
    .trim()
    .replace(/\[bot\]$/i, '')
  if (!clean) return ''
  if (clean.toLowerCase() === 'none') return 'none'
  if (!APP_SLUG_RE.test(clean)) {
    throw new GitOpsError(`Invalid ${label} '${raw}'.`)
  }
  return clean
}

export function validateRequiredCheckName(raw: string): string {
  const clean = String(raw ?? '').trim()
  if (!REQUIRED_CHECK_NAME_RE.test(clean)) {
    throw new GitOpsError(
      `Invalid required CI check name '${raw}'. Use 1-100 alphanumeric, space, '.', '_', '/', or '-' characters.`
    )
  }
  return clean
}

export function isLegacyStandaloneTokenBroker(brokerUrl: string): boolean {
  try {
    const origin = normalizeBrokerUrl(brokerUrl)
    const host = new URL(origin).hostname.toLowerCase()
    return host === 'eggy-token-broker.vercel.app' || host.startsWith('eggy-token-broker.')
  } catch {
    return false
  }
}

export const PUBLISHED_ACTION_REFS = {
  checkout: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
  setupNode: 'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0',
  pnpmSetup: 'pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1',
  attest: 'actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6 # v4.2.2',
  attestProvenance:
    'actions/attest-build-provenance@c074443f1aee8d4aeeae555aebba3282517141b2 # v2.2.3',
  setupQemu:
    'docker/setup-qemu-action@29109295f81e9208d7d86ff1c6c12d2833863392 # v3.6.0',
  setupBuildx:
    'docker/setup-buildx-action@c47758b77c9736f4b2ef4073d4d51994fabfe349 # v3.10.0',
  dockerLogin:
    'docker/login-action@74a5d142397b4f367a8196184e8cd7ed1772baa1 # v3.4.0',
  dockerBuildPush:
    'docker/build-push-action@14487ce63c7a62a4a324b0bfb37086795e31c6c1 # v6.16.0',
  cosignInstaller:
    'sigstore/cosign-installer@3454372f43399081ed03b604cbefbe029fe80a16 # v3.8.1',
  tailscale:
    'tailscale/github-action@39453e845c2eb9bdd8fb9bf2fb2ad6b8be93640a # v3.2.0',
  codecov: 'codecov/codecov-action@303a32d7a59b442fa8d48b6a1cc6825c09c847a5 # v7.1.1',
  dependencyReview:
    'actions/dependency-review-action@bbc44d14a204704ccc493733616cd1e93a0321ec # v5.0.1',
  codeqlInit: 'github/codeql-action/init@536ab0cf61cdc964bbc218ac93b5274e7c297b2c # v4.39.7',
  codeqlAnalyze:
    'github/codeql-action/analyze@536ab0cf61cdc964bbc218ac93b5274e7c297b2c # v4.39.7',
  tokenSetup: 'mnrendra/eggy-token-setup@6398dd3fea1f931eb2cfbdfa073aa44992135f49 # v0.1.0',
  gitops: 'mnrendra/eggy-gitops@2ab9954e11e7c3f341d5043d3dcd012f1b813652 # v0.1.1',
  eggyshGitops: 'eggysh/gitops@669bf1d6650b380811ee54d4fb9ea7dcec4b6e05 # v0.5.3',
  eggyAppPlaceholder: 'eggysh/gitops@0000000000000000000000000000000000000000 # v0.3.0'
} as const

export function buildProductionReadinessMarkdown(options: {
  repoName: string
  mainBranch: string
  devBranch: string
  dependabotTargetBranch?: string
  dependabotCooldownDays?: number
  projectType?: EggyProjectType
}): string {
  const dependabotTarget = options.dependabotTargetBranch?.trim() || options.devBranch
  const cooldownDays =
    typeof options.dependabotCooldownDays === 'number' && Number.isFinite(options.dependabotCooldownDays)
      ? Math.max(1, Math.min(30, Math.trunc(options.dependabotCooldownDays)))
      : 7
  const projectType = options.projectType
  const isPackageOrCli = projectType === 'cli' || projectType === 'npm-library'
  const isGitHubAction = projectType === 'github-action'
  const section2 = isPackageOrCli
    ? `## 2. Production Package & CLI Security & Reliability Invariants

1. **Zero Secret Leakage, Safe Subprocesses, & Remote Transport Hygiene:**
   - Never commit \`.env*\` (except \`.env.example\` with non-secret placeholders), private keys (\`*.pem\`, \`*.key\`), or credentials, and never accept tokens via CLI flags (\`ps\`-visible) or write credentials into \`.git/config\`.
   - Execute external subprocesses exclusively via \`execFileSync\` / \`execFile\` with fixed argument arrays (\`shell: false\`) and enforce strict Git remote transport and input validation.
2. **Hardened Outbound HTTP & Bounded Streams:**
   - Enforce HTTPS on outbound API endpoints (loopback HTTP allowed only in local tests), set \`redirect: "error"\`, apply explicit \`AbortSignal.timeout(...)\` on every \`fetch\`, and bound response body reads before JSON parsing.
3. **Deterministic Builds, Cloud-Signed Tags, & Tokenless OIDC Provenance Publishing:**
   - Keep builds reproducible under \`pnpm\`, forbid \`package-lock.json\` / \`yarn.lock\`, validate package contents via \`pnpm pack --dry-run\`, rely on Eggy's cloud SSH-signed annotated SemVer & floating tags (\`api.eggy.sh\`, zero local user GPG), and publish exclusively through governed SemVer release workflows using 1-time \`eggy npm trust\` tokenless OIDC Trusted Publishing with Sigstore build provenance attestation (zero manual \`npmjs.com/.../access\` setup or static \`NPM_TOKEN\` on public repos).`
    : isGitHubAction
      ? `## 2. Production GitHub Action Security & Reliability Invariants

1. **Untrusted Event Isolation & Zero Script Injection:**
   - Treat all Pull Request titles, bodies, branch names, and issue comments as untrusted input; never execute untrusted PR code inside privileged workflows or interpolate event payloads directly into shell scripts.
2. **Least-Privilege OIDC Token Lifecycle & Secret Scrubbing:**
   - Mint short-lived, single-repository GitHub App tokens via OIDC (\`https://api.eggy.sh\`) or minimal \`GITHUB_TOKEN\` scopes, mask tokens in logs, and revoke installation tokens in \`runs.post\`.
3. **Hardened Outbound HTTP, Marketplace Hygiene, & Cloud-Signed Tags:**
   - Enforce HTTPS with \`redirect: "error"\` and \`AbortSignal.timeout(...)\` on every GitHub/OIDC API request, keep \`action.yml\` Marketplace-clean (no \`&\` or forbidden punctuation), ship cloud SSH-signed annotated SemVer & floating tags (\`vX.Y.Z\`, \`vX.Y\`, \`vX\`, zero local user GPG), and fail closed on malformed \`.github/eggy.json\` or policy mismatches.`
      : `## 2. Production Security, Reliability, & Observability Invariants

1. **Zero Secret Leakage, Fail-Closed CSRF, & OAuth Account-Linking Safety:**
   - Never commit \`.env*\` (except \`.env.example\` with non-secret placeholders), private keys (\`*.pem\`, \`*.key\`), or credentials.
   - Validate environment configuration at startup, enforce strong signing secrets (>= 32 chars in production), pin canonical origins (\`APP_URL\` / \`AUTH_BASE_URL\`) against Host-header poisoning, require a valid matching \`Origin\` or \`Referer\` header on state-changing cookie mutations, clear unverified pre-registered password credentials + sessions on initial verified OAuth linking, require current-password confirmation on email changes, and read bounded request streams before JSON/HMAC verification.
2. **Trusted-Proxy Rate Limiting & Two-Phase Anti-Replay Idempotency:**
   - Extract rate-limit client IPs from trusted reverse-proxy hops (\`x-vercel-forwarded-for\` or rightmost \`TRUSTED_PROXY_HOPS\` of \`x-forwarded-for\`), enforce sliding-window rate limits (\`429 Too Many Requests\` + \`Retry-After\`), and deduplicate webhook/token replay IDs (\`X-GitHub-Delivery\`, \`svix-id\`, \`jti\`) while rolling back webhook delivery locks on transient \`>= 500\` errors.
3. **Defense-in-Depth HTTP Security Headers & Request Correlation:**
   - Emit \`Strict-Transport-Security\`, \`Content-Security-Policy\`, \`X-Content-Type-Options: nosniff\`, \`X-Frame-Options: DENY\`, \`Cross-Origin-Opener-Policy: same-origin\`, \`Permissions-Policy\`, and \`Cache-Control: no-store\` on dynamic/API responses.
   - Propagate and echo \`X-Request-Id\` across frontend, backend, and sanitized error responses without leaking internal stack traces.
4. **Health Probes, Timeouts, & Serverless Resilience:**
   - Apply explicit \`AbortSignal.timeout(...)\` and \`redirect: "error"\` on outbound \`fetch\` calls, \`await\` audit/sync persistence before returning serverless responses, verify live database/capability readiness on health endpoints, and evict rejected cold-start promises so serverless containers recover automatically.
5. **Opt-In Pre-Release AI Security Auditing (\`deepsec\`):**
   - For Next.js & Vercel apps, run **Vercel Labs Deepsec** on-demand before releases via \`pnpm security:deepsec\` (\`pnpm dlx deepsec init --max-cost-usd 10 --max-duration 30m\`) or \`eggy vercel deepsec\`; keep \`.deepsec/\` strictly gitignored (enforced by \`scripts/verify-security.mjs\` and \`eggy commit\`) and never run unbudgeted AI scans in per-commit hooks or PR CI.`

  return `# GitHub & Production Readiness Specification (Non-Negotiable)

This document defines the **immutable, zero-exception GitHub Supply-Chain, Repository Governance, Security, Observability, and Production Readiness specification** for **${options.repoName}**. Every AI coding agent and human contributor **MUST** obey every rule in this specification, keep **100% unit/integration/component/E2E test coverage** (zero untested code or UI components), pass **ESLint** (\`--max-warnings=0\`), and pass both \`node scripts/verify-security.mjs\` and \`node scripts/verify-production-readiness.mjs\` with **zero security risks**.

---

## 1. GitHub Repository & Actions Best Practices

1. **40-Char Commit SHA Pinning (\`uses: owner/repo@<40-hex-sha> # vX.Y.Z\`):**
   - Every external GitHub Action in \`.github/workflows/*.yml\` **MUST** be pinned to an immutable 40-character hexadecimal commit SHA (never mutable \`@v4\`, \`@latest\`, or \`@main\` refs).
2. **Least-Privilege \`GITHUB_TOKEN\`, Timeouts, & Zero Persisted Credentials:**
   - Declare minimal explicit \`permissions:\` (\`contents: read\` by default), explicit \`timeout-minutes:\` on every job, \`concurrency:\` groups, and \`persist-credentials: false\` on every \`actions/checkout\` step.
3. **Zero Workflow Script Injection:**
   - Never interpolate untrusted GitHub event expressions (\`github.event.issue.title\`, \`github.event.issue.body\`, \`github.event.pull_request.title\`, \`github.event.pull_request.body\`, \`github.event.comment.body\`, \`github.head_ref\`) directly inside \`run:\` shell scripts. Pass values exclusively through \`env:\` variables or verified Node 24 actions.
4. **Automated SAST (\`CodeQL\`), Dependency Review, & Dependabot:**
   - Keep \`.github/workflows/codeql.yml\` (CodeQL static analysis), PR \`dependency-review\` in \`.github/workflows/ci.yml\`, and weekly \`.github/dependabot.yml\` updates with a ${cooldownDays}-day supply-chain cooldown targeting \`${dependabotTarget}\` active.
   - **Official Eggy First-Party Latest-Version Auto-Update (\`https://github.com/eggysh\`):** Exempt \`eggysh/*\` (GitHub Actions) and \`@eggysh/*\` (npm \`package.json\` dependencies) from third-party cooldown via \`cooldown.exclude\` and isolate them in dedicated \`groups.eggysh\` entries so official stable Eggy updates fast-track automatically; always invoke \`npx --yes @eggysh/cli@latest\` when \`eggy\` is not installed globally.
5. **Repository Governance & Strict Eggy GitFlow Discipline (\`eggy/GITFLOW_STRICT.md\`) & Always-Private Secrets (\`eggy/SECRET_ENV_POLICY.md\`):**
   - Protect critical paths via \`.github/CODEOWNERS\`, maintain private vulnerability reporting instructions in \`SECURITY.md\`, enforce signed commits + branch/tag rulesets across \`${options.devBranch}\` and \`${options.mainBranch}\`, always store secret/sensitive env vars as private (\`type: "sensitive"\` with isolated \`production\` on Vercel, encrypted Secrets on GitHub Actions, write-only runtime secrets on Coolify/Cloudflare/EAS/Netlify per \`eggy/SECRET_ENV_POLICY.md\`), run \`.githooks/pre-commit\` & \`.githooks/pre-push\` locally (\`git config core.hooksPath .githooks\`), and strictly prohibit out-of-band CLI deployments (\`vercel deploy\`, \`vercel --prod\`, \`npm publish\`, \`docker push\`) prior to governed PR merge & SemVer release as codified in \`eggy/GITFLOW_STRICT.md\`.

---

${section2}
`
}

export function buildVerifyProductionReadinessScript(): string {
  return `import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];

function fail(msg) {
  errors.push(msg);
}

for (const reqFile of [
  "eggy/README.md",
  "eggy/GITFLOW_STRICT.md",
  "eggy/AI_AUTOPILOT.md",
  "eggy/PRODUCTION_READINESS.md",
  "eggy/SECRET_ENV_POLICY.md",
  "eggy/THIRD_PARTY_STACK.md",
  "eggy/scaffolding/integrations-blueprint.ts",
  "eggy/scaffolding/secret-env-policy.ts",
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  ".github/CODEOWNERS",
  ".github/dependabot.yml",
  ".github/copilot-instructions.md",
  ".githooks/pre-commit",
  ".githooks/pre-push",
  ".githooks/pre-merge-commit",
  ".githooks/reference-transaction",
]) {
  if (!existsSync(join(ROOT_DIR, reqFile))) {
    fail(\`Missing required GitHub/production governance file: \${reqFile}\`);
  }
}

for (const [docPath, marker] of [
  ["AGENTS.md", "eggy/GITFLOW_STRICT.md"],
  ["AGENTS.md", "eggy/PRODUCTION_READINESS.md"],
  ["AGENTS.md", "eggy/SECRET_ENV_POLICY.md"],
  ["AGENTS.md", "eggy/AI_AUTOPILOT.md"],
  ["AGENTS.md", "eggy commit"],
  ["eggy/GITFLOW_STRICT.md", "eggy commit"],
  ["eggy/AI_AUTOPILOT.md", "eggy commit"],
  ["CLAUDE.md", "@eggy/GITFLOW_STRICT.md"],
  ["CLAUDE.md", "@eggy/PRODUCTION_READINESS.md"],
  ["CLAUDE.md", "@eggy/SECRET_ENV_POLICY.md"],
  ["CLAUDE.md", "@eggy/AI_AUTOPILOT.md"],
  ["GEMINI.md", "@eggy/GITFLOW_STRICT.md"],
  ["GEMINI.md", "@eggy/PRODUCTION_READINESS.md"],
  ["GEMINI.md", "@eggy/SECRET_ENV_POLICY.md"],
  ["GEMINI.md", "@eggy/AI_AUTOPILOT.md"],
  [".github/copilot-instructions.md", "eggy/GITFLOW_STRICT.md"],
  [".github/copilot-instructions.md", "eggy/PRODUCTION_READINESS.md"],
  [".github/copilot-instructions.md", "eggy/SECRET_ENV_POLICY.md"],
  [".github/copilot-instructions.md", "eggy commit"],
]) {
  const full = join(ROOT_DIR, docPath);
  if (existsSync(full)) {
    const txt = readFileSync(full, "utf8");
    if (!txt.includes(marker)) {
      fail(\`\${docPath}: must reference '\${marker}'.\`);
    }
  }
}

const codeownersFull = join(ROOT_DIR, ".github/CODEOWNERS");
if (existsSync(codeownersFull)) {
  const co = readFileSync(codeownersFull, "utf8");
  for (const protectedEntry of [
    "/.github/",
    "/.githooks/",
    "/eggy/",
    "/SECURITY.md",
    "/scripts/verify-production-readiness.mjs",
  ]) {
    if (!co.includes(protectedEntry)) {
      fail(\`.github/CODEOWNERS: must protect '\${protectedEntry}'.\`);
    }
  }
}

for (const lockName of ["package-lock.json", "yarn.lock"]) {
  if (existsSync(join(ROOT_DIR, lockName))) {
    fail(\`\${lockName}: forbidden lockfile; use pnpm exclusively.\`);
  }
}

const envExampleFull = join(ROOT_DIR, ".env.example");
if (existsSync(envExampleFull)) {
  const envEx = readFileSync(envExampleFull, "utf8");
  if (
    /(?:-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}|sk_live_[A-Za-z0-9]{20,})/.test(
      envEx
    )
  ) {
    fail(".env.example: contains a real-looking credential or private key; use safe placeholders only.");
  }
}

const dependabotFull = join(ROOT_DIR, ".github/dependabot.yml");
if (existsSync(dependabotFull)) {
  const depTxt = readFileSync(dependabotFull, "utf8");
  if (
    !/cooldown:[\\s\\S]*?exclude:/m.test(depTxt) ||
    !depTxt.includes('"eggysh/*"') ||
    !depTxt.includes('"@eggysh/*"') ||
    !/^\\s+eggysh:\\s*$/m.test(depTxt)
  ) {
    fail('.github/dependabot.yml: must exempt "eggysh/*" and "@eggysh/*" from cooldown and isolate them in dedicated eggysh groups so official Eggy releases auto-update immediately.');
  }
}

const pkgJsonFull = join(ROOT_DIR, "package.json");
if (existsSync(pkgJsonFull)) {
  try {
    const pkg = JSON.parse(readFileSync(pkgJsonFull, "utf8"));
    for (const section of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
      const map = pkg?.[section];
      if (!map || typeof map !== "object") continue;
      for (const [depName, depVer] of Object.entries(map)) {
        if (!depName.startsWith("@eggysh/")) continue;
        const verStr = String(depVer ?? "").trim();
        if (verStr === "workspace:*" || verStr === "latest") continue;
        if (/^[~^>=<\\s]*0\\.[0-2]\\./.test(verStr) || /-/.test(verStr)) {
          fail(\`package.json (\${section}.\${depName}): '\${verStr}' is stale or pre-release; official @eggysh/* dependencies must track the latest stable version.\`);
        }
      }
    }
  } catch {
    fail("package.json: invalid JSON.");
  }
}

const workflowsDir = join(ROOT_DIR, ".github/workflows");
if (!existsSync(join(workflowsDir, "ci.yml"))) {
  fail("Missing required .github/workflows/ci.yml.");
}
if (!existsSync(join(workflowsDir, "codeql.yml"))) {
  fail("Missing required .github/workflows/codeql.yml for automated SAST scanning.");
}

if (existsSync(workflowsDir)) {
  const workflowFiles = readdirSync(workflowsDir).filter(
    (name) => name.endsWith(".yml") || name.endsWith(".yaml")
  );

  const usesLineRe = /^\\s*(?:-\\s*)?uses:\\s*([^\\s#]+)/gm;
  const pinnedShaRe = /^[A-Za-z0-9_.-]+\\/[A-Za-z0-9_./-]+@[0-9a-f]{40}$/;
  const unsafeExprInRunRe =
    /run:\\s*(?:\\|[\\s\\S]*?(?=\\n\\s*-\\s|\\n\\S|$)|[^\\n]*)\\$\\{\\{\\s*github\\.(?:head_ref|event\\.(?:issue|pull_request|comment|discussion|commits|head_commit)\\b[^}]*)\\}\\}/m;

  for (const wfName of workflowFiles) {
    const relWf = \`.github/workflows/\${wfName}\`;
    const wfTxt = readFileSync(join(workflowsDir, wfName), "utf8");

    if (!/^permissions:/m.test(wfTxt)) {
      fail(\`\${relWf}: must declare top-level 'permissions:' for least-privilege GITHUB_TOKEN.\`);
    }
    if (!/\\btimeout-minutes:\\s*\\d+/m.test(wfTxt)) {
      fail(\`\${relWf}: jobs must set explicit 'timeout-minutes:'.\`);
    }

    let match;
    while ((match = usesLineRe.exec(wfTxt)) !== null) {
      const actionRef = match[1].replace(/^["']|["']$/g, "");
      if (actionRef.startsWith("./")) continue;
      if (
        !pinnedShaRe.test(actionRef) ||
        (/@0{40}$/.test(actionRef) &&
          !actionRef.startsWith("eggysh/gitops@") &&
          !actionRef.startsWith("eggysh/gh-action@") &&
          !actionRef.startsWith("mnrendra/eggy-app@"))
      ) {
        fail(
          \`\${relWf}: unpinned or placeholder GitHub Action '\${actionRef}'; pin every external action to a valid 40-char commit SHA.\`
        );
      }
    }

    const checkoutCount = (wfTxt.match(/uses:\\s*actions\\/checkout@/g) || []).length;
    const persistFalseCount = (wfTxt.match(/persist-credentials:\\s*false\\b/g) || []).length;
    if (checkoutCount > 0 && persistFalseCount < checkoutCount) {
      fail(\`\${relWf}: every 'actions/checkout' step must set 'persist-credentials: false'.\`);
    }

    if (unsafeExprInRunRe.test(wfTxt)) {
      fail(
        \`\${relWf}: untrusted GitHub event expression interpolated directly inside 'run:'; pass via 'env:' instead.\`
      );
    }
  }
}

if (errors.length > 0) {
  console.error("GitHub & Production Readiness verification failed:");
  for (const err of errors) {
    console.error(\`  - \${err}\`);
  }
  process.exit(1);
}

console.log("GitHub & Production Readiness best practices verified cleanly.");
`
}

export interface CoolifyHostingConfiguration {
  cloudProvider: CoolifyCloudProvider
  region: string
  instanceType: string
  userDomain?: string
  appDomain: string
  coolifyDomain: string
  networkSecurity: 'tailscale' | 'ufw-only'
  ingress: 'traefik' | 'cloudflare-tunnel'
  provisionVm: boolean
}

export function isPlaceholderDomainInput(raw: string | undefined | null): boolean {
  let clean = String(raw ?? '').trim().toLowerCase()
  if (clean.startsWith('https://')) clean = clean.slice(8)
  else if (clean.startsWith('http://')) clean = clean.slice(7)
  const slashIdx = clean.indexOf('/')
  if (slashIdx >= 0) clean = clean.slice(0, slashIdx)
  const colonIdx = clean.lastIndexOf(':')
  if (colonIdx > 0 && /^\d+$/.test(clean.slice(colonIdx + 1))) {
    clean = clean.slice(0, colonIdx)
  }
  if (!clean) return false
  return (
    clean === 'example.com' ||
    clean.endsWith('.example.com') ||
    clean === 'example.org' ||
    clean.endsWith('.example.org') ||
    clean === 'example.net' ||
    clean.endsWith('.example.net') ||
    clean === 'example.edu' ||
    clean.endsWith('.example.edu')
  )
}

export function buildSslipDomainFromIp(rawIp: string | undefined | null): string | null {
  const clean = String(rawIp ?? '')
    .trim()
    .replace(/^\[|\]$/g, '')
  if (!clean) return null
  const ipv4Re =
    /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/
  if (ipv4Re.test(clean)) {
    const [a = 0, b = 0] = clean.split('.').map((n) => Number(n))
    if (a === 0 || a === 10 || a === 127 || a >= 224) return null
    if (a === 169 && b === 254) return null
    if (a === 172 && b >= 16 && b <= 31) return null
    if (a === 192 && b === 168) return null
    if (a === 100 && b >= 64 && b <= 127) return null
    return `${clean.replace(/\./g, '-')}.sslip.io`
  }
  if (clean.includes(':') && /^[0-9a-fA-F:]{2,39}$/.test(clean)) {
    const lower = clean.toLowerCase()
    if (lower === '::' || lower === '::1') return null
    if (/^fe[89ab][0-9a-f]?:/i.test(lower) || /^f[cd][0-9a-f]{0,2}:/i.test(lower)) return null
    let v6 = lower
    if (v6.startsWith(':')) v6 = `0${v6}`
    if (v6.endsWith(':')) v6 = `${v6}0`
    return `${v6.replace(/:/g, '-')}.sslip.io`
  }
  return null
}

export function normalizeUserRootDomainInput(raw: string | undefined | null): string {
  let trimmed = String(raw ?? '').trim().toLowerCase()
  if (trimmed.startsWith('https://')) trimmed = trimmed.slice(8)
  else if (trimmed.startsWith('http://')) trimmed = trimmed.slice(7)
  const slashIdx = trimmed.indexOf('/')
  if (slashIdx >= 0) trimmed = trimmed.slice(0, slashIdx)
  while (trimmed.endsWith('/')) {
    trimmed = trimmed.slice(0, -1)
  }
  if (
    !trimmed ||
    trimmed.startsWith('-') ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(trimmed) ||
    isPlaceholderDomainInput(trimmed)
  ) {
    return ''
  }
  for (const prefix of ['coolify.', 'www.']) {
    if (trimmed.startsWith(prefix) && trimmed.slice(prefix.length).includes('.')) {
      const stripped = trimmed.slice(prefix.length)
      return isPlaceholderDomainInput(stripped) ? '' : stripped
    }
  }
  return trimmed
}

export function createDefaultCoolifyHostingConfiguration(
  repoName = 'my-awesome-repo'
): CoolifyHostingConfiguration {
  const preset = getCoolifyCloudProviderPreset('google-cloud')
  return {
    cloudProvider: 'google-cloud',
    region: preset.defaultRegion,
    instanceType: preset.defaultInstanceType,
    userDomain: '',
    appDomain: `${repoName}.example.com`,
    coolifyDomain: 'coolify.example.com',
    networkSecurity: 'tailscale',
    ingress: 'traefik',
    provisionVm: true
  }
}

export interface VercelHostingConfiguration {
  projectName: string
  teamSlug: string
  userDomain: string
  appDomain: string
  databaseProvider: 'supabase' | 'neon' | 'mongodb-atlas' | 'none'
  nestjsDevtools: boolean
  nestjsObserve: boolean
  nestjsMau: boolean
  dedupeBuilds?: boolean
}

export function createDefaultVercelHostingConfiguration(
  repoName = 'my-awesome-repo'
): VercelHostingConfiguration {
  const mapped = String(repoName ?? 'my-awesome-repo')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
  let start = 0
  while (start < mapped.length && mapped[start] === '-') start += 1
  let end = mapped.length
  while (end > start && mapped[end - 1] === '-') end -= 1
  const cleanName = mapped.slice(start, end) || 'my-awesome-repo'
  return {
    projectName: cleanName,
    teamSlug: '',
    userDomain: '',
    appDomain: '',
    databaseProvider: 'supabase',
    nestjsDevtools: true,
    nestjsObserve: true,
    nestjsMau: false,
    dedupeBuilds: false
  }
}

export interface EggyUserConfiguration {
  // Repository & CLI Metadata
  owner: string
  repoName: string
  description: string
  visibility: 'public' | 'private'
  accountType: GovernanceAccountMode
  botReviewer: string
  license: EggyLicenseId
  hashAlgorithm: 'sha-1' | 'sha-256'
  eggyAppSlug: string
  projectType: EggyProjectType
  defaultTheme?: 'dark' | 'light'
  shadcn: ShadcnUiConfiguration
  backend: BackendConfiguration
  auth?: AuthFeatureConfiguration
  email?: EmailFeatureConfiguration
  monitoring?: MonitoringFeatureConfiguration
  stack?: WorldClassStackConfiguration
  reviewer?: ReviewerFeatureConfiguration
  tester?: TesterFeatureConfiguration
  merger?: MergerFeatureConfiguration
  coolify?: CoolifyHostingConfiguration
  vercel?: VercelHostingConfiguration
  backofficeStaffStorePath?: string
  backofficeStaffStoreContextRoot?: string
  publishPackage?: boolean
  npmRegistry?: 'npmjs' | 'github' | 'both'
  domains?: {
    production: string
    staging?: string
    hotfix?: string
    development?: string
  } | null

  // Architecture & Workflow Mode
  workflowMode: EggyWorkflowMode
  unifiedActionRef?: string
  inlinePoliciesInEggyJson: boolean
  publishGithubPackages: boolean

  // GitOps & Branch Topology (`eggy-gitops` / `eggy.json`)
  mainBranch: string
  devBranch: string
  releaseBranch?: string
  hotfixBranch: string
  dependabotMode?: DependabotPoolMode
  dependabotPoolBranch?: string | null
  dependabotPromote?: Partial<ResolvedDependabotPromoteConfig>
  mainAllowedSources: string[]
  devAllowedSources: string[]
  allowedTypes: string[]
  devAllowedPrefixes: string[]
  hotfixAllowedPrefixes: string[]
  devAllowedBots: string[]
  syncFloatingTags: boolean
  branchAuthorAssociations: string[]
  requiredChecks: string[]

  // OIDC Token Broker & Setup (`eggy.sh`)
  brokerUrl: string
  audience: string
  revokeOnPost: boolean
  timeoutMs: number
  tokenPolicies: DynamicPolicyRule[]

  // Self-Hosted Server Env (`eggy.sh` / `api.eggy.sh`)
  githubAppId: string
  allowedOwnerIds: string
  allowedRepoIds: string
  blockedOwnerIds: string
  blockedRepoIds: string
  rateLimitPerMinute: number
  ownerRateLimitPerMinute: number
  globalRateLimitPerMinute: number
}

export function createDefaultTokenPolicies(mainBranch = 'main'): DynamicPolicyRule[] {
  return [
    {
      workflow: 'issue.yml',
      branch: mainBranch,
      events: ['issues'],
      permissions: {
        contents: 'write',
        issues: 'write'
      }
    },
    {
      workflow: 'pr.yml',
      branch: mainBranch,
      events: ['issue_comment'],
      permissions: {
        contents: 'write',
        issues: 'write',
        pull_requests: 'write',
        checks: 'write',
        statuses: 'read'
      }
    },
    {
      workflow: 'release.yml',
      branch: mainBranch,
      events: ['push', 'workflow_dispatch'],
      permissions: {
        contents: 'write',
        issues: 'write',
        pull_requests: 'write'
      }
    }
  ]
}

export function createDefaultUserConfiguration(
  projectType: EggyProjectType = 'fullstack'
): EggyUserConfiguration {
  const validProjectType = validateProjectType(projectType)
  return {
    owner: 'eggysh',
    repoName: 'my-awesome-repo',
    description: 'Created by Eggy.',
    visibility: 'public',
    accountType: 'personal',
    botReviewer: 'coderabbit',
    license: 'MIT',
    hashAlgorithm: 'sha-1',
    eggyAppSlug: 'eggysh',
    projectType: validProjectType,
    shadcn: createDefaultShadcnConfiguration(),
    backend: createDefaultBackendConfiguration(),
    auth: createDefaultAuthFeatureConfiguration(validProjectType),
    email: createDefaultEmailFeatureConfiguration(validProjectType),
    monitoring: createDefaultMonitoringFeatureConfiguration(validProjectType),
    stack: createDefaultStackFeatureConfiguration(validProjectType),
    reviewer: createDefaultReviewerFeatureConfiguration(),
    tester: createDefaultTesterFeatureConfiguration(),
    merger: createDefaultMergerFeatureConfiguration(),
    coolify: createDefaultCoolifyHostingConfiguration('my-awesome-repo'),
    vercel: createDefaultVercelHostingConfiguration('my-awesome-repo'),

    workflowMode: 'unified-action',
    inlinePoliciesInEggyJson: false,
    publishGithubPackages: true,

    mainBranch: 'main',
    devBranch: 'dev',
    releaseBranch: DEFAULT_RELEASE_BRANCH_PATTERN,
    hotfixBranch: DEFAULT_HOTFIX_BRANCH_PATTERN,
    mainAllowedSources: [],
    devAllowedSources: ['main'],
    allowedTypes: [...DEFAULT_COMMIT_TYPES],
    devAllowedPrefixes: DEFAULT_COMMIT_TYPES.flatMap((t) => [`${t}/`, `${t}-breaking/`]),
    hotfixAllowedPrefixes: ['fix/'],
    devAllowedBots: [...DEFAULT_DEV_ALLOWED_BOTS],
    syncFloatingTags: true,
    branchAuthorAssociations: [...DEFAULT_BRANCH_AUTHOR_ASSOCIATIONS],
    requiredChecks: ['test'],

    brokerUrl: 'https://api.eggy.sh',
    audience: '',
    revokeOnPost: true,
    timeoutMs: 15000,
    tokenPolicies: createDefaultTokenPolicies('main'),

    githubAppId: '',
    allowedOwnerIds: '',
    allowedRepoIds: '',
    blockedOwnerIds: '',
    blockedRepoIds: '',
    rateLimitPerMinute: 30,
    ownerRateLimitPerMinute: 60,
    globalRateLimitPerMinute: 500
  }
}

export interface GeneratedConfigFile {
  path: string
  category: 'config' | 'workflow' | 'governance' | 'server'
  description: string
  content: string
  encoding?: 'utf-8' | 'base64'
}

export function resolveEffectiveScaffoldingDependabotConfig(
  cfg: Pick<EggyUserConfiguration, 'workflowMode' | 'dependabotMode' | 'dependabotPoolBranch'> &
    Partial<Pick<EggyUserConfiguration, 'mainBranch' | 'devBranch' | 'hotfixBranch' | 'releaseBranch' | 'allowedTypes'>>
): { dependabotMode: DependabotPoolMode; dependabotPoolBranch: string | null } {
  const dependabotMode: DependabotPoolMode =
    cfg.dependabotMode ?? (cfg.workflowMode === 'app' ? 'branch-pool' : 'draft-pool')
  if (dependabotMode !== 'branch-pool') {
    return { dependabotMode, dependabotPoolBranch: null }
  }
  const rawPool = cfg.dependabotPoolBranch?.trim() || DEFAULT_DEPENDABOT_POOL_BRANCH
  const mainBranch = cfg.mainBranch?.trim() || 'main'
  const devBranch = cfg.devBranch?.trim() || 'dev'
  const rawHotfix = typeof cfg.hotfixBranch === 'string' ? cfg.hotfixBranch.trim() : 'hotfix'
  const hotfixBranch =
    !rawHotfix || rawHotfix.toLowerCase() === 'none'
      ? null
      : extractVersionedBranchStem(rawHotfix, 'hotfix-branch')
  const rawRelease = typeof cfg.releaseBranch === 'string' ? cfg.releaseBranch.trim() : ''
  const releaseStem = rawRelease
    ? extractVersionedBranchStem(rawRelease, 'release-branch') ?? 'release'
    : 'release'
  const dependabotPoolBranch = validateDependabotPoolBranch(rawPool, {
    mainBranch,
    devBranch,
    hotfixBranch,
    releaseStem,
    ...(Array.isArray(cfg.allowedTypes) && cfg.allowedTypes.length > 0
      ? { allowedTypes: cfg.allowedTypes }
      : {}),
  })
  return { dependabotMode, dependabotPoolBranch }
}

export function buildEggyJsonContent(cfg: EggyUserConfiguration): string {
  const defaultTypesCsv = DEFAULT_COMMIT_TYPES.join(',')
  const currentTypesCsv = cfg.allowedTypes.join(',')
  const defaultBotsCsv = DEFAULT_DEV_ALLOWED_BOTS.join(',')
  const currentBotsCsv = cfg.devAllowedBots.join(',')
  const defaultAssocCsv = DEFAULT_BRANCH_AUTHOR_ASSOCIATIONS.join(',')
  const currentAssocCsv = cfg.branchAuthorAssociations.join(',')
  const effectiveDependabot = resolveEffectiveScaffoldingDependabotConfig(cfg)

  const resolvedPromote =
    effectiveDependabot.dependabotMode === 'branch-pool'
      ? resolveDependabotPromoteConfig(cfg.dependabotPromote)
      : null

  const obj: Record<string, unknown> = {
    gitopsMode:
      cfg.workflowMode === 'app'
        ? 'app'
        : cfg.workflowMode === 'unified-action'
          ? 'unified-action'
          : 'actions',
    dependabotMode: effectiveDependabot.dependabotMode,
    ...(effectiveDependabot.dependabotPoolBranch
      ? { dependabotPoolBranch: effectiveDependabot.dependabotPoolBranch }
      : {}),
    ...(resolvedPromote
      ? {
          dependabotPromote: {
            mode: resolvedPromote.mode,
            schedule: resolvedPromote.schedule,
            day: resolvedPromote.day,
            ...(cfg.dependabotPromote?.cooldownDays !== undefined
              ? { cooldownDays: resolvedPromote.cooldownDays }
              : {}),
            ...(cfg.dependabotPromote?.poolSoakHours !== undefined
              ? { poolSoakHours: resolvedPromote.poolSoakHours }
              : {}),
            ...(cfg.dependabotPromote?.dormancyDays !== undefined
              ? { dormancyDays: resolvedPromote.dormancyDays }
              : {}),
            ...(cfg.dependabotPromote?.autoMergeOnlyMinorPatch !== undefined
              ? { autoMergeOnlyMinorPatch: resolvedPromote.autoMergeOnlyMinorPatch }
              : {}),
            ...(cfg.dependabotPromote?.blockOnWorkflowScriptChange !== undefined
              ? { blockOnWorkflowScriptChange: resolvedPromote.blockOnWorkflowScriptChange }
              : {}),
          },
        }
      : {}),
    mainBranch: cfg.mainBranch,
    devBranch: cfg.devBranch,
    releaseBranch: formatVersionedBranchPattern(cfg.releaseBranch, 'release', 'release-branch'),
    hotfixBranch:
      cfg.hotfixBranch === 'none' || !cfg.hotfixBranch.trim()
        ? null
        : formatOptionalHotfixBranchPattern(cfg.hotfixBranch, 'hotfix')
  }

  if (cfg.accountType === 'organization') {
    obj.accountType = 'organization'
    obj.devQueueLock = 'ready-only'
  }
  const validReviewer = validateReviewerFeatureConfiguration(
    cfg.reviewer ?? {
      provider:
        cfg.botReviewer.trim().toLowerCase() === 'none' || !cfg.botReviewer.trim()
          ? 'none'
          : 'coderabbit'
    }
  )
  const resolvedBotSlug =
    validReviewer.provider !== 'none'
      ? resolveReviewerGitHubAppSlug(validReviewer.provider)
      : resolveReviewerGitHubAppSlug(cfg.botReviewer)
  if (resolvedBotSlug) {
    obj.botReviewer = resolvedBotSlug
  }
  obj.reviewer = validReviewer
  const validTester = validateTesterFeatureConfiguration(cfg.tester)
  obj.tester = validTester
  const validMerger = validateMergerFeatureConfiguration(cfg.merger)
  if (validMerger.provider !== 'builtin') {
    obj.merger = validMerger
  }
  if (currentTypesCsv !== defaultTypesCsv) {
    obj.allowedTypes = cfg.allowedTypes
  }
  if (cfg.mainAllowedSources.length > 0 && cfg.mainAllowedSources.join(',') !== 'hotfix') {
    obj.mainAllowedSources = cfg.mainAllowedSources
  }
  if (cfg.devAllowedSources.join(',') !== cfg.mainBranch) {
    obj.devAllowedSources = cfg.devAllowedSources
  }
  if (currentBotsCsv !== defaultBotsCsv) {
    obj.devAllowedBots = cfg.devAllowedBots
  }
  if (currentAssocCsv !== defaultAssocCsv) {
    obj.branchAuthorAssociations = cfg.branchAuthorAssociations
  }
  obj.syncFloatingTags = cfg.syncFloatingTags
  obj.requiredChecks = cfg.requiredChecks

  const projectType = validateProjectType(cfg.projectType ?? 'fullstack')
  if (projectType !== 'general') {
    obj.projectType = projectType
  }
  const hasWebOrBackendSurface =
    projectHasWebFrontend(projectType) ||
    projectHasBackend(projectType) ||
    projectPublishesGitHubApp(projectType)
  if (projectHasWebFrontend(projectType)) {
    obj.shadcn = validateShadcnConfiguration(cfg.shadcn ?? {})
  }
  if (projectHasBackend(projectType)) {
    obj.backend = validateBackendConfiguration(cfg.backend ?? {})
  }
  const shouldPublishPkg =
    typeof cfg.publishPackage === 'boolean'
      ? cfg.publishPackage
      : projectPublishesNpmPackage(projectType)
  if (shouldPublishPkg) {
    obj.publishPackage = true
    obj.npmRegistry = cfg.npmRegistry ?? 'npmjs'
  } else if (cfg.publishPackage === false || projectType === 'github-action') {
    obj.publishPackage = false
  }
  if (cfg.domains === null) {
    obj.domains = null
  } else if (cfg.domains?.production) {
    const explicitDomains = resolveExplicitFourStageDomains(cfg.domains)
    if (explicitDomains) {
      obj.domains = explicitDomains
    }
  } else if (hasWebOrBackendSurface) {
    const candidateDomain =
      [
        cfg.vercel?.appDomain,
        cfg.vercel?.userDomain,
        cfg.coolify?.appDomain,
        cfg.coolify?.userDomain,
      ]
        .map((v) => String(v ?? '').trim())
        .find(
          (v) =>
            Boolean(v) &&
            !isPlaceholderDomainInput(v) &&
            !v.toLowerCase().endsWith('.vercel.app')
        ) ?? ''
    if (candidateDomain) {
      const resolved = resolveFourStageCustomDomains(candidateDomain)
      if (resolved) {
        obj.domains = {
          production: resolved.production,
          staging: resolved.staging,
          hotfix: resolved.hotfix,
          development: resolved.development,
        }
      }
    }
  } else if (projectType !== 'general') {
    obj.domains = null
  }
  const validAuth = validateAuthFeatureConfiguration(cfg.auth, projectType)
  if (validAuth.enabled) {
    obj.auth = validAuth
  }
  const validEmail = validateEmailFeatureConfiguration(cfg.email, projectType)
  if (validEmail.provider !== 'none') {
    obj.email = validEmail
  }
  const validMonitoring = validateMonitoringFeatureConfiguration(cfg.monitoring, projectType)
  if (validMonitoring.provider !== 'none') {
    obj.monitoring = validMonitoring
  }
  const validStack = validateStackFeatureConfiguration(cfg.stack, projectType)
  const hasActiveStack = Object.values(validStack).some((v) => v !== 'none')
  if (hasActiveStack) {
    obj.stack = validStack
  }

  if (
    cfg.inlinePoliciesInEggyJson &&
    cfg.workflowMode !== 'app' &&
    !isLegacyStandaloneTokenBroker(cfg.brokerUrl)
  ) {
    obj.tokenPolicies = cfg.tokenPolicies
  }

  return `${JSON.stringify(obj, null, 2)}\n`
}

export function buildTokenPolicyJsonContent(cfg: EggyUserConfiguration): string {
  return `${JSON.stringify({ policies: cfg.tokenPolicies }, null, 2)}\n`
}
