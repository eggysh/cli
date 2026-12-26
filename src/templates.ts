/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync
} from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CliError } from './auth.js'
import {
  renderSpdxLicenseContent,
  resolveProjectLicenseLabel,
  stampEggyGeneratedFileHeader,
} from './blueprints/generated-header.js'
import {
  buildBackendArchitectureMarkdown,
  buildBackendCoolifyComposeYaml,
  buildBackendCoolifyDeployWorkflowYaml,
  buildBackendCoolifyDockerfile,
  buildBackendDockerignoreContent,
  buildBackendEnvExampleContent,
  buildBackendMauDeployWorkflowYaml,
  buildBackendMauJsonContent,
  buildBackendVercelDeployWorkflowYaml,
  buildBackendVercelJsonContent,
  buildCoolifySelfHostingGuideMarkdown,
  buildNestCliJsonContent,
  buildNestJsInitCommand,
  buildNestJsMauGuideMarkdown,
  buildPnpmWorkspaceYaml,
  buildPrismaConfigTsContent,
  buildPrismaSchemaContent,
  buildVercelDeploymentGuideMarkdown,
  buildVerifyBackendArchitectureScript,
  validateBackendConfiguration,
  type BackendConfiguration,
  type BackendDatabase,
  type BackendDeploymentProvider,
  type BackendOrm
} from './backend-preset.js'
import {
  buildCodecovYamlContent,
  buildCodeRabbitYamlContent,
  buildFeaturesEnvLines,
  buildFeaturesGuideMarkdown,
  buildMergifyYamlContent,
  createDefaultAuthFeatureConfiguration,
  createDefaultEmailFeatureConfiguration,
  createDefaultMonitoringFeatureConfiguration,
  createDefaultStackFeatureConfiguration,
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
  type EmailProvider,
  type MergerFeatureConfiguration,
  type MergerProvider,
  type MonitoringFeatureConfiguration,
  type MonitoringProvider,
  type ReviewerFeatureConfiguration,
  type ReviewerProvider,
  type TesterFeatureConfiguration,
  type TesterProvider,
  type WorldClassStackConfiguration
} from './features-preset.js'
import {
  buildBackofficeBlueprintMarkdown,
  buildBackofficeEnvLines,
  buildBackofficeScaffoldingBlocksTsx,
  buildEggyAiAutopilotMarkdown,
  buildEggyDirectoryReadme,
  buildEggyGitflowStrictMarkdown,
  buildEggySecretEnvPolicyMarkdown,
  buildFullstackAppBlueprintMarkdown,
  buildFullstackUiBlocksTsx,
  buildIntegrationsBlueprintTs,
  buildPlaywrightBlueprintTs,
  buildPlaywrightE2ESpecBlueprintTs,
  buildProvisionAuthMfaScriptMjs,
  buildProvisionMessagingScriptMjs,
  buildProvisionNotificationsScriptMjs,
  buildProvisionOAuthScriptMjs,
  buildSecretEnvPolicyScaffoldTs,
  buildThirdPartyStackMarkdown,
  buildUnitAndUiTestBlueprintTs,
  buildVerifySecurityScriptMjs
} from './eggy-blueprint.js'
import {
  CREATE_PAYMENT_GATEWAY_CATALOG,
  type EggyCreateAdditionalDatabase,
  type EggyCreateAiPromptConfig,
  type EggyCreateCustomLayers,
  type EggyCreateDefaultTheme,
  type EggyCreateDistributionConfig,
  type EggyCreateNotificationSelection,
  type EggyCreatePaymentGatewayId,
  type EggyCreateSurfaceSelection,
  type ResolvedCustomDomainSubdomains
} from './eggy-preset-token.js'
import {
  buildDesignSystemMarkdown,
  buildNextJsBestPracticesMarkdown,
  buildShadcnInitCommand,
  buildVerifyDesignSystemScript,
  buildVerifyNextJsBestPracticesScript,
  projectHasBackend,
  projectHasWebFrontend,
  projectPublishesGitHubAction,
  projectPublishesGitHubApp,
  projectPublishesGitHubMarketplace,
  projectPublishesNpmPackage,
  validateProjectTypeInput,
  validateShadcnConfiguration,
  type EggyProjectType,
  type ShadcnTemplate,
  type ShadcnUiConfiguration
} from './shadcn-preset.js'

export type LicenseKind =
  | 'MIT'
  | 'Apache-2.0'
  | 'ISC'
  | 'BSD-3-Clause'
  | 'MPL-2.0'
  | 'GPL-3.0'
  | 'Unlicense'
  | 'none'

/**
 * GitOps automation mode:
 * - `actions`: GitHub Actions workflows (`eggy-token-setup` + `eggy-gitops`) live in the repository.
 * - `app`: governance is delivered by the hosted Eggy GitHub App (SaaS); no GitOps workflow files are generated.
 */
export type GitopsMode = 'actions' | 'app'

export interface InitialFilesOptions {
  localPath: string
  repoName: string
  description: string
  license: LicenseKind
  copyrightHolder: string
  year?: number
  customLicenseBody?: string
  /** Optional project type (e.g. `github-action` keeps `dist/` unignored for Marketplace JS Actions). */
  projectType?: EggyProjectType
  /** Write README.md locally (default: true). Disable when README.md is committed remotely via the GitHub API. */
  includeReadme?: boolean
  /** Preserve pre-existing files instead of overwriting (used when initializing `--dir .`). */
  preserveExisting?: boolean
}

export interface ScaffoldingOptions {
  localPath: string
  owner: string
  repoName: string
  description: string
  mainBranch: string
  devBranch: string
  releaseBranch?: string
  hotfixBranch?: string
  syncFloatingTags?: boolean
  isPublic?: boolean
  accountType?: 'personal' | 'organization'
  botReviewer?: string
  mode?: GitopsMode
  projectType?: EggyProjectType
  shadcn?: Partial<ShadcnUiConfiguration> & { presetToken?: string }
  backend?: Partial<BackendConfiguration>
  auth?: Partial<AuthFeatureConfiguration>
  email?: Partial<EmailFeatureConfiguration>
  monitoring?: Partial<MonitoringFeatureConfiguration>
  stack?: Partial<WorldClassStackConfiguration>
  reviewer?: Partial<ReviewerFeatureConfiguration>
  tester?: Partial<TesterFeatureConfiguration>
  merger?: Partial<MergerFeatureConfiguration>
  /** Optional internal GitHub bot account login to assign automated init issues to. */
  botAssignee?: string
  /** Optional multi-environment custom domains (`<domain>`, `stg.<domain>`, `hot.<domain>`, `dev.<domain>` or `<svc>-stg.<root>`). */
  domains?: {
    production?: string
    staging?: string
    hotfix?: string
    development?: string
  } | null
  eggyPresetToken?: string
  defaultTheme?: EggyCreateDefaultTheme
  additionalDatabases?: EggyCreateAdditionalDatabase[]
  domainSubdomains?: ResolvedCustomDomainSubdomains | null
  surfaces?: EggyCreateSurfaceSelection
  notifications?: EggyCreateNotificationSelection
  paymentGateways?: EggyCreatePaymentGatewayId[]
  aiPromptConfig?: EggyCreateAiPromptConfig
  customLayers?: EggyCreateCustomLayers
  distribution?: EggyCreateDistributionConfig
  /** Optional flag allowing Vercel/cloud preview deployments on `feat/*` PRs (default: false — deploys only dev, stg on release/*, and prod on main). */
  previewOnFeaturePrs?: boolean
  /** Optional flag deduplicating Vercel Git & GitHub Actions builds (default: false — keeps production-centric Vercel Git builds active). */
  vercelDedupeBuilds?: boolean
  /** Preserve pre-existing files instead of overwriting (used when initializing `--dir .`). */
  preserveExisting?: boolean
}

const PRE_COMMIT_HOOK_PATH = '.githooks/pre-commit'
const PRE_PUSH_HOOK_PATH = '.githooks/pre-push'
const PRE_MERGE_COMMIT_HOOK_PATH = '.githooks/pre-merge-commit'
const REFERENCE_TRANSACTION_HOOK_PATH = '.githooks/reference-transaction'
const POST_CHECKOUT_HOOK_PATH = '.githooks/post-checkout'
const POST_MERGE_HOOK_PATH = '.githooks/post-merge'

const SCAFFOLDING_PATHS = [
  '.editorconfig',
  '.gitattributes',
  'AGENTS.md',
  'CLAUDE.md',
  'GEMINI.md',
  'CODE_OF_CONDUCT.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'SUPPORT.md',
  'eggy/README.md',
  'eggy/GITFLOW_STRICT.md',
  'eggy/AI_AUTOPILOT.md',
  'eggy/PRODUCTION_READINESS.md',
  'eggy/SECRET_ENV_POLICY.md',
  'eggy/THIRD_PARTY_STACK.md',
  'eggy/FEATURES_SETUP.md',
  'eggy/scaffolding/integrations-blueprint.ts',
  'eggy/scaffolding/secret-env-policy.ts',
  'eggy/scaffolding/unit-and-ui.test.ts',
  'eggy/scaffolding/e2e.spec.ts',
  'eggy/scaffolding/playwright.config.ts',
  'scripts/verify-production-readiness.mjs',
  'scripts/verify-security.mjs',
  PRE_COMMIT_HOOK_PATH,
  PRE_PUSH_HOOK_PATH,
  PRE_MERGE_COMMIT_HOOK_PATH,
  REFERENCE_TRANSACTION_HOOK_PATH,
  POST_CHECKOUT_HOOK_PATH,
  POST_MERGE_HOOK_PATH,
  '.github/CODEOWNERS',
  '.github/ISSUE_TEMPLATE.md',
  '.github/PULL_REQUEST_TEMPLATE.md',
  '.github/copilot-instructions.md',
  '.github/dependabot.yml',
  '.github/release.yml',
  '.github/eggy.json',
  '.github/eggy-token-policy.json',
  '.github/workflows/ci.yml',
  '.github/workflows/codeql.yml',
  '.github/workflows/package.yml',
  '.github/workflows/issue.yml',
  '.github/workflows/pr.yml',
  '.github/workflows/release.yml'
] as const

const ACTIONS_ONLY_PATHS = new Set<string>([
  '.github/eggy-token-policy.json',
  '.github/workflows/issue.yml',
  '.github/workflows/pr.yml',
  '.github/workflows/release.yml'
])

/** List of scaffolding file paths generated for the given GitOps mode and project type. */
export function getScaffoldingPaths(
  mode: GitopsMode = 'actions',
  options?: {
    projectType?: EggyProjectType
    monorepo?: boolean
    shadcnTemplate?: ShadcnTemplate
    backendMonorepo?: boolean
    backendDatabase?: BackendDatabase
    backendOrm?: BackendOrm
    backendDeployment?: BackendDeploymentProvider
    authEnabled?: boolean
    emailProvider?: EmailProvider
    monitoringProvider?: MonitoringProvider
    hasStackEnv?: boolean
    reviewerProvider?: ReviewerProvider
    testerProvider?: TesterProvider
    mergerProvider?: MergerProvider
  }
): string[] {
  const base: string[] = SCAFFOLDING_PATHS.filter((p) => mode === 'actions' || !ACTIONS_ONLY_PATHS.has(p))
  const reviewerProvider = options?.reviewerProvider ?? 'coderabbit'
  const testerProvider = options?.testerProvider ?? 'codecov'
  const mergerProvider = options?.mergerProvider ?? 'builtin'
  const qaFiles: string[] = []
  if (reviewerProvider === 'coderabbit') {
    qaFiles.push('.coderabbit.yaml')
  }
  if (testerProvider === 'codecov') {
    qaFiles.push('codecov.yml')
  }
  if (mergerProvider === 'mergify') {
    qaFiles.push('.mergify.yml')
  }

  const projectType = options?.projectType ?? 'general'
  const hasWeb = projectHasWebFrontend(projectType)
  const hasBackend = projectHasBackend(projectType)
  const authEnabled = options?.authEnabled ?? createDefaultAuthFeatureConfiguration(projectType).enabled
  const emailProvider = options?.emailProvider ?? createDefaultEmailFeatureConfiguration(projectType).provider
  const monitoringProvider =
    options?.monitoringProvider ?? createDefaultMonitoringFeatureConfiguration(projectType).provider
  const defaultStack = createDefaultStackFeatureConfiguration(projectType)
  const hasStackEnv =
    options?.hasStackEnv ??
    (defaultStack.botProtection === 'turnstile' ||
      defaultStack.uptime === 'betterstack' ||
      defaultStack.analytics === 'posthog' ||
      defaultStack.analytics === 'plausible' ||
      defaultStack.cache === 'upstash-redis' ||
      defaultStack.queue !== 'none' ||
      defaultStack.billing !== 'none' ||
      defaultStack.storage === 'cloudflare-r2' ||
      defaultStack.storage === 'uploadthing')
  const hasFeatures =
    authEnabled || emailProvider !== 'none' || monitoringProvider !== 'none' || hasStackEnv
  if (!hasWeb && !hasBackend && !hasFeatures) {
    return [...base, ...qaFiles]
  }

  const extras: string[] = []
  const webMonorepo = options?.monorepo ?? true
  const backendMonorepo = options?.backendMonorepo ?? true
  const db = options?.backendDatabase ?? 'postgres'
  const orm = options?.backendOrm ?? 'prisma'
  const deployment = options?.backendDeployment ?? 'vercel'

  if (hasWeb) {
    extras.push(
      'eggy/DESIGN_SYSTEM.md',
      'eggy/FULLSTACK_APP_BLUEPRINT.md',
      'eggy/scaffolding/fullstack-ui-blocks.tsx',
      'scripts/verify-design-system.mjs'
    )
    if ((options?.shadcnTemplate ?? 'next') === 'next') {
      extras.push('eggy/NEXTJS_BEST_PRACTICES.md', 'scripts/verify-nextjs-best-practices.mjs')
    }
    if (webMonorepo) {
      extras.push('apps/web/AGENTS.md', 'packages/ui/AGENTS.md')
    }
  }
  if (hasBackend) {
    extras.push(
      'eggy/BACKEND_ARCHITECTURE.md',
      'scripts/verify-backend-architecture.mjs',
      'nest-cli.json',
      '.env.example'
    )
    if (backendMonorepo || (hasWeb && webMonorepo)) {
      extras.push('pnpm-workspace.yaml')
    }
    if (backendMonorepo) {
      extras.push('apps/api/AGENTS.md')
    }
    if (db !== 'none' && orm === 'prisma') {
      const prefix = backendMonorepo ? 'apps/api/' : ''
      extras.push(`${prefix}prisma/schema.prisma`, `${prefix}prisma.config.ts`)
    }
    if (deployment === 'vercel') {
      const prefix = backendMonorepo ? 'apps/api/' : ''
      extras.push(
        `${prefix}vercel.json`,
        '.github/workflows/vercel-deploy.yml',
        'eggy/VERCEL_INTEGRATIONS.md'
      )
    } else if (deployment === 'mau') {
      const prefix = backendMonorepo ? 'apps/api/' : ''
      extras.push(
        `${prefix}mau.json`,
        '.github/workflows/mau-deploy.yml',
        'eggy/NESTJS_MAU_DEPLOYMENT.md'
      )
    } else if (deployment === 'coolify') {
      extras.push(
        'Dockerfile',
        '.dockerignore',
        'coolify.compose.yaml',
        '.github/workflows/coolify-deploy.yml',
        'eggy/COOLIFY_SELF_HOSTING.md'
      )
    }
  }
  if (hasFeatures && !hasBackend) {
    extras.push('.env.example')
  }
  if (hasFeatures) {
    extras.push(
      'scripts/provision-auth-mfa.mjs',
      'scripts/provision-oauth.mjs',
      'scripts/provision-messaging.mjs',
      'scripts/provision-notifications.mjs'
    )
  }
  return [...base, ...qaFiles, ...extras]
}

/**
 * POSIX `pre-commit` hook (enabled via `git config core.hooksPath .githooks`) that:
 * - blocks direct commits on protected branches (main, dev, hotfix), and
 * - blocks staged private keys, common provider tokens, and sensitive files.
 */
