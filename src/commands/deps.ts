/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { createSign } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { CliError, resolveGitHubToken } from '../auth.js'
import { stripControlChars } from '../cli-help-catalog.js'
import { REVIEWER_GITHUB_APP_SLUGS, resolveConfiguredActiveReviewers, type ActiveReviewerProvider } from '../features-preset.js'
import { getReviewerTriggerCommand, isVerifiedReviewerBotActor } from '../scaffolding/reviewer-adapter.js'
import { EXCLUDED_TRIGGER_BOT_LOGINS, fetchUniversalPrGateSnapshot } from './push.js'
import { defaultExecRunner, type ExecRunner } from '../git.js'
import {
  buildDependabotPoolIssueBody,
  buildRulesetPayloads,
  createGitHubClient,
  DEFAULT_DEPENDABOT_POOL_ISSUE_LABELS,
  DEPENDABOT_POOL_RULESET_NAME,
  EGGY_STAGE_ENVIRONMENTS,
  encodeRefPath,
  ensureDependabotPoolLabels,
  formatUnprotectedRepositoryWarning,
  isGitHubRulesetPlanRestrictionError,
  parsePositiveIntFlag,
  parseTimeoutMs,
  resolveEnvironmentBypassAppIds,
  resolveEnvironmentEggyAppId,
  setIssuePriorityField
} from '../github.js'
import {
  isTrustedBotPrItem,
  loadRepoEggyPushConfig,
  parseGitHubRepoFromRemoteUrl
} from './commit.js'
import { parseRepoTarget } from './create.js'

export type DepsSubaction = 'status' | 'rebase' | 'pool' | 'check' | 'promote' | 'init-pool'

export interface DepsWorkflowOptions {
  action?: DepsSubaction
  prNumbers?: number[]
  all?: boolean
  pool?: boolean
  dryRun?: boolean
  noWait?: boolean
  noLocalVerify?: boolean
  cwd?: string
  repo?: string
  devBranch?: string
  timeoutMs?: string | number
  pollTimeoutMs?: string | number
  env?: NodeJS.ProcessEnv
  exec?: ExecRunner
  readGhCliToken?: (hostname: string) => string | null
  log?: (line: string) => void
}

export interface DepsPullRequestSummary {
  number: number
  title: string
  headRef: string
  headSha: string
  baseRef: string
  draft: boolean
  needsRetarget: boolean
  mergeable: boolean | null
  mergeableState: string
  authorLogin: string
  labels: string[]
  htmlUrl: string
  nodeId: string
  checkSummary: string
}

export interface DepsActionItemResult {
  number: number
  title: string
  action:
    | 'retargeted'
    | 'rebased'
    | 'marked-ready'
    | 'merged'
    | 'initialized'
    | 'incomplete'
    | 'dry-run'
    | 'skipped'
  fromBase?: string
  toBase?: string
  mergedSha?: string | null
  headSha: string
  htmlUrl: string
}

export interface DepsPoolBranchStatus {
  branch: string
  exists: boolean
  issueNumber: number | null
  aheadOfDev: number
  behindDev: number
}

export interface DepsWorkflowResult {
  action: DepsSubaction
  dryRun: boolean
  repository: string
  mainBranch: string
  devBranch: string
  dependabotMode?: string
  poolBranchStatus?: DepsPoolBranchStatus
  safe?: boolean
  warnings?: string[]
  prs: DepsPullRequestSummary[]
  processed: DepsActionItemResult[]
}

interface RawDepsPull {
  number?: unknown
  node_id?: unknown
  title?: unknown
  state?: unknown
  draft?: unknown
  merged?: unknown
  mergeable?: unknown
  mergeable_state?: unknown
  html_url?: unknown
  user?: { login?: unknown; type?: unknown } | null
  base?: { ref?: unknown; repo?: { full_name?: unknown } | null } | null
  head?: {
    ref?: unknown
    sha?: unknown
    repo?: { full_name?: unknown; fork?: unknown } | null
  } | null
  labels?: Array<{ name?: unknown }>
}

const ISOLATED_WORKTREE_ALLOWED_ENV_KEYS = [
  'PATH', 'HOME', 'USERPROFILE', 'TMPDIR', 'TEMP', 'TMP', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TERM',
  'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'PATHEXT', 'APPDATA', 'LOCALAPPDATA',
  'PROGRAMFILES', 'XDG_CACHE_HOME', 'XDG_CONFIG_HOME', 'PNPM_HOME', 'NPM_CONFIG_CACHE',
  'COREPACK_HOME', 'COREPACK_ENABLE_STRICT', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'SSL_CERT_DIR'
] as const

export function buildIsolatedWorktreeVerifyEnv(baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = { CI: 'true', NODE_ENV: 'test', GIT_TERMINAL_PROMPT: '0' }
  for (const key of ISOLATED_WORKTREE_ALLOWED_ENV_KEYS) {
    if (typeof baseEnv[key] === 'string') clean[key] = baseEnv[key]
  }
  return clean
}

const FAIL_CHECK_CONCLUSIONS = new Set([
  'failure',
  'timed_out',
  'cancelled',
  'action_required',
  'startup_failure',
  'stale'
])

function resolveRepositorySlug(options: {
  explicitRepo?: string
  repoRoot: string | null
  expectedHostname?: string
  exec: ExecRunner
  env: NodeJS.ProcessEnv
}): string {
  if (options.explicitRepo && options.explicitRepo.trim()) {
    const parsed = parseRepoTarget(options.explicitRepo.trim())
    if (!parsed.owner) {
      throw new CliError(`Invalid repository '${options.explicitRepo}'. Expected 'owner/name'.`)
    }
    return `${parsed.owner}/${parsed.name}`
  }

  if (options.repoRoot) {
    try {
      const originUrl = options.exec('git', ['remote', 'get-url', 'origin'], {
        cwd: options.repoRoot,
        env: options.env
      }).trim()
      const parsed = parseGitHubRepoFromRemoteUrl(originUrl, options.expectedHostname)
      if (parsed) {
        return `${parsed.owner}/${parsed.repo}`
      }
    } catch {
      // Fall through to error
    }
  }

  throw new CliError(
    `Could not determine GitHub repository. Run inside a cloned repo or pass '--repo <owner/name>'.`
  )
}

function resolveRebaseCommandForBot(authorLogin: string): string {
  const lower = authorLogin.trim().toLowerCase()
  if (lower.startsWith('renovate')) {
    return '@renovate rebase'
  }
  return '@dependabot rebase'
}

function matchesConfiguredReviewerCheckInDeps(provider: ActiveReviewerProvider, appSlug: string, nameOrContext: string): boolean {
  const slug = REVIEWER_GITHUB_APP_SLUGS[provider].toLowerCase()
  if (appSlug) return appSlug === slug || appSlug.includes(slug)
  const lower = nameOrContext.toLowerCase()
  return provider === 'cursor' ? lower.includes('bugbot') || lower.includes('cursor') : lower.includes(provider)
}

async function fetchCheckSummaryForSha(
  client: ReturnType<typeof createGitHubClient>,
  repoPath: string,
  headSha: string,
  activeReviewers: readonly ActiveReviewerProvider[] = ['coderabbit']
): Promise<{
  total: number
  passed: Set<string>
  hasPendingNonReviewer: boolean
  hasPendingAny: boolean
  hasFailed: boolean
  hasCompletedReviewer: boolean
  completedReviewerProviders: Set<ActiveReviewerProvider>
  summaryLabel: string
}> {
  const passed = new Set<string>()
  const completedReviewerProviders = new Set<ActiveReviewerProvider>()
  let hasPendingNonReviewer = false
  let hasPendingAny = false
  let hasFailed = false
  let total = 0

  const checksRes = await client.request<{
    check_runs?: Array<{
      id?: unknown
      name?: unknown
      status?: unknown
      conclusion?: unknown
      app?: { slug?: unknown } | null
    }>
  }>(`${repoPath}/commits/${encodeURIComponent(headSha)}/check-runs?per_page=100`)

  if (!checksRes.ok || !Array.isArray(checksRes.data?.check_runs)) {
    throw new CliError(`Failed to inspect check-runs for ${headSha.slice(0, 7)} (${checksRes.errorMessage}).`)
  }

  // Keep only the latest check-run per `(appSlug, name)` so an older `cancelled` run from
  // GitHub Actions `concurrency: cancel-in-progress` never masks a newer queued/passing run.
  const latestRunByKey = new Map<
    string,
    {
      id: number
      name: string
      status: string
      conclusion: string | null
      appSlug: string
    }
  >()
  let syntheticSeq = 0
  for (const run of checksRes.data.check_runs) {
    syntheticSeq += 1
    const name = typeof run.name === 'string' ? run.name.trim() : ''
    const status = typeof run.status === 'string' ? run.status.toLowerCase() : ''
    const conclusion = typeof run.conclusion === 'string' ? run.conclusion.toLowerCase() : null
    const appSlug = typeof run.app?.slug === 'string' ? run.app.slug.toLowerCase() : ''
    const runId = typeof run.id === 'number' && Number.isFinite(run.id) ? run.id : syntheticSeq
    const key = `${appSlug}:${name.toLowerCase()}`
    const prev = latestRunByKey.get(key)
    if (!prev || runId >= prev.id) {
      latestRunByKey.set(key, { id: runId, name, status, conclusion, appSlug })
    }
  }

  for (const run of latestRunByKey.values()) {
    total += 1
    const { name, status, conclusion, appSlug } = run
    const matchedProviders = activeReviewers.filter((prov) =>
      matchesConfiguredReviewerCheckInDeps(prov, appSlug, name)
    )
    const isReviewer = matchedProviders.length > 0

    if (status !== 'completed') {
      hasPendingAny = true
      if (!isReviewer) {
        hasPendingNonReviewer = true
      }
      continue
    }

    if (conclusion && FAIL_CHECK_CONCLUSIONS.has(conclusion)) {
      hasFailed = true
    } else if (
      name &&
      (conclusion === 'success' ||
        (name !== 'validate' &&
          (conclusion === 'neutral' || (!isReviewer && conclusion === 'skipped'))))
    ) {
      passed.add(name)
      for (const prov of matchedProviders) {
        completedReviewerProviders.add(prov)
      }
    }
  }

  const statusRes = await client.request<{
    statuses?: Array<{ context?: unknown; state?: unknown }>
  }>(`${repoPath}/commits/${encodeURIComponent(headSha)}/status`)
  if (!statusRes.ok) {
    throw new CliError(
      `Failed to read commit statuses for ${headSha.slice(0, 7)} (${statusRes.errorMessage}).`
    )
  }
  const rawStatuses = Array.isArray(statusRes.data?.statuses) ? statusRes.data.statuses : []
  const seenContexts = new Set<string>()
  for (const st of rawStatuses) {
    const context = typeof st?.context === 'string' ? st.context.trim() : ''
    if (!context || seenContexts.has(context)) continue
    seenContexts.add(context)
    total += 1
    const state = typeof st?.state === 'string' ? st.state.toLowerCase() : ''
    const matchedProviders = activeReviewers.filter((prov) =>
      matchesConfiguredReviewerCheckInDeps(prov, '', context)
    )
    const isReviewer = matchedProviders.length > 0
    if (state === 'success') {
      passed.add(context)
      for (const prov of matchedProviders) completedReviewerProviders.add(prov)
    } else if (state === 'pending') {
      hasPendingAny = true
      if (!isReviewer) hasPendingNonReviewer = true
    } else if (state === 'failure' || state === 'error') {
      hasFailed = true
    }
  }

  const hasCompletedReviewer =
    activeReviewers.length === 0 ||
    activeReviewers.every((prov) => completedReviewerProviders.has(prov))

  const summaryLabel =
    total === 0
      ? 'no-checks'
      : hasFailed
        ? 'failing'
        : hasPendingAny
          ? 'pending'
          : 'passing'

  return {
    total,
    passed,
    hasPendingNonReviewer,
    hasPendingAny,
    hasFailed,
    hasCompletedReviewer,
    completedReviewerProviders,
    summaryLabel
  }
}

