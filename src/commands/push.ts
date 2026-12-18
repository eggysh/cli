import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { CliError, resolveGitHubToken } from '../auth.js'
import {
  CODERABBIT_BOT_LOGIN,
  CODERABBIT_GITHUB_APP_SLUG,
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
import {
  checkOnlineAndApiAvailability,
  createGitHubClient,
  listOpenRepositoryIssues,
  type AuthenticatedIdentity,
  type CreatedIssue
} from '../github.js'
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

const TRUSTED_TRIGGER_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])
const LOCAL_GOVERNANCE_VERIFIERS = [
  'scripts/verify-production-readiness.mjs',
  'scripts/verify-design-system.mjs',
  'scripts/verify-nextjs-best-practices.mjs',
  'scripts/verify-backend-architecture.mjs'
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

export interface PushReviewFinding {
  author: string
  path?: string
  line?: number | null
  body: string
}

export interface PushCheckFailure {
  name: string
  conclusion: string
  detailsUrl?: string
  summary?: string
}

export interface PushWorkflowOptions {
  cwd?: string
  repo?: string
  devBranch?: string
  baseBranch?: string
  hotfix?: boolean
  draftOnly?: boolean
  readyOnly?: boolean
  asyncMode?: boolean
  dryRun?: boolean
  stagedOnly?: boolean
  skipVerify?: boolean
  title?: string
  nextBranch?: string
  createIssue?: boolean
  waitTimeoutMs?: number
  pollIntervalMs?: number
  timeoutMs?: string | number
  yes?: boolean
  isInteractiveTty?: boolean
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  readGhCliToken?: (hostname: string) => string | null
  sleep?: (ms: number) => Promise<void>
  log?: (line: string) => void
}

export type PushOutcomeStatus =
  | 'merged'
  | 'dry-run'
  | 'draft-opened'
  | 'async-queued'
  | 'ready-for-review'
  | 'draft-checks-failed'
  | 'review-changes-requested'

export interface PushWorkflowResult {
  status: PushOutcomeStatus
  repository: string
  featureBranch: string
  devBranch: string
  commitCreated: boolean
  commitTitle: string
  firstCommitTitle: string
  headSha: string
  issue: CreatedIssue | null
  issueAutoCreated: boolean
  pullRequest: {
    number: number
    nodeId: string
    title: string
    htmlUrl: string
    draft: boolean
    merged: boolean
    mergedSha: string | null
  }
  failedChecks: PushCheckFailure[]
  reviewFindings: PushReviewFinding[]
  deletedLocalBranches: string[]
  preservedLocalBranches: Array<{ branch: string; reason: string }>
  checkedOutBranch?: string
  awaitingHumanReview?: boolean
  warnings: string[]
  actor: AuthenticatedIdentity
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms))
}

function gitCredentialArgs(remoteUrl: string): string[] {
  if (/^https?:\/\//i.test(remoteUrl)) {
    return ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential']
  }
  return []
}

function encodeRefPath(ref: string): string {
  return ref
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

function formatGitExecError(err: unknown): string {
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
 * Conventional Commit 1.0.0 subject with empty description.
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
 * `<allowedType>-breaking/...`) BEFORE committing, pushing, or creating a GitHub Issue, preventing
 * remote `validate` governance rejections and garbage Issues/PRs.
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
    const mappedType = COMMON_TYPE_ALIASES[baseType] && allowedSet.has(COMMON_TYPE_ALIASES[baseType]!)
      ? COMMON_TYPE_ALIASES[baseType]!
      : allowedSet.has('feat')
        ? 'feat'
        : (allowedTypes[0] ?? 'feat')
    const restSlug = clean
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

/**
 * Validate an explicit `--title "<type>[(<scope>)][!]: <summary>"` override on `eggy push`.
 */
export function validateExplicitPushTitle(
  rawTitle: string,
  expectedBaseType: string,
  allowedTypes: readonly string[] = DEFAULT_PUSH_ALLOWED_TYPES
): string {
  const clean = rawTitle.trim()
  if (!clean || clean.length > 72 || /[\x00-\x1f\x7f]/.test(clean)) {
    throw new CliError(
      'Invalid --title: commit/PR title must be 1–72 printable characters without control characters.'
    )
  }
  const m = clean.match(/^([a-z][a-z0-9-]{0,31})(?:\(([a-z0-9][a-z0-9._-]{0,31})\))?(!)?:\s+(\S.*)$/)
  if (!m) {
    throw new CliError(
      `Invalid --title '${clean}'. Expected Conventional Commit format '<type>[(<scope>)]: <summary>' (e.g. '${expectedBaseType}: implement checkout flow').`
    )
  }
  const [, commitType = '', , bang = '', summary = ''] = m
  if (!allowedTypes.includes(commitType)) {
    throw new CliError(
      `Invalid commit type '${commitType}' in --title. Allowed types: ${allowedTypes.join(', ')}.`
    )
  }
  if (commitType !== expectedBaseType) {
    throw new CliError(
      `--title type '${commitType}' must match current branch prefix '${expectedBaseType}/' (or rename branch to '${commitType}/...').`
    )
  }
  if (/[.,;:!?]$/.test(summary.trim())) {
    throw new CliError('Invalid --title: Conventional Commit summary must not end with trailing punctuation.')
  }
  return clean
}

/**
 * Verify that a GitHub user object belongs to the authentic CodeRabbit bot (`coderabbitai[bot]`),
 * blocking human accounts with usernames starting with `coderabbit...` from spoofing review approval.
 */
export function isVerifiedCodeRabbitBotUser(
  user: { login?: unknown; type?: unknown } | null | undefined
): boolean {
  const login = typeof user?.login === 'string' ? user.login.trim().toLowerCase() : ''
  if (!login) return false
  const rawType = typeof user?.type === 'string' ? user.type.trim().toLowerCase() : ''
  if (rawType && rawType !== 'bot') {
    return false
  }
  if (login === CODERABBIT_BOT_LOGIN || login === 'coderabbit[bot]') {
    return true
  }
  return rawType === 'bot' && login.startsWith('coderabbit')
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

export function buildStandardEggyPrDescription(options: {
  issue: { number: number; title: string } | null
  commits: ReadonlyArray<{ sha: string; subject: string; body?: string }>
  prTitle?: string
  extraBreakingNotes?: readonly string[]
}): string {
  const singleLine = (text: string): string =>
    String(text ?? '')
      .replace(/<!--/g, '< !--')
      .replace(/--!?>/g, '-- >')
      .replace(/[\r\n]+/g, ' ')
      .trim()

  const breakingNotes: string[] = []
  for (const rawNote of options.extraBreakingNotes ?? []) {
    const clean = singleLine(rawNote)
    if (clean && !breakingNotes.includes(clean)) breakingNotes.push(clean)
  }

  for (const titleCandidate of [options.issue?.title ?? '', options.prTitle ?? '']) {
    const bangIdx = titleCandidate.indexOf('!: ')
    if (bangIdx > 0) {
      const clean = singleLine(titleCandidate.slice(bangIdx + 3))
      if (clean && !breakingNotes.includes(clean)) breakingNotes.push(clean)
    }
  }

  for (const c of options.commits) {
    const subj = singleLine(c.subject)
    const bangMatch = subj.match(/^[a-z][a-z0-9-]*(?:\([^)]+\))?!:\s*(.+)$/)
    if (bangMatch?.[1]) {
      const clean = singleLine(bangMatch[1])
      if (clean && !breakingNotes.includes(clean)) breakingNotes.push(clean)
    }
    for (const line of String(c.body ?? '').split(/\r?\n/)) {
      const m = line.trim().match(/^BREAKING[ -]CHANGES?\s*:\s*(.+)$/)
      if (m?.[1]) {
        const clean = singleLine(m[1])
        if (clean && !breakingNotes.includes(clean)) breakingNotes.push(clean)
      }
    }
  }

  const sections: string[] = []
  if (breakingNotes.length > 0) {
    sections.push(breakingNotes.map((n) => `BREAKING CHANGE: ${n}`).join('\n'))
  }

  if (options.issue && typeof options.issue.number === 'number' && options.issue.title) {
    sections.push(`issues:\n- ${singleLine(options.issue.title)} (#${options.issue.number})`)
  } else {
    const displayTitle = singleLine(options.prTitle || 'task')
    sections.push(
      [
        '> **Note:** No matching GitHub Issue was found for this Pull Request.',
        `> Please link or create an Issue with the exact same title (\`${displayTitle}\`) so **PR Title = First Commit Title = Issue Title**.`
      ].join('\n')
    )
  }

  const commitLines = options.commits
    .filter((c) => typeof c.sha === 'string' && c.sha.trim().length >= 7)
    .map((c) => `- ${singleLine(c.subject) || 'commit'} (${c.sha.trim().slice(0, 7)})`)

  if (commitLines.length > 0) {
    sections.push(`commits:\n${commitLines.join('\n')}`)
  }

  return sections.join('\n\n')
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
}): string[] {
  const { repoRoot, exec, env } = options
  const conflicted = new Set<string>()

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
      if (xy.includes('U') || xy === 'AA' || xy === 'DD') {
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

function assertNoLocalConflictsOrInProgressGitOp(options: {
  repoRoot: string
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
  devBranch: string
  stageLabel: string
}): void {
  const conflicts = detectLocalConflicts(options)
  if (conflicts.length > 0) {
    throw new CliError(
      [
        `Unresolved Git merge conflicts detected (${options.stageLabel}): ${conflicts.join(', ')}.`,
        'Automatic conflict resolution in CLI is disabled for safety. Resolve manually or ask your AI coding agent (see AGENTS.md):',
        `  1. Resolve all '<<<<<<< / ======= / >>>>>>>' markers in [${conflicts.join(', ')}] while preserving both 'origin/${options.devBranch}' changes and your branch intent.`,
        "  2. Stage the resolved files and conclude any active merge/rebase (e.g. 'git add -A && git commit --no-edit').",
        "  3. Run 'eggy push' again."
      ].join('\n')
    )
  }

  const activeOp = detectInProgressGitOperation(options)
  if (activeOp) {
    throw new CliError(
      [
        `In-progress Git ${activeOp} operation detected (${options.stageLabel}).`,
        `Conclude it first (e.g. 'git add -A && git commit --no-edit' or 'git ${activeOp} --continue', or abort via 'git ${activeOp} --abort'), then run 'eggy push' again.`
      ].join('\n')
    )
  }
}

function assertSafeStagedFilesBeforeCommit(options: {
  repoRoot: string
  exec: ExecRunner
  env?: NodeJS.ProcessEnv
  preStagedFiles?: ReadonlySet<string>
}): void {
  const { repoRoot, exec, env, preStagedFiles } = options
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
      violations.push(`${relPath} (unignored node_modules artifact — add 'node_modules/' to .gitignore)`)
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
        if (FORBIDDEN_SECRET_PATH_RE.test(linkTarget) && !ALLOWED_ENV_TEMPLATE_RE.test(linkTarget)) {
          violations.push(`${relPath} (symlink targeting sensitive credential/private-key path '${linkTarget}')`)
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
            violations.push(`${relPath} (symlink resolving to sensitive credential/private-key file)`)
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
      const diffRaw = exec('git', ['diff', '--cached', '--no-color', '-U0', '--diff-filter=ACMR'], {
        cwd: repoRoot,
        env
      })
      let currentDiffFile = 'staged changes'
      let flaggedSecretInFile = new Set<string>()
      let flaggedBidiInFile = new Set<string>()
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
        "Refusing to commit unsafe or oversized files (including secret/BiDi violations; unsafe staged entries have been unstaged):",
        ...violations.map((v) => `  - ${v}`),
        "Remove secrets or add unintended paths to '.gitignore', then run 'eggy push' again."
      ].join('\n')
    )
  }
}