export function renderPreCommitHook(protectedBranches: string[]): string {
  const safeBranches = [
    ...new Set(
      protectedBranches
        .map((b) =>
          String(b ?? '')
            .trim()
            .replace(/\/v\*$/, '')
            .replace(/\/\*$/, '')
            .replace(/\/+$/, '')
        )
        .filter((b) => Boolean(b) && b.toLowerCase() !== 'none' && /^[A-Za-z0-9._/-]+$/.test(b))
    )
  ]
  return `#!/bin/sh
# Eggy pre-commit guard (generated by eggy-cli).
# Blocks direct commits on protected branches, non-fix/* branches targeting release/* or hotfix/*, staged secrets, and Trojan Source characters.
set -eu

branch=$(git symbolic-ref --quiet --short HEAD 2>/dev/null || echo "")
case "$branch" in
  release|release/*)
    echo "eggy: direct commits to '$branch' are blocked. '$branch' strictly accepts non-breaking 'fix/*' bug-fix tasks only ('eggy task fix \\"<title>\\" --release'); for any non-fix task, run 'eggy task <type> \\"<title>\\"' to create an Issue and branch from 'dev'." >&2
    exit 1
    ;;
  hotfix|hotfix/*)
    echo "eggy: direct commits to '$branch' are blocked. '$branch' strictly accepts non-breaking 'fix/*' bug-fix tasks only ('eggy task fix \\"<title>\\" --hotfix'); for any non-fix task, run 'eggy task <type> \\"<title>\\"' to create an Issue and branch from 'dev'." >&2
    exit 1
    ;;
esac
for protected in ${safeBranches.join(' ')}; do
  case "$branch" in
    "$protected"|"$protected"/*)
      echo "eggy: direct commits to '$branch' are blocked. Run 'eggy task <type> \\"<title>\\"' to create a linked GitHub Issue and work branch from 'dev'." >&2
      exit 1
      ;;
  esac
done
if [ -n "$branch" ]; then
  eggy_base=$(git config --get "branch.$branch.eggyBase" 2>/dev/null || echo "")
  case "$eggy_base" in
    release|release/*|hotfix|hotfix/*)
      case "$branch" in
        fix/?*) ;;
        *)
          echo "eggy: branch '$branch' targets '$eggy_base', which strictly accepts non-breaking 'fix/*' branches only. Run 'eggy task <type> \\"<title>\\" --carry' to create a linked Issue and branch from 'dev'." >&2
          exit 1
          ;;
      esac
      ;;
  esac
fi

added_lines=$(git -c core.quotePath=false diff --cached --no-ext-diff --no-color -U0 --diff-filter=ACMRT | awk '/^@@ /{h=1;next} /^diff --git /{h=0} h && /^\\+/{print substr($0,2)}' || true)

secret_pattern='(-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|"private_key"[[:space:]]*:[[:space:]]*"-----BEGIN|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}|eggy_cli_[A-Za-z0-9_-]{20,}|tskey-(auth|client)-[A-Za-z0-9_-]{10,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|https://hooks\\.slack\\.com/services/T[A-Z0-9]{8,}/B[A-Z0-9]{8,}/[A-Za-z0-9]{16,}|(sk|rk)_live_[A-Za-z0-9]{20,}|(^|[^[:alnum:]_])re_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}|sk-(proj|svcacct)-[A-Za-z0-9_-]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|npm_[A-Za-z0-9]{36}|sbp_[a-f0-9]{40}|_authToken[[:space:]]*=[[:space:]]*[^$<{[:space:]][^[:space:]]*)'
if [ -n "$added_lines" ] && printf '%s\\n' "$added_lines" | grep -Eq "$secret_pattern"; then
  echo "eggy: potential secret or credential detected in staged changes. Remove it before committing." >&2
  exit 1
fi

if [ -n "$added_lines" ] && command -v node >/dev/null 2>&1; then
  if ! printf '%s\\n' "$added_lines" | node -e 'let d="";process.stdin.on("data",c=>d+=c);process.stdin.on("end",()=>{if(/[\\u202A-\\u202E\\u2066-\\u2069]/.test(d))process.exit(1)})'; then
    echo "eggy: bidirectional Unicode control characters (Trojan Source CVE-2021-42574) detected in staged changes." >&2
    exit 1
  fi
fi

git_diff_rc=0
git diff --cached --quiet --diff-filter=ACMRT -- || git_diff_rc=$?
if [ "$git_diff_rc" -gt 1 ]; then
  echo "eggy: unable to inspect staged files." >&2
  exit 1
fi
if [ "$git_diff_rc" -eq 1 ]; then
  if command -v node >/dev/null 2>&1; then
    if ! git diff --cached -z --name-only --diff-filter=ACMRT | node -e 'const fs=require("node:fs"),path=require("node:path");const normSep=(p)=>process.platform==="win32"?p.replace(/\\\\/g,"/"):p;const parseVal=(raw)=>{const s=String(raw||"").trim();if(!s)return"";const q=s[0];if(q==="\\x60"){console.error("eggy: refusing commit because BACKOFFICE_STAFF_STORE_PATH in .env* must not use backtick quotes; configure a plain, single-quoted, or double-quoted literal path.");process.exit(1);}if(q==="\\""){let end=-1;for(let i=1;i<s.length;i+=1){if(s[i]==="\\\\"){i+=1;continue;}if(s[i]==="\\""){end=i;break;}}if(end>0){const rest=s.slice(end+1).trim();if(!rest||rest.startsWith("#")){const inner=s.slice(1,end);let out="";for(let i=0;i<inner.length;i+=1){if(inner[i]==="$"){console.error("eggy: refusing commit because BACKOFFICE_STAFF_STORE_PATH in .env* contains unescaped $ variable expansion; configure a literal path or escape \\\\$.");process.exit(1);}if(inner[i]==="\\\\"&&i+1<inner.length){const nx=inner[i+1];if(nx==="$"){out+="$";i+=1;continue;}if(nx==="n"||nx==="r"){console.error("eggy: refusing commit because BACKOFFICE_STAFF_STORE_PATH in .env* must not contain line-break escape sequences.");process.exit(1);}out+="\\\\"+nx;i+=1;continue;}out+=inner[i];}return out.trim();}}}let val=s;if(q==="\\x27"){const end=s.indexOf("\\x27",1);if(end>0){const rest=s.slice(end+1).trim();val=(!rest||rest.startsWith("#"))?s.slice(1,end).trim():s.replace(/^["\\x27]|["\\x27]$/g,"").trim();}else{val=s.replace(/^["\\x27]|["\\x27]$/g,"").trim();}}else if(q==="\\""){val=s.replace(/^["\\x27]|["\\x27]$/g,"").trim();}else{const hi=s.indexOf("#");if(hi>=0)val=s.slice(0,hi).trim();}let out="";for(let i=0;i<val.length;i+=1){if(val[i]==="$"){let bs=0;while(i-1-bs>=0&&val[i-1-bs]==="\\\\")bs+=1;if(bs%2===0){console.error("eggy: refusing commit because BACKOFFICE_STAFF_STORE_PATH in .env* contains unescaped $ variable expansion; configure a literal path or escape \\\\$.");process.exit(1);}out=out.slice(0,-1)+"$";continue;}out+=val[i];}return out;};const resolveReal=(p)=>{let cur=path.resolve(p);const tail=[];while(!fs.existsSync(cur)){const parent=path.dirname(cur);if(parent===cur)break;tail.unshift(path.basename(cur));cur=parent;}const realBase=fs.existsSync(cur)?fs.realpathSync(cur):cur;return tail.length?path.join(realBase,...tail):realBase;};const staged=fs.readFileSync(0,"utf8").split("\\0").filter(Boolean);if(!staged.length){console.error("eggy: unable to read staged file list.");process.exit(1);}const sensRe=/^(\\.env[^/]*|[^/]+\\.env|\\.dev\\.vars|master\\.key|\\.netrc|\\.pypirc|\\.git-credentials|\\.htpasswd|kubeconfig|\\.eggy-local-session\\.enc|\\.eggy-backoffice-staff\\.json(\\.[^/]+)?|\\.eggy-platform-telemetry\\.json|(credentials|auth)\\.json|[^/]*(service-account|firebase-adminsdk)[^/]*\\.json|[^/]*\\.(pem|key|p8|p12|pfx|keystore|jks|kdbx|ovpn|ppk|tfstate)|[^/]*\\.tfstate\\.backup|id_(rsa|dsa|ed25519|ed25519_sk|ecdsa|ecdsa_sk))$/i;const allowRe=/^(\\.env([._-][^/]+)?|[^/]+\\.env)\\.(example|sample|template)$/i;const badSens=staged.filter((f)=>{const n=normSep(f);const base=n.slice(n.lastIndexOf("/")+1);return sensRe.test(base)&&!allowRe.test(base);});if(badSens.length){process.stderr.write("eggy: refusing to commit sensitive files:\\n"+badSens.join("\\n")+"\\n");process.exit(1);}const root=process.cwd(),realRoot=resolveReal(root),rels=new Set();const addLiteral=(v)=>{const rawStr=String(v||"");if(/[\\r\\n]/.test(rawStr)){console.error("eggy: refusing commit because BACKOFFICE_STAFF_STORE_PATH contains a line break.");process.exit(1);}const t=rawStr.trim();if(!t)return;const absLex=path.resolve(root,t);const cands=[path.join(resolveReal(path.dirname(absLex)),path.basename(absLex)),resolveReal(absLex)];for(const cand of cands){const r=normSep(path.relative(realRoot,cand));if(r===""||r==="."){console.error("eggy: refusing commit because BACKOFFICE_STAFF_STORE_PATH resolves to repository root.");process.exit(1);}if(r!==".."&&!r.startsWith("../")&&!path.isAbsolute(r))rels.add(r);}};addLiteral(process.env.BACKOFFICE_STAFF_STORE_PATH);for(const f of [".env",".env.local",".env.development",".env.development.local",".env.production",".env.production.local","apps/backoffice/.env","apps/backoffice/.env.local","apps/backoffice/.env.development","apps/backoffice/.env.development.local","apps/backoffice/.env.production","apps/backoffice/.env.production.local"]){const p=path.join(root,f);if(!fs.existsSync(p))continue;for(const line of fs.readFileSync(p,"utf8").split(/\\r?\\n/)){const s=line.trim();if(!s||s.startsWith("#"))continue;const m=/^(?:export\\s+)?BACKOFFICE_STAFF_STORE_PATH\\s*=\\s*(.*)$/.exec(s);if(m)addLiteral(parseVal(m[1]));}}if(rels.size===0)process.exit(0);const hits=staged.filter((f)=>{const n=normSep(f);for(const c of rels){if(n===c||(n.startsWith(c+".")&&!n.slice(c.length+1).includes("/")))return true;}return false;});if(hits.length){process.stderr.write("eggy: refusing to commit configured BACKOFFICE_STAFF_STORE_PATH or sidecar files:\\n"+hits.join("\\n")+"\\n");process.exit(1);}'; then
      exit 1
    fi
  else
    if [ -z "$(git diff --cached -z --name-only --diff-filter=ACMRT | tr -d '\\000' | head -c 1)" ]; then
      echo "eggy: unable to read staged file list." >&2
      exit 1
    fi
    if ! git diff --cached -z --name-only --diff-filter=ACMRT | xargs -0 sh -c '
      bad=""
      for sf in "$@"; do
        [ -z "$sf" ] && continue
        base_sf="\${sf##*/}"
        flat_base=$(printf "%s" "$base_sf" | tr "\\r\\n" "__")
        if printf "%s\\n" "$flat_base" | grep -Eiq "^(\\.env[^/]*|[^/]+\\.env|\\.dev\\.vars|master\\.key|\\.netrc|\\.pypirc|\\.git-credentials|\\.htpasswd|kubeconfig|\\.eggy-local-session\\.enc|\\.eggy-backoffice-staff\\.json(\\.[^/]+)?|\\.eggy-platform-telemetry\\.json|(credentials|auth)\\.json|[^/]*(service-account|firebase-adminsdk)[^/]*\\.json|[^/]*\\.(pem|key|p8|p12|pfx|keystore|jks|kdbx|ovpn|ppk|tfstate)|[^/]*\\.tfstate\\.backup|id_(rsa|dsa|ed25519|ed25519_sk|ecdsa|ecdsa_sk))$" && ! printf "%s\\n" "$flat_base" | grep -Eiq "^(\\.env([._-][^/]+)?|[^/]+\\.env)\\.(example|sample|template)$"; then
          bad="\${bad}\${bad:+
}\${sf}"
        fi
      done
      if [ -n "$bad" ]; then
        echo "eggy: refusing to commit sensitive files:" >&2
        printf "%s\\n" "$bad" >&2
        exit 255
      fi
    ' sh; then
      exit 1
    fi
    repo_logical=$(pwd -L 2>/dev/null || pwd)
    repo_physical=$(pwd -P 2>/dev/null || pwd)
    git_top=$(git rev-parse --show-toplevel 2>/dev/null || printf '%s' "$repo_physical")
    if [ -z "$repo_physical" ]; then
      echo "eggy: unable to resolve repository root while checking BACKOFFICE_STAFF_STORE_PATH." >&2
      exit 1
    fi
    parse_bo_env_val() {
      parsed_v=$(printf '%s\\n' "$1" | tr -d '\\r' | awk -v sq="'" '
        function trim(v) { sub(/^[[:space:]]+/, "", v); sub(/[[:space:]]+$/, "", v); return v }
        function strip_edge_quotes(v,   fc, lc) { fc = substr(v, 1, 1); if (fc == "\\"" || fc == sq) v = substr(v, 2); lc = (length(v) > 0) ? substr(v, length(v), 1) : ""; if (lc == "\\"" || lc == sq) v = substr(v, 1, length(v) - 1); return trim(v) }
        {
          s = trim($0);
          if (s == "") { printf ""; exit 0 }
          q = substr(s, 1, 1);
          if (q == "\\140") { exit 4 }
          if (q == "\\"") {
            endq = 0; n = length(s);
            for (i = 2; i <= n; i++) {
              c = substr(s, i, 1);
              if (c == "\\\\") { i++; continue }
              if (c == "\\"") { endq = i; break }
            }
            if (endq > 0) {
              rest = trim(substr(s, endq + 1));
              if (rest == "" || substr(rest, 1, 1) == "#") {
                inner = substr(s, 2, endq - 2);
                out = ""; m = length(inner);
                for (i = 1; i <= m; i++) {
                  c = substr(inner, i, 1);
                  if (c == "$") { exit 2 }
                  if (c == "\\\\" && i < m) {
                    nx = substr(inner, i + 1, 1);
                    if (nx == "$") { out = out "$"; i++; continue }
                    if (nx == "n" || nx == "r") { exit 3 }
                    out = out "\\\\" nx;
                    i++;
                    continue;
                  }
                  out = out c;
                }
                printf "%s", trim(out);
                exit 0;
              }
            }
          }
          plain = s;
          if (q == sq) {
            rest_s = substr(s, 2);
            idx = index(rest_s, sq);
            if (idx > 0) {
              after = trim(substr(rest_s, idx + 1));
              plain = (after == "" || substr(after, 1, 1) == "#") ? trim(substr(rest_s, 1, idx - 1)) : strip_edge_quotes(s);
            } else {
              plain = strip_edge_quotes(s);
            }
          } else if (q == "\\"") {
            plain = strip_edge_quotes(s);
          } else {
            h = index(s, "#");
            plain = (h > 0) ? trim(substr(s, 1, h - 1)) : s;
          }
          out = ""; m = length(plain);
          for (i = 1; i <= m; i++) {
            c = substr(plain, i, 1);
            if (c == "$") {
              bs = 0; j = i - 1;
              while (j >= 1 && substr(plain, j, 1) == "\\\\") { bs++; j-- }
              if (bs % 2 == 0) { exit 2 }
              out = substr(out, 1, length(out) - 1) "$";
            } else {
              out = out c;
            }
          }
          printf "%s", out;
        }
      ') || {
        awk_rc=$?
        if [ "$awk_rc" -eq 3 ]; then
          echo "eggy: refusing commit because BACKOFFICE_STAFF_STORE_PATH in .env* must not contain line-break escape sequences." >&2
        elif [ "$awk_rc" -eq 4 ]; then
          echo "eggy: refusing commit because BACKOFFICE_STAFF_STORE_PATH in .env* must not use backtick quotes; configure a plain, single-quoted, or double-quoted literal path." >&2
        else
          echo "eggy: refusing commit because BACKOFFICE_STAFF_STORE_PATH in .env* contains unescaped '$' variable expansion; configure a literal path or escape '\\\\$'." >&2
        fi
        return 1
      }
      printf '%s' "$parsed_v"
    }
    normalize_phys_abs() {
      np_in="$1"
      np_norm=""
      np_old_ifs="$IFS"
      IFS='/'
      set -f
      for np_seg in $np_in; do
        case "$np_seg" in
          ""|".") continue ;;
          "..")
            case "$np_norm" in
              ""|"/") np_norm="" ;;
              */*) np_norm="\${np_norm%/*}" ;;
              *) np_norm="" ;;
            esac
            ;;
          *) np_norm="$np_norm/$np_seg" ;;
        esac
      done
      set +f
      IFS="$np_old_ifs"
      [ -z "$np_norm" ] && np_norm="/"
      np_probe="$np_norm"
      np_tail=""
      while [ -n "$np_probe" ] && [ "$np_probe" != "/" ] && [ ! -d "$np_probe" ]; do
        np_base="\${np_probe##*/}"
        if [ -n "$np_tail" ]; then
          np_tail="$np_base/$np_tail"
        else
          np_tail="$np_base"
        fi
        np_probe="\${np_probe%/*}"
        [ -z "$np_probe" ] && np_probe="/"
      done
      if [ -d "$np_probe" ]; then
        np_phys=$(cd "$np_probe" 2>/dev/null && pwd -P || echo "")
        if [ -z "$np_phys" ]; then
          return 1
        fi
        if [ -n "$np_tail" ]; then
          np_norm="\${np_phys%/}/$np_tail"
        else
          np_norm="$np_phys"
        fi
      fi
      printf '%s' "$np_norm"
    }
    check_abs_against_staged() {
      chk_abs="$1"
      if [ "$chk_abs" = "$repo_physical" ]; then
        echo "eggy: refusing commit because BACKOFFICE_STAFF_STORE_PATH resolves to repository root." >&2
        exit 1
      fi
      case "$chk_abs" in
        "$repo_physical"/*)
          rel_cfg="\${chk_abs#"$repo_physical/"}"
          if ! git diff --cached -z --name-only --diff-filter=ACMRT | REL_CFG="$rel_cfg" xargs -0 sh -c '
            rcfg="$REL_CFG"
            for sf in "$@"; do
              [ -z "$sf" ] && continue
              case "$sf" in
                "$rcfg"|"$rcfg".*)
                  suffix="\${sf#"$rcfg".}"
                  if [ "$sf" = "$rcfg" ] || [ "\${suffix#*/}" = "$suffix" ]; then
                    echo "eggy: refusing to commit configured BACKOFFICE_STAFF_STORE_PATH or sidecar files:" >&2
                    printf "%s\\n" "$sf" >&2
                    exit 255
                  fi
                  ;;
              esac
            done
          ' sh; then
            exit 1
          fi
          ;;
      esac
    }
    cfg_paths=""
    env_cfg_val=$(printf '%s' "\${BACKOFFICE_STAFF_STORE_PATH:-}" | tr -d '\\r' | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')
    [ -n "$env_cfg_val" ] && cfg_paths="$env_cfg_val"
    for envf in .env .env.local .env.development .env.development.local .env.production .env.production.local apps/backoffice/.env apps/backoffice/.env.local apps/backoffice/.env.development apps/backoffice/.env.development.local apps/backoffice/.env.production apps/backoffice/.env.production.local; do
      if [ -e "$envf" ] && [ ! -r "$envf" ]; then
        echo "eggy: unable to read '$envf' while verifying BACKOFFICE_STAFF_STORE_PATH." >&2
        exit 1
      fi
      if [ -f "$envf" ]; then
        matched_lines=$(grep -E '^[[:space:]]*(export[[:space:]]+)?BACKOFFICE_STAFF_STORE_PATH[[:space:]]*=' "$envf" || true)
        if [ -n "$matched_lines" ]; then
          while IFS= read -r env_line; do
            [ -z "$env_line" ] && continue
            val=$(parse_bo_env_val "\${env_line#*=}") || exit 1
            [ -n "$val" ] && cfg_paths="$cfg_paths
$val"
          done <<EOF
$matched_lines
EOF
        fi
      fi
    done
    while IFS= read -r cfg_p; do
      cfg_p=$(printf '%s' "$cfg_p" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')
      [ -z "$cfg_p" ] && continue
      case "$cfg_p" in
        "$repo_logical"/*) abs_p="$repo_physical/\${cfg_p#"$repo_logical/"}" ;;
        "$git_top"/*) abs_p="$repo_physical/\${cfg_p#"$git_top/"}" ;;
        /*) abs_p="$cfg_p" ;;
        *) abs_p="$repo_physical/$cfg_p" ;;
      esac
      link_norm_abs=$(normalize_phys_abs "$abs_p") || {
        echo "eggy: unable to resolve configured BACKOFFICE_STAFF_STORE_PATH '$cfg_p' safely." >&2
        exit 1
      }
      check_abs_against_staged "$link_norm_abs"
      cur_sym="$link_norm_abs"
      sym_hop=0
      while [ -L "$cur_sym" ]; do
        sym_hop=$((sym_hop + 1))
        if [ "$sym_hop" -gt 40 ]; then
          echo "eggy: unable to resolve symlinked BACKOFFICE_STAFF_STORE_PATH '$cfg_p' (too many symlink levels)." >&2
          exit 1
        fi
        link_dest=$(readlink "$cur_sym" 2>/dev/null || echo "")
        if [ -z "$link_dest" ]; then
          echo "eggy: unable to resolve symlinked BACKOFFICE_STAFF_STORE_PATH '$cfg_p' safely." >&2
          exit 1
        fi
        case "$link_dest" in
          /*) next_sym="$link_dest" ;;
          *)
            sym_parent="\${cur_sym%/*}"
            [ -z "$sym_parent" ] && sym_parent="/"
            phys_sym_parent=$(cd "$sym_parent" 2>/dev/null && pwd -P || echo "")
            if [ -z "$phys_sym_parent" ]; then
              echo "eggy: unable to resolve symlinked BACKOFFICE_STAFF_STORE_PATH '$cfg_p' safely." >&2
              exit 1
            fi
            next_sym="\${phys_sym_parent%/}/$link_dest"
            ;;
        esac
        cur_sym=$(normalize_phys_abs "$next_sym") || {
          echo "eggy: unable to resolve symlinked BACKOFFICE_STAFF_STORE_PATH '$cfg_p' safely." >&2
          exit 1
        }
      done
      if [ "$cur_sym" != "$link_norm_abs" ]; then
        check_abs_against_staged "$cur_sym"
      fi
    done <<EOF
$cfg_paths
EOF
  fi
fi

if [ "\${EGGY_VERIFIERS_ALREADY_RAN:-0}" != "1" ]; then
  if [ -f "scripts/verify-security.mjs" ] && command -v node >/dev/null 2>&1; then
    node scripts/verify-security.mjs
  fi

  if [ -f "scripts/verify-design-system.mjs" ] && command -v node >/dev/null 2>&1; then
    node scripts/verify-design-system.mjs
  fi

  if [ -f "scripts/verify-nextjs-best-practices.mjs" ] && command -v node >/dev/null 2>&1; then
    node scripts/verify-nextjs-best-practices.mjs
  fi

  if [ -f "scripts/verify-backend-architecture.mjs" ] && command -v node >/dev/null 2>&1; then
    node scripts/verify-backend-architecture.mjs
  fi

  if [ -f "scripts/verify-production-readiness.mjs" ] && command -v node >/dev/null 2>&1; then
    node scripts/verify-production-readiness.mjs
  fi

  if [ -f "scripts/verify-marketplace-readiness.mjs" ] && command -v node >/dev/null 2>&1; then
    node scripts/verify-marketplace-readiness.mjs
  fi
fi

exit 0
`
}