async function listTrustedBotPrs(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  repository: string
  mainBranch: string
  devBranch: string
  poolBranch?: string | null
  devAllowedBots: readonly string[]
}): Promise<DepsPullRequestSummary[]> {
  const { client, repoPath, repository, mainBranch, devBranch, poolBranch, devAllowedBots } = options
  const bases = [...new Set([devBranch, mainBranch, ...(poolBranch ? [poolBranch] : [])])]
  const seen = new Set<number>()
  const collected: RawDepsPull[] = []

  for (const base of bases) {
    const res = await client.request<RawDepsPull[]>(
      `${repoPath}/pulls?state=open&base=${encodeURIComponent(base)}&sort=created&direction=asc&per_page=100`
    )
    if (!res.ok || !Array.isArray(res.data)) {
      throw new CliError(`Failed to list open Pull Requests on '${base}' (${res.errorMessage}).`)
    }
    for (const item of res.data) {
      if (typeof item?.number !== 'number' || seen.has(item.number)) continue
      if (!isTrustedBotPrItem(item, repository, devAllowedBots)) continue
      seen.add(item.number)
      collected.push(item)
    }
  }

  const summaries: DepsPullRequestSummary[] = []
  for (const item of collected.sort((a, b) => Number(a.number) - Number(b.number))) {
    const prNumber = Number(item.number)
    const detailRes = await client.request<RawDepsPull>(`${repoPath}/pulls/${prNumber}`)
    const detail = detailRes.ok && detailRes.data ? detailRes.data : item
    const headSha = typeof detail.head?.sha === 'string' ? detail.head.sha : ''
    const baseRef = typeof detail.base?.ref === 'string' ? detail.base.ref : devBranch
    let checkSummary = 'unknown'
    if (headSha) {
      try {
        const checks = await fetchCheckSummaryForSha(client, repoPath, headSha)
        checkSummary = checks.summaryLabel
      } catch {
        checkSummary = 'unknown'
      }
    }
    summaries.push({
      number: prNumber,
      title: stripControlChars(typeof detail.title === 'string' ? detail.title : ''),
      headRef: stripControlChars(typeof detail.head?.ref === 'string' ? detail.head.ref : ''),
      headSha,
      baseRef: stripControlChars(baseRef),
      draft: Boolean(detail.draft),
      needsRetarget: baseRef === mainBranch && mainBranch !== devBranch,
      mergeable: typeof detail.mergeable === 'boolean' ? detail.mergeable : null,
      mergeableState:
        typeof detail.mergeable_state === 'string' ? detail.mergeable_state : 'unknown',
      authorLogin: stripControlChars(
        typeof detail.user?.login === 'string' ? detail.user.login : 'dependabot[bot]'
      ),
      labels: Array.isArray(detail.labels)
        ? detail.labels
            .map((l) => (typeof l?.name === 'string' ? stripControlChars(l.name) : ''))
            .filter(Boolean)
        : [],
      htmlUrl: stripControlChars(typeof detail.html_url === 'string' ? detail.html_url : ''),
      nodeId: typeof detail.node_id === 'string' ? detail.node_id : '',
      checkSummary
    })
  }

  return summaries
}

async function assertNoBlockingNonSelectedDevPr(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  repository: string
  devBranch: string
  devQueueLock: 'all' | 'ready-only' | 'off'
  devAllowedBots: readonly string[]
  targetPrNumber: number
}): Promise<void> {
  if (options.devQueueLock === 'off') return
  const res = await options.client.request<RawDepsPull[]>(
    `${options.repoPath}/pulls?state=open&base=${encodeURIComponent(options.devBranch)}&per_page=100`
  )
  if (!res.ok || !Array.isArray(res.data)) {
    throw new CliError(
      `Failed to inspect active Pull Request queue on '${options.devBranch}' (${res.errorMessage}).`
    )
  }
  const blocker = res.data.find((p) => {
    if (typeof p?.number !== 'number' || p.number === options.targetPrNumber) return false
    const isBot = isTrustedBotPrItem(p, options.repository, options.devAllowedBots)
    if (Boolean(p.draft) && isBot) return false
    if (options.devQueueLock === 'ready-only' && Boolean(p.draft)) return false
    return true
  })
  if (blocker && typeof blocker.number === 'number') {
    throw new CliError(
      `Target branch '${options.devBranch}' is currently locked by Pull Request #${blocker.number} ('${stripControlChars(String(blocker.title ?? ''))}'). Wait until #${blocker.number} merges or closes before promoting #${options.targetPrNumber}.`
    )
  }
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolveWait) => setTimeout(resolveWait, ms))
}

async function waitForRebasedHeadSha(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  prNumber: number
  previousSha: string
  timeoutMs: number
}): Promise<RawDepsPull> {
  const deadline = Date.now() + Math.min(options.timeoutMs, 120_000)
  while (Date.now() < deadline) {
    await sleepMs(1500)
    const res = await options.client.request<RawDepsPull>(`${options.repoPath}/pulls/${options.prNumber}`)
    if (!res.ok || !res.data) continue
    const newSha = typeof res.data.head?.sha === 'string' ? res.data.head.sha : ''
    const state = typeof res.data.mergeable_state === 'string' ? res.data.mergeable_state : ''
    if (
      (newSha && newSha !== options.previousSha) ||
      (res.data.mergeable === true && state !== 'behind' && state !== 'dirty')
    ) {
      return res.data
    }
  }
  throw new CliError(
    `Timed out waiting for Pull Request #${options.prNumber} to finish rebasing onto base branch.`
  )
}

const DEPS_TRUSTED_TRIGGER_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])

interface ResolvedDepsActorIdentity { loginLower: string; isBot: boolean }

interface ResolvedDepsActorResult { actor: ResolvedDepsActorIdentity | null; ok: boolean }

async function resolveAuthenticatedDepsActor(client: ReturnType<typeof createGitHubClient>): Promise<ResolvedDepsActorResult> {
  const userRes = await client.request<{ login?: unknown; type?: unknown }>('/user').catch(() => null)
  if (userRes?.ok && typeof userRes.data?.login === 'string' && userRes.data.login.trim()) {
    const raw = userRes.data.login.trim().toLowerCase()
    const isBot = String(userRes.data.type ?? '').toLowerCase() === 'bot' || raw.endsWith('[bot]')
    return { actor: { loginLower: isBot && !raw.endsWith('[bot]') ? `${raw}[bot]` : raw, isBot }, ok: true }
  }
  if (userRes?.status === 404) return { actor: null, ok: true }
  if (client.graphql) {
    const gqlRes = await client.graphql<{ viewer?: { __typename?: unknown; login?: unknown } }>('query { viewer { __typename login } }').catch(() => null)
    const rawViewer = typeof gqlRes?.data?.viewer?.login === 'string' ? gqlRes.data.viewer.login.trim().toLowerCase() : ''
    if (gqlRes?.ok && rawViewer) {
      const isBot = String(gqlRes.data?.viewer?.__typename ?? '') === 'Bot' || rawViewer.endsWith('[bot]')
      return { actor: { loginLower: isBot && !rawViewer.endsWith('[bot]') ? `${rawViewer}[bot]` : rawViewer, isBot }, ok: true }
    }
  }
  return { actor: null, ok: false }
}

async function recoverDepsHeadTriggerComments(
  client: ReturnType<typeof createGitHubClient>, repoPath: string, prNumber: number, headSha: string, actor: ResolvedDepsActorIdentity | null, trustedIds: Set<number | string>
): Promise<{ complete: boolean; alreadyTriggeredByTrusted: boolean }> {
  const marker = `<!-- eggy-push-review:${headSha} -->`
  let alreadyTriggeredByTrusted = trustedIds.size > 0
  for (let page = 1; page <= 20; page += 1) {
    const url = page === 1 ? `${repoPath}/issues/${prNumber}/comments?per_page=100` : `${repoPath}/issues/${prNumber}/comments?per_page=100&page=${page}`
    const existing = await client.request<Array<{ id?: number | string; body?: unknown; author_association?: unknown; user?: { login?: string | null; type?: string | null } | null }>>(url).catch(() => null)
    if (!existing?.ok || !Array.isArray(existing.data)) return { complete: false, alreadyTriggeredByTrusted }
    for (const c of existing.data) {
      if (typeof c?.body !== 'string' || !c.body.includes(marker)) continue
      const rawLogin = typeof c.user?.login === 'string' ? c.user.login.trim().toLowerCase() : ''
      if (!rawLogin || isVerifiedReviewerBotActor(c.user)) continue
      const cIsBot = String(c.user?.type ?? '').toLowerCase() === 'bot' || rawLogin.endsWith('[bot]')
      const cCanonical = cIsBot && !rawLogin.endsWith('[bot]') ? `${rawLogin}[bot]` : rawLogin
      const isOwnActor = Boolean(actor && cIsBot === actor.isBot && cCanonical === actor.loginLower)
      const assoc = typeof c.author_association === 'string' ? c.author_association.trim().toUpperCase() : ''
      const isTrustedMember = !EXCLUDED_TRIGGER_BOT_LOGINS.has(rawLogin) && !EXCLUDED_TRIGGER_BOT_LOGINS.has(cCanonical) && DEPS_TRUSTED_TRIGGER_ASSOCIATIONS.has(assoc)
      if (isOwnActor || isTrustedMember) {
        alreadyTriggeredByTrusted = true
        if (isOwnActor && (typeof c.id === 'number' || typeof c.id === 'string')) trustedIds.add(c.id)
      }
    }
    if (existing.data.length < 100) return { complete: true, alreadyTriggeredByTrusted }
  }
  return { complete: false, alreadyTriggeredByTrusted }
}

async function requestConfiguredDepsReviewersIfNeeded(
  client: ReturnType<typeof createGitHubClient>, repoPath: string, prNumber: number, headSha: string, activeReviewers: readonly ActiveReviewerProvider[], actorRes: ResolvedDepsActorResult, trustedIds = new Set<number | string>()
): Promise<{ trustedIds: Set<number | string>; complete: boolean }> {
  if (activeReviewers.length === 0 || !headSha) return { trustedIds, complete: true }
  const rec = actorRes.ok ? await recoverDepsHeadTriggerComments(client, repoPath, prNumber, headSha, actorRes.actor, trustedIds) : { complete: false, alreadyTriggeredByTrusted: false }
  const checksNow = await fetchCheckSummaryForSha(client, repoPath, headSha, activeReviewers)
  if (checksNow.hasCompletedReviewer) return { trustedIds, complete: rec.complete }
  if (activeReviewers.includes('copilot') && !checksNow.completedReviewerProviders.has('copilot')) {
    await client.request(`${repoPath}/pulls/${prNumber}/requested_reviewers`, { method: 'POST', body: { reviewers: ['copilot-pull-request-reviewer[bot]'] } }).catch(() => undefined)
  }
  const triggers = activeReviewers.filter((prov) => !checksNow.completedReviewerProviders.has(prov)).map((prov) => getReviewerTriggerCommand(prov)).filter(Boolean)
  if (triggers.length > 0 && rec.complete && !rec.alreadyTriggeredByTrusted) {
    const postRes = await client.request<{ id?: number | string }>(`${repoPath}/issues/${prNumber}/comments`, { method: 'POST', body: { body: `${triggers.join('\n')}\n<!-- eggy-push-review:${headSha} -->` } }).catch(() => null)
    if (postRes?.ok && (typeof postRes.data?.id === 'number' || typeof postRes.data?.id === 'string')) trustedIds.add(postRes.data.id)
  }
  return { trustedIds, complete: rec.complete }
}

