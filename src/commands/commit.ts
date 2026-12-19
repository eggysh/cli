import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { CliError, resolveGitHubToken } from '../auth.js'
import {
  validateMergerFeatureConfiguration,
  validateReviewerFeatureConfiguration,
  validateTesterFeatureConfiguration,
  type MergerFeatureConfiguration,
  type ReviewerFeatureConfiguration,
  type TesterFeatureConfiguration
} from '../features-preset.js'
import {
  checkRequiredCommands,
  defaultExecRunner,
  reinforceLocalBranchLocksAndTrustedHooks,
  validateGitRemoteUrl,
  type ExecRunner
} from '../git.js'
import type { AuthenticatedIdentity } from '../github.js'
import {
  extractVersionedBranchStemInput,
  parseRepoTarget,
  validateBranchNameInput
} from './create.js'

const CONFLICT_MARKER_RE = /^(?:<{7}(?:\s|$)|={7}\s*$|>{7}(?:\s|$))/m
const MAX_STAGED_FILE_BYTES = 50 * 1024 * 1024 // 50 MiB hard guard before git commit
const FORBIDDEN_SECRET_PATH_RE =
  /(?:^|\/)(?:\.env(?:\..+)?|\.netrc|\.git-credentials|(?:credentials|auth)\.json|[^/]*service-account[^/]*\.json|[^/]*\.(?:pem|key|p8|p12|pfx|keystore|jks)|id_(?:rsa|ed25519|ecdsa))$/i
