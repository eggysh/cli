/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { resolve } from 'node:path'
import { CliError, resolveGitHubToken } from '../auth.js'
import {
  CODERABBIT_BOT_LOGIN,
  CODERABBIT_GITHUB_APP_SLUG,
  REVIEWER_BOT_LOGINS,
  REVIEWER_GITHUB_APP_SLUGS,
  type ActiveReviewerProvider,
  type ReviewerProvider
} from '../features-preset.js'
import {
  EXCLUDED_NON_REVIEWER_BOT_LOGINS,
  evaluateUniversalPrReviewGate,
  getReviewerTriggerCommand,
  hasReviewerConfigPathInChangedFiles,
  isVerifiedReviewerBotActor,
  parseReviewerProvidersInput,
  resolveConfiguredActiveReviewers,
  type UniversalBlockingReviewFinding,
  type UniversalResolvedThreadMemory
} from '../scaffolding/reviewer-adapter.js'
import {
  defaultExecRunner,
  type ExecRunner
} from '../git.js'
import {
  checkOnlineAndApiAvailability,
  createGitHubClient,
  inspectRemoteRepositoryProtection,
  isGitHubDraftPrPlanRestrictionError,
  listOpenRepositoryIssues,
  type AuthenticatedIdentity,
  type CreatedIssue
} from '../github.js'
import {
  isLocalBranchSafelyMerged,
  pruneRedundantStashes,
  pruneWorktreesAndReleaseCleanLocks,
  pushManagedEggyStash,
  restoreManagedEggyStash
} from '../branch-hygiene.js'
import {
  assertNoLocalConflictsOrInProgressGitOp,
  DEFAULT_PUSH_ALLOWED_TYPES,
  deriveCommitTitleFromBranch,
  detectInProgressGitOperation,
  detectLocalConflicts,
  doesCommitTitleMatchBranchSlug,
  formatGitExecError,
  isParkedDraftTrustedBotPr,
  loadRepoEggyPushConfig,
  parseConventionalCommitHeader,
  parseGitHubRepoFromRemoteUrl,
  runCommitWorkflow,
  validateExplicitPushTitle,
  validateWorkBranchForPush,
  type DevQueueLockMode,
  type PushRepoConfig
} from './commit.js'
import { ensureEggyTaskIssueBodyWithMandatoryChecklist } from '../eggy-blueprint.js'
import { stripSensitiveSubprocessEnv, validateBranchNameInput } from './create.js'
import {
  encodeTier3SyncMetaComment,
  extractIssueNumbersFromPrBody,
  isSystemMainToDevSyncBranch,
  parseTier3SyncMetaComment,
  promoteSyncBranchLinearlyOntoDevCli
} from '../sync-linear.js'
import {
  cascadeReplayOpenWorkBranchesOntoBase,
  syncBranchOntoBaseZeroCommit
} from './release.js'

export {
  DEFAULT_PUSH_ALLOWED_TYPES,
  deriveCommitTitleFromBranch,
  detectInProgressGitOperation,
  detectLocalConflicts,
  isParkedDraftTrustedBotPr,
  loadRepoEggyPushConfig,
  parseGitHubRepoFromRemoteUrl,
  stripSensitiveSubprocessEnv,
  validateExplicitPushTitle,
  validateWorkBranchForPush,
  type DevQueueLockMode,
  type PushRepoConfig
}

const TRUSTED_TRIGGER_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])

export interface PeerApprovalReviewCandidate {
  user?: { login?: unknown; type?: unknown } | null
  state?: unknown
  commit_id?: unknown
  author_association?: unknown
}

export async function hasVerifiedPeerHumanApproval(params: {
  reviews: ReadonlyArray<PeerApprovalReviewCandidate>
  headSha: string
  prAuthorLogin: string
  isOrganizationRepo: boolean
  requestCollaboratorPermission: (
    login: string
  ) => Promise<{ ok: boolean; data?: { permission?: unknown } | null }>
}): Promise<boolean> {
  const latestByAuthor = new Map<
    string,
    { login: string; state: string; commitId: string; assoc: string; isBot: boolean }
  >()
  for (const rev of params.reviews) {
    const login = typeof rev.user?.login === 'string' ? rev.user.login.trim() : ''
    const state = typeof rev.state === 'string' ? rev.state.toUpperCase() : ''
    if (!login || !state || state === 'PENDING') continue
    const key = login.toLowerCase()
    if (state === 'DISMISSED') {
      latestByAuthor.delete(key)
      continue
    }
    if (state === 'APPROVED' || state === 'CHANGES_REQUESTED') {
      const commitId = typeof rev.commit_id === 'string' ? rev.commit_id.trim() : ''
      const assoc =
        typeof rev.author_association === 'string'
          ? rev.author_association.trim().toUpperCase()
          : ''
      const isBot =
        isVerifiedCodeRabbitBotUser(rev.user) ||
        key.endsWith('[bot]') ||
        (typeof rev.user?.type === 'string' && rev.user.type.toLowerCase() === 'bot')
      latestByAuthor.set(key, { login, state, commitId, assoc, isBot })
    }
  }
  const authorSelf = params.prAuthorLogin.trim().toLowerCase()
  for (const rev of latestByAuthor.values()) {
    if (
      rev.state !== 'APPROVED' ||
      rev.isBot ||
      rev.commitId !== params.headSha ||
      rev.login.toLowerCase() === authorSelf ||
      !TRUSTED_TRIGGER_ASSOCIATIONS.has(rev.assoc)
    ) {
      continue
    }
    if (!params.isOrganizationRepo) return true
    const permRes = await params
      .requestCollaboratorPermission(rev.login)
      .catch(() => ({ ok: false, data: null }))
    const permLevel =
      permRes.ok && typeof permRes.data?.permission === 'string'
        ? permRes.data.permission.trim().toLowerCase()
        : ''
    if (permLevel === 'admin' || permLevel === 'maintain' || permLevel === 'write') {
      return true
    }
  }
  return false
}

export interface PushReviewFinding {
  author: string
  path?: string
  line?: number | null
  body: string
  htmlUrl?: string
}

export interface PushCheckAnnotation {
  path: string
  line?: number
  level: string
  title?: string
  message: string
}

