/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Pure, browser- and server-safe GitOps validation, configurable branch topology matrix,
 * trusted GitHub Bot rules, SemVer 2.0, and Conventional Commits changelog generator.
 */

import {
  DEFAULT_BRANCH_AUTHOR_ASSOCIATIONS,
  DEFAULT_COMMIT_TYPES,
  DEFAULT_DEV_ALIASES,
  DEFAULT_DEV_ALLOWED_SOURCES,
  DEFAULT_MAIN_ALLOWED_PREFIXES,
  DEFAULT_MAIN_ALLOWED_SOURCES,
  DEFAULT_DEPENDABOT_POOL_ISSUE_LABELS,
  DEPENDABOT_POOL_MODES,
  DEPENDABOT_PROMOTE_DAYS,
  DEPENDABOT_PROMOTE_MODES,
  DEPENDABOT_PROMOTE_SCHEDULES,
  type DependabotPoolIssueLabel,
  type DependabotPoolMode,
  type DependabotPromoteDay,
  type DependabotPromoteMode,
  type DependabotPromoteSchedule,
  type DevQueueLockMode,
  type GitopsEngineMode,
  type TargetBranchKind,
} from './enums/index.js'
import { CliError } from './errors.js'

export {
  DEFAULT_BRANCH_AUTHOR_ASSOCIATIONS,
  DEFAULT_COMMIT_TYPES,
  DEFAULT_DEV_ALIASES,
  DEFAULT_DEV_ALLOWED_SOURCES,
  DEFAULT_MAIN_ALLOWED_PREFIXES,
  DEFAULT_MAIN_ALLOWED_SOURCES,
  DEFAULT_DEPENDABOT_POOL_ISSUE_LABELS,
  DEPENDABOT_POOL_MODES,
  DEPENDABOT_PROMOTE_DAYS,
  DEPENDABOT_PROMOTE_MODES,
  DEPENDABOT_PROMOTE_SCHEDULES,
  type DependabotPoolIssueLabel,
  type DependabotPoolMode,
  type DependabotPromoteDay,
  type DependabotPromoteMode,
  type DependabotPromoteSchedule,
  type DevQueueLockMode,
  type GitopsEngineMode,
  type TargetBranchKind,
}
export const EGGY_DOCS_DOMAINS = {
  production: 'docs.eggy.sh',
  staging: 'docs-stg.eggy.sh',
  hotfix: 'docs-hot.eggy.sh',
  development: 'docs-dev.eggy.sh',
} as const

export const EGGY_LOCAL_DOCS_ORIGIN = 'http://localhost:3002' as const

export type EggyDocsStage = 'PROD' | 'STG' | 'HOT' | 'DEV' | 'LOCAL'

function extractHostnameCandidate(raw: string): string {
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return ''
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      return new URL(trimmed).hostname.toLowerCase()
    } catch {
      return trimmed
    }
  }
  const slashIdx = trimmed.indexOf('/')
  const hostPort = slashIdx === -1 ? trimmed : trimmed.slice(0, slashIdx)
  if (hostPort.startsWith('[')) {
    const closeBracket = hostPort.indexOf(']')
    return closeBracket === -1 ? hostPort : hostPort.slice(0, closeBracket + 1)
  }
  const colonIdx = hostPort.indexOf(':')
  return colonIdx === -1 ? hostPort : hostPort.slice(0, colonIdx)
}

/**
 * Resolves an Eggy runtime stage token, Git branch ref, hostname, or URL to a canonical docs stage.
 */
export function resolveEggyDocsStage(stageOrHostOrUrl?: string): EggyDocsStage {
  const rawInput = String(stageOrHostOrUrl ?? '').trim().toLowerCase()
  if (!rawInput) return 'PROD'
  const raw = rawInput.startsWith('refs/heads/') ? rawInput.slice('refs/heads/'.length) : rawInput

  if (raw === 'local' || raw === 'localhost' || raw === '127.0.0.1' || raw === '[::1]') {
    return 'LOCAL'
  }
  if (raw === 'hot' || raw === 'hotfix' || raw.startsWith('hotfix/')) {
    return 'HOT'
  }
  if (raw === 'stg' || raw === 'staging' || raw.startsWith('release/')) {
    return 'STG'
  }
  if (raw === 'dev' || raw === 'development') {
    return 'DEV'
  }
  if (raw === 'prod' || raw === 'production' || raw === 'main') {
    return 'PROD'
  }

  const host = extractHostnameCandidate(raw)
  if (!host) return 'PROD'
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost')) {
    return 'LOCAL'
  }
  if (
    host === EGGY_DOCS_DOMAINS.hotfix ||
    host === 'hot.eggy.sh' ||
    host === 'api-hot.eggy.sh' ||
    host.startsWith('hot.') ||
    host.includes('-hot.')
  ) {
    return 'HOT'
  }
  if (
    host === EGGY_DOCS_DOMAINS.staging ||
    host === 'stg.eggy.sh' ||
    host === 'api-stg.eggy.sh' ||
    host.startsWith('stg.') ||
    host.includes('-stg.')
  ) {
    return 'STG'
  }
  if (
    host === EGGY_DOCS_DOMAINS.development ||
    host === 'dev.eggy.sh' ||
    host === 'api-dev.eggy.sh' ||
    host.startsWith('dev.') ||
    host.includes('-dev.')
  ) {
    return 'DEV'
  }
  return 'PROD'
}

function sanitizeDocsOrigin(rawOrigin: string, fallback = `https://${EGGY_DOCS_DOMAINS.development}`): string {
  const trimmed = rawOrigin.trim()
  if (!trimmed) return fallback
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return fallback
    if (parsed.username || parsed.password) return fallback
    return parsed.origin
  } catch {
    return fallback
  }
}

/**
 * Resolves the canonical Eggy documentation origin (`docs.eggy.sh`, `docs-stg.eggy.sh`,
 * `docs-hot.eggy.sh`, `docs-dev.eggy.sh`, or local override) for a stage, ref, hostname, or URL.
 */
export function resolveEggyDocsOrigin(
  stageOrHostOrUrl?: string,
  localDocsOrigin: string = EGGY_LOCAL_DOCS_ORIGIN
): string {
  const stage = resolveEggyDocsStage(stageOrHostOrUrl)
  if (stage === 'STG') return `https://${EGGY_DOCS_DOMAINS.staging}`
  if (stage === 'HOT') return `https://${EGGY_DOCS_DOMAINS.hotfix}`
  if (stage === 'DEV') return `https://${EGGY_DOCS_DOMAINS.development}`
  if (stage === 'LOCAL') return sanitizeDocsOrigin(localDocsOrigin, EGGY_LOCAL_DOCS_ORIGIN)
  return `https://${EGGY_DOCS_DOMAINS.production}`
}

/**
 * Joins a normalized documentation path and optional `#anchor` onto the stage-resolved Eggy Docs origin.
 */
export function buildEggyDocsUrl(
  pathAndHash = '/',
  stageOrHostOrUrl?: string,
  localDocsOrigin?: string
): string {
  const origin = resolveEggyDocsOrigin(stageOrHostOrUrl, localDocsOrigin)
  const raw = String(pathAndHash ?? '').trim()
  if (!raw || raw === '/') return origin
  if (raw.startsWith('#')) return `${origin}/${raw}`
  const normalized = raw.startsWith('/') ? raw : `/${raw}`
  return `${origin}${normalized}`
}

export const DEFAULT_DEPENDABOT_POOL_BRANCH = 'chore/dependabot' as const
export const DEFAULT_DEPENDABOT_POOL_ISSUE_TITLE = 'chore: dependabot' as const
export const DEFAULT_DEPENDABOT_POOL_PRIORITY = 'Low' as const
export const DEFAULT_DEPENDABOT_COOLDOWN_DAYS = 7 as const
export const DEFAULT_DEPENDABOT_PROMOTE_MODE: DependabotPromoteMode = 'rolling-pr'
export const DEFAULT_DEPENDABOT_PROMOTE_SCHEDULE: DependabotPromoteSchedule = 'weekly'
export const DEFAULT_DEPENDABOT_PROMOTE_AUTO_MERGE_SCHEDULE: DependabotPromoteSchedule = 'biweekly'
export const DEFAULT_DEPENDABOT_PROMOTE_DAY: DependabotPromoteDay = 'wednesday'
export const DEFAULT_DEPENDABOT_PROMOTE_POOL_SOAK_HOURS = 24 as const
export const DEFAULT_DEPENDABOT_PROMOTE_DORMANCY_DAYS = 90 as const
export const DEPENDABOT_PAUSE_AUTOPROMOTE_LABELS = [
  'do-not-merge',
  'pause-automerge',
] as const
export const DEPENDABOT_ROLLING_PR_MARKER = '<!-- eggy-dependabot-rolling-pr -->' as const

export interface DependabotPoolLabelSpec {
  name: DependabotPoolIssueLabel
  color: string
  description: string
}

export const DEFAULT_DEPENDABOT_POOL_LABEL_SPECS: readonly DependabotPoolLabelSpec[] = [
  {
    name: 'dependencies',
    color: '0366d6',
    description: 'Pull requests and tracking issues that update a dependency file',
  },
  {
    name: 'do-not-close',
    color: 'b60205',
    description: 'Managed automatically by Eggy lifecycle — do not close manually',
  },
] as const

function encodeUrlRefPath(ref: string): string {
  return ref
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

function stripTrailingSlashes(raw: string): string {
  let end = raw.length
  while (end > 0 && raw.charCodeAt(end - 1) === 47) end -= 1
  return raw.slice(0, end)
}

/**
 * Builds the canonical clickable Markdown body for the `chore: dependabot` pool tracking Issue.
 */
export function buildDependabotPoolIssueBody(options: {
  owner: string
  repo: string
  devBranch?: string
  poolBranch?: string
  issueTitle?: string
  githubBaseUrl?: string
}): string {
  const githubBase = stripTrailingSlashes(options.githubBaseUrl || 'https://github.com')
  const devBranch = options.devBranch?.trim() || 'dev'
  const poolBranch = options.poolBranch?.trim() || DEFAULT_DEPENDABOT_POOL_BRANCH
  const issueTitle = options.issueTitle?.trim() || DEFAULT_DEPENDABOT_POOL_ISSUE_TITLE
  const repoUrl = `${githubBase}/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repo)}`
  const poolTreeUrl = `${repoUrl}/tree/${encodeUrlRefPath(poolBranch)}`
  const devTreeUrl = `${repoUrl}/tree/${encodeUrlRefPath(devBranch)}`
  const compareUrl = `${repoUrl}/compare/${encodeUrlRefPath(devBranch)}...${encodeUrlRefPath(poolBranch)}`
  const dependabotBotUrl = `${githubBase}/dependabot`
  const depsPromoteDocsUrl = 'https://docs.eggy.sh/cli/deps#promote'
  const dependabotPromoteDocsUrl = 'https://docs.eggy.sh/cli/dependabot#promote'

  return [
    `Automated Dependabot pool tracking issue for bot-only branch [\`${poolBranch}\`](${poolTreeUrl}).`,
    '',
    `- Only verified GitHub dependency bots ([\`dependabot[bot]\`](${dependabotBotUrl})) may merge into [\`${poolBranch}\`](${poolTreeUrl}).`,
    `- Promote pooled updates into [\`${devBranch}\`](${devTreeUrl}) via [\`eggy deps promote\`](${depsPromoteDocsUrl}) (or [\`eggy dependabot promote\`](${dependabotPromoteDocsUrl})) or a manual PR titled [\`${issueTitle}\`](${compareUrl}) referencing this issue.`,
    '',
    '> [!IMPORTANT]',
    `> **Do not close this issue manually.** This issue is automatically closed and [\`${poolBranch}\`](${poolTreeUrl}) is automatically deleted once pooled updates are squash-merged into [\`${devBranch}\`](${devTreeUrl}) — then Eggy automatically creates a fresh \`${issueTitle}\` issue and linked [\`${poolBranch}\`](${poolTreeUrl}) branch from [\`${devBranch}\`](${devTreeUrl}) for the next cycle.`,
    '',
    `<!-- eggy-existing-branch: ${poolBranch} -->`,
  ].join('\n')
}
export const DEFAULT_DEV_ALLOWED_PREFIXES = DEFAULT_COMMIT_TYPES.flatMap((t) => [
  `${t}/`,
  `${t}-breaking/`
])
export const DEFAULT_HOTFIX_ALLOWED_PREFIXES = ['fix/']
export const DEFAULT_RELEASE_BRANCH_ALLOWED_PREFIXES = ['fix/']
export const DEFAULT_RELEASE_BRANCH_PATTERN = 'release/v*'
export const DEFAULT_HOTFIX_BRANCH_PATTERN = 'hotfix/v*'

export const DEFAULT_DEV_ALLOWED_BOTS = [
  'dependabot[bot]:dependabot/',
  'renovate[bot]:renovate/',
  'step-security-bot[bot]:stepsecurity/'
]

const TYPE_SECTIONS: ReadonlyArray<readonly [string, string]> = [
  ['feat', 'Features'],
  ['fix', 'Bug Fixes'],
  ['security', 'Security'],
  ['perf', 'Performance Improvements'],
  ['revert', 'Reverts'],
  ['refactor', 'Code Refactoring'],
  ['docs', 'Documentation'],
  ['build', 'Build System'],
  ['ci', 'Continuous Integration'],
  ['chore', 'Maintenance'],
  ['test', 'Tests'],
  ['style', 'Styles']
]

const MAX_TITLE_LENGTH = 256
const MAX_BODY_LENGTH = 65_536
const MAX_EGGY_CONFIG_BYTES = 16_384
const VALID_TYPE_TOKEN_RE = /^[a-z][a-z0-9-]{0,31}$/
const VALID_BRANCH_NAME_RE = /^[A-Za-z0-9._/-]{1,255}$/
const VALID_BOT_ACTOR_RE = /^[A-Za-z0-9_.-]+(?:\[bot\])?$/
const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

const SEMVER_PART = '(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-(alpha|beta|rc)\\.(0|[1-9]\\d*))?'
const SEMVER_RE = new RegExp(`^v?${SEMVER_PART}$`)
const RELEASE_TITLE_RE = new RegExp(`^release: v(${SEMVER_PART})$`)
const RELEASE_COMMIT_SUBJECT_RE = new RegExp(`^release: v(${SEMVER_PART})(?:\\s*\\(#\\d+\\))?$`)

const UTF8_ENCODER = new TextEncoder()

export class GitOpsError extends CliError {
  constructor(message: string, exitCode = 1) {
    super(message, exitCode)
    this.name = 'GitOpsError'
  }
}

export interface BotRule {
  actor: string | null
  prefix: string
}

export interface TargetBranchRule {
  kind: TargetBranchKind
  allowedSources: string[]
  allowedPrefixes: string[]
  allowedBots: BotRule[]
  sameRepoForSources: boolean
}

export interface BranchMatrix {
  mainBranch: string
  devBranch: string
  releaseBranch?: string
  hotfixBranch: string | null
  dependabotPoolBranch?: string | null
  devCandidates: string[]
  targets: Map<string, TargetBranchRule>
}

export interface ParsedSemver {
  version: string
  major: number
  minor: number
  patch: number
  prereleaseChannel: string | null
  prereleaseNumber: number | null
}

export type ParsedIssueOrPrTitle =
  | {
      kind: 'release'
      title: string
      version: string
      tag: string
      semver: ParsedSemver
    }
  | {
      kind: 'work'
      title: string
      type: string
      scope: string | null
      breaking: boolean
      description: string
      branchName: string
    }

export interface LinkedIssueRef {
  number: number
  title: string
  state?: string
  authorAssociation?: string
  isPullRequest: boolean
  missing?: boolean
}

export interface ResolvedDependabotPromoteConfig {
  mode: DependabotPromoteMode
  schedule: DependabotPromoteSchedule
  day: DependabotPromoteDay
  cooldownDays: number
  poolSoakHours: number
  dormancyDays: number
  autoMergeOnlyMinorPatch: boolean
  blockOnWorkflowScriptChange: boolean
}

export interface ResolvedGitopsConfig {
  mainBranch: string
  devBranch: string
  releaseBranch?: string
  hotfixBranch: string | null
  branchMatrix: BranchMatrix
  allowedTypes: string[]
  syncFloatingTags: boolean
  branchAuthorAssociations: Set<string>
  requiredChecks: string[]
  botReviewer?: string
  accountType?: 'personal' | 'organization'
  gitopsMode?: GitopsEngineMode
  devQueueLock?: DevQueueLockMode
  dependabotMode?: DependabotPoolMode
  dependabotPoolBranch?: string | null
  dependabotPromote?: ResolvedDependabotPromoteConfig
  autoMerge?: boolean
}

function isNoneKeyword(raw: unknown): boolean {
  const normalized = String(raw ?? '').trim().toLowerCase()
  return normalized === 'none' || normalized === 'false' || normalized === '-'
}

export function validateBranchName(name: unknown, label = 'branch'): string {
  const value = String(name ?? '').trim()
  const segments = value.split('/')
  const hasInvalidSegment = segments.some(
    (seg) =>
      !seg ||
      seg.startsWith('.') ||
      seg.startsWith('-') ||
      seg.endsWith('.') ||
      seg.endsWith('.lock')
  )
  if (
    !VALID_BRANCH_NAME_RE.test(value) ||
    value === '@' ||
    value.includes('..') ||
    value.includes('//') ||
    value.includes('@{') ||
    value.startsWith('/') ||
    value.endsWith('/') ||
    value.startsWith('-') ||
    hasInvalidSegment
  ) {
    throw new GitOpsError(`Invalid ${label} name: '${value}'.`)
  }
  return value
}

export function validateBranchPrefix(prefix: unknown, label = 'branch prefix'): string {
  const raw = String(prefix ?? '').trim()
  const withSlash = raw.endsWith('/') ? raw : `${raw}/`
  const stem = withSlash.slice(0, -1)
  validateBranchName(stem, label)
  return withSlash
}

export function extractVersionedBranchStem(
  raw: unknown,
  label = 'branch'
): string | null {
  if (raw === undefined || raw === null) return null
  const trimmed = String(raw).trim()
  if (!trimmed || isNoneKeyword(trimmed)) return null
  let candidate = trimmed
  if (candidate.endsWith('/v*')) candidate = candidate.slice(0, -3)
  else if (candidate.endsWith('/*')) candidate = candidate.slice(0, -2)
  let end = candidate.length
  while (end > 0 && candidate.charCodeAt(end - 1) === 47) end -= 1
  const stripped = candidate.slice(0, end)
  if (!stripped) {
    throw new GitOpsError(`Invalid ${label} pattern: '${trimmed}'.`)
  }
  return validateBranchName(stripped, label)
}

export function formatVersionedBranchPattern(
  raw: unknown,
  fallbackStem = 'release',
  label = 'branch pattern'
): string {
  const stem =
    raw === undefined || raw === null || String(raw).trim() === ''
      ? validateBranchName(fallbackStem, label)
      : extractVersionedBranchStem(raw, label)
  if (!stem) {
    return `${validateBranchName(fallbackStem, label)}/v*`
  }
  return `${stem}/v*`
}

export function formatOptionalHotfixBranchPattern(
  raw: unknown,
  fallbackStem = 'hotfix'
): string {
  if (raw !== undefined && (raw === null || isNoneKeyword(raw) || String(raw).trim() === '')) {
    return 'none'
  }
  const stem =
    raw === undefined
      ? validateBranchName(fallbackStem, 'hotfix-branch')
      : extractVersionedBranchStem(raw, 'hotfix-branch')
  return stem ? `${stem}/v*` : 'none'
}

export function parseBranchList(raw: unknown, fallback: string[] = [], label = 'branch list'): string[] {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return [...fallback]
  }
  if (isNoneKeyword(raw)) return []
  const list = Array.isArray(raw) ? raw : String(raw).split(',')
  const items = list
    .map((s) => String(s).trim())
    .filter(Boolean)
    .map((s) => validateBranchName(s, label))
  return [...new Set(items)]
}