async function assertChecksAndReviewsReadyForMerge(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  owner: string
  repo: string
  prNumber: number
  headSha: string
  requiredChecks: string[]
  expectReviewer: boolean
  isBotAuthoredPr?: boolean
  reviewerProviders?: readonly ActiveReviewerProvider[]
  trustedTriggerCommentIds?: Set<number | string>
  triggerRecoveryComplete?: boolean
  actorState?: ResolvedDepsActorResult
  timeoutMs: number
  log: (line: string) => void
}): Promise<void> {
  const effectiveTimeoutMs = Math.min(Math.max(options.timeoutMs, 1_000), 900_000)
  const pollIntervalMs = Math.min(5_000, Math.max(50, Math.floor(effectiveTimeoutMs / 20)))
  const deadline = Date.now() + effectiveTimeoutMs
  const effectiveRequired = [...new Set(['validate', ...options.requiredChecks])]
  const activeReviewers: readonly ActiveReviewerProvider[] = options.reviewerProviders ?? (options.expectReviewer ? ['coderabbit'] : [])
  const trustedIds = options.trustedTriggerCommentIds ?? new Set<number | string>()
  let actorState: ResolvedDepsActorResult = options.actorState ?? { actor: null, ok: true }
  let recoveryComplete = options.triggerRecoveryComplete ?? true

  while (true) {
    const checks = await fetchCheckSummaryForSha(options.client, options.repoPath, options.headSha, activeReviewers)
    if (checks.hasFailed) throw new CliError(`Pull Request #${options.prNumber} has failing check(s) on ${options.headSha.slice(0, 7)}.`)

    const missingRequired = effectiveRequired.filter((req) => !checks.passed.has(req))
    let reviewerDone = !options.expectReviewer
    if (options.expectReviewer && !checks.hasPendingAny && missingRequired.length === 0 && checks.total > 0) {
      if (!recoveryComplete) {
        if (!actorState.ok) actorState = await resolveAuthenticatedDepsActor(options.client)
        if (actorState.ok) recoveryComplete = (await recoverDepsHeadTriggerComments(options.client, options.repoPath, options.prNumber, options.headSha, actorState.actor, trustedIds)).complete
      }
      if (recoveryComplete) {
        const trustedActorLogin = actorState.actor && !actorState.actor.isBot ? actorState.actor.loginLower : null
        const snap = await fetchUniversalPrGateSnapshot({ client: options.client, owner: options.owner, repo: options.repo, prNumber: options.prNumber, headSha: options.headSha, providers: activeReviewers, trustedActorLogin, trustedTriggerCommentIds: trustedIds })
        if (!snap.apiError) {
          if (snap.evalGate.outcome === 'changes_requested' || snap.hasMoreThreads) {
            throw new CliError(`Pull Request #${options.prNumber} has CHANGES_REQUESTED or blocking findings from [${activeReviewers.join(', ')}].`)
          }
          const snapChecks = activeReviewers.filter((prov) => snap.runs.some((r) => matchesConfiguredReviewerCheckInDeps(prov, String(r.app?.slug ?? '').toLowerCase(), String(r.name ?? ''))))
          const snapPending = activeReviewers.filter((prov) => snap.runs.some((r) => matchesConfiguredReviewerCheckInDeps(prov, String(r.app?.slug ?? '').toLowerCase(), String(r.name ?? '')) && String(r.status ?? '').toLowerCase() !== 'completed'))
          const botSkippedProviders = options.isBotAuthoredPr
            ? activeReviewers.filter((prov) => {
                const latestByName = new Map<string, { id: number; status: string; conclusion: string }>()
                snap.runs.forEach((r, idx) => {
                  const slug = String(r.app?.slug ?? '').toLowerCase()
                  const name = String(r.name ?? '').trim()
                  if (!matchesConfiguredReviewerCheckInDeps(prov, slug, name)) return
                  const id = typeof r.id === 'number' && Number.isFinite(r.id) ? r.id : idx + 1
                  const key = `${slug}:${name.toLowerCase()}`
                  const prev = latestByName.get(key)
                  if (!prev || id >= prev.id) {
                    latestByName.set(key, { id, status: String(r.status ?? '').toLowerCase(), conclusion: String(r.conclusion ?? '').toLowerCase() })
                  }
                })
                if (latestByName.size === 0 || ![...latestByName.values()].every((r) => r.status === 'completed' && r.conclusion === 'skipped')) return false
                const provComments = snap.comments.filter((cm) => isVerifiedReviewerBotActor(cm.user, [prov]))
                if (provComments.length === 0) return false
                const latestComment = provComments.reduce((acc, cur) => {
                  const accTs = Date.parse(String(acc.updated_at ?? acc.created_at ?? ''))
                  const curTs = Date.parse(String(cur.updated_at ?? cur.created_at ?? ''))
                  if (Number.isFinite(accTs) && Number.isFinite(curTs)) return curTs >= accTs ? cur : acc
                  return cur
                })
                const latestBody = String(latestComment.body ?? '')
                return /authored by a bot without an assigned|skipped due to path filters/i.test(latestBody) && !/draft detected/i.test(latestBody)
              })
            : []
          const combinedDone = new Set([...[...checks.completedReviewerProviders].filter((p) => !snapChecks.includes(p)), ...snap.evalGate.completedProviders, ...botSkippedProviders])
          reviewerDone = snapPending.length === 0 && activeReviewers.every((prov) => combinedDone.has(prov))
        }
      }
    }
    const waitingForReviewer = options.expectReviewer && !reviewerDone
    if (!checks.hasPendingAny && missingRequired.length === 0 && !waitingForReviewer && checks.total > 0) break

    if (Date.now() >= deadline) {
      const reasons: string[] = []
      if (checks.hasPendingAny) reasons.push('pending checks')
      if (missingRequired.length > 0) reasons.push(`missing required checks: ${missingRequired.join(', ')}`)
      if (!recoveryComplete) reasons.push('incomplete trigger comment recovery')
      if (waitingForReviewer) reasons.push(`pending [${activeReviewers.join(', ')}] review`)
      if (checks.total === 0) reasons.push('no check-runs reported yet')
      throw new CliError(`Timed out waiting for Pull Request #${options.prNumber} checks (${reasons.join('; ')}).`)
    }
    options.log(`Waiting for checks/review on #${options.prNumber} (${options.headSha.slice(0, 7)})...`)
    await sleepMs(pollIntervalMs)
  }

  if (options.client.graphql) {
    const gqlRes = await options.client.graphql<{
      repository?: {
        pullRequest?: {
          reviewDecision?: string | null
          reviewThreads?: { nodes?: Array<{ isResolved?: boolean }> }
        } | null
      } | null
    }>(
      `query($owner: String!, $repo: String!, $prNumber: Int!) {
        repository(owner: $owner, name: $repo) {
          pullRequest(number: $prNumber) {
            reviewDecision
            reviewThreads(first: 100) {
              nodes { isResolved }
            }
          }
        }
      }`,
      { owner: options.owner, repo: options.repo, prNumber: options.prNumber }
    )
    const gqlPr = gqlRes.ok ? gqlRes.data?.repository?.pullRequest : null
    if (!gqlPr || typeof gqlPr !== 'object') {
      throw new CliError(
        `Could not inspect reviews for Pull Request #${options.prNumber}${gqlRes.ok ? ' (missing pull request review data)' : ` (${gqlRes.errorMessage || `HTTP ${gqlRes.status}`})`}; refusing to merge without a verified review gate.`
      )
    }
    if (gqlPr.reviewDecision === 'CHANGES_REQUESTED') {
      throw new CliError(
        `Pull Request #${options.prNumber} has CHANGES_REQUESTED review decision.`
      )
    }
    const threadNodes = gqlPr.reviewThreads?.nodes
    if (!Array.isArray(threadNodes)) {
      throw new CliError(
        `Could not inspect review threads for Pull Request #${options.prNumber}; refusing to merge without a verified review gate.`
      )
    }
    const unresolvedCount = threadNodes.filter((t) => t?.isResolved === false).length
    if (unresolvedCount > 0) {
      throw new CliError(
        `Pull Request #${options.prNumber} has ${unresolvedCount} unresolved review thread(s).`
      )
    }
  }
}

const POOL_ISSUE_TITLE = 'chore: dependabot'

async function findOrCreatePoolIssueRecord(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  owner?: string
  repo?: string
  devBranch?: string
  poolBranch: string
  createIfMissing: boolean
}): Promise<{ number: number; nodeId: string } | null> {
  const { client, repoPath, poolBranch, createIfMissing } = options
  const issuesRes = await client.request<
    Array<{ number?: unknown; node_id?: unknown; title?: unknown; pull_request?: unknown }>
  >(`${repoPath}/issues?state=open&per_page=100`)
  if (issuesRes.ok && Array.isArray(issuesRes.data)) {
    const existing = issuesRes.data.find(
      (i) =>
        typeof i?.number === 'number' &&
        !i.pull_request &&
        typeof i.title === 'string' &&
        i.title.trim() === POOL_ISSUE_TITLE
    )
    if (existing && typeof existing.number === 'number') {
      return {
        number: existing.number,
        nodeId: typeof existing.node_id === 'string' ? existing.node_id : ''
      }
    }
  }
  if (!createIfMissing) return null

  const parts = repoPath.replace(/^\/repos\//, '').split('/')
  const owner = options.owner || decodeURIComponent(parts[0] || '')
  const repo = options.repo || decodeURIComponent(parts[1] || '')
  const devBranch = options.devBranch || 'dev'

  if (owner && repo) {
    await ensureDependabotPoolLabels(client, owner, repo).catch(() => undefined)
  }

  let assigneeLogin = ''
  try {
    const userRes = await client.request<{ login?: unknown }>('/user')
    if (
      userRes.ok &&
      typeof userRes.data?.login === 'string' &&
      userRes.data.login.trim() &&
      !userRes.data.login.trim().toLowerCase().endsWith('[bot]')
    ) {
      assigneeLogin = userRes.data.login.trim()
    }
  } catch {
    assigneeLogin = ''
  }

  const created = await client.request<{ number?: unknown; node_id?: unknown }>(
    `${repoPath}/issues`,
    {
      method: 'POST',
      body: {
        title: POOL_ISSUE_TITLE,
        body: buildDependabotPoolIssueBody({
          owner,
          repo,
          devBranch,
          poolBranch,
          issueTitle: POOL_ISSUE_TITLE
        }),
        labels: [...DEFAULT_DEPENDABOT_POOL_ISSUE_LABELS],
        ...(assigneeLogin ? { assignees: [assigneeLogin] } : {})
      }
    }
  )
  if (!created.ok || typeof created.data?.number !== 'number') {
    throw new CliError(`Failed to create '${POOL_ISSUE_TITLE}' Issue (${created.errorMessage}).`)
  }
  const nodeId = typeof created.data.node_id === 'string' ? created.data.node_id : ''
  if (owner && nodeId) {
    await setIssuePriorityField(client, {
      owner,
      issueNodeId: nodeId
    }).catch(() => false)
  }
  return {
    number: created.data.number,
    nodeId
  }
}

async function findOrCreatePoolIssue(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  owner?: string
  repo?: string
  devBranch?: string
  poolBranch: string
  createIfMissing: boolean
}): Promise<number | null> {
  const record = await findOrCreatePoolIssueRecord(options)
  return record?.number ?? null
}

async function inspectPoolBranchStatus(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  devBranch: string
  poolBranch: string
}): Promise<DepsPoolBranchStatus> {
  const { client, repoPath, devBranch, poolBranch } = options
  const refRes = await client.request<{ object?: { sha?: unknown } }>(
    `${repoPath}/git/ref/heads/${encodeRefPath(poolBranch)}`
  )
  const issueNumber = await findOrCreatePoolIssue({
    client,
    repoPath,
    poolBranch,
    createIfMissing: false
  }).catch(() => null)

  if (!refRes.ok) {
    if (refRes.status === 404) {
      return { branch: poolBranch, exists: false, issueNumber, aheadOfDev: 0, behindDev: 0 }
    }
    throw new CliError(
      `Failed to inspect pool branch '${poolBranch}' (${refRes.errorMessage || `HTTP ${refRes.status}`}).`
    )
  }

  const cmpRes = await client.request<{ ahead_by?: unknown; behind_by?: unknown }>(
    `${repoPath}/compare/${encodeRefPath(devBranch)}...${encodeRefPath(poolBranch)}`
  )
  if (
    !cmpRes.ok ||
    typeof cmpRes.data?.ahead_by !== 'number' ||
    typeof cmpRes.data?.behind_by !== 'number'
  ) {
    throw new CliError(
      `Failed to compare '${devBranch}'...'${poolBranch}' (${cmpRes.ok ? 'missing ahead/behind counts' : cmpRes.errorMessage || `HTTP ${cmpRes.status}`}).`
    )
  }
  return {
    branch: poolBranch,
    exists: true,
    issueNumber,
    aheadOfDev: cmpRes.data.ahead_by,
    behindDev: cmpRes.data.behind_by
  }
}

const POOL_MUTATION_RULE_TYPES = new Set(['deletion', 'non_fast_forward', 'update', 'pull_request'])
const RULESET_BYPASS_GRANTED = new Set(['always', 'exempt'])

