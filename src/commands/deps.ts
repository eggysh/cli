import { resolve } from 'node:path'
import { CliError, resolveGitHubToken } from '../auth.js'
import { stripControlChars } from '../cli-help-catalog.js'
import { CODERABBIT_GITHUB_APP_SLUG } from '../features-preset.js'
import { defaultExecRunner, type ExecRunner } from '../git.js'
import { createGitHubClient, parseTimeoutMs } from '../github.js'
import {
  isTrustedBotPrItem,
  loadRepoEggyPushConfig,
  parseGitHubRepoFromRemoteUrl
} from './commit.js'
import { parseRepoTarget } from './create.js'

export type DepsSubaction = 'status' | 'rebase' | 'promote'

export interface DepsWorkflowOptions {
  action?: DepsSubaction
  prNumbers?: number[]
  all?: boolean
  dryRun?: boolean
  noWait?: boolean
  cwd?: string
  repo?: string
  devBranch?: string
  timeoutMs?: string | number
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
  action: 'retargeted' | 'rebased' | 'marked-ready' | 'merged' | 'dry-run' | 'skipped'
  fromBase?: string
  toBase?: string
  mergedSha?: string | null
  headSha: string
  htmlUrl: string
}

export interface DepsWorkflowResult {
  action: DepsSubaction
  dryRun: boolean
  repository: string
  mainBranch: string
  devBranch: string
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
      const parsed = parseGitHubRepoFromRemoteUrl(originUrl)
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

async function fetchCheckSummaryForSha(
  client: ReturnType<typeof createGitHubClient>,
  repoPath: string,
  headSha: string
): Promise<{
  total: number
  passed: Set<string>
  hasPendingNonReviewer: boolean
  hasPendingAny: boolean
  hasFailed: boolean
  hasCompletedReviewer: boolean
  summaryLabel: string
}> {
  const passed = new Set<string>()
  let hasPendingNonReviewer = false
  let hasPendingAny = false
  let hasFailed = false
  let hasCompletedReviewer = false
  let total = 0

  const checksRes = await client.request<{
    check_runs?: Array<{
      name?: unknown
      status?: unknown
      conclusion?: unknown
      app?: { slug?: unknown } | null
    }>
  }>(`${repoPath}/commits/${encodeURIComponent(headSha)}/check-runs?per_page=100`)

  if (!checksRes.ok || !Array.isArray(checksRes.data?.check_runs)) {
    throw new CliError(`Failed to inspect check-runs for ${headSha.slice(0, 7)} (${checksRes.errorMessage}).`)
  }

  for (const run of checksRes.data.check_runs) {
    total += 1
    const name = typeof run.name === 'string' ? run.name.trim() : ''
    const status = typeof run.status === 'string' ? run.status.toLowerCase() : ''
    const conclusion = typeof run.conclusion === 'string' ? run.conclusion.toLowerCase() : null
    const appSlug = typeof run.app?.slug === 'string' ? run.app.slug.toLowerCase() : ''
    const isReviewer =
      appSlug.includes(CODERABBIT_GITHUB_APP_SLUG) || name.toLowerCase().includes('coderabbit')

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
        (name !== 'validate' && (conclusion === 'neutral' || conclusion === 'skipped')))
    ) {
      passed.add(name)
      if (isReviewer) {
        hasCompletedReviewer = true
      }
    }
  }

  const statusRes = await client.request<{
    statuses?: Array<{ context?: unknown; state?: unknown }>
  }>(`${repoPath}/commits/${encodeURIComponent(headSha)}/status`)
  const rawStatuses =
    statusRes.ok && Array.isArray(statusRes.data?.statuses) ? statusRes.data.statuses : []
  const seenContexts = new Set<string>()
  for (const st of rawStatuses) {
    const context = typeof st?.context === 'string' ? st.context.trim() : ''
    if (!context || seenContexts.has(context)) continue
    seenContexts.add(context)
    total += 1
    const state = typeof st?.state === 'string' ? st.state.toLowerCase() : ''
    const isReviewer = context.toLowerCase().includes('coderabbit')
    if (state === 'success') {
      passed.add(context)
      if (isReviewer) hasCompletedReviewer = true
    } else if (state === 'pending') {
      hasPendingAny = true
      if (!isReviewer) hasPendingNonReviewer = true
    } else if (state === 'failure' || state === 'error') {
      hasFailed = true
    }
  }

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
    summaryLabel
  }
}