export interface PushCheckFailure {
  id?: number
  name: string
  conclusion: string
  appSlug?: string
  category?: string
  detailsUrl?: string
  summary?: string
  annotations?: PushCheckAnnotation[]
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
  trackedOnly?: boolean
  targetPaths?: string[]
  skipVerify?: boolean
  coderabbitCli?: boolean
  runUncommittedChecks?: boolean
  title?: string
  description?: string
  scope?: string
  noScope?: boolean
  breaking?: boolean
  ai?: boolean
  fetchImpl?: typeof fetch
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
  commitDescription?: string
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

function encodeRefPath(ref: string): string {
  return ref
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

/**
 * Verify that a GitHub user object belongs to the authentic CodeRabbit bot (`coderabbitai[bot]`),
 * blocking human accounts with usernames starting with `coderabbit...` from spoofing review approval.
 */
export const EXCLUDED_TRIGGER_BOT_LOGINS = new Set<string>([
  'coderabbitai', 'coderabbitai[bot]', 'coderabbit', 'coderabbit[bot]',
  ...[...Object.values(REVIEWER_BOT_LOGINS), ...EXCLUDED_NON_REVIEWER_BOT_LOGINS].flatMap((l) => [l.toLowerCase(), l.toLowerCase().replace(/\[bot\]$/, '')])
])

export type CodeRabbitThreadSeverity = 'critical' | 'major' | 'minor' | 'trivial' | 'unknown'

export function classifyCodeRabbitThreadSeverity(rawBody: unknown): CodeRabbitThreadSeverity {
  const head = String(rawBody ?? '').slice(0, 600)
  if (!head.trim()) return 'unknown'
  if (/_🔴\s*Critical_|<img[^>]*alt=["']Critical["']|\[Critical\]/i.test(head)) return 'critical'
  if (/_🟠\s*Major_|<img[^>]*alt=["']Major["']|\[Major\]/i.test(head)) return 'major'
  if (/_🟡\s*Minor_|<img[^>]*alt=["']Minor["']|\[Minor\]/i.test(head)) return 'minor'
  if (
    /_(?:🔵\s*Trivial|🧹\s*Nitpick)_|<img[^>]*alt=["'](?:Trivial|Nitpick)["']|\[(?:Trivial|Nitpick)\]/i.test(
      head
    )
  ) {
    return 'trivial'
  }
  return 'unknown'
}

export function isNonBlockingCodeRabbitThread(
  authorOrLogin:
    | { login?: unknown; __typename?: unknown; type?: unknown }
    | string
    | null
    | undefined,
  rawBody: unknown
): boolean {
  const isObj = typeof authorOrLogin === 'object' && authorOrLogin !== null
  const rawLogin = isObj ? authorOrLogin.login : authorOrLogin
  const login = typeof rawLogin === 'string' ? rawLogin.trim().toLowerCase() : ''
  if (isObj) {
    const rawKind = String(authorOrLogin.__typename ?? authorOrLogin.type ?? '')
      .trim()
      .toLowerCase()
    if (rawKind && rawKind !== 'bot') {
      return false
    }
  }
  if (
    login !== CODERABBIT_BOT_LOGIN &&
    login !== 'coderabbitai' &&
    login !== 'coderabbit[bot]' &&
    login !== 'coderabbit'
  ) {
    return false
  }
  const sev = classifyCodeRabbitThreadSeverity(rawBody)
  return sev === 'minor' || sev === 'trivial'
}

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
    const bangColonIdx = subj.indexOf('!:')
    if (bangColonIdx > 0 && /^[a-z][a-z0-9-]*(?:\([^)]+\))?$/.test(subj.slice(0, bangColonIdx))) {
      const clean = singleLine(subj.slice(bangColonIdx + 2))
      if (clean && !breakingNotes.includes(clean)) breakingNotes.push(clean)
    }
    for (const line of String(c.body ?? '').split(/\r?\n/)) {
      const trimmedLine = line.trim()
      const colonIdx = trimmedLine.indexOf(':')
      if (colonIdx > 0) {
        const header = trimmedLine.slice(0, colonIdx).trimEnd()
        if (
          header === 'BREAKING CHANGE' ||
          header === 'BREAKING CHANGES' ||
          header === 'BREAKING-CHANGE' ||
          header === 'BREAKING-CHANGES'
        ) {
          const clean = singleLine(trimmedLine.slice(colonIdx + 1))
          if (clean && !breakingNotes.includes(clean)) breakingNotes.push(clean)
        }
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

interface CheckRunSummary {
  id?: number
  name: string
  status: string
  conclusion: string | null
  appSlug: string
  detailsUrl: string
  summary: string
  completedAtMs: number | null
}

function isDraftSkippedCodeRabbitText(text: string): boolean {
  return /\bdraft\b/i.test(text) && /skip|not reviewed|disabled|auto review/i.test(text)
}

function parseIsoTimestampMs(raw: unknown): number | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? parsed : null
}

function classifyCheckFailureCategory(check: { name: string; appSlug?: string }): string {
  const lowerName = check.name.toLowerCase()
  const lowerSlug = (check.appSlug ?? '').toLowerCase()
  if (
    lowerName.includes('codeql') ||
    lowerName.includes('analyze (') ||
    lowerSlug === 'github-code-scanning'
  ) {
    return 'CodeQL Security Analysis Failure'
  }
  if (lowerName.includes('codecov') || lowerSlug === 'codecov') {
    return 'Codecov Coverage Failure'
  }
  if (
    lowerSlug === CODERABBIT_GITHUB_APP_SLUG ||
    lowerSlug === 'coderabbit' ||
    lowerName.includes('coderabbit')
  ) {
    return 'CodeRabbit Review Failure'
  }
  if (lowerSlug === 'github-actions' || lowerName === 'test' || lowerName === 'validate' || lowerName === 'dependency-review') {
    return 'GitHub Actions CI Failure'
  }
  return 'Check Failure'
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
  return ['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure', 'stale'].includes(
    conclusion.toLowerCase()
  )
}

const NOISE_DETAILS_SUMMARY_MARKERS = [
  'prompt for ai agents',
  'walkthrough',
  'tools',
  'fingerprint'
]

/**
 * Returns a cached forward-only `indexOf` finder. Queries with non-decreasing `from` values reuse the
 * previous hit, so a full left-to-right scan stays linear in the input length.
 */
function createForwardFinder(haystack: string, needle: string): (from: number) => number {
  let lastFrom = -1
  let lastHit = -1
  return (from: number): number => {
    if (lastFrom !== -1 && from >= lastFrom && (lastHit === -1 || lastHit >= from)) {
      return lastHit
    }
    lastFrom = from
    lastHit = haystack.indexOf(needle, from)
    return lastHit
  }
}

function isWhitespaceOnly(text: string, start: number, end: number): boolean {
  for (let i = start; i < end; i += 1) {
    const code = text.charCodeAt(i)
    if (code !== 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d && code !== 0x0c) return false
  }
  return true
}

/**
 * Removes CodeRabbit AI-agent prompt / tools / fingerprint `<details>` blocks using a linear string scan.
 * A block is removed only when the marker appears inside that block's own leading `<summary>`, and the
 * removal spans exactly that block (including nested `<details>`), never an earlier sibling block.
 */
function toAsciiLowerCase(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    out += code >= 0x41 && code <= 0x5a ? String.fromCharCode(code + 0x20) : text[i]!
  }
  return out
}

function stripNoiseDetailsBlocks(text: string): string {
  const lower = toAsciiLowerCase(text)
  const findOpenRaw = createForwardFinder(lower, '<details')
  const findClose = createForwardFinder(lower, '</details>')
  const findSummaryClose = createForwardFinder(lower, '</summary>')
  const findTagEnd = createForwardFinder(lower, '>')
  const findSummaryOpen = createForwardFinder(lower, '<summary')
  const findOpen = (from: number): number => {
    let pos = from
    while (true) {
      const idx = findOpenRaw(pos)
      if (idx === -1) return -1
      const next = lower.charAt(idx + 8)
      if (next === '>' || next === ' ' || next === '\t' || next === '\n' || next === '\r' || next === '/') {
        return idx
      }
      pos = idx + 1
    }
  }

  const pieces: string[] = []
  let emittedUpTo = 0
  let cursor = 0
  while (cursor < lower.length) {
    const openIdx = findOpen(cursor)
    if (openIdx === -1) break
    const openTagEnd = findTagEnd(openIdx)
    if (openTagEnd === -1) break
    const contentStart = openTagEnd + 1
    cursor = contentStart

    const summaryIdx = findSummaryOpen(contentStart)
    if (summaryIdx === -1 || !isWhitespaceOnly(lower, contentStart, summaryIdx)) continue
    const summaryClose = findSummaryClose(summaryIdx)
    const blockClose = findClose(contentStart)
    if (summaryClose === -1 || blockClose === -1 || summaryClose > blockClose) continue
    const nestedOpen = findOpen(summaryIdx + 1)
    if (nestedOpen !== -1 && nestedOpen < summaryClose) continue
    const summaryText = lower.slice(summaryIdx, summaryClose)
    if (!NOISE_DETAILS_SUMMARY_MARKERS.some((marker) => summaryText.includes(marker))) continue

    // Find the matching `</details>` for this block, honoring nested `<details>` children.
    let depth = 1
    let pos = summaryClose
    let blockEnd = -1
    while (depth > 0) {
      const close = findClose(pos)
      if (close === -1) break
      const open = findOpen(pos)
      if (open !== -1 && open < close) {
        depth += 1
        pos = open + 1
      } else {
        depth -= 1
        pos = close + '</details>'.length
        if (depth === 0) blockEnd = pos
      }
    }
    if (blockEnd === -1) break
    pieces.push(text.slice(emittedUpTo, openIdx), ' ')
    emittedUpTo = blockEnd
    cursor = blockEnd
  }
  if (emittedUpTo === 0) return text
  pieces.push(text.slice(emittedUpTo))
  return pieces.join('')
}

export function cleanGitHubMarkdownForTerminal(raw: unknown, maxLen = 500): string {
  const input = String(raw ?? '')
  if (!input.trim()) return ''
  // Strip HTML comments (e.g. <!-- coderabbit-ai-generated:v1 -->), then CodeRabbit AI-agent prompt and
  // tools collapsible blocks (scoped to each block's own summary).
  let text = stripNoiseDetailsBlocks(input.replace(/<!--[\s\S]*?-->/g, ' '))
    // Replace informative <img alt="..."> with [alt] before stripping HTML tags
    .replace(/<img[^>]*alt=["']([^"']+)["'][^>]*>/gi, ' [$1] ')
    // Strip remaining HTML tags
    .replace(/<\/?(?:picture|source|img|details|summary|blockquote|sub|sup|br|p|div|span|table|thead|tbody|tr|td|th|a|hr|dl|dd|dt|strong|em|b|i|code|pre)\b[^>]*>/gi, ' ')
    // Decode common HTML entities in a single pass (prevents double-unescaping)
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/gi, (match, entity: string) => {
      switch (entity.toLowerCase()) {
        case 'nbsp': return ' '
        case 'amp': return '&'
        case 'lt': return '<'
        case 'gt': return '>'
        case 'quot': return '"'
        case '#39': return "'"
        default: return match
      }
    })
    // Normalize newlines/tabs/control chars cleanly without gluing words
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length > maxLen) {
    text = `${text.slice(0, Math.max(0, maxLen - 3)).trimEnd()}...`
  }
  return text
}

export function extractActionableReviewBodyForTerminal(
  raw: unknown,
  options?: { compact?: boolean; maxLen?: number }
): string {
  const maxLen = options?.maxLen ?? (options?.compact ? 260 : 500)
  if (options?.compact) {
    return cleanGitHubMarkdownForTerminal(raw, maxLen)
  }
  const stripped = stripNoiseDetailsBlocks(String(raw ?? '').replace(/<!--[\s\S]*?-->/g, ' '))
  const lines = stripped
    .split(/\r?\n/)
    .map((line) => cleanGitHubMarkdownForTerminal(line, 220))
    .filter(Boolean)
  if (lines.length <= 1) {
    return cleanGitHubMarkdownForTerminal(raw, maxLen)
  }
  const joined = lines.slice(0, 3).join('\n      ')
  return joined.length > maxLen ? `${joined.slice(0, Math.max(0, maxLen - 3)).trimEnd()}...` : joined
}

function compareHotfixBranchSemver(a: string, b: string, hotfixPrefix: string): number {
  const verA = a.startsWith(hotfixPrefix) ? a.slice(hotfixPrefix.length).replace(/^v/i, '') : a
  const verB = b.startsWith(hotfixPrefix) ? b.slice(hotfixPrefix.length).replace(/^v/i, '') : b
  const partsA = verA.split('.').map((n) => Number.parseInt(n, 10) || 0)
  const partsB = verB.split('.').map((n) => Number.parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(partsA.length, partsB.length); i += 1) {
    const diff = (partsA[i] ?? 0) - (partsB[i] ?? 0)
    if (diff !== 0) return diff
  }
  return a.localeCompare(b)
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
  const parsedTimeoutOpt = Number(options.timeoutMs ?? 0)
  const gitNetworkTimeoutMs =
    Number.isFinite(parsedTimeoutOpt) && parsedTimeoutOpt > 0 ? parsedTimeoutOpt : 120_000
  const warnings: string[] = []
  // The shared check/review wait budget (`--wait-timeout-ms`) starts when the first check/review gate
  // begins waiting, so preflight, auth, sync, local checks, commit, and push never consume it.
  let workflowDeadlineAt = Number.POSITIVE_INFINITY
  let waitBudgetStarted = false
  const startWaitBudget = (): void => {
    if (waitBudgetStarted) return
    waitBudgetStarted = true
    workflowDeadlineAt = Date.now() + waitTimeoutMs
  }

  if (
    [options.draftOnly, options.readyOnly, options.asyncMode, options.dryRun].filter(Boolean)
      .length > 1
  ) {
    throw new CliError('Specify at most one of --dry-run, --draft-only, --ready-only, or --async.')
  }

  // Preflight via `eggy commit` dry-run: validates Git repo, non-detached HEAD, protected branch guard,
  // `<type>/<slug>` branch governance, `--base main` rejection, `--title` syntax, remote `origin`, and conflict markers.
  const preflight = await runCommitWorkflow({
    cwd: baseCwd,
    repo: options.repo,
    devBranch: options.devBranch,
    baseBranch: options.baseBranch,
    hotfix: options.hotfix,
    dryRun: true,
    stagedOnly: options.stagedOnly,
    trackedOnly: options.trackedOnly,
    targetPaths: options.targetPaths,
    skipVerify: options.skipVerify,
    runUncommittedChecks: options.runUncommittedChecks,
    title: options.title,
    description: options.description,
    scope: options.scope,
    noScope: options.noScope,
    breaking: options.breaking,
    ai: options.ai,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
    commandName: 'eggy push',
    requireOriginRemote: true,
    requireRemoteBaseSync: true,
    allowZeroChangesIfAheadOfBase: true,
    concludeActiveMergeIfClean: false,
    persistBranchEggyTitle: true,
    enforceBranchPrefixOnExplicitTitle: true,
    env,
    exec,
    readGhCliToken: options.readGhCliToken
  })

  const { repoRoot, repoCfg, owner, repo, featureBranch: currentBranch } = preflight
  const fullRepo = `${owner}/${repo}`
  const releaseStem = repoCfg.releaseBranch || 'release'
  const hotfixStem = repoCfg.hotfixBranch || 'hotfix'
  const protectedBranches = new Set(
    [repoCfg.mainBranch, repoCfg.devBranch, repoCfg.hotfixBranch ?? '', releaseStem].filter(Boolean)
  )

  let validatedNextBranch: string | null = null
  if (options.nextBranch !== undefined && options.nextBranch.trim()) {
    const candidateNext = validateBranchNameInput(options.nextBranch.trim(), 'next branch')
    if (
      protectedBranches.has(candidateNext) ||
      candidateNext === 'release' ||
      candidateNext.startsWith('release/') ||
      candidateNext.startsWith(`${releaseStem}/`) ||
      candidateNext === 'hotfix' ||
      candidateNext.startsWith('hotfix/') ||
      candidateNext.startsWith(`${hotfixStem}/`) ||
      candidateNext === 'chore/dependabot' ||
      (repoCfg.dependabotPoolBranch && candidateNext === repoCfg.dependabotPoolBranch)
    ) {
      throw new CliError(
        `--next branch '${candidateNext}' cannot be a protected, release, hotfix, or dependency pool branch.`
      )
    }
    validateWorkBranchForPush(candidateNext, repoCfg.allowedTypes)
    validatedNextBranch = candidateNext
  }

  if (options.dryRun) {
    if (preflight.stagedFiles.length === 0 && preflight.aheadOfBase === 0) {
      let hasAheadCommits = false
      try {
        const aheadRaw = exec(
          'git',
          ['rev-list', '--count', `origin/${preflight.baseBranch}..HEAD`],
          { cwd: repoRoot, env: preflight.gitLocalEnv }
        ).trim()
        hasAheadCommits = (Number.parseInt(aheadRaw, 10) || 0) > 0
      } catch {
        hasAheadCommits = false
      }
      if (!hasAheadCommits) {
        warnings.push(
          `Branch '${currentBranch}' currently has no local changes or unpushed commits compared to 'origin/${preflight.baseBranch}'.`
        )
      }
    }
    warnings.push(...preflight.warnings)
    return {
      status: 'dry-run',
      repository: fullRepo,
      featureBranch: currentBranch,
      devBranch: preflight.baseBranch,
      commitCreated: false,
      commitTitle: preflight.commitTitle,
      commitDescription: preflight.commitDescription,
      firstCommitTitle: preflight.canonicalTaskTitle,
      headSha: preflight.commitSha,
      issue: null,
      issueAutoCreated: false,
      pullRequest: {
        number: 0,
        nodeId: '',
        title: preflight.canonicalTaskTitle,
        htmlUrl: '',
        draft: true,
        merged: false,
        mergedSha: null
      },
      failedChecks: [],
      reviewFindings: [],
      deletedLocalBranches: [],
      preservedLocalBranches: [],
      checkedOutBranch: validatedNextBranch ?? preflight.baseBranch,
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

  log(`Verifying GitHub connectivity, authentication, and '${preflight.baseBranch}' queue lock...`)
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
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`

  let targetBaseBranch = preflight.baseBranch
  if (options.hotfix && repoCfg.hotfixBranch) {
    let configuredBranchBase = ''
    try {
      configuredBranchBase = exec(
        'git',
        ['config', '--get', `branch.${currentBranch}.eggyBase`],
        { cwd: repoRoot, env: preflight.gitLocalEnv }
      ).trim()
    } catch {
      configuredBranchBase = ''
    }
    const alreadyPinnedToHotfix =
      Boolean(configuredBranchBase) &&
      (configuredBranchBase === repoCfg.hotfixBranch ||
        configuredBranchBase.startsWith(`${repoCfg.hotfixBranch}/`))
    if (!alreadyPinnedToHotfix) {
      const matchingRefs = await client.request<Array<{ ref?: unknown }>>(
        `${repoPath}/git/matching-refs/heads/${repoCfg.hotfixBranch.split('/').map(encodeURIComponent).join('/')}/v`
      )
      if (matchingRefs.ok && Array.isArray(matchingRefs.data)) {
        const matchedShort = matchingRefs.data
          .map((r) =>
            typeof r?.ref === 'string' && r.ref.startsWith('refs/heads/')
              ? r.ref.slice('refs/heads/'.length)
              : ''
          )
          .filter((s) => s.startsWith(`${repoCfg.hotfixBranch}/v`))
          .sort((a, b) => compareHotfixBranchSemver(a, b, `${repoCfg.hotfixBranch}/`))
        if (matchedShort.length > 0) {
          targetBaseBranch = matchedShort[matchedShort.length - 1]!
        }
      }
    }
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
      user?: { login?: unknown; type?: unknown } | null
      head?: { ref?: unknown; repo?: { full_name?: unknown; fork?: unknown } | null } | null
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
          typeof item.head?.repo?.full_name === 'string' ? item.head.repo.full_name : '',
        isParkedBotDraft: isParkedDraftTrustedBotPr(item, fullRepo, repoCfg.devAllowedBots)
      }))
      .sort((a, b) => a.number - b.number)

    const ownPr = parsedPrs.find(
      (item) =>
        (knownOwnPrNumber !== undefined && item.number === knownOwnPrNumber) ||
        (item.headRef === currentBranch &&
          Boolean(item.headRepoFullName) &&
          item.headRepoFullName.toLowerCase() === fullRepo.toLowerCase())
    )

    const isCurrentSystemSync = isSystemMainToDevSyncBranch(currentBranch, repoCfg.mainBranch)
    const prioritySyncPr = parsedPrs.find(
      (item) =>
        (!ownPr || item.number !== ownPr.number) &&
        !item.draft &&
        (item.headRef === repoCfg.mainBranch ||
          isSystemMainToDevSyncBranch(item.headRef, repoCfg.mainBranch))
    )
    if (isCurrentSystemSync && !prioritySyncPr) {
      return
    }
    if (!prioritySyncPr) {
      if (repoCfg.devQueueLock === 'off') {
        return
      }
      if (repoCfg.devQueueLock === 'ready-only' && phase === 'draft') {
        return
      }
    }

    const nonBotParkedPool = parsedPrs.filter(
      (item) =>
        !(
          item.draft &&
          (item.headRef === repoCfg.mainBranch ||
            isSystemMainToDevSyncBranch(item.headRef, repoCfg.mainBranch))
        ) &&
        (!item.isParkedBotDraft || (ownPr && item.number === ownPr.number))
    )
    const candidatePool =
      repoCfg.devQueueLock === 'ready-only'
        ? nonBotParkedPool.filter((item) => !item.draft || (ownPr && item.number === ownPr.number))
        : nonBotParkedPool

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

  // Persistent unprotected branch/repository warning on every `eggy push` (non-blocking)
  const remoteProtection = await inspectRemoteRepositoryProtection(client, {
    owner,
    repo,
    mainBranch: repoCfg.mainBranch,
    devBranch: repoCfg.devBranch,
    branchesToCheck: [repoCfg.mainBranch, targetBaseBranch],
    fallbackMode: repoCfg.accountType === 'organization' ? 'organization' : 'personal'
  })
  const targetBranchUnprotected =
    remoteProtection.unprotectedBranches.includes(targetBaseBranch) ||
    remoteProtection.planRestricted
  if (remoteProtection.warning && !warnings.includes(remoteProtection.warning)) {
    warnings.push(remoteProtection.warning)
    log(`⚠️  ${remoteProtection.warning}`)
  }

  // Steps 1–4: Delegate 100% of conflict check, remote base-branch sync, fast governance/uncommitted verification,
  // staging (`git add` / `--staged` / `--tracked`), secret/BiDi/symlink security guards, and Conventional Commit + description creation to `eggy commit`!
  const committed = await runCommitWorkflow({
    cwd: baseCwd,
    repo: options.repo,
    devBranch: options.devBranch,
    baseBranch: options.baseBranch,
    hotfix: options.hotfix,
    dryRun: false,
    stagedOnly: options.stagedOnly,
    trackedOnly: options.trackedOnly,
    targetPaths: options.targetPaths,
    skipVerify: options.skipVerify,
    runUncommittedChecks: options.runUncommittedChecks,
    title: options.title,
    description: options.description,
    scope: options.scope,
    noScope: options.noScope,
    breaking: options.breaking,
    ai: options.ai,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
    commandName: 'eggy push',
    requireOriginRemote: true,
    requireRemoteBaseSync: true,
    allowZeroChangesIfAheadOfBase: true,
    concludeActiveMergeIfClean: false,
    persistBranchEggyTitle: true,
    enforceBranchPrefixOnExplicitTitle: true,
    preResolvedIdentity: identity,
    preResolvedAuth: { token: auth.token, hostname: auth.hostname || 'github.com' },
    preResolvedTargetBaseBranch: targetBaseBranch,
    env,
    exec,
    readGhCliToken: options.readGhCliToken,
    log
  })

  warnings.push(...committed.warnings)
  const {
    credArgs,
    gitLocalEnv,
    gitNetEnv,
    commitCreated,
    commitTitle: branchCommitTitle,
    commitDescription: branchCommitDescription,
    canonicalTaskTitle: firstCommitTitle,
    porcelainBeforeCommit,
    needsForceWithLease
  } = committed
  const validatedExplicitTitle = options.title !== undefined ? branchCommitTitle : null
  let headSha = committed.commitSha

  if (committed.aheadOfBase === 0) {
    if (options.stagedOnly && porcelainBeforeCommit.length > 0) {
      throw new CliError(
        `No staged changes found for '--staged' on '${currentBranch}'. Stage files with 'git add <file>' first or omit '--staged'.`
      )
    }
    throw new CliError(
      `No new commits or local file changes found on '${currentBranch}' compared to 'origin/${targetBaseBranch}'.`
    )
  }

  if (options.coderabbitCli && !options.skipVerify && !options.dryRun) {
    log(`Running opt-in local CodeRabbit CLI gate ('--coderabbit-cli') against 'origin/${targetBaseBranch}'...`)
    try {
      exec(
        'coderabbit',
        ['review', '--agent', '--gate', 'major', '--committed', '--base', `origin/${targetBaseBranch}`],
        { cwd: repoRoot, env: gitLocalEnv, timeoutMs: 900_000 }
      )
    } catch (err) {
      throw new CliError(
        `Local CodeRabbit CLI gate ('--coderabbit-cli --gate major') reported blocking findings or failed:\n${formatGitExecError(err)}`
      )
    }
  }

  try {
    const changedOnBranch = exec(
      'git',
      ['diff', '--name-only', `origin/${targetBaseBranch}..HEAD`],
      { cwd: repoRoot, env: gitLocalEnv }
    )
      .split(/\r?\n/)
      .map((p) => p.trim())
      .filter(Boolean)
    if (
      hasReviewerConfigPathInChangedFiles(changedOnBranch) &&
      changedOnBranch.some(
        (p) =>
          !hasReviewerConfigPathInChangedFiles([p]) &&
          !p.startsWith('.github/') &&
          !p.startsWith('eggy/') &&
          !p.endsWith('.md')
      )
    ) {
      warnings.push(
        'Reviewer configuration file modified alongside source code in this PR; some AI review apps pause auto-approvals until config changes land on the default branch.'
      )
    }
  } catch {
    // Non-fatal diff inspection
  }

  const isStagingOrHotfixPushTarget =
    targetBaseBranch === 'release' ||
    targetBaseBranch.startsWith('release/') ||
    targetBaseBranch === releaseStem ||
    targetBaseBranch.startsWith(`${releaseStem}/`) ||
    targetBaseBranch === 'hotfix' ||
    targetBaseBranch.startsWith('hotfix/') ||
    targetBaseBranch === hotfixStem ||
    targetBaseBranch.startsWith(`${hotfixStem}/`)

  if (isStagingOrHotfixPushTarget) {
    if (!currentBranch.startsWith('fix/') || currentBranch.length <= 'fix/'.length) {
      throw new CliError(
        `Pull Requests targeting '${targetBaseBranch}' must originate from a 'fix/...' branch without breaking changes (got '${currentBranch}').`
      )
    }
    const parsedPushTaskHeader = parseConventionalCommitHeader(firstCommitTitle)
    if (!parsedPushTaskHeader || parsedPushTaskHeader.type !== 'fix' || parsedPushTaskHeader.breaking) {
      throw new CliError(
        `Pull Requests targeting '${targetBaseBranch}' strictly accept non-breaking 'fix' tasks only (got '${firstCommitTitle}'). Run 'eggy task feat "<summary>"' to branch non-fix work from '${repoCfg.devBranch}'.`
      )
    }
    try {
      const aheadRawLog = exec(
        'git',
        ['log', '--no-merges', '--format=%H%x1f%s%x1f%b%x1e', `origin/${targetBaseBranch}..HEAD`],
        { cwd: repoRoot, env: gitLocalEnv }
      )
      for (const rec of aheadRawLog.split('\x1e')) {
        const trimmedRec = rec.trim()
        if (!trimmedRec) continue
        const [cSha = '', cSubj = '', cBody = ''] = trimmedRec.split('\x1f')
        const parsedCommitHdr = parseConventionalCommitHeader(cSubj.trim())
        if (parsedCommitHdr?.breaking || /^BREAKING[ -]CHANGE:/m.test(cBody)) {
          throw new CliError(
            `Breaking commit '${cSubj.trim()}' (${cSha.slice(0, 7)}) is not allowed on '${currentBranch}' targeting '${targetBaseBranch}'.`
          )
        }
        if (parsedCommitHdr && parsedCommitHdr.type !== 'fix') {
          throw new CliError(
            `Non-fix commit '${cSubj.trim()}' (${cSha.slice(0, 7)}) is not allowed on '${currentBranch}' targeting '${targetBaseBranch}' — '${targetBaseBranch}' strictly accepts non-breaking 'fix' commits only.`
          )
        }
      }
    } catch (err) {
      if (err instanceof CliError) throw err
    }
  }

  const countCommitsBehindBase = (): number => {
    const countRaw = exec(
      'git',
      ['rev-list', '--count', `HEAD..origin/${targetBaseBranch}`],
      { cwd: repoRoot, env: gitLocalEnv }
    ).trim()
    return Number.parseInt(countRaw, 10) || 0
  }

  // Step 5: Push local branch to `origin/<currentBranch>` (only use `--force-with-lease` when local branch was rebased onto a replayed base and `origin/<currentBranch>` is not an ancestor of `HEAD`)
  log(`Pushing '${currentBranch}' (${headSha.slice(0, 7)}) to 'origin'...`)
  try {
    const pushArgs = needsForceWithLease
      ? [
          ...credArgs,
          'push',
          ...(committed.remoteBranchSha
            ? [`--force-with-lease=refs/heads/${currentBranch}:${committed.remoteBranchSha}`]
            : ['--force-with-lease']),
          '--set-upstream',
          'origin',
          currentBranch
        ]
      : [...credArgs, 'push', '--set-upstream', 'origin', currentBranch]
    exec('git', pushArgs, {
      cwd: repoRoot,
      env: gitNetEnv,
      timeoutMs: gitNetworkTimeoutMs
    })
  } catch (err) {
    throw new CliError(
      `Failed to push '${currentBranch}' to remote 'origin': ${formatGitExecError(err)}`
    )
  }

  // Step 6: Re-verify remote `<targetBaseBranch>` lock, find/auto-create matching Issue, then open Draft PR & assign committer
  const isSystemSyncBranch = isSystemMainToDevSyncBranch(currentBranch, repoCfg.mainBranch)
  await assertRemoteTargetBranchUnlocked(
    undefined,
    options.draftOnly || options.asyncMode ? 'draft' : 'ready-or-merge'
  )

  const existingPrsRes = await client.request<
    Array<{
      number?: unknown
      node_id?: unknown
      title?: unknown
      body?: unknown
      html_url?: unknown
      draft?: unknown
      user?: { login?: unknown } | null
    }>
  >(
    `${repoPath}/pulls?state=open&head=${encodeURIComponent(`${owner}:${currentBranch}`)}&base=${encodeURIComponent(targetBaseBranch)}`
  )
  const existingPr =
    existingPrsRes.ok && Array.isArray(existingPrsRes.data) ? existingPrsRes.data[0] : undefined
  const prAuthorLogin =
    typeof existingPr?.user?.login === 'string' && existingPr.user.login.trim()
      ? existingPr.user.login.trim()
      : identity.login
  const preservedSyncMeta = isSystemSyncBranch
    ? parseTier3SyncMetaComment(existingPr?.body)
    : null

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

  if (isSystemSyncBranch && existingPr && typeof existingPr.title === 'string' && existingPr.title.trim()) {
    const existingPrTitle = existingPr.title.trim()
    const prLinkedNums = extractIssueNumbersFromPrBody(existingPr.body)
    if (issuesRes.ok && prLinkedNums.length > 0) {
      const linkedOpen = issuesRes.items.find(
        (it) => typeof it.number === 'number' && prLinkedNums.includes(it.number)
      )
      if (linkedOpen && typeof linkedOpen.number === 'number') {
        matchedIssue = {
          number: linkedOpen.number,
          nodeId: typeof linkedOpen.node_id === 'string' ? linkedOpen.node_id : '',
          title:
            typeof linkedOpen.title === 'string' && linkedOpen.title.trim()
              ? linkedOpen.title.trim()
              : existingPrTitle,
          htmlUrl: typeof linkedOpen.html_url === 'string' ? linkedOpen.html_url : ''
        }
      }
    }
    if (!matchedIssue && issuesRes.ok) {
      const titleMatch = issuesRes.items.find(
        (it) =>
          typeof it.number === 'number' &&
          typeof it.title === 'string' &&
          it.title.trim().toLowerCase() === existingPrTitle.toLowerCase()
      )
      if (titleMatch && typeof titleMatch.number === 'number') {
        matchedIssue = {
          number: titleMatch.number,
          nodeId: typeof titleMatch.node_id === 'string' ? titleMatch.node_id : '',
          title: String(titleMatch.title).trim(),
          htmlUrl: typeof titleMatch.html_url === 'string' ? titleMatch.html_url : ''
        }
      }
    }
  }

  if (issuesRes.ok && !matchedIssue) {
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
    const validConfiguredOpenMatch =
      configuredOpenMatch &&
      typeof configuredOpenMatch.title === 'string' &&
      doesCommitTitleMatchBranchSlug(configuredOpenMatch.title, currentBranch)
        ? configuredOpenMatch
        : undefined
    const explicitMatchesBranch =
      Boolean(validatedExplicitTitle) &&
      doesCommitTitleMatchBranchSlug(validatedExplicitTitle!, currentBranch)

    const exactByTitle =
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
      )

    if (
      explicitMatchesBranch &&
      validConfiguredOpenMatch &&
      typeof validConfiguredOpenMatch.number === 'number' &&
      !exactByTitle &&
      String(validConfiguredOpenMatch.title ?? '').trim() !== firstCommitTitle
    ) {
      log(
        `Updating linked GitHub Issue #${validConfiguredOpenMatch.number} title casing to '${firstCommitTitle}' (preserving 1:1 branch slug '${currentBranch}')...`
      )
      const renameIssueRes = await client.request<{
        number?: unknown
        node_id?: unknown
        title?: unknown
        html_url?: unknown
      }>(`${repoPath}/issues/${validConfiguredOpenMatch.number}`, {
        method: 'PATCH',
        body: { title: firstCommitTitle }
      })
      if (renameIssueRes.ok) {
        matchedIssue = {
          number: validConfiguredOpenMatch.number,
          nodeId:
            typeof renameIssueRes.data?.node_id === 'string'
              ? renameIssueRes.data.node_id
              : typeof validConfiguredOpenMatch.node_id === 'string'
                ? validConfiguredOpenMatch.node_id
                : '',
          title:
            typeof renameIssueRes.data?.title === 'string' && renameIssueRes.data.title.trim()
              ? renameIssueRes.data.title.trim()
              : firstCommitTitle,
          htmlUrl:
            typeof renameIssueRes.data?.html_url === 'string'
              ? renameIssueRes.data.html_url
              : typeof validConfiguredOpenMatch.html_url === 'string'
                ? validConfiguredOpenMatch.html_url
                : ''
        }
      }
    }

    if (!matchedIssue) {
      const exact =
        (explicitMatchesBranch ? undefined : validConfiguredOpenMatch) ??
        exactByTitle ??
        validConfiguredOpenMatch

      if (exact && typeof exact.number === 'number') {
        matchedIssue = {
          number: exact.number,
          nodeId: typeof exact.node_id === 'string' ? exact.node_id : '',
          title: typeof exact.title === 'string' ? exact.title.trim() : firstCommitTitle,
          htmlUrl: typeof exact.html_url === 'string' ? exact.html_url : ''
        }
      }
    }
  }

  if (!matchedIssue && createIssue) {
    log(`Creating matching GitHub Issue '${firstCommitTitle}'...`)
    const autoIssueBody = ensureEggyTaskIssueBodyWithMandatoryChecklist(
      [
        '## Summary',
        '',
        `Track implementation and delivery for branch \`${currentBranch}\` (\`${firstCommitTitle}\`).`,
        '',
        `<!-- eggy-existing-branch: ${currentBranch} -->`
      ].join('\n'),
      {
        taskType: parseConventionalCommitHeader(firstCommitTitle)?.type ?? currentBranch.split('/')[0] ?? 'feat',
        branchName: currentBranch,
        baseBranch: targetBaseBranch
      }
    )
    matchedIssue = await client.createIssue!(
      owner,
      repo,
      firstCommitTitle,
      autoIssueBody
    )
    issueAutoCreated = true
    if (matchedIssue?.htmlUrl) {
      log(`Linked GitHub Issue #${matchedIssue.number}: ${matchedIssue.htmlUrl}`)
    }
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

  const prTitle =
    matchedIssue?.title ||
    (isSystemSyncBranch && typeof existingPr?.title === 'string' && existingPr.title.trim()
      ? existingPr.title.trim()
      : firstCommitTitle)
  const branchCommitsForPr: Array<{ sha: string; subject: string; body: string }> = []
  try {
    const commitRangeSpec = isSystemSyncBranch
      ? `origin/${repoCfg.mainBranch}..HEAD`
      : `origin/${targetBaseBranch}...HEAD`
    const rawLog = exec(
      'git',
      [
        'log',
        '--reverse',
        '--no-merges',
        '--cherry-pick',
        '--right-only',
        '--format=%H%x1f%s%x1f%b%x1e',
        commitRangeSpec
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
  if (isSystemSyncBranch && preservedSyncMeta) {
    const encodedMeta = encodeTier3SyncMetaComment(preservedSyncMeta)
    if (encodedMeta && !parseTier3SyncMetaComment(prBody)) {
      prBody = `${prBody}\n\n${encodedMeta}`
    }
  }

  let prNumber = 0
  let prNodeId = ''
  let prHtmlUrl = ''
  let prIsDraft = true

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
    let createPrRes = await client.request<{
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
    if (
      !createPrRes.ok &&
      isGitHubDraftPrPlanRestrictionError(createPrRes.status, createPrRes.errorMessage)
    ) {
      const draftWarn =
        'GitHub Free blocks Draft Pull Requests on private organization repositories; opening non-Draft Pull Request under Eggy software CI/review gates — upgrade organization to GitHub Team/Enterprise to enable Draft PRs.'
      if (!warnings.includes(draftWarn)) warnings.push(draftWarn)
      log(`⚠️  ${draftWarn}`)
      createPrRes = await client.request<{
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
          draft: false
        }
      })
    }
    if (!createPrRes.ok || typeof createPrRes.data?.number !== 'number') {
      throw new CliError(
        `Failed to create Draft Pull Request into '${targetBaseBranch}' (${createPrRes.errorMessage}).`
      )
    }
    prNumber = createPrRes.data.number
    prNodeId = typeof createPrRes.data.node_id === 'string' ? createPrRes.data.node_id : ''
    prHtmlUrl = typeof createPrRes.data.html_url === 'string' ? createPrRes.data.html_url : ''
    prIsDraft = Boolean(createPrRes.data.draft ?? true)
    if (prHtmlUrl) {
      log(`Opened Draft Pull Request #${prNumber}: ${prHtmlUrl}`)
    }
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
      commitDescription: branchCommitDescription,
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

  async function fetchAllCheckRunsForSha(sha: string): Promise<{
    runs: Array<{
      id?: unknown
      name?: unknown
      status?: unknown
      conclusion?: unknown
      started_at?: unknown
      completed_at?: unknown
      html_url?: unknown
      details_url?: unknown
      check_suite?: { id?: unknown } | null
      app?: { slug?: unknown } | null
      output?: { title?: unknown; summary?: unknown } | null
    }>
    apiError: boolean
    retryAfterMs: number
  }> {
    const allRuns: Array<{
      id?: unknown
      name?: unknown
      status?: unknown
      conclusion?: unknown
      started_at?: unknown
      completed_at?: unknown
      html_url?: unknown
      details_url?: unknown
      check_suite?: { id?: unknown } | null
      app?: { slug?: unknown } | null
      output?: { title?: unknown; summary?: unknown } | null
    }> = []
    for (let page = 1; page <= 10; page += 1) {
      const baseCheckPath = `${repoPath}/commits/${encodeURIComponent(sha)}/check-runs?per_page=100`
      const pagePath = page === 1 ? baseCheckPath : `${baseCheckPath}&page=${page}`
      const res = await client.request<{
        total_count?: unknown
        check_runs?: Array<{
          id?: unknown
          name?: unknown
          status?: unknown
          conclusion?: unknown
          started_at?: unknown
          completed_at?: unknown
          html_url?: unknown
          details_url?: unknown
          check_suite?: { id?: unknown } | null
          app?: { slug?: unknown } | null
          output?: { title?: unknown; summary?: unknown } | null
        }>
      }>(pagePath)
      if (!res.ok) {
        const isRateLimit =
          res.status === 429 ||
          (res.status === 403 &&
            (res.headers?.['x-ratelimit-remaining'] === '0' ||
              Boolean(res.headers?.['retry-after']) ||
              /rate limit|secondary rate limit/i.test(res.errorMessage)))
        if (res.status === 401 || (res.status === 403 && !isRateLimit)) {
          throw new CliError(
            `GitHub API access failed while reading check runs for PR #${prNumber} (HTTP ${res.status}: ${res.errorMessage}). Re-authenticate via 'gh auth login' or inspect ${prHtmlUrl}/checks.`
          )
        }
        const retrySec = Number.parseInt(res.headers?.['retry-after'] || '', 10)
        const retryAfterMs =
          Number.isFinite(retrySec) && retrySec > 0 ? Math.min(retrySec * 1000, 60_000) : 10_000
        return { runs: allRuns, apiError: res.status !== 404, retryAfterMs }
      }
      const pageRuns = Array.isArray(res.data?.check_runs) ? res.data.check_runs : []
      allRuns.push(...pageRuns)
      if (pageRuns.length < 100) break
    }
    const maxActiveIdByKey = new Map<string, number>()
    for (const run of allRuns) {
      const id = typeof run.id === 'number' ? run.id : -1
      const name = typeof run.name === 'string' ? run.name.trim().toLowerCase() : ''
      const slug = typeof run.app?.slug === 'string' ? run.app.slug.trim().toLowerCase() : ''
      const conclusion =
        typeof run.conclusion === 'string' ? run.conclusion.trim().toLowerCase() : ''
      if (id >= 0 && name && conclusion !== 'cancelled') {
        const key = `${slug}::${name}`
        const prev = maxActiveIdByKey.get(key) ?? -1
        if (id > prev) maxActiveIdByKey.set(key, id)
      }
    }
    const filteredRuns = allRuns.filter((run) => {
      const conclusion =
        typeof run.conclusion === 'string' ? run.conclusion.trim().toLowerCase() : ''
      if (conclusion !== 'cancelled') return true
      const id = typeof run.id === 'number' ? run.id : -1
      const name = typeof run.name === 'string' ? run.name.trim().toLowerCase() : ''
      const slug = typeof run.app?.slug === 'string' ? run.app.slug.trim().toLowerCase() : ''
      if (id < 0 || !name) return true
      const activeId = maxActiveIdByKey.get(`${slug}::${name}`)
      return activeId === undefined || activeId <= id
    })
    return { runs: filteredRuns, apiError: false, retryAfterMs: 0 }
  }

  async function inspectPullRequestLifecycle(): Promise<{
    state: string
    merged: boolean
    mergedSha: string | null
    mergeable: boolean | null
    mergeableState: string
  }> {
    try {
      const res = await client.request<{
        state?: unknown
        merged?: unknown
        merge_commit_sha?: unknown
        mergeable?: unknown
        mergeable_state?: unknown
      }>(`${repoPath}/pulls/${prNumber}`)
      if (!res.ok || !res.data) {
        if (res.status === 401) {
          throw new CliError(
            `GitHub API access failed while inspecting Pull Request #${prNumber} (HTTP ${res.status}: ${res.errorMessage}). Inspect ${prHtmlUrl}.`
          )
        }
        return { state: 'open', merged: false, mergedSha: null, mergeable: null, mergeableState: 'unknown' }
      }
      return {
        state: typeof res.data.state === 'string' ? res.data.state.toLowerCase() : 'open',
        merged: res.data.merged === true,
        mergedSha: typeof res.data.merge_commit_sha === 'string' ? res.data.merge_commit_sha : null,
        mergeable: typeof res.data.mergeable === 'boolean' ? res.data.mergeable : null,
        mergeableState:
          typeof res.data.mergeable_state === 'string' ? res.data.mergeable_state.toLowerCase() : 'unknown'
      }
    } catch (err) {
      if (err instanceof CliError) throw err
      return { state: 'open', merged: false, mergedSha: null, mergeable: null, mergeableState: 'unknown' }
    }
  }

  async function enrichCheckFailuresWithAnnotations(
    failures: PushCheckFailure[]
  ): Promise<PushCheckFailure[]> {
    const targets = failures.filter((f) => typeof f.id === 'number' && f.id > 0).slice(0, 5)
    if (targets.length === 0) return failures
    await Promise.all(
      targets.map(async (failure) => {
        try {
          const [annRes, jobRes] = await Promise.all([
            client.request<
              Array<{
                path?: unknown
                start_line?: unknown
                annotation_level?: unknown
                title?: unknown
                message?: unknown
              }>
            >(`${repoPath}/check-runs/${failure.id}/annotations?per_page=10`),
            failure.appSlug === 'github-actions'
              ? client.request<{
                  steps?: Array<{ name?: unknown; conclusion?: unknown; number?: unknown }>
                }>(`${repoPath}/actions/jobs/${failure.id}`)
              : Promise.resolve({ ok: false, status: 404, data: null, errorMessage: '', headers: {} })
          ])
          if (jobRes.ok && Array.isArray(jobRes.data?.steps)) {
            const failedStep = jobRes.data.steps.find(
              (s) =>
                typeof s.conclusion === 'string' &&
                ['failure', 'timed_out', 'cancelled'].includes(s.conclusion.toLowerCase()) &&
                typeof s.name === 'string' &&
                s.name.trim()
            )
            if (failedStep && typeof failedStep.name === 'string') {
              const stepPrefix = `Failing step: '${failedStep.name.trim()}'`
              failure.summary = failure.summary
                ? `${stepPrefix} — ${failure.summary}`
                : stepPrefix
            }
          }
          if (!annRes.ok || !Array.isArray(annRes.data)) return
          const parsed: PushCheckAnnotation[] = []
          for (const item of annRes.data) {
            const level = typeof item.annotation_level === 'string' ? item.annotation_level : 'failure'
            if (level === 'notice') continue
            const msg = cleanGitHubMarkdownForTerminal(item.message, 240)
            const title = cleanGitHubMarkdownForTerminal(item.title, 120)
            const path = typeof item.path === 'string' ? item.path.trim() : ''
            if (!msg && !title) continue
            parsed.push({
              path: path || '(repository)',
              ...(typeof item.start_line === 'number' && item.start_line > 0
                ? { line: item.start_line }
                : {}),
              level,
              ...(title ? { title } : {}),
              message: msg
            })
            if (parsed.length >= 5) break
          }
          if (parsed.length > 0) {
            failure.annotations = parsed
          }
        } catch {
          // Best-effort annotation enrichment
        }
      })
    )
    return failures
  }

  let wasPromotedFromDraft = false
  let readyTransitionAtMs = 0
  let readyTimestampFromServer = false
  const preReadyCompletedCrCheckIds = new Set<number>()
  const preReadyCompletedCrStatusKeys = new Set<string>()

  // Helper to inspect Check Runs + legacy Commit Statuses on `headSha`
  async function inspectCommitChecks(includeCodeRabbit: boolean): Promise<{
    pending: string[]
    waitingChecks: Array<{ name: string; detailsUrl: string }>
    failures: PushCheckFailure[]
    totalSeen: number
    seenLowerNames: Set<string>
    codeRabbitCheckDone: boolean
    codeRabbitCheckSeen: boolean
    codeRabbitAppSeenAny: boolean
    onlyQueuedCodeRabbitPending: boolean
    completedCodeRabbitCheckIds: number[]
    completedCodeRabbitStatusKeys: string[]
    apiError: boolean
    retryAfterMs: number
  }> {
    const [checkRunsFetch, statusRes] = await Promise.all([
      fetchAllCheckRunsForSha(headSha),
      client.request<{
        state?: unknown
        statuses?: Array<{
          context?: unknown
          state?: unknown
          target_url?: unknown
          description?: unknown
          updated_at?: unknown
          created_at?: unknown
        }>
      }>(`${repoPath}/commits/${encodeURIComponent(headSha)}/status`)
    ])
    const statusRateLimited =
      !statusRes.ok &&
      (statusRes.status === 429 ||
        (statusRes.status === 403 &&
          (statusRes.headers?.['x-ratelimit-remaining'] === '0' ||
            Boolean(statusRes.headers?.['retry-after']) ||
            /rate limit|secondary rate limit/i.test(statusRes.errorMessage))))
    if (
      !statusRes.ok &&
      (statusRes.status === 401 || (statusRes.status === 403 && !statusRateLimited))
    ) {
      throw new CliError(
        `GitHub API access failed while reading commit statuses for PR #${prNumber} (HTTP ${statusRes.status}: ${statusRes.errorMessage}). Inspect ${prHtmlUrl}/checks.`
      )
    }

    const statusTransientErr =
      !statusRes.ok &&
      (statusRes.status === 429 || statusRateLimited || statusRes.status >= 500 || statusRes.status === 0)
    const apiError = checkRunsFetch.apiError || statusTransientErr
    const retryAfterMs = Math.max(
      checkRunsFetch.retryAfterMs,
      statusTransientErr ? 10_000 : 0
    )

    const latestByName = new Map<string, CheckRunSummary>()
    for (const raw of checkRunsFetch.runs) {
      const name = typeof raw.name === 'string' ? raw.name.trim() : ''
      if (!name) continue
      const appSlug = typeof raw.app?.slug === 'string' ? raw.app.slug : ''
      const suiteId =
        typeof raw.check_suite?.id === 'number' || typeof raw.check_suite?.id === 'string'
          ? String(raw.check_suite.id)
          : ''
      const compositeKey = `${appSlug}::${suiteId}::${name}`
      const candidateId = typeof raw.id === 'number' ? raw.id : undefined
      const existing = latestByName.get(compositeKey)
      if (
        existing?.id !== undefined &&
        candidateId !== undefined &&
        candidateId < existing.id
      ) {
        continue
      }
      const rawTitle = cleanGitHubMarkdownForTerminal(raw.output?.title, 180)
      const rawSummary = cleanGitHubMarkdownForTerminal(raw.output?.summary, 240)
      latestByName.set(compositeKey, {
        id: candidateId,
        name,
        status: typeof raw.status === 'string' ? raw.status : 'queued',
        conclusion: typeof raw.conclusion === 'string' ? raw.conclusion : null,
        appSlug,
        detailsUrl:
          (typeof raw.details_url === 'string' && raw.details_url) ||
          (typeof raw.html_url === 'string' && raw.html_url) ||
          '',
        summary: rawTitle && rawSummary && rawTitle !== rawSummary ? `${rawTitle}: ${rawSummary}` : rawTitle || rawSummary,
        completedAtMs: parseIsoTimestampMs(raw.completed_at)
      })
    }

    const seenLowerNames = new Set<string>()
    const pending: string[] = []
    const waitingChecks: Array<{ name: string; detailsUrl: string }> = []
    const failures: PushCheckFailure[] = []
    let codeRabbitCheckSeen = false
    let codeRabbitCheckDone = true
    let codeRabbitAppSeenAny = false
    let nonQueuedOrNonCrPendingCount = 0
    const completedCodeRabbitCheckIds: number[] = []
    const completedCodeRabbitStatusKeys: string[] = []

    for (const check of latestByName.values()) {
      seenLowerNames.add(check.name.toLowerCase())
      const isCr = isCodeRabbitCheck(check)
      if (isCr) {
        codeRabbitAppSeenAny = true
        if (check.status === 'completed' && check.id !== undefined) {
          completedCodeRabbitCheckIds.push(check.id)
        }
        const readyCutoffMs = readyTimestampFromServer
          ? readyTransitionAtMs
          : readyTransitionAtMs - 2_000
        const isStaleDraftCr =
          includeCodeRabbit &&
          wasPromotedFromDraft &&
          check.status === 'completed' &&
          ((check.id !== undefined && preReadyCompletedCrCheckIds.has(check.id)) ||
            (check.completedAtMs !== null && check.completedAtMs < readyCutoffMs) ||
            isDraftSkippedCodeRabbitText(check.summary) ||
            (check.conclusion?.toLowerCase() === 'skipped' &&
              (!check.summary || /\bdraft\b/i.test(check.summary))))
        if (isStaleDraftCr) {
          continue
        }
        codeRabbitCheckSeen = true
        if (check.status !== 'completed') {
          codeRabbitCheckDone = false
        }
        if (!includeCodeRabbit) {
          continue
        }
      }

      if (check.status !== 'completed') {
        const lowerStatus = check.status.toLowerCase()
        if (!isCr || lowerStatus !== 'queued') {
          nonQueuedOrNonCrPendingCount += 1
        }
        if (lowerStatus === 'waiting' || lowerStatus === 'requested') {
          waitingChecks.push({ name: check.name, detailsUrl: check.detailsUrl || `${prHtmlUrl}/checks` })
        }
        pending.push(check.name)
      } else if (isFailingConclusion(check.conclusion)) {
        failures.push({
          ...(check.id !== undefined ? { id: check.id } : {}),
          name: check.name,
          conclusion: check.conclusion ?? 'failure',
          ...(check.appSlug ? { appSlug: check.appSlug } : {}),
          category: classifyCheckFailureCategory(check),
          detailsUrl: check.detailsUrl || undefined,
          summary: check.summary || undefined
        })
      }
    }

    const latestStatusByCtx = new Map<
      string,
      { state: string; url: string; description: string; updatedAtMs: number | null }
    >()
    for (const st of statusRes.data?.statuses ?? []) {
      const ctx = typeof st.context === 'string' ? st.context.trim() : ''
      if (!ctx || latestStatusByCtx.has(ctx)) continue
      latestStatusByCtx.set(ctx, {
        state: typeof st.state === 'string' ? st.state : 'pending',
        url: typeof st.target_url === 'string' ? st.target_url : '',
        description: cleanGitHubMarkdownForTerminal(st.description, 240),
        updatedAtMs: parseIsoTimestampMs(st.updated_at ?? st.created_at)
      })
    }

    for (const [ctx, st] of latestStatusByCtx.entries()) {
      seenLowerNames.add(ctx.toLowerCase())
      const isCrStatus = ctx.toLowerCase().includes('coderabbit')
      if (isCrStatus) {
        codeRabbitAppSeenAny = true
        const statusKey = `${ctx.toLowerCase()}::${st.updatedAtMs ?? ''}`
        if (st.state !== 'pending') {
          completedCodeRabbitStatusKeys.push(statusKey)
        }
        const statusReadyCutoffMs = readyTimestampFromServer
          ? readyTransitionAtMs
          : readyTransitionAtMs - 2_000
        const isStaleDraftStatus =
          includeCodeRabbit &&
          wasPromotedFromDraft &&
          st.state !== 'pending' &&
          (preReadyCompletedCrStatusKeys.has(statusKey) ||
            (st.updatedAtMs !== null && st.updatedAtMs < statusReadyCutoffMs) ||
            isDraftSkippedCodeRabbitText(st.description))
        if (isStaleDraftStatus) {
          continue
        }
        codeRabbitCheckSeen = true
        if (st.state === 'pending') codeRabbitCheckDone = false
        if (!includeCodeRabbit) continue
      }
      if (st.state === 'pending') {
        nonQueuedOrNonCrPendingCount += 1
        pending.push(ctx)
      } else if (st.state === 'failure' || st.state === 'error') {
        failures.push({
          name: ctx,
          conclusion: st.state,
          category: classifyCheckFailureCategory({ name: ctx }),
          detailsUrl: st.url || undefined,
          summary: st.description || undefined
        })
      }
    }

    return {
      pending,
      waitingChecks,
      failures,
      totalSeen: latestByName.size + latestStatusByCtx.size,
      seenLowerNames,
      codeRabbitCheckDone,
      codeRabbitCheckSeen,
      codeRabbitAppSeenAny,
      onlyQueuedCodeRabbitPending: pending.length > 0 && nonQueuedOrNonCrPendingCount === 0,
      completedCodeRabbitCheckIds,
      completedCodeRabbitStatusKeys,
      apiError,
      retryAfterMs
    }
  }

  async function waitForCiChecksGate(stageLabel: string): Promise<
    | { outcome: 'passed' }
    | { outcome: 'already-merged'; mergedSha: string | null }
    | { outcome: 'failed'; failures: PushCheckFailure[] }
  > {
    const checksUrl = prHtmlUrl ? `${prHtmlUrl}/checks` : `${actionsWebOrigin}/${fullRepo}/actions`
    log(
      `Waiting for CI${repoCfg.tester.provider === 'codecov' ? ' & Codecov' : ''} checks on ${stageLabel} PR #${prNumber} — watch live at ${checksUrl} ...`
    )
    const waitStart = Date.now()
    startWaitBudget()
    let lastHeartbeatAt = waitStart
    let lastPendingSig = ''
    let emptyCheckPolls = 0
    let missingRequiredPolls = 0
    let cancelledGracePolls = 0
    let warnedWaitingEnv = false
    const maxEmptyCheckPolls = pollIntervalMs >= 1_000 ? 8 : 2
    const maxMissingRequiredPolls = pollIntervalMs >= 1_000 ? 12 : 2
    const maxCancelledGracePolls = pollIntervalMs >= 1_000 ? 6 : 2

    while (true) {
      const [snap, lifecycle] = await Promise.all([
        inspectCommitChecks(false),
        inspectPullRequestLifecycle()
      ])
      if (lifecycle.merged) {
        log(`Pull Request #${prNumber} was already merged automatically into '${targetBaseBranch}'.`)
        return { outcome: 'already-merged', mergedSha: lifecycle.mergedSha }
      }
      if (lifecycle.state === 'closed') {
        throw new CliError(
          `Pull Request #${prNumber} was closed before checks finished (${prHtmlUrl}).`
        )
      }
      if (snap.apiError) {
        const waitMs = Math.max(pollIntervalMs, snap.retryAfterMs)
        const sec = Math.max(1, Math.round(waitMs / 1000))
        log(`GitHub API rate-limited or transient error while polling checks on PR #${prNumber}; backing off ${sec}s...`)
        if (Date.now() >= workflowDeadlineAt) {
          throw new CliError(
            `Timed out waiting for GitHub checks API on PR #${prNumber} (${checksUrl}). Re-run 'eggy push' shortly.`
          )
        }
        await sleep(Math.min(waitMs, Math.max(25, workflowDeadlineAt - Date.now())))
        continue
      }

      if (snap.waitingChecks.length > 0 && !warnedWaitingEnv) {
        warnedWaitingEnv = true
        for (const wc of snap.waitingChecks) {
          warnings.push(
            `Check '${wc.name}' is in 'waiting' status (manual deployment/environment approval may be required): ${wc.detailsUrl}`
          )
        }
      }

      if (snap.failures.length > 0) {
        const onlyCancelled = snap.failures.every(
          (f) => f.conclusion.toLowerCase() === 'cancelled'
        )
        if (onlyCancelled && cancelledGracePolls < maxCancelledGracePolls) {
          cancelledGracePolls += 1
          if (Date.now() >= workflowDeadlineAt) {
            const enrichedFailures = await enrichCheckFailuresWithAnnotations(snap.failures)
            return { outcome: 'failed', failures: enrichedFailures }
          }
          await sleep(pollIntervalMs)
          continue
        }
        const enrichedFailures = await enrichCheckFailuresWithAnnotations(snap.failures)
        return { outcome: 'failed', failures: enrichedFailures }
      } else {
        cancelledGracePolls = 0
      }

      const missingRequired = repoCfg.expectedRequiredChecks.filter(
        (reqName) => !snap.seenLowerNames.has(reqName.toLowerCase())
      )

      if (snap.pending.length === 0) {
        if (missingRequired.length > 0 && missingRequiredPolls < maxMissingRequiredPolls) {
          missingRequiredPolls += 1
        } else if (snap.totalSeen > 0 || emptyCheckPolls >= maxEmptyCheckPolls) {
          if (missingRequired.length > 0) {
            if (repoCfg.expectedRequiredChecks.length > 0 && snap.totalSeen === 0) {
              throw new CliError(
                `Required check(s) [${missingRequired.join(', ')}] never registered on PR #${prNumber} (${checksUrl}). Verify GitHub Actions / required apps are enabled.`
              )
            }
            warnings.push(
              `Expected required check(s) [${missingRequired.join(', ')}] did not register on '${fullRepo}' within cold-start grace window; continuing.`
            )
          }
          return { outcome: 'passed' }
        } else {
          emptyCheckPolls += 1
        }
      }

      const now = Date.now()
      const pendingItems =
        snap.pending.length > 0
          ? snap.pending
          : missingRequired.length > 0
            ? missingRequired
            : ['CI checks']
      const pendingSig = [...pendingItems].sort().join(', ')
      if (
        (pollIntervalMs >= 1_000 && pendingSig !== lastPendingSig) ||
        now - lastHeartbeatAt >= 30_000
      ) {
        const elapsedSec = Math.max(1, Math.round((now - waitStart) / 1000))
        log(
          `Still waiting for checks [${pendingSig}] on ${stageLabel} PR #${prNumber} (${elapsedSec}s elapsed)...`
        )
        lastHeartbeatAt = now
      }
      lastPendingSig = pendingSig

      if (now >= workflowDeadlineAt) {
        const waitingFor =
          snap.pending.length > 0
            ? snap.pending.join(', ')
            : missingRequired.length > 0
              ? missingRequired.join(', ')
              : 'checks'
        throw new CliError(
          `Timed out waiting for CI${repoCfg.tester.provider === 'codecov' ? '/Codecov' : ''} checks on PR #${prNumber} (still pending: ${waitingFor}) — ${checksUrl}. Re-run 'eggy push' once checks finish.`
        )
      }
      await sleep(pollIntervalMs)
    }
  }

  // Step 7 & 8: Wait for CI checks while PR is still Draft (or Open if re-pushed)
  const draftCheckGate = await waitForCiChecksGate(prIsDraft ? 'Draft' : 'Open')
  if (draftCheckGate.outcome === 'failed') {
    return {
      status: 'draft-checks-failed',
      repository: fullRepo,
      featureBranch: currentBranch,
      devBranch: targetBaseBranch,
      commitCreated,
      commitTitle: branchCommitTitle,
      commitDescription: branchCommitDescription,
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
      failedChecks: draftCheckGate.failures,
      reviewFindings: [],
      deletedLocalBranches: [],
      preservedLocalBranches: [],
      warnings,
      actor: identity
    }
  }

  // Step 9: Mark Draft PR as "Ready for Review" (unless already merged during Draft wait)
  let mergedSha: string | null = null
  let alreadyMerged = false
  if (draftCheckGate.outcome === 'already-merged') {
    alreadyMerged = true
    mergedSha = draftCheckGate.mergedSha
    prIsDraft = false
  }

  if (!alreadyMerged && prIsDraft) {
    // Snapshot any Draft-phase completed CodeRabbit check-run IDs before transitioning to Ready for Review
    // so stale Draft-skip check runs cannot falsely satisfy the post-Ready CodeRabbit review gate.
    const preReadySnap = await inspectCommitChecks(false)
    for (const crId of preReadySnap.completedCodeRabbitCheckIds) {
      preReadyCompletedCrCheckIds.add(crId)
    }
    for (const statusKey of preReadySnap.completedCodeRabbitStatusKeys) {
      preReadyCompletedCrStatusKeys.add(statusKey)
    }
    wasPromotedFromDraft = true
    readyTransitionAtMs = Date.now()
    log(
      `CI${repoCfg.tester.provider === 'codecov' ? ' & Codecov' : ''} checks passed! Marking Pull Request #${prNumber} as 'Ready for Review'...`
    )
    if (!prNodeId) {
      const prInfoRes = await client.request<{ node_id?: unknown }>(`${repoPath}/pulls/${prNumber}`)
      if (prInfoRes.ok && typeof prInfoRes.data?.node_id === 'string') {
        prNodeId = prInfoRes.data.node_id
      }
    }
    if (prNodeId && client.graphql) {
      const readyRes = await client.graphql<{
        markPullRequestReadyForReview?: { pullRequest?: { isDraft?: boolean; updatedAt?: unknown } }
      }>(
        `mutation($input: MarkPullRequestReadyForReviewInput!) {
          markPullRequestReadyForReview(input: $input) {
            pullRequest { isDraft updatedAt }
          }
        }`,
        { input: { pullRequestId: prNodeId } }
      )
      if (!readyRes.ok) {
        throw new CliError(
          `Failed to mark Pull Request #${prNumber} Ready for Review (${readyRes.errorMessage}).`
        )
      }
      const serverReadyMs = parseIsoTimestampMs(
        readyRes.data?.markPullRequestReadyForReview?.pullRequest?.updatedAt
      )
      if (serverReadyMs !== null) {
        readyTransitionAtMs = serverReadyMs
        readyTimestampFromServer = true
      }
    } else {
      const readyPatchRes = await client.request<{ updated_at?: unknown }>(
        `${repoPath}/pulls/${prNumber}`,
        {
          method: 'PATCH',
          body: { draft: false }
        }
      )
      const serverReadyMs = parseIsoTimestampMs(readyPatchRes.data?.updated_at)
      if (serverReadyMs !== null) {
        readyTransitionAtMs = serverReadyMs
        readyTimestampFromServer = true
      }
    }
    prIsDraft = false
  }

  function isTrustedTriggerCommentAuthor(comment: {
    user?: { login?: unknown; type?: unknown } | null
    author_association?: unknown
  }): boolean {
    const login = typeof comment.user?.login === 'string' ? comment.user.login.trim().toLowerCase() : ''
    if (!login) return false
    if (isVerifiedCodeRabbitBotUser(comment.user) || EXCLUDED_TRIGGER_BOT_LOGINS.has(login)) {
      return false
    }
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
    codeRabbitReviewedTerminalHead: boolean
    codeRabbitSkippedReason: string | null
    changesRequested: boolean
    hasHumanApproval: boolean
    hasMoreThreads: boolean
    reviewDecision: string | null
    apiError: boolean
    findings: PushReviewFinding[]
  }> {
    const [reviewsRes, commentsRes, threadsGql] = await Promise.all([
      fetchPaginatedArray<{
        state?: unknown
        body?: unknown
        html_url?: unknown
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
                reviewDecision?: string | null
                reviewThreads?: {
                  pageInfo?: { hasNextPage?: boolean }
                  nodes?: Array<{
                    isResolved?: boolean
                    isOutdated?: boolean
                    comments?: {
                      nodes?: Array<{
                        body?: string
                        path?: string
                        line?: number | null
                        url?: string
                        author?: { __typename?: string; login?: string } | null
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
                  reviewDecision
                  reviewThreads(first: 100) {
                    pageInfo { hasNextPage }
                    nodes {
                      isResolved
                      isOutdated
                      comments(first: 10) {
                        nodes {
                          body
                          path
                          line
                          url
                          author { __typename login }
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

    const isTransientFetchError = (res: { ok: boolean; status: number }): boolean =>
      !res.ok && (res.status === 429 || res.status === 403 || res.status >= 500 || res.status === 0)
    if (isTransientFetchError(reviewsRes) || isTransientFetchError(commentsRes)) {
      return {
        codeRabbitResponded: false,
        codeRabbitReviewedTerminalHead: false,
        codeRabbitSkippedReason: null,
        changesRequested: false,
        hasHumanApproval: false,
        hasMoreThreads: false,
        reviewDecision: null,
        apiError: true,
        findings: []
      }
    }

    const threadsInspectOk = Boolean(
      threadsGql?.ok && threadsGql?.data?.repository?.pullRequest
    )
    const reviewDecision =
      typeof threadsGql.data?.repository?.pullRequest?.reviewDecision === 'string'
        ? threadsGql.data.repository.pullRequest.reviewDecision
        : null
    const threadNodes = threadsGql.data?.repository?.pullRequest?.reviewThreads?.nodes ?? []
    const hasMoreThreads = Boolean(
      threadsGql.data?.repository?.pullRequest?.reviewThreads?.pageInfo?.hasNextPage
    )
    const blockingThreadNodes = threadNodes.filter((t) => {
      if (t.isResolved || t.isOutdated) return false
      const firstComment = t.comments?.nodes?.[0]
      if (!firstComment) return false
      return !isNonBlockingCodeRabbitThread(firstComment.author, firstComment.body)
    })
    const hasUnresolvedThreads = hasMoreThreads || blockingThreadNodes.length > 0

    const latestReviewStateByAuthor = new Map<
      string,
      { state: string; body: string; htmlUrl: string; isBot: boolean; authorAssociation: string; commitId: string }
    >()
    let codeRabbitReviewedHead = false
    let codeRabbitReviewedTerminalHead = false

    for (const rev of reviewsRes.items) {
      const login = typeof rev.user?.login === 'string' ? rev.user.login.trim() : ''
      const state = typeof rev.state === 'string' ? rev.state.toUpperCase() : ''
      const body = cleanGitHubMarkdownForTerminal(rev.body, 500)
      const htmlUrl = typeof rev.html_url === 'string' ? rev.html_url.trim() : ''
      const commitId = typeof rev.commit_id === 'string' ? rev.commit_id.trim() : ''
      const authorAssociation =
        typeof rev.author_association === 'string' ? rev.author_association.trim().toUpperCase() : ''
      const isCrBot = isVerifiedCodeRabbitBotUser(rev.user)
      const isAnyBot =
        isCrBot ||
        login.toLowerCase().endsWith('[bot]') ||
        (typeof rev.user?.type === 'string' && rev.user.type.toLowerCase() === 'bot')
      if (!login || !state || state === 'PENDING') continue
      if (state === 'DISMISSED') {
        latestReviewStateByAuthor.delete(login)
        continue
      }

      const prev = latestReviewStateByAuthor.get(login)
      const botSupersededOnHead =
        threadsInspectOk &&
        isAnyBot &&
        prev?.state === 'CHANGES_REQUESTED' &&
        prev.commitId !== headSha &&
        commitId === headSha &&
        state === 'COMMENTED' &&
        !hasUnresolvedThreads &&
        reviewDecision !== 'CHANGES_REQUESTED'

      if (state !== 'COMMENTED' || !prev || botSupersededOnHead) {
        latestReviewStateByAuthor.set(login, {
          state,
          body,
          htmlUrl,
          isBot: isAnyBot,
          authorAssociation,
          commitId
        })
      }
      if (isCrBot && (!commitId || commitId === headSha)) {
        codeRabbitReviewedHead = true
        if (commitId === headSha && (state === 'APPROVED' || state === 'CHANGES_REQUESTED')) {
          codeRabbitReviewedTerminalHead = true
        }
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

    const codeRabbitCommentsAfterTrigger = allComments.filter((c, idx) => {
      // Without a trusted trigger for the current head, no CodeRabbit comment can be attributed to it
      // (a previous head's "Review skipped" reply must not satisfy the current head's review gate).
      if (triggerIdx < 0 || idx <= triggerIdx) return false
      return isVerifiedCodeRabbitBotUser(c.user)
    })
    const codeRabbitCommented = codeRabbitCommentsAfterTrigger.length > 0
    let codeRabbitSkippedReason: string | null = null
    for (const c of codeRabbitCommentsAfterTrigger) {
      const cleanedBody = cleanGitHubMarkdownForTerminal(c.body, 300)
      if (/rate limit|review skipped|reviews are paused|configuration error|base branch/i.test(cleanedBody)) {
        codeRabbitSkippedReason = cleanedBody
        break
      }
    }

    const findings: PushReviewFinding[] = []
    let changesRequested = reviewDecision === 'CHANGES_REQUESTED'

    for (const [author, rev] of latestReviewStateByAuthor.entries()) {
      if (rev.state === 'CHANGES_REQUESTED') {
        changesRequested = true
        if (rev.body) {
          findings.push({
            author,
            body: rev.body,
            ...(rev.htmlUrl ? { htmlUrl: rev.htmlUrl } : {})
          })
        }
      }
    }
    const humanApproved = await hasVerifiedPeerHumanApproval({
      reviews: reviewsRes.items,
      headSha,
      prAuthorLogin,
      isOrganizationRepo: repoCfg.accountType === 'organization',
      requestCollaboratorPermission: (login) =>
        client.request<{ permission?: unknown }>(
          `${repoPath}/collaborators/${encodeURIComponent(login)}/permission`
        )
    })

    for (const thread of blockingThreadNodes) {
      const firstComment = thread.comments?.nodes?.[0]
      if (!firstComment) continue
      findings.push({
        author: firstComment.author?.login || 'reviewer',
        path: firstComment.path,
        line: firstComment.line ?? null,
        body: cleanGitHubMarkdownForTerminal(firstComment.body, 500),
        ...(typeof firstComment.url === 'string' && firstComment.url
          ? { htmlUrl: firstComment.url }
          : {})
      })
    }

    return {
      codeRabbitResponded: codeRabbitReviewedHead || codeRabbitCommented,
      codeRabbitReviewedTerminalHead,
      codeRabbitSkippedReason,
      changesRequested,
      hasHumanApproval: humanApproved,
      hasMoreThreads,
      reviewDecision,
      apiError: false,
      findings
    }
  }

  async function runCodeRabbitReviewGate(): Promise<
    | { outcome: 'passed' }
    | { outcome: 'already-merged'; mergedSha: string | null }
    | { outcome: 'checks-failed'; failures: PushCheckFailure[]; findings: PushReviewFinding[] }
    | { outcome: 'changes-requested'; findings: PushReviewFinding[] }
  > {
    startWaitBudget()
    const activeReviewers = resolveConfiguredActiveReviewers(repoCfg.reviewer)
    if (activeReviewers.length === 0) {
      const postReadyCi = await waitForCiChecksGate('Open')
      if (postReadyCi.outcome === 'already-merged') {
        return { outcome: 'already-merged', mergedSha: postReadyCi.mergedSha }
      }
      if (postReadyCi.outcome === 'failed') {
        return { outcome: 'checks-failed', failures: postReadyCi.failures, findings: [] }
      }
      let [snap, lifecycle] = await Promise.all([
        inspectPullRequestReviewsAndThreads(),
        inspectPullRequestLifecycle()
      ])
      for (let retry = 0; retry < 3 && snap.apiError && !lifecycle.merged; retry += 1) {
        await sleep(3000)
        ;[snap, lifecycle] = await Promise.all([
          inspectPullRequestReviewsAndThreads(),
          inspectPullRequestLifecycle()
        ])
      }
      if (lifecycle.merged) {
        return { outcome: 'already-merged', mergedSha: lifecycle.mergedSha }
      }
      if (snap.apiError) {
        throw new CliError(
          `GitHub API error while checking Pull Request #${prNumber} reviews (${prHtmlUrl}). Retry 'eggy push' shortly.`
        )
      }
      hasPeerHumanApproval = snap.hasHumanApproval
      if (snap.changesRequested || snap.findings.length > 0 || snap.hasMoreThreads) {
        return {
          outcome: 'changes-requested',
          findings:
            snap.findings.length > 0
              ? snap.findings
              : [{ author: 'github', body: 'Unresolved review threads or changes requested on Pull Request.' }]
        }
      }
      return { outcome: 'passed' }
    }

    if (!(activeReviewers.length === 1 && activeReviewers[0] === 'coderabbit')) {
      const postReadyCi = await waitForCiChecksGate('Open')
      if (postReadyCi.outcome === 'already-merged') {
        return { outcome: 'already-merged', mergedSha: postReadyCi.mergedSha }
      }
      if (postReadyCi.outcome === 'failed') {
        return { outcome: 'checks-failed', failures: postReadyCi.failures, findings: [] }
      }
      const marker = `<!-- eggy-push-review:${headSha} -->`
      const commentsInit = await fetchPaginatedArray<{
        body?: unknown
        author_association?: unknown
        user?: { login?: unknown; type?: unknown } | null
      }>(`${repoPath}/issues/${prNumber}/comments?per_page=100`)
      const alreadyTriggered =
        commentsInit.ok &&
        commentsInit.items.some(
          (c) => typeof c?.body === 'string' && c.body.includes(marker) && isTrustedTriggerCommentAuthor(c)
        )
      if (!alreadyTriggered) {
        if (activeReviewers.includes('copilot')) {
          await client
            .request(`${repoPath}/pulls/${prNumber}/requested_reviewers`, {
              method: 'POST',
              body: { reviewers: ['copilot-pull-request-reviewer[bot]'] }
            })
            .catch(() => undefined)
        }
        const triggers = activeReviewers
          .map((prov: ActiveReviewerProvider) => getReviewerTriggerCommand(prov))
          .filter(Boolean)
        if (triggers.length > 0) {
          log(`Requesting ${activeReviewers.join(', ')} review on Pull Request #${prNumber}...`)
          await client
            .request(`${repoPath}/issues/${prNumber}/comments`, {
              method: 'POST',
              body: { body: `${triggers.join('\n')}\n${marker}` }
            })
            .catch(() => undefined)
        }
      }
      const readyIso = readyTransitionAtMs ? new Date(readyTransitionAtMs).toISOString() : null
      const maxMultiGracePolls = pollIntervalMs >= 1_000 ? 18 : 3
      let multiPolls = 0
      let providerActivitySeen = false
      for (;;) {
        const [lifecycle, snap, humanSnap] = await Promise.all([
          inspectPullRequestLifecycle(),
          fetchUniversalPrGateSnapshot({ client, owner, repo, prNumber, headSha, providers: activeReviewers, readyAfterIso: readyIso, trustedActorLogin: identity.login }),
          inspectPullRequestReviewsAndThreads()
        ])
        if (lifecycle.merged) return { outcome: 'already-merged', mergedSha: lifecycle.mergedSha }
        if (lifecycle.state === 'closed') {
          throw new CliError(`Pull Request #${prNumber} was closed before review completed (${prHtmlUrl}).`)
        }
        if (snap.apiError || humanSnap.apiError) {
          if (Date.now() >= workflowDeadlineAt) {
            throw new CliError(`GitHub API error while checking Pull Request #${prNumber} reviews (${snap.apiErrorMessage || 'review snapshot unavailable'}). Retry 'eggy push' shortly.`)
          }
          await sleep(pollIntervalMs)
          continue
        }
        hasPeerHumanApproval = humanSnap.hasHumanApproval
        if (snap.providerActivitySeen) providerActivitySeen = true
        if (snap.evalGate.outcome === 'changes_requested' || humanSnap.changesRequested || snap.hasMoreThreads || humanSnap.hasMoreThreads) {
          const mappedFindings: PushReviewFinding[] = snap.evalGate.blockingFindings.map((bf) => ({
            author: bf.authorLogin,
            ...(bf.path ? { path: bf.path } : {}),
            ...(bf.line !== null ? { line: bf.line } : {}),
            body: bf.summary
          }))
          if (mappedFindings.length === 0) {
            mappedFindings.push(
              ...(humanSnap.findings.length > 0
                ? humanSnap.findings
                : [{ author: snap.evalGate.changesRequestedBy[0] ?? 'reviewer', body: 'Changes requested or unresolved blocking review threads on Pull Request.' }])
            )
          }
          return { outcome: 'changes-requested', findings: mappedFindings }
        }
        if (snap.evalGate.outcome === 'passed') return { outcome: 'passed' }
        multiPolls += 1
        if (!providerActivitySeen && multiPolls >= maxMultiGracePolls) {
          warnings.push(`Configured reviewer(s) [${activeReviewers.join(', ')}] did not report a review check on '${fullRepo}'. Proceeding with merge.`)
          return { outcome: 'passed' }
        }
        if (Date.now() >= workflowDeadlineAt) {
          throw new CliError(`Timed out waiting for [${snap.evalGate.pendingProviders.join(', ')}] review on Pull Request #${prNumber} (${prHtmlUrl}).`)
        }
        await sleep(pollIntervalMs)
      }
    }

    const preReviewLifecycle = await inspectPullRequestLifecycle()
    if (preReviewLifecycle.merged) {
      log(`Pull Request #${prNumber} was already merged automatically into '${targetBaseBranch}'.`)
      return { outcome: 'already-merged', mergedSha: preReviewLifecycle.mergedSha }
    }
    if (preReviewLifecycle.state === 'closed') {
      throw new CliError(
        `Pull Request #${prNumber} was closed before review completed (${prHtmlUrl}).`
      )
    }

    const pushReviewMarker = `<!-- eggy-push-review:${headSha} -->`
    const existingCommentsRes = await fetchPaginatedArray<{
      body?: unknown
      author_association?: unknown
      user?: { login?: unknown; type?: unknown } | null
    }>(`${repoPath}/issues/${prNumber}/comments?per_page=100`)
    let alreadyRequestedForSha =
      existingCommentsRes.ok &&
      existingCommentsRes.items.some(
        (c) =>
          typeof c?.body === 'string' &&
          c.body.includes(pushReviewMarker) &&
          isTrustedTriggerCommentAuthor(c)
      )
    if (!alreadyRequestedForSha && wasPromotedFromDraft && pollIntervalMs >= 1_000) {
      const openPrsRes = await client.request<Array<{ number?: unknown; draft?: unknown }>>(
        `${repoPath}/pulls?state=open&per_page=20`
      )
      if (openPrsRes.ok && Array.isArray(openPrsRes.data)) {
        const otherReadyCount = openPrsRes.data.filter(
          (p) => typeof p?.number === 'number' && p.number !== prNumber && !p.draft
        ).length
        if (otherReadyCount > 0) {
          log(
            `Note: ${otherReadyCount} other open Ready Pull Request(s) detected on '${fullRepo}'; CodeRabbit may queue reviews sequentially.`
          )
        }
      }
      const autoWaitStepMs = Math.min(pollIntervalMs, 5_000)
      for (let probe = 0; probe < 3; probe += 1) {
        await sleep(autoWaitStepMs)
        const probeSnap = await inspectCommitChecks(true)
        if (probeSnap.codeRabbitCheckSeen) {
          alreadyRequestedForSha = true
          break
        }
      }
    }
    let triggerPostedOk = false
    if (!alreadyRequestedForSha) {
      log(`Requesting CodeRabbit review on Pull Request #${prNumber}...`)
      const postTriggerRes = await client.request(`${repoPath}/issues/${prNumber}/comments`, {
        method: 'POST',
        body: {
          body: `@coderabbitai review\n${pushReviewMarker}`
        }
      })
      if (!postTriggerRes.ok) {
        warnings.push(
          `Could not post CodeRabbit review trigger comment on PR #${prNumber} (HTTP ${postTriggerRes.status}: ${postTriggerRes.errorMessage}).`
        )
      } else {
        triggerPostedOk = true
      }
    } else {
      log(`Waiting for existing CodeRabbit review on Pull Request #${prNumber}...`)
    }

    const reviewWaitStart = Date.now()
    let lastReviewHeartbeatAt = reviewWaitStart
    let lastCodeRabbitAppSeenAny = preReadyCompletedCrCheckIds.size > 0
    let reviewPolls = 0
    let doneWithoutCommentPolls = 0
    while (true) {
      const [checkSnap, reviewSnap, lifecycle] = await Promise.all([
        inspectCommitChecks(true),
        inspectPullRequestReviewsAndThreads(),
        inspectPullRequestLifecycle()
      ])
      if (checkSnap.codeRabbitAppSeenAny) {
        lastCodeRabbitAppSeenAny = true
      }
      hasPeerHumanApproval = reviewSnap.hasHumanApproval

      if (lifecycle.merged) {
        log(`Pull Request #${prNumber} was already merged automatically into '${targetBaseBranch}'.`)
        return { outcome: 'already-merged', mergedSha: lifecycle.mergedSha }
      }
      if (lifecycle.state === 'closed') {
        throw new CliError(
          `Pull Request #${prNumber} was closed before review completed (${prHtmlUrl}).`
        )
      }
      if (checkSnap.apiError || reviewSnap.apiError) {
        const waitMs = Math.max(pollIntervalMs, checkSnap.retryAfterMs || 10_000)
        const sec = Math.max(1, Math.round(waitMs / 1000))
        log(`GitHub API rate-limited or transient error while polling PR #${prNumber} reviews; backing off ${sec}s...`)
        if (Date.now() >= workflowDeadlineAt) {
          throw new CliError(
            `Timed out waiting for CodeRabbit review on Pull Request #${prNumber} (${prHtmlUrl}). Re-run 'eggy push' shortly.`
          )
        }
        await sleep(Math.min(waitMs, Math.max(25, workflowDeadlineAt - Date.now())))
        continue
      }

      if (checkSnap.failures.length > 0) {
        const enrichedFailures = await enrichCheckFailuresWithAnnotations(checkSnap.failures)
        return {
          outcome: 'checks-failed',
          failures: enrichedFailures,
          findings: reviewSnap.findings
        }
      }

      if (reviewSnap.changesRequested) {
        return { outcome: 'changes-requested', findings: reviewSnap.findings }
      }

      if (reviewSnap.codeRabbitSkippedReason) {
        if (reviewSnap.changesRequested || reviewSnap.findings.length > 0 || reviewSnap.hasMoreThreads) {
          return {
            outcome: 'changes-requested',
            findings:
              reviewSnap.findings.length > 0
                ? reviewSnap.findings
                : [{ author: 'github', body: 'Unresolved review threads or changes requested on Pull Request.' }]
          }
        }
        const nonCrPending = checkSnap.pending.filter(
          (name) => !name.toLowerCase().includes('coderabbit')
        )
        if (nonCrPending.length === 0) {
          warnings.push(
            `CodeRabbit did not complete a full review on PR #${prNumber}: ${reviewSnap.codeRabbitSkippedReason} (${prHtmlUrl})`
          )
          return { outcome: 'passed' }
        }
      }

      const crSettledWithOrphanQueued =
        reviewSnap.codeRabbitReviewedTerminalHead && checkSnap.onlyQueuedCodeRabbitPending
      const crFinished =
        reviewSnap.codeRabbitResponded &&
        (!checkSnap.codeRabbitCheckSeen || checkSnap.codeRabbitCheckDone || crSettledWithOrphanQueued) &&
        (checkSnap.pending.length === 0 || crSettledWithOrphanQueued)

      if (crFinished) {
        if (reviewSnap.changesRequested || reviewSnap.findings.length > 0) {
          return { outcome: 'changes-requested', findings: reviewSnap.findings }
        }
        return { outcome: 'passed' }
      }

      if (
        checkSnap.codeRabbitCheckSeen &&
        checkSnap.codeRabbitCheckDone &&
        !reviewSnap.codeRabbitResponded &&
        checkSnap.pending.length === 0
      ) {
        doneWithoutCommentPolls += 1
        if (doneWithoutCommentPolls >= 2) {
          if (reviewSnap.changesRequested || reviewSnap.findings.length > 0) {
            return { outcome: 'changes-requested', findings: reviewSnap.findings }
          }
          return { outcome: 'passed' }
        }
      } else {
        doneWithoutCommentPolls = 0
      }

      if (checkSnap.pending.length === 0) {
        reviewPolls += 1
      }
      const crConfirmedPresent =
        alreadyRequestedForSha || triggerPostedOk || lastCodeRabbitAppSeenAny
      const maxReviewGracePolls =
        pollIntervalMs >= 1_000 ? (crConfirmedPresent ? 36 : 18) : 3
      if (
        !checkSnap.codeRabbitCheckSeen &&
        !reviewSnap.codeRabbitResponded &&
        checkSnap.pending.length === 0 &&
        reviewPolls >= maxReviewGracePolls
      ) {
        if (reviewSnap.changesRequested || reviewSnap.findings.length > 0 || reviewSnap.hasMoreThreads) {
          return {
            outcome: 'changes-requested',
            findings:
              reviewSnap.findings.length > 0
                ? reviewSnap.findings
                : [{ author: 'github', body: 'Unresolved review threads or changes requested on Pull Request.' }]
          }
        }
        if (lastCodeRabbitAppSeenAny) {
          throw new CliError(
            `CodeRabbit ('${CODERABBIT_GITHUB_APP_SLUG}') is installed on '${fullRepo}', but its post-Ready review did not register within ${maxReviewGracePolls} polls (${prHtmlUrl}). Refusing to merge unreviewed — check ${prHtmlUrl} and re-run 'eggy push'.`
          )
        }
        warnings.push(
          `CodeRabbit ('${CODERABBIT_GITHUB_APP_SLUG}') did not report a review check on '${fullRepo}' (ensure https://github.com/apps/${CODERABBIT_GITHUB_APP_SLUG} is installed). Proceeding with merge.`
        )
        return { outcome: 'passed' }
      }

      const now = Date.now()
      if (now - lastReviewHeartbeatAt >= 30_000) {
        const elapsedSec = Math.max(1, Math.round((now - reviewWaitStart) / 1000))
        const pendingSuffix =
          checkSnap.pending.length > 0 ? ` [pending checks: ${checkSnap.pending.join(', ')}]` : ''
        log(
          `Still waiting for CodeRabbit review on Pull Request #${prNumber}${pendingSuffix} (${elapsedSec}s elapsed)...`
        )
        lastReviewHeartbeatAt = now
      }

      if (now >= workflowDeadlineAt) {
        throw new CliError(
          `Timed out waiting for CodeRabbit review on Pull Request #${prNumber}. Check ${prHtmlUrl} and re-run 'eggy push'.`
        )
      }
      await sleep(pollIntervalMs)
    }
  }

  const initialReviewGate = alreadyMerged
    ? ({ outcome: 'already-merged', mergedSha } as const)
    : await runCodeRabbitReviewGate()
  if (initialReviewGate.outcome === 'already-merged') {
    alreadyMerged = true
    mergedSha = initialReviewGate.mergedSha
  } else if (initialReviewGate.outcome === 'checks-failed') {
    return {
      status: 'draft-checks-failed',
      repository: fullRepo,
      featureBranch: currentBranch,
      devBranch: targetBaseBranch,
      commitCreated,
      commitTitle: branchCommitTitle,
      commitDescription: branchCommitDescription,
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
      commitDescription: branchCommitDescription,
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
  if (!alreadyMerged && options.readyOnly) {
    return {
      status: 'ready-for-review',
      repository: fullRepo,
      featureBranch: currentBranch,
      devBranch: targetBaseBranch,
      commitCreated,
      commitTitle: branchCommitTitle,
      commitDescription: branchCommitDescription,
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

  let prePromotionRemoteBaseSha = ''
  if (isSystemSyncBranch) {
    try {
      prePromotionRemoteBaseSha = exec(
        'git',
        ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${targetBaseBranch}`],
        { cwd: repoRoot, env: gitLocalEnv }
      ).trim()
    } catch {
      prePromotionRemoteBaseSha = ''
    }
  }

  // Re-verify remote `<targetBaseBranch>` lock, then Auto-Promote Sync PR linearly OR Auto-Squash Merge regular work PR into `<targetBaseBranch>`
  if (!alreadyMerged && isSystemSyncBranch) {
    await assertRemoteTargetBranchUnlocked(prNumber, 'ready-or-merge')
    log(
      `All checks and reviews passed! Promoting Tier-3 sync branch '${currentBranch}' linearly onto '${targetBaseBranch}' with zero synthetic 'chore: sync' commits...`
    )
    const promoted = await promoteSyncBranchLinearlyOntoDevCli({
      client,
      repoPath,
      mainBranch: repoCfg.mainBranch,
      devBranch: targetBaseBranch,
      prNumber,
      prBody,
      headRef: currentBranch,
      headSha,
      pollIntervalMs: Math.min(pollIntervalMs, 500),
      log
    })
    if (promoted.status === 'promoted' || promoted.status === 'delegated-sync-dev') {
      mergedSha = promoted.devSha ?? headSha
      alreadyMerged = true
      if (promoted.status === 'promoted' && mergedSha) {
        await cascadeReplayOpenWorkBranchesOntoBase({
          client,
          repoPath,
          repositoryFullName: fullRepo,
          devBranch: targetBaseBranch,
          newDevSha: mergedSha,
          protectedMainBranch: repoCfg.mainBranch
        }).catch(() => [])
        if (repoCfg.dependabotMode === 'branch-pool' && repoCfg.dependabotPoolBranch) {
          await syncBranchOntoBaseZeroCommit({
            client,
            repoPath,
            baseBranch: targetBaseBranch,
            baseSha: mergedSha,
            targetBranch: repoCfg.dependabotPoolBranch,
            protectedMainBranch: repoCfg.mainBranch,
            allowScopedRulesetWindow: true
          }).catch((poolSyncErr: unknown) => {
            if (poolSyncErr instanceof CliError && poolSyncErr.message.startsWith('CRITICAL:')) {
              warnings.push(poolSyncErr.message)
            }
          })
        }
      }
    } else if (promoted.status === 'delegated-pending') {
      throw new CliError(
        `Delegated Tier-3 linear promotion via '/sync-dev' on Pull Request #${prNumber} (${prHtmlUrl}), and Eggy GitHub App is still processing it. Keeping '${currentBranch}' and its linked Issue open — check ${prHtmlUrl} and run 'eggy sync' once promotion completes.`
      )
    } else {
      throw new CliError(
        `Failed to linearly promote Tier-3 sync PR #${prNumber} ('${currentBranch}') into '${targetBaseBranch}': ${promoted.reason || promoted.status} — ${prHtmlUrl}.`
      )
    }
  }

  for (let mergeAttempt = 0; !alreadyMerged && mergeAttempt < 2; mergeAttempt += 1) {
    await assertRemoteTargetBranchUnlocked(prNumber, 'ready-or-merge')

    // Software-Layer Guard (Unprotected Branch): enforce Organization 2-member peer review before calling GitHub merge API
    if (
      targetBranchUnprotected &&
      repoCfg.accountType === 'organization' &&
      !hasPeerHumanApproval
    ) {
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
        commitDescription: branchCommitDescription,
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

    // Software-Layer Guard (Unprotected Branch): enforce up-to-date base branch before merge (`strict_required_status_checks_policy` parity)
    if (targetBranchUnprotected) {
      let preMergeBehind: number | null = null
      let driftCheckError = ''
      try {
        exec('git', [...credArgs, 'fetch', '--prune', 'origin'], {
          cwd: repoRoot,
          env: gitNetEnv,
          timeoutMs: gitNetworkTimeoutMs
        })
        preMergeBehind = countCommitsBehindBase()
      } catch (err) {
        driftCheckError = formatGitExecError(err)
        preMergeBehind = null
      }
      if (preMergeBehind === null) {
        throw new CliError(
          `Could not verify base-branch drift against 'origin/${targetBaseBranch}' before merging unprotected Pull Request #${prNumber} (${prHtmlUrl}): ${driftCheckError}. Re-run 'eggy push' once GitHub connectivity is restored.`
        )
      }
      if (preMergeBehind > 0) {
        log(
          `'origin/${targetBaseBranch}' advanced by ${preMergeBehind} commit(s) while checks ran on unprotected branch; auto-syncing '${currentBranch}' and re-verifying checks before merge...`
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
          env: gitNetEnv,
          timeoutMs: gitNetworkTimeoutMs
        })
        const retryCiGate = await waitForCiChecksGate('Re-synced')
        if (retryCiGate.outcome === 'already-merged') {
          mergedSha = retryCiGate.mergedSha
          break
        }
        if (retryCiGate.outcome === 'failed') {
          return {
            status: 'draft-checks-failed',
            repository: fullRepo,
            featureBranch: currentBranch,
            devBranch: targetBaseBranch,
            commitCreated,
            commitTitle: branchCommitTitle,
            commitDescription: branchCommitDescription,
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
            failedChecks: retryCiGate.failures,
            reviewFindings: [],
            deletedLocalBranches: [],
            preservedLocalBranches: [],
            warnings,
            actor: identity
          }
        }
        const retryReviewGate = await runCodeRabbitReviewGate()
        if (retryReviewGate.outcome === 'already-merged') {
          mergedSha = retryReviewGate.mergedSha
          break
        }
        if (retryReviewGate.outcome === 'checks-failed') {
          return {
            status: 'draft-checks-failed',
            repository: fullRepo,
            featureBranch: currentBranch,
            devBranch: targetBaseBranch,
            commitCreated,
            commitTitle: branchCommitTitle,
            commitDescription: branchCommitDescription,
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
            commitDescription: branchCommitDescription,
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

    // Concurrent auto-merge recovery or async mergeable calculation
    const prStateRes = await client.request<{
      merged?: unknown
      merge_commit_sha?: unknown
      mergeable?: unknown
      mergeable_state?: unknown
    }>(`${repoPath}/pulls/${prNumber}`)
    if (prStateRes.ok && prStateRes.data?.merged === true) {
      mergedSha =
        typeof prStateRes.data.merge_commit_sha === 'string'
          ? prStateRes.data.merge_commit_sha
          : null
      break
    }

    let mergeableState =
      typeof prStateRes.data?.mergeable_state === 'string'
        ? prStateRes.data.mergeable_state.toLowerCase()
        : 'unknown'
    let mergeableFlag =
      typeof prStateRes.data?.mergeable === 'boolean' ? prStateRes.data.mergeable : null

    if (mergeAttempt === 0 && mergeRes.status === 405 && (mergeableFlag === null || mergeableState === 'unknown')) {
      log(`Waiting for GitHub to finish computing mergeability on Pull Request #${prNumber}...`)
      const maxMergeablePolls = pollIntervalMs >= 1_000 ? 4 : 2
      for (let mp = 0; mp < maxMergeablePolls; mp += 1) {
        await sleep(Math.min(pollIntervalMs, 3_000))
        const recheck = await client.request<{
          merged?: unknown
          merge_commit_sha?: unknown
          mergeable?: unknown
          mergeable_state?: unknown
        }>(`${repoPath}/pulls/${prNumber}`)
        if (recheck.ok && recheck.data?.merged === true) {
          mergedSha =
            typeof recheck.data.merge_commit_sha === 'string' ? recheck.data.merge_commit_sha : null
          break
        }
        if (typeof recheck.data?.mergeable === 'boolean') {
          mergeableFlag = recheck.data.mergeable
          mergeableState =
            typeof recheck.data.mergeable_state === 'string'
              ? recheck.data.mergeable_state.toLowerCase()
              : 'unknown'
          break
        }
      }
      if (mergedSha !== null) break
      if (mergeableFlag === true && mergeableState === 'clean') {
        continue
      }
    }

    // Organization peer-review handoff: ONLY when PR is NOT dirty/conflicted and requires human review approval!
    const requiresPeerApproval =
      mergeableState !== 'dirty' &&
      (/approving review|review is required|at least \d+ approving|required review/i.test(
        mergeRes.errorMessage
      ) ||
        (repoCfg.accountType === 'organization' &&
          (mergeRes.status === 405 || mergeRes.status === 422) &&
          !hasPeerHumanApproval &&
          mergeableState !== 'dirty'))

    // Before concluding peer-approval handoff or failure on 405/409, check if `origin/<targetBaseBranch>` advanced cleanly while CI/CodeRabbit ran!
    if (mergeAttempt === 0 && (mergeRes.status === 405 || mergeRes.status === 409)) {
      let newlyBehind = 0
      try {
        exec('git', [...credArgs, 'fetch', '--prune', 'origin'], {
          cwd: repoRoot,
          env: gitNetEnv,
          timeoutMs: gitNetworkTimeoutMs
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
          env: gitNetEnv,
          timeoutMs: gitNetworkTimeoutMs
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
        const retryCiGate = await waitForCiChecksGate('Re-synced')
        if (retryCiGate.outcome === 'already-merged') {
          mergedSha = retryCiGate.mergedSha
          break
        }
        if (retryCiGate.outcome === 'failed') {
          return {
            status: 'draft-checks-failed',
            repository: fullRepo,
            featureBranch: currentBranch,
            devBranch: targetBaseBranch,
            commitCreated,
            commitTitle: branchCommitTitle,
            commitDescription: branchCommitDescription,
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
            failedChecks: retryCiGate.failures,
            reviewFindings: [],
            deletedLocalBranches: [],
            preservedLocalBranches: [],
            warnings,
            actor: identity
          }
        }
        const retryReviewGate = await runCodeRabbitReviewGate()
        if (retryReviewGate.outcome === 'already-merged') {
          mergedSha = retryReviewGate.mergedSha
          break
        }
        if (retryReviewGate.outcome === 'checks-failed') {
          return {
            status: 'draft-checks-failed',
            repository: fullRepo,
            featureBranch: currentBranch,
            devBranch: targetBaseBranch,
            commitCreated,
            commitTitle: branchCommitTitle,
            commitDescription: branchCommitDescription,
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
            commitDescription: branchCommitDescription,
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
        commitDescription: branchCommitDescription,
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
    const dirtyHint =
      mergeableState === 'dirty'
        ? ` Pull Request has merge conflicts against '${targetBaseBranch}' — resolve them locally and run 'eggy push' again.`
        : ''
    const driftHint =
      !sigHint && !dirtyHint && (mergeRes.status === 405 || mergeRes.status === 409)
        ? ` Base branch '${targetBaseBranch}' may have advanced or branch ruleset checks/approvals may be blocking — inspect ${prHtmlUrl}.`
        : ''
    throw new CliError(
      `Failed to squash-merge Pull Request #${prNumber} into '${targetBaseBranch}' (${mergeRes.errorMessage}) — ${prHtmlUrl}.${sigHint}${dirtyHint}${driftHint}`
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
  const isRemoteNetworkUrl = /^https?:\/\/|^ssh:\/\/|@/i.test(committed.safeOriginUrl)
  if (!isRemoteNetworkUrl || (!delRemoteRes.ok && delRemoteRes.status !== 404)) {
    try {
      exec('git', [...credArgs, 'push', 'origin', '--delete', '--', currentBranch], {
        cwd: repoRoot,
        env: gitNetEnv,
        timeoutMs: gitNetworkTimeoutMs
      })
    } catch {
      // Expected on GitHub where REST DELETE above already removed the ref
    }
  }

  // Clean up any empty orphan `<branch>-<issueNumber>` or issue-comment-linked branch created by remote issue webhooks
  if (matchedIssue && matchedIssue.number >= 1) {
    const orphanCandidates = new Set<string>([`${currentBranch}-${matchedIssue.number}`])
    const TRUSTED_ISSUE_BRANCH_MARKER_BOTS = new Set([
      'eggysh[bot]',
      'eggysh-dev[bot]',
      'eggysh-stg[bot]',
      'eggysh-hot[bot]',
      'eggysh-local[bot]',
      'github-actions[bot]'
    ])
    try {
      const issueCommentsRes = await client.request<
        Array<{ body?: unknown; user?: { login?: unknown; type?: unknown } }>
      >(`${repoPath}/issues/${matchedIssue.number}/comments?per_page=30`)
      if (issueCommentsRes.ok && Array.isArray(issueCommentsRes.data)) {
        for (const comment of issueCommentsRes.data) {
          const authorType = String(comment?.user?.type ?? '').trim()
          const authorLogin = String(comment?.user?.login ?? '')
            .trim()
            .toLowerCase()
          if (authorType !== 'Bot' || !TRUSTED_ISSUE_BRANCH_MARKER_BOTS.has(authorLogin)) {
            continue
          }
          const m = /<!--\s*eggy-(?:gitops|app):issue-branch:([^\s>]+)\s*-->/.exec(
            String(comment?.body ?? '')
          )
          const cand = m?.[1]?.trim() || ''
          if (cand && cand !== currentBranch) {
            orphanCandidates.add(cand)
          }
        }
      }
    } catch {
      // Best-effort comment scan for orphan branches
    }

    for (const orphanBranch of orphanCandidates) {
      if (
        !orphanBranch ||
        orphanBranch === currentBranch ||
        protectedBranches.has(orphanBranch) ||
        orphanBranch.startsWith(`${releaseStem}/`) ||
        (repoCfg.hotfixBranch && orphanBranch.startsWith(`${repoCfg.hotfixBranch}/`)) ||
        orphanBranch === repoCfg.dependabotPoolBranch
      ) {
        continue
      }
      try {
        const orphanRefRes = await client.request<{ object?: { sha?: unknown } }>(
          `${repoPath}/git/ref/heads/${encodeRefPath(orphanBranch)}`
        )
        const orphanSha = orphanRefRes.ok ? orphanRefRes.data?.object?.sha : undefined
        if (typeof orphanSha === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(orphanSha)) {
          const cmpRes = await client.request<{ ahead_by?: unknown }>(
            `${repoPath}/compare/${encodeURIComponent(targetBaseBranch)}...${encodeURIComponent(orphanSha)}`
          )
          if (cmpRes.ok && cmpRes.data?.ahead_by === 0) {
            exec(
              'git',
              [
                ...credArgs,
                'push',
                `--force-with-lease=refs/heads/${orphanBranch}:${orphanSha}`,
                'origin',
                `:refs/heads/${orphanBranch}`
              ],
              { cwd: repoRoot, env: gitNetEnv, timeoutMs: gitNetworkTimeoutMs }
            )
          }
        }
      } catch {
        // Best-effort non-fatal orphan branch cleanup (a failed lease leaves the branch intact)
      }
    }
  }

  // Step 13: Local workspace sync (`checkout <devBranch>`, `fetch --all --prune`, keep ONLY `<mainBranch>` & `<devBranch>` locally!)
  const deletedLocalBranches: string[] = []
  const preservedLocalBranches: Array<{ branch: string; reason: string }> = []

  const dirtyAfterMerge =
    exec('git', ['status', '--porcelain'], { cwd: repoRoot, env: gitLocalEnv }).trim().length > 0
  let postMergeStashed = false
  let postMergeStashOid = ''
  const postMergeStashMsg = `eggy: post-merge auto-stash from ${currentBranch}`
  if (dirtyAfterMerge) {
    try {
      const pushed = pushManagedEggyStash({
        repoRoot,
        message: postMergeStashMsg,
        exec,
        env: gitLocalEnv
      })
      postMergeStashed = pushed.created
      postMergeStashOid = pushed.oid
    } catch {
      warnings.push(
        `Local working tree gained uncommitted changes while waiting for PR #${prNumber}; skipped automatic checkout to '${repoCfg.devBranch}' to protect your files.`
      )
      return {
        status: 'merged',
        repository: fullRepo,
        featureBranch: currentBranch,
        devBranch: targetBaseBranch,
        commitCreated,
        commitTitle: branchCommitTitle,
        commitDescription: branchCommitDescription,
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
  }

  let postMergeCheckoutBranch = repoCfg.devBranch
  log(
    `Fetching latest refs, returning local workspace to '${postMergeCheckoutBranch}', and pruning merged & ephemeral local branches...`
  )
  let activeBranchOnSyncFailure = currentBranch
  try {
    exec('git', [...credArgs, 'fetch', '--all', '--prune'], {
      cwd: repoRoot,
      env: gitNetEnv,
      timeoutMs: gitNetworkTimeoutMs
    })

    const hasRemoteRef = (name: string): boolean => {
      try {
        exec('git', ['show-ref', '--verify', '--quiet', `refs/remotes/origin/${name}`], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        return true
      } catch {
        return false
      }
    }
    const hasLocalRef = (name: string): boolean => {
      try {
        exec('git', ['show-ref', '--verify', '--quiet', `refs/heads/${name}`], {
          cwd: repoRoot,
          env: gitLocalEnv
        })
        return true
      } catch {
        return false
      }
    }

    if (hasRemoteRef(repoCfg.devBranch) || hasLocalRef(repoCfg.devBranch)) {
      postMergeCheckoutBranch = repoCfg.devBranch
    } else if (hasRemoteRef(repoCfg.mainBranch) || hasLocalRef(repoCfg.mainBranch)) {
      postMergeCheckoutBranch = repoCfg.mainBranch
    } else {
      postMergeCheckoutBranch = targetBaseBranch
    }

    pruneWorktreesAndReleaseCleanLocks({
      repoRoot,
      targetBranches: [repoCfg.devBranch, repoCfg.mainBranch, currentBranch],
      exec,
      env: gitLocalEnv
    })

    let checkedOutPostMerge = false
    if (hasLocalRef(postMergeCheckoutBranch)) {
      try {
        exec('git', ['checkout', postMergeCheckoutBranch, '--'], { cwd: repoRoot, env: gitLocalEnv })
        checkedOutPostMerge = true
      } catch (checkoutErr) {
        // If another dirty worktree still holds `postMergeCheckoutBranch`, detach at `origin/<postMergeCheckoutBranch>`
        // so we can still delete the just-merged `currentBranch` cleanly instead of leaving it behind.
        if (hasRemoteRef(postMergeCheckoutBranch)) {
          exec('git', ['checkout', '--detach', `refs/remotes/origin/${postMergeCheckoutBranch}`], {
            cwd: repoRoot,
            env: gitLocalEnv
          })
          warnings.push(
            `Detached HEAD at 'origin/${postMergeCheckoutBranch}' because '${postMergeCheckoutBranch}' is locked by another worktree (${formatGitExecError(checkoutErr)}).`
          )
          postMergeCheckoutBranch = 'HEAD'
          checkedOutPostMerge = true
        } else {
          throw checkoutErr
        }
      }
    } else {
      exec(
        'git',
        [
          'checkout',
          '-b',
          postMergeCheckoutBranch,
          '--track',
          `origin/${postMergeCheckoutBranch}`
        ],
        { cwd: repoRoot, env: gitLocalEnv }
      )
      checkedOutPostMerge = true
    }
    activeBranchOnSyncFailure = postMergeCheckoutBranch

    // Pull `origin/<postMergeCheckoutBranch>` (--ff-only) FIRST before deleting `<currentBranch>` so zero work can be lost!
    if (checkedOutPostMerge && postMergeCheckoutBranch !== 'HEAD' && hasRemoteRef(postMergeCheckoutBranch)) {
      try {
        exec('git', [...credArgs, 'pull', '--ff-only', 'origin', postMergeCheckoutBranch], {
          cwd: repoRoot,
          env: gitNetEnv,
          timeoutMs: gitNetworkTimeoutMs
        })
      } catch (pullErr) {
        // Align linearly replayed standing branch when zero local merge commits and zero unpushed patches exist
        const localMerges = exec(
          'git',
          ['rev-list', '--merges', `origin/${postMergeCheckoutBranch}..${postMergeCheckoutBranch}`],
          { cwd: repoRoot, env: gitLocalEnv }
        ).trim()
        let resetAligned = false
        if (localMerges.length === 0) {
          const cherryOut = exec(
            'git',
            ['cherry', `origin/${postMergeCheckoutBranch}`, postMergeCheckoutBranch],
            { cwd: repoRoot, env: gitLocalEnv }
          )
          const hasUnpushed = cherryOut.split(/\r?\n/).some((line) => line.trim().startsWith('+'))
          let isLocalAncestorOfPrePromotionRemote = false
          if (isSystemSyncBranch && prePromotionRemoteBaseSha) {
            try {
              exec(
                'git',
                ['merge-base', '--is-ancestor', postMergeCheckoutBranch, prePromotionRemoteBaseSha],
                { cwd: repoRoot, env: gitLocalEnv }
              )
              isLocalAncestorOfPrePromotionRemote = true
            } catch {
              isLocalAncestorOfPrePromotionRemote = false
            }
          }
          if (!hasUnpushed || (isSystemSyncBranch && isLocalAncestorOfPrePromotionRemote)) {
            exec('git', ['reset', '--hard', `origin/${postMergeCheckoutBranch}`], {
              cwd: repoRoot,
              env: gitLocalEnv
            })
            resetAligned = true
          }
        }
        if (!resetAligned) {
          throw pullErr
        }
      }
    }

    // Keep the sibling standing branch (`main` / `dev`) cleanly synced with `origin` too
    for (const standingBranch of [repoCfg.mainBranch, repoCfg.devBranch]) {
      if (standingBranch === postMergeCheckoutBranch) continue
      if (!hasRemoteRef(standingBranch)) continue
      try {
        const remoteSha = exec('git', ['rev-parse', `refs/remotes/origin/${standingBranch}`], {
          cwd: repoRoot,
          env: gitLocalEnv
        }).trim()
        if (!hasLocalRef(standingBranch)) {
          exec('git', ['branch', '--track', standingBranch, `origin/${standingBranch}`], {
            cwd: repoRoot,
            env: gitLocalEnv
          })
        } else {
          let safeToFastForward = false
          try {
            exec('git', ['merge-base', '--is-ancestor', standingBranch, remoteSha], {
              cwd: repoRoot,
              env: gitLocalEnv
            })
            safeToFastForward = true
          } catch {
            safeToFastForward = false
          }
          if (safeToFastForward) {
            exec('git', ['branch', '-f', standingBranch, remoteSha], {
              cwd: repoRoot,
              env: gitLocalEnv
            })
          }
        }
      } catch {
        // Non-fatal sibling standing branch sync
      }
    }
  } catch (syncErr) {
    warnings.push(
      `PR #${prNumber} was squash-merged into '${targetBaseBranch}', but local post-merge checkout/pull could not complete (${formatGitExecError(syncErr)}). Run 'git fetch --prune origin' to sync manually.`
    )
    return {
      status: 'merged',
      repository: fullRepo,
      featureBranch: currentBranch,
      devBranch: targetBaseBranch,
      commitCreated,
      commitTitle: branchCommitTitle,
      commitDescription: branchCommitDescription,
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
      checkedOutBranch: activeBranchOnSyncFailure,
      warnings,
      actor: identity
    }
  }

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

  const standingLocalBranches = new Set(
    [repoCfg.mainBranch, repoCfg.devBranch, postMergeCheckoutBranch].filter(Boolean)
  )
  const isEphemeralStagingOrPoolBranch = (name: string): boolean => {
    if (
      name === releaseStem ||
      name.startsWith(`${releaseStem}/`) ||
      name.startsWith('release/v') ||
      name === 'chore/dependabot' ||
      (repoCfg.dependabotPoolBranch && name === repoCfg.dependabotPoolBranch)
    ) {
      return true
    }
    if (
      repoCfg.hotfixBranch &&
      (name === repoCfg.hotfixBranch || name.startsWith(`${repoCfg.hotfixBranch}/`))
    ) {
      return true
    }
    return false
  }

  for (const rawLine of localRefsRaw.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue
    const [branchName = '', branchSha = '', upstreamShort = '', upstreamTrack = ''] =
      trimmed.split('|')
    if (!branchName || standingLocalBranches.has(branchName)) continue

    const remoteExists = remoteRefsSet.has(`origin/${branchName}`)
    const hasOriginUpstream = upstreamShort.startsWith('origin/')
    const upstreamGone =
      hasOriginUpstream && (upstreamTrack.includes('gone') || !remoteExists)
    const isEphemeralLocal = isEphemeralStagingOrPoolBranch(branchName)

    if (branchName === currentBranch) {
      if (branchSha === headSha) {
        try {
          exec('git', ['branch', '-D', '--', branchName], { cwd: repoRoot, env: gitLocalEnv })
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

    // Prune local ephemeral staging/pool branches (`release/v*`, `hotfix/v*`, `chore/dependabot`) AND any local branch whose remote ref was deleted (`upstreamGone`),
    // while strictly preserving any local branch with unpushed/unmerged local commits (Zero Data Loss).
    if (upstreamGone || isEphemeralLocal) {
      const comparisonBases = [
        ...(remoteExists ? [`origin/${branchName}`] : []),
        ...(remoteRefsSet.has(`origin/${targetBaseBranch}`) ? [`origin/${targetBaseBranch}`] : []),
        ...(remoteRefsSet.has(`origin/${repoCfg.devBranch}`) ? [`origin/${repoCfg.devBranch}`] : []),
        ...(remoteRefsSet.has(`origin/${repoCfg.mainBranch}`) ? [`origin/${repoCfg.mainBranch}`] : [])
      ]

      const safelyApplied = isLocalBranchSafelyMerged({
        repoRoot,
        branch: branchName,
        branchSha,
        comparisonBases,
        exec,
        env: gitLocalEnv
      })

      if (safelyApplied) {
        pruneWorktreesAndReleaseCleanLocks({
          repoRoot,
          targetBranches: [branchName],
          exec,
          env: gitLocalEnv
        })
        try {
          exec('git', ['branch', '-D', '--', branchName], { cwd: repoRoot, env: gitLocalEnv })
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
        exec('git', ['branch', '-d', '--', branchName], { cwd: repoRoot, env: gitLocalEnv })
        deletedLocalBranches.push(branchName)
      } catch {
        const reason =
          'Remote branch was deleted or ephemeral, but local branch has unmerged commits; preserved to prevent data loss.'
        preservedLocalBranches.push({ branch: branchName, reason })
        warnings.push(`Preserved local branch '${branchName}': ${reason}`)
      }
    }
  }

  let checkedOutBranch = postMergeCheckoutBranch
  if (validatedNextBranch) {
    const nextSpec = validateWorkBranchForPush(validatedNextBranch, repoCfg.allowedTypes)
    const nextBase =
      nextSpec.baseType !== 'fix' || nextSpec.breaking ? repoCfg.devBranch : targetBaseBranch
    const nextIssueTitle = deriveCommitTitleFromBranch(validatedNextBranch)
    const baseNextDesc = ensureEggyTaskIssueBodyWithMandatoryChecklist(
      `Track implementation and delivery for branch \`${validatedNextBranch}\` (\`${nextIssueTitle}\`).`,
      {
        taskType: nextSpec.baseType,
        branchName: validatedNextBranch,
        baseBranch: nextBase
      }
    )
    const nextIssueBody =
      nextBase !== repoCfg.devBranch
        ? `<!-- eggy-task-base: ${nextBase} -->\n${baseNextDesc}`
        : baseNextDesc

    let nextIssue: CreatedIssue | null = null
    const openNextIssues = await listOpenRepositoryIssues(client, repoPath)
    if (openNextIssues.ok) {
      const found =
        openNextIssues.items.find(
          (it) =>
            typeof it.number === 'number' &&
            typeof it.title === 'string' &&
            it.title.trim() === nextIssueTitle
        ) ??
        openNextIssues.items.find(
          (it) =>
            typeof it.number === 'number' &&
            typeof it.title === 'string' &&
            it.title.trim().toLowerCase() === nextIssueTitle.toLowerCase()
        )
      if (found && typeof found.number === 'number') {
        nextIssue = {
          number: found.number,
          nodeId: typeof found.node_id === 'string' ? found.node_id : '',
          title: typeof found.title === 'string' ? found.title.trim() : nextIssueTitle,
          htmlUrl: typeof found.html_url === 'string' ? found.html_url : ''
        }
      }
    }
    if (!nextIssue) {
      nextIssue = await client.createIssue!(owner, repo, nextIssueTitle, nextIssueBody)
    }
    if (nextIssue && nextIssue.number >= 1) {
      await client
        .request(`${repoPath}/issues/${nextIssue.number}/assignees`, {
          method: 'POST',
          body: { assignees: [identity.login] }
        })
        .catch(() => undefined)
    }

    let remoteNextBaseSha = ''
    if (nextBase === targetBaseBranch && mergedSha) {
      remoteNextBaseSha = mergedSha
    } else {
      try {
        remoteNextBaseSha = await client.getBranchSha!(owner, repo, nextBase)
      } catch {
        remoteNextBaseSha = exec('git', ['rev-parse', `refs/remotes/origin/${nextBase}`], {
          cwd: repoRoot,
          env: gitLocalEnv
        }).trim()
      }
    }

    await client.createLinkedBranch!({
      owner,
      repo,
      issueNodeId: nextIssue.nodeId || undefined,
      issueNumber: nextIssue.number,
      baseSha: remoteNextBaseSha,
      branchName: validatedNextBranch,
      requireIssueLink: true
    })

    let hasLocalNext = false
    try {
      exec('git', ['show-ref', '--verify', '--quiet', `refs/heads/${validatedNextBranch}`], {
        cwd: repoRoot,
        env: gitLocalEnv
      })
      hasLocalNext = true
    } catch {
      hasLocalNext = false
    }
    if (hasLocalNext) {
      throw new CliError(
        `Local branch '${validatedNextBranch}' already exists; refusing to overwrite it with --next. Check out, rename, or delete it first.`
      )
    }

    exec(
      'git',
      [
        ...credArgs,
        'fetch',
        'origin',
        `+refs/heads/${validatedNextBranch}:refs/remotes/origin/${validatedNextBranch}`
      ],
      { cwd: repoRoot, env: gitNetEnv, timeoutMs: gitNetworkTimeoutMs }
    )
    exec(
      'git',
      ['checkout', '-b', validatedNextBranch, '--track', `origin/${validatedNextBranch}`],
      { cwd: repoRoot, env: gitLocalEnv }
    )
    exec('git', ['config', `branch.${validatedNextBranch}.eggyBase`, nextBase], {
      cwd: repoRoot,
      env: gitLocalEnv
    })
    exec('git', ['config', `branch.${validatedNextBranch}.eggyTitle`, nextIssueTitle], {
      cwd: repoRoot,
      env: gitLocalEnv
    })
    if (nextIssue.number >= 1) {
      exec(
        'git',
        ['config', `branch.${validatedNextBranch}.eggyIssue`, String(nextIssue.number)],
        { cwd: repoRoot, env: gitLocalEnv }
      )
    }
    checkedOutBranch = validatedNextBranch
    log(`Checked out remote-created work branch '${validatedNextBranch}' from '${nextBase}'.`)
  }

  if (postMergeStashed && postMergeStashOid) {
    const restoreRes = await restoreManagedEggyStash({
      repoRoot,
      oid: postMergeStashOid,
      message: postMergeStashMsg,
      mainBranch: repoCfg.mainBranch,
      devBranch: repoCfg.devBranch,
      targetBranch: checkedOutBranch,
      exec,
      env: gitLocalEnv,
      log
    })
    if (restoreRes.outcome === 'parked-conflict') {
      warnings.push(
        `Auto-stashed post-merge working tree changes conflicted onto '${checkedOutBranch}' (${restoreRes.errorMessage || 'merge conflict'}); your changes remain safe in 'git stash list' as '${restoreRes.selector ?? 'stash@{0}'}' (inspect via 'eggy stash list').`
      )
    }
  }

  // Sweep any Eggy auto-stashes now 100% redundant in `origin/<devBranch>` or `origin/<mainBranch>`
  const postMergePrune = pruneRedundantStashes({
    repoRoot,
    mainBranch: repoCfg.mainBranch,
    devBranch: repoCfg.devBranch,
    includeManual: false,
    exec,
    env: gitLocalEnv,
    log
  })
  const remainingUnappliedEggy = postMergePrune.remaining.filter(
    (s) => s.originKind === 'eggy-conflict' || s.originKind === 'eggy-auto'
  )
  if (remainingUnappliedEggy.length > 0) {
    warnings.push(
      `${remainingUnappliedEggy.length} unapplied Eggy auto-stash entry remains in 'git stash list' (run 'eggy stash list' or 'eggy sync --clean').`
    )
  }

  return {
    status: 'merged',
    repository: fullRepo,
    featureBranch: currentBranch,
    devBranch: targetBaseBranch,
    commitCreated,
    commitTitle: branchCommitTitle,
    commitDescription: branchCommitDescription,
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

export interface WatchPrReviewOptions {
  cwd?: string; repo?: string; prNumber: number; reviewers?: string | readonly ReviewerProvider[]
  intervalSec?: number; timeoutSec?: number; autoTrigger?: boolean; env?: NodeJS.ProcessEnv
  exec?: ExecRunner; fetchImpl?: typeof fetch; readGhCliToken?: (hostname: string) => string | null
  sleep?: (ms: number) => Promise<void>
}
export interface WatchPrReviewResult {
  status: 'MERGED' | 'CLOSED' | 'APPROVED' | 'CHANGES_REQUESTED' | 'CI_FAILED' | 'TIMEOUT'
  repository: string; pr: number; headSha: string; elapsedSec: number; failedCi?: string[]
  activeReviewers?: ActiveReviewerProvider[]; blockingFindings?: UniversalBlockingReviewFinding[]
  resolvedFileMemory?: UniversalResolvedThreadMemory[]; reviewFixRounds?: number; circuitBreakerTriggered?: boolean
}

export async function fetchUniversalPrGateSnapshot(params: {
  client: ReturnType<typeof createGitHubClient>; owner: string; repo: string; prNumber: number
  headSha: string; providers: readonly ReviewerProvider[]; readyAfterIso?: string | null
  trustedActorLogin?: string | null; trustedTriggerCommentIds?: ReadonlySet<number | string>
}) {
  const { client, owner, repo, prNumber, headSha, providers, readyAfterIso, trustedActorLogin, trustedTriggerCommentIds } = params
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
  const activeReviewers = providers.filter((p): p is ActiveReviewerProvider => p !== 'none')
  const actorLower = String(trustedActorLogin ?? '').trim().toLowerCase()
  const fetchAllPages = async <T>(baseEndpoint: string, unwrap?: (d: unknown) => T[] | null): Promise<{ ok: boolean; items: T[]; errorMessage: string }> => {
    const items: T[] = []
    for (let page = 1; page <= 20; page += 1) {
      const url = page === 1 ? `${baseEndpoint}?per_page=100` : `${baseEndpoint}?per_page=100&page=${page}`
      const res = await client.request<unknown>(url)
      const arr = res.ok ? (unwrap ? unwrap(res.data) : (Array.isArray(res.data) ? (res.data as T[]) : null)) : null
      if (!res.ok || !arr) return { ok: false, items: [], errorMessage: res.errorMessage || `invalid ${baseEndpoint} response` }
      items.push(...arr)
      if (arr.length < 100) return { ok: true, items, errorMessage: '' }
    }
    return { ok: false, items: [], errorMessage: `paginated ${baseEndpoint} exceeded 2000 entries` }
  }
  type ThreadNode = {
    id?: string
    isResolved?: boolean
    isOutdated?: boolean
    comments?: {
      nodes?: Array<{
        body?: string
        path?: string
        line?: number | null
        author?: { __typename?: string; login?: string } | null
      }>
    }
  }
  const fetchAllReviewThreads = async (): Promise<{
    ok: boolean
    nodes: ThreadNode[]
    hasMore: boolean
    errorMessage: string
  }> => {
    if (!client.graphql) {
      return { ok: true, nodes: [], hasMore: false, errorMessage: '' }
    }
    const collected: ThreadNode[] = []
    let cursor: string | null = null
    for (let page = 1; page <= 20; page += 1) {
      const gqlRes: Awaited<ReturnType<NonNullable<typeof client.graphql>>> = await client.graphql<{
        repository?: {
          pullRequest?: {
            reviewThreads?: {
              pageInfo?: { hasNextPage?: boolean; endCursor?: string | null }
              nodes?: ThreadNode[]
            }
          }
        }
      }>(
        `query($owner: String!, $name: String!, $pr: Int!, $after: String) { repository(owner: $owner, name: $name) { pullRequest(number: $pr) { reviewThreads(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { id isResolved isOutdated comments(first: 5) { nodes { body path line author { __typename login } } } } } } } }`,
        { owner, name: repo, pr: prNumber, after: cursor }
      )
      const conn = (
        gqlRes.data as
          | {
              repository?: {
                pullRequest?: {
                  reviewThreads?: {
                    pageInfo?: { hasNextPage?: boolean; endCursor?: string | null }
                    nodes?: ThreadNode[]
                  }
                }
              }
            }
          | null
          | undefined
      )?.repository?.pullRequest?.reviewThreads
      const pageNodes = conn?.nodes
      const pageValid =
        gqlRes.ok &&
        Array.isArray(pageNodes) &&
        pageNodes.every((t) =>
          Boolean(t && typeof t === 'object' && (t.isResolved === true || Array.isArray(t.comments?.nodes)))
        )
      if (!pageValid) {
        return {
          ok: false,
          nodes: [],
          hasMore: false,
          errorMessage: gqlRes.errorMessage || 'invalid GraphQL reviewThreads response'
        }
      }
      collected.push(...pageNodes)
      if (!conn?.pageInfo?.hasNextPage) {
        return { ok: true, nodes: collected, hasMore: false, errorMessage: '' }
      }
      const nextCursor = typeof conn?.pageInfo?.endCursor === 'string' ? conn.pageInfo.endCursor : ''
      if (!nextCursor) {
        return { ok: true, nodes: collected, hasMore: true, errorMessage: '' }
      }
      cursor = nextCursor
    }
    return { ok: true, nodes: collected, hasMore: true, errorMessage: '' }
  }
  const [checksRes, reviewsRes, commentsRes, threadsRes] = await Promise.all([
    fetchAllPages<{ id?: number; name?: string; status?: string; conclusion?: string | null; started_at?: string | null; completed_at?: string | null; app?: { slug?: string } | null }>(
      `${repoPath}/commits/${encodeURIComponent(headSha)}/check-runs`,
      (d) => (d && typeof d === 'object' && Array.isArray((d as { check_runs?: unknown }).check_runs) ? ((d as { check_runs: Array<{ id?: number; name?: string; status?: string; conclusion?: string | null; started_at?: string | null; completed_at?: string | null; app?: { slug?: string } | null }> }).check_runs) : null)
    ),
    fetchAllPages<{ state?: string; commit_id?: string; submitted_at?: string; body?: string; author_association?: string; user?: { login?: string; type?: string } | null }>(`${repoPath}/pulls/${prNumber}/reviews`),
    fetchAllPages<{ id?: number | string; body?: string; created_at?: string; updated_at?: string; author_association?: string; user?: { login?: string; type?: string } | null }>(`${repoPath}/issues/${prNumber}/comments`),
    fetchAllReviewThreads()
  ])
  const apiError = !checksRes.ok || !reviewsRes.ok || !commentsRes.ok || !threadsRes.ok
  const apiErrorMessage =
    (!checksRes.ok && checksRes.errorMessage) ||
    (!reviewsRes.ok && reviewsRes.errorMessage) ||
    (!commentsRes.ok && commentsRes.errorMessage) ||
    (!threadsRes.ok && threadsRes.errorMessage) ||
    ''
  const runs = checksRes.items
  const reviews = reviewsRes.items
  const comments = commentsRes.items
  const threadNodes = threadsRes.nodes
  const hasMoreThreads = threadsRes.hasMore
  const evalGate = evaluateUniversalPrReviewGate({
    providers, headSha, readyAfterIso: readyAfterIso ?? null,
    checkRuns: runs.map((r) => ({ id: r.id ?? null, name: String(r.name ?? ''), appSlug: r.app?.slug ?? null, headSha, status: r.status ?? null, conclusion: r.conclusion ?? null, startedAt: r.started_at ?? null, completedAt: r.completed_at ?? null })),
    reviews: reviews.map((rv) => ({ author: { login: rv.user?.login ?? null, type: rv.user?.type ?? null }, state: String(rv.state ?? ''), body: rv.body ?? null, submittedAt: rv.submitted_at ?? null, commitId: rv.commit_id ?? null })),
    comments: comments.map((cm) => {
      const ownWatcherTrigger = cm.id !== undefined && cm.id !== null && Boolean(trustedTriggerCommentIds?.has(cm.id))
      const login = String(cm.user?.login ?? '').trim().toLowerCase()
      const userType = String(cm.user?.type ?? '').trim().toLowerCase()
      const assoc = String(cm.author_association ?? '').trim().toUpperCase()
      const isTrusted =
        ownWatcherTrigger ||
        (Boolean(login) &&
          !isVerifiedReviewerBotActor(cm.user) &&
          !EXCLUDED_TRIGGER_BOT_LOGINS.has(login) &&
          ((actorLower && login === actorLower) ||
            userType === 'bot' ||
            TRUSTED_TRIGGER_ASSOCIATIONS.has(assoc)))
      return { author: { login: cm.user?.login ?? null, type: cm.user?.type ?? null }, authorAssociation: cm.author_association ?? null, isTrustedTrigger: ownWatcherTrigger ? true : cm.author_association || actorLower || EXCLUDED_TRIGGER_BOT_LOGINS.has(login) ? isTrusted : undefined, body: cm.body ?? null, createdAt: cm.created_at ?? null, updatedAt: cm.updated_at ?? null }
    }),
    threads: threadNodes.map((t, idx) => {
      const fc = t.comments?.nodes?.[0]
      return { id: String(t.id ?? `thread_${idx}`), path: fc?.path ?? null, line: fc?.line ?? null, isResolved: Boolean(t.isResolved), isOutdated: Boolean(t.isOutdated), author: { login: fc?.author?.login ?? null, typename: fc?.author?.__typename ?? null }, body: String(fc?.body ?? '') }
    })
  })
  const providerActivitySeen =
    evalGate.completedProviders.length > 0 ||
    runs.some((r) => activeReviewers.some((prov) => {
      const slug = String(r.app?.slug ?? '').toLowerCase()
      return slug ? slug === REVIEWER_GITHUB_APP_SLUGS[prov].toLowerCase() : String(r.name ?? '').toLowerCase().includes(prov === 'cursor' ? 'bugbot' : prov)
    })) ||
    reviews.some((rv) => isVerifiedReviewerBotActor(rv.user, activeReviewers)) ||
    comments.some((cm) => isVerifiedReviewerBotActor(cm.user, activeReviewers))
  return { runs, reviews, comments, hasMoreThreads, evalGate, providerActivitySeen, apiError, apiErrorMessage }
}

export async function runWatchPrReviewWorkflow(options: WatchPrReviewOptions): Promise<WatchPrReviewResult> {
  const env = options.env ?? process.env
  const exec = options.exec ?? defaultExecRunner
  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))
  const intervalRaw = Number(options.intervalSec ?? 5)
  const timeoutRaw = Number(options.timeoutSec ?? 1_800)
  if (!Number.isFinite(intervalRaw) || intervalRaw <= 0) throw new CliError(`Invalid --interval-sec value '${String(options.intervalSec)}'.`)
  if (!Number.isFinite(timeoutRaw) || timeoutRaw <= 0) throw new CliError(`Invalid --timeout-sec value '${String(options.timeoutSec)}'.`)
  const intervalMs = Math.max(3, Math.floor(intervalRaw)) * 1_000
  const timeoutMs = Math.max(10, Math.floor(timeoutRaw)) * 1_000
  const cwd = resolve(options.cwd ?? process.cwd())
  let fullRepo = (options.repo ?? '').trim()
  if (!fullRepo) {
    const cleanRemoteEnv = stripSensitiveSubprocessEnv(env, { GIT_TERMINAL_PROMPT: '0' })
    const parsed = parseGitHubRepoFromRemoteUrl(exec('git', ['remote', 'get-url', 'origin'], { cwd, env: cleanRemoteEnv }).trim())
    if (!parsed) throw new CliError("Unable to infer GitHub repository; pass '--repo <owner/repo>'.")
    fullRepo = `${parsed.owner}/${parsed.repo}`
  }
  const [owner = '', repo = ''] = fullRepo.split('/')
  if (!owner || !repo || !Number.isInteger(options.prNumber) || options.prNumber <= 0) {
    throw new CliError('Expected a valid repository (owner/repo) and positive Pull Request number.')
  }
  const configuredProviders = options.reviewers !== undefined
    ? parseReviewerProvidersInput(options.reviewers)
    : (() => { const cfg = loadRepoEggyPushConfig(cwd); return cfg.reviewer.providers?.length ? cfg.reviewer.providers : [cfg.reviewer.provider] })()
  const activeReviewers = configuredProviders.filter((prov): prov is ActiveReviewerProvider => prov !== 'none')
  const auth = resolveGitHubToken({ env, readGhCliToken: options.readGhCliToken })
  const client = createGitHubClient({ token: auth.token, apiUrl: env.GITHUB_API_URL, graphqlUrl: env.GITHUB_GRAPHQL_URL, fetch: options.fetchImpl })
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
  const isReviewerRun = (r: { name?: string; app?: { slug?: string } | null }): boolean =>
    activeReviewers.some((prov) => String(r.app?.slug ?? '').toLowerCase() === REVIEWER_GITHUB_APP_SLUGS[prov].toLowerCase() || String(r.name ?? '').toLowerCase().includes(prov === 'cursor' ? 'bugbot' : prov))
  const startedAt = Date.now()
  const trustedTriggerCommentIds = new Set<number | string>()
  let triggeredForSha = ''
  for (;;) {
    const prRes = await client.request<{ state?: string; merged?: boolean; head?: { sha?: string } }>(`${repoPath}/pulls/${options.prNumber}`)
    if (!prRes.ok) throw new CliError(`Failed to inspect PR #${options.prNumber} on '${fullRepo}' (${prRes.errorMessage}).`)
    const headSha = String(prRes.data?.head?.sha ?? '')
    const elapsedSec = Math.round((Date.now() - startedAt) / 1_000)
    if (prRes.data?.merged) return { status: 'MERGED', repository: fullRepo, pr: options.prNumber, headSha, elapsedSec, activeReviewers }
    if (prRes.data?.state === 'closed') return { status: 'CLOSED', repository: fullRepo, pr: options.prNumber, headSha, elapsedSec, activeReviewers }
    const fetchAllCombinedStatuses = async () => {
      const statuses: Array<{ context?: string; state?: string }> = []
      for (let page = 1; page <= 20; page += 1) {
        const res = await client.request<{ total_count?: number; statuses?: Array<{ context?: string; state?: string }> }>(
          `${repoPath}/commits/${encodeURIComponent(headSha)}/status?per_page=100&page=${page}`
        )
        if (!res.ok) return { ok: false as const, status: res.status, errorMessage: res.errorMessage, statuses }
        const chunk = Array.isArray(res.data?.statuses) ? res.data.statuses : []
        statuses.push(...chunk)
        const total = typeof res.data?.total_count === 'number' ? res.data.total_count : null
        if (chunk.length === 0 || (total !== null ? statuses.length >= total : chunk.length < 100)) break
      }
      return { ok: true as const, status: 200, errorMessage: '', statuses }
    }
    const [{ runs, reviews, evalGate, apiError, apiErrorMessage, hasMoreThreads }, commitStatusRes] = await Promise.all([
      fetchUniversalPrGateSnapshot({ client, owner, repo, prNumber: options.prNumber, headSha, providers: configuredProviders, trustedTriggerCommentIds }),
      fetchAllCombinedStatuses()
    ])
    const statusApiFailed = !commitStatusRes.ok && commitStatusRes.status !== 404
    if (apiError || statusApiFailed) {
      const errMsg = apiError ? apiErrorMessage : commitStatusRes.errorMessage
      if (Date.now() - startedAt >= timeoutMs) throw new CliError(`GitHub API error while inspecting PR #${options.prNumber} review gate on '${fullRepo}' (${errMsg}).`)
      await sleep(intervalMs)
      continue
    }
    const latestStatusByContext = new Map<string, string>()
    if (commitStatusRes.ok) {
      for (const st of commitStatusRes.statuses) {
        const ctx = String(st?.context ?? '').trim()
        const stState = String(st?.state ?? '').trim().toLowerCase()
        if (ctx && stState && !latestStatusByContext.has(ctx)) {
          latestStatusByContext.set(ctx, stState)
        }
      }
    }
    const pendingCommitStatuses = [...latestStatusByContext.entries()]
      .filter(([, stState]) => stState === 'pending')
      .map(([ctx]) => ctx)
    const failedCommitStatuses = [...latestStatusByContext.entries()]
      .filter(([, stState]) => stState === 'failure' || stState === 'error')
      .map(([ctx, stState]) => `${ctx}:${stState}`)
    const failedCi = [
      ...runs.filter((r) => r.status === 'completed' && !isReviewerRun(r) && isFailingConclusion(r.conclusion ?? null)).map((r) => `${r.name ?? 'check'}:${r.conclusion ?? 'failed'}`),
      ...failedCommitStatuses
    ]
    const roundsByBot = new Map<string, Set<string>>()
    reviews.forEach((rv, idx) => {
      if (rv.state !== 'CHANGES_REQUESTED' || !isVerifiedReviewerBotActor(rv.user, activeReviewers)) return
      const botKey = String(rv.user?.login ?? '').trim().toLowerCase()
      const commitKey = typeof rv.commit_id === 'string' && rv.commit_id.trim() ? rv.commit_id.trim() : `rev_${idx}`
      const seen = roundsByBot.get(botKey) ?? new Set<string>()
      seen.add(commitKey)
      roundsByBot.set(botKey, seen)
    })
    const reviewFixRounds = Math.max(0, ...[...roundsByBot.values()].map((s) => s.size))
    const hasHeadDecisionReview = reviews.some(
      (rv) =>
        typeof rv.commit_id === 'string' &&
        rv.commit_id.trim() === headSha &&
        (rv.state === 'APPROVED' || rv.state === 'CHANGES_REQUESTED')
    )
    const hasCiOrReviewEvidence =
      runs.length > 0 ||
      latestStatusByContext.size > 0 ||
      hasHeadDecisionReview ||
      evalGate.outcome === 'changes_requested'
    const allCiCompleted =
      runs.every((r) => r.status === 'completed') && pendingCommitStatuses.length === 0
    if (hasCiOrReviewEvidence && allCiCompleted && evalGate.outcome !== 'pending') {
      const status: WatchPrReviewResult['status'] =
        evalGate.outcome !== 'passed' || hasMoreThreads
          ? 'CHANGES_REQUESTED'
          : failedCi.length > 0
            ? 'CI_FAILED'
            : 'APPROVED'
      return {
        status, repository: fullRepo, pr: options.prNumber, headSha, elapsedSec, failedCi, activeReviewers,
        blockingFindings: evalGate.blockingFindings, resolvedFileMemory: evalGate.resolvedFileMemory,
        reviewFixRounds, circuitBreakerTriggered: status === 'CHANGES_REQUESTED' && reviewFixRounds >= 3
      }
    }
    if (options.autoTrigger && evalGate.outcome === 'pending' && !runs.some((r) => isReviewerRun(r) && r.status !== 'completed') && triggeredForSha !== headSha) {
      const lastBotRev = [...reviews].reverse().find((rv) => isVerifiedReviewerBotActor(rv.user, activeReviewers) && rv.submitted_at)
      const lastMs = lastBotRev?.submitted_at ? Date.parse(lastBotRev.submitted_at) : 0
      const waitMs = Math.max(0, lastMs + (lastBotRev?.body && /\b0 remain after this review\b/i.test(lastBotRev.body) ? 61 * 60_000 : 90_000) - Date.now())
      if (waitMs === 0) {
        if (activeReviewers.includes('copilot')) {
          await client.request(`${repoPath}/pulls/${options.prNumber}/requested_reviewers`, { method: 'POST', body: { reviewers: ['copilot-pull-request-reviewer[bot]'] } }).catch(() => undefined)
        }
        const triggers = activeReviewers.map((prov) => getReviewerTriggerCommand(prov)).filter(Boolean)
        let triggerOk = triggers.length === 0
        if (triggers.length > 0) {
          const postTrig = await client.request<{ id?: number | string }>(`${repoPath}/issues/${options.prNumber}/comments`, { method: 'POST', body: { body: `${triggers.join('\n')}\n<!-- eggy-watch-review:${headSha} -->` } })
          triggerOk = postTrig.ok
          if (postTrig.ok && (typeof postTrig.data?.id === 'number' || typeof postTrig.data?.id === 'string')) {
            trustedTriggerCommentIds.add(postTrig.data.id)
          }
        }
        if (triggerOk) triggeredForSha = headSha
      }
    }
    if (Date.now() - startedAt >= timeoutMs) return { status: 'TIMEOUT', repository: fullRepo, pr: options.prNumber, headSha, elapsedSec, activeReviewers, reviewFixRounds }
    await sleep(intervalMs)
  }
}