function encodeBase64UrlJson(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

function normalizePemPrivateKeyFromEnv(env: NodeJS.ProcessEnv): string {
  const rawInline = typeof env.GITHUB_APP_PRIVATE_KEY === 'string' ? env.GITHUB_APP_PRIVATE_KEY.trim() : ''
  if (rawInline) {
    return rawInline.includes('\\n') ? rawInline.replace(/\\n/g, '\n') : rawInline
  }
  const rawB64 =
    typeof env.GITHUB_APP_PRIVATE_KEY_BASE64 === 'string'
      ? env.GITHUB_APP_PRIVATE_KEY_BASE64.trim()
      : ''
  if (!rawB64) return ''
  try {
    return Buffer.from(rawB64, 'base64').toString('utf8').trim()
  } catch {
    return ''
  }
}

/**
 * Mints a short-lived Eggy GitHub App installation client when `GITHUB_APP_ID` and
 * `GITHUB_APP_PRIVATE_KEY` / `GITHUB_APP_PRIVATE_KEY_BASE64` are available in `env`.
 * Allows protected `chore/dependabot` pool sync/merge/reset operations via the authorized
 * App bypass actor without ever weakening `Eggy dependabot Pool Protection`.
 */
export async function resolveEggyAppPoolClient(options: {
  env: NodeJS.ProcessEnv
  owner: string
  repo: string
  timeoutMs?: number
}): Promise<ReturnType<typeof createGitHubClient> | null> {
  const appId = typeof options.env.GITHUB_APP_ID === 'string' ? options.env.GITHUB_APP_ID.trim() : ''
  const privateKey = normalizePemPrivateKeyFromEnv(options.env)
  if (!appId || !privateKey || !/^\d+$/.test(appId)) {
    return null
  }
  let apiBase = (options.env.GITHUB_API_URL || 'https://api.github.com').trim()
  while (apiBase.endsWith('/')) {
    apiBase = apiBase.slice(0, -1)
  }
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 15_000, 3_000), 30_000)

  try {
    const nowSec = Math.floor(Date.now() / 1000)
    const header = encodeBase64UrlJson({ alg: 'RS256', typ: 'JWT' })
    const payload = encodeBase64UrlJson({ iat: nowSec - 60, exp: nowSec + 540, iss: appId })
    const signingInput = `${header}.${payload}`
    const signer = createSign('RSA-SHA256')
    signer.update(signingInput, 'utf8')
    const signature = signer.sign(privateKey).toString('base64url')
    const jwt = `${signingInput}.${signature}`

    const commonHeaders = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${jwt}`,
      'User-Agent': 'eggy-cli',
      'X-GitHub-Api-Version': '2022-11-28'
    }
    const instRes = await fetch(
      `${apiBase}/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repo)}/installation`,
      {
        headers: commonHeaders,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs)
      }
    )
    if (!instRes.ok) return null
    const instBody = (await instRes.json()) as { id?: unknown }
    if (typeof instBody?.id !== 'number' || !Number.isSafeInteger(instBody.id)) return null

    const tokenRes = await fetch(
      `${apiBase}/app/installations/${instBody.id}/access_tokens`,
      {
        method: 'POST',
        headers: { ...commonHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ repositories: [options.repo] }),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs)
      }
    )
    if (!tokenRes.ok) return null
    const tokenBody = (await tokenRes.json()) as { token?: unknown }
    if (typeof tokenBody?.token !== 'string' || !tokenBody.token.trim()) return null

    return createGitHubClient({
      token: tokenBody.token.trim(),
      apiUrl: options.env.GITHUB_API_URL,
      graphqlUrl: options.env.GITHUB_GRAPHQL_URL,
      timeoutMs
    })
  } catch {
    return null
  }
}

/**
 * Synchronizes `chore/dependabot` onto `dev` cleanly:
 * - If `chore/dependabot` has 0 commits ahead of `dev`, fast-forwards `chore/dependabot`
 *   non-destructively (`force: false`) so GitHub atomically rejects concurrent pool updates.
 * - If `chore/dependabot` is ahead of `dev` with a complete comparison and exact tree
 *   content equivalence (`poolTreeSha === devTreeSha`), resets cleanly to `dev` HEAD.
 * - Otherwise merges `dev` into `chore/dependabot`, preserving all queued dependency updates.
 */
export async function syncDependabotPoolWithDev(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  devBranch: string
  poolBranch: string
  log?: (line: string) => void
}): Promise<{ status: 'up-to-date' | 'reset' | 'merged' | 'missing'; aheadOfDev: number; behindDev: number }> {
  const { client, repoPath, devBranch, poolBranch } = options
  const log = options.log ?? (() => {})
  const devRefRes = await client.request<{ object?: { sha?: unknown } }>(
    `${repoPath}/git/ref/heads/${encodeRefPath(devBranch)}`
  )
  const devSha =
    devRefRes.ok && typeof devRefRes.data?.object?.sha === 'string'
      ? devRefRes.data.object.sha.trim()
      : ''
  if (!devSha) {
    throw new CliError(`Failed to resolve '${devBranch}' SHA (${devRefRes.errorMessage}).`)
  }
  const poolRefRes = await client.request<{ object?: { sha?: unknown } }>(
    `${repoPath}/git/ref/heads/${encodeRefPath(poolBranch)}`
  )
  if (!poolRefRes.ok) {
    if (poolRefRes.status === 404) {
      return { status: 'missing', aheadOfDev: 0, behindDev: 0 }
    }
    throw new CliError(
      `Failed to resolve '${poolBranch}' SHA (${poolRefRes.errorMessage}).`
    )
  }
  const poolSha =
    typeof poolRefRes.data?.object?.sha === 'string' ? poolRefRes.data.object.sha.trim() : ''

  const cmpRes = await client.request<{
    ahead_by?: unknown
    behind_by?: unknown
    commits?: Array<{ sha?: unknown; commit?: { tree?: { sha?: unknown } | null } | null }>
    base_commit?: { commit?: { tree?: { sha?: unknown } | null } | null } | null
  }>(`${repoPath}/compare/${encodeRefPath(devBranch)}...${encodeRefPath(poolBranch)}`)
  if (!cmpRes.ok || !cmpRes.data) {
    throw new CliError(
      `Failed to compare '${devBranch}...${poolBranch}' (${cmpRes.errorMessage}).`
    )
  }
  const aheadOfDev = typeof cmpRes.data.ahead_by === 'number' ? cmpRes.data.ahead_by : 0
  const behindDev = typeof cmpRes.data.behind_by === 'number' ? cmpRes.data.behind_by : 0
  if (behindDev === 0) {
    return { status: 'up-to-date', aheadOfDev, behindDev: 0 }
  }

  if (aheadOfDev === 0) {
    log(`Fast-forwarding '${poolBranch}' onto '${devBranch}' (${devSha.slice(0, 7)})...`)
    const ffRes = await client.request(
      `${repoPath}/git/refs/heads/${encodeRefPath(poolBranch)}`,
      {
        method: 'PATCH',
        body: { sha: devSha, force: false }
      }
    )
    if (!ffRes.ok) {
      throw new CliError(
        `Failed to fast-forward '${poolBranch}' onto '${devBranch}' (${ffRes.errorMessage}). A concurrent dependency update may have landed; re-run 'eggy deps pool'.`
      )
    }
    return { status: 'reset', aheadOfDev: 0, behindDev: 0 }
  }

  // Only allow a force reset when the full comparison was inspected (not truncated past 250 commits)
  // AND the pool tip has exact tree content equivalence with dev HEAD (zero unmerged file changes).
  const returnedCommits = Array.isArray(cmpRes.data.commits) ? cmpRes.data.commits : []
  let hasIdenticalTreeContent = false
  if (returnedCommits.length === aheadOfDev && poolSha) {
    const [devCommitRes, poolCommitRes] = await Promise.all([
      client.request<{ tree?: { sha?: unknown } | null }>(
        `${repoPath}/git/commits/${encodeURIComponent(devSha)}`
      ),
      client.request<{ tree?: { sha?: unknown } | null }>(
        `${repoPath}/git/commits/${encodeURIComponent(poolSha)}`
      )
    ])
    const devTreeSha =
      devCommitRes.ok && typeof devCommitRes.data?.tree?.sha === 'string'
        ? devCommitRes.data.tree.sha.trim()
        : ''
    const poolTreeSha =
      poolCommitRes.ok && typeof poolCommitRes.data?.tree?.sha === 'string'
        ? poolCommitRes.data.tree.sha.trim()
        : ''
    if (devTreeSha && poolTreeSha && devTreeSha === poolTreeSha) {
      // Re-verify pool ref has not advanced concurrently before resetting
      const recheckPoolRef = await client.request<{ object?: { sha?: unknown } }>(
        `${repoPath}/git/ref/heads/${encodeRefPath(poolBranch)}`
      )
      const currentPoolSha =
        recheckPoolRef.ok && typeof recheckPoolRef.data?.object?.sha === 'string'
          ? recheckPoolRef.data.object.sha.trim()
          : ''
      if (currentPoolSha === poolSha) {
        hasIdenticalTreeContent = true
      }
    }
  }

  if (hasIdenticalTreeContent) {
    log(`Resetting '${poolBranch}' cleanly onto '${devBranch}' (${devSha.slice(0, 7)}) (identical tree content)...`)
    const resetRes = await client.request(
      `${repoPath}/git/refs/heads/${encodeRefPath(poolBranch)}`,
      {
        method: 'PATCH',
        body: { sha: devSha, force: true }
      }
    )
    if (!resetRes.ok) {
      throw new CliError(
        `Failed to reset '${poolBranch}' onto '${devBranch}' (${resetRes.errorMessage}).`
      )
    }
    return { status: 'reset', aheadOfDev: 0, behindDev: 0 }
  }

  log(`Syncing '${devBranch}' -> '${poolBranch}'...`)
  const mergeSync = await client.request(`${repoPath}/merges`, {
    method: 'POST',
    body: {
      base: poolBranch,
      head: devBranch,
      commit_message: `chore: sync ${devBranch} into ${poolBranch}`
    }
  })
  if (!mergeSync.ok) {
    throw new CliError(
      `Failed to sync '${devBranch}' into '${poolBranch}' (${mergeSync.errorMessage}). Resolve lockfile conflicts before promoting.`
    )
  }
  return { status: 'merged', aheadOfDev, behindDev: 0 }
}

/**
 * Preflight for protected pool mutations (sync merge, post-promotion reset, delete/recreate).
 * The generated pool ruleset only lets bypass actors (the installed Eggy GitHub App) perform them,
 * so verify that the current credential can bypass every ruleset restricting those operations
 * BEFORE promotion starts, instead of failing after the promotion PR has already merged.
 */
async function assertPoolMutationAuthorized(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  poolBranch: string
}): Promise<void> {
  const { client, repoPath, poolBranch } = options
  const rulesRes = await client.request<
    Array<{
      type?: unknown
      ruleset_id?: unknown
      ruleset_source_type?: unknown
      ruleset_source?: unknown
    }>
  >(`${repoPath}/rules/branches/${encodeRefPath(poolBranch)}?per_page=100`)
  if (
    rulesRes.status === 404 ||
    isGitHubRulesetPlanRestrictionError(rulesRes.status, rulesRes.errorMessage)
  ) {
    // No rulesets apply (or the plan does not support rulesets): the caller's token is sufficient.
    return
  }
  if (!rulesRes.ok || !Array.isArray(rulesRes.data)) {
    throw new CliError(
      `Could not inspect rules protecting '${poolBranch}' (${rulesRes.errorMessage || `HTTP ${rulesRes.status}`}); promotion was not started.`
    )
  }
  const rulesetPaths = new Map<number, string>()
  for (const rule of rulesRes.data) {
    const id = rule?.ruleset_id
    if (
      typeof rule?.type !== 'string' ||
      !POOL_MUTATION_RULE_TYPES.has(rule.type) ||
      typeof id !== 'number' ||
      !Number.isSafeInteger(id) ||
      id < 1 ||
      rulesetPaths.has(id)
    ) {
      continue
    }
    // Always inspect through the repository ruleset endpoint (which includes inherited
    // organization rulesets and populates `current_user_can_bypass`, unlike `/orgs/.../rulesets`).
    rulesetPaths.set(id, `${repoPath}/rulesets/${id}`)
  }
  const blocking: string[] = []
  for (const [id, path] of rulesetPaths) {
    const rulesetRes = await client.request<{ name?: unknown; current_user_can_bypass?: unknown }>(path)
    if (!rulesetRes.ok) {
      throw new CliError(
        `Could not inspect ruleset #${id} protecting '${poolBranch}' (${rulesetRes.errorMessage || `HTTP ${rulesetRes.status}`}); promotion was not started.`
      )
    }
    const canBypass = rulesetRes.data?.current_user_can_bypass
    if (typeof canBypass !== 'string' || !RULESET_BYPASS_GRANTED.has(canBypass)) {
      const name = typeof rulesetRes.data?.name === 'string' ? rulesetRes.data.name.trim() : ''
      blocking.push(name ? `'${stripControlChars(name)}'` : `#${id}`)
    }
  }
  if (blocking.length > 0) {
    throw new CliError(
      `'${poolBranch}' is protected by ruleset ${blocking.join(', ')}, which only its bypass actors (the installed Eggy GitHub App) may use to sync, reset, or recreate the pool. The current GitHub credential cannot bypass it, so promotion was not started. Re-run 'eggy deps promote' with the Eggy GitHub App installation token in GH_TOKEN, or add that App as a bypass actor; do not weaken the pool protection.`
    )
  }
}