const ALLOWED_ENV_TEMPLATE_RE = /(?:^|\/)\.env\.(?:example|sample|template|test)$/i
const FORBIDDEN_NODE_MODULES_RE = /(?:^|\/)node_modules(?:\/|$)/
const STAGED_SECRET_CONTENT_RE =
  /(?:-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|"private_key"\s*:\s*"-----BEGIN|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}|eggy_cli_[A-Za-z0-9_-]{20,}|tskey-(?:auth|client)-[A-Za-z0-9_-]{10,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|sk_live_[A-Za-z0-9]{20,}|_authToken\s*=\s*\S+)/
const TROJAN_SOURCE_BIDI_RE = /[\u202A-\u202E\u2066-\u2069]/

export const DEFAULT_PUSH_ALLOWED_TYPES = [
  'feat',
  'fix',
  'security',
  'perf',
  'refactor',
  'docs',
  'build',
  'ci',
  'chore',
  'test',
  'style',
  'revert'
] as const

export const DEFAULT_COMMIT_ALLOWED_TYPES = DEFAULT_PUSH_ALLOWED_TYPES

export const LOCAL_GOVERNANCE_VERIFIERS = [
  'scripts/verify-production-readiness.mjs',
  'scripts/verify-design-system.mjs',
  'scripts/verify-nextjs-best-practices.mjs',
  'scripts/verify-backend-architecture.mjs',
  'scripts/verify-marketplace-readiness.mjs'
] as const

export type DevQueueLockMode = 'all' | 'ready-only' | 'off'

export interface PushRepoConfig {
  mainBranch: string
  devBranch: string
  releaseBranch?: string
  hotfixBranch: string | null
  accountType: 'personal' | 'organization'
  devQueueLock: DevQueueLockMode
  allowedTypes: string[]
  requiredChecks: string[]
  expectedRequiredChecks: string[]
  gitopsMode: 'app' | 'actions'
  reviewer: ReviewerFeatureConfiguration
  tester: TesterFeatureConfiguration
  merger: MergerFeatureConfiguration
}

export type CommitRepoConfig = PushRepoConfig

export interface StagedFileChangeEntry {
  status: 'A' | 'M' | 'D' | 'R' | 'C'
  path: string
  previousPath?: string
  additions: number
  deletions: number
}

export interface ParsedConventionalHeader {
  type: string
  scope: string | null
  breaking: boolean
  summary: string
}

export type CommitOutcomeStatus = 'committed' | 'no-changes' | 'dry-run'

export interface CommitWorkflowOptions {
  cwd?: string
  repo?: string
  devBranch?: string
  baseBranch?: string
  hotfix?: boolean
  dryRun?: boolean
  stagedOnly?: boolean
  skipVerify?: boolean
  runUncommittedChecks?: boolean
  noSync?: boolean
  requireRemoteBaseSync?: boolean
  requireOriginRemote?: boolean
  allowZeroChangesIfAheadOfBase?: boolean
  allowEmpty?: boolean
  concludeActiveMergeIfClean?: boolean
  persistBranchEggyTitle?: boolean
  enforceBranchPrefixOnExplicitTitle?: boolean
  commandName?: 'eggy commit' | 'eggy push'
  title?: string
  description?: string
  scope?: string
  noScope?: boolean
  breaking?: boolean
  ai?: boolean
  fetchImpl?: typeof fetch
  preResolvedIdentity?: AuthenticatedIdentity
  preResolvedAuth?: { token: string; hostname: string }
  preResolvedTargetBaseBranch?: string
  timeoutMs?: string | number
  yes?: boolean
  isInteractiveTty?: boolean
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  readGhCliToken?: (hostname: string) => string | null
  log?: (line: string) => void
}

export interface CommitWorkflowResult {
  status: CommitOutcomeStatus
  repository: string
  repoRoot: string
  repoCfg: PushRepoConfig
  owner: string
  repo: string
  safeOriginUrl: string
  credArgs: string[]
  gitLocalEnv: NodeJS.ProcessEnv
  gitNetEnv: NodeJS.ProcessEnv
  featureBranch: string
  baseBranch: string
  devBranch: string
  baseSyncSource: 'remote' | 'local-fallback' | 'local' | 'skipped'
  baseSynced: boolean
  commitCreated: boolean
  commitSha: string
  commitTitle: string
  commitDescription: string
  canonicalTaskTitle: string
  taskScope: string | null
  effectiveScope: string | null
  scopeOmittedAsUnrelated: boolean
  stagedFiles: StagedFileChangeEntry[]
  aheadOfBase: number
  behindBase: number
  remoteBranchSha: string
  rebasedOntoReplayedBase: boolean
  needsForceWithLease: boolean
  porcelainBeforeCommit: string
  uncommittedChecksPassed: boolean
  warnings: string[]
}

export function gitCredentialArgs(remoteUrl: string): string[] {
  if (/^https?:\/\//i.test(remoteUrl)) {
    return ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential']
  }
  return []
}

export function formatGitExecError(err: unknown): string {
  if (err && typeof err === 'object' && 'stderr' in err) {
    const stderr = String((err as { stderr?: unknown }).stderr ?? '').trim()
    if (stderr) {
      return stderr.replace(/[\r\n]+/g, ' ').slice(0, 320)
    }
  }
  return err instanceof Error ? err.message : String(err)
}

/**
 * Convert a Git work branch name (`<type>/<slug>` -> `<type>: <summary>`,
 * `<type>/<scope>/<slug>` -> `<type>(<scope>): <summary>`, or
 * `<type>-breaking[/<scope>]/<slug>` -> `<type>[(<scope>)]!: <summary>`) into an exact
 * Conventional Commit 1.0.0 subject.
 */
export function deriveCommitTitleFromBranch(branchName: string): string {
  const clean = branchName.trim().replace(/^\/+|\/+$/g, '')
  if (!clean) {
    throw new CliError('Cannot derive commit title from an empty branch name.')
  }

  const normalizeBranchTypeSegment = (
    seg: string
  ): { baseType: string; breaking: boolean } => {
    const cleaned = seg
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '')
    if (cleaned.endsWith('-breaking') && cleaned.length > '-breaking'.length) {
      return {
        baseType: cleaned.slice(0, -'-breaking'.length),
        breaking: true
      }
    }
    return { baseType: cleaned, breaking: false }
  }

  const segments = clean.split('/').filter(Boolean)
  if (segments.length === 3) {
    const { baseType, breaking } = normalizeBranchTypeSegment(segments[0]!)
    const rawScope = segments[1]!.trim().toLowerCase()
    const summary = segments[2]!
      .trim()
      .replace(/[/_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (
      /^[a-z][a-z0-9-]{0,31}$/.test(baseType) &&
      /^[a-z0-9][a-z0-9._-]{0,31}$/.test(rawScope) &&
      summary
    ) {
      return `${baseType}(${rawScope})${breaking ? '!' : ''}: ${summary}`
    }
  }

  const slashIdx = clean.indexOf('/')
  if (slashIdx > 0) {
    const { baseType, breaking } = normalizeBranchTypeSegment(clean.slice(0, slashIdx))
    const rawRest = clean.slice(slashIdx + 1).trim()
    const summary = rawRest
      .replace(/[/_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (baseType && summary) {
      return `${baseType}${breaking ? '!' : ''}: ${summary}`
    }
  }

  const fallbackSummary = clean
    .replace(/[/_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return `chore: ${fallbackSummary || 'update'}`
}

export function parseConventionalCommitHeader(rawHeader: string): ParsedConventionalHeader | null {
  const clean = String(rawHeader ?? '').trim()
  const m = clean.match(/^([a-z][a-z0-9-]{0,31})(?:\(([a-z0-9][a-z0-9._-]{0,31})\))?(!)?:\s+(\S.*)$/)
  if (!m) return null
  const [, type = '', scope = '', bang = '', summary = ''] = m
  return {
    type,
    scope: scope ? scope : null,
    breaking: bang === '!',
    summary: summary.trim()
  }
}

export function formatConventionalCommitHeader(spec: ParsedConventionalHeader): string {
  const scopePart = spec.scope ? `(${spec.scope})` : ''
  const bangPart = spec.breaking ? '!' : ''
  const basePrefix = `${spec.type}${scopePart}${bangPart}: `
  const maxSummaryLen = Math.max(8, 72 - basePrefix.length)
  let cleanSummary = spec.summary
    .replace(/[\r\n\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[.,;:!?]+$/g, '')
    .trim()
  if (!cleanSummary) cleanSummary = 'update implementation'
  if (cleanSummary.length > maxSummaryLen) {
    const sliced = cleanSummary.slice(0, maxSummaryLen).trim()
    const lastSpace = sliced.lastIndexOf(' ')
    cleanSummary = (lastSpace >= 12 ? sliced.slice(0, lastSpace) : sliced)
      .replace(/[.,;:!?/_-]+$/g, '')
      .trim()
  }
  return `${basePrefix}${cleanSummary}`
}

const GENERIC_PATH_CONTAINERS = new Set([
  'src',
  'lib',
  'app',
  'apps',
  'packages',
  'pkg',
  'internal',
  'cmd',
  'test',
  'tests',
  '__tests__',
  'spec',
  'e2e',
  'scripts',
  'utils',
  'common',
  'shared',
  'types',
  'helpers',
  'components',
  'pages',
  'routes',
  'api',
  'web',
  'server',
  'client',
  'core'
])

const GOVERNANCE_ONLY_ROOTS = new Set([
  'docs',
  'eggy',
  '.github',
  '.githooks',
  'readme.md',
  'agents.md',
  'claude.md',
  'gemini.md',
  'contributing.md',
  'security.md',
  'support.md',
  'code_of_conduct.md',
  'changelog.md'
])

const GOVERNANCE_SCOPES = new Set([
  'docs',
  'doc',
  'eggy',
  'ci',
  'github',
  'gitops',
  'governance',
  'workflow',
  'workflows',
  'hooks',
  'rules',
  'ai',
  'scaffolding'
])

/**
 * Determine whether a task's configured `<scope>` applies to the currently staged file set.
 * - Keeps the task scope whenever staged paths match the scope token(s) or live in generic top-level source/test containers.
 * - Omits the task scope when ALL staged files clearly belong to unrelated domain modules or pure governance/docs files outside the scope.
 */
export function shouldIncludeTaskScopeForStagedFiles(
  taskScope: string | null | undefined,
  stagedPaths: readonly string[]
): boolean {
  const cleanScope = String(taskScope ?? '').trim().toLowerCase()
  if (!cleanScope) return false
  if (stagedPaths.length === 0) return true

  const scopeParts = [
    cleanScope,
    ...cleanScope.split(/[._-]+/).filter((t) => t.length >= 3)
  ]

  for (const rawPath of stagedPaths) {
    const lowerPath = rawPath.replace(/\\/g, '/').toLowerCase()
    const pathTokens = lowerPath.split(/[/. _-]+/).filter(Boolean)
    for (const sp of scopeParts) {
      if (lowerPath.includes(sp) || pathTokens.includes(sp)) {
        return true
      }
    }
  }

  // Check if 100% of staged files are pure governance/documentation artifacts while task scope is a product module
  const allGovernanceOrDocs = stagedPaths.every((rawPath) => {
    const norm = rawPath.replace(/\\/g, '/').toLowerCase()
    const firstSeg = norm.split('/')[0] || norm
    return GOVERNANCE_ONLY_ROOTS.has(firstSeg) || GOVERNANCE_ONLY_ROOTS.has(norm)
  })
  if (allGovernanceOrDocs && !GOVERNANCE_SCOPES.has(cleanScope)) {
    return false
  }

  // Check if every staged file lives inside an explicit domain directory (e.g. `src/billing/invoice.ts`)
  // with zero generic root/1-level ambiguity; if all files have explicit domain folders and none matched `taskScope`, omit scope.
  let filesWithSpecificDomainDir = 0
  let filesInGenericOrRootLocation = 0

  for (const rawPath of stagedPaths) {
    const segments = rawPath.replace(/\\/g, '/').toLowerCase().split('/').filter(Boolean)
    if (segments.length <= 1) {
      filesInGenericOrRootLocation += 1
      continue
    }
    const dirSegments = segments.slice(0, -1)
    const nonGenericDirs = dirSegments.filter((seg) => !GENERIC_PATH_CONTAINERS.has(seg))
    if (nonGenericDirs.length > 0) {
      filesWithSpecificDomainDir += 1
    } else {
      filesInGenericOrRootLocation += 1
    }
  }

  if (filesWithSpecificDomainDir > 0 && filesInGenericOrRootLocation === 0) {
    return false
  }

  return true
}

export function validateScopeToken(rawScope: string): string {
  const clean = rawScope.trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9._-]{0,31}$/.test(clean)) {
    throw new CliError(
      `Invalid --scope '${rawScope}'. Expected 1–32 lowercase alphanumeric, '.', '_', or '-' characters.`
    )
  }
  return clean
}

const COMMON_TYPE_ALIASES: Record<string, string> = {
  feature: 'feat',
  features: 'feat',
  bugfix: 'fix',
  bug: 'fix',
  hotfix: 'fix',
  sec: 'security',
  doc: 'docs',
  documentation: 'docs',
  tests: 'test',
  testing: 'test'
}

/**
 * Verify that a work branch follows `<allowedType>/<slug>` (or `<allowedType>/<scope>/<slug>` /
 * `<allowedType>-breaking/...`) BEFORE committing, pushing, or creating a GitHub Issue.
 */
export function validateWorkBranchForPush(
  branchName: string,
  allowedTypes: readonly string[] = DEFAULT_PUSH_ALLOWED_TYPES
): { baseType: string; breaking: boolean } {
  const clean = branchName.trim().replace(/^\/+|\/+$/g, '')
  const allowedSet = new Set(allowedTypes.map((t) => t.toLowerCase()))
  const slashIdx = clean.indexOf('/')

  if (slashIdx > 0 && clean.slice(slashIdx + 1).trim().length > 0) {
    const rawPrefix = clean.slice(0, slashIdx).trim().toLowerCase()
    const isBreaking =
      rawPrefix.endsWith('-breaking') && rawPrefix.length > '-breaking'.length
    const baseType = isBreaking ? rawPrefix.slice(0, -'-breaking'.length) : rawPrefix
    if (allowedSet.has(baseType)) {
      return { baseType, breaking: isBreaking }
    }
    const mappedType =
      COMMON_TYPE_ALIASES[baseType] && allowedSet.has(COMMON_TYPE_ALIASES[baseType]!)
        ? COMMON_TYPE_ALIASES[baseType]!
        : allowedSet.has('feat')
          ? 'feat'
          : (allowedTypes[0] ?? 'feat')
    const restSlug =
      clean
        .slice(slashIdx + 1)
        .toLowerCase()
        .replace(/[^a-z0-9/_-]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'update'
    const suggested = `${mappedType}${isBreaking ? '-breaking' : ''}/${restSlug}`
    throw new CliError(
      `Branch '${branchName}' uses unsupported type prefix '${rawPrefix}/'. Allowed prefixes: ${allowedTypes.map((t) => `'${t}/*'`).join(', ')}.\nRename your branch locally before pushing:\n  git branch -m ${suggested}`
    )
  }

  const defaultType = allowedSet.has('feat') ? 'feat' : (allowedTypes[0] ?? 'feat')
  const slug =
    clean
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'task'
  throw new CliError(
    `Branch '${branchName}' must follow '<type>/<slug>' governance (${allowedTypes.map((t) => `'${t}/*'`).join(', ')}).\nRename your branch locally before pushing:\n  git branch -m ${defaultType}/${slug}`
  )
}

export const validateWorkBranchForCommit = validateWorkBranchForPush

/**
 * Validate an explicit `--title "<type>[(<scope>)][!]: <summary>"` override.
 * - On `eggy push`, `enforceBranchPrefixMatch = true` ensures the PR/Squash title matches `<expectedBaseType>/*`.
 * - On `eggy commit`, `enforceBranchPrefixMatch = false` (default) allows any allowed Conventional Commit type
 *   (e.g. `test: ...`, `fix: ...`, `docs: ...`, `feat: ...`) on a task branch since commits squash on merge.
 */
export function validateExplicitCommitTitle(
  rawTitle: string,
  expectedBaseType: string,
  allowedTypes: readonly string[] = DEFAULT_PUSH_ALLOWED_TYPES,
  options?: { enforceBranchPrefixMatch?: boolean }
): string {
  const clean = rawTitle.trim()
  if (!clean || clean.length > 72 || /[\x00-\x1f\x7f]/.test(clean) || TROJAN_SOURCE_BIDI_RE.test(clean)) {
    throw new CliError(
      'Invalid --title: commit/PR title must be 1–72 printable characters without control or BiDi characters.'
    )
  }
  if (STAGED_SECRET_CONTENT_RE.test(clean)) {
    throw new CliError('Invalid --title: potential secret or credential token detected in commit title.')
  }
  const m = clean.match(/^([a-z][a-z0-9-]{0,31})(?:\(([a-z0-9][a-z0-9._-]{0,31})\))?(!)?:\s+(\S.*)$/)
  if (!m) {
    throw new CliError(
      `Invalid --title '${clean}'. Expected Conventional Commit format '<type>[(<scope>)]: <summary>' (e.g. '${expectedBaseType}: implement checkout flow').`
    )
  }
  const [, commitType = '', , , summary = ''] = m
  if (!allowedTypes.includes(commitType)) {
    throw new CliError(
      `Invalid commit type '${commitType}' in --title. Allowed types: ${allowedTypes.join(', ')}.`
    )
  }
  if (options?.enforceBranchPrefixMatch && commitType !== expectedBaseType) {
    throw new CliError(
      `--title type '${commitType}' must match current branch prefix '${expectedBaseType}/' (or rename branch to '${commitType}/...').`
    )
  }
  if (/[.,;:!?]$/.test(summary.trim())) {
    throw new CliError('Invalid --title: Conventional Commit summary must not end with trailing punctuation.')
  }
  return clean
}

export function validateExplicitPushTitle(
  rawTitle: string,
  expectedBaseType: string,
  allowedTypes: readonly string[] = DEFAULT_PUSH_ALLOWED_TYPES
): string {
  return validateExplicitCommitTitle(rawTitle, expectedBaseType, allowedTypes, {
    enforceBranchPrefixMatch: true
  })
}

export function sanitizeCommitDescriptionInput(rawDescription: string): string {
  const normalized = String(rawDescription ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .trim()
  if (!normalized) return ''
  if (TROJAN_SOURCE_BIDI_RE.test(normalized)) {
    throw new CliError(
      'Invalid commit description: bidirectional Unicode control character (Trojan Source CVE-2021-42574) detected.'
    )
  }
  if (STAGED_SECRET_CONTENT_RE.test(normalized)) {
    throw new CliError(
      'Invalid commit description: potential secret, private key, or auth token detected in description.'
    )
  }
  if (normalized.length > 16_384) {
    return `${normalized.slice(0, 16_380).trimEnd()}...`
  }
  return normalized
}

/**
 * Parse a GitHub `owner/repo` slug from an HTTPS or SSH Git remote URL.
 */
export function parseGitHubRepoFromRemoteUrl(remoteUrl: string): {
  owner: string
  repo: string
} | null {
  const clean = remoteUrl.trim()
  const httpsOrSshMatch = clean.match(
    /^(?:https?|ssh):\/\/(?:[^@/]+@)?[^/:]+(?::\d+)?\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i
  )
  if (httpsOrSshMatch?.[1] && httpsOrSshMatch[2]) {
    try {
      const parsed = parseRepoTarget(`${httpsOrSshMatch[1]}/${httpsOrSshMatch[2]}`)
      if (parsed.owner) return { owner: parsed.owner, repo: parsed.name }
    } catch {
      return null
    }
  }

  const scpMatch = clean.match(
    /^(?:[A-Za-z0-9._-]+@)?[A-Za-z0-9.-]+:([^/\s]+)\/([^/\s]+?)(?:\.git)?$/
  )
  if (scpMatch?.[1] && scpMatch[2]) {
    try {
      const parsed = parseRepoTarget(`${scpMatch[1]}/${scpMatch[2]}`)
      if (parsed.owner) return { owner: parsed.owner, repo: parsed.name }
    } catch {
      return null
    }
  }

  return null
}

export function loadRepoEggyPushConfig(
  repoRoot: string,
  explicitDevBranch?: string
): PushRepoConfig {
  let rawObj: Record<string, unknown> = {}
  const cfgPath = join(repoRoot, '.github/eggy.json')
  if (existsSync(cfgPath)) {
    try {
      const parsed = JSON.parse(readFileSync(cfgPath, 'utf8')) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        rawObj = parsed as Record<string, unknown>
      }
    } catch {
      // Fall back to standard defaults if .github/eggy.json is malformed
    }
  }

  const mainBranch =
    typeof rawObj.mainBranch === 'string' && rawObj.mainBranch.trim()
      ? validateBranchNameInput(rawObj.mainBranch, 'mainBranch')
      : 'main'
  const devBranch = explicitDevBranch
    ? validateBranchNameInput(explicitDevBranch, 'dev-branch')
    : typeof rawObj.devBranch === 'string' && rawObj.devBranch.trim()
      ? validateBranchNameInput(rawObj.devBranch, 'devBranch')
      : 'dev'
  const releaseBranch =
    typeof rawObj.releaseBranch === 'string' && rawObj.releaseBranch.trim()
      ? extractVersionedBranchStemInput(rawObj.releaseBranch, 'releaseBranch') || 'release'
      : 'release'
  const hotfixBranch =
    rawObj.hotfixBranch === null ||
    (typeof rawObj.hotfixBranch === 'string' &&
      rawObj.hotfixBranch.trim().toLowerCase() === 'none')
      ? null
      : typeof rawObj.hotfixBranch === 'string' && rawObj.hotfixBranch.trim()
        ? extractVersionedBranchStemInput(rawObj.hotfixBranch, 'hotfixBranch')
        : 'hotfix'

  const hasExplicitRequiredChecks = Array.isArray(rawObj.requiredChecks)
  const requiredChecks = hasExplicitRequiredChecks
    ? (rawObj.requiredChecks as unknown[])
        .map((item) => String(item ?? '').trim())
        .filter(Boolean)
    : ['test']
  const hasCiWorkflowFile =
    existsSync(join(repoRoot, '.github/workflows/ci.yml')) ||
    existsSync(join(repoRoot, '.github/workflows/ci.yaml'))
  const expectedRequiredChecks =
    hasExplicitRequiredChecks || hasCiWorkflowFile ? requiredChecks : []

  const rawAllowedTypes = Array.isArray(rawObj.allowedTypes)
    ? rawObj.allowedTypes.map((v) => String(v ?? '').trim().toLowerCase()).filter(Boolean)
    : typeof rawObj.allowedTypes === 'string' && rawObj.allowedTypes.trim()
      ? rawObj.allowedTypes
          .split(',')
          .map((v) => v.trim().toLowerCase())
          .filter(Boolean)
      : []
  const validAllowedTypes = rawAllowedTypes.filter(
    (t) => /^[a-z][a-z0-9-]{0,31}$/.test(t) && t !== 'release'
  )
  const allowedTypes =
    validAllowedTypes.length > 0
      ? [...new Set(validAllowedTypes)]
      : [...DEFAULT_PUSH_ALLOWED_TYPES]

  const botReviewerRaw =
    typeof rawObj.botReviewer === 'string' ? rawObj.botReviewer.trim().toLowerCase() : undefined
  const reviewer = validateReviewerFeatureConfiguration(
    rawObj.reviewer && typeof rawObj.reviewer === 'object'
      ? (rawObj.reviewer as Partial<ReviewerFeatureConfiguration>)
      : botReviewerRaw !== undefined
        ? { provider: !botReviewerRaw || botReviewerRaw === 'none' ? 'none' : 'coderabbit' }
        : undefined
  )
  const tester = validateTesterFeatureConfiguration(
    rawObj.tester && typeof rawObj.tester === 'object'
      ? (rawObj.tester as Partial<TesterFeatureConfiguration>)
      : undefined
  )
  const merger = validateMergerFeatureConfiguration(
    rawObj.merger && typeof rawObj.merger === 'object'
      ? (rawObj.merger as Partial<MergerFeatureConfiguration>)
      : undefined
  )

  const accountType: 'personal' | 'organization' =
    rawObj.accountType === 'organization' ? 'organization' : 'personal'
  const devQueueLock: DevQueueLockMode =
    rawObj.devQueueLock === 'all' ||
    rawObj.devQueueLock === 'ready-only' ||
    rawObj.devQueueLock === 'off'
      ? rawObj.devQueueLock
      : accountType === 'organization'
        ? 'ready-only'
        : 'all'

  const gitopsMode: 'app' | 'actions' =
    rawObj.gitopsMode === 'actions' ? 'actions' : 'app'

  return {
    mainBranch,
    devBranch,
    releaseBranch,
    hotfixBranch,
    accountType,
    devQueueLock,
    allowedTypes,
    requiredChecks,
    expectedRequiredChecks,
    gitopsMode,
    reviewer,
    tester,
    merger
  }
}

export function detectLocalConflicts(options: {
  repoRoot: string
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
  ignoreIndexUnmergedIfMarkersClean?: boolean
}): string[] {
  const { repoRoot, exec, env, ignoreIndexUnmergedIfMarkersClean } = options
  const conflicted = new Set<string>()

  if (!ignoreIndexUnmergedIfMarkersClean) {
    try {
      const unmergedOut = exec('git', ['diff', '--name-only', '--diff-filter=U'], {
        cwd: repoRoot,
        env
      })
      for (const line of unmergedOut.split(/\r?\n/)) {
        const file = line.trim()
        if (file) conflicted.add(file)
      }
    } catch {
      // Ignore if repository has no HEAD commit yet
    }
  }

  try {
    const statusOut = exec('git', ['status', '--porcelain', '--untracked-files=all'], {
      cwd: repoRoot,
      env
    })
    for (const rawLine of statusOut.split(/\r?\n/)) {
      if (rawLine.length < 4) continue
      const xy = rawLine.slice(0, 2)
      const relFile = rawLine.slice(3).trim()
      if (!relFile || relFile.includes(' -> ')) continue
      if (
        !ignoreIndexUnmergedIfMarkersClean &&
        (xy.includes('U') || xy === 'AA' || xy === 'DD')
      ) {
        conflicted.add(relFile)
        continue
      }
      const absFile = join(repoRoot, relFile)
      if (existsSync(absFile)) {
        try {
          const lst = lstatSync(absFile)
          if (lst.isSymbolicLink() || !lst.isFile() || lst.size > 10 * 1024 * 1024) {
            continue
          }
          const content = readFileSync(absFile, 'utf8')
          if (!content.includes('\0') && CONFLICT_MARKER_RE.test(content)) {
            conflicted.add(relFile)
          }
        } catch {
          // Ignore binary / unreadable paths
        }
      }
    }
  } catch {
    // Ignore
  }

  return [...conflicted].sort()
}

export function detectInProgressGitOperation(options: {
  repoRoot: string
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
}): string | null {
  const { repoRoot, exec, env } = options
  const markers: Array<{ gitPath: string; label: string }> = [
    { gitPath: 'MERGE_HEAD', label: 'merge' },
    { gitPath: 'REBASE_HEAD', label: 'rebase' },
    { gitPath: 'rebase-merge', label: 'rebase' },
    { gitPath: 'rebase-apply', label: 'rebase' },
    { gitPath: 'CHERRY_PICK_HEAD', label: 'cherry-pick' },
    { gitPath: 'REVERT_HEAD', label: 'revert' }
  ]

  for (const marker of markers) {
    try {
      const resolvedGitPath = resolve(
        repoRoot,
        exec('git', ['rev-parse', '--git-path', marker.gitPath], {
          cwd: repoRoot,
          env
        }).trim()
      )
      if (existsSync(resolvedGitPath)) {
        return marker.label
      }
    } catch {
      const fallbackPath = join(repoRoot, '.git', marker.gitPath)
      if (existsSync(fallbackPath)) {
        return marker.label
      }
    }
  }

  return null
}

export function assertNoLocalConflictsOrInProgressGitOp(options: {
  repoRoot: string
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
  devBranch: string
  stageLabel: string
  commandName?: 'eggy commit' | 'eggy push'
  allowCleanMergeHead?: boolean
}): void {
  const commandName = options.commandName ?? 'eggy push'
  const activeOp = detectInProgressGitOperation(options)
  const allowCleanMerge = Boolean(options.allowCleanMergeHead && activeOp === 'merge')
  const conflicts = detectLocalConflicts({
    ...options,
    ignoreIndexUnmergedIfMarkersClean: allowCleanMerge
  })
  if (conflicts.length > 0) {
    throw new CliError(
      [
        `Unresolved Git merge conflicts detected (${options.stageLabel}): ${conflicts.join(', ')}.`,
        'Automatic conflict resolution in CLI is disabled for safety. Resolve manually or ask your AI coding agent (see AGENTS.md):',
        `  1. Resolve all '<<<<<<< / ======= / >>>>>>>' markers in [${conflicts.join(', ')}] while preserving both 'origin/${options.devBranch}' changes and your branch intent.`,
        "  2. Stage the resolved files and conclude any active merge/rebase (e.g. 'eggy commit' or 'git add -A && git commit --no-edit').",
        `  3. Run '${commandName}' again.`
      ].join('\n')
    )
  }

  if (activeOp && !allowCleanMerge) {
    throw new CliError(
      [
        `In-progress Git ${activeOp} operation detected (${options.stageLabel}).`,
        `Conclude it first (e.g. 'eggy commit' or 'git add -A && git commit --no-edit' or 'git ${activeOp} --continue', or abort via 'git ${activeOp} --abort'), then run '${commandName}' again.`
      ].join('\n')
    )
  }
}

export function assertSafeStagedFilesBeforeCommit(options: {
  repoRoot: string
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
  preStagedFiles?: ReadonlySet<string>
  commandName?: 'eggy commit' | 'eggy push'
}): void {
  const { repoRoot, exec, env, preStagedFiles } = options
  const commandName = options.commandName ?? 'eggy push'
  const stagedRaw = exec('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR'], {
    cwd: repoRoot,
    env
  })
  const stagedPaths: string[] = []
  const violations: string[] = []

  for (const line of stagedRaw.split(/\r?\n/)) {
    const relPath = line.trim()
    if (!relPath) continue
    stagedPaths.push(relPath)

    if (FORBIDDEN_NODE_MODULES_RE.test(relPath)) {
      violations.push(
        `${relPath} (unignored node_modules artifact — add 'node_modules/' to .gitignore)`
      )
      continue
    }

    if (FORBIDDEN_SECRET_PATH_RE.test(relPath) && !ALLOWED_ENV_TEMPLATE_RE.test(relPath)) {
      violations.push(`${relPath} (sensitive credential/private-key file)`)
      continue
    }

    const absPath = join(repoRoot, relPath)
    try {
      const lst = lstatSync(absPath)
      if (lst.isSymbolicLink()) {
        const linkTarget = readlinkSync(absPath).replace(/\\/g, '/')
        if (
          FORBIDDEN_SECRET_PATH_RE.test(linkTarget) &&
          !ALLOWED_ENV_TEMPLATE_RE.test(linkTarget)
        ) {
          violations.push(
            `${relPath} (symlink targeting sensitive credential/private-key path '${linkTarget}')`
          )
          continue
        }
        if (existsSync(absPath)) {
          const rootReal = realpathSync(repoRoot)
          const targetReal = realpathSync(absPath)
          const normalizedReal = targetReal.replace(/\\/g, '/')
          if (
            FORBIDDEN_SECRET_PATH_RE.test(normalizedReal) &&
            !ALLOWED_ENV_TEMPLATE_RE.test(normalizedReal)
          ) {
            violations.push(
              `${relPath} (symlink resolving to sensitive credential/private-key file)`
            )
            continue
          }
          const relToRoot = relative(rootReal, targetReal)
          if (relToRoot.startsWith('..') || relToRoot.startsWith(sep)) {
            violations.push(`${relPath} (symlink escapes repository root boundary)`)
            continue
          }
        }
      } else if (lst.isFile() && lst.size > MAX_STAGED_FILE_BYTES) {
        const sizeMb = (lst.size / (1024 * 1024)).toFixed(1)
        violations.push(`${relPath} (${sizeMb} MiB exceeds 50 MiB safe Git file limit)`)
      }
    } catch {
      // Ignore stat race on transient files
    }
  }

  // Content-level secret & Trojan Source BiDi Unicode scan (protects repos even when `.githooks` is disabled!)
  if (stagedPaths.length > 0) {
    try {
      const diffRaw = exec(
        'git',
        ['diff', '--cached', '--no-color', '-U0', '--diff-filter=ACMR'],
        {
          cwd: repoRoot,
          env
        }
      )
      let currentDiffFile = 'staged changes'
      const flaggedSecretInFile = new Set<string>()
      const flaggedBidiInFile = new Set<string>()
      for (const line of diffRaw.split(/\r?\n/)) {
        if (line.startsWith('+++ b/')) {
          currentDiffFile = line.slice('+++ b/'.length).trim() || 'staged changes'
          continue
        }
        if (!line.startsWith('+') || line.startsWith('+++')) continue
        const addedContent = line.slice(1)
        if (
          !ALLOWED_ENV_TEMPLATE_RE.test(currentDiffFile) &&
          !flaggedSecretInFile.has(currentDiffFile) &&
          STAGED_SECRET_CONTENT_RE.test(addedContent)
        ) {
          flaggedSecretInFile.add(currentDiffFile)
          violations.push(
            `${currentDiffFile} (potential hardcoded secret, private key, or auth token detected in staged diff)`
          )
        }
        if (!flaggedBidiInFile.has(currentDiffFile) && TROJAN_SOURCE_BIDI_RE.test(addedContent)) {
          flaggedBidiInFile.add(currentDiffFile)
          violations.push(
            `${currentDiffFile} (bidirectional Unicode control character / Trojan Source CVE-2021-42574 detected)`
          )
        }
      }
    } catch {
      // Non-fatal if binary diff output cannot be decoded as UTF-8
    }
  }

  if (violations.length > 0) {
    try {
      if (preStagedFiles && preStagedFiles.size > 0) {
        const violatingRelPaths = new Set(
          violations.map((v) => v.split(' (')[0]?.trim() || '').filter(Boolean)
        )
        const pathsToUnstage = stagedPaths.filter(
          (p) => !preStagedFiles.has(p) || violatingRelPaths.has(p)
        )
        if (pathsToUnstage.length > 0) {
          exec('git', ['reset', '--', ...pathsToUnstage], { cwd: repoRoot, env })
        }
      } else {
        exec('git', ['reset'], { cwd: repoRoot, env })
      }
    } catch {
      // Best-effort unstage
    }
    throw new CliError(
      [
        'Refusing to commit unsafe or oversized files (including secret/BiDi violations; unsafe staged entries have been unstaged):',
        ...violations.map((v) => `  - ${v}`),
        `Remove secrets or add unintended paths to '.gitignore', then run '${commandName}' again.`
      ].join('\n')
    )
  }
}

export function collectStagedDiffEntries(options: {
  repoRoot: string
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
}): StagedFileChangeEntry[] {
  const { repoRoot, exec, env } = options
  const statusByPath = new Map<
    string,
    { status: 'A' | 'M' | 'D' | 'R' | 'C'; previousPath?: string }
  >()
  try {
    const nameStatusRaw = exec('git', ['diff', '--cached', '--name-status'], {
      cwd: repoRoot,
      env
    })
    for (const rawLine of nameStatusRaw.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line) continue
      const parts = line.split('\t')
      const code = (parts[0]?.trim().charAt(0).toUpperCase() || 'M') as
        | 'A'
        | 'M'
        | 'D'
        | 'R'
        | 'C'
      const normalizedStatus: 'A' | 'M' | 'D' | 'R' | 'C' =
        code === 'A' || code === 'M' || code === 'D' || code === 'R' || code === 'C' ? code : 'M'
      if ((normalizedStatus === 'R' || normalizedStatus === 'C') && parts[1] && parts[2]) {
        statusByPath.set(parts[2].trim(), {
          status: normalizedStatus,
          previousPath: parts[1].trim()
        })
      } else if (parts[1]) {
        statusByPath.set(parts[1].trim(), { status: normalizedStatus })
      }
    }
  } catch {
    // Fallback to empty map
  }

  const numstatByPath = new Map<string, { additions: number; deletions: number }>()
  try {
    const numstatRaw = exec('git', ['diff', '--cached', '--numstat'], {
      cwd: repoRoot,
      env
    })
    for (const rawLine of numstatRaw.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line) continue
      const parts = line.split('\t')
      if (parts.length < 3) continue
      const additions = Number.parseInt(parts[0] ?? '0', 10) || 0
      const deletions = Number.parseInt(parts[1] ?? '0', 10) || 0
      let filePath = parts.slice(2).join('\t').trim()
      // Handle rename notation like `src/{old.ts => new.ts}` or `old.ts => new.ts`
      if (filePath.includes(' => ')) {
        const braceMatch = filePath.match(/^(.*)\{([^{}]*)\s=>\s([^{}]*)\}(.*)$/)
        if (braceMatch) {
          filePath = `${braceMatch[1] ?? ''}${braceMatch[3] ?? ''}${braceMatch[4] ?? ''}`.replace(
            /\/+/g,
            '/'
          )
        } else {
          const arrowParts = filePath.split(' => ')
          filePath = arrowParts[arrowParts.length - 1]?.trim() || filePath
        }
      }
      numstatByPath.set(filePath, { additions, deletions })
    }
  } catch {
    // Fallback to zero counts
  }

  const allPaths = new Set<string>([...statusByPath.keys(), ...numstatByPath.keys()])
  const entries: StagedFileChangeEntry[] = []
  for (const p of [...allPaths].sort()) {
    const st = statusByPath.get(p) ?? { status: 'M' as const }
    const ns = numstatByPath.get(p) ?? { additions: 0, deletions: 0 }
    entries.push({
      status: st.status,
      path: p,
      ...(st.previousPath ? { previousPath: st.previousPath } : {}),
      additions: ns.additions,
      deletions: ns.deletions
    })
  }
  return entries
}

function summarizeTopAreas(paths: readonly string[]): string {
  const areas: string[] = []
  for (const rawPath of paths) {
    const clean = rawPath.replace(/\\/g, '/')
    const dir = dirname(clean)
    const area =
      dir === '.'
        ? basename(clean)
        : dir.split('/').slice(0, 2).join('/')
    if (area && !areas.includes(area)) {
      areas.push(area)
    }
    if (areas.length >= 4) break
  }
  if (areas.length === 0) return 'workspace'
  return areas.join(', ')
}

export function buildCommitDescriptionFromStagedEntries(options: {
  entries: readonly StagedFileChangeEntry[]
  breaking?: boolean
  summaryText?: string
}): string {
  const { entries, breaking, summaryText } = options
  if (entries.length === 0) {
    const baseLine = summaryText
      ? `Record governed commit checkpoint for ${summaryText}.`
      : 'Record governed commit checkpoint on active work branch.'
    return breaking ? `BREAKING CHANGE: ${summaryText || 'breaking update'}\n\n${baseLine}` : baseLine
  }

  let totalAdditions = 0
  let totalDeletions = 0
  let addedCount = 0
  let modifiedCount = 0
  let deletedCount = 0
  let renamedCount = 0

  for (const e of entries) {
    totalAdditions += e.additions
    totalDeletions += e.deletions
    if (e.status === 'A' || e.status === 'C') addedCount += 1
    else if (e.status === 'D') deletedCount += 1
    else if (e.status === 'R') renamedCount += 1
    else modifiedCount += 1
  }

  const actionBreakdown: string[] = []
  if (addedCount > 0) actionBreakdown.push(`${addedCount} added`)
  if (modifiedCount > 0) actionBreakdown.push(`${modifiedCount} updated`)
  if (renamedCount > 0) actionBreakdown.push(`${renamedCount} renamed`)
  if (deletedCount > 0) actionBreakdown.push(`${deletedCount} removed`)

  const areasLabel = summarizeTopAreas(entries.map((e) => e.path))
  const fileWord = entries.length === 1 ? 'file' : 'files'
  const headerLine = `Update ${areasLabel} across ${entries.length} ${fileWord} (${actionBreakdown.join(', ')}; +${totalAdditions}/-${totalDeletions} lines):`

  const maxBullets = 12
  const bullets = entries.slice(0, maxBullets).map((entry) => {
    const verb =
      entry.status === 'A'
        ? 'Added'
        : entry.status === 'D'
          ? 'Removed'
          : entry.status === 'R'
            ? 'Renamed'
            : entry.status === 'C'
              ? 'Copied'
              : 'Updated'
    const targetLabel =
      entry.status === 'R' && entry.previousPath
        ? `${entry.previousPath} -> ${entry.path}`
        : entry.path
    return `- ${verb} ${targetLabel} (+${entry.additions}/-${entry.deletions})`
  })

  if (entries.length > maxBullets) {
    bullets.push(`- ... and ${entries.length - maxBullets} additional changed ${entries.length - maxBullets === 1 ? 'file' : 'files'}`)
  }

  const bodyBlock = [headerLine, ...bullets].join('\n')
  if (breaking) {
    return `BREAKING CHANGE: ${summaryText || 'introduce breaking contract update'}\n\n${bodyBlock}`
  }
  return bodyBlock
}

function scrubDiffForAiPrompt(rawDiff: string, maxChars = 10_000): string {
  const scrubbed = rawDiff
    .replace(STAGED_SECRET_CONTENT_RE, '[REDACTED_SECRET]')
    .replace(TROJAN_SOURCE_BIDI_RE, '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
  return scrubbed.length > maxChars ? `${scrubbed.slice(0, maxChars)}\n...[truncated]` : scrubbed
}

async function tryGenerateAiCommitTitleAndDescription(options: {
  branchType: string
  effectiveScope: string | null
  breaking: boolean
  fallbackSummary: string
  entries: readonly StagedFileChangeEntry[]
  diffSnippet: string
  allowedTypes: readonly string[]
  env: NodeJS.ProcessEnv
  fetchImpl?: typeof fetch
}): Promise<{ title: string; description: string } | null> {
  const fetchFn = options.fetchImpl ?? globalThis.fetch
  if (typeof fetchFn !== 'function') return null

  const geminiKey = (options.env.GEMINI_API_KEY || options.env.GOOGLE_API_KEY || '').trim()
  const openaiKey = (options.env.OPENAI_API_KEY || '').trim()
  const anthropicKey = (options.env.ANTHROPIC_API_KEY || '').trim()
  if (!geminiKey && !openaiKey && !anthropicKey) {
    return null
  }

  const scopeHint = options.effectiveScope
    ? `Include scope '(${options.effectiveScope})' only if the changes directly relate to '${options.effectiveScope}'; otherwise omit scope.`
    : 'Omit Conventional Commit scope (use `<type>: <summary>` without parentheses).'

  const systemInstruction = [
    'You generate strict Eggy Conventional Commits 1.0.0 messages in JSON format: {"summary":"...","description":"..."}.',
    `Commit type is '${options.branchType}'${options.breaking ? ' (breaking change)' : ''}.`,
    scopeHint,
    'Rules: summary MUST be lowercase concise imperative English (3-50 chars, no type prefix, no trailing period). description MUST be 1-4 concise lines summarizing what changed and why. Never include markdown code fences around JSON.'
  ].join(' ')

  const userPayload = [
    `Branch task summary: ${options.fallbackSummary}`,
    `Changed files (${options.entries.length}):`,
    ...options.entries.slice(0, 20).map((e) => `- [${e.status}] ${e.path} (+${e.additions}/-${e.deletions})`),
    '',
    'Staged diff excerpt:',
    scrubDiffForAiPrompt(options.diffSnippet)
  ].join('\n')

  let rawJsonText = ''
  try {
    if (geminiKey) {
      const res = await fetchFn(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
        {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(12_000),
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': geminiKey
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: 'user', parts: [{ text: userPayload }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.2 }
          })
        }
      )
      if (!res.ok) return null
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
      }
      rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
    } else if (anthropicKey) {
      const res = await fetchFn('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(12_000),
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': anthropicKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model: 'claude-3-5-haiku-latest',
          max_tokens: 400,
          system: systemInstruction,
          messages: [{ role: 'user', content: userPayload }]
        })
      })
      if (!res.ok) return null
      const data = (await res.json()) as { content?: Array<{ text?: string }> }
      rawJsonText = data.content?.[0]?.text ?? ''
    } else if (openaiKey) {
      const res = await fetchFn('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(12_000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: userPayload }
          ]
        })
      })
      if (!res.ok) return null
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>
      }
      rawJsonText = data.choices?.[0]?.message?.content ?? ''
    }
  } catch {
    return null
  }

  const trimmed = rawJsonText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
  if (!trimmed) return null

  try {
    const parsed = JSON.parse(trimmed) as { summary?: unknown; description?: unknown }
    const rawSummary = typeof parsed.summary === 'string' ? parsed.summary.trim() : ''
    const rawDesc = typeof parsed.description === 'string' ? parsed.description.trim() : ''
    if (!rawSummary) return null
    const strippedSummary = rawSummary.replace(
      /^[a-z][a-z0-9-]*(?:\([a-z0-9._-]+\))?!?:\s+/i,
      ''
    )
    const candidateHeader = formatConventionalCommitHeader({
      type: options.branchType,
      scope: options.effectiveScope,
      breaking: options.breaking,
      summary: strippedSummary
    })
    const validatedTitle = validateExplicitCommitTitle(
      candidateHeader,
      options.branchType,
      options.allowedTypes
    )
    const validatedDesc = rawDesc
      ? sanitizeCommitDescriptionInput(rawDesc)
      : buildCommitDescriptionFromStagedEntries({
          entries: options.entries,
          breaking: options.breaking,
          summaryText: strippedSummary
        })
    return { title: validatedTitle, description: validatedDesc }
  } catch {
    return null
  }
}