interface CheckRunSummary {
  name: string
  status: string
  conclusion: string | null
  appSlug: string
  detailsUrl: string
  summary: string
}

function isCodeRabbitCheck(check: CheckRunSummary): boolean {
  const lowerName = check.name.toLowerCase()
  const lowerSlug = check.appSlug.toLowerCase()
  return (
    lowerSlug === CODERABBIT_GITHUB_APP_SLUG ||
    lowerSlug === 'coderabbit' ||
    lowerName.includes('coderabbit')
  )
}

function isFailingConclusion(conclusion: string | null): boolean {
  if (!conclusion) return false
  return ['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure'].includes(
    conclusion.toLowerCase()
  )
}

export async function runPushWorkflow(
  options: PushWorkflowOptions = {}
): Promise<PushWorkflowResult> {
  const env = options.env ?? process.env
  const baseCwd = resolve(options.cwd ?? process.cwd())
  const exec = options.exec ?? defaultExecRunner
  const sleep = options.sleep ?? defaultSleep
  const log = options.log ?? (() => {})
  const createIssue = options.createIssue ?? true
  const waitTimeoutMs = Math.max(2_000, options.waitTimeoutMs ?? 900_000)
  const pollIntervalMs = Math.max(25, options.pollIntervalMs ?? 5_000)
  const warnings: string[] = []

  if (
    [options.draftOnly, options.readyOnly, options.asyncMode, options.dryRun].filter(Boolean)
      .length > 1
  ) {
    throw new CliError('Specify at most one of --dry-run, --draft-only, --ready-only, or --async.')
  }

  checkRequiredCommands({ exec, env })

  let repoRoot: string
  try {
    repoRoot = resolve(
      exec('git', ['rev-parse', '--show-toplevel'], { cwd: baseCwd, env }).trim()
    )
  } catch {
    throw new CliError(
      `Current directory '${baseCwd}' is not inside a Git repository. Run 'eggy push' inside a cloned or 'eggy create'-initialized repository.`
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
      'Repository is in detached HEAD state. Check out a work branch (`<type>/<slug>`) before running `eggy push`.'
    )
  }

  const repoCfg = loadRepoEggyPushConfig(repoRoot, options.devBranch)
  const protectedBranches = new Set(
    [repoCfg.mainBranch, repoCfg.devBranch, repoCfg.hotfixBranch ?? '', 'release'].filter(Boolean)
  )
  if (protectedBranches.has(currentBranch)) {
    throw new CliError(
      `Refusing to run 'eggy push' directly on protected branch '${currentBranch}'. Switch to a feature/fix branch ('<type>/<slug>') first.`
    )
  }
  if (currentBranch.startsWith('release/')) {
    throw new CliError(
      `Refusing to run 'eggy push' directly on release branch '${currentBranch}'. Run 'eggy release' to ship '${currentBranch}' into '${repoCfg.mainBranch}', or run 'eggy task fix "<title>" --release' to create a 'fix/...' branch targeting '${currentBranch}'.`
    )
  }
  if (repoCfg.hotfixBranch && currentBranch.startsWith(`${repoCfg.hotfixBranch}/`)) {
    throw new CliError(
      `Refusing to run 'eggy push' directly on hotfix branch '${currentBranch}'. Run 'eggy production --hotfix' to ship '${currentBranch}' into '${repoCfg.mainBranch}', or run 'eggy task fix "<title>" --hotfix' to create a 'fix/...' branch targeting '${currentBranch}'.`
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
  let needsRemoteHotfixBaseResolution = false
  if (options.hotfix) {
    if (!repoCfg.hotfixBranch) {
      throw new CliError(
        "Hotfix branch is disabled ('hotfixBranch: null' in .github/eggy.json). Configure 'hotfixBranch' before running 'eggy push --hotfix'."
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
      needsRemoteHotfixBaseResolution = true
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
      `Refusing to target production branch '${repoCfg.mainBranch}' with 'eggy push'. Merge your work branch into '${repoCfg.devBranch}'${repoCfg.hotfixBranch ? ` (or '${repoCfg.hotfixBranch}/v*')` : ''} first, then run 'eggy release' / 'eggy production'.`
    )
  }

  const isHotfixOrReleaseStagingTarget =
    Boolean(
      repoCfg.hotfixBranch &&
        (targetBaseBranch === repoCfg.hotfixBranch ||
          targetBaseBranch.startsWith(`${repoCfg.hotfixBranch}/v`))
    ) || /^release\/v\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/.test(targetBaseBranch)

  if (isHotfixOrReleaseStagingTarget) {
    const isFixWorkBranch = currentBranch.startsWith('fix/') && currentBranch.length > 'fix/'.length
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

  let validatedExplicitTitle: string | null = null
  if (options.title !== undefined) {
    validatedExplicitTitle = validateExplicitPushTitle(
      options.title,
      branchSpec.baseType,
      repoCfg.allowedTypes
    )
  }

  let validatedNextBranch: string | null = null
  if (options.nextBranch !== undefined && options.nextBranch.trim()) {
    const candidateNext = validateBranchNameInput(options.nextBranch.trim(), 'next branch')
    if (protectedBranches.has(candidateNext) || candidateNext.startsWith('release/')) {
      throw new CliError(
        `--next branch '${candidateNext}' cannot be a protected or release branch.`
      )
    }
    validateWorkBranchForPush(candidateNext, repoCfg.allowedTypes)
    validatedNextBranch = candidateNext
  }

  let rawOriginUrl = ''
  try {
    rawOriginUrl = exec('git', ['remote', 'get-url', 'origin'], { cwd: repoRoot, env }).trim()
  } catch {
    throw new CliError("Git remote 'origin' is not configured in this repository.")
  }
  const safeOriginUrl = validateGitRemoteUrl(rawOriginUrl)

  const parsedRemoteRepo = options.repo
    ? (() => {
        const t = parseRepoTarget(options.repo)
        if (!t.owner) {
          throw new CliError(`--repo must be in '<owner>/<repo>' format (got '${options.repo}').`)
        }
        return { owner: t.owner, repo: t.name }
      })()
    : parseGitHubRepoFromRemoteUrl(safeOriginUrl)

  if (!parsedRemoteRepo) {
    throw new CliError(
      `Could not infer GitHub '<owner>/<repo>' from remote origin '${safeOriginUrl}'. Pass '--repo <owner>/<repo>'.`
    )
  }

  const { owner, repo } = parsedRemoteRepo
  const fullRepo = `${owner}/${repo}`

  const gitLocalEnv: NodeJS.ProcessEnv = {
    ...env,
    GIT_TERMINAL_PROMPT: '0'
  }
  delete gitLocalEnv.GH_TOKEN
  delete gitLocalEnv.GITHUB_TOKEN
  delete gitLocalEnv.EGGY_TOKEN
  delete gitLocalEnv.NPM_TOKEN

  if (options.dryRun) {
    assertNoLocalConflictsOrInProgressGitOp({
      repoRoot,
      exec,
      env: gitLocalEnv,
      devBranch: targetBaseBranch,
      stageLabel: 'dry-run preflight'
    })
    let dryEggyTitle = ''
    try {
      dryEggyTitle = exec('git', ['config', '--get', `branch.${currentBranch}.eggyTitle`], {
        cwd: repoRoot,
        env: gitLocalEnv
      }).trim()
    } catch {
      dryEggyTitle = ''
    }
    const dryCommitTitle =
      validatedExplicitTitle || dryEggyTitle || deriveCommitTitleFromBranch(currentBranch)
    let dryHeadSha = ''
    try {
      dryHeadSha = exec('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, env: gitLocalEnv }).trim()
    } catch {
      dryHeadSha = '0000000'
    }
    return {
      status: 'dry-run',
      repository: fullRepo,
      featureBranch: currentBranch,
      devBranch: targetBaseBranch,
      commitCreated: false,
      commitTitle: dryCommitTitle,
      firstCommitTitle: dryCommitTitle,
      headSha: dryHeadSha,
      issue: null,
      issueAutoCreated: false,
      pullRequest: {
        number: 0,
        nodeId: '',
        title: dryCommitTitle,
        htmlUrl: '',
        draft: true,
        merged: false,
        mergedSha: null
      },
      failedChecks: [],
      reviewFindings: [],
      deletedLocalBranches: [],
      preservedLocalBranches: [],
      checkedOutBranch: validatedNextBranch ?? targetBaseBranch,
      warnings,
      actor: {
        login: 'dry-run',
        id: 0,
        nodeId: '',
        name: 'Dry Run',
        email: '',
        accountType: repoCfg.accountType,
        scopes: []
      }
    }
  }

  await checkOnlineAndApiAvailability({
    apiUrl: env.GITHUB_API_URL,
    graphqlUrl: env.GITHUB_GRAPHQL_URL,
    statusUrl: env.GITHUB_STATUS_URL,
    timeoutMs: options.timeoutMs
  })

  const auth = resolveGitHubToken({ env, readGhCliToken: options.readGhCliToken })
  const client = createGitHubClient({
    token: auth.token,
    apiUrl: env.GITHUB_API_URL,
    graphqlUrl: env.GITHUB_GRAPHQL_URL,
    timeoutMs: options.timeoutMs
  })
  const identity = await client.verifyAuthAndIdentity!(auth.hostname)

  const gitNetEnv: NodeJS.ProcessEnv = {
    ...gitLocalEnv,
    GH_TOKEN: auth.token,
    GH_HOST: auth.hostname || 'github.com',
    GIT_TERMINAL_PROMPT: '0'
  }
  const credArgs = gitCredentialArgs(safeOriginUrl)
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`

  if (needsRemoteHotfixBaseResolution && repoCfg.hotfixBranch) {
    const matchingRefs = await client.request<Array<{ ref?: unknown }>>(
      `${repoPath}/git/matching-refs/heads/${repoCfg.hotfixBranch.split('/').map(encodeURIComponent).join('/')}/v`
    )
    if (matchingRefs.ok && Array.isArray(matchingRefs.data)) {
      const matchedShort = matchingRefs.data
        .map((r) => (typeof r?.ref === 'string' && r.ref.startsWith('refs/heads/') ? r.ref.slice('refs/heads/'.length) : ''))
        .filter((s) => s.startsWith(`${repoCfg.hotfixBranch}/v`))
        .sort()
      if (matchedShort.length > 0) {
        targetBaseBranch = matchedShort[matchedShort.length - 1]!
      }
    }
  }

  // Safely reinforce local dev/hotfix branch merge locks & only auto-enable `.githooks` on trusted repositories
  const hooksSetup = reinforceLocalBranchLocksAndTrustedHooks({
    repoRoot,
    repoOwner: owner,
    actorLogin: identity.login,
    devBranch: repoCfg.devBranch,
    hotfixBranch:
      repoCfg.hotfixBranch && targetBaseBranch.startsWith(`${repoCfg.hotfixBranch}/`)
        ? targetBaseBranch
        : repoCfg.hotfixBranch,
    exec,
    env: gitLocalEnv
  })
  if (hooksSetup.untrustedHooksWarning) {
    warnings.push(hooksSetup.untrustedHooksWarning)
  }

  async function fetchPaginatedArray<T>(
    basePathWithPerPage: string,
    maxPages = 10
  ): Promise<{ ok: boolean; status: number; errorMessage: string; items: T[] }> {
    const items: T[] = []
    for (let page = 1; page <= maxPages; page += 1) {
      const pagePath =
        page === 1 ? basePathWithPerPage : `${basePathWithPerPage}&page=${page}`
      const res = await client.request<T[]>(pagePath)
      if (!res.ok || !Array.isArray(res.data)) {
        if (page === 1) {
          return { ok: false, status: res.status, errorMessage: res.errorMessage, items: [] }
        }
        break
      }
      items.push(...res.data)
      if (res.data.length < 100) break
    }
    return { ok: true, status: 200, errorMessage: '', items }
  }

  async function assertRemoteTargetBranchUnlocked(
    knownOwnPrNumber?: number,
    phase: 'draft' | 'ready-or-merge' = 'ready-or-merge'
  ): Promise<void> {
    const openBasePrsRes = await fetchPaginatedArray<{
      number?: unknown
      title?: unknown
      html_url?: unknown
      draft?: unknown
      head?: { ref?: unknown; repo?: { full_name?: unknown } | null } | null
    }>(
      `${repoPath}/pulls?state=open&base=${encodeURIComponent(targetBaseBranch)}&per_page=100`
    )

    if (!openBasePrsRes.ok) {
      throw new CliError(
        `Failed to verify active Pull Request lock on '${targetBaseBranch}' (${openBasePrsRes.errorMessage}).`
      )
    }

    const parsedPrs = openBasePrsRes.items
      .filter((item): item is NonNullable<typeof item> & { number: number } => typeof item?.number === 'number')
      .map((item) => ({
        number: item.number,
        title: typeof item.title === 'string' ? item.title.trim() : '',
        htmlUrl: typeof item.html_url === 'string' ? item.html_url : '',
        draft: Boolean(item.draft),
        headRef: typeof item.head?.ref === 'string' ? item.head.ref : '',
        headRepoFullName:
          typeof item.head?.repo?.full_name === 'string' ? item.head.repo.full_name : ''
      }))
      .sort((a, b) => a.number - b.number)

    const ownPr = parsedPrs.find(
      (item) =>
        (knownOwnPrNumber !== undefined && item.number === knownOwnPrNumber) ||
        (item.headRef === currentBranch &&
          (!item.headRepoFullName ||
            item.headRepoFullName.toLowerCase() === fullRepo.toLowerCase()))
    )

    const prioritySyncPr = parsedPrs.find(
      (item) =>
        (!ownPr || item.number !== ownPr.number) &&
        (item.headRef === repoCfg.mainBranch || item.headRef.startsWith('chore/sync-'))
    )
    if (!prioritySyncPr) {
      if (repoCfg.devQueueLock === 'off') {
        return
      }
      if (repoCfg.devQueueLock === 'ready-only' && phase === 'draft') {
        return
      }
    }

    const candidatePool =
      repoCfg.devQueueLock === 'ready-only'
        ? parsedPrs.filter((item) => !item.draft || (ownPr && item.number === ownPr.number))
        : parsedPrs

    const blockingPr =
      prioritySyncPr ??
      (ownPr
        ? candidatePool.find((item) => item.number !== ownPr.number && item.number < ownPr.number)
        : candidatePool[0])

    if (blockingPr) {
      const titlePart = blockingPr.title ? ` ('${blockingPr.title}'` : ' ('
      const headPart = blockingPr.headRef ? ` from '${blockingPr.headRef}')` : ')'
      const urlPart = blockingPr.htmlUrl ? ` — ${blockingPr.htmlUrl}` : ''
      throw new CliError(
        `Remote branch '${targetBaseBranch}' is locked while Pull Request #${blockingPr.number}${blockingPr.title || blockingPr.headRef ? `${titlePart}${headPart}` : ''}${urlPart} is still being processed.\nWait until Pull Request #${blockingPr.number} finishes merging (or is closed) before opening or squash-merging another Pull Request into '${targetBaseBranch}'.`
      )
    }
  }

  // Remote Lock Gate 1 (Preflight): Reject immediately if another active PR locks `<targetBaseBranch>`
  await assertRemoteTargetBranchUnlocked(
    undefined,
    options.draftOnly || options.asyncMode ? 'draft' : 'ready-or-merge'
  )

  // Step 1: Fail-closed preflight check for unresolved conflicts or unfinished merge/rebase
  log('Checking local workspace for unresolved merge conflicts...')
  assertNoLocalConflictsOrInProgressGitOp({
    repoRoot,
    exec,
    env: gitLocalEnv,
    devBranch: targetBaseBranch,
    stageLabel: 'pre-sync workspace check'
  })

  // Step 2: Fetch remote refs & verify `origin/<targetBaseBranch>` exists
  log(`Fetching latest refs from 'origin' and checking 'origin/${targetBaseBranch}'...`)
  try {
    exec('git', [...credArgs, 'fetch', '--prune', 'origin'], {
      cwd: repoRoot,
      env: gitNetEnv
    })
  } catch (err) {
    throw new CliError(`Failed to fetch from 'origin': ${formatGitExecError(err)}`)
  }

  try {
    exec(
      'git',
      ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${targetBaseBranch}`],
      { cwd: repoRoot, env: gitLocalEnv }
    )
  } catch {
    throw new CliError(
      `Base branch 'origin/${targetBaseBranch}' does not exist on remote 'origin'. Ensure '${targetBaseBranch}' is pushed before running 'eggy push'.`
    )
  }

  const countCommitsBehindBase = (): number => {
    const countRaw = exec(
      'git',
      ['rev-list', '--count', `HEAD..origin/${targetBaseBranch}`],
      { cwd: repoRoot, env: gitLocalEnv }
    ).trim()
    return Number.parseInt(countRaw, 10) || 0
  }

  // Step 3a: Fast-forward onto `origin/<targetBaseBranch>` before committing when possible (preserves linear history)
  const initialBehindBase = countCommitsBehindBase()
  if (initialBehindBase > 0) {
    try {
      exec('git', ['merge', '--ff-only', `origin/${targetBaseBranch}`], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
      log(`Fast-forwarded '${currentBranch}' onto latest 'origin/${targetBaseBranch}'.`)
    } catch {
      // Non-fast-forward or overlapping uncommitted files; will commit local edits first and run a 3-way merge next.
    }
  }

  // Run fast local governance/architecture verifiers (<1s) on trusted repositories before committing/pushing
  if (!options.skipVerify && hooksSetup.hooksActivated) {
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
          env: gitLocalEnv,
          timeout: 60_000,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe']
        })
      } catch (err) {
        throw new CliError(
          `Local pre-push governance check '${relScript}' failed: ${formatGitExecError(err)}\nFix the reported violation locally (or pass '--skip-verify') and run 'eggy push' again.`
        )
      }
    }
  }

  // Step 4: Stage, guard against secrets/large binaries, & commit local changes using explicit `--title`, configured Eggy task title, or branch-derived title
  if (validatedExplicitTitle) {
    try {
      exec('git', ['config', `branch.${currentBranch}.eggyTitle`, validatedExplicitTitle], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
    } catch {
      // Non-fatal if local config is read-only
    }
  }
  let configuredEggyTitle = ''
  try {
    configuredEggyTitle = exec(
      'git',
      ['config', '--get', `branch.${currentBranch}.eggyTitle`],
      { cwd: repoRoot, env: gitLocalEnv }
    ).trim()
  } catch {
    configuredEggyTitle = ''
  }
  const branchCommitTitle =
    validatedExplicitTitle || configuredEggyTitle || deriveCommitTitleFromBranch(currentBranch)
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

  let commitCreated = false
  if (options.stagedOnly) {
    if (preStagedFiles.size > 0) {
      log(`Committing ${preStagedFiles.size} pre-staged file(s) (--staged) as '${branchCommitTitle}'...`)
      assertSafeStagedFilesBeforeCommit({
        repoRoot,
        exec,
        env: gitLocalEnv,
        preStagedFiles
      })
      try {
        exec('git', ['commit', '-m', branchCommitTitle], { cwd: repoRoot, env: gitLocalEnv })
        commitCreated = true
      } catch (err) {
        const errDetail = formatGitExecError(err)
        const signingHint = /gpg failed|signing failed|agent refused/i.test(errDetail)
          ? ` (Tip: unlock your SSH/GPG signing agent, or disable 'commit.gpgsign' locally — work commits on '${currentBranch}' are automatically signed by GitHub upon Squash & Merge into '${targetBaseBranch}')`
          : ''
        throw new CliError(`Failed to create local Git commit: ${errDetail}${signingHint}`)
      }
    }
  } else if (porcelainBeforeCommit.length > 0) {
    log(`Staging and committing local changes as '${branchCommitTitle}'...`)
    exec('git', ['add', '-A'], { cwd: repoRoot, env: gitLocalEnv })
    assertSafeStagedFilesBeforeCommit({
      repoRoot,
      exec,
      env: gitLocalEnv,
      preStagedFiles
    })
    try {
      exec('git', ['commit', '-m', branchCommitTitle], { cwd: repoRoot, env: gitLocalEnv })
      commitCreated = true
    } catch (err) {
      const errDetail = formatGitExecError(err)
      const signingHint = /gpg failed|signing failed|agent refused/i.test(errDetail)
        ? ` (Tip: unlock your SSH/GPG signing agent, or disable 'commit.gpgsign' locally — work commits on '${currentBranch}' are automatically signed by GitHub upon Squash & Merge into '${targetBaseBranch}')`
        : ''
      throw new CliError(`Failed to create local Git commit: ${errDetail}${signingHint}`)
    }
  }

  // Step 3b: Guarantee branch is 100% up-to-date with cascade-replayed `origin/<currentBranch>` & `origin/<targetBaseBranch>` BEFORE `git push` (fail-closed on conflict)
  let remoteBranchSha = ''
  try {
    remoteBranchSha = exec(
      'git',
      ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${currentBranch}`],
      { cwd: repoRoot, env: gitLocalEnv }
    ).trim()
  } catch {
    remoteBranchSha = ''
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

  let rebasedOntoReplayedBase = false
  if (remoteBranchSha && !isCommitAncestorOfHead(remoteBranchSha)) {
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
              exec('git', ['stash', 'push', '--include-untracked', '-m', 'eggy-push-cascade-reset'], {
                cwd: repoRoot,
                env: gitLocalEnv
              })
              stashedUnstagedForReset = true
            }
          }
          exec('git', ['reset', '--hard', `origin/${currentBranch}`], {
            cwd: repoRoot,
            env: gitLocalEnv
          })
          if (stashedUnstagedForReset) {
            try {
              exec('git', ['stash', 'pop'], { cwd: repoRoot, env: gitLocalEnv })
            } catch (popErr) {
              assertNoLocalConflictsOrInProgressGitOp({
                repoRoot,
                exec,
                env: gitLocalEnv,
                devBranch: targetBaseBranch,
                stageLabel: `restoring unstaged changes onto 'origin/${currentBranch}'`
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
          } catch (err) {
            assertNoLocalConflictsOrInProgressGitOp({
              repoRoot,
              exec,
              env: gitLocalEnv,
              devBranch: targetBaseBranch,
              stageLabel: `rebasing '${currentBranch}' onto cascade-replayed 'origin/${currentBranch}'`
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

  const stillBehindBase = countCommitsBehindBase()
  if (stillBehindBase > 0) {
    let baseHasReplayedEquivalentAncestors = false
    try {
      const cherryLines = exec('git', ['cherry', `origin/${targetBaseBranch}`, 'HEAD'], {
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
        `'origin/${targetBaseBranch}' was linearly replayed after a release; rebasing unique commits on '${currentBranch}' onto 'origin/${targetBaseBranch}'...`
      )
      try {
        exec('git', ['rebase', `origin/${targetBaseBranch}`], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        rebasedOntoReplayedBase = true
      } catch (err) {
        assertNoLocalConflictsOrInProgressGitOp({
          repoRoot,
          exec,
          env: gitLocalEnv,
          devBranch: targetBaseBranch,
          stageLabel: `rebasing '${currentBranch}' onto 'origin/${targetBaseBranch}'`
        })
        try {
          exec('git', ['rebase', '--abort'], { cwd: repoRoot, env: gitLocalEnv })
        } catch {
          // Ignore if no rebase state active
        }
        throw new CliError(
          `Failed to rebase '${currentBranch}' onto linearly replayed 'origin/${targetBaseBranch}': ${formatGitExecError(err)}`
        )
      }
    } else if (countCommitsBehindBase() > 0) {
      log(
        `'origin/${targetBaseBranch}' is ahead by ${stillBehindBase} commit(s); merging 'origin/${targetBaseBranch}' into '${currentBranch}'...`
      )
      try {
        exec('git', ['merge', '--no-edit', `origin/${targetBaseBranch}`], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
      } catch (err) {
        assertNoLocalConflictsOrInProgressGitOp({
          repoRoot,
          exec,
          env: gitLocalEnv,
          devBranch: targetBaseBranch,
          stageLabel: `merging 'origin/${targetBaseBranch}' into '${currentBranch}'`
        })
        throw new CliError(
          `Failed to merge 'origin/${targetBaseBranch}' into '${currentBranch}': ${formatGitExecError(err)}`
        )
      }
    }
  }

  // Mandatory Pre-Push Invariant: zero conflicts + zero commits behind `origin/<targetBaseBranch>` + >= 1 commit ahead
  assertNoLocalConflictsOrInProgressGitOp({
    repoRoot,
    exec,
    env: gitLocalEnv,
    devBranch: targetBaseBranch,
    stageLabel: 'pre-push up-to-date verification'
  })

  const remainingBehindBase = countCommitsBehindBase()
  if (remainingBehindBase > 0) {
    throw new CliError(
      `Refusing to push '${currentBranch}': branch is still behind 'origin/${targetBaseBranch}' by ${remainingBehindBase} commit(s).`
    )
  }

  // Canonical Issue / PR / Squash Commit title is ALWAYS anchored to `branchCommitTitle`
  // (`eggyTitle` or `deriveCommitTitleFromBranch(currentBranch)`), so intermediate manual local
  // checkpoints (e.g. `git commit -m "wip"`) NEVER corrupt `Issue Title = PR Title = Squash Commit Title`!
  const firstCommitTitle = branchCommitTitle

  let headSha = exec('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, env: gitLocalEnv }).trim()

  const aheadOfBase =
    Number.parseInt(
      exec('git', ['rev-list', '--count', `origin/${targetBaseBranch}..HEAD`], {
        cwd: repoRoot,
        env: gitLocalEnv
      }).trim(),
      10
    ) || 0
  if (aheadOfBase === 0) {
    if (options.stagedOnly && porcelainBeforeCommit.length > 0) {
      throw new CliError(
        `No staged changes found for '--staged' on '${currentBranch}'. Stage files with 'git add <file>' first or omit '--staged'.`
      )
    }
    throw new CliError(
      `No new commits or local file changes found on '${currentBranch}' compared to 'origin/${targetBaseBranch}'.`
    )
  }

  // Step 5: Push local branch to `origin/<currentBranch>` (only use `--force-with-lease` when local branch was rebased onto a replayed base and `origin/<currentBranch>` is not an ancestor of `HEAD`)
  const needsForceWithLease =
    rebasedOntoReplayedBase && Boolean(remoteBranchSha) && !isCommitAncestorOfHead(remoteBranchSha)
  log(`Pushing '${currentBranch}' (${headSha.slice(0, 7)}) to 'origin'...`)
  try {
    const pushArgs = needsForceWithLease
      ? [...credArgs, 'push', '--force-with-lease', '--set-upstream', 'origin', currentBranch]
      : [...credArgs, 'push', '--set-upstream', 'origin', currentBranch]
    exec('git', pushArgs, {
      cwd: repoRoot,
      env: gitNetEnv
    })
  } catch (err) {
    throw new CliError(
      `Failed to push '${currentBranch}' to remote 'origin': ${formatGitExecError(err)}`
    )
  }

  // Step 6: Re-verify remote `<targetBaseBranch>` lock, find/auto-create matching Issue, then open Draft PR & assign committer
  await assertRemoteTargetBranchUnlocked(
    undefined,
    options.draftOnly || options.asyncMode ? 'draft' : 'ready-or-merge'
  )
  const issuesRes = await listOpenRepositoryIssues(client, repoPath)

  let configuredEggyIssueNumber = 0
  try {
    const rawIssueNum = exec(
      'git',
      ['config', '--get', `branch.${currentBranch}.eggyIssue`],
      { cwd: repoRoot, env: gitLocalEnv }
    ).trim()
    const parsedNum = Number.parseInt(rawIssueNum, 10)
    if (Number.isSafeInteger(parsedNum) && parsedNum >= 1) {
      configuredEggyIssueNumber = parsedNum
    }
  } catch {
    configuredEggyIssueNumber = 0
  }

  let matchedIssue: CreatedIssue | null = null
  let issueAutoCreated = false

  if (issuesRes.ok) {
    const configuredOpenMatch =
      configuredEggyIssueNumber >= 1
        ? issuesRes.items.find(
            (it) => typeof it.number === 'number' && it.number === configuredEggyIssueNumber
          )
        : undefined
    if (configuredEggyIssueNumber >= 1 && !configuredOpenMatch) {
      warnings.push(
        `Previously linked Issue #${configuredEggyIssueNumber} on '${currentBranch}' is no longer open; re-binding branch to an open matching Issue.`
      )
    }
    const exact =
      (validatedExplicitTitle ? undefined : configuredOpenMatch) ??
      issuesRes.items.find(
        (it) =>
          typeof it.number === 'number' &&
          typeof it.title === 'string' &&
          it.title.trim() === firstCommitTitle
      ) ??
      issuesRes.items.find(
        (it) =>
          typeof it.number === 'number' &&
          typeof it.title === 'string' &&
          it.title.trim().toLowerCase() === firstCommitTitle.toLowerCase()
      ) ??
      configuredOpenMatch

    if (exact && typeof exact.number === 'number') {
      matchedIssue = {
        number: exact.number,
        nodeId: typeof exact.node_id === 'string' ? exact.node_id : '',
        title: typeof exact.title === 'string' ? exact.title.trim() : firstCommitTitle,
        htmlUrl: typeof exact.html_url === 'string' ? exact.html_url : ''
      }
    }
  }

  if (!matchedIssue && createIssue) {
    log(`Creating matching GitHub Issue '${firstCommitTitle}'...`)
    matchedIssue = await client.createIssue!(
      owner,
      repo,
      firstCommitTitle,
      [
        '## Summary',
        '',
        `Track implementation and delivery for branch \`${currentBranch}\` (\`${firstCommitTitle}\`).`
      ].join('\n')
    )
    issueAutoCreated = true
  } else if (!matchedIssue && !createIssue) {
    warnings.push(
      `No open GitHub Issue matched '${firstCommitTitle}' (--no-create-issue); Eggy '1 Issue = 1 PR' governance requires linking an open Issue before merging.`
    )
  }

  if (matchedIssue && matchedIssue.number !== configuredEggyIssueNumber) {
    try {
      exec('git', ['config', `branch.${currentBranch}.eggyIssue`, String(matchedIssue.number)], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
    } catch {
      // Non-fatal if local git config cannot be written
    }
  }

  const prTitle = matchedIssue ? matchedIssue.title : firstCommitTitle
  const branchCommitsForPr: Array<{ sha: string; subject: string; body: string }> = []
  try {
    const rawLog = exec(
      'git',
      [
        'log',
        '--reverse',
        '--no-merges',
        '--cherry-pick',
        '--right-only',
        '--format=%H%x1f%s%x1f%b%x1e',
        `origin/${targetBaseBranch}...HEAD`
      ],
      { cwd: repoRoot, env: gitLocalEnv }
    )
    for (const record of rawLog.split('\x1e')) {
      const trimmedRec = record.trim()
      if (!trimmedRec) continue
      const [cSha = '', cSubj = '', cBody = ''] = trimmedRec.split('\x1f')
      if (cSha.trim().length >= 7) {
        branchCommitsForPr.push({
          sha: cSha.trim(),
          subject: cSubj.trim() || prTitle,
          body: cBody.trim()
        })
      }
    }
  } catch {
    // Fallback to HEAD commit below if log range fails
  }
  if (branchCommitsForPr.length === 0 && headSha.length >= 7) {
    branchCommitsForPr.push({ sha: headSha, subject: prTitle, body: '' })
  }

  let prBody = buildStandardEggyPrDescription({
    issue: matchedIssue,
    commits: branchCommitsForPr,
    prTitle
  })

  const existingPrsRes = await client.request<
    Array<{
      number?: unknown
      node_id?: unknown
      title?: unknown
      body?: unknown
      html_url?: unknown
      draft?: unknown
    }>
  >(
    `${repoPath}/pulls?state=open&head=${encodeURIComponent(`${owner}:${currentBranch}`)}&base=${encodeURIComponent(targetBaseBranch)}`
  )

  let prNumber = 0
  let prNodeId = ''
  let prHtmlUrl = ''
  let prIsDraft = true

  const existingPr =
    existingPrsRes.ok && Array.isArray(existingPrsRes.data) ? existingPrsRes.data[0] : undefined

  if (existingPr && typeof existingPr.number === 'number') {
    prNumber = existingPr.number
    prNodeId = typeof existingPr.node_id === 'string' ? existingPr.node_id : ''
    prHtmlUrl = typeof existingPr.html_url === 'string' ? existingPr.html_url : ''
    prIsDraft = Boolean(existingPr.draft)
    log(`Updating existing Pull Request #${prNumber} (${prIsDraft ? 'Draft' : 'Open'})...`)
    await client.request(`${repoPath}/pulls/${prNumber}`, {
      method: 'PATCH',
      body: { title: prTitle, body: prBody }
    })
  } else {
    log(`Creating Draft Pull Request '${prTitle}' -> '${targetBaseBranch}'...`)
    const createPrRes = await client.request<{
      number?: unknown
      node_id?: unknown
      html_url?: unknown
      draft?: unknown
    }>(`${repoPath}/pulls`, {
      method: 'POST',
      body: {
        title: prTitle,
        head: currentBranch,
        base: targetBaseBranch,
        body: prBody,
        draft: true
      }
    })
    if (!createPrRes.ok || typeof createPrRes.data?.number !== 'number') {
      throw new CliError(
        `Failed to create Draft Pull Request into '${targetBaseBranch}' (${createPrRes.errorMessage}).`
      )
    }
    prNumber = createPrRes.data.number
    prNodeId = typeof createPrRes.data.node_id === 'string' ? createPrRes.data.node_id : ''
    prHtmlUrl = typeof createPrRes.data.html_url === 'string' ? createPrRes.data.html_url : ''
    prIsDraft = Boolean(createPrRes.data.draft ?? true)
  }

  // Assign Pull Request to the user who committed
  await client.request(`${repoPath}/issues/${prNumber}/assignees`, {
    method: 'POST',
    body: { assignees: [identity.login] }
  })

  if (options.draftOnly || options.asyncMode) {
    if (options.asyncMode) {
      const hasBackgroundAutoMerger =
        repoCfg.gitopsMode === 'app' || repoCfg.merger.provider === 'mergify'
      if (!hasBackgroundAutoMerger) {
        warnings.push(
          `Repository '${fullRepo}' uses 'gitopsMode: "actions"' without a background auto-merger; Draft PR #${prNumber} will remain open until you run 'eggy push' without '--async' or install the Eggy GitHub App.`
        )
      } else {
        log(
          `Handed off Pull Request #${prNumber} to Eggy Cloud Auto-Merge Engine (--async). CI, CodeRabbit review, and Squash & Merge into '${targetBaseBranch}' will complete automatically in the background.`
        )
      }
    }
    return {
      status: options.asyncMode ? 'async-queued' : 'draft-opened',
      repository: fullRepo,
      featureBranch: currentBranch,
      devBranch: targetBaseBranch,
      commitCreated,
      commitTitle: branchCommitTitle,
      firstCommitTitle,
      headSha,
      issue: matchedIssue,
      issueAutoCreated,
      pullRequest: {
        number: prNumber,
        nodeId: prNodeId,
        title: prTitle,
        htmlUrl: prHtmlUrl,
        draft: prIsDraft,
        merged: false,
        mergedSha: null
      },
      failedChecks: [],
      reviewFindings: [],
      deletedLocalBranches: [],
      preservedLocalBranches: [],
      warnings,
      actor: identity
    }
  }

  const actionsWebOrigin = (() => {
    try {
      if (prHtmlUrl) return new URL(prHtmlUrl).origin
    } catch {
      // Fall back to authenticated host
    }
    return `https://${auth.hostname || 'github.com'}`
  })()

  async function fetchAllCheckRunsForSha(sha: string): Promise<
    Array<{
      name?: unknown
      status?: unknown
      conclusion?: unknown
      html_url?: unknown
      details_url?: unknown
      app?: { slug?: unknown } | null
      output?: { title?: unknown; summary?: unknown } | null
    }>
  > {
    const allRuns: Array<{
      name?: unknown
      status?: unknown
      conclusion?: unknown
      html_url?: unknown
      details_url?: unknown
      app?: { slug?: unknown } | null
      output?: { title?: unknown; summary?: unknown } | null
    }> = []
    for (let page = 1; page <= 10; page += 1) {
      const baseCheckPath = `${repoPath}/commits/${encodeURIComponent(sha)}/check-runs?per_page=100`
      const pagePath = page === 1 ? baseCheckPath : `${baseCheckPath}&page=${page}`
      const res = await client.request<{
        total_count?: unknown
        check_runs?: Array<{
          name?: unknown
          status?: unknown
          conclusion?: unknown
          html_url?: unknown
          details_url?: unknown
          app?: { slug?: unknown } | null
          output?: { title?: unknown; summary?: unknown } | null
        }>
      }>(pagePath)
      const pageRuns = Array.isArray(res.data?.check_runs) ? res.data.check_runs : []
      allRuns.push(...pageRuns)
      if (pageRuns.length < 100) break
    }
    return allRuns
  }

  // Helper to inspect Check Runs + legacy Commit Statuses on `headSha`
  async function inspectCommitChecks(includeCodeRabbit: boolean): Promise<{
    pending: string[]
    failures: PushCheckFailure[]
    totalSeen: number
    seenLowerNames: Set<string>
    codeRabbitCheckDone: boolean
    codeRabbitCheckSeen: boolean
  }> {
    const [allCheckRuns, statusRes] = await Promise.all([
      fetchAllCheckRunsForSha(headSha),
      client.request<{
        state?: unknown
        statuses?: Array<{
          context?: unknown
          state?: unknown
          target_url?: unknown
          description?: unknown
        }>
      }>(`${repoPath}/commits/${encodeURIComponent(headSha)}/status`)
    ])

    const latestByName = new Map<string, CheckRunSummary>()
    for (const raw of allCheckRuns) {
      const name = typeof raw.name === 'string' ? raw.name.trim() : ''
      if (!name) continue
      latestByName.set(name, {
        name,
        status: typeof raw.status === 'string' ? raw.status : 'queued',
        conclusion: typeof raw.conclusion === 'string' ? raw.conclusion : null,
        appSlug: typeof raw.app?.slug === 'string' ? raw.app.slug : '',
        detailsUrl:
          (typeof raw.details_url === 'string' && raw.details_url) ||
          (typeof raw.html_url === 'string' && raw.html_url) ||
          '',
        summary:
          (typeof raw.output?.title === 'string' && raw.output.title) ||
          (typeof raw.output?.summary === 'string' && raw.output.summary.slice(0, 240)) ||
          ''
      })
    }

    const seenLowerNames = new Set<string>()
    const pending: string[] = []
    const failures: PushCheckFailure[] = []
    let codeRabbitCheckSeen = false
    let codeRabbitCheckDone = true

    for (const check of latestByName.values()) {
      seenLowerNames.add(check.name.toLowerCase())
      const isCr = isCodeRabbitCheck(check)
      if (isCr) {
        codeRabbitCheckSeen = true
        if (check.status !== 'completed') {
          codeRabbitCheckDone = false
        }
        if (!includeCodeRabbit) {
          continue
        }
      }

      if (check.status !== 'completed') {
        pending.push(check.name)
      } else if (isFailingConclusion(check.conclusion)) {
        failures.push({
          name: check.name,
          conclusion: check.conclusion ?? 'failure',
          detailsUrl: check.detailsUrl || undefined,
          summary: check.summary || undefined
        })
      }
    }

    const latestStatusByCtx = new Map<
      string,
      { state: string; url: string; description: string }
    >()
    for (const st of statusRes.data?.statuses ?? []) {
      const ctx = typeof st.context === 'string' ? st.context.trim() : ''
      if (!ctx || latestStatusByCtx.has(ctx)) continue
      latestStatusByCtx.set(ctx, {
        state: typeof st.state === 'string' ? st.state : 'pending',
        url: typeof st.target_url === 'string' ? st.target_url : '',
        description: typeof st.description === 'string' ? st.description : ''
      })
    }

    for (const [ctx, st] of latestStatusByCtx.entries()) {
      seenLowerNames.add(ctx.toLowerCase())
      const isCrStatus = ctx.toLowerCase().includes('coderabbit')
      if (isCrStatus) {
        codeRabbitCheckSeen = true
        if (st.state === 'pending') codeRabbitCheckDone = false
        if (!includeCodeRabbit) continue
      }
      if (st.state === 'pending') {
        pending.push(ctx)
      } else if (st.state === 'failure' || st.state === 'error') {
        failures.push({
          name: ctx,
          conclusion: st.state,
          detailsUrl: st.url || undefined,
          summary: st.description || undefined
        })
      }
    }

    return {
      pending,
      failures,
      totalSeen: latestByName.size + latestStatusByCtx.size,
      seenLowerNames,
      codeRabbitCheckDone,
      codeRabbitCheckSeen
    }
  }

  async function waitForCiChecksGate(stageLabel: string): Promise<PushCheckFailure[] | null> {
    log(
      `Waiting for CI${repoCfg.tester.provider === 'codecov' ? ' & Codecov' : ''} checks on ${stageLabel} PR #${prNumber} — watch live at ${actionsWebOrigin}/${fullRepo}/actions ...`
    )
    const waitStart = Date.now()
    let emptyCheckPolls = 0
    let missingRequiredPolls = 0
    const maxEmptyCheckPolls = pollIntervalMs >= 1_000 ? 8 : 2
    const maxMissingRequiredPolls = pollIntervalMs >= 1_000 ? 12 : 2

    while (true) {
      const snap = await inspectCommitChecks(false)
      if (snap.failures.length > 0) {
        return snap.failures
      }

      const missingRequired = repoCfg.expectedRequiredChecks.filter(
        (reqName) => !snap.seenLowerNames.has(reqName.toLowerCase())
      )

      if (snap.pending.length === 0) {
        if (missingRequired.length > 0 && missingRequiredPolls < maxMissingRequiredPolls) {
          missingRequiredPolls += 1
        } else if (snap.totalSeen > 0 || emptyCheckPolls >= maxEmptyCheckPolls) {
          if (missingRequired.length > 0 && snap.totalSeen > 0) {
            warnings.push(
              `Expected required check(s) [${missingRequired.join(', ')}] did not register on '${fullRepo}' within cold-start grace window; continuing.`
            )
          }
          return null
        } else {
          emptyCheckPolls += 1
        }
      }

      if (Date.now() - waitStart >= waitTimeoutMs) {
        const waitingFor =
          snap.pending.length > 0
            ? snap.pending.join(', ')
            : missingRequired.length > 0
              ? missingRequired.join(', ')
              : 'checks'
        throw new CliError(
          `Timed out waiting for CI/Codecov checks on PR #${prNumber} (still pending: ${waitingFor}). Re-run 'eggy push' once checks finish.`
        )
      }
      await sleep(pollIntervalMs)
    }
  }

  // Step 7 & 8: Wait for CI & Codecov tests while PR is still Draft
  const draftCheckFailures = await waitForCiChecksGate('Draft')
  if (draftCheckFailures) {
    return {
      status: 'draft-checks-failed',
      repository: fullRepo,
      featureBranch: currentBranch,
      devBranch: targetBaseBranch,
      commitCreated,
      commitTitle: branchCommitTitle,
      firstCommitTitle,
      headSha,
      issue: matchedIssue,
      issueAutoCreated,
      pullRequest: {
        number: prNumber,
        nodeId: prNodeId,
        title: prTitle,
        htmlUrl: prHtmlUrl,
        draft: prIsDraft,
        merged: false,
        mergedSha: null
      },
      failedChecks: draftCheckFailures,
      reviewFindings: [],
      deletedLocalBranches: [],
      preservedLocalBranches: [],
      warnings,
      actor: identity
    }
  }

  // Step 9: Mark Draft PR as "Ready for Review"
  if (prIsDraft) {
    log(`CI & Codecov checks passed! Marking Pull Request #${prNumber} as 'Ready for Review'...`)
    if (prNodeId && client.graphql) {
      const readyRes = await client.graphql<{
        markPullRequestReadyForReview?: { pullRequest?: { isDraft?: boolean } }
      }>(
        `mutation($input: MarkPullRequestReadyForReviewInput!) {
          markPullRequestReadyForReview(input: $input) {
            pullRequest { isDraft }
          }
        }`,
        { input: { pullRequestId: prNodeId } }
      )
      if (!readyRes.ok) {
        throw new CliError(
          `Failed to mark Pull Request #${prNumber} Ready for Review (${readyRes.errorMessage}).`
        )
      }
    } else {
      await client.request(`${repoPath}/pulls/${prNumber}`, {
        method: 'PATCH',
        body: { draft: false }
      })
    }
    prIsDraft = false
  }

  function isTrustedTriggerCommentAuthor(comment: {
    user?: { login?: unknown; type?: unknown } | null
    author_association?: unknown
  }): boolean {
    const login = typeof comment.user?.login === 'string' ? comment.user.login.trim().toLowerCase() : ''
    if (!login) return false
    if (login === identity.login.toLowerCase()) return true
    if (typeof comment.user?.type === 'string' && comment.user.type.toLowerCase() === 'bot') {
      return true
    }
    if (
      typeof comment.author_association === 'string' &&
      TRUSTED_TRIGGER_ASSOCIATIONS.has(comment.author_association.toUpperCase())
    ) {
      return true
    }
    return false
  }

  // Step 10 & 11: Trigger & wait for CodeRabbit review (when enabled) after Ready for Review
  let hasPeerHumanApproval = false

  async function inspectPullRequestReviewsAndThreads(): Promise<{
    codeRabbitResponded: boolean
    changesRequested: boolean
    hasHumanApproval: boolean
    findings: PushReviewFinding[]
  }> {
    const [reviewsRes, commentsRes, threadsGql] = await Promise.all([
      fetchPaginatedArray<{
        state?: unknown
        body?: unknown
        commit_id?: unknown
        author_association?: unknown
        user?: { login?: unknown; type?: unknown } | null
      }>(`${repoPath}/pulls/${prNumber}/reviews?per_page=100`),
      fetchPaginatedArray<{
        body?: unknown
        author_association?: unknown
        user?: { login?: unknown; type?: unknown } | null
      }>(`${repoPath}/issues/${prNumber}/comments?per_page=100`),
      client.graphql
        ? client.graphql<{
            repository?: {
              pullRequest?: {
                reviewThreads?: {
                  nodes?: Array<{
                    isResolved?: boolean
                    isOutdated?: boolean
                    comments?: {
                      nodes?: Array<{
                        body?: string
                        path?: string
                        line?: number | null
                        author?: { login?: string } | null
                      }>
                    }
                  }>
                }
              }
            }
          }>(
            `query($owner: String!, $name: String!, $pr: Int!) {
              repository(owner: $owner, name: $name) {
                pullRequest(number: $pr) {
                  reviewThreads(first: 100) {
                    nodes {
                      isResolved
                      isOutdated
                      comments(first: 10) {
                        nodes {
                          body
                          path
                          line
                          author { login }
                        }
                      }
                    }
                  }
                }
              }
            }`,
            { owner, name: repo, pr: prNumber }
          )
        : Promise.resolve({ status: 200, ok: true, data: null, errorMessage: '' })
    ])

    const latestReviewStateByAuthor = new Map<
      string,
      { state: string; body: string; isBot: boolean; authorAssociation: string }
    >()
    let codeRabbitReviewedHead = false

    for (const rev of reviewsRes.items) {
      const login = typeof rev.user?.login === 'string' ? rev.user.login.trim() : ''
      const state = typeof rev.state === 'string' ? rev.state.toUpperCase() : ''
      const body = typeof rev.body === 'string' ? rev.body.trim() : ''
      const commitId = typeof rev.commit_id === 'string' ? rev.commit_id.trim() : ''
      const authorAssociation =
        typeof rev.author_association === 'string' ? rev.author_association.trim().toUpperCase() : ''
      const isCrBot = isVerifiedCodeRabbitBotUser(rev.user)
      const isAnyBot =
        isCrBot ||
        login.toLowerCase().endsWith('[bot]') ||
        (typeof rev.user?.type === 'string' && rev.user.type.toLowerCase() === 'bot')
      if (!login || !state || state === 'PENDING') continue
      if (state !== 'COMMENTED' || !latestReviewStateByAuthor.has(login)) {
        latestReviewStateByAuthor.set(login, {
          state,
          body,
          isBot: isAnyBot,
          authorAssociation
        })
      }
      if (isCrBot && (!commitId || commitId === headSha)) {
        codeRabbitReviewedHead = true
      }
    }

    const triggerMarker = `<!-- eggy-push-review:${headSha} -->`
    const allComments = commentsRes.items
    let triggerIdx = -1
    for (let i = allComments.length - 1; i >= 0; i -= 1) {
      const commentItem = allComments[i]
      const rawBody = commentItem?.body
      const body = typeof rawBody === 'string' ? rawBody : ''
      if (commentItem && body.includes(triggerMarker) && isTrustedTriggerCommentAuthor(commentItem)) {
        triggerIdx = i
        break
      }
    }

    const codeRabbitCommented = allComments.some((c, idx) => {
      if (triggerIdx >= 0 && idx <= triggerIdx) return false
      return isVerifiedCodeRabbitBotUser(c.user)
    })

    const findings: PushReviewFinding[] = []
    let changesRequested = false
    let humanApproved = false

    for (const [author, rev] of latestReviewStateByAuthor.entries()) {
      if (rev.state === 'CHANGES_REQUESTED') {
        changesRequested = true
        if (rev.body) {
          findings.push({ author, body: rev.body.slice(0, 500) })
        }
      } else if (
        rev.state === 'APPROVED' &&
        !rev.isBot &&
        author.toLowerCase() !== identity.login.toLowerCase() &&
        (!rev.authorAssociation || TRUSTED_TRIGGER_ASSOCIATIONS.has(rev.authorAssociation))
      ) {
        humanApproved = true
      }
    }

    const threadNodes = threadsGql.data?.repository?.pullRequest?.reviewThreads?.nodes ?? []
    for (const thread of threadNodes) {
      if (thread.isResolved || thread.isOutdated) continue
      const firstComment = thread.comments?.nodes?.[0]
      if (!firstComment) continue
      findings.push({
        author: firstComment.author?.login || 'reviewer',
        path: firstComment.path,
        line: firstComment.line ?? null,
        body: (firstComment.body || '').trim().slice(0, 500)
      })
    }

    return {
      codeRabbitResponded: codeRabbitReviewedHead || codeRabbitCommented,
      changesRequested,
      hasHumanApproval: humanApproved,
      findings
    }
  }

  async function runCodeRabbitReviewGate(): Promise<
    | { outcome: 'passed' }
    | { outcome: 'checks-failed'; failures: PushCheckFailure[]; findings: PushReviewFinding[] }
    | { outcome: 'changes-requested'; findings: PushReviewFinding[] }
  > {
    if (repoCfg.reviewer.provider !== 'coderabbit') {
      const snap = await inspectPullRequestReviewsAndThreads()
      hasPeerHumanApproval = snap.hasHumanApproval
      if (snap.changesRequested || snap.findings.length > 0) {
        return { outcome: 'changes-requested', findings: snap.findings }
      }
      return { outcome: 'passed' }
    }

    const pushReviewMarker = `<!-- eggy-push-review:${headSha} -->`
    const existingCommentsRes = await fetchPaginatedArray<{
      body?: unknown
      author_association?: unknown
      user?: { login?: unknown; type?: unknown } | null
    }>(`${repoPath}/issues/${prNumber}/comments?per_page=100`)
    const alreadyRequestedForSha =
      existingCommentsRes.ok &&
      existingCommentsRes.items.some(
        (c) =>
          typeof c?.body === 'string' &&
          c.body.includes(pushReviewMarker) &&
          isTrustedTriggerCommentAuthor(c)
      )
    if (!alreadyRequestedForSha) {
      log(`Requesting CodeRabbit review on Pull Request #${prNumber}...`)
      await client.request(`${repoPath}/issues/${prNumber}/comments`, {
        method: 'POST',
        body: {
          body: `@coderabbitai review\n${pushReviewMarker}`
        }
      })
    }

    const reviewWaitStart = Date.now()
    const maxReviewGracePolls = pollIntervalMs >= 1_000 ? 6 : 3
    let reviewPolls = 0
    while (true) {
      const [checkSnap, reviewSnap] = await Promise.all([
        inspectCommitChecks(true),
        inspectPullRequestReviewsAndThreads()
      ])
      hasPeerHumanApproval = reviewSnap.hasHumanApproval

      if (checkSnap.failures.length > 0) {
        return {
          outcome: 'checks-failed',
          failures: checkSnap.failures,
          findings: reviewSnap.findings
        }
      }

      const crFinished =
        reviewSnap.codeRabbitResponded &&
        (!checkSnap.codeRabbitCheckSeen || checkSnap.codeRabbitCheckDone) &&
        checkSnap.pending.length === 0

      if (crFinished) {
        if (reviewSnap.changesRequested || reviewSnap.findings.length > 0) {
          return { outcome: 'changes-requested', findings: reviewSnap.findings }
        }
        return { outcome: 'passed' }
      }

      reviewPolls += 1
      if (
        !checkSnap.codeRabbitCheckSeen &&
        !reviewSnap.codeRabbitResponded &&
        checkSnap.pending.length === 0 &&
        reviewPolls >= maxReviewGracePolls
      ) {
        warnings.push(
          `CodeRabbit ('${CODERABBIT_GITHUB_APP_SLUG}') did not report a review check on '${fullRepo}' (ensure https://github.com/apps/${CODERABBIT_GITHUB_APP_SLUG} is installed). Proceeding with merge.`
        )
        return { outcome: 'passed' }
      }

      if (Date.now() - reviewWaitStart >= waitTimeoutMs) {
        throw new CliError(
          `Timed out waiting for CodeRabbit review on Pull Request #${prNumber}. Check ${prHtmlUrl} and re-run 'eggy push'.`
        )
      }
      await sleep(pollIntervalMs)
    }
  }

  const initialReviewGate = await runCodeRabbitReviewGate()
  if (initialReviewGate.outcome === 'checks-failed') {
    return {
      status: 'draft-checks-failed',
      repository: fullRepo,
      featureBranch: currentBranch,
      devBranch: targetBaseBranch,
      commitCreated,
      commitTitle: branchCommitTitle,
      firstCommitTitle,
      headSha,
      issue: matchedIssue,
      issueAutoCreated,
      pullRequest: {
        number: prNumber,
        nodeId: prNodeId,
        title: prTitle,
        htmlUrl: prHtmlUrl,
        draft: false,
        merged: false,
        mergedSha: null
      },
      failedChecks: initialReviewGate.failures,
      reviewFindings: initialReviewGate.findings,
      deletedLocalBranches: [],
      preservedLocalBranches: [],
      warnings,
      actor: identity
    }
  }
  if (initialReviewGate.outcome === 'changes-requested') {
    return {
      status: 'review-changes-requested',
      repository: fullRepo,
      featureBranch: currentBranch,
      devBranch: targetBaseBranch,
      commitCreated,
      commitTitle: branchCommitTitle,
      firstCommitTitle,
      headSha,
      issue: matchedIssue,
      issueAutoCreated,
      pullRequest: {
        number: prNumber,
        nodeId: prNodeId,
        title: prTitle,
        htmlUrl: prHtmlUrl,
        draft: false,
        merged: false,
        mergedSha: null
      },
      failedChecks: [],
      reviewFindings: initialReviewGate.findings,
      deletedLocalBranches: [],
      preservedLocalBranches: [],
      warnings,
      actor: identity
    }
  }

  // Step 12: If `--ready-only`, stop cleanly once Ready for Review + Codecov/CI + CodeRabbit checks are green (ideal for Organization human peer review)
  if (options.readyOnly) {
    return {
      status: 'ready-for-review',
      repository: fullRepo,
      featureBranch: currentBranch,
      devBranch: targetBaseBranch,
      commitCreated,
      commitTitle: branchCommitTitle,
      firstCommitTitle,
      headSha,
      issue: matchedIssue,
      issueAutoCreated,
      pullRequest: {
        number: prNumber,
        nodeId: prNodeId,
        title: prTitle,
        htmlUrl: prHtmlUrl,
        draft: false,
        merged: false,
        mergedSha: null
      },
      failedChecks: [],
      reviewFindings: [],
      deletedLocalBranches: [],
      preservedLocalBranches: [],
      warnings,
      actor: identity
    }
  }

  // Re-verify remote `<targetBaseBranch>` lock, then Auto-Squash Merge PR into `<targetBaseBranch>` (with 1x auto-sync retry on non-conflicting base drift & graceful Org peer-review handoff!)
  let mergedSha: string | null = null
  for (let mergeAttempt = 0; mergeAttempt < 2; mergeAttempt += 1) {
    await assertRemoteTargetBranchUnlocked(prNumber, 'ready-or-merge')
    log(
      `All checks and reviews passed! Squash-merging Pull Request #${prNumber} into '${targetBaseBranch}'...`
    )
    const mergeRes = await client.request<{ merged?: unknown; sha?: unknown }>(
      `${repoPath}/pulls/${prNumber}/merge`,
      {
        method: 'PUT',
        body: {
          commit_title: prTitle.trim().endsWith(`(#${prNumber})`)
            ? prTitle.trim()
            : `${prTitle.trim()} (#${prNumber})`,
          commit_message: prBody,
          sha: headSha,
          merge_method: 'squash'
        }
      }
    )

    if (mergeRes.ok && mergeRes.data?.merged) {
      mergedSha = typeof mergeRes.data.sha === 'string' ? mergeRes.data.sha : null
      break
    }

    // Concurrent auto-merge recovery: if Eggy GitHub App webhook squash-merged PR #prNumber milliseconds ago
    const prStateRes = await client.request<{ merged?: unknown; merge_commit_sha?: unknown }>(
      `${repoPath}/pulls/${prNumber}`
    )
    if (prStateRes.ok && prStateRes.data?.merged === true) {
      mergedSha =
        typeof prStateRes.data.merge_commit_sha === 'string'
          ? prStateRes.data.merge_commit_sha
          : null
      break
    }

    // Organization peer-review handoff: when ruleset requires >= 1 human review approval and none exists yet, exit 0 cleanly as `ready-for-review`!
    const requiresPeerApproval =
      /approving review|review is required|at least \d+ approving|required review/i.test(
        mergeRes.errorMessage
      ) ||
      (repoCfg.accountType === 'organization' &&
        (mergeRes.status === 405 || mergeRes.status === 422) &&
        (!hasPeerHumanApproval || /review/i.test(mergeRes.errorMessage)))

    // Before concluding peer-approval handoff or failure on 405/409, check if `origin/<targetBaseBranch>` advanced cleanly while CI/CodeRabbit ran!
    if (mergeAttempt === 0 && (mergeRes.status === 405 || mergeRes.status === 409)) {
      let newlyBehind = 0
      try {
        exec('git', [...credArgs, 'fetch', '--prune', 'origin'], {
          cwd: repoRoot,
          env: gitNetEnv
        })
        newlyBehind = countCommitsBehindBase()
      } catch {
        newlyBehind = 0
      }

      if (newlyBehind > 0) {
        log(
          `'origin/${targetBaseBranch}' advanced by ${newlyBehind} commit(s) while checks ran; auto-syncing '${currentBranch}' and retrying merge (1/1)...`
        )
        try {
          exec('git', ['merge', '--no-edit', `origin/${targetBaseBranch}`], {
            cwd: repoRoot,
            env: gitLocalEnv
          })
        } catch (err) {
          assertNoLocalConflictsOrInProgressGitOp({
            repoRoot,
            exec,
            env: gitLocalEnv,
            devBranch: targetBaseBranch,
            stageLabel: `auto-syncing 'origin/${targetBaseBranch}' into '${currentBranch}'`
          })
          throw new CliError(
            `Failed to auto-sync 'origin/${targetBaseBranch}' into '${currentBranch}': ${formatGitExecError(err)}`
          )
        }
        assertNoLocalConflictsOrInProgressGitOp({
          repoRoot,
          exec,
          env: gitLocalEnv,
          devBranch: targetBaseBranch,
          stageLabel: 'post-drift auto-sync verification'
        })
        headSha = exec('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, env: gitLocalEnv }).trim()
        exec('git', [...credArgs, 'push', '--set-upstream', 'origin', currentBranch], {
          cwd: repoRoot,
          env: gitNetEnv
        })
        // Refresh `commits:` list in PR description so merged squash message & GitHub PR reflect the synced HEAD
        try {
          const refreshedCommits: Array<{ sha: string; subject: string; body: string }> = []
          const refreshedLog = exec(
            'git',
            [
              'log',
              '--reverse',
              '--no-merges',
              '--cherry-pick',
              '--right-only',
              '--format=%H%x1f%s%x1f%b%x1e',
              `origin/${targetBaseBranch}...HEAD`
            ],
            { cwd: repoRoot, env: gitLocalEnv }
          )
          for (const rec of refreshedLog.split('\x1e')) {
            const trimmedRec = rec.trim()
            if (!trimmedRec) continue
            const [cSha = '', cSubj = '', cBody = ''] = trimmedRec.split('\x1f')
            if (cSha.trim().length >= 7) {
              refreshedCommits.push({
                sha: cSha.trim(),
                subject: cSubj.trim() || prTitle,
                body: cBody.trim()
              })
            }
          }
          if (refreshedCommits.length > 0) {
            prBody = buildStandardEggyPrDescription({
              issue: matchedIssue,
              commits: refreshedCommits,
              prTitle
            })
            await client
              .request(`${repoPath}/pulls/${prNumber}`, {
                method: 'PATCH',
                body: { body: prBody }
              })
              .catch(() => undefined)
          }
        } catch {
          // Best-effort PR body refresh
        }
        const retryCiFailures = await waitForCiChecksGate('Re-synced')
        if (retryCiFailures) {
          return {
            status: 'draft-checks-failed',
            repository: fullRepo,
            featureBranch: currentBranch,
            devBranch: targetBaseBranch,
            commitCreated,
            commitTitle: branchCommitTitle,
            firstCommitTitle,
            headSha,
            issue: matchedIssue,
            issueAutoCreated,
            pullRequest: {
              number: prNumber,
              nodeId: prNodeId,
              title: prTitle,
              htmlUrl: prHtmlUrl,
              draft: false,
              merged: false,
              mergedSha: null
            },
            failedChecks: retryCiFailures,
            reviewFindings: [],
            deletedLocalBranches: [],
            preservedLocalBranches: [],
            warnings,
            actor: identity
          }
        }
        const retryReviewGate = await runCodeRabbitReviewGate()
        if (retryReviewGate.outcome === 'checks-failed') {
          return {
            status: 'draft-checks-failed',
            repository: fullRepo,
            featureBranch: currentBranch,
            devBranch: targetBaseBranch,
            commitCreated,
            commitTitle: branchCommitTitle,
            firstCommitTitle,
            headSha,
            issue: matchedIssue,
            issueAutoCreated,
            pullRequest: {
              number: prNumber,
              nodeId: prNodeId,
              title: prTitle,
              htmlUrl: prHtmlUrl,
              draft: false,
              merged: false,
              mergedSha: null
            },
            failedChecks: retryReviewGate.failures,
            reviewFindings: retryReviewGate.findings,
            deletedLocalBranches: [],
            preservedLocalBranches: [],
            warnings,
            actor: identity
          }
        }
        if (retryReviewGate.outcome === 'changes-requested') {
          return {
            status: 'review-changes-requested',
            repository: fullRepo,
            featureBranch: currentBranch,
            devBranch: targetBaseBranch,
            commitCreated,
            commitTitle: branchCommitTitle,
            firstCommitTitle,
            headSha,
            issue: matchedIssue,
            issueAutoCreated,
            pullRequest: {
              number: prNumber,
              nodeId: prNodeId,
              title: prTitle,
              htmlUrl: prHtmlUrl,
              draft: false,
              merged: false,
              mergedSha: null
            },
            failedChecks: [],
            reviewFindings: retryReviewGate.findings,
            deletedLocalBranches: [],
            preservedLocalBranches: [],
            warnings,
            actor: identity
          }
        }
        continue
      }
    }

    if (requiresPeerApproval) {
      log(
        `Pull Request #${prNumber} passed all CI & CodeRabbit gates and is Ready for Organization Peer Review (${prHtmlUrl}).`
      )
      return {
        status: 'ready-for-review',
        repository: fullRepo,
        featureBranch: currentBranch,
        devBranch: targetBaseBranch,
        commitCreated,
        commitTitle: branchCommitTitle,
        firstCommitTitle,
        headSha,
        issue: matchedIssue,
        issueAutoCreated,
        pullRequest: {
          number: prNumber,
          nodeId: prNodeId,
          title: prTitle,
          htmlUrl: prHtmlUrl,
          draft: false,
          merged: false,
          mergedSha: null
        },
        failedChecks: [],
        reviewFindings: [],
        deletedLocalBranches: [],
        preservedLocalBranches: [],
        awaitingHumanReview: true,
        warnings,
        actor: identity
      }
    }

    const sigHint = /signature|verified/i.test(mergeRes.errorMessage)
      ? ' Ensure your primary email is verified in GitHub Settings -> Emails so GitHub signs the squash commit as Verified.'
      : ''
    const driftHint =
      !sigHint && (mergeRes.status === 405 || mergeRes.status === 409)
        ? ` Base branch '${targetBaseBranch}' may have advanced or conflicted on GitHub — run 'eggy push' again to sync latest 'origin/${targetBaseBranch}' locally.`
        : ''
    throw new CliError(
      `Failed to squash-merge Pull Request #${prNumber} into '${targetBaseBranch}' (${mergeRes.errorMessage}).${sigHint}${driftHint}`
    )
  }

  if (matchedIssue && matchedIssue.number >= 1) {
    try {
      await client.request(`${repoPath}/issues/${matchedIssue.number}`, {
        method: 'PATCH',
        body: { state: 'closed', state_reason: 'completed' }
      })
    } catch {
      // Best-effort auto-close (Eggy GitHub App also closes linked Issue on pull_request.closed)
    }
  }

  log(`Deleting merged remote branch 'origin/${currentBranch}'...`)
  const delRemoteRes = await client.request(
    `${repoPath}/git/refs/heads/${encodeRefPath(currentBranch)}`,
    { method: 'DELETE' }
  )
  if (!delRemoteRes.ok && delRemoteRes.status !== 404 && delRemoteRes.status !== 422) {
    warnings.push(
      `Remote branch '${currentBranch}' could not be deleted via API (${delRemoteRes.errorMessage}).`
    )
  }
  // Ensure bare/local test remotes also reflect the remote branch deletion if API mock didn't mutate bare repo directly
  try {
    exec('git', [...credArgs, 'push', 'origin', '--delete', currentBranch], {
      cwd: repoRoot,
      env: gitNetEnv
    })
  } catch {
    // Expected 99% of the time on GitHub where REST DELETE above already removed the ref
  }

  // Step 13: Local workspace sync (`checkout dev`, `fetch --all --prune`, safe stale-branch cleanup, `pull origin dev`)
  const deletedLocalBranches: string[] = []
  const preservedLocalBranches: Array<{ branch: string; reason: string }> = []

  const dirtyAfterMerge =
    exec('git', ['status', '--porcelain'], { cwd: repoRoot, env: gitLocalEnv }).trim().length > 0
  if (dirtyAfterMerge) {
    warnings.push(
      `Local working tree gained uncommitted changes while waiting for PR #${prNumber}; skipped automatic checkout to '${targetBaseBranch}' to protect your files.`
    )
    return {
      status: 'merged',
      repository: fullRepo,
      featureBranch: currentBranch,
      devBranch: targetBaseBranch,
      commitCreated,
      commitTitle: branchCommitTitle,
      firstCommitTitle,
      headSha,
      issue: matchedIssue,
      issueAutoCreated,
      pullRequest: {
        number: prNumber,
        nodeId: prNodeId,
        title: prTitle,
        htmlUrl: prHtmlUrl,
        draft: false,
        merged: true,
        mergedSha
      },
      failedChecks: [],
      reviewFindings: [],
      deletedLocalBranches,
      preservedLocalBranches,
      checkedOutBranch: currentBranch,
      warnings,
      actor: identity
    }
  }

  log(
    `Fetching latest refs, switching local repository to '${targetBaseBranch}', pulling latest 'origin/${targetBaseBranch}', and pruning merged branches...`
  )
  exec('git', [...credArgs, 'fetch', '--all', '--prune'], { cwd: repoRoot, env: gitNetEnv })

  let hasLocalBaseBranch = false
  try {
    exec('git', ['show-ref', '--verify', '--quiet', `refs/heads/${targetBaseBranch}`], {
      cwd: repoRoot,
      env: gitLocalEnv
    })
    hasLocalBaseBranch = true
  } catch {
    hasLocalBaseBranch = false
  }

  if (hasLocalBaseBranch) {
    exec('git', ['checkout', targetBaseBranch], { cwd: repoRoot, env: gitLocalEnv })
  } else {
    exec('git', ['checkout', '-b', targetBaseBranch, '--track', `origin/${targetBaseBranch}`], {
      cwd: repoRoot,
      env: gitLocalEnv
    })
  }

  // Pull `origin/<targetBaseBranch>` (--ff-only) FIRST before deleting `<currentBranch>` so zero work can be lost if pull fails!
  exec('git', [...credArgs, 'pull', '--ff-only', 'origin', targetBaseBranch], {
    cwd: repoRoot,
    env: gitNetEnv
  })

  const localRefsRaw = exec(
    'git',
    ['for-each-ref', '--format=%(refname:short)|%(objectname)|%(upstream:short)|%(upstream:track)', 'refs/heads'],
    { cwd: repoRoot, env: gitLocalEnv }
  )
  const remoteRefsSet = new Set(
    exec('git', ['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin'], {
      cwd: repoRoot,
      env: gitLocalEnv
    })
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
  )

  for (const rawLine of localRefsRaw.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue
    const [branchName = '', branchSha = '', upstreamShort = '', upstreamTrack = ''] =
      trimmed.split('|')
    if (!branchName || protectedBranches.has(branchName)) continue

    const remoteExists = remoteRefsSet.has(`origin/${branchName}`)
    const hasOriginUpstream = upstreamShort.startsWith('origin/')
    const upstreamGone =
      hasOriginUpstream && (upstreamTrack.includes('gone') || !remoteExists)

    if (branchName === currentBranch) {
      if (branchSha === headSha) {
        try {
          exec('git', ['branch', '-D', branchName], { cwd: repoRoot, env: gitLocalEnv })
          deletedLocalBranches.push(branchName)
        } catch (err) {
          const reason = formatGitExecError(err)
          preservedLocalBranches.push({ branch: branchName, reason })
          warnings.push(`Could not delete local branch '${branchName}': ${reason}`)
        }
      } else {
        const reason = 'Local branch tip diverged from the squash-merged commit SHA.'
        preservedLocalBranches.push({ branch: branchName, reason })
        warnings.push(`Preserved local branch '${branchName}': ${reason}`)
      }
      continue
    }

    // Only prune other local branches that previously tracked an `origin/*` branch whose remote ref was deleted (`upstreamGone`).
    // Never touch brand-new unpushed local branches (`upstreamShort === ''`)!
    if (upstreamGone) {
      let ancestorOfRemoteBase = false
      try {
        exec('git', ['merge-base', '--is-ancestor', branchName, `origin/${targetBaseBranch}`], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        ancestorOfRemoteBase = true
      } catch {
        ancestorOfRemoteBase = false
      }

      if (ancestorOfRemoteBase) {
        try {
          exec('git', ['branch', '-D', branchName], { cwd: repoRoot, env: gitLocalEnv })
          deletedLocalBranches.push(branchName)
          continue
        } catch (err) {
          const reason = formatGitExecError(err)
          preservedLocalBranches.push({ branch: branchName, reason })
          warnings.push(`Could not delete local branch '${branchName}': ${reason}`)
          continue
        }
      }

      try {
        exec('git', ['branch', '-d', branchName], { cwd: repoRoot, env: gitLocalEnv })
        deletedLocalBranches.push(branchName)
      } catch {
        const reason =
          'Remote branch was deleted, but local branch has unmerged commits; preserved to prevent data loss.'
        preservedLocalBranches.push({ branch: branchName, reason })
        warnings.push(`Preserved local branch '${branchName}': ${reason}`)
      }
    }
  }

  let checkedOutBranch = targetBaseBranch
  if (validatedNextBranch) {
    try {
      exec('git', ['checkout', '-b', validatedNextBranch, targetBaseBranch], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
      exec('git', ['config', `branch.${validatedNextBranch}.eggyBase`, targetBaseBranch], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
      checkedOutBranch = validatedNextBranch
      log(`Checked out new work branch '${validatedNextBranch}' from '${targetBaseBranch}'.`)
    } catch (err) {
      warnings.push(
        `Could not check out --next branch '${validatedNextBranch}': ${formatGitExecError(err)}`
      )
    }
  }

  return {
    status: 'merged',
    repository: fullRepo,
    featureBranch: currentBranch,
    devBranch: targetBaseBranch,
    commitCreated,
    commitTitle: branchCommitTitle,
    firstCommitTitle,
    headSha,
    issue: matchedIssue,
    issueAutoCreated,
    pullRequest: {
      number: prNumber,
      nodeId: prNodeId,
      title: prTitle,
      htmlUrl: prHtmlUrl,
      draft: false,
      merged: true,
      mergedSha
    },
    failedChecks: [],
    reviewFindings: [],
    deletedLocalBranches,
    preservedLocalBranches,
    checkedOutBranch,
    warnings,
    actor: identity
  }
}