export function renderPrePushHook(protectedBranches: string[]): string {
  const safeBranches = protectedBranches.filter((b) => /^[A-Za-z0-9._/-]+$/.test(b))
  return `#!/bin/sh
# Eggy pre-push guard (generated by eggy-cli).
# Protects '${safeBranches.join(' ')}', 'release/*', 'hotfix/*', and release/floating tags ('v[0-9]*') from direct pushes, even on GitHub Free private repositories.
set -eu

while read -r local_ref local_sha remote_ref remote_sha; do
  [ -z "$remote_ref" ] && continue
  case "$remote_ref" in
    refs/tags/v[0-9]*)
      echo "eggy: direct push or overwrite of release tag '$remote_ref' is blocked. Release tags are published exclusively via 'eggy production' / GitHub Release CI." >&2
      exit 1
      ;;
  esac
  # Allow remote ref cleanup (all-zero local_sha) for ephemeral release/work branches; guard non-delete pushes to protected branches
  case "$local_sha" in
    *[!0]*) ;;
    *) continue ;;
  esac
  for protected in ${safeBranches.join(' ')}; do
    case "$remote_ref" in
      "refs/heads/$protected"|"refs/heads/$protected"/*)
        echo "eggy: direct push to protected branch '\${remote_ref#refs/heads/}' is blocked. Push a work branch (<type>/<slug>) via 'eggy push' or cut releases via 'eggy release'." >&2
        exit 1
        ;;
    esac
  done
  case "$remote_ref" in
    refs/heads/release/*)
      echo "eggy: direct push to ephemeral release branch '\${remote_ref#refs/heads/}' is blocked. Run 'eggy task fix \\"<title>\\" --release' or 'eggy release' instead." >&2
      exit 1
      ;;
    refs/heads/hotfix/*)
      echo "eggy: direct push to ephemeral hotfix branch '\${remote_ref#refs/heads/}' is blocked. Run 'eggy hotfix \\"<title>\\"' or 'eggy task fix \\"<title>\\" --hotfix' instead." >&2
      exit 1
      ;;
  esac
done

exit 0
`
}

function normalizeLockedHookBranches(
  devBranch = 'dev',
  extraBranches: Array<string | null | undefined> = ['hotfix']
): string[] {
  const candidates = [devBranch, ...extraBranches]
    .map((b) =>
      String(b ?? '')
        .trim()
        .replace(/\/v\*$/, '')
        .replace(/\/\*$/, '')
        .replace(/\/+$/, '')
    )
    .filter((b) => Boolean(b) && b.toLowerCase() !== 'none')
  for (const name of candidates) {
    if (!/^[A-Za-z0-9._/-]+$/.test(name)) {
      throw new Error(`Invalid locked branch for Git hook: '${name}'.`)
    }
  }
  return [...new Set(candidates)]
}

export function renderPreMergeCommitHook(
  devBranch = 'dev',
  extraBranches: Array<string | null | undefined> = ['hotfix']
): string {
  const lockedList = normalizeLockedHookBranches(devBranch, extraBranches).join(' ')
  return `#!/bin/sh
# Eggy pre-merge-commit guard (locks local '${lockedList}' branch(es) against merges from anywhere).
set -eu

branch=$(git symbolic-ref --quiet --short HEAD 2>/dev/null || echo "")
for locked in ${lockedList}; do
  case "$branch" in
    "$locked"|"$locked"/*)
      git reset --merge >/dev/null 2>&1 || true
      echo "eggy: local merges into '$branch' are locked and rejected. Push your work branch and merge via remote Pull Request ('eggy push')." >&2
      exit 1
      ;;
  esac
done

exit 0
`
}

export function renderReferenceTransactionHook(
  devBranch = 'dev',
  extraBranches: Array<string | null | undefined> = ['hotfix']
): string {
  const lockedList = normalizeLockedHookBranches(devBranch, extraBranches).join(' ')
  return `#!/bin/sh
# Eggy reference-transaction guard (locks local '${lockedList}' branch(es) against fast-forward, non-fast-forward, and --no-verify merges from anywhere; allows only atomic/fast-forward sync from 'origin/<branch>').
set -eu

if [ "\${1:-}" != "prepared" ]; then
  exit 0
fi

tx_lines=$(cat)
if [ -z "$tx_lines" ]; then
  exit 0
fi

resolve_expected_origin_sha() {
  target_branch="$1"
  in_tx_sha=$(printf '%s\\n' "$tx_lines" | awk -v r="refs/remotes/origin/$target_branch" '$3 == r { val = $2 } END { if (val != "") print val }')
  if [ -n "$in_tx_sha" ]; then
    case "$in_tx_sha" in
      *[!0]*) printf '%s\\n' "$in_tx_sha"; return 0 ;;
    esac
  fi
  git rev-parse --verify --quiet "refs/remotes/origin/$target_branch" 2>/dev/null || echo ""
}

while read -r old_val new_val ref_name; do
  [ -z "$ref_name" ] && continue
  for locked in ${lockedList}; do
    case "$ref_name" in
      "refs/heads/$locked"|"refs/heads/$locked"/*)
        locked_short="\${ref_name#refs/heads/}"
        case "$old_val" in
          ""|*[!0]*) ;;
          *) continue ;;
        esac
        case "$new_val" in
          ""|*[!0]*) ;;
          *) continue ;;
        esac
        if [ "$old_val" = "$new_val" ]; then
          continue
        fi
        origin_sha=$(resolve_expected_origin_sha "$locked_short")
        if [ -z "$origin_sha" ] || [ "$new_val" != "$origin_sha" ]; then
          echo "eggy: local branch '$locked_short' is locked — rejecting local merge/update (only fast-forward sync from 'origin/$locked_short' is permitted; merge exclusively via remote Pull Request / 'eggy push')." >&2
          exit 1
        fi
        ;;
    esac
  done
done <<EOF
$tx_lines
EOF

exit 0
`
}

export function renderPostCheckoutHook(
  mainBranch = 'main',
  devBranch = 'dev'
): string {
  const safeMain = /^[A-Za-z0-9._/-]+$/.test(mainBranch) ? mainBranch : 'main'
  const safeDev = /^[A-Za-z0-9._/-]+$/.test(devBranch) ? devBranch : 'dev'
  return `#!/bin/sh
# Eggy read-only post-checkout hygiene notice (generated by eggy-cli).
# Zero mutations, zero network calls; skips internal Eggy CLI subprocesses, file checkouts, clones, and rebases.
set -eu

if [ "\${EGGY_INTERNAL_GIT_OP:-0}" = "1" ]; then
  exit 0
fi

# Skip file checkouts ($3 = 0) and initial clones ($1 = all-zero SHA)
if [ "\${3:-1}" = "0" ]; then
  exit 0
fi
case "\${1:-}" in
  0000000000000000000000000000000000000000|0000000000000000000000000000000000000000000000000000000000000000)
    exit 0
    ;;
esac

git_dir=$(git rev-parse --git-dir 2>/dev/null || echo ".git")
if [ -d "$git_dir/rebase-merge" ] || [ -d "$git_dir/rebase-apply" ] || [ -f "$git_dir/CHERRY_PICK_HEAD" ] || [ -f "$git_dir/BISECT_LOG" ]; then
  exit 0
fi

if git rev-parse --verify --quiet refs/stash >/dev/null 2>&1; then
  pending_auto_stashes=$(git stash list 2>/dev/null | grep -Ei '(eggy:.*auto-stash|eggy-commit-post-sync|eggy-create-auto-stash)' | grep -Eiv '\\[no-carry\\]|\\(no-carry\\)' | wc -l | tr -d '[:space:]' || echo "0")
  if [ "\${pending_auto_stashes:-0}" -gt 0 ] 2>/dev/null; then
    echo "eggy: notice: \${pending_auto_stashes} unapplied Eggy auto-stash entry found in 'git stash list' (run 'eggy stash list' or 'eggy sync --clean')." >&2
  fi
fi

branch=$(git symbolic-ref --quiet --short HEAD 2>/dev/null || echo "")
if [ -n "$branch" ]; then
  case "$branch" in
    "${safeMain}"|"${safeDev}"|release|release/*|hotfix|hotfix/*|chore/dependabot|chore/sync-*)
      ;;
    *)
      if ! git show-ref --verify --quiet "refs/remotes/origin/$branch" 2>/dev/null; then
        linked_issue=$(git config --get "branch.$branch.eggyIssue" 2>/dev/null || echo "")
        if [ -z "$linked_issue" ]; then
          echo "eggy: warning: local branch '$branch' was created outside 'eggy task' without a linked GitHub Issue. Run 'eggy task <type> \\"<title>\\" --carry' to create a governed 1:1 Issue + remote branch." >&2
        fi
      fi
      ;;
  esac
fi

exit 0
`
}

export function renderPostMergeHook(
  mainBranch = 'main',
  devBranch = 'dev'
): string {
  const safeMain = /^[A-Za-z0-9._/-]+$/.test(mainBranch) ? mainBranch : 'main'
  const safeDev = /^[A-Za-z0-9._/-]+$/.test(devBranch) ? devBranch : 'dev'
  return `#!/bin/sh
# Eggy read-only post-merge hygiene notice (generated by eggy-cli; standing branches: '${safeMain}', '${safeDev}').
# Zero mutations, zero network calls; skips internal Eggy CLI subprocesses.
set -eu

if [ "\${EGGY_INTERNAL_GIT_OP:-0}" = "1" ]; then
  exit 0
fi

if git rev-parse --verify --quiet refs/stash >/dev/null 2>&1; then
  pending_auto_stashes=$(git stash list 2>/dev/null | grep -Ei '(eggy:.*auto-stash|eggy-commit-post-sync|eggy-create-auto-stash)' | grep -Eiv '\\[no-carry\\]|\\(no-carry\\)' | wc -l | tr -d '[:space:]' || echo "0")
  if [ "\${pending_auto_stashes:-0}" -gt 0 ] 2>/dev/null; then
    echo "eggy: notice: \${pending_auto_stashes} unapplied Eggy auto-stash entry found in 'git stash list' (run 'eggy stash list' or 'eggy sync --clean')." >&2
  fi
fi

exit 0
`
}

const CHECKOUT_REF = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1'
const PNPM_SETUP_REF = 'pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1'
const SETUP_NODE_REF = 'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0'
const ATTEST_REF = 'actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6 # v4.2.2'
const CODECOV_REF = 'codecov/codecov-action@303a32d7a59b442fa8d48b6a1cc6825c09c847a5 # v7.1.1'
const DEPENDENCY_REVIEW_REF =
  'actions/dependency-review-action@bbc44d14a204704ccc493733616cd1e93a0321ec # v5.0.1'
const CODEQL_INIT_REF = 'github/codeql-action/init@536ab0cf61cdc964bbc218ac93b5274e7c297b2c # v4.39.7'
const CODEQL_ANALYZE_REF =
  'github/codeql-action/analyze@536ab0cf61cdc964bbc218ac93b5274e7c297b2c # v4.39.7'
const GITOPS_REF = 'eggysh/gitops@0a504bc5e8cd0aa22ffb123ac166526c53a4fa72 # v0.5.1'