export async function resolveAutoCommitTitleAndDescription(options: {
  currentBranch: string
  branchBaseType: string
  branchBreaking: boolean
  configuredEggyTitle: string
  configuredEggyScope: string
  explicitTitle?: string
  explicitDescription?: string
  explicitScope?: string
  noScope?: boolean
  explicitBreaking?: boolean
  ai?: boolean
  entries: readonly StagedFileChangeEntry[]
  diffSnippet?: string
  allowedTypes: readonly string[]
  enforceBranchPrefixOnExplicitTitle?: boolean
  preserveCanonicalTaskScope?: boolean
  env?: NodeJS.ProcessEnv
  fetchImpl?: typeof fetch
  warnings?: string[]
}): Promise<{
  commitTitle: string
  commitDescription: string
  canonicalTaskTitle: string
  taskScope: string | null
  effectiveScope: string | null
  scopeOmittedAsUnrelated: boolean
}> {
  const branchDerivedTitle = deriveCommitTitleFromBranch(options.currentBranch)
  const canonicalTaskTitle = options.configuredEggyTitle || branchDerivedTitle
  const parsedCanonical = parseConventionalCommitHeader(canonicalTaskTitle) ?? {
    type: options.branchBaseType,
    scope: null,
    breaking: options.branchBreaking,
    summary: options.currentBranch.split('/').slice(1).join(' ').replace(/[_-]+/g, ' ').trim() || 'update'
  }

  const taskScope =
    (options.configuredEggyScope ? validateScopeToken(options.configuredEggyScope) : null) ??
    parsedCanonical.scope

  const isBreaking =
    Boolean(options.explicitBreaking) || options.branchBreaking || parsedCanonical.breaking

  if (options.explicitTitle !== undefined) {
    let validatedTitle = validateExplicitCommitTitle(
      options.explicitTitle,
      options.branchBaseType,
      options.allowedTypes,
      { enforceBranchPrefixMatch: options.enforceBranchPrefixOnExplicitTitle }
    )
    const parsedExplicit = parseConventionalCommitHeader(validatedTitle)
    let effectiveScope = parsedExplicit?.scope ?? null
    if (parsedExplicit && (options.noScope || options.explicitScope !== undefined || options.explicitBreaking)) {
      effectiveScope = options.noScope
        ? null
        : options.explicitScope !== undefined
          ? validateScopeToken(options.explicitScope)
          : parsedExplicit.scope
      validatedTitle = formatConventionalCommitHeader({
        type: parsedExplicit.type,
        scope: effectiveScope,
        breaking: Boolean(options.explicitBreaking) || parsedExplicit.breaking,
        summary: parsedExplicit.summary
      })
    }
    const commitDescription =
      options.explicitDescription !== undefined
        ? sanitizeCommitDescriptionInput(options.explicitDescription)
        : buildCommitDescriptionFromStagedEntries({
            entries: options.entries,
            breaking: parsedExplicit?.breaking || isBreaking,
            summaryText: parsedExplicit?.summary || parsedCanonical.summary
          })
    return {
      commitTitle: validatedTitle,
      commitDescription,
      canonicalTaskTitle: options.enforceBranchPrefixOnExplicitTitle
        ? validatedTitle
        : canonicalTaskTitle,
      taskScope,
      effectiveScope,
      scopeOmittedAsUnrelated: false
    }
  }

  let effectiveScope: string | null = null
  let scopeOmittedAsUnrelated = false
  if (options.noScope) {
    effectiveScope = null
  } else if (options.explicitScope !== undefined && options.explicitScope.trim()) {
    effectiveScope = validateScopeToken(options.explicitScope)
  } else if (taskScope) {
    if (options.preserveCanonicalTaskScope) {
      effectiveScope = taskScope
    } else {
      const related = shouldIncludeTaskScopeForStagedFiles(
        taskScope,
        options.entries.map((e) => e.path)
      )
      effectiveScope = related ? taskScope : null
      scopeOmittedAsUnrelated = !related
    }
  }

  if (options.ai) {
    const aiGenerated = await tryGenerateAiCommitTitleAndDescription({
      branchType: parsedCanonical.type,
      effectiveScope,
      breaking: isBreaking,
      fallbackSummary: parsedCanonical.summary,
      entries: options.entries,
      diffSnippet: options.diffSnippet ?? '',
      allowedTypes: options.allowedTypes,
      env: options.env ?? process.env,
      fetchImpl: options.fetchImpl
    })
    if (aiGenerated) {
      return {
        commitTitle: aiGenerated.title,
        commitDescription:
          options.explicitDescription !== undefined
            ? sanitizeCommitDescriptionInput(options.explicitDescription)
            : aiGenerated.description,
        canonicalTaskTitle,
        taskScope,
        effectiveScope,
        scopeOmittedAsUnrelated
      }
    }
    options.warnings?.push(
      'AI commit message generation unavailable (no GEMINI_API_KEY / ANTHROPIC_API_KEY / OPENAI_API_KEY configured or offline); fell back to deterministic branch-convention message and diff description.'
    )
  }

  const commitTitle = formatConventionalCommitHeader({
    type: parsedCanonical.type,
    scope: effectiveScope,
    breaking: isBreaking,
    summary: parsedCanonical.summary
  })

  const commitDescription =
    options.explicitDescription !== undefined
      ? sanitizeCommitDescriptionInput(options.explicitDescription)
      : buildCommitDescriptionFromStagedEntries({
          entries: options.entries,
          breaking: isBreaking,
          summaryText: parsedCanonical.summary
        })

  return {
    commitTitle,
    commitDescription,
    canonicalTaskTitle,
    taskScope,
    effectiveScope,
    scopeOmittedAsUnrelated
  }
}