async function listTrustedBotPrs(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  repository: string
  mainBranch: string
  devBranch: string
  devAllowedBots: readonly string[]
}): Promise<DepsPullRequestSummary[]> {
  const { client, repoPath, repository, mainBranch, devBranch, devAllowedBots } = options
  const bases = mainBranch === devBranch ? [devBranch] : [devBranch, mainBranch]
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

async function assertChecksAndReviewsReadyForMerge(options: {
  client: ReturnType<typeof createGitHubClient>
  repoPath: string
  owner: string
  repo: string
  prNumber: number
  headSha: string
  requiredChecks: string[]
  expectReviewer: boolean
  timeoutMs: number
  log: (line: string) => void
}): Promise<void> {
  const deadline = Date.now() + Math.min(options.timeoutMs, 300_000)
  const effectiveRequired = [...new Set(['validate', ...options.requiredChecks])]

  while (true) {
    const checks = await fetchCheckSummaryForSha(options.client, options.repoPath, options.headSha)
    if (checks.hasFailed) {
      throw new CliError(
        `Pull Request #${options.prNumber} has failing check(s) on ${options.headSha.slice(0, 7)}.`
      )
    }

    const missingRequired = effectiveRequired.filter((req) => !checks.passed.has(req))
    const waitingForReviewer = options.expectReviewer && !checks.hasCompletedReviewer
    if (
      !checks.hasPendingAny &&
      missingRequired.length === 0 &&
      !waitingForReviewer &&
      checks.total > 0
    ) {
      break
    }

    if (Date.now() >= deadline) {
      const reasons: string[] = []
      if (checks.hasPendingAny) reasons.push('pending checks')
      if (missingRequired.length > 0) reasons.push(`missing required checks: ${missingRequired.join(', ')}`)
      if (waitingForReviewer) reasons.push('pending CodeRabbit review')
      if (checks.total === 0) reasons.push('no check-runs reported yet')
      throw new CliError(
        `Timed out waiting for Pull Request #${options.prNumber} checks (${reasons.join('; ')}).`
      )
    }
    options.log(`Waiting for checks/review on #${options.prNumber} (${options.headSha.slice(0, 7)})...`)
    await sleepMs(1500)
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
    const gqlPr = gqlRes.data?.repository?.pullRequest
    if (gqlPr?.reviewDecision === 'CHANGES_REQUESTED') {
      throw new CliError(
        `Pull Request #${options.prNumber} has CHANGES_REQUESTED review decision.`
      )
    }
    const unresolvedCount = Array.isArray(gqlPr?.reviewThreads?.nodes)
      ? gqlPr.reviewThreads.nodes.filter((t) => t?.isResolved === false).length
      : 0
    if (unresolvedCount > 0) {
      throw new CliError(
        `Pull Request #${options.prNumber} has ${unresolvedCount} unresolved review thread(s).`
      )
    }
  }
}

/**
 * `eggy deps` (alias: `eggy dependabot`) — Manage, retarget, rebase, and safely promote
 * trusted dependency bot PRs parked in Eggy's Virtual Draft Pool onto `dev`.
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

  let repoRoot: string | null = null
  try {
    repoRoot = resolve(
      exec('git', ['rev-parse', '--show-toplevel'], { cwd: baseCwd, env }).trim()
    )
  } catch {
    repoRoot = null
  }

  const repository = resolveRepositorySlug({
    explicitRepo: options.repo,
    repoRoot,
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
        devAllowedBots: [
          'dependabot[bot]:dependabot/',
          'renovate[bot]:renovate/',
          'step-security-bot[bot]:stepsecurity/'
        ],
        requiredChecks: [] as string[],
        expectedRequiredChecks: [] as string[],
        reviewer: { provider: 'none' as const }
      }

  const auth = resolveGitHubToken({
    env,
    readGhCliToken: options.readGhCliToken
  })
  const client = createGitHubClient({
    token: auth.token,
    apiUrl: env.GITHUB_API_URL,
    graphqlUrl: env.GITHUB_GRAPHQL_URL,
    timeoutMs
  })

  const allBotPrs = await listTrustedBotPrs({
    client,
    repoPath,
    repository,
    mainBranch: cfg.mainBranch,
    devBranch: cfg.devBranch,
    devAllowedBots: cfg.devAllowedBots
  })

  if (action === 'status') {
    return {
      action,
      dryRun,
      repository,
      mainBranch: cfg.mainBranch,
      devBranch: cfg.devBranch,
      prs: allBotPrs,
      processed: []
    }
  }

  const requestedNumbers = options.prNumbers ?? []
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

    if (currentBase === cfg.mainBranch && cfg.mainBranch !== cfg.devBranch) {
      log(`Retargeting security PR #${target.number} from '${cfg.mainBranch}' to '${cfg.devBranch}'...`)
      const patchRes = await client.request(`${repoPath}/pulls/${target.number}`, {
        method: 'PATCH',
        body: { base: cfg.devBranch }
      })
      if (!patchRes.ok) {
        throw new CliError(
          `Failed to retarget PR #${target.number} to '${cfg.devBranch}' (${patchRes.errorMessage}).`
        )
      }
      await client
        .request(`${repoPath}/issues/${target.number}/labels`, {
          method: 'POST',
          body: { labels: ['security', 'dependencies'] }
        })
        .catch(() => undefined)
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
        timeoutMs
      })
      headSha = typeof currentPr.head?.sha === 'string' ? currentPr.head.sha : headSha
    }

    if (Boolean(currentPr.draft)) {
      log(`Promoting Draft PR #${target.number} to Ready for Review...`)
      const nodeId = typeof currentPr.node_id === 'string' ? currentPr.node_id : target.nodeId
      if (nodeId && client.graphql) {
        const readyRes = await client.graphql<{
          markPullRequestReadyForReview?: { pullRequest?: { isDraft?: boolean } }
        }>(
          `mutation($input: MarkPullRequestReadyForReviewInput!) {
            markPullRequestReadyForReview(input: $input) {
              pullRequest { isDraft }
            }
          }`,
          { input: { pullRequestId: nodeId } }
        )
        if (!readyRes.ok) {
          throw new CliError(
            `Failed to mark PR #${target.number} Ready for Review (${readyRes.errorMessage}).`
          )
        }
      } else {
        const readyPatch = await client.request(`${repoPath}/pulls/${target.number}`, {
          method: 'PATCH',
          body: { draft: false }
        })
        if (!readyPatch.ok) {
          throw new CliError(
            `Failed to mark PR #${target.number} Ready for Review (${readyPatch.errorMessage}).`
          )
        }
      }

      if (cfg.reviewer.provider === 'coderabbit') {
        const checksNow = await fetchCheckSummaryForSha(client, repoPath, headSha)
        if (!checksNow.hasCompletedReviewer) {
          await client
            .request(`${repoPath}/issues/${target.number}/comments`, {
              method: 'POST',
              body: { body: '@coderabbitai review' }
            })
            .catch(() => undefined)
        }
      }
    }

    if (options.noWait) {
      processed.push({
        number: target.number,
        title: target.title,
        action: 'marked-ready',
        headSha,
        htmlUrl: target.htmlUrl
      })
      continue
    }

    await assertChecksAndReviewsReadyForMerge({
      client,
      repoPath,
      owner,
      repo,
      prNumber: target.number,
      headSha,
      requiredChecks: cfg.expectedRequiredChecks,
      expectReviewer: cfg.reviewer.provider === 'coderabbit',
      timeoutMs,
      log
    })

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
