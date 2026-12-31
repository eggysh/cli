/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  REVIEWER_BOT_LOGINS,
  REVIEWER_GITHUB_APP_SLUGS,
  REVIEWER_TRIGGER_COMMANDS,
  normalizeSingleReviewerProviderToken,
  resolveConfiguredActiveReviewers,
  type ActiveReviewerProvider,
  type ReviewerProvider,
} from '../features-preset.js'
import { GitOpsError } from '../gitops.js'

export { resolveConfiguredActiveReviewers }

export const REVIEWER_CONFIG_FILE_PATHS = [
  '.coderabbit.yaml', '.coderabbit/CODE_INVARIANTS.md', 'greptile.json', '.cursor/BUGBOT.md',
  '.gemini/config.yaml', '.gemini/styleguide.md', '.pr_agent.toml', '.sourcery.yaml',
] as const

export const EXCLUDED_NON_REVIEWER_BOT_LOGINS = [
  'github-actions[bot]', 'codecov[bot]', 'vercel[bot]', 'dependabot[bot]',
  'mergify[bot]', 'eggysh[bot]', 'eggyshbot',
] as const

export type NormalizedReviewFindingSeverity = 'critical' | 'major' | 'minor' | 'trivial'
export interface ReviewerActorIdentity { login?: string | null; type?: string | null; typename?: string | null }
export interface UniversalPrCheckRunInput { id?: number | string | null; name: string; appSlug?: string | null; headSha?: string | null; status?: string | null; conclusion?: string | null; startedAt?: string | null; completedAt?: string | null }
export interface UniversalPrReviewInput { author: ReviewerActorIdentity; state: string; body?: string | null; submittedAt?: string | null; commitId?: string | null }
export interface UniversalPrCommentInput {
  author: ReviewerActorIdentity
  authorAssociation?: string | null
  isTrustedTrigger?: boolean | null
  body?: string | null
  createdAt?: string | null
  updatedAt?: string | null
}
export interface UniversalPrReviewThreadInput { id: string; path?: string | null; line?: number | null; isResolved: boolean; isOutdated?: boolean; author: ReviewerActorIdentity; body: string }
export interface UniversalBlockingReviewFinding { threadId: string; provider: ActiveReviewerProvider | 'human'; authorLogin: string; severity: 'critical' | 'major'; path: string | null; line: number | null; summary: string }
export interface UniversalResolvedThreadMemory { threadId: string; path: string; line: number | null; summary: string }
export interface UniversalPrReviewGateInput {
  providers: readonly ReviewerProvider[]
  headSha?: string | null
  readyAfterIso?: string | null
  checkRuns?: readonly UniversalPrCheckRunInput[]
  reviews?: readonly UniversalPrReviewInput[]
  comments?: readonly UniversalPrCommentInput[]
  threads?: readonly UniversalPrReviewThreadInput[]
}
export interface UniversalPrReviewGateEvaluation {
  outcome: 'passed' | 'pending' | 'changes_requested'
  activeProviders: ActiveReviewerProvider[]
  completedProviders: ActiveReviewerProvider[]
  pendingProviders: ActiveReviewerProvider[]
  changesRequestedBy: string[]
  blockingFindings: UniversalBlockingReviewFinding[]
  ignoredMinorCount: number
  resolvedFileMemory: UniversalResolvedThreadMemory[]
}

export function parseReviewerProvidersInput(raw?: string | readonly string[] | null): ReviewerProvider[] {
  if (raw === undefined || raw === null) return ['coderabbit']
  const parts = (Array.isArray(raw) ? raw : String(raw).split(',')).map((item) => String(item).trim()).filter(Boolean)
  if (parts.length === 0) return ['coderabbit']
  const parsed = [...new Set(parts.map((p) => normalizeSingleReviewerProviderToken(p)))]
  if (parsed.length > 1 && parsed.includes('none')) {
    throw new GitOpsError("Reviewer provider 'none' cannot be combined with active reviewer providers.")
  }
  return parsed
}

export function hasReviewerConfigPathInChangedFiles(changedPaths: readonly string[]): boolean {
  const configSet = new Set<string>(REVIEWER_CONFIG_FILE_PATHS)
  return changedPaths.some((p) => configSet.has(String(p ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '')))
}