export function parsePrefixList(raw: unknown, fallback: string[] = [], label = 'prefix list'): string[] {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return [...fallback]
  }
  if (isNoneKeyword(raw)) return []
  const list = Array.isArray(raw) ? raw : String(raw).split(',')
  const items = list
    .map((s) => String(s).trim())
    .filter(Boolean)
    .map((s) => validateBranchPrefix(s, label))
  return [...new Set(items)]
}

export function parseBotRules(
  raw: unknown,
  fallback: string[] = DEFAULT_DEV_ALLOWED_BOTS
): BotRule[] {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return fallback.length > 0 ? parseBotRules(fallback.join(','), []) : []
  }
  if (isNoneKeyword(raw)) return []

  const list = Array.isArray(raw) ? raw : String(raw).split(',')
  const rules: BotRule[] = []
  for (const item of list) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const obj = item as { actor?: unknown; prefix?: unknown }
      const actor = obj.actor ? String(obj.actor).trim() : null
      if (actor && (!VALID_BOT_ACTOR_RE.test(actor) || actor.length > 64)) {
        throw new GitOpsError(`Invalid bot actor in rule: '${actor}'.`)
      }
      const prefix = validateBranchPrefix(obj.prefix, 'bot branch prefix')
      rules.push({ actor, prefix })
      continue
    }

    const entry = String(item ?? '').trim()
    if (!entry) continue
    const colonIdx = entry.indexOf(':')
    if (colonIdx > 0) {
      const actor = entry.slice(0, colonIdx).trim()
      const rawPrefix = entry.slice(colonIdx + 1).trim()
      if (!VALID_BOT_ACTOR_RE.test(actor) || actor.length > 64) {
        throw new GitOpsError(`Invalid bot actor '${actor}' in dev-allowed-bots.`)
      }
      const prefix = validateBranchPrefix(rawPrefix, 'bot branch prefix')
      rules.push({ actor, prefix })
    } else {
      const prefix = validateBranchPrefix(entry, 'bot branch prefix')
      rules.push({ actor: null, prefix })
    }
  }
  return rules
}

export function matchTrustedBotRule(options: {
  headRef: string
  authorLogin?: string
  authorType?: string
  isSameRepo?: boolean
  botRules?: BotRule[]
}): BotRule | null {
  const { headRef, authorLogin = '', authorType = '', isSameRepo = true, botRules = [] } = options
  if (!isSameRepo || String(authorType).trim() !== 'Bot') return null
  const branch = String(headRef ?? '').trim()
  const login = String(authorLogin ?? '').trim().toLowerCase()

  for (const rule of botRules) {
    if (rule.actor && rule.actor.toLowerCase() !== login) continue
    if (branch.startsWith(rule.prefix) && branch.length > rule.prefix.length) {
      return rule
    }
  }
  return null
}

/**
 * Verifies whether a Pull Request originates from a trusted same-repo GitHub Bot
 * (e.g. `dependabot[bot]`, `renovate[bot]`, `step-security-bot[bot]`) allowed on `targetRule`.
 * Fork PRs and human accounts (`authorType !== 'Bot'`) always fail closed.
 */
export function isTrustedBotPullRequest(input: {
  headRef: string
  authorLogin?: string
  authorType?: string
  isSameRepo?: boolean
  targetRule: TargetBranchRule | null | undefined
}): boolean {
  if (!input.targetRule) return false
  return Boolean(
    matchTrustedBotRule({
      headRef: input.headRef,
      authorLogin: input.authorLogin,
      authorType: input.authorType,
      isSameRepo: input.isSameRepo,
      botRules: input.targetRule.allowedBots
    })
  )
}

/**
 * Detects Dependabot Security Update PRs that GitHub forces onto `default_branch` (`main`)
 * instead of `dev`, so Eggy can safely retarget them to `dev` without weakening `main` rules.
 * Strictly requires same-repo `Bot` identity and a matching bot rule on `devBranch`.
 */
export function isDependabotSecurityPrTargetingMain(input: {
  headRef: string
  baseRef: string
  authorLogin?: string
  authorType?: string
  isSameRepo?: boolean
  config: ResolvedGitopsConfig
}): boolean {
  if (!input.isSameRepo || String(input.authorType ?? '').trim() !== 'Bot') {
    return false
  }
  if (
    !input.baseRef ||
    input.baseRef !== input.config.mainBranch ||
    input.config.devBranch === input.config.mainBranch
  ) {
    return false
  }
  const devRule = input.config.branchMatrix.targets.get(input.config.devBranch)
  if (!devRule) return false
  return Boolean(
    matchTrustedBotRule({
      headRef: input.headRef,
      authorLogin: input.authorLogin,
      authorType: input.authorType,
      isSameRepo: true,
      botRules: devRule.allowedBots
    })
  )
}

/**
 * Validates a dedicated Dependabot pool branch name (e.g. `chore/dependabot`).
 * Rejects bare `dependabot` / `dependabot/*` (fatal Git D/F ref collision with Dependabot PR head refs),
 * protected base branches, and non-`<type>/<slug>` refs so promoting `pool -> dev` natively matches Eggy's rules.
 */
export function validateDependabotPoolBranch(
  raw: unknown,
  reserved: {
    mainBranch: string
    devBranch: string
    hotfixBranch: string | null
    /** Resolved release branch stem (e.g. `release` for `release/v*`, `chore/releases` for `chore/releases/v*`). */
    releaseStem?: string | null
    allowedTypes?: readonly string[]
  }
): string {
  const valid = validateBranchName(raw, 'dependabot-pool-branch')
  const lower = valid.toLowerCase()
  if (
    lower === 'dependabot' ||
    lower.startsWith('dependabot/') ||
    lower === 'renovate' ||
    lower.startsWith('renovate/') ||
    lower === 'stepsecurity' ||
    lower.startsWith('stepsecurity/')
  ) {
    throw new GitOpsError(
      `Invalid dependabot-pool-branch '${valid}': would collide with bot PR refs (e.g. 'dependabot/*'). Use '${DEFAULT_DEPENDABOT_POOL_BRANCH}'.`
    )
  }
  const conflictsWithRef = (candidate: string, protectedRef: string | null | undefined): boolean => {
    const cleanRef = protectedRef?.trim()
    if (!cleanRef) return false
    return (
      candidate === cleanRef ||
      candidate.startsWith(`${cleanRef}/`) ||
      cleanRef.startsWith(`${candidate}/`)
    )
  }
  if (
    conflictsWithRef(valid, reserved.mainBranch) ||
    conflictsWithRef(valid, reserved.devBranch) ||
    conflictsWithRef(valid, reserved.hotfixBranch) ||
    conflictsWithRef(valid, reserved.releaseStem?.trim() || 'release')
  ) {
    throw new GitOpsError(
      `Invalid dependabot-pool-branch '${valid}': cannot conflict with protected branches.`
    )
  }
  const slashIdx = valid.indexOf('/')
  const typePrefix = slashIdx > 0 ? valid.slice(0, slashIdx) : ''
  const allowed = reserved.allowedTypes ?? DEFAULT_COMMIT_TYPES
  if (!typePrefix || !allowed.includes(typePrefix)) {
    throw new GitOpsError(
      `Invalid dependabot-pool-branch '${valid}': must use '<type>/<slug>' (e.g. '${DEFAULT_DEPENDABOT_POOL_BRANCH}').`
    )
  }
  return valid
}

/**
 * Resolves the effective target branch for Dependabot PRs (`chore/dependabot` in `branch-pool` mode,
 * otherwise `devBranch`).
 */
export function resolveDependabotTargetBranch(config: ResolvedGitopsConfig): string {
  return config.dependabotMode === 'branch-pool' && config.dependabotPoolBranch
    ? config.dependabotPoolBranch
    : config.devBranch
}

const MAJOR_BUMP_RANGE_RE =
  /\bfrom[ \t]{1,8}v?([0-9]{1,8})(?:\.[0-9]{1,8}(?:\.[0-9]{1,8})?)?(?:-[0-9A-Za-z.-]{1,40})?[ \t]{1,8}to[ \t]{1,8}v?([0-9]{1,8})(?:\.[0-9]{1,8}(?:\.[0-9]{1,8})?)?(?:-[0-9A-Za-z.-]{1,40})?\b/i
const MAJOR_BUMP_ARROW_RE =
  /\bv?([0-9]{1,8})(?:\.[0-9]{1,8})?(?:\.[0-9]{1,8})?[ \t]{0,4}(?:->|→)[ \t]{0,4}v?([0-9]{1,8})(?:\.[0-9]{1,8})?(?:\.[0-9]{1,8})?/i
const STRICT_SEMVER_VERSION_RE =
  /^v?([0-9]{1,8})\.([0-9]{1,8})(?:\.([0-9]{1,8}))?(?:-[0-9A-Za-z.-]{1,40})?$/i
const STABLE_SEMVER_VERSION_RE =
  /^v?([0-9]{1,8})\.([0-9]{1,8})(?:\.([0-9]{1,8}))?$/i
const OFFICIAL_EGGY_SINGLE_BUMP_RE =
  /\bbump[ \t]{1,8}`?(eggysh\/[a-z0-9._-]+|@eggysh\/[a-z0-9._-]+)`?[ \t]{1,8}from[ \t]{1,8}([^\s,;()]{1,64})[ \t]{1,8}to[ \t]{1,8}([^\s,;()]{1,64})(?:[ \t]{1,8}in[ \t]{1,8}\/?[A-Za-z0-9_./-]*)?[ \t]*$/i
const OFFICIAL_EGGY_GROUP_TITLE_RE =
  /\bbump[ \t]{1,8}the[ \t]{1,8}`?eggysh`?[ \t]{1,8}group(?:[ \t]{1,8}(?:across|in|with)\b[A-Za-z0-9_./ \t-]*)?$/i
const OFFICIAL_EGGY_UPDATES_LINE_RE =
  /^(?:[-*][ \t]{1,4})?updates[ \t]{1,4}`?(eggysh\/[a-z0-9._-]+|@eggysh\/[a-z0-9._-]+)`?[ \t]{1,8}from[ \t]{1,8}([^\s,;()]{1,64})[ \t]{1,8}to[ \t]{1,8}([^\s,;()]{1,64})(?:[ \t]{1,8}in[ \t]{1,8}\/?[A-Za-z0-9_./-]*)?[ \t]*$/i
const CANDIDATE_BUMP_RANGE_RE =
  /\bfrom[ \t]{1,8}([^\s,;()]{1,64})[ \t]{1,8}to[ \t]{1,8}([^\s,;()]{1,64})/gi
const DEPENDABOT_UPDATE_LINE_RE = /^(?:[-*][ \t]{1,4})?updates[ \t]{1,4}\S/i
const DEPENDABOT_GROUP_UPDATE_LINE_RE = /^(?:[-*][ \t]{1,4})?updates[ \t]{1,4}the[ \t]{1,4}\S/i

function trimVersionTokenEdgePunctuation(raw: string): string {
  let start = 0
  let end = raw.length
  while (start < end && (raw[start] === '`' || raw[start] === '"' || raw[start] === "'")) {
    start += 1
  }
  while (
    end > start &&
    (raw[end - 1] === '`' ||
      raw[end - 1] === '"' ||
      raw[end - 1] === "'" ||
      raw[end - 1] === '.' ||
      raw[end - 1] === ':' ||
      raw[end - 1] === '!' ||
      raw[end - 1] === '?')
  ) {
    end -= 1
  }
  return raw.slice(start, end)
}

/**
 * Fail-closed classifier for Dependabot PRs: returns `true` ONLY when every version bump
 * described in the PR title/body is strictly minor/patch (major >= 1 and same major, or 0.x with same minor).
 * Major, major-only (`from v4 to v5`), 0.x minor, or unverified bumps without explicit SemVer ranges return `false`.
 */
export function isDependabotPrSafeMinorOrPatch(input: {
  title?: string
  headRef?: string
  body?: string
}): boolean {
  const title = String(input.title ?? '').trim()
  const body = String(input.body ?? '').trim()
  if (!title) return false

  const combined = `${title}\n${body}`
  if (
    /\bbreaking\b/i.test(title) ||
    /\bmajor[ \t]{1,8}(?:update|bump|version)\b/i.test(combined) ||
    hasMajorVersionBumpMessage(combined)
  ) {
    return false
  }

  if (body) {
    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (
        DEPENDABOT_UPDATE_LINE_RE.test(line) &&
        !DEPENDABOT_GROUP_UPDATE_LINE_RE.test(line)
      ) {
        CANDIDATE_BUMP_RANGE_RE.lastIndex = 0
        if (!CANDIDATE_BUMP_RANGE_RE.test(line)) {
          return false
        }
      }
    }
  }

  CANDIDATE_BUMP_RANGE_RE.lastIndex = 0
  const candidates = [...combined.matchAll(CANDIDATE_BUMP_RANGE_RE)]
  if (candidates.length === 0) {
    return false
  }

  for (const m of candidates) {
    const rawFrom = trimVersionTokenEdgePunctuation(m[1] ?? '')
    const rawTo = trimVersionTokenEdgePunctuation(m[2] ?? '')
    const parsedFrom = STRICT_SEMVER_VERSION_RE.exec(rawFrom)
    const parsedTo = STABLE_SEMVER_VERSION_RE.exec(rawTo)
    if (!parsedFrom || !parsedTo) {
      return false
    }
    const oldMajor = Number(parsedFrom[1])
    const oldMinor = Number(parsedFrom[2])
    const oldPatch = Number(parsedFrom[3] ?? '0')
    const newMajor = Number(parsedTo[1])
    const newMinor = Number(parsedTo[2])
    const newPatch = Number(parsedTo[3] ?? '0')
    if (
      !Number.isSafeInteger(oldMajor) ||
      !Number.isSafeInteger(oldMinor) ||
      !Number.isSafeInteger(oldPatch) ||
      !Number.isSafeInteger(newMajor) ||
      !Number.isSafeInteger(newMinor) ||
      !Number.isSafeInteger(newPatch) ||
      newMajor !== oldMajor
    ) {
      return false
    }
    if (oldMajor === 0 && newMinor !== oldMinor) {
      return false
    }
    if (newMinor < oldMinor || (newMinor === oldMinor && newPatch < oldPatch)) {
      return false
    }
  }
  return true
}