async function resetOrRecreatePoolBranchRemote(options: {
  client: ReturnType<typeof createGitHubClient>
  commentClient?: ReturnType<typeof createGitHubClient>
  repoPath: string
  owner: string
  repo: string
  devBranch: string
  poolBranch: string
  newDevSha: string
}): Promise<void> {
  const { client, repoPath, owner, repo, devBranch, poolBranch, newDevSha } = options
  const commentClient = options.commentClient ?? client
  const openRes = await client.request<
    Array<{ number?: unknown; user?: { login?: unknown; type?: unknown } | null }>
  >(`${repoPath}/pulls?state=open&base=${encodeURIComponent(poolBranch)}&per_page=100`)
  const openPrs = openRes.ok && Array.isArray(openRes.data) ? openRes.data : []

  if (openPrs.length === 0) {
    await client
      .request(`${repoPath}/git/refs/heads/${encodeRefPath(poolBranch)}`, { method: 'DELETE' })
      .catch(() => undefined)
    const freshIssue = await findOrCreatePoolIssueRecord({
      client,
      repoPath,
      owner,
      repo,
      devBranch,
      poolBranch,
      createIfMissing: true
    })
    let linkedCreated = false
    if (freshIssue?.nodeId && client.createLinkedBranch && client.graphql) {
      try {
        const repoInfo = await client.request<{ node_id?: unknown }>(repoPath)
        const repoNodeId =
          repoInfo.ok && typeof repoInfo.data?.node_id === 'string' ? repoInfo.data.node_id : ''
        if (repoNodeId) {
          await client.createLinkedBranch({
            owner,
            repo,
            repositoryNodeId: repoNodeId,
            issueNodeId: freshIssue.nodeId,
            baseSha: newDevSha,
            branchName: poolBranch
          })
          linkedCreated = true
        }
      } catch {
        linkedCreated = false
      }
    }
    if (!linkedCreated) {
      const createRes = await client.request(`${repoPath}/git/refs`, {
        method: 'POST',
        body: { ref: `refs/heads/${poolBranch}`, sha: newDevSha }
      })
      if (!createRes.ok) {
        const patchRes = await client.request(
          `${repoPath}/git/refs/heads/${encodeRefPath(poolBranch)}`,
          {
            method: 'PATCH',
            body: { sha: newDevSha, force: true }
          }
        )
        if (!patchRes.ok) {
          throw new CliError(
            `Failed to reset '${poolBranch}' after promotion (${patchRes.errorMessage}).`
          )
        }
      }
    }
    return
  }

  const patchPoolRes = await client.request(
    `${repoPath}/git/refs/heads/${encodeRefPath(poolBranch)}`,
    {
      method: 'PATCH',
      body: { sha: newDevSha, force: true }
    }
  )
  if (!patchPoolRes.ok) {
    throw new CliError(
      `Failed to reset '${poolBranch}' after promotion (${patchPoolRes.errorMessage}).`
    )
  }
  for (const item of openPrs) {
    if (
      typeof item?.number === 'number' &&
      item.user?.type === 'Bot' &&
      String(item.user.login || '').toLowerCase() === 'dependabot[bot]'
    ) {
      await commentClient
        .request(`${repoPath}/issues/${item.number}/comments`, {
          method: 'POST',
          body: { body: '@dependabot rebase' }
        })
        .catch(() => undefined)
    }
  }
  await findOrCreatePoolIssueRecord({
    client,
    repoPath,
    owner,
    repo,
    devBranch,
    poolBranch,
    createIfMissing: true
  })
}

/**
 * `eggy deps` (alias: `eggy dependabot`) — Manage, retarget, rebase, and safely promote
 * trusted dependency bot PRs parked in Eggy's Virtual Draft Pool (or `chore/dependabot` branch pool) onto `dev`.
 */