export function matchVerifiedReviewerBotProvider(
  actor?: ReviewerActorIdentity | null,
  allowedProviders?: readonly ActiveReviewerProvider[]
): ActiveReviewerProvider | null {
  if (!actor) return null
  const isBot = String(actor.type ?? '').toLowerCase() === 'bot' || String(actor.typename ?? '') === 'Bot'
  if (!isBot) return null
  const rawLogin = String(actor.login ?? '').trim().toLowerCase()
  if (!rawLogin) return null
  const botLogin = rawLogin.endsWith('[bot]') ? rawLogin : `${rawLogin}[bot]`
  const candidates =
    allowedProviders && allowedProviders.length > 0
      ? allowedProviders
      : (Object.keys(REVIEWER_BOT_LOGINS) as ActiveReviewerProvider[])
  return candidates.find((prov) => REVIEWER_BOT_LOGINS[prov].toLowerCase() === botLogin) ?? null
}

export function isVerifiedReviewerBotActor(
  actor?: ReviewerActorIdentity | null,
  allowedProviders?: readonly ActiveReviewerProvider[]
): boolean {
  return matchVerifiedReviewerBotProvider(actor, allowedProviders) !== null
}

export function getReviewerTriggerCommand(provider: ReviewerProvider): string {
  return provider === 'none' ? '' : REVIEWER_TRIGGER_COMMANDS[provider]
}

function stripLinearDelimiters(input: string, openTag: string, closeTag: string): string {
  let out = ''
  let pos = 0
  while (pos < input.length) {
    const start = input.indexOf(openTag, pos)
    if (start < 0) { out += input.slice(pos); break }
    out += `${input.slice(pos, start)} `
    const end = input.indexOf(closeTag, start + openTag.length)
    if (end < 0) break
    pos = end + closeTag.length
  }
  return out
}

function summarizeFindingBody(body: string): string {
  const bounded = String(body ?? '').slice(0, 8192)
  const noComments = stripLinearDelimiters(bounded, '<!--', '-->')
  const cleaned = noComments.replace(/\s+/g, ' ').trim()
  return cleaned.length > 220 ? `${cleaned.slice(0, 217)}...` : cleaned
}

export function classifyReviewerFindingSeverity(
  provider: ActiveReviewerProvider | 'human',
  body: string
): { severity: NormalizedReviewFindingSeverity; blocking: boolean } {
  const text = String(body ?? '').slice(0, 8192)
  if (
    /cr-review-severities:v1:critical|review-comment-icons-v1\/critical-|<img\b[^>]*\balt=["'](?:security-)?critical["']|🔴\s*Critical|!\[(?:security-)?critical\]|\b(?:severity|priority)\s*[:=]\s*critical\b|\[(?:P0|CRITICAL)\]/i.test(
      text
    )
  ) {
    return { severity: 'critical', blocking: true }
  }
  if (
    /cr-review-severities:v1:major|review-comment-icons-v1\/major-|<img\b[^>]*\balt=["'](?:security-)?(?:major|high)["']|🟠\s*Major|!\[(?:security-)?high\]|\b(?:severity|priority)\s*[:=]\s*(?:major|high)\b|\[(?:P1|HIGH|MAJOR|SECURITY)\]/i.test(
      text
    )
  ) {
    return { severity: 'major', blocking: true }
  }
  if (
    /cr-review-severities:v1:(?:trivial|nitpick)|review-comment-icons-v1\/(?:trivial|nitpick)-|<img\b[^>]*\balt=["'](?:trivial|nitpick|low)["']|🔵\s*Trivial|🧹\s*Nitpick|!\[low\]|\b(?:severity|priority)\s*[:=]\s*(?:trivial|low|nitpick|style|info)\b|\[(?:P3|LOW|TRIVIAL|NIT|NITPICK|STYLE)\]/i.test(
      text
    )
  ) {
    return { severity: 'trivial', blocking: false }
  }
  if (
    /cr-review-severities:v1:minor|review-comment-icons-v1\/minor-|<img\b[^>]*\balt=["'](?:minor|medium)["']|🟡\s*Minor|!\[medium\]|\b(?:severity|priority)\s*[:=]\s*(?:minor|medium)\b|\[(?:P2|MEDIUM|MINOR)\]/i.test(
      text
    )
  ) {
    return { severity: 'minor', blocking: false }
  }
  if (provider === 'cursor' || provider === 'human') return { severity: 'major', blocking: true }
  if (/\b(?:security vulnerability|sql injection|command injection|ssrf|xss|auth(?:entication|orization)? bypass|data loss|race condition|null pointer|unhandled exception)\b/i.test(text)) {
    return { severity: 'major', blocking: true }
  }
  return { severity: 'minor', blocking: false }
}