function isStableNonDowngradeEggySemverPair(rawFrom: string, rawTo: string): boolean {
  const cleanFrom = trimVersionTokenEdgePunctuation(rawFrom)
  const cleanTo = trimVersionTokenEdgePunctuation(rawTo)
  const parsedFrom = STRICT_SEMVER_VERSION_RE.exec(cleanFrom)
  const parsedTo = STABLE_SEMVER_VERSION_RE.exec(cleanTo)
  if (!parsedFrom || !parsedTo) return false
  const fromMajor = Number(parsedFrom[1])
  const fromMinor = Number(parsedFrom[2])
  const fromPatch = Number(parsedFrom[3] ?? '0')
  const toMajor = Number(parsedTo[1])
  const toMinor = Number(parsedTo[2])
  const toPatch = Number(parsedTo[3] ?? '0')
  if (
    !Number.isSafeInteger(fromMajor) ||
    !Number.isSafeInteger(fromMinor) ||
    !Number.isSafeInteger(fromPatch) ||
    !Number.isSafeInteger(toMajor) ||
    !Number.isSafeInteger(toMinor) ||
    !Number.isSafeInteger(toPatch)
  ) {
    return false
  }
  if (toMajor !== fromMajor) return toMajor > fromMajor
  if (toMinor !== fromMinor) return toMinor > fromMinor
  return toPatch >= fromPatch
}

/**
 * Fail-closed classifier for first-party official Eggy (`https://github.com/eggysh`) Dependabot updates.
 * Returns `true` ONLY when 100% of every bumped dependency belongs exclusively to `eggysh/*` or `@eggysh/*`
 * targeting an official stable SemVer release (no `-alpha`/`-beta`/`-rc` pre-release targets, no breaking `!`,
 * and zero mixed third-party dependencies).
 */
export function isOfficialEggyFirstPartyDependabotUpdate(input: {
  title?: string
  headRef?: string
  body?: string
}): boolean {
  const title = String(input.title ?? '').trim()
  const body = String(input.body ?? '').trim()
  if (!title) return false

  const combined = `${title}\n${body}`
  if (
    /\bbreaking\b/i.test(title) ||
    /^[a-z][a-z0-9-]*(?:\([^)]+\))?!:/m.test(combined) ||
    /\bBREAKING CHANGE\b/.test(combined)
  ) {
    return false
  }

  const updateLines: string[] = []
  if (body) {
    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (
        DEPENDABOT_UPDATE_LINE_RE.test(line) &&
        !DEPENDABOT_GROUP_UPDATE_LINE_RE.test(line)
      ) {
        updateLines.push(line)
      }
    }
  }

  const singleMatch = OFFICIAL_EGGY_SINGLE_BUMP_RE.exec(title)
  if (singleMatch) {
    if (!isStableNonDowngradeEggySemverPair(singleMatch[2] ?? '', singleMatch[3] ?? '')) {
      return false
    }
    for (const line of updateLines) {
      const lineMatch = OFFICIAL_EGGY_UPDATES_LINE_RE.exec(line)
      if (
        !lineMatch ||
        !isStableNonDowngradeEggySemverPair(lineMatch[2] ?? '', lineMatch[3] ?? '')
      ) {
        return false
      }
    }
    return true
  }

  if (OFFICIAL_EGGY_GROUP_TITLE_RE.test(title)) {
    if (updateLines.length === 0) return false
    for (const line of updateLines) {
      const lineMatch = OFFICIAL_EGGY_UPDATES_LINE_RE.exec(line)
      if (
        !lineMatch ||
        !isStableNonDowngradeEggySemverPair(lineMatch[2] ?? '', lineMatch[3] ?? '')
      ) {
        return false
      }
    }
    return true
  }

  return false
}

export function buildBranchMatrix(options: {
  mainBranch?: string
  devBranch?: string
  releaseBranch?: string | null
  hotfixBranch?: string | null
  dependabotPoolBranch?: string | null
  mainAllowedSources?: unknown
  mainAllowedPrefixes?: unknown
  devAllowedSources?: unknown
  devAllowedPrefixes?: unknown
  hotfixAllowedPrefixes?: unknown
  devAllowedBots?: unknown
  branchMatrixJson?: string
  allowedTypes?: readonly string[]
} = {}): BranchMatrix {
  const {
    mainBranch = 'main',
    devBranch = 'dev',
    releaseBranch = 'release/v*',
    hotfixBranch = 'hotfix',
    dependabotPoolBranch = null,
    mainAllowedSources,
    mainAllowedPrefixes,
    devAllowedSources,
    devAllowedPrefixes,
    hotfixAllowedPrefixes,
    devAllowedBots,
    branchMatrixJson = '',
    allowedTypes = DEFAULT_COMMIT_TYPES
  } = options

  const validMain = validateBranchName(mainBranch, 'main-branch')
  const validDev = validateBranchName(devBranch, 'dev-branch')
  if (validDev === validMain) {
    throw new GitOpsError("'dev-branch' and 'main-branch' must be different branches.")
  }

  const validReleaseStem =
    releaseBranch === undefined || releaseBranch === null || String(releaseBranch).trim() === ''
      ? 'release'
      : extractVersionedBranchStem(releaseBranch, 'release-branch') ?? 'release'
  if (validReleaseStem === validMain || validReleaseStem === validDev) {
    throw new GitOpsError("'release-branch' stem must be different from 'main-branch' and 'dev-branch'.")
  }

  let validHotfix: string | null = null
  if (
    hotfixBranch !== undefined &&
    hotfixBranch !== null &&
    String(hotfixBranch).trim() !== '' &&
    !isNoneKeyword(hotfixBranch)
  ) {
    validHotfix = extractVersionedBranchStem(hotfixBranch, 'hotfix-branch')
    if (validHotfix === validMain || validHotfix === validDev) {
      throw new GitOpsError("'hotfix-branch' must be different from 'main-branch' and 'dev-branch'.")
    }
  }

  const devTargetCandidates =
    validDev === 'dev'
      ? ['dev', 'development']
      : validDev === 'development'
        ? ['development', 'dev']
        : [validDev]

  const defaultMainSources = [...new Set([...(validHotfix ? [validHotfix] : [])])]
  const defaultMainPrefixes = [
    ...new Set([
      `${validReleaseStem}/`,
      ...(validHotfix ? [...DEFAULT_MAIN_ALLOWED_PREFIXES, `${validHotfix}/`] : []),
    ]),
  ]

  const resolvedMainSources = parseBranchList(
    mainAllowedSources,
    defaultMainSources,
    'main-allowed-sources'
  )
  const resolvedMainPrefixes = parsePrefixList(
    mainAllowedPrefixes,
    defaultMainPrefixes,
    'main-allowed-prefixes'
  )
  const resolvedDevSources = parseBranchList(devAllowedSources, [validMain], 'dev-allowed-sources')
  const defaultDevPrefixes = allowedTypes.flatMap((t) => [`${t}/`, `${t}-breaking/`])
  const resolvedDevPrefixes = parsePrefixList(
    devAllowedPrefixes,
    defaultDevPrefixes,
    'dev-allowed-prefixes'
  )
  const resolvedHotfixPrefixes = parsePrefixList(
    hotfixAllowedPrefixes,
    DEFAULT_HOTFIX_ALLOWED_PREFIXES,
    'hotfix-allowed-prefixes'
  )
  // Strict Eggy SOP invariant: `hotfix/*` and `release/*` branches accept ONLY non-breaking `fix/` task branches.
  const clampedHotfixPrefixes = resolvedHotfixPrefixes.filter((p) => p === 'fix/')
  const enforcedHotfixPrefixes =
    clampedHotfixPrefixes.length > 0 ? clampedHotfixPrefixes : [...DEFAULT_HOTFIX_ALLOWED_PREFIXES]
  const resolvedDevBots = parseBotRules(devAllowedBots, DEFAULT_DEV_ALLOWED_BOTS)

  const targets = new Map<string, TargetBranchRule>()

  for (const devTarget of devTargetCandidates) {
    targets.set(devTarget, {
      kind: 'integration',
      allowedSources: [...resolvedDevSources],
      allowedPrefixes: [...resolvedDevPrefixes],
      allowedBots: [...resolvedDevBots],
      sameRepoForSources: true
    })
  }

  if (validHotfix) {
    targets.set(validHotfix, {
      kind: 'hotfix',
      allowedSources: [],
      allowedPrefixes: [...enforcedHotfixPrefixes],
      allowedBots: [],
      sameRepoForSources: true
    })
  }

  targets.set(validMain, {
    kind: 'release',
    allowedSources: [...resolvedMainSources],
    allowedPrefixes: [...resolvedMainPrefixes],
    allowedBots: [],
    sameRepoForSources: true
  })

  let validPoolBranch: string | null = null
  if (
    dependabotPoolBranch !== undefined &&
    dependabotPoolBranch !== null &&
    String(dependabotPoolBranch).trim() !== '' &&
    !isNoneKeyword(dependabotPoolBranch)
  ) {
    validPoolBranch = validateDependabotPoolBranch(dependabotPoolBranch, {
      mainBranch: validMain,
      devBranch: validDev,
      hotfixBranch: validHotfix,
      releaseStem: validReleaseStem,
      allowedTypes
    })
    targets.set(validPoolBranch, {
      kind: 'integration',
      allowedSources: [],
      allowedPrefixes: [],
      allowedBots: [...resolvedDevBots],
      sameRepoForSources: true
    })
  }

  if (branchMatrixJson && String(branchMatrixJson).trim()) {
    let parsedJson: unknown
    try {
      parsedJson = JSON.parse(String(branchMatrixJson))
    } catch {
      throw new GitOpsError("Invalid JSON in 'branch-matrix' input.")
    }
    if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
      throw new GitOpsError("'branch-matrix' must be a JSON object mapping target branches to rules.")
    }

    for (const [rawTarget, rawRule] of Object.entries(parsedJson as Record<string, unknown>)) {
      if (FORBIDDEN_OBJECT_KEYS.has(rawTarget)) {
        throw new GitOpsError(`Forbidden key '${rawTarget}' in 'branch-matrix'.`)
      }
      const targetName = validateBranchName(rawTarget, 'branch-matrix target')
      if (rawRule === null || rawRule === false) {
        targets.delete(targetName)
        continue
      }
      if (typeof rawRule !== 'object' || Array.isArray(rawRule)) {
        throw new GitOpsError(`Rule for '${targetName}' in 'branch-matrix' must be an object.`)
      }
      const ruleObj = rawRule as Record<string, unknown>
      const existing: TargetBranchRule = targets.get(targetName) || {
        kind: 'integration',
        allowedSources: [],
        allowedPrefixes: [],
        allowedBots: [],
        sameRepoForSources: true
      }
      const kind = ruleObj.kind ? String(ruleObj.kind).trim() : existing.kind
      if (kind !== 'release' && kind !== 'hotfix' && kind !== 'integration') {
        throw new GitOpsError(
          `Invalid kind '${kind}' for '${targetName}' in 'branch-matrix' (expected 'release', 'hotfix', or 'integration').`
        )
      }
      const isImmutableFixOnlyTarget =
        kind === 'hotfix' ||
        isReleaseStagingBranch(targetName, validReleaseStem) ||
        targetName.startsWith(`${validReleaseStem}/`) ||
        (validHotfix !== null &&
          (targetName === validHotfix ||
            isHotfixStagingBranch(targetName, validHotfix) ||
            targetName.startsWith(`${validHotfix}/`)))
      if (isImmutableFixOnlyTarget) {
        targets.set(targetName, {
          kind: 'hotfix',
          allowedSources: [],
          allowedPrefixes: [...DEFAULT_HOTFIX_ALLOWED_PREFIXES],
          allowedBots: [],
          sameRepoForSources: true
        })
      } else {
        targets.set(targetName, {
          kind,
          allowedSources:
            ruleObj.allowedSources !== undefined
              ? parseBranchList(ruleObj.allowedSources, [], `${targetName}.allowedSources`)
              : existing.allowedSources,
          allowedPrefixes:
            ruleObj.allowedPrefixes !== undefined
              ? parsePrefixList(ruleObj.allowedPrefixes, [], `${targetName}.allowedPrefixes`)
              : existing.allowedPrefixes,
          allowedBots:
            ruleObj.allowedBots !== undefined
              ? parseBotRules(ruleObj.allowedBots, [])
              : existing.allowedBots,
          sameRepoForSources:
            ruleObj.sameRepoForSources !== undefined
              ? Boolean(ruleObj.sameRepoForSources)
              : existing.sameRepoForSources
        })
      }
    }
  }

  return {
    mainBranch: validMain,
    devBranch: validDev,
    releaseBranch: validReleaseStem,
    hotfixBranch: validHotfix,
    dependabotPoolBranch: validPoolBranch,
    devCandidates: devTargetCandidates,
    targets
  }
}

export function parseAllowedTypes(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return parseAllowedTypes(raw.join(','))
  }
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) return [...DEFAULT_COMMIT_TYPES]

  const items = trimmed
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)

  if (items.length === 0) {
    throw new GitOpsError(`Invalid allowed-types: '${raw}'.`)
  }

  for (const token of items) {
    if (!VALID_TYPE_TOKEN_RE.test(token) || token === 'release') {
      throw new GitOpsError(`Invalid commit type '${token}' in allowed-types.`)
    }
  }

  return [...new Set(items)]
}

export function parseAuthorAssociations(raw: unknown): Set<string> {
  if (Array.isArray(raw)) {
    return parseAuthorAssociations(raw.join(','))
  }
  const trimmed = String(raw || '').trim()
  if (!trimmed) return new Set(DEFAULT_BRANCH_AUTHOR_ASSOCIATIONS)
  const items = trimmed
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
  if (items.includes('ALL') || items.includes('*')) return new Set(['*'])
  const valid = items.filter((s) => /^[A-Z_]{2,32}$/.test(s))
  if (valid.length === 0) {
    throw new GitOpsError(`Invalid branch-author-associations: '${raw}'.`)
  }
  return new Set(valid)
}

function clampIntInRange(raw: unknown, fallback: number, min: number, max: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback
  const rounded = Math.trunc(raw)
  if (rounded < min) return min
  if (rounded > max) return max
  return rounded
}

export function resolveDependabotPromoteConfig(raw: unknown): ResolvedDependabotPromoteConfig {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {}
  const mode: DependabotPromoteMode =
    obj.mode === 'manual' || obj.mode === 'auto-merge' || obj.mode === 'rolling-pr'
      ? obj.mode
      : DEFAULT_DEPENDABOT_PROMOTE_MODE
  const defaultSchedule: DependabotPromoteSchedule =
    mode === 'auto-merge'
      ? DEFAULT_DEPENDABOT_PROMOTE_AUTO_MERGE_SCHEDULE
      : DEFAULT_DEPENDABOT_PROMOTE_SCHEDULE
  const schedule: DependabotPromoteSchedule =
    obj.schedule === 'weekly' || obj.schedule === 'biweekly' || obj.schedule === 'monthly'
      ? obj.schedule
      : defaultSchedule
  const rawDay = typeof obj.day === 'string' ? obj.day.trim().toLowerCase() : ''
  const day: DependabotPromoteDay =
    rawDay === 'monday' ||
    rawDay === 'tuesday' ||
    rawDay === 'wednesday' ||
    rawDay === 'thursday'
      ? rawDay
      : DEFAULT_DEPENDABOT_PROMOTE_DAY
  return {
    mode,
    schedule,
    day,
    cooldownDays: clampIntInRange(obj.cooldownDays, DEFAULT_DEPENDABOT_COOLDOWN_DAYS, 1, 30),
    poolSoakHours: clampIntInRange(
      obj.poolSoakHours,
      DEFAULT_DEPENDABOT_PROMOTE_POOL_SOAK_HOURS,
      0,
      168
    ),
    dormancyDays: clampIntInRange(
      obj.dormancyDays,
      DEFAULT_DEPENDABOT_PROMOTE_DORMANCY_DAYS,
      14,
      365
    ),
    autoMergeOnlyMinorPatch: obj.autoMergeOnlyMinorPatch !== false,
    blockOnWorkflowScriptChange: obj.blockOnWorkflowScriptChange !== false,
  }
}