export async function runDepsWorkflow(
  options: DepsWorkflowOptions = {}
): Promise<DepsWorkflowResult> {
  const env = options.env ?? process.env
  const exec = options.exec ?? defaultExecRunner
  const log = options.log ?? (() => {})
  const baseCwd = resolve(options.cwd ?? process.cwd())
  const action: DepsSubaction = options.action ?? 'status'
  const dryRun = Boolean(options.dryRun)
  const timeoutMs = parseTimeoutMs(options.timeoutMs, 30_000)
  const pollTimeoutMs = parsePositiveIntFlag(
    options.pollTimeoutMs ?? options.timeoutMs,
    900_000,
    {
      min: 1_000,
      max: 7_200_000,
      flagName: options.pollTimeoutMs !== undefined ? '--poll-timeout-ms' : '--timeout-ms'
    }
  )

  let repoRoot: string | null = null
  try {
    repoRoot = resolve(
      exec('git', ['rev-parse', '--show-toplevel'], { cwd: baseCwd, env }).trim()
    )
  } catch {
    repoRoot = null
  }

  const auth = resolveGitHubToken({
    env,
    readGhCliToken: options.readGhCliToken
  })
  const repository = resolveRepositorySlug({
    explicitRepo: options.repo,
    repoRoot,
    expectedHostname: auth.hostname,
    exec,
    env
  })
  const [owner = '', repo = ''] = repository.split('/')
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
  const cfg = repoRoot
    ? loadRepoEggyPushConfig(repoRoot, options.devBranch)
    : {
        mainBranch: 'main',
        devBranch: options.devBranch || 'dev',
        devQueueLock: 'all' as const,
        dependabotMode: 'draft-pool' as const,
        dependabotPoolBranch: null as string | null,
        devAllowedBots: [
          'dependabot[bot]:dependabot/',
          'renovate[bot]:renovate/',
          'step-security-bot[bot]:stepsecurity/'
        ],
        requiredChecks: [] as string[],
        expectedRequiredChecks: [] as string[],
        reviewer: { provider: 'none' as const }
      }

  const client = createGitHubClient({
    token: auth.token,
    apiUrl: env.GITHUB_API_URL,
    graphqlUrl: env.GITHUB_GRAPHQL_URL,
    timeoutMs
  })

  const poolBranch =
    cfg.dependabotMode === 'branch-pool' && cfg.dependabotPoolBranch
      ? cfg.dependabotPoolBranch
      : options.pool || action === 'pool' || action === 'check'
        ? 'chore/dependabot'
        : null

  if (action === 'init-pool') {
    const targetPool = poolBranch || 'chore/dependabot'
    const devRefRes = await client.request<{ object?: { sha?: unknown } }>(
      `${repoPath}/git/ref/heads/${encodeRefPath(cfg.devBranch)}`
    )
    if (!devRefRes.ok || typeof devRefRes.data?.object?.sha !== 'string') {
      throw new CliError(`Failed to resolve '${cfg.devBranch}' SHA (${devRefRes.errorMessage}).`)
    }
    const devSha = devRefRes.data.object.sha
    if (dryRun) {
      return {
        action,
        dryRun,
        repository,
        mainBranch: cfg.mainBranch,
        devBranch: cfg.devBranch,
        dependabotMode: cfg.dependabotMode,
        prs: [],
        processed: [
          {
            number: 0,
            title: POOL_ISSUE_TITLE,
            action: 'dry-run',
            headSha: devSha,
            htmlUrl: ''
          }
        ]
      }
    }
    const poolIssueRecord = await findOrCreatePoolIssueRecord({
      client,
      repoPath,
      owner,
      repo,
      devBranch: cfg.devBranch,
      poolBranch: targetPool,
      createIfMissing: true
    })
    const issueNumber = poolIssueRecord?.number ?? null
    const existingPoolRef = await client.request(
      `${repoPath}/git/ref/heads/${encodeRefPath(targetPool)}`
    )
    if (!existingPoolRef.ok) {
      let linkedCreated = false
      if (client.createLinkedBranch && client.graphql) {
        try {
          let poolIssueNodeId = poolIssueRecord?.nodeId || ''
          const repoInfo = await client.request<{ node_id?: unknown }>(`${repoPath}`)
          const repoNodeId =
            repoInfo.ok && typeof repoInfo.data?.node_id === 'string' ? repoInfo.data.node_id : ''
          if (!poolIssueNodeId && issueNumber) {
            const issuesRes = await client.request<Array<{ number?: unknown; node_id?: unknown }>>(
              `${repoPath}/issues?state=open&per_page=100`
            )
            poolIssueNodeId =
              issuesRes.ok && Array.isArray(issuesRes.data)
                ? String(
                    issuesRes.data.find((i) => i?.number === issueNumber)?.node_id ?? ''
                  )
                : ''
          }
          if (repoNodeId && poolIssueNodeId) {
            await client.createLinkedBranch({
              owner,
              repo,
              repositoryNodeId: repoNodeId,
              issueNodeId: poolIssueNodeId,
              baseSha: devSha,
              branchName: targetPool
            })
            linkedCreated = true
          }
        } catch {
          linkedCreated = false
        }
      }
      if (!linkedCreated) {
        const createRef = await client.request(`${repoPath}/git/refs`, {
          method: 'POST',
          body: { ref: `refs/heads/${targetPool}`, sha: devSha }
        })
        if (!createRef.ok) {
          throw new CliError(
            `Failed to create bot-only pool branch '${targetPool}' (${createRef.errorMessage}).`
          )
        }
      }
    }
    // Ensure the 6th `Eggy dependabot Pool Protection` ruleset is active with a verified installed
    // Eggy App bypass actor (and repair any existing empty-bypass pool ruleset). Never create or
    // leave the pool `update` rule with `bypass_actors: []`.
    const initWarnings: string[] = []
    let poolSetupIncomplete = false
    try {
      const [repoMetaRes, existingRulesetsRes] = await Promise.all([
        client.request<{ owner?: { type?: unknown } }>(repoPath),
        client.request<Array<{ id?: unknown; name?: unknown }>>(`${repoPath}/rulesets?per_page=100`)
      ])
      if (existingRulesetsRes.ok && Array.isArray(existingRulesetsRes.data)) {
        const existingPoolRuleset = existingRulesetsRes.data.find(
          (r) => typeof r?.name === 'string' && r.name.trim() === DEPENDABOT_POOL_RULESET_NAME
        )
        const existingPoolId =
          typeof existingPoolRuleset?.id === 'number' && Number.isSafeInteger(existingPoolRuleset.id)
            ? existingPoolRuleset.id
            : null

        let needsPoolRulesetWrite = existingPoolId === null
        if (existingPoolId !== null) {
          const detailRes = await client.request<{
            bypass_actors?: Array<{ actor_type?: unknown; actor_id?: unknown }>
          }>(`${repoPath}/rulesets/${existingPoolId}`)
          if (detailRes.ok) {
            const hasIntegrationBypass =
              Array.isArray(detailRes.data?.bypass_actors) &&
              detailRes.data.bypass_actors.some(
                (a) =>
                  a?.actor_type === 'Integration' &&
                  typeof a?.actor_id === 'number' &&
                  Number.isSafeInteger(a.actor_id) &&
                  a.actor_id > 0
              )
            needsPoolRulesetWrite = !hasIntegrationBypass
          }
        }

        if (needsPoolRulesetWrite) {
          const discoveredAppIds: number[] = []
          for (const sibling of existingRulesetsRes.data) {
            const siblingId =
              typeof sibling?.id === 'number' && Number.isSafeInteger(sibling.id) ? sibling.id : null
            const siblingName = typeof sibling?.name === 'string' ? sibling.name.trim() : ''
            if (!siblingId || siblingId === existingPoolId || !siblingName.startsWith('Eggy ')) {
              continue
            }
            const siblingDetail = await client
              .request<{ bypass_actors?: Array<{ actor_type?: unknown; actor_id?: unknown }> }>(
                `${repoPath}/rulesets/${siblingId}`
              )
              .catch(() => ({ ok: false as const, status: 0, data: null, errorMessage: '' }))
            if (siblingDetail.ok && Array.isArray(siblingDetail.data?.bypass_actors)) {
              for (const actor of siblingDetail.data.bypass_actors) {
                if (
                  actor?.actor_type === 'Integration' &&
                  typeof actor?.actor_id === 'number' &&
                  Number.isSafeInteger(actor.actor_id) &&
                  actor.actor_id > 0
                ) {
                  discoveredAppIds.push(actor.actor_id)
                }
              }
            }
          }

          const envPrimaryId = resolveEnvironmentEggyAppId(env)
          const envBypassIds = resolveEnvironmentBypassAppIds(env)
          const knownStageAppIds = [
            EGGY_STAGE_ENVIRONMENTS.prod.appId,
            EGGY_STAGE_ENVIRONMENTS.dev.appId,
            EGGY_STAGE_ENVIRONMENTS.stg.appId,
            EGGY_STAGE_ENVIRONMENTS.hot.appId,
            EGGY_STAGE_ENVIRONMENTS.local.appId
          ]
          const candidateAppIds = Array.from(
            new Set(
              [
                ...(envPrimaryId ? [envPrimaryId] : []),
                ...envBypassIds,
                ...discoveredAppIds,
                ...knownStageAppIds
              ].filter((id): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0)
            )
          )

          const accountMode =
            String(repoMetaRes.data?.owner?.type || '').toLowerCase() === 'organization'
              ? 'organization'
              : 'personal'
          const buildPoolPayload = (ids: number[]) =>
            buildRulesetPayloads({
              mode: accountMode,
              botReviewer: cfg.reviewer?.provider === 'none' ? 'none' : cfg.reviewer?.provider,
              mainBranch: cfg.mainBranch,
              devBranch: cfg.devBranch,
              dependabotPoolBranch: targetPool,
              requiredStatusChecks:
                cfg.requiredChecks.length > 0 ? cfg.requiredChecks : ['validate', 'test'],
              statusCheckIntegrationId: null,
              eggyAppId: ids[0] ?? null,
              eggyAppIds: ids
            }).find((r) => r.name === DEPENDABOT_POOL_RULESET_NAME)

          const endpoint =
            existingPoolId !== null ? `${repoPath}/rulesets/${existingPoolId}` : `${repoPath}/rulesets`
          const method = existingPoolId !== null ? 'PUT' : 'POST'
          let applied = false
          let planUnsupported = false

          const attemptIdsList: number[][] = []
          const priorityIds = Array.from(
            new Set([
              ...(envPrimaryId ? [envPrimaryId] : []),
              ...envBypassIds,
              ...discoveredAppIds
            ])
          )
          if (priorityIds.length > 1) {
            attemptIdsList.push(priorityIds)
          }
          for (const id of candidateAppIds) {
            attemptIdsList.push([id])
          }

          for (const ids of attemptIdsList) {
            const payload = buildPoolPayload(ids)
            if (!payload) continue
            const writeRes = await client.request(endpoint, { method, body: payload })
            if (writeRes.ok) {
              applied = true
              break
            }
            if (isGitHubRulesetPlanRestrictionError(writeRes.status, writeRes.errorMessage)) {
              planUnsupported = true
              initWarnings.push(
                formatUnprotectedRepositoryWarning({
                  repository,
                  mode: accountMode,
                  mainBranch: cfg.mainBranch,
                  devBranch: cfg.devBranch,
                  isPrivate: true,
                  unprotectedBranches: [targetPool],
                  planRestricted: true
                })
              )
              break
            }
            if (writeRes.status !== 422) {
              break
            }
          }

          if (!applied && !planUnsupported) {
            poolSetupIncomplete = true
            initWarnings.push(
              `Could not activate '${DEPENDABOT_POOL_RULESET_NAME}' on '${repository}' because no installed Eggy GitHub App bypass actor was accepted (refusing to create an empty-bypass update restriction). Install the Eggy GitHub App on '${repository}' and re-run 'eggy deps init-pool'.`
            )
          }
        }
      }
    } catch {
      // Best-effort ruleset sync (e.g., private Free-plan repos skip rulesets)
    }
    const poolBranchStatus = await inspectPoolBranchStatus({
      client,
      repoPath,
      devBranch: cfg.devBranch,
      poolBranch: targetPool
    })
    return {
      action,
      dryRun,
      repository,
      mainBranch: cfg.mainBranch,
      devBranch: cfg.devBranch,
      dependabotMode: cfg.dependabotMode,
      poolBranchStatus,
      ...(initWarnings.length > 0 ? { warnings: initWarnings } : {}),
      prs: [],
      processed: [
        {
          number: issueNumber ?? 0,
          title: POOL_ISSUE_TITLE,
          action: poolSetupIncomplete ? 'incomplete' : 'initialized',
          headSha: devSha,
          htmlUrl: ''
        }
      ]
    }
  }

  const allBotPrs = await listTrustedBotPrs({
    client,
    repoPath,
    repository,
    mainBranch: cfg.mainBranch,
    devBranch: cfg.devBranch,
    poolBranch,
    devAllowedBots: cfg.devAllowedBots
  })

  const poolBranchStatus = poolBranch
    ? await inspectPoolBranchStatus({
        client,
        repoPath,
        devBranch: cfg.devBranch,
        poolBranch
      })
    : undefined

  if (action === 'status') {
    return {
      action,
      dryRun,
      repository,
      mainBranch: cfg.mainBranch,
      devBranch: cfg.devBranch,
      dependabotMode: cfg.dependabotMode,
      ...(poolBranchStatus ? { poolBranchStatus } : {}),
      prs: allBotPrs,
      processed: []
    }
  }

  const requestedNumbers = options.prNumbers ?? []

  // Stage 1 (`branch-pool` SOP): `eggy deps pool [--all|<pr>...]` syncs `dev -> chore/dependabot`
  // and squash-merges open trusted Dependabot PRs INTO `chore/dependabot` (never retargeting to `dev`).
  if (action === 'pool') {
    const targetPool = poolBranch || 'chore/dependabot'
    if (!poolBranchStatus?.exists) {
      throw new CliError(
        `Pool branch '${targetPool}' does not exist in '${repository}'. Run 'eggy deps init-pool' first.`
      )
    }
    const poolBotPrs = allBotPrs.filter((p) => p.baseRef === targetPool)
    const selectedPoolPrs =
      requestedNumbers.length > 0
        ? requestedNumbers.map((num) => {
            const found = poolBotPrs.find((p) => p.number === num)
            if (!found) {
              throw new CliError(
                `Pull Request #${num} is not an open trusted dependency bot PR targeting '${targetPool}' in '${repository}'.`
              )
            }
            return found
          })
        : options.all || requestedNumbers.length === 0
          ? poolBotPrs
          : []

    if (dryRun) {
      return {
        action,
        dryRun,
        repository,
        mainBranch: cfg.mainBranch,
        devBranch: cfg.devBranch,
        dependabotMode: cfg.dependabotMode,
        poolBranchStatus,
        prs: poolBotPrs,
        processed: selectedPoolPrs.map((p) => ({
          number: p.number,
          title: p.title,
          action: 'dry-run' as const,
          fromBase: p.baseRef,
          toBase: targetPool,
          headSha: p.headSha,
          htmlUrl: p.htmlUrl
        }))
      }
    }

    const appPoolClient = await resolveEggyAppPoolClient({ env, owner, repo, timeoutMs })
    const poolClient = appPoolClient ?? client
    await assertPoolMutationAuthorized({ client: poolClient, repoPath, poolBranch: targetPool })

    const syncOutcome = await syncDependabotPoolWithDev({
      client: poolClient,
      repoPath,
      devBranch: cfg.devBranch,
      poolBranch: targetPool,
      log
    })

    const processedPool: DepsActionItemResult[] = []
    const attemptedPoolPrs = new Set<number>()
    let pendingPoolPrs = [...selectedPoolPrs].sort((a, b) => a.number - b.number)
    let passCount = 0

    while (pendingPoolPrs.length > 0 && passCount < 3) {
      passCount += 1
      for (let i = 0; i < pendingPoolPrs.length; i += 1) {
        const target = pendingPoolPrs[i]!
        attemptedPoolPrs.add(target.number)
        const rebaseCmd = resolveRebaseCommandForBot(target.authorLogin)

        // Park sibling open non-Draft bot PRs targeting `targetPool` as Draft so
        // `chore/dependabot`'s 1-active-PR FIFO queue lock never blocks `validate`.
        if (client.graphql) {
          for (const sibling of pendingPoolPrs) {
            if (sibling.number === target.number || sibling.draft || !sibling.nodeId) continue
            const parkedSibling = await client
              .graphql(
                `mutation($pullRequestId: ID!) {
                  convertPullRequestToDraft(input: { pullRequestId: $pullRequestId }) {
                    pullRequest { id isDraft }
                  }
                }`,
                { pullRequestId: sibling.nodeId }
              )
              .catch(() => ({ ok: false }))
            if (parkedSibling.ok) {
              sibling.draft = true
            }
          }
        }

        const freshRes = await poolClient.request<RawDepsPull>(`${repoPath}/pulls/${target.number}`)
        if (!freshRes.ok || !freshRes.data) {
          throw new CliError(`Failed to reload Pull Request #${target.number} (${freshRes.errorMessage}).`)
        }
        let currentPr = freshRes.data
        if (String(currentPr.state || '').toLowerCase() !== 'open' || currentPr.merged === true) {
          processedPool.push({
            number: target.number,
            title: target.title,
            action: 'skipped',
            headSha: target.headSha,
            htmlUrl: target.htmlUrl
          })
          continue
        }

        let headSha = typeof currentPr.head?.sha === 'string' ? currentPr.head.sha : target.headSha
        const needsRebase =
          syncOutcome.status !== 'up-to-date' ||
          currentPr.mergeable === false ||
          currentPr.mergeable_state === 'behind' ||
          currentPr.mergeable_state === 'dirty' ||
          processedPool.some((p) => p.action === 'merged') ||
          i > 0

        if (needsRebase) {
          // Convert non-Draft bot PR to Draft before rebasing so gitops validate passes cleanly on synchronize
          const nodeId = typeof currentPr.node_id === 'string' ? currentPr.node_id : target.nodeId
          if (!currentPr.draft && nodeId && client.graphql) {
            const toDraft = await client
              .graphql(
                `mutation($pullRequestId: ID!) {
                  convertPullRequestToDraft(input: { pullRequestId: $pullRequestId }) {
                    pullRequest { id isDraft }
                  }
                }`,
                { pullRequestId: nodeId }
              )
              .catch(() => ({ ok: false }))
            if (toDraft.ok) {
              currentPr = { ...currentPr, draft: true }
            }
          }
          log(`Requesting ${rebaseCmd} on PR #${target.number} (${targetPool})...`)
          await client.request(`${repoPath}/issues/${target.number}/comments`, {
            method: 'POST',
            body: { body: rebaseCmd }
          })
          const rebaseDeadline = Date.now() + Math.min(Math.max(timeoutMs, 120_000), 180_000)
          while (Date.now() < rebaseDeadline) {
            await sleepMs(2500)
            const pollPr = await poolClient.request<RawDepsPull>(`${repoPath}/pulls/${target.number}`)
            if (!pollPr.ok || !pollPr.data) continue
            if (String(pollPr.data.state || '').toLowerCase() !== 'open' || pollPr.data.merged === true) {
              currentPr = pollPr.data
              break
            }
            const nextSha = typeof pollPr.data.head?.sha === 'string' ? pollPr.data.head.sha : ''
            if (nextSha && nextSha !== headSha) {
              currentPr = pollPr.data
              headSha = nextSha
              break
            }
          }
          if (String(currentPr.state || '').toLowerCase() !== 'open' || currentPr.merged === true) {
            log(`PR #${target.number} was closed automatically after rebase (already up-to-date/superseded).`)
            processedPool.push({
              number: target.number,
              title: target.title,
              action: 'skipped',
              headSha,
              htmlUrl: target.htmlUrl
            })
            continue
          }
        }

        if (currentPr.draft) {
          const nodeId = typeof currentPr.node_id === 'string' ? currentPr.node_id : target.nodeId
          log(`Marking PR #${target.number} Ready for Review on '${targetPool}'...`)
          if (nodeId && client.graphql) {
            const readyGql = await client.graphql<{
              markPullRequestReadyForReview?: { pullRequest?: { isDraft?: boolean } }
            }>(
              `mutation($input: MarkPullRequestReadyForReviewInput!) {
                markPullRequestReadyForReview(input: $input) {
                  pullRequest { isDraft }
                }
              }`,
              { input: { pullRequestId: nodeId } }
            )
            if (!readyGql.ok || readyGql.data?.markPullRequestReadyForReview?.pullRequest?.isDraft === true) {
              throw new CliError(
                `Failed to mark Dependabot Pull Request #${target.number} Ready for Review (${readyGql.errorMessage || `HTTP ${readyGql.status}`}).`
              )
            }
          } else {
            const readyPatch = await poolClient.request(`${repoPath}/pulls/${target.number}`, {
              method: 'PATCH',
              body: { draft: false }
            })
            if (!readyPatch.ok) {
              throw new CliError(
                `Failed to mark Dependabot Pull Request #${target.number} Ready for Review (${readyPatch.errorMessage || `HTTP ${readyPatch.status}`}).`
              )
            }
          }
        }

        if (options.noWait) {
          processedPool.push({
            number: target.number,
            title: target.title,
            action: 'marked-ready',
            headSha,
            htmlUrl: target.htmlUrl
          })
          continue
        }

        await assertChecksAndReviewsReadyForMerge({
          client: poolClient,
          repoPath,
          owner,
          repo,
          prNumber: target.number,
          headSha,
          requiredChecks: cfg.expectedRequiredChecks,
          expectReviewer: false,
          timeoutMs: pollTimeoutMs,
          log
        })

        log(`Squash-merging PR #${target.number} (${headSha.slice(0, 7)}) into '${targetPool}'...`)
        const mergeRes = await poolClient.request<{ sha?: unknown }>(
          `${repoPath}/pulls/${target.number}/merge`,
          {
            method: 'PUT',
            body: {
              merge_method: 'squash',
              sha: headSha,
              commit_title: `${target.title} (#${target.number})`
            }
          }
        )
        let mergedSha: string | null =
          mergeRes.ok && typeof mergeRes.data?.sha === 'string' ? mergeRes.data.sha : null
        if (!mergeRes.ok) {
          const reloaded = await poolClient.request<RawDepsPull & { merge_commit_sha?: unknown }>(
            `${repoPath}/pulls/${target.number}`
          )
          if (reloaded.ok && reloaded.data?.merged === true) {
            mergedSha =
              typeof reloaded.data.merge_commit_sha === 'string'
                ? reloaded.data.merge_commit_sha
                : null
          } else {
            throw new CliError(
              `Failed to squash-merge PR #${target.number} into '${targetPool}' (${mergeRes.errorMessage}).`
            )
          }
        }
        if (target.headRef) {
          await poolClient
            .request(`${repoPath}/git/refs/heads/${encodeRefPath(target.headRef)}`, {
              method: 'DELETE'
            })
            .catch(() => undefined)
        }
        processedPool.push({
          number: target.number,
          title: target.title,
          action: 'merged',
          fromBase: target.baseRef,
          toBase: targetPool,
          mergedSha,
          headSha,
          htmlUrl: target.htmlUrl
        })
      }

      if (!options.all || requestedNumbers.length > 0) break
      const refreshedAll = await listTrustedBotPrs({
        client: poolClient,
        repoPath,
        repository,
        mainBranch: cfg.mainBranch,
        devBranch: cfg.devBranch,
        poolBranch: targetPool,
        devAllowedBots: cfg.devAllowedBots
      })
      pendingPoolPrs = refreshedAll
        .filter((p) => p.baseRef === targetPool && !attemptedPoolPrs.has(p.number))
        .sort((a, b) => a.number - b.number)
    }

    const updatedPoolStatus = await inspectPoolBranchStatus({
      client: poolClient,
      repoPath,
      devBranch: cfg.devBranch,
      poolBranch: targetPool
    })
    return {
      action,
      dryRun,
      repository,
      mainBranch: cfg.mainBranch,
      devBranch: cfg.devBranch,
      dependabotMode: cfg.dependabotMode,
      poolBranchStatus: updatedPoolStatus,
      prs: poolBotPrs,
      processed: processedPool
    }
  }

  // Stage 2 (`branch-pool` SOP): `eggy deps check` verifies remote CI + local `pnpm verify` safety on `chore/dependabot`
  if (action === 'check') {
    const targetPool = poolBranch || 'chore/dependabot'
    if (!poolBranchStatus?.exists) {
      throw new CliError(
        `Pool branch '${targetPool}' does not exist in '${repository}'. Run 'eggy deps init-pool' first.`
      )
    }
    const appPoolClient = await resolveEggyAppPoolClient({ env, owner, repo, timeoutMs })
    const poolClient = appPoolClient ?? client
    if (poolBranchStatus.behindDev > 0 && !dryRun) {
      await assertPoolMutationAuthorized({ client: poolClient, repoPath, poolBranch: targetPool })
      await syncDependabotPoolWithDev({
        client: poolClient,
        repoPath,
        devBranch: cfg.devBranch,
        poolBranch: targetPool,
        log
      })
    }

    const poolRefRes = await poolClient.request<{ object?: { sha?: unknown } }>(
      `${repoPath}/git/ref/heads/${encodeRefPath(targetPool)}`
    )
    const poolSha =
      poolRefRes.ok && typeof poolRefRes.data?.object?.sha === 'string'
        ? poolRefRes.data.object.sha.trim()
        : ''
    if (!poolSha) {
      throw new CliError(`Could not resolve '${targetPool}' HEAD SHA (${poolRefRes.errorMessage}).`)
    }

    if (!dryRun) {
      const checkSummary = await fetchCheckSummaryForSha(poolClient, repoPath, poolSha)
      const effectiveRequired = [...new Set(['validate', ...cfg.requiredChecks])]
      const missingRequired = effectiveRequired.filter((req) => !checkSummary.passed.has(req))
      if (checkSummary.hasFailed) {
        throw new CliError(
          `Pool branch '${targetPool}' (${poolSha.slice(0, 7)}) has failing remote CI check(s). Fix before running 'eggy deps promote --pool'.`
        )
      }
      if (checkSummary.hasPendingAny) {
        throw new CliError(
          `Pool branch '${targetPool}' (${poolSha.slice(0, 7)}) still has pending remote CI check(s). Wait for checks to finish before reporting safe.`
        )
      }
      if (checkSummary.total === 0 || missingRequired.length > 0) {
        throw new CliError(
          `Pool branch '${targetPool}' (${poolSha.slice(0, 7)}) is missing required passing remote CI check(s): ${missingRequired.length > 0 ? missingRequired.join(', ') : 'no check-runs reported'}.`
        )
      }
      if (repoRoot && !options.noLocalVerify) {
        const verifyBudgetMs = Math.max(timeoutMs, 300_000)
        log(`Fetching '${poolSha.slice(0, 7)}' ('origin/${targetPool}') and running isolated local verification...`)
        exec('git', ['fetch', 'origin', poolSha], { cwd: repoRoot, env, timeoutMs: verifyBudgetMs })
        const tempWorktree = mkdtempSync(join(tmpdir(), 'eggy-deps-check-'))
        try {
          exec('git', ['worktree', 'add', '--detach', tempWorktree, poolSha], {
            cwd: repoRoot,
            env,
            timeoutMs: verifyBudgetMs
          })
          const isolatedVerifyEnv = buildIsolatedWorktreeVerifyEnv(env)
          const checkedOutSha = exec('git', ['rev-parse', 'HEAD'], {
            cwd: tempWorktree,
            env: isolatedVerifyEnv
          }).trim()
          if (checkedOutSha !== poolSha) {
            throw new CliError(
              `Isolated worktree checked out '${checkedOutSha.slice(0, 7)}' instead of verified pool SHA '${poolSha.slice(0, 7)}'.`
            )
          }
          const hasPnpmLock = existsSync(join(tempWorktree, 'pnpm-lock.yaml'))
          if (hasPnpmLock) {
            log(`Running 'pnpm install --frozen-lockfile && pnpm verify' on '${targetPool}'...`)
            exec('pnpm', ['install', '--frozen-lockfile'], {
              cwd: tempWorktree,
              env: isolatedVerifyEnv,
              timeoutMs: verifyBudgetMs
            })
            exec('pnpm', ['verify'], {
              cwd: tempWorktree,
              env: isolatedVerifyEnv,
              timeoutMs: verifyBudgetMs
            })
          } else {
            const hasNpmLock = existsSync(join(tempWorktree, 'package-lock.json'))
            const installArgs = hasNpmLock ? ['ci'] : ['install']
            log(`Running 'npm ${installArgs.join(' ')} && npm test' on '${targetPool}'...`)
            exec('npm', installArgs, {
              cwd: tempWorktree,
              env: isolatedVerifyEnv,
              timeoutMs: verifyBudgetMs
            })
            exec('npm', ['test'], {
              cwd: tempWorktree,
              env: isolatedVerifyEnv,
              timeoutMs: verifyBudgetMs
            })
          }
        } finally {
          try {
            exec('git', ['worktree', 'remove', '--force', tempWorktree], { cwd: repoRoot, env })
          } catch {
            // Fallback cleanup below
          }
          rmSync(tempWorktree, { recursive: true, force: true })
          try {
            exec('git', ['worktree', 'prune'], { cwd: repoRoot, env })
          } catch {
            // Best-effort prune
          }
        }
      }
    }

    const updatedPoolStatus = await inspectPoolBranchStatus({
      client: poolClient,
      repoPath,
      devBranch: cfg.devBranch,
      poolBranch: targetPool
    })
    return {
      action,
      dryRun,
      repository,
      mainBranch: cfg.mainBranch,
      devBranch: cfg.devBranch,
      dependabotMode: cfg.dependabotMode,
      poolBranchStatus: updatedPoolStatus,
      safe: true,
      prs: allBotPrs,
      processed: [
        {
          number: updatedPoolStatus.issueNumber ?? 0,
          title: `${POOL_ISSUE_TITLE} (${targetPool} verified safe)`,
          action: dryRun ? 'dry-run' : 'initialized',
          headSha: poolSha,
          htmlUrl: ''
        }
      ]
    }
  }

  // In `branch-pool` mode, `eggy deps promote` (without explicit bot PR numbers, or with `--pool`)
  // promotes the pooled `chore/dependabot` branch -> `dev` via `1 Issue = 1 PR` + signed squash-merge!
  if (
    action === 'promote' &&
    poolBranch &&
    (options.pool ||
      (requestedNumbers.length === 0 &&
        (!options.all ||
          Boolean(
            poolBranchStatus?.exists &&
              poolBranchStatus.aheadOfDev > 0 &&
              allBotPrs.every((p) => p.baseRef === poolBranch)
          ))))
  ) {
    if (!poolBranchStatus?.exists || poolBranchStatus.aheadOfDev === 0) {
      return {
        action,
        dryRun,
        repository,
        mainBranch: cfg.mainBranch,
        devBranch: cfg.devBranch,
        dependabotMode: cfg.dependabotMode,
        ...(poolBranchStatus ? { poolBranchStatus } : {}),
        prs: allBotPrs,
        processed: []
      }
    }

    if (dryRun) {
      return {
        action,
        dryRun,
        repository,
        mainBranch: cfg.mainBranch,
        devBranch: cfg.devBranch,
        dependabotMode: cfg.dependabotMode,
        poolBranchStatus,
        prs: allBotPrs,
        processed: [
          {
            number: poolBranchStatus.issueNumber ?? 0,
            title: POOL_ISSUE_TITLE,
            action: 'dry-run',
            fromBase: poolBranch,
            toBase: cfg.devBranch,
            headSha: '',
            htmlUrl: ''
          }
        ]
      }
    }

    const appPoolClient = await resolveEggyAppPoolClient({ env, owner, repo, timeoutMs })
    const poolClient = appPoolClient ?? client
    if (!options.noWait || poolBranchStatus.behindDev > 0) {
      await assertPoolMutationAuthorized({ client: poolClient, repoPath, poolBranch })
    }

    const existingPoolPrs = await client.request<RawDepsPull[]>(
      `${repoPath}/pulls?state=open&base=${encodeURIComponent(cfg.devBranch)}&head=${encodeURIComponent(`${owner}:${poolBranch}`)}&per_page=10`
    )
    let poolPr: RawDepsPull | null =
      existingPoolPrs.ok && Array.isArray(existingPoolPrs.data) && existingPoolPrs.data[0]
        ? existingPoolPrs.data[0]
        : null

    await assertNoBlockingNonSelectedDevPr({
      client,
      repoPath,
      repository,
      devBranch: cfg.devBranch,
      devQueueLock: cfg.devQueueLock,
      devAllowedBots: cfg.devAllowedBots,
      targetPrNumber: typeof poolPr?.number === 'number' ? poolPr.number : -1
    })

    if (poolBranchStatus.behindDev > 0) {
      await syncDependabotPoolWithDev({
        client: poolClient,
        repoPath,
        devBranch: cfg.devBranch,
        poolBranch,
        log
      })
      if (poolPr && typeof poolPr.number === 'number') {
        const reloadedPr = await client.request<RawDepsPull>(`${repoPath}/pulls/${poolPr.number}`)
        if (!reloadedPr.ok || !reloadedPr.data) {
          throw new CliError(
            `Failed to reload promotion PR #${poolPr.number} after syncing '${poolBranch}' (${reloadedPr.errorMessage}).`
          )
        }
        poolPr = reloadedPr.data
      }
    }

    const issueNumber = await findOrCreatePoolIssue({
      client,
      repoPath,
      poolBranch,
      devBranch: cfg.devBranch,
      createIfMissing: true
    })

    if (!poolPr) {
      const createdPr = await client.request<RawDepsPull>(`${repoPath}/pulls`, {
        method: 'POST',
        body: {
          title: POOL_ISSUE_TITLE,
          head: poolBranch,
          base: cfg.devBranch,
          body: `Closes #${issueNumber}\n\nAutomated promotion of pooled Dependabot updates from \`${poolBranch}\` into \`${cfg.devBranch}\`.`,
          draft: false
        }
      })
      if (!createdPr.ok || !createdPr.data) {
        throw new CliError(
          `Failed to open promotion PR '${poolBranch}' -> '${cfg.devBranch}' (${createdPr.errorMessage}).`
        )
      }
      poolPr = createdPr.data
    }

    const poolPrNumber = Number(poolPr.number)
    const poolHeadSha = typeof poolPr.head?.sha === 'string' ? poolPr.head.sha : ''
    const poolHtmlUrl = stripControlChars(
      typeof poolPr.html_url === 'string' ? poolPr.html_url : ''
    )

    const activePoolReviewers = resolveConfiguredActiveReviewers(cfg.reviewer)
    const poolActorState: ResolvedDepsActorResult = activePoolReviewers.length > 0 ? await resolveAuthenticatedDepsActor(client) : { actor: null, ok: true }
    const poolTrig = await requestConfiguredDepsReviewersIfNeeded(client, repoPath, poolPrNumber, poolHeadSha, activePoolReviewers, poolActorState)

    if (options.noWait) {
      return { action, dryRun, repository, mainBranch: cfg.mainBranch, devBranch: cfg.devBranch, dependabotMode: cfg.dependabotMode, poolBranchStatus, prs: allBotPrs, processed: [{ number: poolPrNumber, title: POOL_ISSUE_TITLE, action: 'marked-ready', headSha: poolHeadSha, htmlUrl: poolHtmlUrl }] }
    }

    await assertChecksAndReviewsReadyForMerge({ client, repoPath, owner, repo, prNumber: poolPrNumber, headSha: poolHeadSha, requiredChecks: cfg.expectedRequiredChecks, expectReviewer: activePoolReviewers.length > 0, reviewerProviders: activePoolReviewers, trustedTriggerCommentIds: poolTrig.trustedIds, triggerRecoveryComplete: poolTrig.complete, actorState: poolActorState, timeoutMs: pollTimeoutMs, log })

    log(`Squash-merging '${poolBranch}' PR #${poolPrNumber} into '${cfg.devBranch}'...`)
    const mergeRes = await client.request<{ sha?: unknown }>(
      `${repoPath}/pulls/${poolPrNumber}/merge`,
      {
        method: 'PUT',
        body: {
          merge_method: 'squash',
          sha: poolHeadSha,
          commit_title: `${POOL_ISSUE_TITLE} (#${poolPrNumber})`
        }
      }
    )
    let mergedSha: string | null =
      mergeRes.ok && typeof mergeRes.data?.sha === 'string' ? mergeRes.data.sha : null
    if (!mergeRes.ok) {
      const reloaded = await client.request<RawDepsPull & { merge_commit_sha?: unknown }>(
        `${repoPath}/pulls/${poolPrNumber}`
      )
      if (reloaded.ok && reloaded.data?.merged === true) {
        mergedSha =
          typeof reloaded.data.merge_commit_sha === 'string'
            ? reloaded.data.merge_commit_sha
            : null
      } else {
        throw new CliError(
          `Failed to squash-merge '${poolBranch}' PR #${poolPrNumber} (${mergeRes.errorMessage}).`
        )
      }
    }
    if (issueNumber) {
      await client
        .request(`${repoPath}/issues/${issueNumber}`, {
          method: 'PATCH',
          body: { state: 'closed', state_reason: 'completed' }
        })
        .catch(() => undefined)
    }
    const newDevShaRes = await client.request<{ object?: { sha?: unknown } }>(
      `${repoPath}/git/ref/heads/${encodeRefPath(cfg.devBranch)}`
    )
    const nextDevSha =
      mergedSha ||
      (newDevShaRes.ok && typeof newDevShaRes.data?.object?.sha === 'string'
        ? newDevShaRes.data.object.sha
        : '')
    if (nextDevSha) {
      await resetOrRecreatePoolBranchRemote({
        client: poolClient,
        commentClient: client,
        repoPath,
        owner,
        repo,
        devBranch: cfg.devBranch,
        poolBranch,
        newDevSha: nextDevSha
      })
    }

    return {
      action,
      dryRun,
      repository,
      mainBranch: cfg.mainBranch,
      devBranch: cfg.devBranch,
      dependabotMode: cfg.dependabotMode,
      poolBranchStatus,
      prs: allBotPrs,
      processed: [
        {
          number: poolPrNumber,
          title: POOL_ISSUE_TITLE,
          action: 'merged',
          mergedSha,
          headSha: poolHeadSha,
          htmlUrl: poolHtmlUrl
        }
      ]
    }
  }

  let selectedPrs: DepsPullRequestSummary[]
  if (options.all) {
    selectedPrs = allBotPrs
  } else if (requestedNumbers.length > 0) {
    selectedPrs = []
    for (const num of requestedNumbers) {
      const found = allBotPrs.find((p) => p.number === num)
      if (!found) {
        throw new CliError(
          `Pull Request #${num} is not an open, same-repo, trusted dependency bot PR in '${repository}'.`
        )
      }
      selectedPrs.push(found)
    }
  } else if (allBotPrs.length === 1) {
    selectedPrs = [allBotPrs[0]!]
  } else if (allBotPrs.length === 0) {
    return {
      action,
      dryRun,
      repository,
      mainBranch: cfg.mainBranch,
      devBranch: cfg.devBranch,
      prs: allBotPrs,
      processed: []
    }
  } else {
    throw new CliError(
      `Multiple open dependency bot PRs found (${allBotPrs.map((p) => `#${p.number}`).join(', ')}). Specify a PR number or pass '--all'.`
    )
  }

  const processed: DepsActionItemResult[] = []

  for (let i = 0; i < selectedPrs.length; i += 1) {
    const target = selectedPrs[i]!
    const rebaseCmd = resolveRebaseCommandForBot(target.authorLogin)

    if (dryRun) {
      processed.push({
        number: target.number,
        title: target.title,
        action: 'dry-run',
        ...(target.needsRetarget ? { fromBase: target.baseRef, toBase: cfg.devBranch } : {}),
        headSha: target.headSha,
        htmlUrl: target.htmlUrl
      })
      continue
    }

    if (action === 'rebase') {
      if (target.needsRetarget) {
        const patchRes = await client.request(`${repoPath}/pulls/${target.number}`, {
          method: 'PATCH',
          body: { base: cfg.devBranch }
        })
        if (!patchRes.ok) {
          throw new CliError(
            `Failed to retarget PR #${target.number} to '${cfg.devBranch}' (${patchRes.errorMessage}).`
          )
        }
      }
      const commentRes = await client.request(`${repoPath}/issues/${target.number}/comments`, {
        method: 'POST',
        body: { body: rebaseCmd }
      })
      if (!commentRes.ok) {
        throw new CliError(
          `Failed to request rebase on PR #${target.number} (${commentRes.errorMessage}).`
        )
      }
      processed.push({
        number: target.number,
        title: target.title,
        action: target.needsRetarget ? 'retargeted' : 'rebased',
        ...(target.needsRetarget ? { fromBase: target.baseRef, toBase: cfg.devBranch } : {}),
        headSha: target.headSha,
        htmlUrl: target.htmlUrl
      })
      continue
    }

    // `promote`: full fail-closed verification -> retarget/rebase -> undraft -> CI/review gate -> TOCTOU squash merge
    const freshRes = await client.request<RawDepsPull>(`${repoPath}/pulls/${target.number}`)
    if (!freshRes.ok || !freshRes.data) {
      throw new CliError(`Failed to reload Pull Request #${target.number} (${freshRes.errorMessage}).`)
    }
    let currentPr = freshRes.data
    if (String(currentPr.state || '').toLowerCase() !== 'open' || currentPr.merged === true) {
      processed.push({
        number: target.number,
        title: target.title,
        action: 'skipped',
        headSha: target.headSha,
        htmlUrl: target.htmlUrl
      })
      continue
    }
    if (!isTrustedBotPrItem(currentPr, repository, cfg.devAllowedBots)) {
      throw new CliError(
        `Refusing to promote Pull Request #${target.number}: failed same-repo trusted bot verification.`
      )
    }

    await assertNoBlockingNonSelectedDevPr({
      client,
      repoPath,
      repository,
      devBranch: cfg.devBranch,
      devQueueLock: cfg.devQueueLock,
      devAllowedBots: cfg.devAllowedBots,
      targetPrNumber: target.number
    })

    let headSha = typeof currentPr.head?.sha === 'string' ? currentPr.head.sha : target.headSha
    const currentBase = typeof currentPr.base?.ref === 'string' ? currentPr.base.ref : target.baseRef
    let needsRebase =
      currentPr.mergeable === false ||
      currentPr.mergeable_state === 'behind' ||
      currentPr.mergeable_state === 'dirty' ||
      i > 0

    if ((currentBase === cfg.mainBranch || currentBase === poolBranch) && currentBase !== cfg.devBranch) {
      log(`Retargeting PR #${target.number} from '${currentBase}' to '${cfg.devBranch}'...`)
      const patchRes = await client.request(`${repoPath}/pulls/${target.number}`, {
        method: 'PATCH',
        body: { base: cfg.devBranch }
      })
      if (!patchRes.ok) {
        throw new CliError(
          `Failed to retarget PR #${target.number} to '${cfg.devBranch}' (${patchRes.errorMessage}).`
        )
      }
      if (currentBase === cfg.mainBranch) {
        await client
          .request(`${repoPath}/issues/${target.number}/labels`, {
            method: 'POST',
            body: { labels: ['security', 'dependencies'] }
          })
          .catch(() => undefined)
      }
      needsRebase = true
    }

    if (needsRebase) {
      log(`Requesting ${rebaseCmd} on PR #${target.number}...`)
      const commentRes = await client.request(`${repoPath}/issues/${target.number}/comments`, {
        method: 'POST',
        body: { body: rebaseCmd }
      })
      if (!commentRes.ok) {
        throw new CliError(
          `Failed to request rebase on PR #${target.number} (${commentRes.errorMessage}).`
        )
      }
      currentPr = await waitForRebasedHeadSha({
        client,
        repoPath,
        prNumber: target.number,
        previousSha: headSha,
        timeoutMs: pollTimeoutMs
      })
      headSha = typeof currentPr.head?.sha === 'string' ? currentPr.head.sha : headSha
    }

    const activeDirectReviewers = resolveConfiguredActiveReviewers(cfg.reviewer)
    const directActorState: ResolvedDepsActorResult = activeDirectReviewers.length > 0 ? await resolveAuthenticatedDepsActor(client) : { actor: null, ok: true }
    const directTrustedTriggerIds = new Set<number | string>()
    if (currentPr.draft) {
      log(`Promoting Draft PR #${target.number} to Ready for Review...`)
      const nodeId = typeof currentPr.node_id === 'string' ? currentPr.node_id : target.nodeId
      if (nodeId && client.graphql) {
        const readyRes = await client.graphql<{ markPullRequestReadyForReview?: { pullRequest?: { isDraft?: boolean } } }>(
          `mutation($input: MarkPullRequestReadyForReviewInput!) { markPullRequestReadyForReview(input: $input) { pullRequest { isDraft } } }`,
          { input: { pullRequestId: nodeId } }
        )
        if (!readyRes.ok) throw new CliError(`Failed to mark PR #${target.number} Ready for Review (${readyRes.errorMessage}).`)
      } else {
        const readyPatch = await client.request(`${repoPath}/pulls/${target.number}`, { method: 'PATCH', body: { draft: false } })
        if (!readyPatch.ok) throw new CliError(`Failed to mark PR #${target.number} Ready for Review (${readyPatch.errorMessage}).`)
      }
      await requestConfiguredDepsReviewersIfNeeded(client, repoPath, target.number, headSha, activeDirectReviewers, directActorState, directTrustedTriggerIds)
    }

    if (options.noWait) {
      processed.push({ number: target.number, title: target.title, action: 'marked-ready', headSha, htmlUrl: target.htmlUrl })
      continue
    }

    const directTrig = await requestConfiguredDepsReviewersIfNeeded(client, repoPath, target.number, headSha, activeDirectReviewers, directActorState, directTrustedTriggerIds)
    await assertChecksAndReviewsReadyForMerge({ client, repoPath, owner, repo, prNumber: target.number, headSha, requiredChecks: cfg.expectedRequiredChecks, expectReviewer: activeDirectReviewers.length > 0, isBotAuthoredPr: true, reviewerProviders: activeDirectReviewers, trustedTriggerCommentIds: directTrustedTriggerIds, triggerRecoveryComplete: directTrig.complete, actorState: directActorState, timeoutMs: pollTimeoutMs, log })

    log(`Squash-merging PR #${target.number} (${headSha.slice(0, 7)}) into '${cfg.devBranch}'...`)
    const mergeRes = await client.request<{ sha?: unknown; merged?: unknown }>(
      `${repoPath}/pulls/${target.number}/merge`,
      {
        method: 'PUT',
        body: {
          merge_method: 'squash',
          sha: headSha,
          commit_title: `${target.title} (#${target.number})`
        }
      }
    )
    if (!mergeRes.ok) {
      throw new CliError(
        `Failed to squash-merge PR #${target.number} (${mergeRes.errorMessage}).`
      )
    }

    processed.push({
      number: target.number,
      title: target.title,
      action: 'merged',
      mergedSha: typeof mergeRes.data?.sha === 'string' ? mergeRes.data.sha : null,
      headSha,
      htmlUrl: target.htmlUrl
    })
  }

  return {
    action,
    dryRun,
    repository,
    mainBranch: cfg.mainBranch,
    devBranch: cfg.devBranch,
    prs: allBotPrs,
    processed
  }
}
