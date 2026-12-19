import { resolve } from 'node:path'
import { CliError, resolveGitHubToken } from '../auth.js'
import {
  CODERABBIT_BOT_LOGIN,
  CODERABBIT_GITHUB_APP_SLUG
} from '../features-preset.js'
import {
  defaultExecRunner,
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
  assertNoLocalConflictsOrInProgressGitOp,
  DEFAULT_PUSH_ALLOWED_TYPES,
  deriveCommitTitleFromBranch,
  detectInProgressGitOperation,
  detectLocalConflicts,
  formatGitExecError,
  loadRepoEggyPushConfig,
  parseGitHubRepoFromRemoteUrl,
  runCommitWorkflow,
  validateExplicitPushTitle,
  validateWorkBranchForPush,
  type DevQueueLockMode,
  type PushRepoConfig
} from './commit.js'
import { validateBranchNameInput } from './create.js'

export {
  DEFAULT_PUSH_ALLOWED_TYPES,
  deriveCommitTitleFromBranch,
  detectInProgressGitOperation,
  detectLocalConflicts,
  loadRepoEggyPushConfig,
  parseGitHubRepoFromRemoteUrl,
  validateExplicitPushTitle,
  validateWorkBranchForPush,
  type DevQueueLockMode,
  type PushRepoConfig
}

const TRUSTED_TRIGGER_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])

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

interface CheckRunSummary {
  id?: number
  name: string
  status: string
  conclusion: string | null
  appSlug: string
  detailsUrl: string
  summary: string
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
  const parsedTimeoutOpt = Number(options.timeoutMs ?? 0)
  const gitNetworkTimeoutMs = Math.max(
    120_000,
    Number.isFinite(parsedTimeoutOpt) && parsedTimeoutOpt > 0 ? parsedTimeoutOpt : 0
  )
  const warnings: string[] = []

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
  const protectedBranches = new Set(
    [repoCfg.mainBranch, repoCfg.devBranch, repoCfg.hotfixBranch ?? '', 'release'].filter(Boolean)
  )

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

  if (options.dryRun) {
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
          .sort()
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
      ? [...credArgs, 'push', '--force-with-lease', '--set-upstream', 'origin', currentBranch]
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
      validatedExplicitTitle &&
      configuredOpenMatch &&
      typeof configuredOpenMatch.number === 'number' &&
      !exactByTitle &&
      String(configuredOpenMatch.title ?? '').trim() !== firstCommitTitle
    ) {
      log(
        `Updating linked GitHub Issue #${configuredOpenMatch.number} title to '${firstCommitTitle}' so Issue Title = PR Title = Squash Title...`
      )
      const renameIssueRes = await client.request<{
        number?: unknown
        node_id?: unknown
        title?: unknown
        html_url?: unknown
      }>(`${repoPath}/issues/${configuredOpenMatch.number}`, {
        method: 'PATCH',
        body: { title: firstCommitTitle }
      })
      if (renameIssueRes.ok) {
        matchedIssue = {
          number: configuredOpenMatch.number,
          nodeId:
            typeof renameIssueRes.data?.node_id === 'string'
              ? renameIssueRes.data.node_id
              : typeof configuredOpenMatch.node_id === 'string'
                ? configuredOpenMatch.node_id
                : '',
          title:
            typeof renameIssueRes.data?.title === 'string' && renameIssueRes.data.title.trim()
              ? renameIssueRes.data.title.trim()
              : firstCommitTitle,
          htmlUrl:
            typeof renameIssueRes.data?.html_url === 'string'
              ? renameIssueRes.data.html_url
              : typeof configuredOpenMatch.html_url === 'string'
                ? configuredOpenMatch.html_url
                : ''
        }
      }
    }