const PROMOTE_DAY_TO_UTC_WEEKDAY: Record<DependabotPromoteDay, number> = {
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
}

export function isDependabotPromoteScheduleDue(
  policy: ResolvedDependabotPromoteConfig,
  nowUtc: Date = new Date()
): boolean {
  const utcDay = nowUtc.getUTCDay()
  if (utcDay !== PROMOTE_DAY_TO_UTC_WEEKDAY[policy.day]) return false
  if (policy.schedule === 'weekly') return true
  const dayOfMonth = nowUtc.getUTCDate()
  if (policy.schedule === 'monthly') return dayOfMonth <= 7
  return dayOfMonth <= 7 || (dayOfMonth >= 15 && dayOfMonth <= 21)
}

const SAFE_DEPENDABOT_FILE_PATTERNS: readonly RegExp[] = [
  /(?:^|\/)(?:package\.json|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lock|bun\.lockb|npm-shrinkwrap\.json)$/,
  /^\.github\/workflows\/[A-Za-z0-9_.-]+\.ya?ml$/,
  /^\.github\/dependabot\.ya?ml$/,
  /(?:^|\/)(?:Dockerfile(?:\.[A-Za-z0-9_.-]+)?|Cargo\.toml|Cargo\.lock|go\.mod|go\.sum|pyproject\.toml|poetry\.lock|uv\.lock|requirements(?:-[A-Za-z0-9_.-]+)?\.txt|Gemfile|Gemfile\.lock|composer\.json|composer\.lock)$/,
]

export function isSafeDependabotAutoMergeFilePath(filename: string): boolean {
  const clean = String(filename ?? '').trim()
  if (!clean || clean.startsWith('/') || clean.includes('..') || /[\x00-\x1f\x7f]/.test(clean)) {
    return false
  }
  return SAFE_DEPENDABOT_FILE_PATTERNS.some((re) => re.test(clean))
}

const PURE_LOCKFILE_PATH_RE =
  /(?:^|\/)(?:pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lock|bun\.lockb|npm-shrinkwrap\.json|Cargo\.lock|go\.sum|poetry\.lock|uv\.lock|Gemfile\.lock|composer\.lock)$/
const WORKFLOW_FILE_PATH_RE = /^\.github\/workflows\/[A-Za-z0-9_.-]+\.ya?ml$/
const PACKAGE_JSON_PATH_RE = /(?:^|\/)package\.json$/
const SECURITY_ALERT_RE =
  /\b(?:CVE-\d{4}-\d{4,}|GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}|security\s+update|vulnerability)\b/i
const LIFECYCLE_SCRIPT_RE =
  /^\+\s*"(?:preinstall|install|postinstall|preuninstall|uninstall|postuninstall|preprepare|prepare|postprepare|prepublish|prepublishOnly|prepack|postpack)"\s*:/