function matchesProviderCheckRun(provider: ActiveReviewerProvider, check: UniversalPrCheckRunInput): boolean {
  const slug = REVIEWER_GITHUB_APP_SLUGS[provider].toLowerCase()
  const checkSlug = String(check.appSlug ?? '').trim().toLowerCase()
  if (checkSlug) return checkSlug === slug
  const checkName = String(check.name ?? '').trim().toLowerCase()
  return provider === 'cursor'
    ? checkName.includes('bugbot') || checkName.includes('cursor')
    : checkName.includes(provider)
}

function isCompletedBotCommentBody(body: string | null | undefined): boolean {
  const visible = stripLinearDelimiters(String(body ?? '').slice(0, 8192), '<!--', '-->').trim()
  if (!visible) return false
  if (/\b(?:review in progress|currently reviewing|summarizing(?:\s+changes)?|please wait|starting review|review is queued)\b/i.test(visible)) {
    return false
  }
  return /\b(?:walkthrough|summary|reviewed|review\s+complete|no\s+(?:issues|bugs)\s+found|actionable\s+comments|potential\s+issue|findings?)\b|🔴|🟠|🟡|!\[(?:security-)?(?:critical|high|medium|low)\]|\[(?:P[0-3]|CRITICAL|HIGH|MAJOR|MINOR|LOW)\]/i.test(visible)
}