    if (!matchedIssue) {
      const exact =
        (validatedExplicitTitle ? undefined : configuredOpenMatch) ??
        exactByTitle ??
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
        `Track implementation and delivery for branch \`${currentBranch}\` (\`${firstCommitTitle}\`).`,
        '',
        `<!-- eggy-existing-branch: ${currentBranch} -->`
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

  async function fetchAllCheckRunsForSha(sha: string): Promise<
    Array<{
      id?: unknown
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
      id?: unknown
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
          id?: unknown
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

  async function inspectPullRequestLifecycle(): Promise<{
    state: string
    merged: boolean
    mergedSha: string | null
  }> {
    try {
      const res = await client.request<{
        state?: unknown
        merged?: unknown
        merge_commit_sha?: unknown
      }>(`${repoPath}/pulls/${prNumber}`)
      if (!res.ok || !res.data) {
        return { state: 'open', merged: false, mergedSha: null }
      }
      return {
        state: typeof res.data.state === 'string' ? res.data.state.toLowerCase() : 'open',
        merged: res.data.merged === true,
        mergedSha: typeof res.data.merge_commit_sha === 'string' ? res.data.merge_commit_sha : null
      }
    } catch {
      return { state: 'open', merged: false, mergedSha: null }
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
          const res = await client.request<
            Array<{
              path?: unknown
              start_line?: unknown
              annotation_level?: unknown
              title?: unknown
              message?: unknown
            }>
          >(`${repoPath}/check-runs/${failure.id}/annotations?per_page=10`)
          if (!res.ok || !Array.isArray(res.data)) return
          const parsed: PushCheckAnnotation[] = []
          for (const item of res.data) {
            const level = typeof item.annotation_level === 'string' ? item.annotation_level : 'failure'
            if (level === 'notice') continue
            const msg = typeof item.message === 'string' ? item.message.trim() : ''
            const title = typeof item.title === 'string' ? item.title.trim() : ''
            const path = typeof item.path === 'string' ? item.path.trim() : ''
            if (!msg && !title) continue
            parsed.push({
              path: path || '(repository)',
              ...(typeof item.start_line === 'number' && item.start_line > 0
                ? { line: item.start_line }
                : {}),
              level,
              ...(title ? { title } : {}),
              message: msg.replace(/\s+/g, ' ').slice(0, 240)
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
      const candidateId = typeof raw.id === 'number' ? raw.id : undefined
      const existing = latestByName.get(name)
      if (
        existing?.id !== undefined &&
        candidateId !== undefined &&
        candidateId < existing.id
      ) {
        continue
      }
      latestByName.set(name, {
        id: candidateId,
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
          category: classifyCheckFailureCategory({ name: ctx }),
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

  async function waitForCiChecksGate(stageLabel: string): Promise<
    | { outcome: 'passed' }
    | { outcome: 'already-merged'; mergedSha: string | null }
    | { outcome: 'failed'; failures: PushCheckFailure[] }
  > {
    log(
      `Waiting for CI${repoCfg.tester.provider === 'codecov' ? ' & Codecov' : ''} checks on ${stageLabel} PR #${prNumber} — watch live at ${actionsWebOrigin}/${fullRepo}/actions ...`
    )
    const waitStart = Date.now()
    let lastHeartbeatAt = waitStart
    let lastPendingSig = ''
    let pollCount = 0
    let emptyCheckPolls = 0
    let missingRequiredPolls = 0
    let cancelledGracePolls = 0
    const maxEmptyCheckPolls = pollIntervalMs >= 1_000 ? 8 : 2
    const maxMissingRequiredPolls = pollIntervalMs >= 1_000 ? 12 : 2
    const maxCancelledGracePolls = pollIntervalMs >= 1_000 ? 6 : 2

    while (true) {
      pollCount += 1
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
      if (snap.failures.length > 0) {
        const onlyCancelled = snap.failures.every(
          (f) => f.conclusion.toLowerCase() === 'cancelled'
        )
        if (onlyCancelled && cancelledGracePolls < maxCancelledGracePolls) {
          cancelledGracePolls += 1
          const nowCancelled = Date.now()
          if (nowCancelled - waitStart >= waitTimeoutMs) {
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
          if (missingRequired.length > 0 && snap.totalSeen > 0) {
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
        (pollIntervalMs >= 1_000 && pollCount > 1 && pendingSig !== lastPendingSig) ||
        now - lastHeartbeatAt >= 30_000
      ) {
        const elapsedSec = Math.max(1, Math.round((now - waitStart) / 1000))
        log(
          `Still waiting for checks [${pendingSig}] on ${stageLabel} PR #${prNumber} (${elapsedSec}s elapsed)...`
        )
        lastHeartbeatAt = now
      }
      lastPendingSig = pendingSig

      if (now - waitStart >= waitTimeoutMs) {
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
  const draftCheckGate = await waitForCiChecksGate('Draft')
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
                reviewThreads?: {
                  nodes?: Array<{
                    isResolved?: boolean
                    isOutdated?: boolean
                    comments?: {
                      nodes?: Array<{
                        body?: string
                        path?: string
                        line?: number | null
                        url?: string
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
                          url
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
      { state: string; body: string; htmlUrl: string; isBot: boolean; authorAssociation: string }
    >()
    let codeRabbitReviewedHead = false

    for (const rev of reviewsRes.items) {
      const login = typeof rev.user?.login === 'string' ? rev.user.login.trim() : ''
      const state = typeof rev.state === 'string' ? rev.state.toUpperCase() : ''
      const body = typeof rev.body === 'string' ? rev.body.trim() : ''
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
      if (state !== 'COMMENTED' || !latestReviewStateByAuthor.has(login)) {
        latestReviewStateByAuthor.set(login, {
          state,
          body,
          htmlUrl,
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
          findings.push({
            author,
            body: rev.body.slice(0, 500),
            ...(rev.htmlUrl ? { htmlUrl: rev.htmlUrl } : {})
          })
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
        body: (firstComment.body || '').trim().slice(0, 500),
        ...(typeof firstComment.url === 'string' && firstComment.url
          ? { htmlUrl: firstComment.url }
          : {})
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
    | { outcome: 'already-merged'; mergedSha: string | null }
    | { outcome: 'checks-failed'; failures: PushCheckFailure[]; findings: PushReviewFinding[] }
    | { outcome: 'changes-requested'; findings: PushReviewFinding[] }
  > {
    if (repoCfg.reviewer.provider !== 'coderabbit') {
      const [snap, lifecycle] = await Promise.all([
        inspectPullRequestReviewsAndThreads(),
        inspectPullRequestLifecycle()
      ])
      if (lifecycle.merged) {
        return { outcome: 'already-merged', mergedSha: lifecycle.mergedSha }
      }
      hasPeerHumanApproval = snap.hasHumanApproval
      if (snap.changesRequested || snap.findings.length > 0) {
        return { outcome: 'changes-requested', findings: snap.findings }
      }
      return { outcome: 'passed' }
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
    let lastReviewHeartbeatAt = reviewWaitStart
    const maxReviewGracePolls = pollIntervalMs >= 1_000 ? 6 : 3
    let reviewPolls = 0
    let doneWithoutCommentPolls = 0
    while (true) {
      const [checkSnap, reviewSnap, lifecycle] = await Promise.all([
        inspectCommitChecks(true),
        inspectPullRequestReviewsAndThreads(),
        inspectPullRequestLifecycle()
      ])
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

      if (checkSnap.failures.length > 0) {
        const enrichedFailures = await enrichCheckFailuresWithAnnotations(checkSnap.failures)
        return {
          outcome: 'checks-failed',
          failures: enrichedFailures,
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

      const now = Date.now()
      if (now - lastReviewHeartbeatAt >= 30_000) {
        const elapsedSec = Math.max(1, Math.round((now - reviewWaitStart) / 1000))
        log(
          `Still waiting for CodeRabbit review on Pull Request #${prNumber} (${elapsedSec}s elapsed)...`
        )
        lastReviewHeartbeatAt = now
      }

      if (now - reviewWaitStart >= waitTimeoutMs) {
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

  // Re-verify remote `<targetBaseBranch>` lock, then Auto-Squash Merge PR into `<targetBaseBranch>` (with 1x auto-sync retry on non-conflicting base drift & graceful Org peer-review handoff!)
  for (let mergeAttempt = 0; !alreadyMerged && mergeAttempt < 2; mergeAttempt += 1) {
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

  // Clean up any empty orphan `<branch>-<issueNumber>` branch created by older remote issue hooks
  if (matchedIssue && matchedIssue.number >= 1) {
    const orphanBranch = `${currentBranch}-${matchedIssue.number}`
    if (!protectedBranches.has(orphanBranch)) {
      try {
        const orphanRefRes = await client.request<{ object?: { sha?: unknown } }>(
          `${repoPath}/git/ref/heads/${encodeRefPath(orphanBranch)}`
        )
        if (orphanRefRes.ok && typeof orphanRefRes.data?.object?.sha === 'string') {
          const cmpRes = await client.request<{ ahead_by?: unknown }>(
            `${repoPath}/compare/${encodeURIComponent(targetBaseBranch)}...${encodeURIComponent(orphanBranch)}`
          )
          if (cmpRes.ok && cmpRes.data?.ahead_by === 0) {
            await client.request(`${repoPath}/git/refs/heads/${encodeRefPath(orphanBranch)}`, {
              method: 'DELETE'
            })
          }
        }
      } catch {
        // Best-effort non-fatal orphan branch cleanup
      }
    }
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

  log(
    `Fetching latest refs, switching local repository to '${targetBaseBranch}', pulling latest 'origin/${targetBaseBranch}', and pruning merged branches...`
  )
  exec('git', [...credArgs, 'fetch', '--all', '--prune'], {
    cwd: repoRoot,
    env: gitNetEnv,
    timeoutMs: gitNetworkTimeoutMs
  })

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
    env: gitNetEnv,
    timeoutMs: gitNetworkTimeoutMs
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