const ALLOWED_DEPENDABOT_DEP_BLOCK_KEY_RE =
  /^\s*"(?:dependencies|devDependencies|peerDependencies|optionalDependencies|overrides|resolutions)"\s*:\s*\{\s*$/
const SEMVER_COMPARATOR_TOKEN_RE =
  /^(?:\*|[xX]|(?:\^|~|>=?|<=?|=)?v?\d+(?:\.(?:\d+|[xX*])){0,2}(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)$/

function isAllowedDependabotPackageJsonValue(key: string, rawVal: string): boolean {
  const val = String(rawVal ?? '').trim()
  if (!val || /[\r\n\0]/.test(val) || /(?:^|\s)\.\.?\//.test(val)) return false
  if (key === 'packageManager') {
    return /^(?:npm|pnpm|yarn|bun)@\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+sha(?:256|512)\.[0-9a-fA-F]+)?$/.test(
      val
    )
  }
  let rest = val
  if (/^workspace:/i.test(rest)) {
    rest = rest.slice('workspace:'.length).trim()
    if (rest === '*' || rest === '^' || rest === '~') return true
  } else if (/^catalog:/i.test(rest)) {
    rest = rest.slice('catalog:'.length).trim()
    return rest === '' || /^[A-Za-z0-9._-]+$/.test(rest)
  } else if (/^(?:npm|jsr):/i.test(rest)) {
    const protoMatch = rest.match(/^(?:npm|jsr):(@?[a-z0-9._/-]+)@(.+)$/i)
    if (!protoMatch?.[2]) return false
    rest = protoMatch[2].trim()
  }
  const orBranches = rest.split('||')
  if (orBranches.length === 0) return false
  for (const branch of orBranches) {
    const trimmed = branch.trim()
    if (!trimmed) return false
    const hyphenParts = trimmed.replace(/[ \t]+/g, ' ').split(' - ')
    if (hyphenParts.length === 2) {
      if (!hyphenParts.every((p) => SEMVER_COMPARATOR_TOKEN_RE.test(p.trim()))) return false
      continue
    }
    const tokens = trimmed.split(/\s+/)
    if (tokens.length > 3 || !tokens.every((tok) => SEMVER_COMPARATOR_TOKEN_RE.test(tok))) return false
  }
  return true
}

function isDependabotCommitMessageSafeMinorOrPatch(message: string): boolean {
  const newlineIdx = message.indexOf('\n')
  const title = newlineIdx === -1 ? message : message.slice(0, newlineIdx)
  const body = newlineIdx === -1 ? '' : message.slice(newlineIdx + 1)
  return isDependabotPrSafeMinorOrPatch({ title, body })
}

function isDependabotCommitMessageOfficialEggyFirstParty(message: string): boolean {
  const newlineIdx = message.indexOf('\n')
  const title = newlineIdx === -1 ? message : message.slice(0, newlineIdx)
  const body = newlineIdx === -1 ? '' : message.slice(newlineIdx + 1)
  return isOfficialEggyFirstPartyDependabotUpdate({ title, body })
}

function hasMajorVersionBumpMessage(message: string): boolean {
  if (/^[a-z][a-z0-9-]*(?:\([^)]+\))?!:/m.test(message) || /\bBREAKING CHANGE\b/.test(message)) {
    return true
  }
  for (const re of [MAJOR_BUMP_RANGE_RE, MAJOR_BUMP_ARROW_RE]) {
    const globalRe = new RegExp(re.source, 'gi')
    for (const match of message.matchAll(globalRe)) {
      if (match[1] && match[2]) {
        const fromMajor = Number(match[1])
        const toMajor = Number(match[2])
        if (Number.isFinite(fromMajor) && Number.isFinite(toMajor) && toMajor > fromMajor) {
          return true
        }
      }
    }
  }
  return false
}

export type DependabotCommitAuthorInput =
  | string
  | {
      login?: string | null
      type?: string | null
      verified?: boolean | null
      committerLogin?: string | null
      committerType?: string | null
      committer?: { login?: string | null; type?: string | null } | null
    }

export function evaluateDependabotPromoteSafetyGuard(input: {
  changedFiles: ReadonlyArray<{
    filename: string
    patch?: string
    previous_filename?: string
    status?: string
  }>
  commitMessages: ReadonlyArray<string>
  commitAuthors?: ReadonlyArray<DependabotCommitAuthorInput>
  allowedBotLogins?: ReadonlyArray<string | { actor?: string | null; login?: string | null }>
  latestPoolCommitAt?: string | null
  latestHumanDevCommitAt?: string | null
  labels?: ReadonlyArray<string>
  nowUtc?: Date
  policy: ResolvedDependabotPromoteConfig
}): {
  safeForAutoMerge: boolean
  hasSecurityAlert: boolean
  isEggyFirstPartyOnly: boolean
  dormant: boolean
  reasons: string[]
} {
  const nowUtc = input.nowUtc ?? new Date()
  const reasons: string[] = []
  const strField = (obj: Record<string, unknown>, key: string): string =>
    typeof obj[key] === 'string' ? (obj[key] as string).trim() : ''
  const rawAllowedBots = Array.isArray(input.allowedBotLogins)
    ? input.allowedBotLogins
    : DEFAULT_DEV_ALLOWED_BOTS
  const allowedBotLoginSet = new Set(
    rawAllowedBots
      .map((entry) => {
        if (typeof entry === 'object' && entry !== null) {
          return (strField(entry as Record<string, unknown>, 'actor') || strField(entry as Record<string, unknown>, 'login')).toLowerCase()
        }
        const s = String(entry ?? '').trim().toLowerCase()
        const idx = s.indexOf(':')
        return idx === -1 ? s : s.slice(0, idx).trim()
      })
      .filter((login) => login.length > 0 && !login.endsWith('/'))
  )
  if (input.commitAuthors !== undefined && (!Array.isArray(input.commitAuthors) || input.commitAuthors.length === 0)) {
    reasons.push('no-commit-authors')
  }
  for (const authorEntry of Array.isArray(input.commitAuthors) ? input.commitAuthors : []) {
    const obj = typeof authorEntry === 'object' && authorEntry !== null ? (authorEntry as Record<string, unknown>) : null
    const login = typeof authorEntry === 'string' ? authorEntry.trim() : obj ? strField(obj, 'login') : ''
    const lowerLogin = login.toLowerCase()
    const explicitType = obj ? strField(obj, 'type') : ''
    const committerObj = obj && typeof obj.committer === 'object' && obj.committer !== null ? (obj.committer as Record<string, unknown>) : null
    const hasCommitterField = Boolean(obj && ('committerLogin' in obj || 'committer' in obj))
    const committerLogin = obj ? strField(obj, 'committerLogin') || (committerObj ? strField(committerObj, 'login') : '') : ''
    const committerType = obj ? strField(obj, 'committerType') || (committerObj ? strField(committerObj, 'type') : '') : ''
    const lowerCommitter = committerLogin.toLowerCase()
    if (!lowerLogin || !allowedBotLoginSet.has(lowerLogin) || (explicitType && explicitType.toLowerCase() !== 'bot')) {
      reasons.push(`untrusted-commit-author:${login || 'unknown'}`)
    } else if (obj && obj.verified !== true) {
      reasons.push(`unverified-commit-author:${login}`)
    } else if (
      hasCommitterField &&
      lowerCommitter !== 'web-flow' &&
      (!lowerCommitter || !allowedBotLoginSet.has(lowerCommitter) || (committerType && committerType.toLowerCase() !== 'bot'))
    ) {
      reasons.push(`untrusted-commit-committer:${committerLogin || 'unknown'}`)
    }
  }

  const labelsLower = new Set(
    (input.labels ?? []).map((l) => String(l ?? '').trim().toLowerCase()).filter(Boolean)
  )

  if (
    DEPENDABOT_PAUSE_AUTOPROMOTE_LABELS.some((pauseLabel) => labelsLower.has(pauseLabel))
  ) {
    reasons.push('kill-switch-label')
  }

  if (input.changedFiles.length === 0) {
    reasons.push('no-changed-files')
  } else {
    for (const file of input.changedFiles) {
      const filename = String(file.filename ?? '').trim()
      const prevFilename =
        typeof file.previous_filename === 'string' ? file.previous_filename.trim() : ''
      const fileStatus = typeof file.status === 'string' ? file.status.trim().toLowerCase() : ''
      if (!isSafeDependabotAutoMergeFilePath(filename)) {
        reasons.push(`non-dependency-file-changed:${filename}`)
        continue
      }
      if (prevFilename && !isSafeDependabotAutoMergeFilePath(prevFilename)) {
        reasons.push(`non-dependency-file-changed:${prevFilename}`)
        continue
      }
      if (fileStatus === 'renamed' || fileStatus === 'copied' || fileStatus === 'removed') {
        reasons.push(`unexpected-file-status:${filename}`)
        continue
      }
      if (input.policy.blockOnWorkflowScriptChange) {
        const hasPatch = typeof file.patch === 'string' && file.patch.trim().length > 0
        if (!hasPatch) {
          if (!PURE_LOCKFILE_PATH_RE.test(filename)) {
            reasons.push(`missing-or-truncated-patch:${filename}`)
          }
          continue
        }
        const rawLines = file.patch!.split(/\r?\n/)
        const addedLines = rawLines.filter(
          (line) => line.startsWith('+') && !line.startsWith('+++')
        )
        const removedLines = rawLines.filter(
          (line) => line.startsWith('-') && !line.startsWith('---')
        )
        if (WORKFLOW_FILE_PATH_RE.test(filename)) {
          const extractActionId = (spec: string): string => {
            const cleaned = String(spec || '').replace(/^['"]|['"]$/g, '')
            if (cleaned.startsWith('docker://')) return (cleaned.split(/[@:]/)[0] ?? '').toLowerCase()
            return (cleaned.split('@')[0] ?? '').toLowerCase()
          }
          const removedActionIds = new Set<string>()
          let hasInvalidRemovedLine = false
          for (const rLine of removedLines) {
            if (/^-\s*(?:#|$)/.test(rLine)) continue
            const remUses = rLine.match(/^-\s*(?:-\s*)?uses:\s*([^\s#]+)/)
            if (!remUses?.[1]) {
              hasInvalidRemovedLine = true
            } else {
              removedActionIds.add(extractActionId(remUses[1]))
            }
          }
          let addedBlocked = false
          for (const line of addedLines) {
            if (/^\+\s*(?:#|$)/.test(line)) continue
            if (
              /\bpull_request_target\b/.test(line) ||
              /^\+\s*(?:permissions\s*:\s*['"]?write-all['"]?|(?:contents|actions|id-token|packages|deployments|security-events|statuses|checks|pull-requests|issues)\s*:\s*['"]?write['"]?)/.test(
                line
              )
            ) {
              reasons.push(`workflow-privilege-escalation:${filename}`)
              addedBlocked = true
              break
            }
            const usesMatch = line.match(/^\+\s*(?:-\s*)?uses:\s*([^\s#]+)/)
            if (!usesMatch) {
              reasons.push(`workflow-script-added:${filename}`)
              addedBlocked = true
              break
            }
            const refSpec = usesMatch[1]?.replace(/^['"]|['"]$/g, '') || ''
            if (!refSpec || refSpec.startsWith('./')) {
              reasons.push(`unpinned-workflow-action:${filename}`)
              addedBlocked = true
              break
            }
            const validPinned = refSpec.startsWith('docker://')
              ? /@sha256:[0-9a-f]{64}$/i.test(refSpec) && !/@sha256:0{64}$/i.test(refSpec)
              : /@[0-9a-f]{40}$/i.test(refSpec) && !/@0{40}$/.test(refSpec)
            if (!validPinned) {
              reasons.push(`unpinned-workflow-action:${filename}`)
              addedBlocked = true
              break
            }
            if (removedActionIds.size > 0 && !removedActionIds.has(extractActionId(refSpec))) {
              reasons.push(`workflow-action-swapped:${filename}`)
              addedBlocked = true
              break
            }
          }
          if (!addedBlocked && hasInvalidRemovedLine) {
            reasons.push(`workflow-script-removed:${filename}`)
          }
        } else if (PACKAGE_JSON_PATH_RE.test(filename)) {
          if (addedLines.some((line) => LIFECYCLE_SCRIPT_RE.test(line))) {
            reasons.push(`package-lifecycle-script-modified:${filename}`)
          } else {
            let inScriptsOrBinBlock = false
            let scriptModified = false
            for (const rawLine of rawLines) {
              if (rawLine.startsWith('@@')) {
                inScriptsOrBinBlock = /"(?:scripts|bin)"\s*:\s*\{/.test(rawLine)
                continue
              }
              if (rawLine.startsWith('+++') || rawLine.startsWith('---')) continue
              const contentLine = rawLine.slice(1)
              if (/^\s*"(?:scripts|bin)"\s*:/.test(contentLine)) {
                if (rawLine.startsWith('+')) {
                  scriptModified = true
                  break
                }
                inScriptsOrBinBlock = /\{\s*$/.test(contentLine) || !/\}/.test(contentLine)
                continue
              }
              if (inScriptsOrBinBlock) {
                if (rawLine.startsWith('+') && /\S/.test(contentLine)) {
                  scriptModified = true
                  break
                }
                if (/^\s*\}/.test(contentLine)) {
                  inScriptsOrBinBlock = false
                }
              }
              if (rawLine.startsWith('+') && /\S/.test(contentLine)) {
                const trimmedContent = contentLine.trim()
                if (trimmedContent === '}' || trimmedContent === '},' || ALLOWED_DEPENDABOT_DEP_BLOCK_KEY_RE.test(trimmedContent)) {
                  continue
                }
                const strippedLine = trimmedContent.endsWith(',') ? trimmedContent.slice(0, -1) : trimmedContent
                let kvOk = false
                try {
                  const entries = Object.entries(JSON.parse(`{${strippedLine}}`) as Record<string, unknown>)
                  kvOk = entries.length === 1 && typeof entries[0]![1] === 'string' && !FORBIDDEN_OBJECT_KEYS.has(entries[0]![0]) && isAllowedDependabotPackageJsonValue(entries[0]![0], entries[0]![1])
                } catch {
                  // Invalid JSON key-value line
                }
                if (!kvOk) { scriptModified = true; break }
              }
            }
            if (scriptModified) {
              reasons.push(`package-script-modified:${filename}`)
            }
          }
        } else if (!PURE_LOCKFILE_PATH_RE.test(filename)) {
          reasons.push(`uninspected-manifest-patch:${filename}`)
        }
      }
    }
  }

  const isDiffStrictlyEggyFirstParty =
    input.changedFiles.length > 0 &&
    input.changedFiles.every((file) => {
      const filename = String(file.filename ?? '').trim()
      if (PURE_LOCKFILE_PATH_RE.test(filename)) return true
      if (typeof file.patch !== 'string' || !file.patch.trim()) return false
      const added = file.patch
        .split(/\r?\n/)
        .filter((l) => l.startsWith('+') && !l.startsWith('+++') && !/^\+\s*(?:#|\},?|$)/.test(l))
      if (WORKFLOW_FILE_PATH_RE.test(filename)) {
        return added.length > 0 && added.every((l) => /^\+\s*(?:-\s*)?uses:\s*['"]?eggysh\/[a-z0-9._-]+@/i.test(l))
      }
      if (PACKAGE_JSON_PATH_RE.test(filename)) {
        return (
          added.length > 0 &&
          added.every(
            (l) =>
              ALLOWED_DEPENDABOT_DEP_BLOCK_KEY_RE.test(l.slice(1)) ||
              /^\+\s*"@eggysh\/[a-z0-9._-]+"\s*:/.test(l)
          )
        )
      }
      return false
    })

  const messages = input.commitMessages.map((msg) => String(msg ?? '').trim()).filter(Boolean)
  const claimsEggyFirstParty =
    messages.length > 0 &&
    messages.every((msg) => isDependabotCommitMessageOfficialEggyFirstParty(msg))
  if (claimsEggyFirstParty && !isDiffStrictlyEggyFirstParty) {
    reasons.push('eggy-first-party-diff-mismatch')
  }
  const isEggyFirstPartyOnly = claimsEggyFirstParty && isDiffStrictlyEggyFirstParty

  if (input.policy.autoMergeOnlyMinorPatch && !isEggyFirstPartyOnly) {
    if (messages.some((msg) => hasMajorVersionBumpMessage(msg))) {
      reasons.push('major-version-bump-detected')
    } else if (
      messages.length === 0 ||
      messages.some((msg) => !isDependabotCommitMessageSafeMinorOrPatch(msg))
    ) {
      // Fail closed: require POSITIVE minor/patch evidence (explicit `from X to Y` ranges)
      // using the same rules as `isDependabotPrSafeMinorOrPatch` (0.x minor bumps are breaking).
      reasons.push('unverified-or-non-minor-patch-version-bump')
    }
  }

  if (input.policy.poolSoakHours > 0 && !isEggyFirstPartyOnly && input.latestPoolCommitAt) {
    const parsedPoolDate = Date.parse(input.latestPoolCommitAt)
    if (Number.isFinite(parsedPoolDate)) {
      const elapsedHours = (nowUtc.getTime() - parsedPoolDate) / (60 * 60 * 1000)
      if (elapsedHours < input.policy.poolSoakHours) {
        reasons.push('pool-soak-time-pending')
      }
    }
  }

  let dormant = false
  if (input.latestHumanDevCommitAt) {
    const parsedDevDate = Date.parse(input.latestHumanDevCommitAt)
    if (Number.isFinite(parsedDevDate)) {
      const elapsedDays = (nowUtc.getTime() - parsedDevDate) / (24 * 60 * 60 * 1000)
      if (elapsedDays > input.policy.dormancyDays) {
        dormant = true
        reasons.push('repo-dormant')
      }
    }
  }

  const hasSecurityAlert =
    labelsLower.has('security') ||
    input.commitMessages.some((msg) => SECURITY_ALERT_RE.test(String(msg ?? '')))

  return {
    safeForAutoMerge: reasons.length === 0,
    hasSecurityAlert,
    isEggyFirstPartyOnly,
    dormant,
    reasons,
  }
}

export function buildDependabotRollingPrBody(input: {
  owner: string
  repo: string
  devBranch?: string
  poolBranch?: string
  issueNumber: number
  commits: ReadonlyArray<{ sha: string; message: string }>
  changedFiles: ReadonlyArray<{ filename: string }>
  policy: ResolvedDependabotPromoteConfig
  guard: {
    safeForAutoMerge: boolean
    hasSecurityAlert: boolean
    isEggyFirstPartyOnly?: boolean
    dormant: boolean
    reasons: string[]
  }
  githubBaseUrl?: string
}): string {
  const githubBase = stripTrailingSlashes(input.githubBaseUrl || 'https://github.com')
  const devBranch = input.devBranch?.trim() || 'dev'
  const poolBranch = input.poolBranch?.trim() || DEFAULT_DEPENDABOT_POOL_BRANCH
  const repoUrl = `${githubBase}/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}`
  const poolTreeUrl = `${repoUrl}/tree/${encodeUrlRefPath(poolBranch)}`
  const devTreeUrl = `${repoUrl}/tree/${encodeUrlRefPath(devBranch)}`
  const compareUrl = `${repoUrl}/compare/${encodeUrlRefPath(devBranch)}...${encodeUrlRefPath(poolBranch)}`
  const depsPromoteDocsUrl = 'https://docs.eggy.sh/cli/deps#promote'

  const summaryLines = [
    `Rolling dependency promotion from [\`${poolBranch}\`](${poolTreeUrl}) into [\`${devBranch}\`](${devTreeUrl}) ([compare diff](${compareUrl})).`,
    '',
    `- **Promotion mode:** \`${input.policy.mode}\` (\`${input.policy.schedule}\` on \`${input.policy.day}\` UTC, \`${input.policy.cooldownDays}-day\` Dependabot supply-chain cooldown).`,
    `- **CLI shortcut:** [\`eggy deps promote\`](${depsPromoteDocsUrl}).`,
  ]

  if (input.guard.hasSecurityAlert) {
    summaryLines.push(
      '',
      '> [!WARNING]',
      '> **Security Advisory Fast-Track:** One or more pooled commits address a security advisory/CVE. Review the diff and merge promptly.'
    )
  }

  if (input.guard.isEggyFirstPartyOnly) {
    summaryLines.push(
      '',
      '> [!TIP]',
      '> **Official Eggy First-Party Fast-Track:** All pooled commits originate exclusively from official `eggysh/*` / `@eggysh/*` stable releases (zero cooldown, zero pool soak delay).'
    )
  }

  if (input.guard.reasons.length > 0) {
    summaryLines.push(
      '',
      '> [!NOTE]',
      `> **Auto-merge guardrail hold:** \`${input.guard.reasons.join('`, `')}\` — awaiting explicit maintainer review before squash-merging into [\`${devBranch}\`](${devTreeUrl}).`
    )
  }

  const maxFiles = 20
  const displayedFiles = input.changedFiles.slice(0, maxFiles)
  if (displayedFiles.length > 0) {
    summaryLines.push('', '### Changed Files', '')
    for (const file of displayedFiles) {
      summaryLines.push(`- \`${file.filename}\``)
    }
    if (input.changedFiles.length > maxFiles) {
      summaryLines.push(`- _...and ${input.changedFiles.length - maxFiles} more file(s)_`)
    }
  }

  const baseDescription = buildPrDescription({
    issue: { number: input.issueNumber, title: DEFAULT_DEPENDABOT_POOL_ISSUE_TITLE },
    commits: input.commits,
    existingBody: summaryLines.join('\n'),
  })

  return `${baseDescription}\n\n${DEPENDABOT_ROLLING_PR_MARKER}`
}

export function resolveRepoEggyConfig(rawJson: string | null): ResolvedGitopsConfig {
  if (!rawJson || !rawJson.trim()) {
    const allowedTypes = [...DEFAULT_COMMIT_TYPES]
    const branchMatrix = buildBranchMatrix({ allowedTypes })
    return {
      mainBranch: branchMatrix.mainBranch,
      devBranch: branchMatrix.devBranch,
      releaseBranch: branchMatrix.releaseBranch,
      hotfixBranch: branchMatrix.hotfixBranch,
      branchMatrix,
      allowedTypes,
      syncFloatingTags: true,
      branchAuthorAssociations: new Set(DEFAULT_BRANCH_AUTHOR_ASSOCIATIONS),
      requiredChecks: [],
      dependabotMode: 'draft-pool',
      dependabotPoolBranch: null,
      dependabotPromote: resolveDependabotPromoteConfig(undefined),
    }
  }

  if (UTF8_ENCODER.encode(rawJson).byteLength > MAX_EGGY_CONFIG_BYTES) {
    throw new GitOpsError(`.github/eggy.json exceeds ${MAX_EGGY_CONFIG_BYTES} bytes limit.`)
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson, (key, value) =>
      key === '__proto__' || key === 'constructor' || key === 'prototype' ? undefined : value
    )
  } catch {
    throw new GitOpsError('Invalid JSON in .github/eggy.json.')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new GitOpsError('.github/eggy.json must be a JSON object.')
  }

  const cfg = parsed as Record<string, unknown>
  const allowedTypes = parseAllowedTypes(cfg.allowedTypes)
  const dependabotMode: DependabotPoolMode =
    cfg.dependabotMode === 'auto-merge'
      ? 'auto-merge'
      : cfg.dependabotMode === 'branch-pool'
        ? 'branch-pool'
        : 'draft-pool'
  const rawPoolBranch =
    dependabotMode === 'branch-pool'
      ? typeof cfg.dependabotPoolBranch === 'string' && cfg.dependabotPoolBranch.trim()
        ? cfg.dependabotPoolBranch
        : DEFAULT_DEPENDABOT_POOL_BRANCH
      : null
  const branchMatrix = buildBranchMatrix({
    mainBranch: typeof cfg.mainBranch === 'string' ? cfg.mainBranch : 'main',
    devBranch: typeof cfg.devBranch === 'string' ? cfg.devBranch : 'dev',
    releaseBranch: typeof cfg.releaseBranch === 'string' ? cfg.releaseBranch : 'release/v*',
    hotfixBranch:
      cfg.hotfixBranch === null
        ? null
        : typeof cfg.hotfixBranch === 'string'
          ? cfg.hotfixBranch
          : 'hotfix',
    dependabotPoolBranch: rawPoolBranch,
    mainAllowedSources: cfg.mainAllowedSources,
    mainAllowedPrefixes: cfg.mainAllowedPrefixes,
    devAllowedSources: cfg.devAllowedSources,
    devAllowedPrefixes: cfg.devAllowedPrefixes,
    hotfixAllowedPrefixes: cfg.hotfixAllowedPrefixes,
    devAllowedBots: cfg.devAllowedBots,
    branchMatrixJson: cfg.branchMatrix ? JSON.stringify(cfg.branchMatrix) : '',
    allowedTypes
  })

  const requiredChecks = Array.isArray(cfg.requiredChecks)
    ? cfg.requiredChecks.map((s) => String(s).trim()).filter(Boolean)
    : typeof cfg.requiredChecks === 'string'
      ? cfg.requiredChecks
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : []

  const botReviewer =
    typeof cfg.botReviewer === 'string' && cfg.botReviewer.trim() ? cfg.botReviewer.trim() : undefined
  const accountType =
    cfg.accountType === 'organization'
      ? 'organization'
      : cfg.accountType === 'personal'
        ? 'personal'
        : undefined
  const gitopsMode: GitopsEngineMode | undefined =
    cfg.gitopsMode === 'app' || cfg.gitopsMode === 'actions' || cfg.gitopsMode === 'unified-action'
      ? cfg.gitopsMode
      : undefined
  const devQueueLock: DevQueueLockMode | undefined =
    cfg.devQueueLock === 'all' || cfg.devQueueLock === 'ready-only' || cfg.devQueueLock === 'off'
      ? cfg.devQueueLock
      : accountType === 'organization'
        ? 'ready-only'
        : undefined
  const mergerObj =
    cfg.merger && typeof cfg.merger === 'object' && !Array.isArray(cfg.merger)
      ? (cfg.merger as { provider?: unknown })
      : null
  const autoMerge =
    typeof cfg.autoMerge === 'boolean'
      ? cfg.autoMerge
      : mergerObj?.provider === 'none' || mergerObj?.provider === 'mergify'
        ? false
        : true

  return {
    mainBranch: branchMatrix.mainBranch,
    devBranch: branchMatrix.devBranch,
    releaseBranch: branchMatrix.releaseBranch,
    hotfixBranch: branchMatrix.hotfixBranch,
    dependabotPoolBranch: branchMatrix.dependabotPoolBranch ?? null,
    branchMatrix,
    allowedTypes,
    syncFloatingTags: cfg.syncFloatingTags !== false,
    branchAuthorAssociations: parseAuthorAssociations(cfg.branchAuthorAssociations),
    requiredChecks,
    botReviewer,
    accountType,
    autoMerge,
    dependabotMode,
    dependabotPromote: resolveDependabotPromoteConfig(cfg.dependabotPromote),
    ...(gitopsMode ? { gitopsMode } : {}),
    ...(devQueueLock ? { devQueueLock } : {})
  }
}

function boundedBody(rawBody: unknown): string {
  const str = String(rawBody ?? '')
  return str.length > MAX_BODY_LENGTH ? str.slice(0, MAX_BODY_LENGTH) : str
}

export function parseSemver(raw: unknown): ParsedSemver | null {
  const text = String(raw ?? '').trim()
  if (text.length > 64) return null
  const match = text.match(SEMVER_RE)
  if (!match) return null
  return {
    version: `${match[1]}.${match[2]}.${match[3]}${match[4] ? `-${match[4]}.${match[5]}` : ''}`,
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prereleaseChannel: match[4] || null,
    prereleaseNumber: match[5] !== undefined ? Number(match[5]) : null
  }
}

export function compareSemver(a: string | ParsedSemver, b: string | ParsedSemver): number {
  const pa = typeof a === 'string' ? parseSemver(a) : a
  const pb = typeof b === 'string' ? parseSemver(b) : b
  if (!pa || !pb) {
    throw new GitOpsError(`Invalid SemVer comparison: '${String(a)}' vs '${String(b)}'.`)
  }

  for (const field of ['major', 'minor', 'patch'] as const) {
    if (pa[field] !== pb[field]) return pa[field] > pb[field] ? 1 : -1
  }

  if (!pa.prereleaseChannel && !pb.prereleaseChannel) return 0
  if (!pa.prereleaseChannel) return 1
  if (!pb.prereleaseChannel) return -1

  if (pa.prereleaseChannel !== pb.prereleaseChannel) {
    return pa.prereleaseChannel > pb.prereleaseChannel ? 1 : -1
  }
  if ((pa.prereleaseNumber ?? 0) !== (pb.prereleaseNumber ?? 0)) {
    return (pa.prereleaseNumber ?? 0) > (pb.prereleaseNumber ?? 0) ? 1 : -1
  }
  return 0
}

export function findLatestVersion(
  tagNames: ReadonlyArray<string | { name: string }>,
  options: { stableOnly?: boolean } = {}
): ParsedSemver | null {
  const parsed: ParsedSemver[] = []
  for (const raw of tagNames) {
    const text = String(typeof raw === 'string' ? raw : raw?.name ?? '').trim()
    if (!text.startsWith('v')) continue
    const sv = parseSemver(text.slice(1))
    if (!sv || `v${sv.version}` !== text) continue
    if (options.stableOnly && sv.prereleaseChannel) continue
    parsed.push(sv)
  }
  if (parsed.length === 0) return null
  parsed.sort((a, b) => compareSemver(b, a))
  return parsed[0]!
}

export function parseReleaseBranchVersion(
  rawBranch: unknown,
  releaseStem = 'release'
): { version: string; tag: string; semver: ParsedSemver } | null {
  const text = String(rawBranch ?? '').trim()
  const cleanStem = extractVersionedBranchStem(releaseStem, 'release-branch') ?? 'release'
  const prefix = `${cleanStem}/v`
  if (!text.startsWith(prefix)) return null
  const candidate = text.slice(prefix.length)
  const semver = parseSemver(candidate)
  if (!semver || `${prefix}${semver.version}` !== text) return null
  return { version: semver.version, tag: `v${semver.version}`, semver }
}

export function isReleaseStagingBranch(rawBranch: unknown, releaseStem = 'release'): boolean {
  return parseReleaseBranchVersion(rawBranch, releaseStem) !== null
}

export function parseHotfixBranchVersion(
  rawBranch: unknown,
  hotfixStem = 'hotfix'
): { version: string; tag: string; semver: ParsedSemver } | null {
  const text = String(rawBranch ?? '').trim()
  const cleanStem = extractVersionedBranchStem(hotfixStem, 'hotfix-branch')
  if (!cleanStem) return null
  const prefix = `${cleanStem}/v`
  if (!text.startsWith(prefix)) return null
  const candidate = text.slice(prefix.length)
  const semver = parseSemver(candidate)
  if (!semver || `${prefix}${semver.version}` !== text) return null
  return { version: semver.version, tag: `v${semver.version}`, semver }
}

export function isHotfixStagingBranch(rawBranch: unknown, hotfixStem = 'hotfix'): boolean {
  return parseHotfixBranchVersion(rawBranch, hotfixStem) !== null
}

export interface SemanticVersionCalculation {
  previousVersion: string | null
  previousTag: string | null
  nextVersion: string
  nextTag: string
  semver: ParsedSemver
  bump: 'initial' | 'initial-major' | 'major' | 'minor' | 'patch' | 'prerelease' | 'explicit'
  breakingNotes: string[]
  reason: string
}

export function calculateNextSemanticVersion(options: {
  existingTagNames?: ReadonlyArray<string | { name: string }>
  commits?: ReadonlyArray<{ sha?: string; message?: string }>
  forceBreaking?: boolean
  forceMinor?: boolean
  prereleaseChannel?: 'alpha' | 'beta' | 'rc' | null
  explicitVersion?: string | null
}): SemanticVersionCalculation {
  const {
    existingTagNames = [],
    commits = [],
    forceBreaking = false,
    forceMinor = false,
    prereleaseChannel = null,
    explicitVersion = null
  } = options

  const latest = findLatestVersion(existingTagNames)
  const previousVersion = latest ? latest.version : null
  const previousTag = latest ? `v${latest.version}` : null

  const breakingNotes: string[] = []
  let featCount = 0
  let fixCount = 0
  let otherCount = 0

  for (const c of commits) {
    const msg = boundedBody(c?.message).trim()
    if (!msg) continue
    const [firstLine = '', ...rest] = msg.split(/\r?\n/)
    for (const note of extractBreakingNotes(rest.join('\n'))) {
      if (!breakingNotes.includes(note)) breakingNotes.push(note)
    }
    const headerMatch = firstLine
      .trim()
      .match(/^([a-z][a-z0-9-]*)(?:\([^)]+\))?(!)?:\s*(.+)$/)
    if (headerMatch) {
      const [, cType, bang, subj] = headerMatch
      if (cType === 'release' || cType === 'merge') continue
      if (bang && subj && !breakingNotes.includes(subj.trim())) {
        breakingNotes.push(subj.trim())
      }
      if (cType === 'feat') featCount += 1
      else if (cType === 'fix') fixCount += 1
      else otherCount += 1
    } else {
      otherCount += 1
    }
  }

  if (explicitVersion && String(explicitVersion).trim()) {
    const parsedExplicit = parseSemver(String(explicitVersion).trim())
    if (!parsedExplicit) {
      throw new GitOpsError(
        `Invalid explicit SemVer version '${explicitVersion}'. Expected 'v<major>.<minor>.<patch>' (or '-alpha.N' / '-beta.N' / '-rc.N').`
      )
    }
    if (latest && compareSemver(parsedExplicit, latest) <= 0) {
      throw new GitOpsError(
        `Explicit release version v${parsedExplicit.version} must be strictly higher than latest tag v${latest.version}.`
      )
    }
    if (forceBreaking && breakingNotes.length === 0) {
      breakingNotes.push(`Major breaking release v${parsedExplicit.version}`)
    }
    return {
      previousVersion,
      previousTag,
      nextVersion: parsedExplicit.version,
      nextTag: `v${parsedExplicit.version}`,
      semver: parsedExplicit,
      bump: 'explicit',
      breakingNotes,
      reason: `explicit version override (v${parsedExplicit.version})`
    }
  }

  const isBreaking = Boolean(forceBreaking) || breakingNotes.length > 0
  const hasFeat = Boolean(forceMinor) || featCount > 0

  let nextVersionStr: string
  let bump: SemanticVersionCalculation['bump']
  let reason: string

  if (!latest) {
    if (prereleaseChannel) {
      nextVersionStr = isBreaking
        ? `1.0.0-${prereleaseChannel}.0`
        : `0.1.0-${prereleaseChannel}.0`
      bump = 'prerelease'
      reason = `initial ${prereleaseChannel} pre-release`
    } else if (isBreaking) {
      nextVersionStr = '1.0.0'
      bump = 'initial-major'
      reason = forceBreaking
        ? 'initial major release (--breaking flag)'
        : 'initial major release (breaking change commit)'
    } else {
      nextVersionStr = '0.1.0'
      bump = 'initial'
      reason = 'initial release (no existing SemVer tags)'
    }
  } else if (prereleaseChannel) {
    if (latest.prereleaseChannel === prereleaseChannel) {
      nextVersionStr = `${latest.major}.${latest.minor}.${latest.patch}-${prereleaseChannel}.${(latest.prereleaseNumber ?? 0) + 1}`
    } else if (isBreaking) {
      nextVersionStr = `${latest.major + 1}.0.0-${prereleaseChannel}.0`
    } else if (hasFeat) {
      nextVersionStr = `${latest.major}.${latest.minor + 1}.0-${prereleaseChannel}.0`
    } else {
      nextVersionStr = `${latest.major}.${latest.minor}.${latest.patch + 1}-${prereleaseChannel}.0`
    }
    bump = 'prerelease'
    reason = `${prereleaseChannel} pre-release bump from v${latest.version}`
  } else if (latest.prereleaseChannel) {
    if (isBreaking && latest.major === 0) {
      nextVersionStr = '1.0.0'
      bump = 'major'
      reason = `major breaking promotion from v${latest.version}`
    } else if (isBreaking && !(latest.minor === 0 && latest.patch === 0)) {
      nextVersionStr = `${latest.major + 1}.0.0`
      bump = 'major'
      reason = `major breaking bump from v${latest.version}`
    } else {
      nextVersionStr = `${latest.major}.${latest.minor}.${latest.patch}`
      bump = isBreaking ? 'major' : hasFeat ? 'minor' : 'patch'
      reason = `graduating pre-release v${latest.version} to stable`
    }
  } else if (isBreaking) {
    nextVersionStr = `${latest.major + 1}.0.0`
    bump = 'major'
    reason = forceBreaking
      ? `major bump (--breaking flag from v${latest.version})`
      : `major bump (${breakingNotes.length} breaking change${breakingNotes.length === 1 ? '' : 's'} since v${latest.version})`
  } else if (hasFeat) {
    nextVersionStr = `${latest.major}.${latest.minor + 1}.0`
    bump = 'minor'
    reason = forceMinor
      ? `minor bump (--minor flag from v${latest.version})`
      : `minor bump (${featCount} feat commit${featCount === 1 ? '' : 's'} since v${latest.version})`
  } else {
    nextVersionStr = `${latest.major}.${latest.minor}.${latest.patch + 1}`
    bump = 'patch'
    reason =
      fixCount > 0
        ? `patch bump (${fixCount} fix commit${fixCount === 1 ? '' : 's'} since v${latest.version})`
        : `patch bump (${otherCount || 1} maintenance/chore/docs commit${(otherCount || 1) === 1 ? '' : 's'} since v${latest.version})`
  }

  const nextSemver = parseSemver(nextVersionStr)!
  if (forceBreaking && breakingNotes.length === 0) {
    breakingNotes.push(`Major version release v${nextSemver.version}`)
  }

  return {
    previousVersion,
    previousTag,
    nextVersion: nextSemver.version,
    nextTag: `v${nextSemver.version}`,
    semver: nextSemver,
    bump,
    breakingNotes,
    reason
  }
}

export function suggestNextPatchVersion(latest: string | ParsedSemver | null): string {
  const sv = typeof latest === 'string' ? parseSemver(latest) : latest
  if (!sv) return '0.1.0'
  if (sv.prereleaseChannel) {
    return `${sv.major}.${sv.minor}.${sv.patch}-${sv.prereleaseChannel}.${(sv.prereleaseNumber ?? 0) + 1}`
  }
  return `${sv.major}.${sv.minor}.${sv.patch + 1}`
}

export function toBranchSlug(description: unknown): string {
  const raw = String(description ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
  let start = 0
  let end = raw.length
  while (start < end && raw.charCodeAt(start) === 45) start += 1
  while (end > start && raw.charCodeAt(end - 1) === 45) end -= 1
  const bounded = raw.slice(start, end).slice(0, 56)
  let bEnd = bounded.length
  while (bEnd > 0 && bounded.charCodeAt(bEnd - 1) === 45) bEnd -= 1
  const slug = bounded.slice(0, bEnd)
  return slug || 'task'
}

export function parseIssueOrPrTitle(
  rawTitle: unknown,
  allowedTypes: readonly string[] = DEFAULT_COMMIT_TYPES
): ParsedIssueOrPrTitle {
  const title = String(rawTitle ?? '').trim()
  if (!title || title.length > MAX_TITLE_LENGTH) {
    throw new GitOpsError(`Issue/PR title must be between 1 and ${MAX_TITLE_LENGTH} characters.`)
  }

  const safeTypes = allowedTypes.filter((t) => VALID_TYPE_TOKEN_RE.test(t) && t !== 'release')
  const types = safeTypes.length > 0 ? safeTypes : [...DEFAULT_COMMIT_TYPES]

  const releaseMatch = title.match(RELEASE_TITLE_RE)
  if (releaseMatch?.[1]) {
    const semver = parseSemver(releaseMatch[1])!
    return {
      kind: 'release',
      title,
      version: semver.version,
      tag: `v${semver.version}`,
      semver
    }
  }

  const workRe = new RegExp(`^(${types.join('|')})(?:\\(([a-z0-9._-]{1,32})\\))?(!)?: ([^\\s].*)$`)
  const workMatch = title.match(workRe)
  if (workMatch) {
    const [, type, scope, bang, description] = workMatch
    const cleanDesc = description!.trim()
    const typePrefix = bang ? `${type!}-breaking` : type!
    return {
      kind: 'work',
      title,
      type: type!,
      scope: scope || null,
      breaking: Boolean(bang),
      description: cleanDesc,
      branchName: scope
        ? `${typePrefix}/${toBranchSlug(scope)}/${toBranchSlug(cleanDesc)}`
        : `${typePrefix}/${toBranchSlug(cleanDesc)}`
    }
  }

  throw new GitOpsError(
    `Invalid title "${title}". Regular titles must start with a Conventional Commit prefix (${types.join(', ')}) — e.g. "chore: update md files" — and release titles must use "release: v<major>.<minor>.<patch>" (e.g. "release: v1.0.0").`
  )
}

export function parseReleaseCommitSubject(
  rawSubject: unknown,
  mainBranch = 'main'
): { version: string; tag: string; semver: ParsedSemver } {
  const subject = String(rawSubject ?? '').trim()
  if (!subject || subject.length > MAX_TITLE_LENGTH) {
    throw new GitOpsError(`Invalid release commit subject length on '${mainBranch}'.`)
  }
  const match = subject.match(RELEASE_COMMIT_SUBJECT_RE)
  if (!match?.[1]) {
    throw new GitOpsError(
      `HEAD commit on '${mainBranch}' must follow "release: v<version>" (got "${subject}").`
    )
  }
  const semver = parseSemver(match[1])!
  return { version: semver.version, tag: `v${semver.version}`, semver }
}

export function stripHtmlComments(text: unknown): string {
  let current = boundedBody(text)
  while (true) {
    const start = current.indexOf('<!--')
    if (start === -1) break
    const endStd = current.indexOf('-->', start + 4)
    const endBang = current.indexOf('--!>', start + 4)
    let endIdx = -1
    let endLen = 0
    if (endStd !== -1 && (endBang === -1 || endStd < endBang)) {
      endIdx = endStd
      endLen = 3
    } else if (endBang !== -1) {
      endIdx = endBang
      endLen = 4
    }
    if (endIdx === -1) {
      current = current.slice(0, start)
      break
    }
    current = current.slice(0, start) + current.slice(endIdx + endLen)
  }
  return current
}

export function extractLinkedIssueNumbers(rawBody: unknown): number[] {
  const clean = stripHtmlComments(rawBody)
  const fromIssuesBlock = new Set<number>()

  const lines = clean.split(/\r?\n/)
  let inIssuesBlock = false
  for (const line of lines) {
    const trimmed = line.trim()
    if (/^issues\s*:/i.test(trimmed)) {
      inIssuesBlock = true
      for (const m of trimmed.matchAll(/#(\d+)\b/g)) fromIssuesBlock.add(Number(m[1]))
      continue
    }
    if (inIssuesBlock) {
      if (/^(?:commits?|release\s+notes?|summary|---+|##+\s)/i.test(trimmed)) {
        inIssuesBlock = false
        continue
      }
      if (trimmed === '') {
        if (fromIssuesBlock.size > 0) inIssuesBlock = false
        continue
      }
      if (!/^[-*]\s/.test(trimmed)) {
        inIssuesBlock = false
        continue
      }
      for (const m of trimmed.matchAll(/#(\d+)\b/g)) fromIssuesBlock.add(Number(m[1]))
    }
  }

  if (fromIssuesBlock.size > 0) {
    return [...fromIssuesBlock]
  }

  const fromKeywords = new Set<number>()
  for (const match of clean.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)\b/gi)) {
    fromKeywords.add(Number(match[1]))
  }
  return [...fromKeywords]
}

export function extractReleaseSummary(
  rawBody: unknown,
  options: { stripBreakingLines?: boolean } = {}
): string {
  const clean = stripHtmlComments(rawBody)
  const lines = clean.split(/\r?\n/)
  const kept: string[] = []
  let skippingListBlock = false
  let sawListItem = false

  for (const line of lines) {
    const trimmed = line.trim()

    if (/^\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s*(?:#\d+)?\s*$/i.test(trimmed)) {
      continue
    }
    if (options.stripBreakingLines && /^BREAKING[ -]CHANGES?\s*:/i.test(trimmed)) {
      continue
    }
    if (/^(?:issues?|commits?)\s*:/i.test(trimmed)) {
      skippingListBlock = true
      sawListItem = false
      continue
    }
    if (skippingListBlock) {
      if (/^[-*]\s/.test(trimmed)) {
        sawListItem = true
        continue
      }
      if (trimmed === '' && !sawListItem) {
        continue
      }
      skippingListBlock = false
      sawListItem = false
      if (trimmed === '') continue
    }
    if (/^release\s+notes?\s*:\s*$/i.test(trimmed) || /^##+\s*release\s+notes?\s*$/i.test(trimmed)) {
      continue
    }
    const inlineMatch = trimmed.match(/^release\s+notes?\s*:\s*(.+)$/i)
    if (inlineMatch?.[1]) {
      kept.push(inlineMatch[1].trim())
      continue
    }
    kept.push(line)
  }

  return kept.join('\n').trim()
}

export function extractBreakingNotes(text: unknown): string[] {
  const clean = stripHtmlComments(text)
  const notes: string[] = []
  for (const line of clean.split(/\r?\n/)) {
    const m = line.trim().match(/^BREAKING[ -]CHANGES?\s*:\s*(.+)$/)
    if (m?.[1]) notes.push(m[1].trim())
  }
  return notes
}

export function hasBreakingChangeMarker(text: unknown): boolean {
  return extractBreakingNotes(text).length > 0
}

export function hasBreakingCommit(commits: ReadonlyArray<{ message?: string }>): boolean {
  return commits.some(
    ({ message }) =>
      /^[a-z][a-z0-9-]*(?:\([^)]+\))?!:/m.test(boundedBody(message)) ||
      hasBreakingChangeMarker(message)
  )
}

function singleLine(text: unknown): string {
  return String(text ?? '')
    .replace(/<!--/g, '< !--')
    .replace(/--!?>/g, '-- >')
    .replace(/[\r\n]+/g, ' ')
    .trim()
}

const PRESERVED_EGGY_HTML_MARKERS_RE =
  /<!--\s*(?:eggy-sync-meta\s*:[^\n>]*?|eggy-tier3-parked-alert)\s*-->/gi

export function buildPrDescription(options: {
  issue: { number: number; title: string } | null
  commits?: ReadonlyArray<{ sha: string; message: string }>
  existingBody?: string
  isRelease?: boolean
}): string {
  const { issue, commits = [], existingBody = '' } = options
  const preservedMarkers: string[] = []
  for (const match of boundedBody(existingBody).matchAll(PRESERVED_EGGY_HTML_MARKERS_RE)) {
    const marker = match[0].trim()
    if (marker && !preservedMarkers.includes(marker)) preservedMarkers.push(marker)
  }
  const breakingSet: string[] = []
  for (const note of extractBreakingNotes(existingBody)) {
    const cleanNote = singleLine(note)
    if (cleanNote && !breakingSet.includes(cleanNote)) breakingSet.push(cleanNote)
  }
  if (issue?.title) {
    const bangIdx = issue.title.indexOf('!: ')
    if (bangIdx > 0) {
      const issueBreaking = singleLine(issue.title.slice(bangIdx + 3))
      if (issueBreaking && !breakingSet.includes(issueBreaking)) breakingSet.push(issueBreaking)
    }
  }
  for (const c of commits) {
    const rawMsg = boundedBody(c?.message).trim()
    if (!rawMsg) continue
    const [firstLine = '', ...rest] = rawMsg.split(/\r?\n/)
    const bangMatch = firstLine.trim().match(/^[a-z][a-z0-9-]*(?:\([^)]+\))?!:\s*(.+)$/)
    if (bangMatch?.[1]) {
      const subj = singleLine(bangMatch[1])
      if (subj && !breakingSet.includes(subj)) breakingSet.push(subj)
    }
    for (const note of extractBreakingNotes(rest.join('\n'))) {
      const cleanNote = singleLine(note)
      if (cleanNote && !breakingSet.includes(cleanNote)) breakingSet.push(cleanNote)
    }
  }

  const topSections: string[] = []
  if (breakingSet.length > 0) {
    topSections.push(breakingSet.map((n) => `BREAKING CHANGE: ${n}`).join('\n'))
  }

  const extraNotes = extractReleaseSummary(existingBody, { stripBreakingLines: true })
  if (extraNotes) {
    topSections.push(extraNotes)
  }

  const metaSections: string[] = []
  if (issue && typeof issue.number === 'number' && issue.title) {
    metaSections.push(`issues:\n- ${singleLine(issue.title)} (#${issue.number})`)
  }

  const commitLines = commits
    .filter((c) => c && typeof c.sha === 'string' && c.sha.length >= 7)
    .map((c) => {
      const subject = singleLine(String(c.message || '').split(/\r?\n/)[0]) || 'commit'
      return `- ${subject} (${c.sha.slice(0, 7)})`
    })

  if (commitLines.length > 0) {
    metaSections.push(`commits:\n${commitLines.join('\n')}`)
  }

  return [...topSections, ...metaSections, ...preservedMarkers].filter(Boolean).join('\n\n')
}

function matchesAnyPrefix(branchName: string, prefixes: readonly string[]): boolean {
  const value = String(branchName ?? '').trim()
  return prefixes.some((prefix) => value.startsWith(prefix) && value.length > prefix.length)
}

export function doesWorkBranchMatchParsedTitle(
  headRef: string,
  parsedTitle: Extract<ParsedIssueOrPrTitle, { kind: 'work' }>,
  linkedIssueNumber?: number | null
): boolean {
  const cleanHead = String(headRef ?? '').trim()
  if (!cleanHead) return false
  if (cleanHead === parsedTitle.branchName) return true
  if (
    typeof linkedIssueNumber === 'number' &&
    Number.isSafeInteger(linkedIssueNumber) &&
    linkedIssueNumber >= 1 &&
    cleanHead === `${parsedTitle.branchName}-${linkedIssueNumber}`
  ) {
    return true
  }
  return false
}

export function resolveTargetBranchRule(
  matrix: BranchMatrix,
  baseRef: string
): TargetBranchRule | undefined {
  const releaseStem = matrix.releaseBranch || 'release'
  // Strict Eggy SOP invariant: evaluate `release/*` and `hotfix/*` BEFORE any custom matrix overrides
  // so `branchMatrixJson` can never widen staging or hotfix branches beyond non-breaking `fix/` only,
  // and reject malformed `<stem>/<non-semver>` targets (e.g. `release/foo`, `release/0.2.0`, `hotfix/foo`).
  if (baseRef.startsWith(`${releaseStem}/`)) {
    if (!isReleaseStagingBranch(baseRef, releaseStem)) {
      return undefined
    }
    return {
      kind: 'hotfix',
      allowedSources: [],
      allowedPrefixes: [...DEFAULT_RELEASE_BRANCH_ALLOWED_PREFIXES],
      allowedBots: [],
      sameRepoForSources: true
    }
  }
  if (matrix.hotfixBranch && baseRef.startsWith(`${matrix.hotfixBranch}/`)) {
    if (!isHotfixStagingBranch(baseRef, matrix.hotfixBranch)) {
      return undefined
    }
    return {
      kind: 'hotfix',
      allowedSources: [],
      allowedPrefixes: [...DEFAULT_HOTFIX_ALLOWED_PREFIXES],
      allowedBots: [],
      sameRepoForSources: true
    }
  }
  const direct = matrix.targets.get(baseRef)
  if (direct) {
    if (direct.kind === 'hotfix') {
      return {
        kind: 'hotfix',
        allowedSources: [],
        allowedPrefixes: [...DEFAULT_HOTFIX_ALLOWED_PREFIXES],
        allowedBots: [],
        sameRepoForSources: true
      }
    }
    return direct
  }
  return undefined
}

export function validatePullRequest(options: {
  prTitle: string
  prBody: string
  baseRef: string
  headRef: string
  mainBranch?: string
  devBranch?: string
  releaseBranch?: string | null
  hotfixBranch?: string | null
  dependabotPoolBranch?: string | null
  allowedTypes?: readonly string[]
  branchMatrix?: BranchMatrix | null
  isSameRepo?: boolean
  authorLogin?: string
  authorType?: string
  linkedIssues?: LinkedIssueRef[]
  existingTagNames?: ReadonlyArray<string | { name: string }>
  allowedIssueAuthorAssociations?: Set<string> | null
}): {
  ok: boolean
  errors: string[]
  parsedTitle: ParsedIssueOrPrTitle | null
  isTrustedBot?: boolean
} {
  const {
    prTitle,
    prBody,
    baseRef,
    headRef,
    mainBranch = 'main',
    devBranch = 'dev',
    releaseBranch = 'release/v*',
    hotfixBranch = 'hotfix',
    dependabotPoolBranch = null,
    allowedTypes = DEFAULT_COMMIT_TYPES,
    branchMatrix = null,
    isSameRepo = true,
    authorLogin = '',
    authorType = '',
    linkedIssues = [],
    existingTagNames = [],
    allowedIssueAuthorAssociations = null
  } = options

  const errors: string[] = []
  const title = String(prTitle ?? '').trim()
  const matrix =
    branchMatrix ||
    buildBranchMatrix({
      mainBranch,
      devBranch,
      releaseBranch,
      hotfixBranch,
      dependabotPoolBranch,
      allowedTypes
    })
  const releaseStem =
    matrix.releaseBranch || extractVersionedBranchStem(releaseBranch, 'release-branch') || 'release'

  const targetRule = resolveTargetBranchRule(matrix, baseRef)
  if (!targetRule) {
    const allowedTargets = [
      ...[...matrix.targets.keys()].map((b) => `'${b}'`),
      ...(matrix.hotfixBranch ? [`'${matrix.hotfixBranch}/v<semver>'`] : []),
      `'${releaseStem}/v<semver>'`
    ].join(', ')
    errors.push(`Pull Requests may only target ${allowedTargets} (got '${baseRef}').`)
    return { ok: false, errors, parsedTitle: null }
  }

  const matchedBot = matchTrustedBotRule({
    headRef,
    authorLogin,
    authorType,
    isSameRepo,
    botRules: targetRule.allowedBots
  })
  if (matchedBot) {
    if (!title || title.length > MAX_TITLE_LENGTH) {
      errors.push(`Bot Pull Request title must be between 1 and ${MAX_TITLE_LENGTH} characters.`)
    } else if (RELEASE_TITLE_RE.test(title) && targetRule.kind !== 'release') {
      errors.push(`Bot Pull Request targeting '${baseRef}' must not use a 'release: v...' title.`)
    }
    return { ok: errors.length === 0, errors, parsedTitle: null, isTrustedBot: true }
  }

  const isExactAllowedIntegrationSource =
    targetRule.kind === 'integration' && targetRule.allowedSources.includes(headRef)
  if (isExactAllowedIntegrationSource) {
    if (targetRule.sameRepoForSources && !isSameRepo) {
      errors.push(
        `Pull Requests from '${headRef}' into '${baseRef}' must originate from the same repository, not a fork.`
      )
      return { ok: false, errors, parsedTitle: null }
    }
    if (linkedIssues.length > 1) {
      errors.push(
        `1 Pull Request may link at most 1 Issue (found ${linkedIssues.length}: ${linkedIssues.map((i) => `#${i.number}`).join(', ')}).`
      )
    } else if (linkedIssues.length === 1) {
      const issue = linkedIssues[0]!
      if (issue.isPullRequest) {
        errors.push(`#${issue.number} is a Pull Request, not an Issue.`)
      } else if (String(issue.title).trim() !== title) {
        errors.push(
          `Pull Request title "${title}" must match Issue #${issue.number} title "${String(issue.title).trim()}" (1 PR = 1 Issue).`
        )
      }
    }
    if (!title || title.length > MAX_TITLE_LENGTH) {
      errors.push(`Pull Request title must be between 1 and ${MAX_TITLE_LENGTH} characters.`)
    }
    return {
      ok: errors.length === 0,
      errors,
      parsedTitle: null,
      ...(String(authorType).trim() === 'Bot' ? { isTrustedBot: true } : {})
    }
  }

  const isPoolPromotionTarget =
    Boolean(matrix.dependabotPoolBranch) &&
    headRef === matrix.dependabotPoolBranch &&
    matrix.devCandidates.includes(baseRef)
  if (isPoolPromotionTarget && !isSameRepo) {
    errors.push(
      `Pull Requests from '${headRef}' into '${baseRef}' must originate from the same repository, not a fork.`
    )
    return { ok: false, errors, parsedTitle: null }
  }
  const isValidDependabotPoolPromotion =
    isPoolPromotionTarget && isSameRepo && title === DEFAULT_DEPENDABOT_POOL_ISSUE_TITLE

  const isTrustedSystemSyncBot =
    isSystemMainToDevSyncPr({
      headRef,
      baseRef,
      isSameRepo: Boolean(isSameRepo),
      mainBranch: matrix.mainBranch,
      devCandidates: matrix.devCandidates
    }) &&
    SYSTEM_SYNC_TRUSTED_BOT_LOGINS.has(String(authorLogin ?? '').trim().toLowerCase())

  if (String(authorType).trim() === 'Bot' && !matchedBot && !isTrustedSystemSyncBot) {
    errors.push(`Bot '${authorLogin}' from branch '${headRef}' is not permitted to target '${baseRef}'.`)
    return { ok: false, errors, parsedTitle: null }
  }

  let parsedTitle: ParsedIssueOrPrTitle | null = null
  try {
    parsedTitle = parseIssueOrPrTitle(title, allowedTypes)
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err))
  }

  if (linkedIssues.length === 0) {
    errors.push(
      'Every Pull Request must link to 1 relevant Issue (e.g. `Closes #12` or `issues:\\n- <issue-title> (#12)`).'
    )
  } else if (linkedIssues.length > 1) {
    errors.push(
      `1 Pull Request must link to exactly 1 Issue (found ${linkedIssues.length}: ${linkedIssues.map((i) => `#${i.number}`).join(', ')}).`
    )
  } else {
    const issue = linkedIssues[0]!
    if (issue.isPullRequest) {
      errors.push(`#${issue.number} is a Pull Request, not an Issue. Link the relevant Issue instead.`)
    } else {
      if (issue.state && String(issue.state).trim().toLowerCase() !== 'open') {
        errors.push(
          `Issue #${issue.number} is already ${issue.state}. Open a new Issue or reopen #${issue.number} to satisfy 1 Issue = 1 PR.`
        )
      }
      if (String(issue.title).trim() !== title) {
        errors.push(
          `Pull Request title "${title}" must match Issue #${issue.number} title "${String(issue.title).trim()}" (1 PR = 1 Issue).`
        )
      }
    }
  }

  const sourceMatched =
    (targetRule.allowedSources.includes(headRef) || isValidDependabotPoolPromotion) &&
    (!targetRule.sameRepoForSources || isSameRepo)
  const prefixMatched =
    matchesAnyPrefix(headRef, targetRule.allowedPrefixes) &&
    (!targetRule.sameRepoForSources ||
      (targetRule.kind !== 'release' && targetRule.kind !== 'hotfix') ||
      isSameRepo)

  if (!sourceMatched && !prefixMatched) {
    const allowedDesc = [
      ...targetRule.allowedSources.map((s) => `'${s}'`),
      ...targetRule.allowedPrefixes.map((p) => `'${p}*'`),
      ...targetRule.allowedBots.map((b) => (b.actor ? `${b.actor} ('${b.prefix}*')` : `'${b.prefix}*'`))
    ].join(', ')
    errors.push(
      `Branch '${baseRef}' only accepts Pull Requests from ${allowedDesc || 'configured sources'} (got '${headRef}'${!isSameRepo ? ' from fork' : ''}).`
    )
  }

  if (targetRule.kind === 'release') {
    if (parsedTitle && parsedTitle.kind !== 'release') {
      errors.push(
        `Pull Requests targeting '${baseRef}' must be named "release: v<version>" (e.g. "release: v1.0.0").`
      )
    }

    if (headRef.startsWith(`${releaseStem}/`)) {
      const branchRel = parseReleaseBranchVersion(headRef, releaseStem)
      if (!branchRel) {
        errors.push(
          `Release branch '${headRef}' must follow "${releaseStem}/v<major>.<minor>.<patch>" (e.g. "${releaseStem}/v0.1.0").`
        )
      } else if (parsedTitle && parsedTitle.kind === 'release' && branchRel.tag !== parsedTitle.tag) {
        errors.push(
          `Release branch '${headRef}' must match Pull Request version '${parsedTitle.tag}' (expected branch '${releaseStem}/${parsedTitle.tag}').`
        )
      }
    } else if (matrix.hotfixBranch && headRef.startsWith(`${matrix.hotfixBranch}/`)) {
      const branchHf = parseHotfixBranchVersion(headRef, matrix.hotfixBranch)
      if (!branchHf) {
        errors.push(
          `Hotfix branch '${headRef}' must follow "${matrix.hotfixBranch}/v<major>.<minor>.<patch>" (e.g. "${matrix.hotfixBranch}/v0.1.1").`
        )
      } else if (parsedTitle && parsedTitle.kind === 'release' && branchHf.tag !== parsedTitle.tag) {
        errors.push(
          `Hotfix branch '${headRef}' must match Pull Request version '${parsedTitle.tag}' (expected branch '${matrix.hotfixBranch}/${parsedTitle.tag}').`
        )
      }
    }

    if (
      linkedIssues.length === 1 &&
      !linkedIssues[0]!.isPullRequest &&
      allowedIssueAuthorAssociations &&
      !allowedIssueAuthorAssociations.has('*') &&
      linkedIssues[0]!.authorAssociation &&
      !allowedIssueAuthorAssociations.has(String(linkedIssues[0]!.authorAssociation).trim().toUpperCase())
    ) {
      errors.push(
        `Release Pull Request cannot link Issue #${linkedIssues[0]!.number} opened by untrusted author association '${linkedIssues[0]!.authorAssociation}'.`
      )
    }

    if (parsedTitle && parsedTitle.kind === 'release') {
      const latest = findLatestVersion(existingTagNames)
      if (latest && compareSemver(parsedTitle.semver, latest) <= 0) {
        const nextSuggested = suggestNextPatchVersion(latest)
        errors.push(
          `Release version v${parsedTitle.version} must be strictly higher than existing release v${latest.version}. Please rename this Pull Request (and its linked Issue) to a higher version such as "release: v${nextSuggested}".`
        )
      }

      if (latest && parsedTitle.semver.major > latest.major && !hasBreakingChangeMarker(prBody)) {
        errors.push(
          `Release v${parsedTitle.version} increments the MAJOR version from v${latest.version}; you must include "BREAKING CHANGE: <explanation>" at the top of the Pull Request description.`
        )
      }
    }
  } else if (targetRule.kind === 'hotfix') {
    const hotfixCommitTypes = targetRule.allowedPrefixes
      .map((p) => p.slice(0, -1))
      .filter((t) => allowedTypes.includes(t))
    if (parsedTitle && parsedTitle.kind !== 'work') {
      errors.push(`Pull Requests targeting '${baseRef}' must use a 'fix: ...' commit title, not "${title}".`)
    } else if (parsedTitle && parsedTitle.kind === 'work') {
      if (parsedTitle.breaking && !targetRule.allowedPrefixes.includes(`${parsedTitle.type}-breaking/`)) {
        errors.push(
          `Pull Requests targeting '${baseRef}' must not introduce breaking changes ("${title}"). Ship breaking changes via '${devBranch}' and a new major release instead.`
        )
      } else if (hotfixCommitTypes.length > 0 && !hotfixCommitTypes.includes(parsedTitle.type)) {
        errors.push(
          `Pull Requests targeting '${baseRef}' must use ${hotfixCommitTypes.map((t) => `'${t}: ...'`).join(' or ')} (got "${title}").`
        )
      } else if (
        !sourceMatched &&
        prefixMatched &&
        !(
          headRef.startsWith(`${parsedTitle.type}/`) ||
          (parsedTitle.breaking && headRef.startsWith(`${parsedTitle.type}-breaking/`))
        )
      ) {
        const expectedHotfixPrefix = parsedTitle.breaking
          ? `${parsedTitle.type}-breaking/`
          : `${parsedTitle.type}/`
        errors.push(
          `Branch '${headRef}' must match commit type '${parsedTitle.type}${parsedTitle.breaking ? '!' : ''}:' (expected prefix '${expectedHotfixPrefix}').`
        )
      } else if (!sourceMatched && prefixMatched) {
        const linkedIssueNum =
          linkedIssues.length === 1 && !linkedIssues[0]!.isPullRequest
            ? linkedIssues[0]!.number
            : null
        if (!doesWorkBranchMatchParsedTitle(headRef, parsedTitle, linkedIssueNum)) {
          errors.push(
            `Branch '${headRef}' must match Issue/Pull Request title "${title}" 1:1 (expected branch '${parsedTitle.branchName}').`
          )
        }
      }
    }
  } else if (targetRule.kind === 'integration') {
    if (parsedTitle && parsedTitle.kind === 'release') {
      errors.push(
        `Pull Requests targeting '${baseRef}' must use a Conventional Commit title (e.g. "feat: ..."), not "${title}".`
      )
    } else if (parsedTitle && parsedTitle.kind === 'work' && !sourceMatched && prefixMatched) {
      const typedPrefixes = targetRule.allowedPrefixes.filter((p) =>
        allowedTypes.includes(p.slice(0, -1))
      )
      if (typedPrefixes.length > 0) {
        const expectedPrefix = `${parsedTitle.type}/`
        const breakingPrefix = `${parsedTitle.type}-breaking/`
        const isSystemSyncBranch =
          Boolean(isSameRepo) &&
          (baseRef === matrix.devBranch || matrix.devCandidates.includes(baseRef)) &&
          isSystemMainToDevSyncBranch(headRef, matrix.mainBranch) &&
          parsedTitle.type === 'chore'
        if (!targetRule.allowedPrefixes.includes(expectedPrefix)) {
          errors.push(
            `Pull Requests targeting '${baseRef}' must use ${typedPrefixes.map((p) => `'${p.slice(0, -1)}: ...'`).join(', ')} (got "${title}").`
          )
        } else if (
          !(
            headRef.startsWith(expectedPrefix) ||
            (parsedTitle.breaking && headRef.startsWith(breakingPrefix))
          )
        ) {
          errors.push(
            `Branch '${headRef}' must match commit type '${parsedTitle.type}${parsedTitle.breaking ? '!' : ''}:' (expected prefix '${parsedTitle.breaking ? breakingPrefix : expectedPrefix}').`
          )
        } else if (!isSystemSyncBranch) {
          const linkedIssueNum =
            linkedIssues.length === 1 && !linkedIssues[0]!.isPullRequest
              ? linkedIssues[0]!.number
              : null
          if (!doesWorkBranchMatchParsedTitle(headRef, parsedTitle, linkedIssueNum)) {
            errors.push(
              `Branch '${headRef}' must match Issue/Pull Request title "${title}" 1:1 (expected branch '${parsedTitle.branchName}').`
            )
          }
        }
      }
    }
  }

  return { ok: errors.length === 0, errors, parsedTitle }
}

function linkifySubject(subject: string, repoWebUrl: string): string {
  return subject.replace(/#(\d+)\b/g, `[#$1](${repoWebUrl}/issues/$1)`)
}

export function generateChangelogMarkdown(options: {
  version: string
  previousTag?: string | null
  currentTag: string
  repoWebUrl: string
  dateIso?: string
  commits?: ReadonlyArray<{ sha?: string; hash?: string; message?: string }>
  headBody?: string
}): string {
  const {
    version,
    previousTag = null,
    currentTag,
    repoWebUrl,
    dateIso = new Date().toISOString().slice(0, 10),
    commits = [],
    headBody = ''
  } = options

  const datePart = String(dateIso).slice(0, 10)
  const headingTitle = previousTag
    ? `[${version}](${repoWebUrl}/compare/${previousTag}...${currentTag})`
    : version
  const sections = new Map<string, string[]>(TYPE_SECTIONS.map(([type]) => [type, []]))
  const otherSection: string[] = []
  const breakingItems = [...extractBreakingNotes(headBody)]

  for (const item of commits) {
    const hash = String(item.hash || item.sha || '').trim()
    const shortHash = hash.slice(0, 7)
    const fullMessage = boundedBody(item.message).trim()
    if (!fullMessage) continue

    const [firstLine, ...restLines] = fullMessage.split(/\r?\n/)
    const bodyText = restLines.join('\n')
    for (const note of extractBreakingNotes(bodyText)) {
      if (!breakingItems.includes(note)) breakingItems.push(note)
    }

    const m = firstLine!.trim().match(/^([a-z][a-z0-9-]*)(?:\(([^)]+)\))?(!)?:\s*(.+)$/)
    if (!m) continue
    const [, type, scope, bang, rawSubject] = m
    if (type === 'release' || type === 'merge') continue

    const cleanSubj = rawSubject!.trim()
    const subject = linkifySubject(cleanSubj, repoWebUrl)
    if (bang && !breakingItems.includes(cleanSubj)) {
      breakingItems.push(cleanSubj)
    }

    const scopePrefix = scope ? `**${scope}:** ` : ''
    const commitLink = /^[0-9a-f]{7,64}$/i.test(hash)
      ? ` ([${shortHash}](${repoWebUrl}/commit/${hash}))`
      : ''
    const bullet = `* ${scopePrefix}${subject}${commitLink}`

    const list = sections.get(type!)
    if (list) {
      list.push(bullet)
    } else {
      otherSection.push(bullet)
    }
  }

  const out = [`## ${headingTitle} (${datePart})`]

  if (breakingItems.length > 0) {
    out.push(
      '',
      '### ⚠ BREAKING CHANGES',
      '',
      ...breakingItems.map((n) => `* ${linkifySubject(n, repoWebUrl)}`)
    )
  }

  for (const [type, sectionTitle] of TYPE_SECTIONS) {
    const items = sections.get(type)
    if (items && items.length > 0) {
      out.push('', `### ${sectionTitle}`, '', ...items)
    }
  }

  if (otherSection.length > 0) {
    out.push('', '### Other Changes', '', ...otherSection)
  }

  return out.join('\n')
}

export const SYSTEM_SYNC_TRUSTED_BOT_LOGINS = new Set<string>([
  'eggysh[bot]',
  'eggysh-hot[bot]',
  'eggysh-stg[bot]',
  'eggysh-dev[bot]',
  'eggysh-local[bot]',
  'github-actions[bot]'
])

export function isSystemMainToDevSyncBranch(branchName: string, mainBranch = 'main'): boolean {
  const clean = String(branchName ?? '').trim()
  const main = String(mainBranch || 'main').trim() || 'main'
  const prefix = `chore/sync-${main}-`
  return clean.startsWith(prefix) && clean.length > prefix.length
}

export function isSystemMainToDevSyncPr(options: {
  headRef: string
  baseRef: string
  isSameRepo: boolean
  mainBranch: string
  devCandidates: ReadonlyArray<string>
}): boolean {
  const base = String(options.baseRef ?? '').trim()
  return (
    Boolean(options.isSameRepo) &&
    options.devCandidates.includes(base) &&
    isSystemMainToDevSyncBranch(options.headRef, options.mainBranch)
  )
}

export interface Tier3SyncMeta {
  mainSha: string
  prefixTipSha?: string
  baseDevSha?: string
  conflictCommitSha?: string
  tag?: string
  remainingCommits?: string[]
}

const VALID_HEX_SHA_RE = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i

export function encodeTier3SyncMetaComment(meta: Tier3SyncMeta): string {
  const mainSha = String(meta.mainSha ?? '').trim()
  if (!VALID_HEX_SHA_RE.test(mainSha)) {
    return ''
  }
  const clean: Tier3SyncMeta = { mainSha }
  if (meta.prefixTipSha && VALID_HEX_SHA_RE.test(meta.prefixTipSha.trim())) {
    clean.prefixTipSha = meta.prefixTipSha.trim()
  }
  if (meta.baseDevSha && VALID_HEX_SHA_RE.test(meta.baseDevSha.trim())) {
    clean.baseDevSha = meta.baseDevSha.trim()
  }
  if (meta.conflictCommitSha && VALID_HEX_SHA_RE.test(meta.conflictCommitSha.trim())) {
    clean.conflictCommitSha = meta.conflictCommitSha.trim()
  }
  if (meta.tag && typeof meta.tag === 'string') {
    const cleanTag = meta.tag.replace(/[\r\n<>]+|--!?>/g, '').trim().slice(0, 64)
    if (cleanTag) clean.tag = cleanTag
  }
  if (Array.isArray(meta.remainingCommits) && meta.remainingCommits.length > 0) {
    const shas = meta.remainingCommits
      .map((s) => String(s ?? '').trim())
      .filter((s) => VALID_HEX_SHA_RE.test(s))
      .slice(0, 200)
    if (shas.length > 0) clean.remainingCommits = shas
  }
  const serialized = JSON.stringify(clean).replace(/--/g, '\\u002d\\u002d')
  return `<!-- eggy-sync-meta: ${serialized} -->`
}

export function parseTier3SyncMetaComment(rawBody: unknown): Tier3SyncMeta | null {
  const text = boundedBody(rawBody)
  const match = /<!--\s*eggy-sync-meta:\s*(\{[\s\S]*?\})\s*-->/.exec(text)
  if (!match?.[1]) return null
  try {
    const parsed = JSON.parse(match[1]) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') return null
    const mainSha = typeof parsed.mainSha === 'string' ? parsed.mainSha.trim() : ''
    if (!VALID_HEX_SHA_RE.test(mainSha)) return null
    const out: Tier3SyncMeta = { mainSha }
    if (typeof parsed.prefixTipSha === 'string' && VALID_HEX_SHA_RE.test(parsed.prefixTipSha.trim())) {
      out.prefixTipSha = parsed.prefixTipSha.trim()
    }
    if (typeof parsed.baseDevSha === 'string' && VALID_HEX_SHA_RE.test(parsed.baseDevSha.trim())) {
      out.baseDevSha = parsed.baseDevSha.trim()
    }
    if (
      typeof parsed.conflictCommitSha === 'string' &&
      VALID_HEX_SHA_RE.test(parsed.conflictCommitSha.trim())
    ) {
      out.conflictCommitSha = parsed.conflictCommitSha.trim()
    }
    if (typeof parsed.tag === 'string' && parsed.tag.trim()) {
      out.tag = parsed.tag.replace(/[\r\n<>]+/g, '').trim().slice(0, 64)
    }
    if (Array.isArray(parsed.remainingCommits)) {
      const shas = parsed.remainingCommits
        .map((s) => (typeof s === 'string' ? s.trim() : ''))
        .filter((s) => VALID_HEX_SHA_RE.test(s))
        .slice(0, 200)
      if (shas.length > 0) out.remainingCommits = shas
    }
    return out
  } catch {
    return null
  }
}

/**
 * Strips stale `issues:` blocks and `Closes/Fixes/Resolves #N` footers from a replayed commit body
 * while keeping line 1 (Conventional Commit subject including `(#PR)`), description prose,
 * `BREAKING CHANGE:` notes, and `Co-authored-by:` trailers intact.
 */
export function sanitizeReplayedCommitBody(rawMessage: unknown): string {
  const clean = boundedBody(rawMessage).replace(/\r\n/g, '\n').trim()
  if (!clean) return 'chore: replay commit'
  const lines = clean.split('\n')
  const subject = lines[0]!.trim() || 'chore: replay commit'
  if (lines.length === 1) return subject

  const keptBody: string[] = []
  let inIssuesBlock = false
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i]!
    const trimmed = line.trim()
    if (/^issues\s*:\s*(?:#\d+)?\s*$/i.test(trimmed)) {
      inIssuesBlock = true
      continue
    }
    if (inIssuesBlock) {
      if (/^[-*]\s/.test(trimmed)) continue
      if (trimmed === '') {
        inIssuesBlock = false
        continue
      }
      inIssuesBlock = false
    }
    if (/^(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#\d+(?:\s*,\s*#\d+)*\s*$/i.test(trimmed)) {
      continue
    }
    keptBody.push(line)
  }

  const collapsedBody = keptBody
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return collapsedBody ? `${subject}\n\n${collapsedBody}` : subject
}

const WEB_UI_COMMIT_TYPE_PRECEDENCE: Record<string, number> = {
  feat: 50,
  security: 40,
  fix: 40,
  perf: 35,
  refactor: 30,
  revert: 25,
  docs: 20,
  build: 15,
  ci: 15,
  test: 15,
  style: 10,
  chore: 5
}

export function selectCanonicalWebUiResolvedCommitMessage(
  commits: ReadonlyArray<{
    sha?: string
    message?: string
    author?: { name?: unknown; email?: unknown } | null
  }>
): { message: string; author?: { name?: unknown; email?: unknown } | null } {
  const candidates = commits.filter((c) => {
    const subj = String(c?.message ?? '').split(/\r?\n/)[0]?.trim() ?? ''
    if (!subj) return false
    if (/^chore:\s*sync\s+/i.test(subj)) return false
    if (/^merge\s+(?:branch|pull request|remote-tracking branch)\b/i.test(subj)) return false
    return true
  })

  if (candidates.length === 0) {
    return { message: 'fix: reconcile branch changes', author: null }
  }
  if (candidates.length === 1) {
    return {
      message: sanitizeReplayedCommitBody(candidates[0]!.message),
      author: candidates[0]!.author ?? null
    }
  }

  let best = candidates[0]!
  let bestScore = -1
  const breakingNotes: string[] = []
  const coAuthors = new Set<string>()
  const otherSubjects: string[] = []

  for (const c of candidates) {
    const msg = sanitizeReplayedCommitBody(c.message)
    const firstLine = msg.split('\n')[0]!.trim()
    const m = firstLine.match(/^([a-z][a-z0-9-]*)(?:\([^)]+\))?(!)?:\s*(.+)$/)
    const cType = m?.[1]?.toLowerCase() ?? ''
    const isBreaking = Boolean(m?.[2]) || hasBreakingChangeMarker(msg)
    const score = (isBreaking ? 1000 : 0) + (WEB_UI_COMMIT_TYPE_PRECEDENCE[cType] ?? 1)
    if (score > bestScore) {
      bestScore = score
      best = c
    }
    for (const note of extractBreakingNotes(msg)) {
      if (!breakingNotes.includes(note)) breakingNotes.push(note)
    }
    for (const line of msg.split('\n')) {
      if (/^co-authored-by:/i.test(line.trim())) {
        coAuthors.add(line.trim())
      }
    }
    const rawName =
      typeof c.author?.name === 'string' ? c.author.name.replace(/[\r\n<>]+/g, ' ').trim() : ''
    const rawEmail =
      typeof c.author?.email === 'string' ? c.author.email.replace(/[\r\n\s<>]+/g, '').trim() : ''
    if (
      rawName &&
      rawEmail &&
      rawEmail.includes('@') &&
      !/^noreply@github\.com$/i.test(rawEmail) &&
      !/\[bot\]/i.test(rawName)
    ) {
      coAuthors.add(`Co-authored-by: ${rawName} <${rawEmail}>`)
    }
  }

  const bestSanitized = sanitizeReplayedCommitBody(best.message)
  const bestSubject = bestSanitized.split('\n')[0]!.trim()
  for (const c of candidates) {
    if (c === best) continue
    const subj = sanitizeReplayedCommitBody(c.message).split('\n')[0]!.trim()
    if (subj && subj !== bestSubject && !otherSubjects.includes(subj)) {
      otherSubjects.push(subj)
    }
  }

  const sections: string[] = [bestSubject]
  if (otherSubjects.length > 0) {
    sections.push(`commits:\n${otherSubjects.map((s) => `- ${s}`).join('\n')}`)
  }
  const existingBreaking = new Set(extractBreakingNotes(bestSanitized))
  const extraBreaking = breakingNotes.filter((n) => !existingBreaking.has(n))
  if (extraBreaking.length > 0) {
    sections.push(extraBreaking.map((n) => `BREAKING CHANGE: ${n}`).join('\n'))
  } else if (existingBreaking.size > 0) {
    sections.push([...existingBreaking].map((n) => `BREAKING CHANGE: ${n}`).join('\n'))
  }
  if (coAuthors.size > 0) {
    sections.push([...coAuthors].join('\n'))
  }

  return {
    message: sections.join('\n\n'),
    author: best.author ?? null
  }
}