export function buildProductionReadinessMarkdown(options: {
  repoName: string
  mainBranch: string
  devBranch: string
  dependabotTargetBranch?: string
  projectType?: EggyProjectType
}): string {
  const dependabotTarget = options.dependabotTargetBranch?.trim() || options.devBranch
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

This document defines the **immutable, zero-exception GitHub Supply-Chain, Repository Governance, Security, Observability, and Production Readiness specification** for **${options.repoName}**. Every AI coding agent and human contributor **MUST** obey every rule in this specification and pass both \`node scripts/verify-security.mjs\` and \`node scripts/verify-production-readiness.mjs\` (\`pnpm check:security\`), \`eslint --max-warnings=0\` (\`pnpm lint\`), and **100% automated test coverage** (zero untested code across unit tests, integration tests, E2E tests, and UI component tests for every UI component).

---

## 1. GitHub Repository & Actions Best Practices

1. **40-Char Commit SHA Pinning (\`uses: owner/repo@<40-hex-sha> # vX.Y.Z\`):**
   - Every external GitHub Action in \`.github/workflows/*.yml\` **MUST** be pinned to an immutable 40-character hexadecimal commit SHA (never mutable \`@v4\`, \`@latest\`, or \`@main\` refs).
2. **Least-Privilege \`GITHUB_TOKEN\`, Timeouts, & Zero Persisted Credentials:**
   - Declare minimal explicit \`permissions:\` (\`contents: read\` by default), explicit \`timeout-minutes:\` on every job, \`concurrency:\` groups, and \`persist-credentials: false\` on every \`actions/checkout\` step.
3. **Zero Workflow Script Injection:**
   - Never interpolate untrusted GitHub event expressions (\`github.event.issue.title\`, \`github.event.issue.body\`, \`github.event.pull_request.title\`, \`github.event.pull_request.body\`, \`github.event.comment.body\`, \`github.head_ref\`) directly inside \`run:\` shell scripts. Pass values exclusively through \`env:\` variables or verified Node 24 actions.
4. **Automated SAST (\`CodeQL\`), Dependency Review, & Dependabot:**
   - Keep \`.github/workflows/codeql.yml\` (CodeQL static analysis), PR \`dependency-review\` in \`.github/workflows/ci.yml\`, and weekly \`.github/dependabot.yml\` updates with a 7-day supply-chain cooldown targeting \`${dependabotTarget}\` active.
   - **Official Eggy First-Party Latest-Version Auto-Update (\`https://github.com/eggysh\`):** Exempt \`eggysh/*\` (GitHub Actions) and \`@eggysh/*\` (npm \`package.json\` dependencies) from third-party cooldown via \`cooldown.exclude\` and isolate them in dedicated \`groups.eggysh\` entries so official stable Eggy updates fast-track automatically; always invoke \`npx --yes @eggysh/cli@latest\` when \`eggy\` is not installed globally.
5. **Repository Governance, Zero-Untested-Code QA, ESLint, & Zero-Risk Security Discipline:**
   - Protect critical paths (including \`/scripts/verify-security.mjs\` and \`/scripts/verify-production-readiness.mjs\`) via \`.github/CODEOWNERS\`, maintain private vulnerability reporting instructions in \`SECURITY.md\`, enforce signed commits + branch/tag rulesets across \`${options.devBranch}\` and \`${options.mainBranch}\`, enforce **100% unit test coverage** (zero untested code) + integration + E2E + UI component tests + \`README.md\` sync + \`eslint --max-warnings=0\` + zero-risk security checks (\`scripts/verify-security.mjs\` + \`scripts/verify-production-readiness.mjs\`), and run \`.githooks/pre-commit\` locally (\`git config core.hooksPath .githooks\`).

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
  "scripts/verify-security.mjs",
  "SECURITY.md",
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
    "/scripts/verify-security.mjs",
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

export const COMMON_GITIGNORE = `# Operating System
.DS_Store
Thumbs.db

# Dependencies & Build Outputs
node_modules/
dist/
build/
out/
coverage/
.test-build/
.vercel/

# Logs & Runtime Data
*.log
npm-debug.log*
pnpm-debug.log*
yarn-debug.log*
yarn-error.log*

# Environment & Secret Keys
*.pem
*.key
.env*
!.env.example
# Vercel Labs Deepsec local audit workspace, AI Gateway links & vulnerability findings
.deepsec/
.eggy-local-session.enc
.eggy-backoffice-staff.json
.eggy-backoffice-staff.json.*
**/.eggy-backoffice-staff.json
**/.eggy-backoffice-staff.json.*
**/*.pending-owner.json
.eggy-platform-telemetry.json

# Editor & IDE Directories
.idea/
.vscode/*
!.vscode/extensions.json
`

function readBundledAsset(filename: string): string | null {
  for (const rel of [`../${filename}`, `../../${filename}`]) {
    try {
      const fullPath = fileURLToPath(new URL(rel, import.meta.url))
      if (existsSync(fullPath)) {
        return readFileSync(fullPath, 'utf8')
      }
    } catch {
      // Try next relative location.
    }
  }
  return null
}

export function renderLicenseText(options: {
  license: LicenseKind
  copyrightHolder: string
  year?: number
  customLicenseBody?: string
}): string {
  if (options.license === 'none') return ''
  const year = options.year ?? new Date().getFullYear()
  const holder =
    options.copyrightHolder.replace(/[\r\n\x00-\x1f\x7f]+/g, ' ').trim() || 'Repository Maintainer'

  if (options.customLicenseBody) {
    return options.customLicenseBody
      .replace(/\[year\]|\[yyyy\]/gi, String(year))
      .replace(/\[fullname\]|\[name of copyright owner\]/gi, holder)
  }

  if (options.license === 'MIT') {
    const bundled = readBundledAsset('LICENSE')
    if (bundled) {
      return bundled.replace(
        /Copyright \(c\) \d{4} .+(?:\r?\nAuthor:\s*.+)?/i,
        `Copyright (c) ${year} ${holder}`
      )
    }
  }

  return renderSpdxLicenseContent({
    license: options.license,
    copyrightHolder: holder,
    year,
  })
}

export function renderInitialReadme(options: {
  repoName: string
  description: string
  license: LicenseKind
}): string {
  const year = new Date().getFullYear()
  const lines = [`# ${options.repoName}`, '', options.description.trim() || 'Created by Eggy.']
  if (options.license !== 'none') {
    lines.push(
      '',
      '## License',
      '',
      `[${options.license}](./LICENSE) — Scaffolded with [Eggy](https://eggy.sh).`
    )
  } else {
    lines.push(
      '',
      '## License',
      '',
      'All rights reserved (`UNLICENSED`) — Scaffolded with [Eggy](https://eggy.sh).'
    )
  }
  return stampEggyGeneratedFileHeader('README.md', `${lines.join('\n')}\n`, {
    license: options.license,
    year
  })
}

export function writeFileSafely(
  rootDir: string,
  relativePath: string,
  content: string,
  options?: { fileMode?: number; preserveExisting?: boolean }
): boolean {
  const resolvedRoot = resolve(rootDir)
  mkdirSync(resolvedRoot, { recursive: true })
  if (lstatSync(resolvedRoot).isSymbolicLink()) {
    throw new CliError(`Refusing to write inside symlinked workspace root '${resolvedRoot}'.`)
  }
  const realRoot = realpathSync(resolvedRoot)
  const fullPath = resolve(resolvedRoot, relativePath)
  if (
    fullPath === resolvedRoot ||
    (!fullPath.startsWith(`${resolvedRoot}${sep}`) &&
      !fullPath.startsWith(`${resolvedRoot}/`) &&
      !fullPath.startsWith(`${resolvedRoot}\\`))
  ) {
    throw new CliError(`Refusing to write '${relativePath}' outside workspace root '${resolvedRoot}'.`)
  }

  let existingLst: ReturnType<typeof lstatSync> | null = null
  try {
    existingLst = lstatSync(fullPath)
  } catch {
    existingLst = null
  }
  if (existingLst?.isSymbolicLink()) {
    throw new CliError(`Refusing to overwrite symbolic link '${relativePath}' inside '${resolvedRoot}'.`)
  }
  if (options?.preserveExisting && existingLst) {
    return false
  }

  // Verify nearest existing ancestor directory BEFORE mkdirSync so directories are never created through symlinks outside rootDir
  let cursor = dirname(fullPath)
  while (cursor.length >= resolvedRoot.length) {
    let curLst: ReturnType<typeof lstatSync> | null = null
    try {
      curLst = lstatSync(cursor)
    } catch {
      curLst = null
    }
    if (curLst) {
      if (curLst.isSymbolicLink()) {
        throw new CliError(
          `Refusing to write '${relativePath}' through symlinked ancestor directory '${cursor}'.`
        )
      }
      const realAncestor = realpathSync(cursor)
      if (
        realAncestor !== realRoot &&
        !realAncestor.startsWith(`${realRoot}${sep}`) &&
        !realAncestor.startsWith(`${realRoot}/`) &&
        !realAncestor.startsWith(`${realRoot}\\`)
      ) {
        throw new CliError(
          `Refusing to write '${relativePath}' outside workspace root '${resolvedRoot}'.`
        )
      }
      break
    }
    const nextCursor = dirname(cursor)
    if (nextCursor === cursor) break
    cursor = nextCursor
  }

  const parentDir = dirname(fullPath)
  mkdirSync(parentDir, { recursive: true })
  const realParent = realpathSync(parentDir)
  if (
    realParent !== realRoot &&
    !realParent.startsWith(`${realRoot}${sep}`) &&
    !realParent.startsWith(`${realRoot}/`) &&
    !realParent.startsWith(`${realRoot}\\`)
  ) {
    throw new CliError(
      `Refusing to write '${relativePath}' outside workspace root '${resolvedRoot}'.`
    )
  }

  writeFileSync(fullPath, content, { encoding: 'utf8', mode: options?.fileMode })
  if (options?.fileMode !== undefined) {
    chmodSync(fullPath, options.fileMode)
  }
  return true
}

function detectWorkspaceLicense(rootDir: string): string {
  try {
    const pkgPath = join(rootDir, 'package.json')
    if (existsSync(pkgPath)) {
      const parsed = JSON.parse(readFileSync(pkgPath, 'utf8')) as { license?: unknown }
      if (typeof parsed.license === 'string' && parsed.license.trim()) {
        return resolveProjectLicenseLabel(parsed.license)
      }
    }
  } catch {
    // Fall back to default MIT when package.json is absent or malformed
  }
  return 'MIT'
}

function writeFileCreateDirs(
  rootDir: string,
  relativePath: string,
  content: string,
  options?: { fileMode?: number; preserveExisting?: boolean; license?: string }
): boolean {
  const effectiveLicense = options?.license ?? detectWorkspaceLicense(rootDir)
  const stamped = stampEggyGeneratedFileHeader(relativePath, content, {
    license: effectiveLicense,
  })
  return writeFileSafely(rootDir, relativePath, stamped, options)
}

/**
 * Write `.gitignore`, `LICENSE`, and optionally `README.md`.
 */
export function writeInitialRepositoryFiles(options: InitialFilesOptions): string[] {
  const written: string[] = []
  const preserveExisting = Boolean(options.preserveExisting)

  const gitignoreContent =
    options.projectType === 'github-action'
      ? COMMON_GITIGNORE.replace(/^dist\/\n/m, '')
      : COMMON_GITIGNORE
  if (
    writeFileCreateDirs(options.localPath, '.gitignore', gitignoreContent, {
      preserveExisting,
      license: options.license,
    })
  ) {
    written.push('.gitignore')
  }

  if (options.license !== 'none') {
    const licenseContent = renderLicenseText({
      license: options.license,
      copyrightHolder: options.copyrightHolder,
      year: options.year,
      customLicenseBody: options.customLicenseBody
    })
    if (
      writeFileCreateDirs(options.localPath, 'LICENSE', licenseContent, {
        preserveExisting,
        license: options.license,
      })
    ) {
      written.push('LICENSE')
    }
  }

  if (options.includeReadme !== false) {
    const readmeContent = renderInitialReadme({
      repoName: options.repoName,
      description: options.description,
      license: options.license
    })
    if (
      writeFileCreateDirs(options.localPath, 'README.md', readmeContent, {
        preserveExisting,
        license: options.license,
      })
    ) {
      written.push('README.md')
    }
  }

  return written
}

export function renderStandaloneGitopsActionWorkflows(options: {
  mainBranch: string
  devBranch: string
}): { issueYml: string; prYml: string; releaseYml: string } {
  const mainBranch = options.mainBranch.trim() || 'main'
  const devBranch = options.devBranch.trim() || 'dev'
  const branchInputsTen = renderGitopsBranchInputs(mainBranch, devBranch, '          ')
  const branchInputsWithHeader = branchInputsTen ? `\n${branchInputsTen}` : ''
  const validateStepBlock = branchInputsTen
    ? `      - uses: ${GITOPS_REF}\n        with:\n${branchInputsTen}`
    : `      - uses: ${GITOPS_REF}`

  const issueYml = `name: Issue

on:
  issues:
    types: [opened, edited, reopened]

permissions:
  contents: write
  issues: write

concurrency:
  group: issue-\${{ github.event.issue.number }}
  cancel-in-progress: false

jobs:
  issue:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: ${GITOPS_REF}
        with:
          github-token: \${{ github.token }}${branchInputsWithHeader}
`

  const prYml = `name: Pull Request

on:
  pull_request:
    types: [opened, edited, synchronize, reopened, ready_for_review, converted_to_draft]
  pull_request_target:
    types: [closed]
  issue_comment:
    types: [created]

permissions:
  contents: read

jobs:
  validate:
    if: github.event_name == 'pull_request'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    concurrency:
      group: pr-validate-\${{ github.event.pull_request.number }}
      cancel-in-progress: true
    permissions:
      contents: read
      issues: write
      pull-requests: write
    steps:
${validateStepBlock}

  merge-release:
    if: >-
      github.event_name == 'issue_comment' &&
      github.event.issue.pull_request != null &&
      github.event.issue.state == 'open' &&
      (github.event.comment.body == '/production' || startsWith(github.event.comment.body, '/production ') || github.event.comment.body == '/release' || startsWith(github.event.comment.body, '/release ') || github.event.comment.body == '/sync-dev' || startsWith(github.event.comment.body, '/sync-dev ')) &&
      contains(fromJSON('["OWNER","MEMBER","COLLABORATOR"]'), github.event.comment.author_association)
    runs-on: ubuntu-latest
    timeout-minutes: 5
    concurrency:
      group: pr-merge-\${{ github.event.issue.number }}
      cancel-in-progress: false
    permissions:
      contents: write
      issues: write
      pull-requests: write
    steps:
      - uses: ${GITOPS_REF}
        with:
          mode: pr-merge
          github-token: \${{ github.token }}${branchInputsWithHeader}

  close-linked-issue:
    if: github.event_name == 'pull_request_target' && github.event.action == 'closed'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    concurrency:
      group: pr-close-\${{ github.event.pull_request.number }}
      cancel-in-progress: false
    permissions:
      checks: write
      contents: write
      issues: write
      pull-requests: write
    steps:
${validateStepBlock}
`

  const releaseYml = `name: Release

on:
  push:
    branches: [${JSON.stringify(mainBranch)}]

permissions:
  contents: read

concurrency:
  group: release-\${{ github.ref }}
  cancel-in-progress: false

jobs:
  release:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: write
      id-token: write
    outputs:
      version: \${{ steps.gitops.outputs.version }}
      tag: \${{ steps.gitops.outputs.tag }}
    steps:
      - id: gitops
        uses: ${GITOPS_REF}
        with:
          mode: release
          use-oidc: "true"
          github-token: \${{ github.token }}${branchInputsWithHeader}
`

  return { issueYml, prYml, releaseYml }
}

function renderGitopsBranchInputs(mainBranch: string, devBranch: string, indent = '          '): string {
  const extras: string[] = []
  if (mainBranch !== 'main') extras.push(`${indent}main-branch: ${mainBranch}`)
  if (devBranch !== 'dev') extras.push(`${indent}dev-branch: ${devBranch}`)
  return extras.join('\n')
}

/**
 * Step 24: Write all common governance, security, AI agent, and GitHub Actions
 * scaffolding files shared across the Eggy ecosystem onto `<featureBranch>`.
 */
export function writeCommonScaffoldingFiles(options: ScaffoldingOptions): string[] {
  const { localPath } = options
  const owner = options.owner.trim().replace(/^@+/, '')
  const repoName = options.repoName.trim()
  const mainBranch = options.mainBranch.trim()
  const devBranch = options.devBranch.trim()
  const description = options.description.replace(/[\r\n\x00-\x1f\x7f]+/g, ' ').trim()
  const botReviewer = options.botReviewer?.replace(/[\r\n\x00-\x1f\x7f]+/g, '').trim()

  if (!/^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,37}[A-Za-z0-9])?$/.test(owner)) {
    throw new Error(`Invalid GitHub owner handle: '${options.owner}'.`)
  }
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(repoName) || repoName.includes('..')) {
    throw new Error(`Invalid repository name: '${options.repoName}'.`)
  }
  for (const [label, br] of [
    ['mainBranch', mainBranch],
    ['devBranch', devBranch]
  ] as const) {
    if (
      !/^[A-Za-z0-9._/-]{1,255}$/.test(br) ||
      br.includes('..') ||
      br.includes('//') ||
      br.startsWith('/') ||
      br.endsWith('/') ||
      br.startsWith('.') ||
      br.endsWith('.') ||
      br.endsWith('.lock')
    ) {
      throw new Error(`Invalid ${label}: '${br}'.`)
    }
  }
  if (botReviewer && !/^[A-Za-z0-9_-]{1,64}(?:\[bot\])?$/.test(botReviewer)) {
    throw new Error(`Invalid botReviewer slug: '${botReviewer}'.`)
  }

  const fullRepo = `${owner}/${repoName}`
  const repoUrl = `https://github.com/${fullRepo}`
  const ownerUrl = `https://github.com/${owner}`
  const mode: GitopsMode = options.mode ?? 'actions'
  const projectType = validateProjectTypeInput(options.projectType ?? 'general')
  const validShadcn = projectHasWebFrontend(projectType)
    ? validateShadcnConfiguration(options.shadcn ?? {})
    : null
  const hasNextJs = Boolean(validShadcn && validShadcn.template === 'next')
  const validBackend = projectHasBackend(projectType)
    ? validateBackendConfiguration(options.backend ?? {})
    : null
  const validAuth = validateAuthFeatureConfiguration(options.auth, projectType)
  const validEmail = validateEmailFeatureConfiguration(options.email, projectType)
  const validMonitoring = validateMonitoringFeatureConfiguration(options.monitoring, projectType)
  const validStack = validateStackFeatureConfiguration(options.stack, projectType)
  const validReviewer = validateReviewerFeatureConfiguration(
    options.reviewer ??
      (options.botReviewer !== undefined
        ? {
            provider:
              !options.botReviewer.trim() || options.botReviewer.trim().toLowerCase() === 'none'
                ? 'none'
                : 'coderabbit'
          }
        : undefined)
  )
  const validTester = validateTesterFeatureConfiguration(options.tester)
  const validMerger = validateMergerFeatureConfiguration(options.merger)
  const effectiveBotSlug =
    validReviewer.provider !== 'none'
      ? resolveReviewerGitHubAppSlug(validReviewer.provider)
      : resolveReviewerGitHubAppSlug(botReviewer)
  const hasStackEnv =
    validStack.botProtection === 'turnstile' ||
    validStack.uptime === 'betterstack' ||
    validStack.analytics === 'posthog' ||
    validStack.analytics === 'plausible' ||
    validStack.cache === 'upstash-redis' ||
    validStack.queue !== 'none' ||
    validStack.billing !== 'none' ||
    validStack.storage === 'cloudflare-r2' ||
    validStack.storage === 'uploadthing'
  const hasFeatures =
    validAuth.enabled ||
    validEmail.provider !== 'none' ||
    validMonitoring.provider !== 'none' ||
    hasStackEnv
  const rawHotfixOpt = options.hotfixBranch?.trim()
  const hotfixStem =
    rawHotfixOpt && rawHotfixOpt.toLowerCase() === 'none'
      ? null
      : (rawHotfixOpt || 'hotfix/v*')
          .replace(/\/v\*$/, '')
          .replace(/\/\*$/, '')
          .replace(/\/+$/, '') || 'hotfix'
  const hotfixBranch = hotfixStem ? `${hotfixStem}/v*` : 'none'
  const releaseStem =
    (options.releaseBranch?.trim() || 'release/v*')
      .replace(/\/v\*$/, '')
      .replace(/\/\*$/, '')
      .replace(/\/+$/, '') || 'release'
  const releaseBranch = `${releaseStem}/v*`
  const effectiveDependabotMode = mode === 'app' ? 'branch-pool' : 'draft-pool'
  const dependabotPoolBranch = effectiveDependabotMode === 'branch-pool' ? 'chore/dependabot' : null
  const dependabotTargetBranch = dependabotPoolBranch ?? devBranch
  const protectedBranches = [
    ...new Set([
      mainBranch,
      devBranch,
      ...(hotfixStem ? [hotfixStem] : []),
      releaseStem,
      ...(dependabotPoolBranch ? [dependabotPoolBranch] : [])
    ])
  ]

  const editorconfig = `root = true

[*]
charset = utf-8
end_of_line = lf
insert_final_newline = true
trim_trailing_whitespace = true
indent_style = space
indent_size = 2

[*.md]
trim_trailing_whitespace = false
`

  const gitattributes = `* text=auto eol=lf
*.sh text eol=lf
*.mjs text eol=lf
*.ts text eol=lf
*.json text eol=lf
*.yml text eol=lf
*.yaml text eol=lf
.githooks/* text eol=lf
`

  const codeownersLines = [
    '# Protect repository governance, CI/GitOps workflows, AI blueprints (eggy/), and security hooks',
    `/.github/ @${owner}`,
    `/.githooks/ @${owner}`,
    `/eggy/ @${owner}`,
    `/eggy/GITFLOW_STRICT.md @${owner}`,
    `/eggy/SECRET_ENV_POLICY.md @${owner}`,
    `/.gitattributes @${owner}`,
    `/.editorconfig @${owner}`,
    `/SECURITY.md @${owner}`,
    `/scripts/verify-production-readiness.mjs @${owner}`,
    `/scripts/verify-security.mjs @${owner}`,
    `/AGENTS.md @${owner}`,
    `/CLAUDE.md @${owner}`,
    `/GEMINI.md @${owner}`
  ]
  if (validShadcn) {
    codeownersLines.push(
      `/eggy/DESIGN_SYSTEM.md @${owner}`,
      `/scripts/verify-design-system.mjs @${owner}`
    )
    if (hasNextJs) {
      codeownersLines.push(
        `/eggy/NEXTJS_BEST_PRACTICES.md @${owner}`,
        `/scripts/verify-nextjs-best-practices.mjs @${owner}`
      )
    }
    if (validShadcn.monorepo) {
      codeownersLines.push(
        `/apps/web/AGENTS.md @${owner}`,
        `/packages/ui/AGENTS.md @${owner}`
      )
    }
  }
  if (validBackend) {
    codeownersLines.push(
      `/eggy/BACKEND_ARCHITECTURE.md @${owner}`,
      `/nest-cli.json @${owner}`,
      `/scripts/verify-backend-architecture.mjs @${owner}`
    )
    if (validBackend.monorepo || validShadcn?.monorepo) {
      codeownersLines.push(`/pnpm-workspace.yaml @${owner}`)
    }
    if (validBackend.monorepo) {
      codeownersLines.push(`/apps/api/AGENTS.md @${owner}`)
    }
  }
  const hasGitHubApp =
    projectPublishesGitHubApp(projectType) || Boolean(options.customLayers?.githubApp)
  const hasGitHubAction =
    projectPublishesGitHubAction(projectType) || Boolean(options.customLayers?.githubAction)
  const hasGitHubMarketplace =
    projectPublishesGitHubMarketplace(projectType) || hasGitHubApp || hasGitHubAction
  if (hasGitHubMarketplace) {
    codeownersLines.push(
      `/MARKETPLACE.md @${owner}`,
      `/assets/ @${owner}`,
      `/scripts/verify-marketplace-readiness.mjs @${owner}`
    )
    if (hasGitHubAction) {
      codeownersLines.push(`/action.yml @${owner}`)
    }
    if (hasGitHubApp) {
      codeownersLines.push(
        `/app-manifest.json @${owner}`,
        `/github-apps/ @${owner}`
      )
    }
  }
  const codeowners = `${codeownersLines.join('\n')}\n`

  const governanceLines =
    mode === 'app'
      ? `- **Eggy GitHub App (\`eggysh\`)** — Enforces GitOps governance (Issue → branch provisioning, PR validation via \`validate\` Check Run, \`/release\` merges, signed tags & releases) via webhooks at \`https://api.eggy.sh/webhook\` using [\`.github/eggy.json\`](./.github/eggy.json).
- \`.github/workflows/ci.yml\` — Repository CI (build, verifiers, & Codecov coverage).`
      : `- \`.github/workflows/{ci,issue,pr,release}.yml\` — CI and GitOps workflows powered by the unified [\`eggysh/gitops\`](https://github.com/eggysh/gitops) Marketplace Action and the [\`eggysh\`](https://github.com/apps/eggysh) GitHub App (\`https://api.eggy.sh\`, configured via [\`.github/eggy.json\`](./.github/eggy.json)).
- \`.github/eggy-token-policy.json\` — Least-privilege GitHub App OIDC token policy evaluated from \`${mainBranch}\`.`

  const bundledCoc = readBundledAsset('CODE_OF_CONDUCT.md')
  const codeOfConduct = bundledCoc
    ? bundledCoc.replace(/https:\/\/github\.com\/[A-Za-z0-9_.-]+/g, ownerUrl)
    : `# Code of Conduct\n\nAll contributors are expected to uphold respectful, constructive collaboration.\nReport unacceptable behavior to [${owner}](${ownerUrl}).\n`

  const shadcnInitCmd = validShadcn ? buildShadcnInitCommand(validShadcn) : ''
  const nestInitCmd = validBackend ? buildNestJsInitCommand(validBackend) : ''
  const agentsImportList = [
    '@eggy/GITFLOW_STRICT.md',
    '@eggy/AI_AUTOPILOT.md',
    ...(validShadcn ? ['@eggy/DESIGN_SYSTEM.md'] : []),
    ...(hasNextJs ? ['@eggy/NEXTJS_BEST_PRACTICES.md'] : []),
    ...(validBackend ? ['@eggy/BACKEND_ARCHITECTURE.md'] : []),
    '@eggy/THIRD_PARTY_STACK.md',
    '@eggy/PRODUCTION_READINESS.md',
    '@eggy/SECRET_ENV_POLICY.md'
  ]
  const agentsDesignImport =
    agentsImportList.length > 0 ? `${agentsImportList.join('\n')}\n\n` : ''
  const agentsBootstrapParts = [
    ...(validShadcn
      ? [
          `\n## Frontend Bootstrap (\`shadcn\` Preset \`${validShadcn.presetCode}\`)\n\n\`\`\`sh\n${shadcnInitCmd}\n\`\`\`\n`
        ]
      : []),
    ...(validBackend
      ? [
          `\n## Backend Bootstrap (\`nestjs\` + \`pnpm\`)\n\n\`\`\`sh\n${nestInitCmd}\n\`\`\`\n`
        ]
      : [])
  ]
  const agentsFrontendSection = agentsBootstrapParts.join('')
  const extraAgentRules: string[] = []
  if (validShadcn) {
    extraAgentRules.push(
      `${3 + extraAgentRules.length + 1}. **Immutable UI Design System (\`eggy/DESIGN_SYSTEM.md\` — \`shadcn\` preset \`${validShadcn.presetCode}\`, \`rtl: ${validShadcn.rtl}\`).** Every UI change MUST strictly obey \`eggy/DESIGN_SYSTEM.md\` and pass \`node scripts/verify-design-system.mjs\`: always use official \`shadcn\` components initialized with preset \`${validShadcn.presetCode}\`, compose official \`shadcn\` alternatives when no exact component exists, and only create custom primitives strictly bound to preset \`${validShadcn.presetCode}\` tokens as a last resort.`
    )
  }
  if (hasNextJs) {
    extraAgentRules.push(
      `${3 + extraAgentRules.length + 1}. **Immutable Next.js App Router Best Practices (\`eggy/NEXTJS_BEST_PRACTICES.md\`).** Preserve official \`shadcn\` primitives untouched while ensuring every custom Next.js route, layout, hook, Server Action, and component strictly obeys \`eggy/NEXTJS_BEST_PRACTICES.md\` and passes \`node scripts/verify-nextjs-best-practices.mjs\`.`
    )
  }
  if (validBackend) {
    extraAgentRules.push(
      `${3 + extraAgentRules.length + 1}. **Immutable Backend Architecture (\`eggy/BACKEND_ARCHITECTURE.md\` — \`${validBackend.framework}\` + \`${validBackend.packageManager}\` + \`${validBackend.database}/${validBackend.orm}/${validBackend.databaseProvider}\` + \`${validBackend.deployment}\`).** Every backend or database change MUST strictly obey \`eggy/BACKEND_ARCHITECTURE.md\`, use \`pnpm\` exclusively (\`package-lock.json\` and \`yarn.lock\` are forbidden), and pass \`node scripts/verify-backend-architecture.mjs\`.`
    )
  }
  const agentsDesignRule =
    extraAgentRules.length > 0 ? `\n${extraAgentRules.join('\n')}` : ''

  const agentsMd = `${agentsDesignImport}# AGENTS.md

Instructions for AI coding agents working in **${repoName}** (${description.trim() || 'Created by Eggy.'}). All detailed AI specifications and zero-bloat 3rd-party blueprints live in \`eggy/\`.
${agentsFrontendSection}
## Repository Governance

${governanceLines}
- \`.githooks/pre-commit\` — Local guard blocking direct commits on ${protectedBranches.map((b) => `\`${b}\``).join(', ')} and staged secrets (enabled via \`git config core.hooksPath .githooks\`).
- **GitHub Repository Rulesets** — \`${mainBranch}\`, \`${devBranch}\`, \`${releaseBranch}\`, and \`${hotfixStem ? hotfixBranch : 'hotfix/v*'}\` require signed commits; \`${devBranch}\`, \`${releaseBranch}\`, and \`${hotfixStem ? hotfixBranch : 'hotfix/v*'}\` accept **squash merges only**, while \`${mainBranch}\` accepts **merge commits only**.

## Non-Negotiable Rules

1. **Supply-chain, GitHub, & zero-risk production safety (\`eggy/PRODUCTION_READINESS.md\` & \`eggy/THIRD_PARTY_STACK.md\`).** Never commit secrets (\`.env*\`, \`*.pem\`), never log credentials, never bypass \`.githooks/pre-commit\` with \`--no-verify\`, pin third-party GitHub Actions to full 40-char commit SHAs with \`persist-credentials: false\`, keep CodeQL & Dependency Review active, reuse zero-bloat blueprints in \`eggy/scaffolding/*\`, and pass zero-risk security checks (\`node scripts/verify-security.mjs && node scripts/verify-production-readiness.mjs\`).
2. **Strict Eggy GitFlow, \`release/*\` & \`hotfix/v*\` \`fix/*\`-Only Rule, Auto-\`eggy task <non-fix>\` Onto \`${devBranch}\`, 1:1 Issue<->Branch Parity, Clean Standing Local Branches, Cloud-Signed Tags, & Zero Out-of-Band Deployments (\`eggy/GITFLOW_STRICT.md\` & \`eggy/AI_AUTOPILOT.md\`).** Direct commits and local merges on ${protectedBranches.map((b) => `\`${b}\``).join(', ')} are blocked, and manual \`git checkout -b\` / \`git switch -c\` is strictly forbidden; always use \`eggy task\` so the 1:1 matching GitHub Issue (\`<type>: <summary>\` <-> \`<type>/<slug>\`) and linked remote branch are created immediately, and keep **only standing \`${mainBranch}\` and \`${devBranch}\` branches locally** once tasks/releases merge. **\`${releaseBranch}\` (\`release/*\`)${hotfixStem ? ` and \`${hotfixBranch}\`` : ''} strictly accept ONLY non-breaking \`fix/*\` (\`fix: <summary>\`) branches** (\`eggy task fix "<summary>" --release\`${hotfixStem ? ` or \`eggy hotfix <slug>\` / \`eggy task fix "<summary>" --hotfix\`` : ''}); whenever the user requests **ANY non-\`fix\` task** (\`feat\`, \`docs\`, \`refactor\`, \`perf\`, \`chore\`, \`test\`, \`ci\`, \`build\`, \`style\`, \`security\`, \`revert\`, or any breaking \`!\` change) — **even while checked out on \`release/*\`${hotfixStem ? `, \`${hotfixBranch}\`` : ''}, \`${mainBranch}\`, \`${devBranch}\`, or an active \`fix/*\` staging/hotfix branch** — immediately run \`eggy task <type> "<summary>"\` (onto \`${devBranch}\`, never \`--release\`/\`--hotfix\`) to create the 1:1 GitHub Issue immediately and create-or-checkout \`<type>/<slug>\` from \`origin/${devBranch}\`. Never ask users for local GPG keys (Eggy signs release & floating tags in the cloud on \`api.eggy.sh\`), and use 1-time \`eggy npm trust\` (never manual browser \`/access\` clicks) for public npm packages. NEVER deploy uncommitted or unmerged code to \`dev\`, \`stg\`, \`hot\`, or \`prod\` via ad-hoc CLI commands (\`vercel deploy\`, \`vercel --prod\`, \`npm publish\`, \`docker push\`, etc.) before governed PR merge & SemVer release, and NEVER tag, push, merge into protected branches, release, or deploy (\`eggy push\`, \`git push\`, \`eggy release\`, \`eggy production\`) unless explicitly requested by the user.
3. **Mandatory Per-Prompt Remote-First Base Sync, Conflict Resolution, Fast Uncommitted Re-Check, & Local Auto-Commit (\`1 Prompt Completed = 1 New Commit\` via \`eggy commit\`) + 5 Strict Eggy Task Rules.** Every new task started via \`eggy task\` or Eggy Studio **MUST**: (1) always add/update **100% unit test coverage** across all code modules (**zero untested code**), plus **integration tests**, **E2E tests**, and **UI component tests for every UI component**; (2) always update **\`README.md\`** whenever the task relates to documented behavior or affects repository users/readers; (3) always run **unit, integration, UI component, and E2E test suites** at task completion (100% pass); (4) always run **code lint checks** (\`eslint --max-warnings=0\` by default, zero errors and zero warnings); and (5) always run **zero-risk security checks** (\`node scripts/verify-security.mjs\` + \`node scripts/verify-production-readiness.mjs\` / \`pnpm check:security\`, secret & Trojan-Source \`CVE-2021-42574\` scan). Every single time you finish executing **any** user prompt that modifies, adds, or deletes any file (\`git status --porcelain\` non-empty; pure read-only Q&A with 0 changed files skips committing) on a governed work branch (\`<type>/<slug>\` or \`<type>/<scope>/<slug>\`; if dirty edits occurred on a protected branch, rescue them first via \`eggy task <type> "<short-task-title>" --carry\`) and **100%** of all 5 checks pass: (a) always sync/pull from the task's actual base branch first — prioritizing remote \`origin/<baseBranch>\` (falling back to local \`<baseBranch>\` only when offline), e.g. \`origin/${devBranch}\` for ordinary development tasks, while release-fix tasks sync from their \`${releaseBranch}\` base${hotfixStem ? ` and hotfix tasks from their \`${hotfixBranch}\` base` : ''}; (b) if any conflict markers (\`<<<<<<< / ======= / >>>>>>>\`) occur, immediately resolve all conflicts semantically preserving both upstream \`origin/<baseBranch>\` changes and the branch's intent (never blindly drop code with \`--ours\`/\`--theirs\`); (c) re-run **non-committing** checks scoped strictly to **only the uncommitted / newly affected files** (incremental lint/security/typecheck and targeted tests — do **not** run \`eggy commit --check\` here because it stages and commits once checks pass) so checking stays fast while guaranteeing **100% pass**; and (d) **before ending your reply**, auto-commit locally by running \`eggy commit --check --title "<type>[(<scope>)]: <summary>" --desc "<concise change description>"\` **exactly once** with the final message (or \`npx --yes @eggysh/cli@latest commit --check ...\` if \`eggy\` is not globally in \`PATH\`; following the task's scope when applicable or omitting scope when unscoped/unrelated, without pushing — **1 completed prompt = 1 new local commit**, all squashing cleanly when merged into \`${devBranch}\`).${agentsDesignRule}
`

  const contributingPresetParts = [
    ...(validShadcn
      ? [
          `\n## UI Design System (Mandatory)\n\nAll frontend components, pages, layouts, and styles MUST obey [eggy/DESIGN_SYSTEM.md](./eggy/DESIGN_SYSTEM.md) (\`shadcn\` preset \`${validShadcn.presetCode}\`, \`rtl: ${validShadcn.rtl}\`) and pass \`node scripts/verify-design-system.mjs\`.\n`
        ]
      : []),
    ...(hasNextJs
      ? [
          `\n## Next.js App Router Best Practices (Mandatory)\n\nPreserve official \`shadcn\` primitives untouched while ensuring all custom Next.js routes, layouts, hooks, Server Actions, URL state, and SEO metadata obey [eggy/NEXTJS_BEST_PRACTICES.md](./eggy/NEXTJS_BEST_PRACTICES.md) and pass \`node scripts/verify-nextjs-best-practices.mjs\`.\n`
        ]
      : []),
    ...(validBackend
      ? [
          `\n## Backend Architecture (Mandatory)\n\nAll backend modules, database schemas, and deployment configs MUST obey [eggy/BACKEND_ARCHITECTURE.md](./eggy/BACKEND_ARCHITECTURE.md) (\`${validBackend.framework}\`, \`${validBackend.packageManager}\`, \`${validBackend.database}/${validBackend.orm}/${validBackend.databaseProvider}\`, \`${validBackend.deployment}\`) and pass \`node scripts/verify-backend-architecture.mjs\`.\n`
        ]
      : [])
  ]
  const contributingDesignSection = contributingPresetParts.join('')

  const contributingMd = `# Contributing Guidelines

Thank you for contributing to **${repoName}**! Please follow our [Code of Conduct](./CODE_OF_CONDUCT.md) and report security issues privately via [SECURITY.md](./SECURITY.md).
${contributingDesignSection}
## GitOps Workflow (Mandatory)

This repository enforces automated GitFlow governance via ${mode === 'app' ? 'the Eggy GitHub App' : '[`eggysh/gitops`](https://github.com/eggysh/gitops)'}.

Before committing locally, enable the repository pre-commit guard (blocks direct commits on protected branches and staged secrets):

\`\`\`sh
git config core.hooksPath .githooks
\`\`\`

Steps:

1. **Open an Issue** ([.github/ISSUE_TEMPLATE.md](./.github/ISSUE_TEMPLATE.md)):
   - Work task: \`<type>: <summary>\` (e.g., \`feat: init feat\`, \`fix: handle edge case\`, \`chore: update docs\`) — automatically provisions \`<type>/<slug>\` from \`${devBranch}\` via \`eggy task\` (never create branches manually with \`git checkout -b\` / \`git switch -c\`).
   - Staging / hotfix bug-fix task (\`fix/*\` ONLY): \`${releaseBranch}\` and \`${hotfixStem ? hotfixBranch : 'hotfix/v*'}\` strictly accept non-breaking \`fix/*\` branches only (\`eggy task fix "<summary>" --release\` or \`eggy task fix "<summary>" --hotfix\`); all non-\`fix\` tasks branch exclusively from \`${devBranch}\` via \`eggy task <type> "<summary>"\`.
   - Release task: \`release: v<major>.<minor>.<patch>\` (strictly higher than the latest existing release, cut onto \`release/v<version>\` via \`eggy release\`).
2. **Open a Pull Request** ([.github/PULL_REQUEST_TEMPLATE.md](./.github/PULL_REQUEST_TEMPLATE.md)):
   - **1 Issue = 1 Branch = 1 PR** with an identical title (individual commits inside a work branch may use distinct Conventional Commit messages via \`eggy commit\`; \`issues:\` and \`commits:\` are populated automatically, and merging closes the linked Issue, deletes the branch, and leaves only standing \`${mainBranch}\` and \`${devBranch}\` branches locally).
   - **Work branch → \`${devBranch}\`**: Squash & Merge (\`eggy push\`).
   - **\`fix/<slug>\` → \`${releaseBranch}\`${hotfixStem ? ` / \`${hotfixBranch}\`` : ''}**: Squash & Merge non-breaking bug fixes only (\`eggy push\`).
   - **\`${devBranch}\` → \`release/v<version>\` → \`${mainBranch}\`**: Stage on \`release/v<version>\` via \`eggy release\` with concise release notes (include \`BREAKING CHANGE:\` when bumping major version), then promote via \`eggy production\` (or \`/production\` / \`/release\`) once CI passes.
3. **Mandatory 5 Strict Eggy Task Rules (Definition of Done):**
   - Always add/update **100% unit test coverage** across all code modules (**zero untested code**), plus **integration tests**, **E2E tests**, and **UI component tests for every UI component** for every task.
   - Always update **\`README.md\`** whenever the task relates to documented behavior or affects repository users/readers.
   - Always run **unit, integration, UI component, and E2E tests** at the end of the task (100% pass).
   - Always run **code lint checks** (\`eslint --max-warnings=0\` by default, zero errors and zero warnings).
   - Always run **zero-risk security checks** (\`node scripts/verify-security.mjs\` + \`node scripts/verify-production-readiness.mjs\` / \`pnpm check:security\`, secret & Trojan-Source \`CVE-2021-42574\` scan).

## Maintainer

[@${owner}](${ownerUrl})
`

  const securityMd = `# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| Latest release (\`${mainBranch}\`) | ✅ |
| Older releases | ❌ |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues, discussions, or pull requests.

Report vulnerabilities privately via **[Private Vulnerability Reporting](${repoUrl}/security/advisories/new)** under the repository's **Security** tab.

- **Acknowledgement**: within **5 working days**
- **Remediation & coordinated advisory**: targeted within **14 days** for confirmed vulnerabilities

> Never include real tokens, private keys, or credentials in a report.
`

  const supportMd = `# Support

Need help with **${repoName}**?

## Documentation

Check [README.md](./README.md) and [CONTRIBUTING.md](./CONTRIBUTING.md) first.

## Where to Ask

- **Usage questions**: open a [GitHub Discussion](${repoUrl}/discussions).
- **Bug reports & feature requests**: open an issue via [GitHub Issues](${repoUrl}/issues) using the repository template.
- **Security vulnerabilities**: follow [SECURITY.md](./SECURITY.md) for private reporting.
`

  const reviewerLine = botReviewer?.trim()
    ? `\n- Configured automated PR reviewer app: \`${botReviewer.trim()}\`.`
    : ''
  const copilotDocLinks = [
    '[AGENTS.md](../AGENTS.md)',
    '[eggy/GITFLOW_STRICT.md](../eggy/GITFLOW_STRICT.md)',
    '[eggy/AI_AUTOPILOT.md](../eggy/AI_AUTOPILOT.md)',
    ...(validShadcn ? ['[eggy/DESIGN_SYSTEM.md](../eggy/DESIGN_SYSTEM.md) (**mandatory UI Design System**)'] : []),
    ...(hasNextJs
      ? ['[eggy/NEXTJS_BEST_PRACTICES.md](../eggy/NEXTJS_BEST_PRACTICES.md) (**mandatory Next.js Best Practices**)']
      : []),
    ...(validBackend
      ? ['[eggy/BACKEND_ARCHITECTURE.md](../eggy/BACKEND_ARCHITECTURE.md) (**mandatory Backend Architecture**)']
      : []),
    '[eggy/THIRD_PARTY_STACK.md](../eggy/THIRD_PARTY_STACK.md)',
    '[eggy/PRODUCTION_READINESS.md](../eggy/PRODUCTION_READINESS.md) (**mandatory GitHub & Production Readiness**)',
    '[eggy/SECRET_ENV_POLICY.md](../eggy/SECRET_ENV_POLICY.md) (**mandatory Universal Private Secret Policy**)',
    '[CONTRIBUTING.md](../CONTRIBUTING.md)'
  ]
  const copilotDesignSee = `See ${copilotDocLinks.join(', ')} for architecture and GitOps rules.`
  const copilotExtraBullets = [
    ...(validShadcn
      ? [
          `\n- **UI Design System (\`eggy/DESIGN_SYSTEM.md\` — \`shadcn\` preset \`${validShadcn.presetCode}\`, \`rtl: ${validShadcn.rtl}\`)**: Every frontend or UI change MUST obey [eggy/DESIGN_SYSTEM.md](../eggy/DESIGN_SYSTEM.md) and pass \`node scripts/verify-design-system.mjs\`.`
        ]
      : []),
    ...(hasNextJs
      ? [
          `\n- **Next.js App Router Best Practices (\`eggy/NEXTJS_BEST_PRACTICES.md\`)**: Preserve official \`shadcn\` primitives untouched and ensure all custom Next.js pages, layouts, hooks, Server Actions, URL state, and SEO metadata obey [eggy/NEXTJS_BEST_PRACTICES.md](../eggy/NEXTJS_BEST_PRACTICES.md) and pass \`node scripts/verify-nextjs-best-practices.mjs\`.`
        ]
      : []),
    ...(validBackend
      ? [
          `\n- **Backend Architecture (\`eggy/BACKEND_ARCHITECTURE.md\` — \`${validBackend.framework}\` + \`${validBackend.packageManager}\` + \`${validBackend.database}/${validBackend.orm}/${validBackend.databaseProvider}\` + \`${validBackend.deployment}\`)**: Use \`pnpm\` exclusively and ensure every backend/database change obeys [eggy/BACKEND_ARCHITECTURE.md](../eggy/BACKEND_ARCHITECTURE.md) and passes \`node scripts/verify-backend-architecture.mjs\`.`
        ]
      : [])
  ]
  const copilotDesignBullet = copilotExtraBullets.join('')

  const copilotInstructions = `# GitHub Copilot Instructions — ${repoName}

${copilotDesignSee}

## Key Guidelines

- Never log or hardcode tokens, credentials, or private keys.
- Pin all GitHub Actions in \`.github/workflows/*.yml\` to full 40-char commit SHAs with minimal \`permissions\` and \`persist-credentials: false\`.
- Follow governed GitFlow branch rules (\`eggy/GITFLOW_STRICT.md\`): never run \`git checkout -b\` / \`git switch -c\` manually (always use \`eggy task\` so the 1:1 Issue and remote branch are created immediately); squash-merge \`<type>: <summary>\` PRs into \`${devBranch}\` and keep only standing \`${mainBranch}\` and \`${devBranch}\` branches locally once tasks merge; \`${releaseBranch}\` (\`release/*\`)${hotfixStem ? ` and \`${hotfixBranch}\`` : ''} **strictly accept non-breaking \`fix/*\` branches only** (\`eggy task fix "<summary>" --release\`${hotfixStem ? ` or \`eggy hotfix <slug>\` / \`eggy task fix "<summary>" --hotfix\`` : ''}), so whenever the user requests any non-\`fix\` task — even while on \`release/*\`${hotfixStem ? `, \`${hotfixBranch}\`` : ''}, \`${mainBranch}\`, \`${devBranch}\`, or a \`fix/*\` staging/hotfix branch — automatically run \`eggy task <type> "<summary>"\` onto \`${devBranch}\` (creating the 1:1 Issue immediately); merge-commit \`release: v<version>\` PRs into \`${mainBranch}\` (auto-syncing all \`${mainBranch}\` commit hashes into \`${devBranch}\`), and never run ad-hoc CLI deployments or push/release without explicit user instruction.
- **Per-Prompt Base-Branch Sync, Fast Uncommitted Re-Check, & Local Auto-Commit (\`1 Prompt Completed = 1 New Commit\` via \`eggy commit\`) + 5 Strict Eggy Task Rules**: For every task started via \`eggy task\` or Eggy Studio, ALWAYS: (1) add/update 100% unit test coverage across all code modules (zero untested code), plus integration tests, E2E tests, and UI component tests for every UI component, (2) update \`README.md\` when related to documented behavior or affecting users/readers, (3) run unit, integration, UI component, and E2E test suites at task completion (100% pass), (4) run code lint (\`eslint --max-warnings=0\` by default, zero warnings/errors), and (5) run zero-risk security checks (\`node scripts/verify-security.mjs\` + \`node scripts/verify-production-readiness.mjs\` / \`pnpm check:security\`). Every single time you finish executing **any** user prompt that changes files (\`git status --porcelain\` non-empty) and passes 100% of all checks, always sync from the task's actual base branch first — \`origin/<baseBranch>\` (falling back to local \`<baseBranch>\` only when offline), e.g. \`origin/${devBranch}\` for ordinary development tasks, while release-fix tasks use their \`${releaseBranch}\` base${hotfixStem ? ` and hotfix tasks their \`${hotfixBranch}\` base` : ''} — resolving any conflicts semantically while preserving both \`origin/<baseBranch>\` and branch intent, re-run fast **non-committing** checks scoped to uncommitted changes (lint, security, typecheck, and targeted tests) until 100% pass, and auto-commit locally before ending your reply by running \`eggy commit --check\` **exactly once** with the final message (or \`npx --yes @eggysh/cli@latest commit --check\` if \`eggy\` is not globally installed; following task scope when relevant or omitting unrelated scope, without pushing unless requested).${copilotDesignBullet}${reviewerLine}
`

  const issueTemplate = `---
name: Issue
about: Create a task or release issue
title: "feat: "
labels: ""
assignees: ""
---

<!--
MANDATORY ISSUE RULES:
1. Regular issue: \`<type>: <short-summary>\` (\`feat\`, \`fix\`, \`security\`, \`perf\`, \`refactor\`, \`docs\`, \`build\`, \`ci\`, \`chore\`, \`test\`, \`style\`, \`revert\`) — provisions \`<type>/<slug>\` from \`${devBranch}\` via \`eggy task\`.
2. Staging / hotfix bug-fix issue: \`${releaseBranch}\` and \`${hotfixStem ? hotfixBranch : 'hotfix/v*'}\` strictly accept non-breaking \`fix: <short-summary>\` (\`fix/*\`) tasks only (\`eggy task fix "<summary>" --release\` / \`--hotfix\`); all non-\`fix\` tasks branch exclusively from \`${devBranch}\`.
3. Release issue: \`release: v<major>.<minor>.<patch>\` (strictly higher than existing latest release)
4. Security vulnerabilities: DO NOT open a public issue — report privately via SECURITY.md.
-->

## Summary

<!-- Describe what needs to be done or released and why. -->

## Acceptance Criteria

- [ ]

## Mandatory Eggy Task Checklist (Strict Definition of Done)

- [ ] **1. Zero-Untested-Code Automated Tests Added/Updated:** Maintain 100% unit test coverage (zero untested code), plus integration tests, E2E tests, and UI component tests for every UI component.
- [ ] **2. \`README.md\` Synchronized:** Update \`README.md\` if this task relates to documented behavior or affects repository users/readers.
- [ ] **3. Full Test Suites Executed:** Run unit, integration, UI component, and E2E tests at the end of the task (100% pass).
- [ ] **4. Code Lint Executed (\`eslint --max-warnings=0\` Default):** Run code lint verification (\`eslint --max-warnings=0\` by default) with zero errors and zero warnings.
- [ ] **5. Zero-Risk Security Check Executed:** Run security checks (\`node scripts/verify-security.mjs\` + \`node scripts/verify-production-readiness.mjs\` / \`pnpm check:security\`) with zero security risks.
`

  const prTemplate = `<!--
MANDATORY PULL REQUEST RULES (enforced & auto-filled by eggysh/gitops):
1. Branch Topology:
   - Target \`${mainBranch}\`: ONLY accepts PRs from \`release/v*\` or \`hotfix/v*\` (Create a Merge Commit).
   - Target \`hotfix/v*\` / \`release/v*\`: ONLY accepts PRs from \`fix/*\` branches (Squash & Merge).
   - Target \`${devBranch}\`: ONLY accepts PRs from \`<type>/*\` branches (Squash & Merge) and trusted bots.
2. 1 Issue = 1 Branch = 1 Pull Request with identical title (individual commits inside a work branch may use distinct Conventional Commit messages; \`issues:\` and \`commits:\` are populated automatically).
3. Mandatory 5 Strict Eggy Task Rules: (1) 100% unit test coverage (zero untested code) + integration + E2E + UI component tests for every UI component added/updated, (2) README.md updated when user-facing/documented behavior changed, (3) unit/integration/component/E2E tests executed (100% pass), (4) code lint (eslint --max-warnings=0 default) executed with zero warnings/errors, and (5) zero-risk security checks (scripts/verify-security.mjs + scripts/verify-production-readiness.mjs) executed.
4. Release PRs targeting \`${mainBranch}\` (\`release: v<version>\`): include concise release notes (and \`BREAKING CHANGE:\` for major bumps), then promote via \`eggy production\` (or \`/production\` / \`/release\`) once checks pass.
-->
`

  const dependabotYml = `version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    target-branch: ${JSON.stringify(dependabotTargetBranch)}
    open-pull-requests-limit: 5
    commit-message:
      prefix: "chore"
    labels:
      - "dependencies"
    schedule:
      interval: weekly
      day: monday
    cooldown:
      default-days: 7
      exclude:
        - "eggysh/*"
    groups:
      eggysh:
        patterns:
          - "eggysh/*"
      codeql-action:
        patterns:
          - "github/codeql-action*"
      github-actions:
        patterns:
          - "*"
        exclude-patterns:
          - "eggysh/*"
        update-types:
          - "minor"
          - "patch"
  - package-ecosystem: npm
    directory: /
    target-branch: ${JSON.stringify(dependabotTargetBranch)}
    open-pull-requests-limit: 5
    commit-message:
      prefix: "chore"
    labels:
      - "dependencies"
    schedule:
      interval: weekly
      day: monday
    cooldown:
      default-days: 7
      exclude:
        - "@eggysh/*"
    groups:
      eggysh:
        patterns:
          - "@eggysh/*"
      npm-minor-and-patch:
        patterns:
          - "*"
        exclude-patterns:
          - "@eggysh/*"
        update-types:
          - "minor"
          - "patch"
`

  const eggyConfigJson = `${JSON.stringify(
    {
      gitopsMode: mode,
      dependabotMode: effectiveDependabotMode,
      ...(dependabotPoolBranch ? { dependabotPoolBranch } : {}),
      ...(effectiveDependabotMode === 'branch-pool'
        ? {
            dependabotPromote: {
              mode: 'rolling-pr',
              schedule: 'weekly',
              day: 'wednesday'
            }
          }
        : {}),
      ...(options.accountType === 'organization'
        ? { accountType: 'organization', devQueueLock: 'ready-only' }
        : {}),
      mainBranch,
      devBranch,
      releaseBranch,
      hotfixBranch: hotfixStem ? hotfixBranch : null,
      syncFloatingTags: options.syncFloatingTags ?? true,
      requiredChecks: ['test'],
      ...(effectiveBotSlug ? { botReviewer: effectiveBotSlug } : {}),
      reviewer: validReviewer,
      tester: validTester,
      ...(validMerger.provider !== 'builtin' ? { merger: validMerger } : {}),
      ...(projectType !== 'general' ? { projectType } : {}),
      ...(validShadcn ? { shadcn: validShadcn } : {}),
      ...(validBackend ? { backend: validBackend } : {}),
      ...(validAuth.enabled ? { auth: validAuth } : {}),
      ...(validEmail.provider !== 'none' ? { email: validEmail } : {}),
      ...(validMonitoring.provider !== 'none' ? { monitoring: validMonitoring } : {}),
      ...(Object.values(validStack).some((v) => v !== 'none') ? { stack: validStack } : {}),
      ...(projectPublishesNpmPackage(projectType) ||
      (options.customLayers?.publishPackage &&
        !projectHasWebFrontend(projectType) &&
        !projectHasBackend(projectType))
        ? {
            publishPackage: true,
            npmRegistry:
              options.distribution?.npm?.registryTarget === 'github-packages'
                ? 'github'
                : 'npmjs'
          }
        : options.customLayers?.publishPackage
          ? {
              npmRegistry:
                options.distribution?.npm?.registryTarget === 'github-packages'
                  ? 'github'
                  : 'npmjs'
            }
          : projectType !== 'general'
            ? { publishPackage: false }
            : {}),
      ...(options.botAssignee?.trim() ? { botAssignee: options.botAssignee.trim().replace(/^@+/, '') } : {}),
      ...(options.domains &&
      (options.domains.production || options.domains.staging || options.domains.development)
        ? { domains: options.domains }
        : options.domains === null ||
            (!projectHasWebFrontend(projectType) &&
              !projectHasBackend(projectType) &&
              !projectPublishesGitHubApp(projectType) &&
              projectType !== 'general')
          ? { domains: null }
          : {}),
      ...(options.domainSubdomains ? { domainSubdomains: options.domainSubdomains } : {}),
      ...(options.eggyPresetToken ? { eggyPresetToken: options.eggyPresetToken } : {}),
      ...(options.defaultTheme ? { defaultTheme: options.defaultTheme } : {}),
      ...(options.additionalDatabases && options.additionalDatabases.length > 0
        ? { additionalDatabases: options.additionalDatabases }
        : {}),
      ...(options.surfaces ? { surfaces: options.surfaces } : {}),
      ...(options.notifications ? { notifications: options.notifications } : {}),
      ...(options.paymentGateways && options.paymentGateways.length > 0
        ? { paymentGateways: options.paymentGateways }
        : {}),
      ...(options.customLayers ? { customLayers: options.customLayers } : {}),
      ...(hasGitHubMarketplace && options.distribution?.githubMarketplace
        ? { githubMarketplace: options.distribution.githubMarketplace }
        : {}),
      previewOnFeaturePrs: Boolean(options.previewOnFeaturePrs ?? false)
    },
    null,
    2
  )}\n`

  const tokenPolicyJson = `${JSON.stringify(
    {
      policies: [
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
            pull_requests: 'write'
          }
        },
        {
          workflow: 'release.yml',
          branch: mainBranch,
          events: ['push'],
          permissions: {
            contents: 'write',
            issues: 'write',
            pull_requests: 'write'
          }
        }
      ]
    },
    null,
    2
  )}\n`

  const presetVerifyRuns = [
    `      - name: Verify Zero-Risk Security Baseline\n        run: node scripts/verify-security.mjs`,
    `      - name: Verify GitHub & Production Readiness\n        run: node scripts/verify-production-readiness.mjs`,
    ...(validShadcn
      ? [
          `      - name: Verify UI Design System preset (${validShadcn.presetCode})\n        run: node scripts/verify-design-system.mjs`
        ]
      : []),
    ...(hasNextJs
      ? [
          `      - name: Verify Next.js App Router best practices\n        run: node scripts/verify-nextjs-best-practices.mjs`
        ]
      : []),
    ...(validBackend
      ? [
          `      - name: Verify Backend Architecture preset (${validBackend.framework} + ${validBackend.packageManager})\n        run: node scripts/verify-backend-architecture.mjs`
        ]
      : []),
    ...(hasGitHubMarketplace
      ? [
          `      - name: Verify GitHub Marketplace, Verified Tag & Package Readiness\n        run: node scripts/verify-marketplace-readiness.mjs`
        ]
      : [])
  ]
  const pnpmSetupStep = `      - uses: ${PNPM_SETUP_REF}\n`
  const ciTestStep = `      - name: Install dependencies & run automated tests\n        run: |\n          if [ -f package.json ]; then\n            if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; else pnpm install; fi\n            pnpm test\n          fi`
  const ciPresetBlock = `${pnpmSetupStep}      - uses: ${SETUP_NODE_REF}\n        with:\n          node-version: "24"\n${presetVerifyRuns.join('\n')}\n${ciTestStep}`

  const codecovCiPerms =
    validTester.provider === 'codecov' && validTester.useOidc
      ? `    permissions:\n      contents: read\n      id-token: write\n`
      : ''
  const codecovCiStep =
    validTester.provider === 'codecov'
      ? `\n      - name: Upload coverage to Codecov (${validTester.plan} plan)\n        if: always()\n        uses: ${CODECOV_REF}\n        with:\n          use_oidc: ${validTester.useOidc ? 'true' : 'false'}\n          fail_ci_if_error: false`
      : ''

  const ciYml = `name: CI

on:
  push:
    branches-ignore: [${JSON.stringify(mainBranch)}, "chore/dependabot"]
  pull_request:

permissions:
  contents: read

concurrency:
  group: ci-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
${codecovCiPerms}    steps:
      - uses: ${CHECKOUT_REF}
        with:
          persist-credentials: false
${ciPresetBlock}${codecovCiStep}

  dependency-review:
    if: github.event_name == 'pull_request' && (github.event.repository.private == false || vars.ENABLE_DEPENDENCY_REVIEW == 'true')
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      contents: read
      pull-requests: read
    steps:
      - uses: ${CHECKOUT_REF}
        with:
          persist-credentials: false
      - uses: ${DEPENDENCY_REVIEW_REF}
`

  const githubReleaseNotesConfigYml = `# GitHub Auto-Generated Release Notes categories (used by 'eggy release' & Eggy App)
changelog:
  exclude:
    authors:
      - dependabot
  categories:
    - title: "Breaking Changes"
      labels:
        - breaking
        - breaking-change
    - title: "Features"
      labels:
        - enhancement
        - feat
    - title: "Bug Fixes"
      labels:
        - bug
        - fix
        - hotfix
    - title: "Security"
      labels:
        - security
    - title: "Other Changes"
      labels:
        - "*"
`

  const packageYml = `name: Package

on:
  release:
    types: [published]

permissions:
  contents: read

concurrency:
  group: package-\${{ github.ref }}
  cancel-in-progress: false

jobs:
  publish-package:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: read
      packages: write
      id-token: write
      attestations: write
    steps:
      - uses: ${CHECKOUT_REF}
        with:
          persist-credentials: false
      - uses: ${PNPM_SETUP_REF}
      - id: detect
        name: Check package publish target (npmjs.com Signed Provenance vs GitHub Packages)
        run: |
          node -e '
            const fs = require("node:fs");
            let publishOverride = null;
            let npmRegistry = "npmjs";
            let publishGithubPackages = false;
            if (fs.existsSync(".github/eggy.json")) {
              try {
                const cfg = JSON.parse(fs.readFileSync(".github/eggy.json", "utf8"));
                if (typeof cfg.publishPackage === "boolean") publishOverride = cfg.publishPackage;
                if (typeof cfg.npmRegistry === "string") npmRegistry = cfg.npmRegistry;
                if (typeof cfg.publishGithubPackages === "boolean") publishGithubPackages = cfg.publishGithubPackages;
              } catch {}
            }
            if (publishOverride === false || !fs.existsSync("package.json")) {
              fs.appendFileSync(process.env.GITHUB_OUTPUT, "should_publish=false\\ntarget_npmjs=false\\ntarget_gh=false\\n");
              process.exit(0);
            }
            const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
            const should = pkg.private !== true && (publishOverride === true || Boolean(pkg.name));
            const targetNpmjs = should && npmRegistry !== "github";
            const targetGh = should && (publishGithubPackages || npmRegistry === "github");
            fs.appendFileSync(
              process.env.GITHUB_OUTPUT,
              \`should_publish=\${should ? "true" : "false"}\\ntarget_npmjs=\${targetNpmjs ? "true" : "false"}\\ntarget_gh=\${targetGh ? "true" : "false"}\\n\`
            );
          '
      - uses: ${SETUP_NODE_REF}
        if: steps.detect.outputs.should_publish == 'true'
        with:
          node-version: "24"
      - id: pack
        name: Stamp release SemVer, build, and pack artifact
        if: steps.detect.outputs.should_publish == 'true'
        env:
          RELEASE_TAG: \${{ github.event.release.tag_name }}
        run: |
          CLEAN_VER="\${RELEASE_TAG#v}"
          npm version "$CLEAN_VER" --no-git-tag-version --allow-same-version
          if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; else pnpm install; fi
          if node -e 'const p=require("./package.json");process.exit(p.scripts&&p.scripts.build?0:1)'; then
            pnpm run build
          fi
          if [ -f pnpm-lock.yaml ] && command -v pnpm >/dev/null 2>&1; then
            TARBALL=\$(pnpm pack --out "%s-%v.tgz" | tail -n 1)
          else
            TARBALL=\$(npm pack --silent | tail -n 1)
          fi
          printf 'tarball=%s\\n' "$TARBALL" >> "$GITHUB_OUTPUT"
      - name: Attest signed SLSA build provenance (Sigstore / GitHub Attestations)
        if: steps.detect.outputs.should_publish == 'true' && (github.event.repository.private == false || vars.ENABLE_ATTESTATIONS == 'true')
        uses: ${ATTEST_REF}
        with:
          subject-path: \${{ steps.pack.outputs.tarball }}
      - name: Publish signed & attested package to npmjs.com (Signed Provenance Badge)
        if: steps.detect.outputs.target_npmjs == 'true'
        env:
          NODE_AUTH_TOKEN: \${{ secrets.NPM_TOKEN }}
          TARBALL_PATH: \${{ steps.pack.outputs.tarball }}
          RELEASE_TAG: \${{ github.event.release.tag_name }}
          IS_PRIVATE_REPO: \${{ github.event.repository.private }}
        run: |
          NPM_DIST_TAG="latest"
          case "\${RELEASE_TAG#v}" in
            *-alpha.*) NPM_DIST_TAG="alpha" ;;
            *-beta.*)  NPM_DIST_TAG="beta" ;;
            *-rc.*)    NPM_DIST_TAG="rc" ;;
            *-*)       NPM_DIST_TAG="next" ;;
          esac
          HAS_NPM_TOKEN="false"
          TMP_NPMRC=""
          cleanup_npmjs() { rm -f "$TMP_NPMRC" 2>/dev/null || true; }
          trap cleanup_npmjs EXIT
          if [ -n "\${NODE_AUTH_TOKEN:-}" ]; then
            HAS_NPM_TOKEN="true"
            TMP_NPMRC="$(mktemp "\${RUNNER_TEMP:-/tmp}/npmrc.npmjs.XXXXXX")"
            chmod 600 "$TMP_NPMRC"
            printf '//registry.npmjs.org/:_%s=\${NODE_AUTH_TOKEN}\\n' "authToken" > "$TMP_NPMRC"
            export NPM_CONFIG_USERCONFIG="$TMP_NPMRC"
          else
            unset NODE_AUTH_TOKEN
            unset NPM_CONFIG_USERCONFIG
          fi
          if [ "$IS_PRIVATE_REPO" = "false" ]; then
            if [ "$HAS_NPM_TOKEN" = "true" ]; then
              npm publish "$TARBALL_PATH" --provenance --access public --tag "$NPM_DIST_TAG"
            else
              node -e 'const [maj,min]=process.argv[1].split(".").map(Number); process.exit(maj>11||(maj===11&&min>=15)?0:1)' "$(npm --version)" || npm install -g npm@latest
              set +e
              NPM_PUB_OUT="$(npm publish "$TARBALL_PATH" --provenance --access public --tag "$NPM_DIST_TAG" 2>&1)"
              NPM_PUB_STATUS=$?
              set -e
              printf '%s\\n' "$NPM_PUB_OUT"
              if [ "$NPM_PUB_STATUS" -ne 0 ]; then
                if printf '%s\\n' "$NPM_PUB_OUT" | grep -Eiq 'OIDC permission denied for this action'; then
                  echo "::warning::npmjs.com Trusted Publisher allows 'npm stage publish' only; staging release via 'npm stage publish'. Approve with 'eggy npm approve' (or run 'eggy npm trust' once locally for hands-free direct OIDC publishing forever)."
                  npm stage publish "$TARBALL_PATH" --access public --tag "$NPM_DIST_TAG"
                else
                  echo "::error::npmjs.com publish failed. Run 'eggy npm trust' once locally to configure tokenless GitHub Actions OIDC Trusted Publishing (zero manual /access browser setup) or configure NPM_TOKEN."
                  exit "$NPM_PUB_STATUS"
                fi
              fi
            fi
          elif [ "$HAS_NPM_TOKEN" = "true" ]; then
            echo "::warning::Sigstore public provenance badge on npmjs.com requires a public GitHub repository; publishing without --provenance."
            npm publish "$TARBALL_PATH" --tag "$NPM_DIST_TAG"
          else
            echo "::notice::Configure NPM_TOKEN (or npmjs OIDC Trusted Publishing on a public repository) to publish to npmjs.com."
          fi
      - name: Publish signed & attested package to GitHub Packages (optional)
        if: steps.detect.outputs.target_gh == 'true'
        env:
          NODE_AUTH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          TARBALL_PATH: \${{ steps.pack.outputs.tarball }}
          RELEASE_TAG: \${{ github.event.release.tag_name }}
          GH_OWNER_SCOPE: \${{ github.repository_owner }}
        run: |
          NPM_DIST_TAG="latest"
          case "\${RELEASE_TAG#v}" in
            *-alpha.*) NPM_DIST_TAG="alpha" ;;
            *-beta.*)  NPM_DIST_TAG="beta" ;;
            *-rc.*)    NPM_DIST_TAG="rc" ;;
            *-*)       NPM_DIST_TAG="next" ;;
          esac
          GHPKG_NPMRC="$(mktemp "\${RUNNER_TEMP:-/tmp}/npmrc.ghpkg.XXXXXX")"
          GHPKG_TMP_DIR=""
          cleanup_ghpkg() {
            rm -f "$GHPKG_NPMRC" 2>/dev/null || true
            if [ -n "$GHPKG_TMP_DIR" ] && [ -d "$GHPKG_TMP_DIR" ]; then
              rm -rf "$GHPKG_TMP_DIR" 2>/dev/null || true
            fi
          }
          trap cleanup_ghpkg EXIT
          chmod 600 "$GHPKG_NPMRC"
          printf '//npm.pkg.github.com/:_%s=%s\\nalways-auth=true\\n' "authToken" "\${NODE_AUTH_TOKEN}" > "$GHPKG_NPMRC"
          GH_OWNER_LOWER="$(printf '%s' "$GH_OWNER_SCOPE" | tr '[:upper:]' '[:lower:]')"
          PKG_NAME="$(node -p 'try { String(require("./package.json").name || "").toLowerCase() } catch { "" }')"
          if [[ "$PKG_NAME" == "@\${GH_OWNER_LOWER}/"* ]]; then
            NPM_CONFIG_USERCONFIG="$GHPKG_NPMRC" npm publish "$TARBALL_PATH" --registry "https://npm.pkg.github.com" --tag "$NPM_DIST_TAG"
          else
            GHPKG_TMP_DIR="$(mktemp -d "\${RUNNER_TEMP:-/tmp}/ghpkg.pkg.XXXXXX")"
            tar -xzf "$TARBALL_PATH" -C "$GHPKG_TMP_DIR"
            node -e '
              const fs = require("node:fs");
              const p = process.argv[1] + "/package/package.json";
              const owner = process.argv[2];
              const pkg = JSON.parse(fs.readFileSync(p, "utf8"));
              const base = String(pkg.name || "pkg").replace(/^@[^/]+\\//, "").replace(/[^a-z0-9._-]/gi, "-").toLowerCase() || "pkg";
              pkg.name = "@" + owner + "/" + base;
              pkg.publishConfig = Object.assign({}, pkg.publishConfig, { registry: "https://npm.pkg.github.com" });
              fs.writeFileSync(p, JSON.stringify(pkg, null, 2) + "\\n");
            ' "$GHPKG_TMP_DIR" "$GH_OWNER_LOWER"
            NPM_CONFIG_USERCONFIG="$GHPKG_NPMRC" npm publish "$GHPKG_TMP_DIR/package" --registry "https://npm.pkg.github.com" --tag "$NPM_DIST_TAG"
          fi
`

  const codeqlBranches = [...new Set([mainBranch, devBranch])].map((b) => JSON.stringify(b)).join(', ')
  const codeqlYml = `name: CodeQL

on:
  push:
    branches: [${codeqlBranches}]
  pull_request:
    branches: [${codeqlBranches}]
  schedule:
    - cron: "30 2 * * 1"

permissions:
  contents: read

concurrency:
  group: codeql-\${{ github.workflow }}-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  analyze:
    name: Analyze (javascript-typescript)
    if: github.event.repository.private == false || vars.ENABLE_CODEQL == 'true'
    runs-on: ubuntu-latest
    timeout-minutes: 15
    permissions:
      actions: read
      contents: read
      security-events: write
    steps:
      - uses: ${CHECKOUT_REF}
        with:
          persist-credentials: false
      - uses: ${CODEQL_INIT_REF}
        with:
          languages: javascript-typescript
          build-mode: none
      - uses: ${CODEQL_ANALYZE_REF}
        with:
          category: "/language:javascript-typescript"
`

  const branchInputsTen = renderGitopsBranchInputs(mainBranch, devBranch, '          ')
  const branchInputsWithHeader = branchInputsTen ? `\n${branchInputsTen}` : ''
  const validateStepBlock = branchInputsTen
    ? `      - uses: ${GITOPS_REF}\n        with:\n${branchInputsTen}`
    : `      - uses: ${GITOPS_REF}`

  const issueYml = `name: Issue

on:
  issues:
    types: [opened, edited, reopened]

permissions:
  contents: read
  issues: write
  id-token: write

concurrency:
  group: issue-\${{ github.event.issue.number }}
  cancel-in-progress: false

jobs:
  issue:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: ${GITOPS_REF}
        with:
          mode: issue
          use-oidc: "true"
          broker-url: "https://api.eggy.sh"
          github-token: \${{ github.token }}${branchInputsWithHeader}
`

  const prYml = `name: Pull Request

on:
  pull_request:
    types: [opened, edited, synchronize, reopened, ready_for_review, converted_to_draft]
  pull_request_target:
    types: [closed]
  issue_comment:
    types: [created]

permissions:
  contents: read

jobs:
  validate:
    if: github.event_name == 'pull_request'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    concurrency:
      group: pr-validate-\${{ github.event.pull_request.number }}
      cancel-in-progress: true
    permissions:
      contents: read
      issues: write
      pull-requests: write
    steps:
${validateStepBlock}

  merge-release:
    if: >-
      github.event_name == 'issue_comment' &&
      github.event.issue.pull_request != null &&
      github.event.issue.state == 'open' &&
      (github.event.comment.body == '/production' || startsWith(github.event.comment.body, '/production ') || github.event.comment.body == '/release' || startsWith(github.event.comment.body, '/release ') || github.event.comment.body == '/sync-dev' || startsWith(github.event.comment.body, '/sync-dev ')) &&
      contains(fromJSON('["OWNER","MEMBER","COLLABORATOR"]'), github.event.comment.author_association)
    runs-on: ubuntu-latest
    timeout-minutes: 5
    concurrency:
      group: pr-merge-\${{ github.event.issue.number }}
      cancel-in-progress: false
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: ${GITOPS_REF}
        with:
          mode: pr-merge
          use-oidc: "true"
          broker-url: "https://api.eggy.sh"
          github-token: \${{ github.token }}${branchInputsWithHeader}

  close-linked-issue:
    if: github.event_name == 'pull_request_target' && github.event.action == 'closed'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    concurrency:
      group: pr-close-\${{ github.event.pull_request.number }}
      cancel-in-progress: false
    permissions:
      checks: write
      contents: write
      issues: write
      pull-requests: write
    steps:
${validateStepBlock}
`

  const releaseYml = `name: Release

on:
  push:
    branches: [${JSON.stringify(mainBranch)}]

permissions:
  contents: read

concurrency:
  group: release-\${{ github.ref }}
  cancel-in-progress: false

jobs:
  verify:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: ${CHECKOUT_REF}
        with:
          persist-credentials: false
${ciPresetBlock}

  release:
    needs: [verify]
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: write
      id-token: write
    outputs:
      version: \${{ steps.gitops.outputs.version }}
      tag: \${{ steps.gitops.outputs.tag }}
    steps:
      - id: gitops
        uses: ${GITOPS_REF}
        with:
          mode: release
          use-oidc: "true"
          broker-url: "https://api.eggy.sh"
          github-token: \${{ github.token }}${branchInputsWithHeader}
`

  const claudeAndGeminiImports = [
    '@AGENTS.md',
    '@eggy/GITFLOW_STRICT.md',
    '@eggy/AI_AUTOPILOT.md',
    ...(validShadcn ? ['@eggy/DESIGN_SYSTEM.md'] : []),
    ...(hasNextJs ? ['@eggy/NEXTJS_BEST_PRACTICES.md'] : []),
    ...(validBackend ? ['@eggy/BACKEND_ARCHITECTURE.md'] : []),
    '@eggy/THIRD_PARTY_STACK.md',
    '@eggy/PRODUCTION_READINESS.md',
    '@eggy/SECRET_ENV_POLICY.md'
  ]
  const claudeAndGeminiMd = `${claudeAndGeminiImports.join('\n')}\n`

  const resolvedWorkflowMode: 'app' | 'unified-action' =
    mode === 'actions' ? 'unified-action' : 'app'
  const blueprintParams = {
    repoName,
    owner,
    mainBranch,
    devBranch,
    hotfixBranch,
    projectType,
    workflowMode: resolvedWorkflowMode,
    hasDedicatedPackageWorkflow: true,
    hasShadcn: Boolean(validShadcn),
    shadcnPresetCode: validShadcn?.presetCode,
    hasNextJs,
    hasBackend: Boolean(validBackend),
    auth: validAuth,
    email: validEmail,
    monitoring: validMonitoring,
    stack: validStack
  }

  const filesToWrite: Array<[string, string]> = [
    ['.editorconfig', editorconfig],
    ['.gitattributes', gitattributes],
    ['AGENTS.md', agentsMd],
    ['CLAUDE.md', claudeAndGeminiMd],
    ['GEMINI.md', claudeAndGeminiMd],
    ['CODE_OF_CONDUCT.md', codeOfConduct],
    ['CONTRIBUTING.md', contributingMd],
    ['SECURITY.md', securityMd],
    ['SUPPORT.md', supportMd],
    ['eggy/README.md', buildEggyDirectoryReadme(blueprintParams)],
    [
      'eggy/GITFLOW_STRICT.md',
      buildEggyGitflowStrictMarkdown({
        repoName,
        mainBranch,
        devBranch,
        hotfixBranch,
        releaseBranch,
        projectType,
        domains: options.domains ?? null
      })
    ],
    ['eggy/AI_AUTOPILOT.md', buildEggyAiAutopilotMarkdown(blueprintParams)],
    [
      'eggy/PRODUCTION_READINESS.md',
      buildProductionReadinessMarkdown({
        repoName,
        mainBranch,
        devBranch,
        dependabotTargetBranch,
        projectType
      })
    ],
    [
      'eggy/SECRET_ENV_POLICY.md',
      buildEggySecretEnvPolicyMarkdown({ repoName })
    ],
    ['eggy/THIRD_PARTY_STACK.md', buildThirdPartyStackMarkdown(blueprintParams)],
    [
      'eggy/FEATURES_SETUP.md',
      buildFeaturesGuideMarkdown({
        repoName,
        auth: validAuth,
        email: validEmail,
        monitoring: validMonitoring,
        stack: validStack,
        projectType,
        workflowMode: resolvedWorkflowMode,
        hasDedicatedPackageWorkflow: true,
        domains: options.domains ?? null
      })
    ],
    ['eggy/scaffolding/integrations-blueprint.ts', buildIntegrationsBlueprintTs()],
    ['eggy/scaffolding/secret-env-policy.ts', buildSecretEnvPolicyScaffoldTs()],
    ['eggy/scaffolding/unit-and-ui.test.ts', buildUnitAndUiTestBlueprintTs(repoName)],
    ['eggy/scaffolding/e2e.spec.ts', buildPlaywrightE2ESpecBlueprintTs(repoName)],
    ['eggy/scaffolding/playwright.config.ts', buildPlaywrightBlueprintTs()],
    ['scripts/verify-production-readiness.mjs', buildVerifyProductionReadinessScript()],
    ['scripts/verify-security.mjs', buildVerifySecurityScriptMjs(repoName)],
    [PRE_COMMIT_HOOK_PATH, renderPreCommitHook(protectedBranches)],
    [PRE_PUSH_HOOK_PATH, renderPrePushHook(protectedBranches)],
    [
      PRE_MERGE_COMMIT_HOOK_PATH,
      renderPreMergeCommitHook(devBranch, [
        mainBranch,
        hotfixBranch,
        releaseBranch,
        ...(dependabotPoolBranch ? [dependabotPoolBranch] : [])
      ])
    ],
    [
      REFERENCE_TRANSACTION_HOOK_PATH,
      renderReferenceTransactionHook(devBranch, [
        mainBranch,
        hotfixBranch,
        releaseBranch,
        ...(dependabotPoolBranch ? [dependabotPoolBranch] : [])
      ])
    ],
    [POST_CHECKOUT_HOOK_PATH, renderPostCheckoutHook(mainBranch, devBranch)],
    [POST_MERGE_HOOK_PATH, renderPostMergeHook(mainBranch, devBranch)],
    ['.github/CODEOWNERS', codeowners],
    ['.github/ISSUE_TEMPLATE.md', issueTemplate],
    ['.github/PULL_REQUEST_TEMPLATE.md', prTemplate],
    ['.github/copilot-instructions.md', copilotInstructions],
    ['.github/dependabot.yml', dependabotYml],
    ['.github/release.yml', githubReleaseNotesConfigYml],
    ['.github/eggy.json', eggyConfigJson],
    ['.github/eggy-token-policy.json', tokenPolicyJson],
    ['.github/workflows/ci.yml', ciYml],
    ['.github/workflows/codeql.yml', codeqlYml],
    ['.github/workflows/package.yml', packageYml],
    ['.github/workflows/issue.yml', issueYml],
    ['.github/workflows/pr.yml', prYml],
    ['.github/workflows/release.yml', releaseYml],
    ...(validReviewer.provider === 'coderabbit'
      ? [
          [
            '.coderabbit.yaml',
            buildCodeRabbitYamlContent({
              reviewer: validReviewer,
              mainBranch,
              devBranch,
              releaseBranch,
              hotfixBranch,
              isPublic: options.isPublic ?? true
            })
          ] as [string, string]
        ]
      : []),
    ...(validTester.provider === 'codecov'
      ? [['codecov.yml', buildCodecovYamlContent(validTester)] as [string, string]]
      : []),
    ...(validMerger.provider === 'mergify'
      ? [
          [
            '.mergify.yml',
            buildMergifyYamlContent({
              devBranch,
              mainBranch,
              requiredChecks: ['test'],
              accountType: options.accountType ?? 'personal',
              mergerPlan: validMerger.plan
            })
          ] as [string, string]
        ]
      : [])
  ]

  if (validShadcn) {
    filesToWrite.push(
      ['eggy/DESIGN_SYSTEM.md', buildDesignSystemMarkdown(validShadcn)],
      ['eggy/FULLSTACK_APP_BLUEPRINT.md', buildFullstackAppBlueprintMarkdown(blueprintParams)],
      ['eggy/scaffolding/fullstack-ui-blocks.tsx', buildFullstackUiBlocksTsx(blueprintParams)],
      ['scripts/verify-design-system.mjs', buildVerifyDesignSystemScript(validShadcn)]
    )
    if (hasNextJs) {
      filesToWrite.push(
        ['eggy/NEXTJS_BEST_PRACTICES.md', buildNextJsBestPracticesMarkdown(validShadcn)],
        [
          'scripts/verify-nextjs-best-practices.mjs',
          buildVerifyNextJsBestPracticesScript(validShadcn)
        ]
      )
    }
    if (validShadcn.monorepo) {
      const webAgentsImports = hasNextJs
        ? `@../../AGENTS.md\n@../../eggy/DESIGN_SYSTEM.md\n@../../eggy/NEXTJS_BEST_PRACTICES.md`
        : `@../../AGENTS.md\n@../../eggy/DESIGN_SYSTEM.md`
      const webAgentsNextClause = hasNextJs
        ? `, strictly obey \`eggy/NEXTJS_BEST_PRACTICES.md\`, and pass both \`node scripts/verify-design-system.mjs\` and \`node scripts/verify-nextjs-best-practices.mjs\`.`
        : ` and pass \`node scripts/verify-design-system.mjs\`.`
      filesToWrite.push(
        [
          'apps/web/AGENTS.md',
          `${webAgentsImports}\n\n# Web Application UI Rule (\`apps/web\`)\n\nAll pages, layouts, charts, and components in \`apps/web\` MUST strictly follow \`eggy/DESIGN_SYSTEM.md\` (official \`shadcn\` preset \`${validShadcn.presetCode}\`, \`rtl: ${validShadcn.rtl}\`, \`pointer: ${validShadcn.pointer}\`)${webAgentsNextClause} Whenever a completed prompt modifies any file, finish by running \`eggy commit --check\` (or \`npx --yes @eggysh/cli@latest commit --check\`) from the repository root without pushing (\`1 prompt completed = 1 new local commit\`).\n`
        ],
        [
          'packages/ui/AGENTS.md',
          `@../../AGENTS.md\n@../../eggy/DESIGN_SYSTEM.md\n\n# Shared UI Package Rule (\`packages/ui\`)\n\n\`packages/ui\` is locked to official \`shadcn\` preset \`${validShadcn.presetCode}\` (\`rtl: ${validShadcn.rtl}\`, \`pointer: ${validShadcn.pointer}\`). Never drift from \`eggy/DESIGN_SYSTEM.md\`, always verify with \`node scripts/verify-design-system.mjs\`, and finish every prompt that changes files with \`eggy commit --check\` (or \`npx --yes @eggysh/cli@latest commit --check\`) without pushing (\`1 prompt completed = 1 new local commit\`).\n`
        ]
      )
    }
  }

  if (validBackend) {
    const featureEnvLines = hasFeatures
      ? buildFeaturesEnvLines(validAuth, validEmail, repoName, validMonitoring, validStack)
      : []
    const combinedEnvExample =
      featureEnvLines.length > 0
        ? `${buildBackendEnvExampleContent(validBackend).trimEnd()}\n\n${featureEnvLines.join('\n')}\n`
        : buildBackendEnvExampleContent(validBackend)
    filesToWrite.push(
      ['eggy/BACKEND_ARCHITECTURE.md', buildBackendArchitectureMarkdown(validBackend)],
      ['scripts/verify-backend-architecture.mjs', buildVerifyBackendArchitectureScript(validBackend)],
      ['nest-cli.json', buildNestCliJsonContent(validBackend)],
      ['.env.example', combinedEnvExample]
    )
    if (validBackend.monorepo || validShadcn?.monorepo) {
      filesToWrite.push([
        'pnpm-workspace.yaml',
        buildPnpmWorkspaceYaml({
          includePrismaBuilds: validBackend.database !== 'none' && validBackend.orm === 'prisma'
        })
      ])
    }
    if (validBackend.monorepo) {
      filesToWrite.push([
        'apps/api/AGENTS.md',
        `@../../AGENTS.md\n@../../eggy/BACKEND_ARCHITECTURE.md\n\n# NestJS Monorepo Backend Rule (\`apps/api\`)\n\nAll modules, controllers, services, database schemas, and serverless entrypoints in \`apps/api\` MUST strictly follow \`eggy/BACKEND_ARCHITECTURE.md\` (\`${validBackend.framework}\`, \`${validBackend.packageManager}\`, \`${validBackend.database}/${validBackend.orm}/${validBackend.databaseProvider}\`, \`${validBackend.deployment}\`), pass \`node scripts/verify-backend-architecture.mjs\`, and finish every prompt that changes files with \`eggy commit --check\` (or \`npx --yes @eggysh/cli@latest commit --check\`) without pushing (\`1 prompt completed = 1 new local commit\`).\n`
      ])
    }
    if (validBackend.database !== 'none' && validBackend.orm === 'prisma') {
      const prefix = validBackend.monorepo ? 'apps/api/' : ''
      filesToWrite.push(
        [`${prefix}prisma/schema.prisma`, buildPrismaSchemaContent(validBackend)],
        [`${prefix}prisma.config.ts`, buildPrismaConfigTsContent(validBackend)]
      )
    }
    if (validBackend.deployment === 'vercel') {
      const prefix = validBackend.monorepo ? 'apps/api/' : ''
      filesToWrite.push(
        [
          `${prefix}vercel.json`,
          buildBackendVercelJsonContent(validBackend, {
            mainBranch,
            devBranch,
            hotfixBranch,
            dedupeBuilds: Boolean(options.vercelDedupeBuilds)
          })
        ],
        [
          '.github/workflows/vercel-deploy.yml',
          buildBackendVercelDeployWorkflowYaml(mainBranch, devBranch)
        ],
        ['eggy/VERCEL_INTEGRATIONS.md', buildVercelDeploymentGuideMarkdown(repoName, mainBranch)]
      )
      if (validBackend.nestjsMau) {
        filesToWrite.push(
          [`${prefix}mau.json`, buildBackendMauJsonContent(validBackend, repoName)],
          [
            '.github/workflows/mau-deploy.yml',
            buildBackendMauDeployWorkflowYaml(validBackend, mainBranch)
          ],
          ['eggy/NESTJS_MAU_DEPLOYMENT.md', buildNestJsMauGuideMarkdown(repoName, mainBranch)]
        )
      }
    } else if (validBackend.deployment === 'mau') {
      const prefix = validBackend.monorepo ? 'apps/api/' : ''
      filesToWrite.push(
        [`${prefix}mau.json`, buildBackendMauJsonContent(validBackend, repoName)],
        [
          '.github/workflows/mau-deploy.yml',
          buildBackendMauDeployWorkflowYaml(validBackend, mainBranch)
        ],
        ['eggy/NESTJS_MAU_DEPLOYMENT.md', buildNestJsMauGuideMarkdown(repoName, mainBranch)]
      )
    } else if (validBackend.deployment === 'coolify') {
      const resolveRealWithTail = (targetPath: string): string => {
        let cur = resolve(targetPath)
        const tail: string[] = []
        while (!existsSync(cur)) {
          const parent = dirname(cur)
          if (parent === cur) break
          tail.unshift(basename(cur))
          cur = parent
        }
        const realBase = existsSync(cur) ? realpathSync(cur) : cur
        return tail.length > 0 ? join(realBase, ...tail) : realBase
      }
      const realLocalPath = resolveRealWithTail(localPath)
      const backofficeStaffStorePaths: string[] = []
      const pushLiteralStoreCandidate = (literalVal: string | undefined): void => {
        const cleaned = String(literalVal || '').trim()
        if (!cleaned) return
        const absLex = resolve(localPath, cleaned)
        backofficeStaffStorePaths.push(
          join(resolveRealWithTail(dirname(absLex)), basename(absLex)),
          resolveRealWithTail(absLex)
        )
      }
      const parseDotEnvStoreCandidate = (rawVal: string | undefined): string => {
        const trimmed = String(rawVal || '').trim()
        if (!trimmed) return ''
        const quote = trimmed[0]
        if (quote === '`') {
          throw new Error(
            'BACKOFFICE_STAFF_STORE_PATH in .env* must not use backtick quotes; configure a plain, single-quoted, or double-quoted literal path.'
          )
        }
        if (quote === '"') {
          let end = -1
          for (let i = 1; i < trimmed.length; i += 1) {
            if (trimmed[i] === '\\') {
              i += 1
              continue
            }
            if (trimmed[i] === '"') {
              end = i
              break
            }
          }
          if (end > 0) {
            const rest = trimmed.slice(end + 1).trim()
            if (!rest || rest.startsWith('#')) {
              const inner = trimmed.slice(1, end)
              let out = ''
              for (let i = 0; i < inner.length; i += 1) {
                if (inner[i] === '$') {
                  throw new Error(
                    "BACKOFFICE_STAFF_STORE_PATH in .env* must not contain unescaped '$' variable expansion; configure a literal path or escape '\\$'."
                  )
                }
                if (inner[i] === '\\' && i + 1 < inner.length) {
                  const nxt = inner[i + 1]
                  if (nxt === '$') {
                    out += '$'
                    i += 1
                    continue
                  }
                  if (nxt === 'n' || nxt === 'r') {
                    throw new Error(
                      'BACKOFFICE_STAFF_STORE_PATH must not contain newline or carriage-return characters.'
                    )
                  }
                  out += `\\${nxt}`
                  i += 1
                  continue
                }
                out += inner[i]
              }
              return out.trim()
            }
          }
        }
        let val = trimmed
        if (quote === "'") {
          const end = trimmed.indexOf("'", 1)
          if (end > 0) {
            const rest = trimmed.slice(end + 1).trim()
            val =
              !rest || rest.startsWith('#')
                ? trimmed.slice(1, end).trim()
                : trimmed.replace(/^['"]|['"]$/g, '').trim()
          } else {
            val = trimmed.replace(/^['"]|['"]$/g, '').trim()
          }
        } else if (quote === '"') {
          val = trimmed.replace(/^['"]|['"]$/g, '').trim()
        } else {
          const hashIdx = trimmed.indexOf('#')
          val = (hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed).trim()
        }
        let out = ''
        for (let i = 0; i < val.length; i += 1) {
          if (val[i] === '$') {
            let bs = 0
            while (i - 1 - bs >= 0 && val[i - 1 - bs] === '\\') bs += 1
            if (bs % 2 === 0) {
              throw new Error(
                "BACKOFFICE_STAFF_STORE_PATH in .env* must not contain unescaped '$' variable expansion; configure a literal path or escape '\\$'."
              )
            }
            out = `${out.slice(0, -1)}$`
            continue
          }
          out += val[i]
        }
        return out
      }
      pushLiteralStoreCandidate(process.env.BACKOFFICE_STAFF_STORE_PATH)
      for (const envFile of [
        join(localPath, '.env'),
        join(localPath, '.env.local'),
        join(localPath, '.env.development'),
        join(localPath, '.env.development.local'),
        join(localPath, '.env.production'),
        join(localPath, '.env.production.local'),
        join(localPath, 'apps', 'backoffice', '.env'),
        join(localPath, 'apps', 'backoffice', '.env.local'),
        join(localPath, 'apps', 'backoffice', '.env.development'),
        join(localPath, 'apps', 'backoffice', '.env.development.local'),
        join(localPath, 'apps', 'backoffice', '.env.production'),
        join(localPath, 'apps', 'backoffice', '.env.production.local')
      ]) {
        if (!existsSync(envFile)) continue
        for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
          const s = line.trim()
          if (!s || s.startsWith('#')) continue
          const m = /^(?:export\s+)?BACKOFFICE_STAFF_STORE_PATH\s*=\s*(.*)$/.exec(s)
          if (m && m[1] !== undefined) pushLiteralStoreCandidate(parseDotEnvStoreCandidate(m[1]))
        }
      }
      filesToWrite.push(
        ['Dockerfile', buildBackendCoolifyDockerfile(validBackend)],
        [
          '.dockerignore',
          buildBackendDockerignoreContent({
            backofficeStaffStorePaths,
            contextRoot: realLocalPath
          })
        ],
        [
          'coolify.compose.yaml',
          buildBackendCoolifyComposeYaml(validBackend, repoName, mainBranch)
        ],
        [
          '.github/workflows/coolify-deploy.yml',
          buildBackendCoolifyDeployWorkflowYaml(mainBranch, devBranch)
        ],
        [
          'eggy/COOLIFY_SELF_HOSTING.md',
          buildCoolifySelfHostingGuideMarkdown(repoName, mainBranch)
        ]
      )
    }
  }

  if (hasFeatures && !validBackend) {
    filesToWrite.push([
      '.env.example',
      `${buildFeaturesEnvLines(validAuth, validEmail, repoName, validMonitoring, validStack).join('\n')}\n`
    ])
  }
  if (hasFeatures) {
    filesToWrite.push(
      ['scripts/provision-auth-mfa.mjs', buildProvisionAuthMfaScriptMjs(repoName)],
      ['scripts/provision-oauth.mjs', buildProvisionOAuthScriptMjs(repoName)],
      ['scripts/provision-messaging.mjs', buildProvisionMessagingScriptMjs(repoName)],
      ['scripts/provision-notifications.mjs', buildProvisionNotificationsScriptMjs(repoName)]
    )
  }

  if (options.additionalDatabases && options.additionalDatabases.length > 0) {
    const dbRows = options.additionalDatabases
      .map(
        (d, idx) =>
          `| ${idx + 2} | \`${d.engine}\` | \`${d.orm}\` | \`${d.provider}\` |`
      )
      .join('\n')
    filesToWrite.push([
      'eggy/MULTI_DATABASE_ARCHITECTURE.md',
      `# Multi-Database Engine Architecture — ${repoName}\n\n| # | Engine | Data Layer / ORM / SDK | Cloud Host |\n| --- | --- | --- | --- |\n| 1 | \`${validBackend?.database ?? 'postgres'}\` | \`${validBackend?.orm ?? 'prisma'}\` | \`${validBackend?.databaseProvider ?? 'supabase'}\` |\n${dbRows}\n`
    ])
  }

  if (options.surfaces) {
    filesToWrite.push([
      'eggy/APP_SURFACES.json',
      `${JSON.stringify(options.surfaces, null, 2)}\n`
    ])
    if (options.surfaces.backoffice) {
      const boBrand =
        repoName
          .split(/[-_\s]+/)
          .filter(Boolean)
          .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
          .join(' ') || 'Starter App'
      filesToWrite.push(
        [
          'eggy/BACKOFFICE_BLUEPRINT.md',
          buildBackofficeBlueprintMarkdown({
            brandName: boBrand,
            repoName,
            presetCode: validShadcn?.presetCode ?? 'b44FiwNyC',
            defaultTheme: options.defaultTheme ?? 'dark',
            backofficeOrigin: options.domains?.production
              ? `https://backoffice.${options.domains.production.replace(/^https?:\/\//i, '').split('/', 1)[0] ?? ''}`
              : 'http://localhost:3005'
          })
        ],
        [
          'eggy/scaffolding/backoffice-ui-blocks.tsx',
          buildBackofficeScaffoldingBlocksTsx({ brandName: boBrand })
        ]
      )
    }
  }

  if (options.notifications) {
    filesToWrite.push([
      'eggy/NOTIFICATIONS_REALTIME.md',
      `# Notifications & Realtime Architecture — ${repoName}\n\n- **In-App Notification Center**: \`${options.notifications.inAppCenter}\`\n- **Web Push (W3C VAPID)**: \`${options.notifications.webPushVapid}\`\n- **Transactional Email Alerts**: \`${options.notifications.emailAlerts}\`\n- **Desktop Native Tray IPC**: \`${options.notifications.desktopIpc}\`\n- **Realtime Transport**: \`${options.notifications.realtimeTransport}\`\n`
    ])
  }

  if (options.paymentGateways && options.paymentGateways.length > 0) {
    const selectedGateways = CREATE_PAYMENT_GATEWAY_CATALOG.filter((g) =>
      options.paymentGateways!.includes(g.id)
    )
    const gatewaySections = selectedGateways
      .map(
        (g) =>
          `## ${g.name} (\`${g.id}\` — ${g.feeBadge})\n\n- ${g.summary}\n- Pricing: ${g.pricingUrl}\n- Developer API Keys: ${g.consoleUrl}\n`
      )
      .join('\n')
    filesToWrite.push([
      'eggy/PAYMENT_GATEWAYS_BLUEPRINT.md',
      `# Payment Gateways Blueprint — ${repoName}\n\nVerify webhook HMAC/Svix signatures using raw request bytes before mutating billing or order state.\n\n${gatewaySections}`
    ])
  }

  if (options.aiPromptConfig && options.aiPromptConfig.prompt.trim()) {
    filesToWrite.push([
      'eggy/INITIAL_AI_PROMPT.md',
      `# Initial AI Product Prompt — ${repoName}\n\n- **Recommended Model**: \`${options.aiPromptConfig.model}\`\n- **Thinking Level**: \`${options.aiPromptConfig.thinkingLevel}\`\n\n---\n\n${options.aiPromptConfig.prompt.trim()}\n\n---\n\n## Mandatory Completion Rule (\`1 Prompt Completed = 1 Local Commit\`)\n\nObey \`AGENTS.md\`, \`eggy/GITFLOW_STRICT.md\`, and \`eggy/AI_AUTOPILOT.md\`: never create branches manually via \`git checkout -b\` / \`git switch -c\` (always use \`eggy task\` so the 1:1 GitHub Issue and remote branch are created immediately; \`release/*\` and \`hotfix/v*\` strictly accept non-breaking \`fix/*\` branches only, so automatically run \`eggy task <type> "<summary>"\` onto \`${devBranch}\` whenever any non-\`fix\` task is requested, keeping only standing \`${mainBranch}\` and \`${devBranch}\` branches locally once tasks merge). After completing this prompt (and after every subsequent prompt that modifies any file), ensure 100% of checks pass and run \`eggy commit --check\` (or \`npx --yes @eggysh/cli@latest commit --check\` if \`eggy\` is not globally installed) before ending your reply — producing **1 new local commit per completed prompt** without pushing.\n`
    ])
  }

  const extraEnvLines: string[] = []
  if (options.surfaces?.backoffice) {
    extraEnvLines.push(
      ...buildBackofficeEnvLines({
        backofficeOrigin: options.domains?.production
          ? `https://backoffice.${options.domains.production.replace(/^https?:\/\//i, '').split('/', 1)[0] ?? ''}`
          : 'http://localhost:3005'
      })
    )
  }
  if (options.additionalDatabases && options.additionalDatabases.length > 0) {
    extraEnvLines.push('# Additional Multi-Engine Databases')
    for (const extraDb of options.additionalDatabases) {
      if (extraDb.engine === 'redis') {
        extraEnvLines.push('REDIS_URL=', 'UPSTASH_REDIS_REST_URL=', 'UPSTASH_REDIS_REST_TOKEN=')
      } else if (extraDb.engine === 'mongodb') {
        extraEnvLines.push('MONGODB_URI=')
      } else {
        extraEnvLines.push(`${extraDb.engine.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_DATABASE_URL=`)
      }
    }
  }
  if (options.paymentGateways && options.paymentGateways.length > 0) {
    extraEnvLines.push('# Payment Gateways (Signed Webhooks & Checkout)')
    for (const gw of options.paymentGateways) {
      if (gw === 'xendit') extraEnvLines.push('XENDIT_SECRET_KEY=', 'XENDIT_WEBHOOK_VERIFICATION_TOKEN=')
      else if (gw === 'midtrans') extraEnvLines.push('MIDTRANS_SERVER_KEY=', 'MIDTRANS_CLIENT_KEY=')
      else if (gw === 'doku') extraEnvLines.push('DOKU_CLIENT_ID=', 'DOKU_SECRET_KEY=')
      else if (gw === 'stripe') extraEnvLines.push('STRIPE_SECRET_KEY=', 'STRIPE_WEBHOOK_SECRET=')
      else if (gw === 'polar') extraEnvLines.push('POLAR_ACCESS_TOKEN=', 'POLAR_WEBHOOK_SECRET=')
      else if (gw === 'lemonsqueezy') extraEnvLines.push('LEMONSQUEEZY_API_KEY=', 'LEMONSQUEEZY_WEBHOOK_SECRET=')
      else if (gw === 'paddle') extraEnvLines.push('PADDLE_API_KEY=', 'PADDLE_WEBHOOK_SECRET=')
      else if (gw === 'paypal') extraEnvLines.push('PAYPAL_CLIENT_ID=', 'PAYPAL_CLIENT_SECRET=', 'PAYPAL_WEBHOOK_ID=')
    }
  }
  if (extraEnvLines.length > 0) {
    const uniqueExtraLines = [...new Set(extraEnvLines)]
    const existingEnvEntryIdx = filesToWrite.findIndex(([rel]) => rel === '.env.example')
    if (existingEnvEntryIdx >= 0) {
      const prevEnv = filesToWrite[existingEnvEntryIdx]![1]
      const filteredNew = uniqueExtraLines.filter((line) => {
        if (line.startsWith('#')) return true
        const key = line.split('=')[0]!
        return !new RegExp(`^${key}=`, 'm').test(prevEnv)
      })
      filesToWrite[existingEnvEntryIdx] = [
        '.env.example',
        `${prevEnv.trimEnd()}\n\n${filteredNew.join('\n')}\n`
      ]
    } else {
      filesToWrite.push(['.env.example', `${uniqueExtraLines.join('\n')}\n`])
    }
  }

  const writtenPaths: string[] = []
  const preserveExisting = Boolean(options.preserveExisting)
  for (const [relPath, content] of filesToWrite) {
    if (mode === 'app' && ACTIONS_ONLY_PATHS.has(relPath)) continue
    const didWrite = writeFileCreateDirs(localPath, relPath, content, {
      fileMode: relPath.startsWith('.githooks/') ? 0o755 : undefined,
      preserveExisting
    })
    if (didWrite) {
      writtenPaths.push(relPath)
    }
  }

  return writtenPaths
}