function detectExplicitBodyBlockingSeverity(body: string | null | undefined): 'critical' | 'major' | null {
  const raw = String(body ?? '').slice(0, 8192)
  if (/cr-review-severities:v1:critical|review-comment-icons-v1\/critical-|<img\b[^>]*\balt=["'](?:security-)?critical["']/i.test(raw)) return 'critical'
  if (/cr-review-severities:v1:major|review-comment-icons-v1\/major-|<img\b[^>]*\balt=["'](?:security-)?(?:major|high)["']/i.test(raw)) return 'major'
  const visible = stripLinearDelimiters(raw, '<!--', '-->')
  if (/🔴\s*Critical|!\[(?:security-)?critical\]|\b(?:severity|priority)\s*[:=]\s*critical\b|\[(?:P0|CRITICAL)\]/i.test(visible)) {
    return 'critical'
  }
  if (/🟠\s*Major|!\[(?:security-)?high\]|\b(?:severity|priority)\s*[:=]\s*(?:major|high)\b|\[(?:P1|HIGH|MAJOR|SECURITY)\]/i.test(visible)) {
    return 'major'
  }
  return null
}

function doesCommentReferenceHeadSha(body: string | null | undefined, headSha: string): boolean {
  const target = headSha.trim().toLowerCase()
  if (target.length < 5) return false
  const text = String(body ?? '').slice(0, 16_384).toLowerCase()
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (new RegExp(`(?:^|[^0-9a-z])${escaped}(?:$|[^0-9a-z])`).test(text)) return true
  if (/^[0-9a-f]{12,40}$/.test(target)) {
    const prefix = target.slice(0, 7)
    const re = new RegExp(`(?:^|[^0-9a-f])(${prefix}[0-9a-f]{0,33})(?:$|[^0-9a-f])`, 'g')
    let match: RegExpExecArray | null
    while ((match = re.exec(text)) !== null) {
      if (target.startsWith(match[1]!)) return true
    }
  }
  return false
}

function findLatestTrustedHeadTriggerIndex(
  comments: readonly UniversalPrCommentInput[],
  headSha: string | null
): number {
  if (!headSha) return -1
  const markerSuffix = `:${headSha} -->`
  for (let i = comments.length - 1; i >= 0; i -= 1) {
    const cm = comments[i]
    if (!cm || cm.isTrustedTrigger === false || isVerifiedReviewerBotActor(cm.author)) continue
    if (!String(cm.body ?? '').includes(markerSuffix)) continue
    if (cm.isTrustedTrigger === true) return i
    const login = String(cm.author?.login ?? '').trim()
    if (!login) continue
    const assoc = String(cm.authorAssociation ?? '').trim().toUpperCase()
    const isBot = String(cm.author?.type ?? cm.author?.typename ?? '').trim().toLowerCase() === 'bot'
    if (isBot || !assoc || assoc === 'OWNER' || assoc === 'MEMBER' || assoc === 'COLLABORATOR') return i
  }
  return -1
}

function isAfterThreshold(iso: string | null | undefined, thresholdMs: number | null): boolean {
  if (thresholdMs === null) return true
  if (!iso) return false
  const parsed = Date.parse(iso)
  return Number.isFinite(parsed) && parsed >= thresholdMs
}

function checkRunConservativeRank(chk: UniversalPrCheckRunInput): number {
  const st = String(chk.status ?? '').toLowerCase()
  const conc = String(chk.conclusion ?? '').toLowerCase()
  if (st && st !== 'completed') return 3
  if (conc === 'failure' || conc === 'action_required' || conc === 'timed_out') return 2
  if (conc === 'success' || conc === 'neutral') return 1
  return 0
}

function shouldReplaceDedupedCheckRun(prev: UniversalPrCheckRunInput, next: UniversalPrCheckRunInput): boolean {
  const prevTs = Date.parse(String(prev.startedAt ?? prev.completedAt ?? ''))
  const nextTs = Date.parse(String(next.startedAt ?? next.completedAt ?? ''))
  if (Number.isFinite(prevTs) && Number.isFinite(nextTs) && prevTs !== nextTs) return nextTs > prevTs
  const prevId = typeof prev.id === 'number' ? prev.id : typeof prev.id === 'string' && /^\d+$/.test(prev.id) ? Number(prev.id) : NaN
  const nextId = typeof next.id === 'number' ? next.id : typeof next.id === 'string' && /^\d+$/.test(next.id) ? Number(next.id) : NaN
  if (Number.isFinite(prevId) && Number.isFinite(nextId) && prevId !== nextId) return nextId > prevId
  return checkRunConservativeRank(next) >= checkRunConservativeRank(prev)
}

export function evaluateUniversalPrReviewGate(input: UniversalPrReviewGateInput): UniversalPrReviewGateEvaluation {
  const activeProviders = parseReviewerProvidersInput(input.providers).filter(
    (p): p is ActiveReviewerProvider => p !== 'none'
  )
  const readyAfterMs = input.readyAfterIso ? Date.parse(input.readyAfterIso) : NaN
  const thresholdMs = Number.isFinite(readyAfterMs) ? readyAfterMs : null
  const headSha = input.headSha?.trim() || null

  const latestReviewStateByAuthor = new Map<string, string>()
  for (const rev of input.reviews ?? []) {
    const login = String(rev.author?.login ?? '').trim().toLowerCase()
    const state = String(rev.state ?? '').trim().toUpperCase()
    if (!login || (state !== 'APPROVED' && state !== 'CHANGES_REQUESTED' && state !== 'COMMENTED')) continue
    if (state === 'COMMENTED' && latestReviewStateByAuthor.get(login) === 'CHANGES_REQUESTED') continue
    latestReviewStateByAuthor.set(login, state)
  }

  const changesRequestedBy = [...latestReviewStateByAuthor.entries()]
    .filter(([, state]) => state === 'CHANGES_REQUESTED')
    .map(([login]) => login)

  const blockingFindings: UniversalBlockingReviewFinding[] = []
  const resolvedFileMemory: UniversalResolvedThreadMemory[] = []
  let ignoredMinorCount = 0

  for (const thread of input.threads ?? []) {
    if (thread.isResolved) {
      if (thread.path) {
        resolvedFileMemory.push({ threadId: thread.id, path: thread.path, line: thread.line ?? null, summary: summarizeFindingBody(thread.body) })
      }
      continue
    }
    if (thread.isOutdated) continue
    const botProvider = matchVerifiedReviewerBotProvider(thread.author)
    const authorLogin = String(thread.author?.login ?? '').trim()
    const normalizedBot = authorLogin.toLowerCase().endsWith('[bot]') ? authorLogin.toLowerCase() : `${authorLogin.toLowerCase()}[bot]`
    if ((EXCLUDED_NON_REVIEWER_BOT_LOGINS as readonly string[]).includes(normalizedBot)) continue
    const isActorBot = String(thread.author?.type ?? '').toLowerCase() === 'bot' || String(thread.author?.typename ?? '') === 'Bot'
    const effectiveProvider: ActiveReviewerProvider | 'human' | null = botProvider ?? (!isActorBot && authorLogin ? 'human' : null)
    if (!effectiveProvider || (effectiveProvider !== 'human' && activeProviders.length > 0 && !activeProviders.includes(effectiveProvider))) continue
    const classified = classifyReviewerFindingSeverity(effectiveProvider, thread.body)
    if (classified.blocking) {
      blockingFindings.push({
        threadId: thread.id, provider: effectiveProvider, authorLogin: authorLogin || effectiveProvider,
        severity: classified.severity === 'critical' ? 'critical' : 'major',
        path: thread.path ?? null, line: thread.line ?? null, summary: summarizeFindingBody(thread.body),
      })
    } else {
      ignoredMinorCount += 1
    }
  }

  const completedProviders: ActiveReviewerProvider[] = []
  const pendingProviders: ActiveReviewerProvider[] = []
  const latestHeadTriggerIdx = findLatestTrustedHeadTriggerIndex(input.comments ?? [], headSha)
  let hasFailedCheckRun = false

  for (const provider of activeProviders) {
    let checkCompleted = false
    let checkPending = false
    const dedupedChecks = new Map<string, UniversalPrCheckRunInput>()
    for (const chk of input.checkRuns ?? []) {
      if (headSha && chk.headSha && chk.headSha.trim() !== headSha) continue
      if (!matchesProviderCheckRun(provider, chk)) continue
      const chkStatus = String(chk.status ?? '').toLowerCase()
      const isCompletedCheck = !chkStatus || chkStatus === 'completed'
      if (isCompletedCheck && !isAfterThreshold(chk.completedAt ?? chk.startedAt, thresholdMs)) continue
      const key = `${String(chk.appSlug ?? '').trim().toLowerCase()}::${String(chk.name ?? '').trim().toLowerCase()}`
      const prevChk = dedupedChecks.get(key)
      if (!prevChk || shouldReplaceDedupedCheckRun(prevChk, chk)) dedupedChecks.set(key, chk)
    }
    for (const chk of dedupedChecks.values()) {
      const status = String(chk.status ?? '').toLowerCase()
      const conclusion = String(chk.conclusion ?? '').toLowerCase()
      if (status && status !== 'completed') checkPending = true
      else if (conclusion === 'failure' || conclusion === 'action_required' || conclusion === 'timed_out') {
        hasFailedCheckRun = true
        checkCompleted = true
      } else if (conclusion === 'success' || conclusion === 'neutral') {
        checkCompleted = true
      }
    }
    let hasFreshReview = false
    for (const [idx, rev] of (input.reviews ?? []).entries()) {
      if (matchVerifiedReviewerBotProvider(rev.author, [provider]) !== provider) continue
      const st = String(rev.state ?? '').trim().toUpperCase()
      if (st !== 'APPROVED' && st !== 'CHANGES_REQUESTED' && st !== 'COMMENTED') continue
      if (rev.submittedAt === null) continue
      if (headSha && rev.commitId && rev.commitId !== headSha) continue
      if (!isAfterThreshold(rev.submittedAt, thresholdMs)) continue
      hasFreshReview = true
      const bodySev = st === 'COMMENTED' ? detectExplicitBodyBlockingSeverity(rev.body) : null
      if (bodySev) {
        blockingFindings.push({ threadId: `review-body:${provider}:${idx}`, provider, authorLogin: String(rev.author?.login ?? provider), severity: bodySev, path: null, line: null, summary: summarizeFindingBody(rev.body ?? '') })
      }
    }
    let hasFreshComment = false
    for (const [idx, c] of (input.comments ?? []).entries()) {
      if (matchVerifiedReviewerBotProvider(c.author, [provider]) !== provider) continue
      if (!isAfterThreshold(c.updatedAt ?? c.createdAt, thresholdMs)) continue
      if (headSha) {
        const boundToHead =
          (latestHeadTriggerIdx >= 0 && idx > latestHeadTriggerIdx) ||
          doesCommentReferenceHeadSha(c.body, headSha)
        if (!boundToHead) continue
      } else if (thresholdMs === null) {
        continue
      }
      if (!isCompletedBotCommentBody(c.body)) continue
      hasFreshComment = true
      const bodySev = detectExplicitBodyBlockingSeverity(c.body)
      if (bodySev) {
        blockingFindings.push({ threadId: `comment-body:${provider}:${idx}`, provider, authorLogin: String(c.author?.login ?? provider), severity: bodySev, path: null, line: null, summary: summarizeFindingBody(c.body ?? '') })
      }
    }
    if (!checkPending && (checkCompleted || hasFreshReview || hasFreshComment)) completedProviders.push(provider)
    else pendingProviders.push(provider)
  }

  const outcome =
    hasFailedCheckRun || changesRequestedBy.length > 0 || blockingFindings.length > 0
      ? 'changes_requested'
      : pendingProviders.length > 0
        ? 'pending'
        : 'passed'

  return { outcome, activeProviders, completedProviders, pendingProviders, changesRequestedBy, blockingFindings, ignoredMinorCount, resolvedFileMemory }
}