const STRICT_JSON_EXCLUDE_RE = /(?:^|\/)(?:tsconfig(?:\.[^/]+)?\.json|\.vscode\/[^/]+\.json)$/i

/**
 * Fast incremental verification scoped strictly to uncommitted / modified files so post-sync
 * and pre-commit re-checks run in milliseconds while catching syntax, JSON, lint, and targeted test regressions.
 */
export function runFastUncommittedFileChecks(options: {
  repoRoot: string
  candidateRelPaths: readonly string[]
  runDeepChecks?: boolean
  env?: NodeJS.ProcessEnv
  log?: (line: string) => void
}): void {
  const { repoRoot, candidateRelPaths, runDeepChecks, env, log = () => {} } = options
  if (candidateRelPaths.length === 0) return

  let rootReal = repoRoot
  try {
    rootReal = realpathSync(repoRoot)
  } catch {
    rootReal = repoRoot
  }

  const safeExistingFiles: string[] = []
  for (const relPath of candidateRelPaths) {
    if (!relPath || FORBIDDEN_NODE_MODULES_RE.test(relPath)) continue
    const absPath = join(repoRoot, relPath)
    if (!existsSync(absPath)) continue
    try {
      const lst = lstatSync(absPath)
      if (lst.isSymbolicLink() || !lst.isFile() || lst.size > 10 * 1024 * 1024) continue
      const realAbs = realpathSync(absPath)
      const relToRoot = relative(rootReal, realAbs)
      if (!relToRoot || relToRoot.startsWith('..') || relToRoot.startsWith(sep)) continue
      safeExistingFiles.push(relPath)
    } catch {
      continue
    }
  }

  if (safeExistingFiles.length === 0) return

  const lintTargets: string[] = []
  const directTestFiles = new Set<string>()
  let hasUncommittedTypeScript = false

  for (const relPath of safeExistingFiles) {
    const absPath = join(repoRoot, relPath)
    const lower = relPath.toLowerCase()
    const ext = extname(lower)

    if (ext === '.ts' || ext === '.tsx') {
      hasUncommittedTypeScript = true
    }

    // 1. Fast strict JSON syntax check on changed `.json` files (excluding JSONC tsconfig/.vscode)
    if (ext === '.json' && !STRICT_JSON_EXCLUDE_RE.test(relPath)) {
      try {
        JSON.parse(readFileSync(absPath, 'utf8'))
      } catch (err) {
        throw new CliError(
          `Uncommitted JSON syntax check failed in '${relPath}': ${err instanceof Error ? err.message : String(err)}`
        )
      }
    }

    // 2. Fast Node 24 syntax check on changed pure JavaScript files (`.js` / `.mjs` / `.cjs`)
    if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
      try {
        execFileSync(process.execPath, ['--check', absPath], {
          cwd: repoRoot,
          env,
          timeout: 15_000,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe']
        })
      } catch (err) {
        const errText = formatGitExecError(err)
        throw new CliError(`Uncommitted syntax check failed in '${relPath}': ${errText}`)
      }
    }

    if (runDeepChecks) {
      if (ext === '.js' || ext === '.mjs' || ext === '.cjs' || ext === '.ts' || ext === '.tsx') {
        lintTargets.push(relPath)
      }
      if (/\.(?:test|spec)\.(?:mjs|cjs|js)$/.test(lower)) {
        directTestFiles.add(relPath)
      } else if (ext === '.mjs' || ext === '.js') {
        const stem = basename(relPath, ext)
        for (const candidateTest of [`test/${stem}.test.mjs`, `test/${stem}.test.js`]) {
          if (existsSync(join(repoRoot, candidateTest))) {
            directTestFiles.add(candidateTest)
          }
        }
      }
    }
  }

  if (runDeepChecks) {
    const isMonorepoWorkspace = existsSync(join(repoRoot, 'pnpm-workspace.yaml'))
    const tsconfigDirsToCheck = new Set<string>()

    if (hasUncommittedTypeScript) {
      if (isMonorepoWorkspace) {
        for (const relPath of safeExistingFiles) {
          const ext = extname(relPath.toLowerCase())
          if (ext !== '.ts' && ext !== '.tsx') continue
          const segs = relPath.replace(/\\/g, '/').split('/').filter(Boolean)
          if (segs.length >= 2 && (segs[0] === 'apps' || segs[0] === 'packages')) {
            const pkgDir = `${segs[0]}/${segs[1]}`
            if (existsSync(join(repoRoot, pkgDir, 'tsconfig.json'))) {
              tsconfigDirsToCheck.add(pkgDir)
            }
          }
        }
      } else if (existsSync(join(repoRoot, 'tsconfig.json'))) {
        tsconfigDirsToCheck.add('.')
      }
    }

    for (const tsDirRel of tsconfigDirsToCheck) {
      const tsDirAbs = tsDirRel === '.' ? repoRoot : join(repoRoot, tsDirRel)
      const pkgTscBin = join(
        tsDirAbs,
        'node_modules',
        '.bin',
        process.platform === 'win32' ? 'tsc.cmd' : 'tsc'
      )
      const rootTscBin = join(
        repoRoot,
        'node_modules',
        '.bin',
        process.platform === 'win32' ? 'tsc.cmd' : 'tsc'
      )
      const effectiveTscBin = existsSync(pkgTscBin)
        ? pkgTscBin
        : existsSync(rootTscBin)
          ? rootTscBin
          : ''
      if (!effectiveTscBin || process.platform === 'win32') continue
      const label = tsDirRel === '.' ? 'tsconfig.json' : `${tsDirRel}/tsconfig.json`
      log(`Running TypeScript typecheck (tsc --noEmit) on '${label}' for uncommitted changes...`)
      try {
        execFileSync(effectiveTscBin, ['-p', join(tsDirAbs, 'tsconfig.json'), '--noEmit'], {
          cwd: tsDirAbs,
          env,
          timeout: 120_000,
          maxBuffer: 16 * 1024 * 1024,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe']
        })
      } catch (err) {
        throw new CliError(
          `TypeScript typecheck failed in '${label}' for uncommitted changes: ${formatGitExecError(err)}`
        )
      }
    }

    const localEslintBin = join(
      repoRoot,
      'node_modules',
      '.bin',
      process.platform === 'win32' ? 'eslint.cmd' : 'eslint'
    )
    const hasRootEslintConfig =
      existsSync(join(repoRoot, 'eslint.config.js')) ||
      existsSync(join(repoRoot, 'eslint.config.mjs')) ||
      existsSync(join(repoRoot, 'eslint.config.cjs'))
    if (
      lintTargets.length > 0 &&
      hasRootEslintConfig &&
      existsSync(localEslintBin) &&
      process.platform !== 'win32'
    ) {
      log(`Running incremental ESLint check on ${lintTargets.length} uncommitted file(s)...`)
      try {
        execFileSync(localEslintBin, ['--max-warnings=0', ...lintTargets], {
          cwd: repoRoot,
          env,
          timeout: 60_000,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe']
        })
      } catch (err) {
        throw new CliError(
          `Incremental ESLint check failed on uncommitted files: ${formatGitExecError(err)}`
        )
      }
    }

    for (const testRel of directTestFiles) {
      const absTest = join(repoRoot, testRel)
      log(`Running targeted unit test '${testRel}' for uncommitted changes...`)
      try {
        execFileSync(process.execPath, ['--test', absTest], {
          cwd: repoRoot,
          env,
          timeout: 120_000,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe']
        })
      } catch (err) {
        throw new CliError(
          `Targeted unit test '${testRel}' failed for uncommitted changes: ${formatGitExecError(err)}`
        )
      }
    }
  }
}

export function runLocalGovernanceVerifiers(options: {
  repoRoot: string
  env?: NodeJS.ProcessEnv
  commandName: 'eggy commit' | 'eggy push'
  log?: (line: string) => void
}): void {
  const { repoRoot, env, commandName, log = () => {} } = options
  let rootReal = repoRoot
  try {
    rootReal = realpathSync(repoRoot)
  } catch {
    rootReal = repoRoot
  }
  for (const relScript of LOCAL_GOVERNANCE_VERIFIERS) {
    const fullScript = join(repoRoot, relScript)
    if (!existsSync(fullScript)) continue
    try {
      const lst = lstatSync(fullScript)
      if (lst.isSymbolicLink() || !lst.isFile()) continue
      const scriptReal = realpathSync(fullScript)
      const relToRoot = relative(rootReal, scriptReal)
      if (!relToRoot || relToRoot.startsWith('..') || relToRoot.startsWith(sep)) continue
    } catch {
      continue
    }
    log(`Running fast local verifier '${relScript}'...`)
    try {
      execFileSync(process.execPath, [fullScript], {
        cwd: repoRoot,
        env,
        timeout: 60_000,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch (err) {
      const stageWord = commandName === 'eggy push' ? 'pre-push' : 'pre-commit'
      throw new CliError(
        `Local ${stageWord} governance check '${relScript}' failed: ${formatGitExecError(err)}\nFix the reported violation locally (or pass '--skip-verify') and run '${commandName}' again.`
      )
    }
  }
}

function listUncommittedCandidatePaths(options: {
  repoRoot: string
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
}): string[] {
  const { repoRoot, exec, env } = options
  const paths = new Set<string>()
  try {
    const statusRaw = exec('git', ['status', '--porcelain', '--untracked-files=all'], {
      cwd: repoRoot,
      env
    })
    for (const rawLine of statusRaw.split(/\r?\n/)) {
      if (rawLine.length < 4) continue
      const xy = rawLine.slice(0, 2)
      if (xy.includes('D')) continue
      let relPath = rawLine.slice(3).trim()
      if (relPath.includes(' -> ')) {
        const parts = relPath.split(' -> ')
        relPath = parts[parts.length - 1]?.trim() || relPath
      }
      if (relPath.startsWith('"') && relPath.endsWith('"')) {
        relPath = relPath.slice(1, -1)
      }
      if (relPath) paths.add(relPath)
    }
  } catch {
    // Ignore
  }
  return [...paths].sort()
}

export async function runCommitWorkflow(
  options: CommitWorkflowOptions = {}
): Promise<CommitWorkflowResult> {
  const env = options.env ?? process.env
  const baseCwd = resolve(options.cwd ?? process.cwd())
  const exec = options.exec ?? defaultExecRunner
  const log = options.log ?? (() => {})
  const commandName = options.commandName ?? 'eggy commit'
  const requireOriginRemote = options.requireOriginRemote ?? commandName === 'eggy push'
  const requireRemoteBaseSync = options.requireRemoteBaseSync ?? commandName === 'eggy push'
  const allowZeroChangesIfAheadOfBase =
    options.allowZeroChangesIfAheadOfBase ?? commandName === 'eggy push'
  const concludeActiveMergeIfClean =
    options.concludeActiveMergeIfClean ?? commandName === 'eggy commit'
  const persistBranchEggyTitle =
    options.persistBranchEggyTitle ?? commandName === 'eggy push'
  const enforceBranchPrefixOnExplicitTitle =
    options.enforceBranchPrefixOnExplicitTitle ?? commandName === 'eggy push'
  const warnings: string[] = []

  if (options.scope !== undefined && options.noScope) {
    throw new CliError('Cannot combine --scope with --no-scope.')
  }

  if (commandName === 'eggy push') {
    checkRequiredCommands({ exec, env })
  } else {
    try {
      exec('git', ['--version'], { env })
    } catch {
      throw new CliError("Required command 'git' was not found in PATH. Install Git first.")
    }
  }

  let repoRoot: string
  try {
    repoRoot = resolve(
      exec('git', ['rev-parse', '--show-toplevel'], { cwd: baseCwd, env }).trim()
    )
  } catch {
    throw new CliError(
      `Current directory '${baseCwd}' is not inside a Git repository. Run '${commandName}' inside a cloned or 'eggy create'-initialized repository.`
    )
  }

  let currentBranch = ''
  try {
    currentBranch = exec('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], {
      cwd: repoRoot,
      env
    }).trim()
  } catch {
    throw new CliError(
      `Repository is in detached HEAD state. Check out a work branch (\`<type>/<slug>\`) before running \`${commandName}\`.`
    )
  }

  const repoCfg = loadRepoEggyPushConfig(repoRoot, options.devBranch)
  const protectedBranches = new Set(
    [repoCfg.mainBranch, repoCfg.devBranch, repoCfg.hotfixBranch ?? '', 'release'].filter(Boolean)
  )
  if (protectedBranches.has(currentBranch)) {
    throw new CliError(
      `Refusing to run '${commandName}' directly on protected branch '${currentBranch}'. Switch to a feature/fix branch ('<type>/<slug>') first.`
    )
  }
  if (currentBranch.startsWith('release/')) {
    throw new CliError(
      `Refusing to run '${commandName}' directly on release branch '${currentBranch}'. Run 'eggy release' to ship '${currentBranch}' into '${repoCfg.mainBranch}', or run 'eggy task fix "<title>" --release' to create a 'fix/...' branch targeting '${currentBranch}'.`
    )
  }
  if (repoCfg.hotfixBranch && currentBranch.startsWith(`${repoCfg.hotfixBranch}/`)) {
    throw new CliError(
      `Refusing to run '${commandName}' directly on hotfix branch '${currentBranch}'. Run 'eggy production --hotfix' to ship '${currentBranch}' into '${repoCfg.mainBranch}', or run 'eggy task fix "<title>" --hotfix' to create a 'fix/...' branch targeting '${currentBranch}'.`
    )
  }

  let configuredBranchBase = ''
  try {
    configuredBranchBase = exec(
      'git',
      ['config', '--get', `branch.${currentBranch}.eggyBase`],
      { cwd: repoRoot, env }
    ).trim()
  } catch {
    configuredBranchBase = ''
  }

  let targetBaseBranch: string
  if (options.preResolvedTargetBaseBranch) {
    targetBaseBranch = options.preResolvedTargetBaseBranch
  } else if (options.hotfix) {
    if (!repoCfg.hotfixBranch) {
      throw new CliError(
        `Hotfix branch is disabled ('hotfixBranch: null' in .github/eggy.json). Configure 'hotfixBranch' before running '${commandName} --hotfix'.`
      )
    }
    if (
      configuredBranchBase &&
      (configuredBranchBase === repoCfg.hotfixBranch ||
        configuredBranchBase.startsWith(`${repoCfg.hotfixBranch}/`))
    ) {
      targetBaseBranch = validateBranchNameInput(configuredBranchBase, 'branch eggyBase')
    } else {
      let localTrackedHotfix = ''
      try {
        const trackedOut = exec(
          'git',
          [
            'for-each-ref',
            '--sort=-refname',
            '--format=%(refname:short)',
            `refs/remotes/origin/${repoCfg.hotfixBranch}/v*`
          ],
          { cwd: repoRoot, env }
        ).trim()
        const firstLine = trackedOut.split(/\r?\n/)[0]?.trim() ?? ''
        if (firstLine.startsWith('origin/')) {
          localTrackedHotfix = firstLine.slice('origin/'.length)
        }
      } catch {
        localTrackedHotfix = ''
      }
      targetBaseBranch = localTrackedHotfix || `${repoCfg.hotfixBranch}/v0.1.0`
    }
  } else if (options.baseBranch) {
    targetBaseBranch = validateBranchNameInput(options.baseBranch, 'base-branch')
  } else if (options.devBranch) {
    targetBaseBranch = repoCfg.devBranch
  } else if (configuredBranchBase) {
    targetBaseBranch = validateBranchNameInput(configuredBranchBase, 'branch eggyBase')
  } else {
    targetBaseBranch = repoCfg.devBranch
  }

  if (targetBaseBranch === repoCfg.mainBranch) {
    throw new CliError(
      `Refusing to target production branch '${repoCfg.mainBranch}' with '${commandName}'. Merge your work branch into '${repoCfg.devBranch}'${repoCfg.hotfixBranch ? ` (or '${repoCfg.hotfixBranch}/v*')` : ''} first, then run 'eggy release' / 'eggy production'.`
    )
  }

  const isHotfixOrReleaseStagingTarget =
    Boolean(
      repoCfg.hotfixBranch &&
        (targetBaseBranch === repoCfg.hotfixBranch ||
          targetBaseBranch.startsWith(`${repoCfg.hotfixBranch}/v`))
    ) || /^release\/v\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/.test(targetBaseBranch)

  if (isHotfixOrReleaseStagingTarget) {
    const isFixWorkBranch =
      currentBranch.startsWith('fix/') && currentBranch.length > 'fix/'.length
    if (!isFixWorkBranch) {
      const fixCmdHint = targetBaseBranch.startsWith('release/')
        ? 'eggy task fix "<title>" --release'
        : 'eggy task fix "<title>" --hotfix'
      throw new CliError(
        `Pull Requests targeting '${targetBaseBranch}' must originate from a 'fix/...' branch without breaking changes (got '${currentBranch}'). Run '${fixCmdHint}' to create a valid fix branch.`
      )
    }
  }

  const branchSpec = currentBranch.startsWith('chore/sync-')
    ? { baseType: 'chore', breaking: false }
    : validateWorkBranchForPush(currentBranch, repoCfg.allowedTypes)

  let validatedExplicitTitle: string | undefined
  if (options.title !== undefined) {
    validatedExplicitTitle = validateExplicitCommitTitle(
      options.title,
      branchSpec.baseType,
      repoCfg.allowedTypes,
      { enforceBranchPrefixMatch: enforceBranchPrefixOnExplicitTitle }
    )
  }

  let rawOriginUrl = ''
  let hasOriginRemote = false
  try {
    rawOriginUrl = exec('git', ['remote', 'get-url', 'origin'], { cwd: repoRoot, env }).trim()
    hasOriginRemote = Boolean(rawOriginUrl)
  } catch {
    hasOriginRemote = false
  }

  if (!hasOriginRemote && requireOriginRemote) {
    throw new CliError("Git remote 'origin' is not configured in this repository.")
  }

  const safeOriginUrl = hasOriginRemote ? validateGitRemoteUrl(rawOriginUrl) : ''
  const parsedRemoteRepo = options.repo
    ? (() => {
        const t = parseRepoTarget(options.repo)
        if (!t.owner) {
          throw new CliError(`--repo must be in '<owner>/<repo>' format (got '${options.repo}').`)
        }
        return { owner: t.owner, repo: t.name }
      })()
    : safeOriginUrl
      ? parseGitHubRepoFromRemoteUrl(safeOriginUrl)
      : null

  if (!parsedRemoteRepo && requireOriginRemote) {
    throw new CliError(
      `Could not infer GitHub '<owner>/<repo>' from remote origin '${safeOriginUrl}'. Pass '--repo <owner>/<repo>'.`
    )
  }

  const owner = parsedRemoteRepo?.owner ?? ''
  const repo = parsedRemoteRepo?.repo ?? (basename(repoRoot) || 'local-repo')
  const fullRepo = owner ? `${owner}/${repo}` : repo

  const gitLocalEnv: NodeJS.ProcessEnv = {
    ...env,
    GIT_TERMINAL_PROMPT: '0'
  }
  delete gitLocalEnv.GH_TOKEN
  delete gitLocalEnv.GITHUB_TOKEN
  delete gitLocalEnv.EGGY_TOKEN
  delete gitLocalEnv.NPM_TOKEN

  let resolvedAuth = options.preResolvedAuth ?? null
  if (!resolvedAuth && !options.dryRun && hasOriginRemote) {
    try {
      resolvedAuth = resolveGitHubToken({ env, readGhCliToken: options.readGhCliToken })
    } catch {
      resolvedAuth = null
    }
  }

  const gitNetEnv: NodeJS.ProcessEnv = resolvedAuth
    ? {
        ...gitLocalEnv,
        GH_TOKEN: resolvedAuth.token,
        GH_HOST: resolvedAuth.hostname || 'github.com',
        GIT_TERMINAL_PROMPT: '0'
      }
    : gitLocalEnv
  const credArgs = safeOriginUrl && resolvedAuth ? gitCredentialArgs(safeOriginUrl) : []

  let configuredEggyTitle = ''
  try {
    configuredEggyTitle = exec('git', ['config', '--get', `branch.${currentBranch}.eggyTitle`], {
      cwd: repoRoot,
      env: gitLocalEnv
    }).trim()
  } catch {
    configuredEggyTitle = ''
  }

  let configuredEggyScope = ''
  try {
    configuredEggyScope = exec('git', ['config', '--get', `branch.${currentBranch}.eggyScope`], {
      cwd: repoRoot,
      env: gitLocalEnv
    }).trim()
  } catch {
    configuredEggyScope = ''
  }

  if (options.dryRun) {
    assertNoLocalConflictsOrInProgressGitOp({
      repoRoot,
      exec,
      env: gitLocalEnv,
      devBranch: targetBaseBranch,
      stageLabel: 'dry-run preflight',
      commandName,
      allowCleanMergeHead: concludeActiveMergeIfClean
    })
    const candidatePaths = listUncommittedCandidatePaths({
      repoRoot,
      exec,
      env: gitLocalEnv
    })
    const previewEntries: StagedFileChangeEntry[] = candidatePaths.map((p) => ({
      status: 'M',
      path: p,
      additions: 0,
      deletions: 0
    }))
    const msgPlan = await resolveAutoCommitTitleAndDescription({
      currentBranch,
      branchBaseType: branchSpec.baseType,
      branchBreaking: branchSpec.breaking,
      configuredEggyTitle,
      configuredEggyScope,
      explicitTitle: validatedExplicitTitle,
      explicitDescription: options.description,
      explicitScope: options.scope,
      noScope: options.noScope,
      explicitBreaking: options.breaking,
      ai: false,
      entries: previewEntries,
      allowedTypes: repoCfg.allowedTypes,
      enforceBranchPrefixOnExplicitTitle,
      preserveCanonicalTaskScope: commandName === 'eggy push',
      env,
      warnings
    })
    let dryHeadSha = ''
    try {
      dryHeadSha = exec('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, env: gitLocalEnv }).trim()
    } catch {
      dryHeadSha = '0000000'
    }
    return {
      status: 'dry-run',
      repository: fullRepo,
      repoRoot,
      repoCfg,
      owner,
      repo,
      safeOriginUrl,
      credArgs,
      gitLocalEnv,
      gitNetEnv,
      featureBranch: currentBranch,
      baseBranch: targetBaseBranch,
      devBranch: targetBaseBranch,
      baseSyncSource: options.noSync ? 'skipped' : hasOriginRemote ? 'remote' : 'local',
      baseSynced: false,
      commitCreated: false,
      commitSha: dryHeadSha,
      commitTitle: msgPlan.commitTitle,
      commitDescription: msgPlan.commitDescription,
      canonicalTaskTitle: msgPlan.canonicalTaskTitle,
      taskScope: msgPlan.taskScope,
      effectiveScope: msgPlan.effectiveScope,
      scopeOmittedAsUnrelated: msgPlan.scopeOmittedAsUnrelated,
      stagedFiles: previewEntries,
      aheadOfBase: 0,
      behindBase: 0,
      remoteBranchSha: '',
      rebasedOntoReplayedBase: false,
      needsForceWithLease: false,
      porcelainBeforeCommit: '',
      uncommittedChecksPassed: true,
      warnings
    }
  }

  // Reinforce local dev/hotfix branch merge locks & activate `.githooks` on trusted repositories
  let hooksActivated = false
  if (options.preResolvedIdentity && owner) {
    const hooksSetup = reinforceLocalBranchLocksAndTrustedHooks({
      repoRoot,
      repoOwner: owner,
      actorLogin: options.preResolvedIdentity.login,
      devBranch: repoCfg.devBranch,
      hotfixBranch:
        repoCfg.hotfixBranch && targetBaseBranch.startsWith(`${repoCfg.hotfixBranch}/`)
          ? targetBaseBranch
          : repoCfg.hotfixBranch,
      exec,
      env: gitLocalEnv
    })
    hooksActivated = hooksSetup.hooksActivated
    if (hooksSetup.untrustedHooksWarning) {
      warnings.push(hooksSetup.untrustedHooksWarning)
    }
  } else {
    try {
      const configuredHooksPath = exec('git', ['config', '--get', 'core.hooksPath'], {
        cwd: repoRoot,
        env: gitLocalEnv
      }).trim()
      hooksActivated = configuredHooksPath === '.githooks' || configuredHooksPath === './.githooks'
    } catch {
      hooksActivated = false
    }
  }

  // Step 1: Fail-closed preflight check for unresolved conflicts or unfinished merge/rebase
  log('Checking local workspace for unresolved merge conflicts...')
  assertNoLocalConflictsOrInProgressGitOp({
    repoRoot,
    exec,
    env: gitLocalEnv,
    devBranch: targetBaseBranch,
    stageLabel: 'pre-sync workspace check',
    commandName,
    allowCleanMergeHead: concludeActiveMergeIfClean
  })

  // Step 2: Sync base branch — prioritizing remote `origin/<targetBaseBranch>` first, with graceful local fallback when offline
  let baseSyncRef = ''
  let baseSyncSource: 'remote' | 'local-fallback' | 'local' | 'skipped' = 'skipped'
  let baseSynced = false

  const refExistsLocally = (fullRef: string): boolean => {
    try {
      exec('git', ['rev-parse', '--verify', '--quiet', fullRef], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
      return true
    } catch {
      return false
    }
  }

  if (!options.noSync) {
    if (hasOriginRemote) {
      log(`Fetching latest refs from 'origin' and checking 'origin/${targetBaseBranch}'...`)
      let fetchedRemoteOk = false
      try {
        exec('git', [...credArgs, 'fetch', '--prune', 'origin'], {
          cwd: repoRoot,
          env: gitNetEnv
        })
        fetchedRemoteOk = true
      } catch (err) {
        if (requireRemoteBaseSync) {
          throw new CliError(`Failed to fetch from 'origin': ${formatGitExecError(err)}`)
        }
        warnings.push(
          `Could not fetch remote 'origin' (${formatGitExecError(err)}); falling back to local base branch ref.`
        )
      }

      const hasRemoteBaseRef = refExistsLocally(`refs/remotes/origin/${targetBaseBranch}`)
      const hasLocalBaseRef = refExistsLocally(`refs/heads/${targetBaseBranch}`)

      if (fetchedRemoteOk) {
        if (!hasRemoteBaseRef) {
          if (requireRemoteBaseSync) {
            throw new CliError(
              `Base branch 'origin/${targetBaseBranch}' does not exist on remote 'origin'. Ensure '${targetBaseBranch}' is pushed before running '${commandName}'.`
            )
          }
          if (hasLocalBaseRef) {
            baseSyncRef = targetBaseBranch
            baseSyncSource = 'local-fallback'
          }
        } else {
          baseSyncRef = `origin/${targetBaseBranch}`
          baseSyncSource = 'remote'
        }
      } else if (hasRemoteBaseRef) {
        baseSyncRef = `origin/${targetBaseBranch}`
        baseSyncSource = 'local-fallback'
      } else if (hasLocalBaseRef) {
        baseSyncRef = targetBaseBranch
        baseSyncSource = 'local-fallback'
      }
    } else if (refExistsLocally(`refs/heads/${targetBaseBranch}`)) {
      baseSyncRef = targetBaseBranch
      baseSyncSource = 'local'
    }
  } else if (refExistsLocally(`refs/remotes/origin/${targetBaseBranch}`)) {
    baseSyncRef = `origin/${targetBaseBranch}`
  } else if (refExistsLocally(`refs/heads/${targetBaseBranch}`)) {
    baseSyncRef = targetBaseBranch
  }

  const countCommitsBehindBase = (): number => {
    if (!baseSyncRef) return 0
    try {
      const countRaw = exec('git', ['rev-list', '--count', `HEAD..${baseSyncRef}`], {
        cwd: repoRoot,
        env: gitLocalEnv
      }).trim()
      return Number.parseInt(countRaw, 10) || 0
    } catch {
      return 0
    }
  }

  // Step 3a: Fast-forward onto `<baseSyncRef>` before committing when possible (preserves linear history)
  if (!options.noSync && baseSyncRef && countCommitsBehindBase() > 0) {
    try {
      exec('git', ['merge', '--ff-only', baseSyncRef], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
      baseSynced = true
      log(`Fast-forwarded '${currentBranch}' onto latest '${baseSyncRef}'.`)
    } catch {
      // Non-fast-forward or overlapping uncommitted files; will commit local edits first and run a 3-way merge next.
    }
  }

  // Step 3b (Pre-Commit Fast Incremental Uncommitted Checks & Governance Verifiers)
  const preCommitCandidateFiles = listUncommittedCandidatePaths({
    repoRoot,
    exec,
    env: gitLocalEnv
  })
  if (!options.skipVerify) {
    runFastUncommittedFileChecks({
      repoRoot,
      candidateRelPaths: preCommitCandidateFiles,
      runDeepChecks: Boolean(options.runUncommittedChecks),
      env: gitLocalEnv,
      log
    })
    if (hooksActivated) {
      runLocalGovernanceVerifiers({
        repoRoot,
        env: gitLocalEnv,
        commandName,
        log
      })
    }
  }

  // Persist explicit `--title` onto `branch.<currentBranch>.eggyTitle` only when requested (e.g. `eggy push --title` or `eggy commit --set-task-title`)
  if (validatedExplicitTitle && persistBranchEggyTitle) {
    try {
      exec('git', ['config', `branch.${currentBranch}.eggyTitle`, validatedExplicitTitle], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
      configuredEggyTitle = validatedExplicitTitle
    } catch {
      // Non-fatal if local config is read-only
    }
  }

  const porcelainBeforeCommit = exec('git', ['status', '--porcelain'], {
    cwd: repoRoot,
    env: gitLocalEnv
  }).trim()
  const preStagedList = exec('git', ['diff', '--cached', '--name-only'], {
    cwd: repoRoot,
    env: gitLocalEnv
  })
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
  const preStagedFiles = new Set(preStagedList)
  const activeMergeBeforeCommit = detectInProgressGitOperation({
    repoRoot,
    exec,
    env: gitLocalEnv
  })

  let commitCreated = false
  let stagedEntries: StagedFileChangeEntry[] = []
  let resolvedCommitTitle = ''
  let resolvedCommitDescription = ''
  let canonicalTaskTitle = ''
  let taskScope: string | null = null
  let effectiveScope: string | null = null
  let scopeOmittedAsUnrelated = false

  const executeStagedCommit = async (modeLabel: 'staged' | 'all' | 'empty'): Promise<void> => {
    if (modeLabel === 'all') {
      exec('git', ['add', '-A'], { cwd: repoRoot, env: gitLocalEnv })
    }
    if (modeLabel !== 'empty') {
      assertSafeStagedFilesBeforeCommit({
        repoRoot,
        exec,
        env: gitLocalEnv,
        preStagedFiles,
        commandName
      })
    }

    stagedEntries = collectStagedDiffEntries({
      repoRoot,
      exec,
      env: gitLocalEnv
    })

    if (modeLabel !== 'empty' && stagedEntries.length === 0 && activeMergeBeforeCommit !== 'merge') {
      return
    }

    let diffSnippet = ''
    if (options.ai && stagedEntries.length > 0) {
      try {
        diffSnippet = exec('git', ['diff', '--cached', '--no-color', '-U2'], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
      } catch {
        diffSnippet = ''
      }
    }

    const msgPlan = await resolveAutoCommitTitleAndDescription({
      currentBranch,
      branchBaseType: branchSpec.baseType,
      branchBreaking: branchSpec.breaking,
      configuredEggyTitle,
      configuredEggyScope,
      explicitTitle: validatedExplicitTitle,
      explicitDescription: options.description,
      explicitScope: options.scope,
      noScope: options.noScope,
      explicitBreaking: options.breaking,
      ai: options.ai,
      entries: stagedEntries,
      diffSnippet,
      allowedTypes: repoCfg.allowedTypes,
      enforceBranchPrefixOnExplicitTitle,
      preserveCanonicalTaskScope: commandName === 'eggy push',
      env,
      fetchImpl: options.fetchImpl,
      warnings
    })

    resolvedCommitTitle = msgPlan.commitTitle
    resolvedCommitDescription = msgPlan.commitDescription
    canonicalTaskTitle = msgPlan.canonicalTaskTitle
    taskScope = msgPlan.taskScope
    effectiveScope = msgPlan.effectiveScope
    scopeOmittedAsUnrelated = msgPlan.scopeOmittedAsUnrelated

    if (modeLabel === 'staged') {
      log(
        `Committing ${stagedEntries.length} pre-staged file(s) (--staged) as '${resolvedCommitTitle}'...`
      )
    } else {
      log(`Staging and committing local changes as '${resolvedCommitTitle}'...`)
    }

    const commitArgs = ['commit']
    if (modeLabel === 'empty') commitArgs.push('--allow-empty')
    commitArgs.push('-m', resolvedCommitTitle)
    if (resolvedCommitDescription) {
      commitArgs.push('-m', resolvedCommitDescription)
    }

    try {
      exec('git', commitArgs, { cwd: repoRoot, env: gitLocalEnv })
      commitCreated = true
    } catch (err) {
      const errDetail = formatGitExecError(err)
      const signingHint = /gpg failed|signing failed|agent refused/i.test(errDetail)
        ? ` (Tip: unlock your SSH/GPG signing agent, or disable 'commit.gpgsign' locally — work commits on '${currentBranch}' are automatically signed by GitHub upon Squash & Merge into '${targetBaseBranch}')`
        : ''
      throw new CliError(`Failed to create local Git commit: ${errDetail}${signingHint}`)
    }
  }

  if (options.stagedOnly) {
    if (preStagedFiles.size > 0 || (concludeActiveMergeIfClean && activeMergeBeforeCommit === 'merge')) {
      await executeStagedCommit('staged')
    } else if (!allowZeroChangesIfAheadOfBase) {
      throw new CliError(
        `No staged changes found for '--staged' on '${currentBranch}'. Stage files with 'git add <file>' first or omit '--staged'.`
      )
    }
  } else if (
    porcelainBeforeCommit.length > 0 ||
    (concludeActiveMergeIfClean && activeMergeBeforeCommit === 'merge')
  ) {
    await executeStagedCommit('all')
  } else if (options.allowEmpty) {
    await executeStagedCommit('empty')
  }

  if (!resolvedCommitTitle) {
    const fallbackPlan = await resolveAutoCommitTitleAndDescription({
      currentBranch,
      branchBaseType: branchSpec.baseType,
      branchBreaking: branchSpec.breaking,
      configuredEggyTitle,
      configuredEggyScope,
      explicitTitle: validatedExplicitTitle,
      explicitDescription: options.description,
      explicitScope: options.scope,
      noScope: options.noScope,
      explicitBreaking: options.breaking,
      ai: false,
      entries: [],
      allowedTypes: repoCfg.allowedTypes,
      enforceBranchPrefixOnExplicitTitle,
      preserveCanonicalTaskScope: true,
      env,
      warnings
    })
    resolvedCommitTitle = fallbackPlan.commitTitle
    resolvedCommitDescription = fallbackPlan.commitDescription
    canonicalTaskTitle = fallbackPlan.canonicalTaskTitle
    taskScope = fallbackPlan.taskScope
    effectiveScope = fallbackPlan.effectiveScope
  }

  // Step 5: Guarantee branch is 100% up-to-date with cascade-replayed `origin/<currentBranch>` & `<baseSyncRef>` (fail-closed on conflict)
  let remoteBranchSha = ''
  if (hasOriginRemote && refExistsLocally(`refs/remotes/origin/${currentBranch}`)) {
    try {
      remoteBranchSha = exec(
        'git',
        ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${currentBranch}`],
        { cwd: repoRoot, env: gitLocalEnv }
      ).trim()
    } catch {
      remoteBranchSha = ''
    }
  }

  const isCommitAncestorOfHead = (sha: string): boolean => {
    if (!sha) return false
    try {
      exec('git', ['merge-base', '--is-ancestor', sha, 'HEAD'], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
      return true
    } catch {
      return false
    }
  }

  const shaBeforePostCommitSync = exec('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    env: gitLocalEnv
  }).trim()
  let rebasedOntoReplayedBase = false

  if (!options.noSync && baseSyncSource === 'remote' && remoteBranchSha && !isCommitAncestorOfHead(remoteBranchSha)) {
    let baseIsAncestorOfRemoteBranch = false
    try {
      exec(
        'git',
        [
          'merge-base',
          '--is-ancestor',
          `refs/remotes/origin/${targetBaseBranch}`,
          `refs/remotes/origin/${currentBranch}`
        ],
        { cwd: repoRoot, env: gitLocalEnv }
      )
      baseIsAncestorOfRemoteBranch = true
    } catch {
      baseIsAncestorOfRemoteBranch = false
    }

    if (baseIsAncestorOfRemoteBranch) {
      let cherryEntries: Array<{ sign: '+' | '-'; sha: string }> = []
      let cherryQuerySucceeded = false
      try {
        const cherryOut = exec('git', ['cherry', `origin/${currentBranch}`, 'HEAD'], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        cherryEntries = cherryOut
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => ({
            sign: (l.startsWith('-') ? '-' : '+') as '+' | '-',
            sha: l.slice(1).trim().split(/\s+/)[0] || ''
          }))
          .filter((e) => Boolean(e.sha))
        cherryQuerySucceeded = true
      } catch {
        cherryQuerySucceeded = false
      }

      let remoteHasMinusEquivalents = false
      try {
        const reverseCherryOut = exec('git', ['cherry', 'HEAD', `origin/${currentBranch}`], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        remoteHasMinusEquivalents = reverseCherryOut
          .split(/\r?\n/)
          .some((l) => l.trim().startsWith('-'))
      } catch {
        remoteHasMinusEquivalents = false
      }

      if (cherryQuerySucceeded) {
        const plusEntries = cherryEntries.filter((e) => e.sign === '+')
        const minusEntries = cherryEntries.filter((e) => e.sign === '-')

        if (plusEntries.length === 0) {
          log(
            `'origin/${currentBranch}' was already cascade-replayed onto 'origin/${targetBaseBranch}' on GitHub with zero unpushed local commits; fast-resetting local '${currentBranch}' to preserve server-verified commits...`
          )
          let stashedUnstagedForReset = false
          if (options.stagedOnly) {
            const unstagedNow = exec('git', ['status', '--porcelain'], {
              cwd: repoRoot,
              env: gitLocalEnv
            }).trim()
            if (unstagedNow.length > 0) {
              exec(
                'git',
                ['stash', 'push', '--include-untracked', '-m', 'eggy-commit-cascade-reset'],
                {
                  cwd: repoRoot,
                  env: gitLocalEnv
                }
              )
              stashedUnstagedForReset = true
            }
          }
          exec('git', ['reset', '--hard', `origin/${currentBranch}`], {
            cwd: repoRoot,
            env: gitLocalEnv
          })
          baseSynced = true
          if (stashedUnstagedForReset) {
            try {
              exec('git', ['stash', 'pop'], { cwd: repoRoot, env: gitLocalEnv })
            } catch (popErr) {
              assertNoLocalConflictsOrInProgressGitOp({
                repoRoot,
                exec,
                env: gitLocalEnv,
                devBranch: targetBaseBranch,
                stageLabel: `restoring unstaged changes onto 'origin/${currentBranch}'`,
                commandName
              })
              throw new CliError(
                `Failed to restore unstaged changes after syncing 'origin/${currentBranch}': ${formatGitExecError(popErr)}`
              )
            }
          }
          remoteBranchSha = exec('git', ['rev-parse', 'HEAD'], {
            cwd: repoRoot,
            env: gitLocalEnv
          }).trim()
        } else if (minusEntries.length > 0 || remoteHasMinusEquivalents) {
          log(
            `'origin/${currentBranch}' was cascade-replayed onto 'origin/${targetBaseBranch}'; rebasing ${plusEntries.length} unique local commit(s) onto 'origin/${currentBranch}'...`
          )
          let lastMinusIdx = -1
          for (let i = cherryEntries.length - 1; i >= 0; i -= 1) {
            if (cherryEntries[i]?.sign === '-') {
              lastMinusIdx = i
              break
            }
          }
          const lastMinusSha = lastMinusIdx >= 0 ? cherryEntries[lastMinusIdx]!.sha : ''
          const rebaseArgs = lastMinusSha
            ? ['rebase', '--onto', `origin/${currentBranch}`, lastMinusSha]
            : ['rebase', `origin/${currentBranch}`]
          try {
            exec('git', rebaseArgs, {
              cwd: repoRoot,
              env: gitLocalEnv
            })
            baseSynced = true
          } catch (err) {
            assertNoLocalConflictsOrInProgressGitOp({
              repoRoot,
              exec,
              env: gitLocalEnv,
              devBranch: targetBaseBranch,
              stageLabel: `rebasing '${currentBranch}' onto cascade-replayed 'origin/${currentBranch}'`,
              commandName
            })
            try {
              exec('git', ['rebase', '--abort'], { cwd: repoRoot, env: gitLocalEnv })
            } catch {
              // Ignore if no rebase state active
            }
            throw new CliError(
              `Failed to rebase '${currentBranch}' onto cascade-replayed 'origin/${currentBranch}': ${formatGitExecError(err)}`
            )
          }
        }
      }
    }
  }

  const stillBehindBase = !options.noSync ? countCommitsBehindBase() : 0
  if (!options.noSync && baseSyncRef && stillBehindBase > 0) {
    let baseHasReplayedEquivalentAncestors = false
    try {
      const cherryLines = exec('git', ['cherry', baseSyncRef, 'HEAD'], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
      baseHasReplayedEquivalentAncestors = cherryLines
        .split(/\r?\n/)
        .some((line) => line.trim().startsWith('-'))
    } catch {
      baseHasReplayedEquivalentAncestors = false
    }

    if (baseHasReplayedEquivalentAncestors) {
      log(
        `'${baseSyncRef}' was linearly replayed after a release; rebasing unique commits on '${currentBranch}' onto '${baseSyncRef}'...`
      )
      try {
        exec('git', ['rebase', baseSyncRef], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        rebasedOntoReplayedBase = true
        baseSynced = true
      } catch (err) {
        assertNoLocalConflictsOrInProgressGitOp({
          repoRoot,
          exec,
          env: gitLocalEnv,
          devBranch: targetBaseBranch,
          stageLabel: `rebasing '${currentBranch}' onto '${baseSyncRef}'`,
          commandName
        })
        try {
          exec('git', ['rebase', '--abort'], { cwd: repoRoot, env: gitLocalEnv })
        } catch {
          // Ignore if no rebase state active
        }
        throw new CliError(
          `Failed to rebase '${currentBranch}' onto linearly replayed '${baseSyncRef}': ${formatGitExecError(err)}`
        )
      }
    } else if (countCommitsBehindBase() > 0) {
      log(
        `'${baseSyncRef}' is ahead by ${stillBehindBase} commit(s); merging '${baseSyncRef}' into '${currentBranch}'...`
      )
      try {
        exec('git', ['merge', '--no-edit', baseSyncRef], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        baseSynced = true
      } catch (err) {
        assertNoLocalConflictsOrInProgressGitOp({
          repoRoot,
          exec,
          env: gitLocalEnv,
          devBranch: targetBaseBranch,
          stageLabel: `merging '${baseSyncRef}' into '${currentBranch}'`,
          commandName
        })
        throw new CliError(
          `Failed to merge '${baseSyncRef}' into '${currentBranch}': ${formatGitExecError(err)}`
        )
      }
    }
  }

  assertNoLocalConflictsOrInProgressGitOp({
    repoRoot,
    exec,
    env: gitLocalEnv,
    devBranch: targetBaseBranch,
    stageLabel:
      commandName === 'eggy push'
        ? 'pre-push up-to-date verification'
        : 'post-sync verification',
    commandName
  })

  const finalSha = exec('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    env: gitLocalEnv
  }).trim()

  // If post-commit sync merged/rebased new upstream base commits into HEAD, re-run fast checks on the newly integrated delta!
  if (!options.skipVerify && finalSha !== shaBeforePostCommitSync) {
    let integratedPaths: string[] = []
    try {
      integratedPaths = exec('git', ['diff', '--name-only', shaBeforePostCommitSync, finalSha], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
    } catch {
      integratedPaths = []
    }
    runFastUncommittedFileChecks({
      repoRoot,
      candidateRelPaths: integratedPaths,
      runDeepChecks: Boolean(options.runUncommittedChecks),
      env: gitLocalEnv,
      log
    })
    if (hooksActivated) {
      runLocalGovernanceVerifiers({
        repoRoot,
        env: gitLocalEnv,
        commandName,
        log
      })
    }
  }

  const remainingBehindBase = countCommitsBehindBase()
  if (requireRemoteBaseSync && remainingBehindBase > 0) {
    throw new CliError(
      `Refusing to push '${currentBranch}': branch is still behind 'origin/${targetBaseBranch}' by ${remainingBehindBase} commit(s).`
    )
  }

  let aheadOfBase = 0
  if (baseSyncRef) {
    try {
      aheadOfBase =
        Number.parseInt(
          exec('git', ['rev-list', '--count', `${baseSyncRef}..HEAD`], {
            cwd: repoRoot,
            env: gitLocalEnv
          }).trim(),
          10
        ) || 0
    } catch {
      aheadOfBase = commitCreated ? 1 : 0
    }
  } else {
    aheadOfBase = commitCreated ? 1 : 0
  }

  if (!commitCreated && !baseSynced && !allowZeroChangesIfAheadOfBase) {
    throw new CliError(
      `No uncommitted local file changes found on '${currentBranch}' to commit.`
    )
  }

  const needsForceWithLease =
    rebasedOntoReplayedBase && Boolean(remoteBranchSha) && !isCommitAncestorOfHead(remoteBranchSha)

  return {
    status: commitCreated ? 'committed' : 'no-changes',
    repository: fullRepo,
    repoRoot,
    repoCfg,
    owner,
    repo,
    safeOriginUrl,
    credArgs,
    gitLocalEnv,
    gitNetEnv,
    featureBranch: currentBranch,
    baseBranch: targetBaseBranch,
    devBranch: targetBaseBranch,
    baseSyncSource,
    baseSynced,
    commitCreated,
    commitSha: finalSha,
    commitTitle: resolvedCommitTitle,
    commitDescription: resolvedCommitDescription,
    canonicalTaskTitle,
    taskScope,
    effectiveScope,
    scopeOmittedAsUnrelated,
    stagedFiles: stagedEntries,
    aheadOfBase,
    behindBase: remainingBehindBase,
    remoteBranchSha,
    rebasedOntoReplayedBase,
    needsForceWithLease,
    porcelainBeforeCommit,
    uncommittedChecksPassed: !options.skipVerify,
    warnings
  }
}
